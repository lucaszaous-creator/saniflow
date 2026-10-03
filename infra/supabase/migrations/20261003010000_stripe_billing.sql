-- SaaS subscriptions. Private storage is accessible only through bounded RPCs.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'saniflow_billing_worker') then
    create role saniflow_billing_worker nologin nosuperuser nocreatedb nocreaterole noinherit nobypassrls;
  end if;
end $$;
grant usage on schema app_private to saniflow_billing_worker;
alter default privileges in schema app_private revoke execute on functions from public;
alter default privileges in schema app_private revoke all on tables from public, anon, authenticated, service_role, saniflow_billing_worker;

create table app_private.billing_accounts (
  organization_id uuid primary key references public.organizations(id) on delete restrict,
  customer_id text unique check (customer_id ~ '^cus_[A-Za-z0-9]+$'),
  subscription_id text unique check (subscription_id ~ '^sub_[A-Za-z0-9]+$'),
  status text not null default 'none' check (status in ('none','incomplete','incomplete_expired','trialing','active','past_due','canceled','unpaid','paused')),
  price_id text check (price_id ~ '^price_[A-Za-z0-9]+$'),
  period_end bigint,
  cancel_at_period_end boolean not null default false,
  event_created bigint not null default 0,
  event_lease uuid,
  event_lease_until timestamptz,
  checkout_intent uuid,
  checkout_plan text,
  checkout_id text check (checkout_id ~ '^cs_[A-Za-z0-9_]+$'),
  checkout_expires_at bigint,
  updated_at timestamptz not null default now()
);
create table app_private.billing_events (
  event_id text primary key check (event_id ~ '^evt_[A-Za-z0-9]+$'),
  organization_id uuid not null references app_private.billing_accounts(organization_id),
  event_type text not null check (length(event_type) between 1 and 100),
  created bigint not null check (created >= 0),
  received_at timestamptz not null default now(),
  risk boolean not null default false
);
create index billing_events_org_received_idx on app_private.billing_events(organization_id, received_at desc);
alter table app_private.billing_accounts enable row level security;
alter table app_private.billing_events enable row level security;
revoke all on app_private.billing_accounts, app_private.billing_events from public, anon, authenticated, service_role, saniflow_billing_worker;

create function public.billing_status(p_organization_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a app_private.billing_accounts;
begin
  if not app_private.is_organization_manager(p_organization_id) then
    raise exception using errcode = '42501', message = 'billing access denied';
  end if;
  select * into a from app_private.billing_accounts where organization_id = p_organization_id;
  return jsonb_build_object('status',coalesce(a.status,'none'),'priceId',a.price_id,
    'periodEnd',a.period_end,'cancelAtPeriodEnd',coalesce(a.cancel_at_period_end,false),
    'riskEvents',(select count(*) from app_private.billing_events where organization_id=p_organization_id and risk));
end $$;
revoke all on function public.billing_status(uuid) from public, anon, service_role;
grant execute on function public.billing_status(uuid) to authenticated;

create function public.billing_entitled(p_organization_id uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app_private.is_organization_member(p_organization_id) then
    raise exception using errcode='42501',message='organization access denied';
  end if;
  return exists(select 1 from app_private.billing_accounts where organization_id=p_organization_id
    and status in ('active','trialing') and period_end >= extract(epoch from now()));
end $$;
revoke all on function public.billing_entitled(uuid) from public,anon,service_role;
grant execute on function public.billing_entitled(uuid) to authenticated;

-- Only the dedicated server role may execute this function. No SQL fragments,
-- arbitrary table names or raw event payloads are accepted by this interface.
create function app_private.billing_worker(p_action text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a app_private.billing_accounts; org uuid; now_seconds bigint := extract(epoch from now())::bigint;
begin
  if p_data is null or jsonb_typeof(p_data)<>'object' or pg_column_size(p_data)>16384 then
    raise exception using errcode='22023', message='invalid billing input';
  end if;
  if p_action in ('event_begin','event') then
    if coalesce(p_data->>'customer','') !~ '^cus_[A-Za-z0-9]+$'
       or coalesce(p_data->>'id','') !~ '^evt_[A-Za-z0-9]+$'
       or length(coalesce(p_data->>'type','')) not between 1 and 100
       or coalesce(p_data->>'created','') !~ '^[0-9]{1,12}$' then
      raise exception using errcode='22023', message='invalid billing event';
    end if;
    select * into a from app_private.billing_accounts where customer_id=p_data->>'customer' for update;
    if not found then return jsonb_build_object('ignored',true); end if;
    if exists(select 1 from app_private.billing_events where event_id=p_data->>'id') then
      return jsonb_build_object('duplicate',true);
    end if;
    if p_action='event_begin' then
      if a.event_lease_until > now() then
        raise exception using errcode='55P03',message='billing event in progress';
      end if;
      update app_private.billing_accounts set event_lease=gen_random_uuid(),event_lease_until=now()+interval '60 seconds'
        where organization_id=a.organization_id returning * into a;
      return jsonb_build_object('lease',a.event_lease);
    end if;
    if a.event_lease is null or p_data->>'lease' is null or a.event_lease_until is null
       or a.event_lease is distinct from (p_data->>'lease')::uuid or a.event_lease_until <= now() then
      raise exception using errcode='55P03',message='billing event lease expired';
    end if;
    insert into app_private.billing_events(event_id,organization_id,event_type,created,risk)
    values(p_data->>'id',a.organization_id,p_data->>'type',(p_data->>'created')::bigint,
      coalesce((p_data->>'risk')::boolean,false)) on conflict do nothing;
    if not found then return jsonb_build_object('duplicate',true); end if;
    if p_data ? 'subscription' and (a.subscription_id is null or a.subscription_id=p_data->>'subscription'
      or a.status in ('none','canceled','incomplete_expired')) then
      if coalesce(p_data->>'subscription','') !~ '^sub_[A-Za-z0-9]+$'
         or p_data->>'status' not in ('incomplete','incomplete_expired','trialing','active','past_due','canceled','unpaid','paused') then
        raise exception using errcode='22023',message='invalid subscription state';
      end if;
      update app_private.billing_accounts set subscription_id=p_data->>'subscription', status=p_data->>'status',
        price_id=p_data->>'price',period_end=(p_data->>'periodEnd')::bigint,
        cancel_at_period_end=coalesce((p_data->>'cancelAtPeriodEnd')::boolean,false),
        event_created=(p_data->>'created')::bigint,updated_at=now()
      where organization_id=a.organization_id;
    end if;
    update app_private.billing_accounts set event_lease=null,event_lease_until=null where organization_id=a.organization_id;
    return jsonb_build_object('received',true);
  end if;
  if p_action not in ('get','reserve','customer','checkout') then
    raise exception using errcode='22023',message='invalid billing action';
  end if;
  org := (p_data->>'organization')::uuid;
  if not exists(select 1 from public.organizations where id=org and status='active') then
    raise exception using errcode='42501',message='organization inactive';
  end if;
  insert into app_private.billing_accounts(organization_id) values(org) on conflict do nothing;
  select * into a from app_private.billing_accounts where organization_id=org for update;
  if p_action='reserve' then
    if a.status not in ('none','canceled','incomplete_expired') then
      raise exception using errcode='22023',message='subscription already exists';
    end if;
    if coalesce(p_data->>'plan','') !~ '^[a-z0-9][a-z0-9_-]{0,49}$' then
      raise exception using errcode='22023',message='invalid plan';
    end if;
    if a.checkout_intent is null or a.checkout_expires_at <= now_seconds then
      update app_private.billing_accounts set checkout_intent=gen_random_uuid(), checkout_plan=p_data->>'plan',
        checkout_id=null,checkout_expires_at=now_seconds+3600 where organization_id=org;
    elsif a.checkout_plan <> p_data->>'plan' then
      raise exception using errcode='22023',message='checkout already pending';
    end if;
  elsif p_action='customer' then
    if coalesce(p_data->>'customer','') !~ '^cus_[A-Za-z0-9]+$' then
      raise exception using errcode='22023',message='invalid customer';
    end if;
    if a.customer_id is not null and a.customer_id <> p_data->>'customer' then
      raise exception using errcode='22023',message='customer already bound';
    end if;
    update app_private.billing_accounts set customer_id=p_data->>'customer' where organization_id=org;
  elsif p_action='checkout' then
    if a.checkout_intent is distinct from (p_data->>'intent')::uuid
       or coalesce(p_data->>'checkout','') !~ '^cs_[A-Za-z0-9_]+$' then
      raise exception using errcode='22023',message='checkout intent mismatch';
    end if;
    update app_private.billing_accounts set checkout_id=p_data->>'checkout' where organization_id=org;
  end if;
  select * into a from app_private.billing_accounts where organization_id=org;
  return to_jsonb(a);
end $$;
revoke all on function app_private.billing_worker(text,jsonb) from public, anon, authenticated, service_role;
grant execute on function app_private.billing_worker(text,jsonb) to saniflow_billing_worker;
comment on function app_private.billing_worker(text,jsonb) is 'Dedicated billing server RPC. Provision login/password externally; never grant this role to client roles.';
