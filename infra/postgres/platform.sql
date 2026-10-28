begin;
create or replace function app_private.has_active_session() returns boolean
language plpgsql stable security definer set search_path='' as $$
declare session uuid; actor uuid:=auth.uid();
begin
  if actor is null then return false; end if;
  begin session:=(auth.jwt()->>'session_id')::uuid;
  exception when invalid_text_representation then return false; end;
  return exists(select 1 from auth.sessions s join auth.users u on u.id=s.user_id
    where s.id=session and s.user_id=actor and s.purpose='access' and not u.disabled
      and s.not_after>statement_timestamp() and s.access_expires_at>statement_timestamp());
end $$;
create function auth.account_enabled(actor uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.organization_memberships m join public.organizations o on o.id=m.organization_id
    where m.user_id=actor and m.status='active' and o.status='active');
$$;
revoke all on function auth.account_enabled(uuid) from public,anon,authenticated,service_role;
grant execute on function auth.account_enabled(uuid) to bopra_auth;

-- Object metadata keeps existing authorization/quarantine policies. The bytes are
-- in the same transaction/database, so pg_dump includes a consistent full archive.
create table storage.object_data(
  object_id uuid primary key references storage.objects(id) on delete cascade,
  bytes bytea not null check(octet_length(bytes) between 1 and 10485760)
);
alter table storage.object_data enable row level security;
grant select on storage.object_data to authenticated;
create policy object_bytes_read on storage.object_data for select to authenticated
using(exists(select 1 from storage.objects o where o.id=object_id));
-- Upload is through the restricted function below, never arbitrary byte replacement.
revoke insert on storage.object_data from authenticated;
-- This narrow definer performs the SAME live checks as the metadata INSERT
-- policies before writing bytes; size/quota/subscription triggers remain active.
create function public.store_private_file(p_bucket text,p_name text,p_bytes bytea,p_type text)
returns void language plpgsql security definer set search_path='' as $$
declare object_id uuid;
begin
  if not app_private.has_active_session() or p_bucket is null or p_name is null or p_bucket not in('saniflow-documentos','saniflow-evidencias')
    or p_bytes is null or octet_length(p_bytes)<1
    or octet_length(p_bytes)>(case when p_bucket='saniflow-evidencias' then 5242880 else 10485760 end)
    or p_type is distinct from (case when p_bucket='saniflow-evidencias' then 'image/jpeg' else 'application/pdf' end)
    or not (case when p_bucket='saniflow-evidencias' then app_private.can_access_evidence_file(p_name,true)
      else app_private.can_access_document_file(p_name,true) end) then
    raise exception using errcode='42501',message='upload denied';
  end if;
  insert into storage.objects(bucket_id,name,metadata)
    values(p_bucket,p_name,jsonb_build_object('size',octet_length(p_bytes),'mimetype',p_type))
    returning id into object_id;
  insert into storage.object_data(object_id,bytes)values(object_id,p_bytes);
end $$;
revoke all on function public.store_private_file(text,text,bytea,text) from public,anon,service_role;
grant execute on function public.store_private_file(text,text,bytea,text) to authenticated;
create table auth.download_tickets(
  token_hash text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null references auth.sessions(id) on delete cascade,
  bucket text not null,name text not null,expires_at timestamptz not null
);
grant select,insert,delete on auth.download_tickets to bopra_auth;
create table auth.mail_outbox(
  id uuid primary key default gen_random_uuid(),payload text not null,
  created_at timestamptz not null default now(),next_attempt timestamptz not null default now(),
  attempts integer not null default 0,delivered_at timestamptz
);
grant select,insert,update,delete on auth.mail_outbox to bopra_auth;

create index sessions_expiry_idx on auth.sessions(not_after);
create index used_refresh_session_idx on auth.used_refresh(session_id);
create index recovery_expiry_idx on auth.recovery(expires_at);
create index download_tickets_expiry_idx on auth.download_tickets(expires_at);
create index download_tickets_session_idx on auth.download_tickets(session_id);
create index mail_outbox_created_idx on auth.mail_outbox(created_at);

create table app_private.organization_trials(
  organization_id uuid primary key references public.organizations(id),
  started_at timestamptz not null default now(),
  ends_at timestamptz not null default now()+interval '14 days',
  check(ends_at=started_at+interval '14 days')
);
revoke all on app_private.organization_trials from public,anon,authenticated,service_role;
create function auth.provision_organization(p_user uuid,p_org uuid,p_name text,p_slug text,p_display text)
returns uuid language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from auth.users where id=p_user and not disabled) then
    raise exception using errcode='22023',message='unknown account';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
  if exists(select 1 from public.organizations where id=p_org) then
    if exists(select 1 from public.organizations o join public.organization_memberships m on m.organization_id=o.id
      where o.id=p_org and o.name=p_name and o.slug=p_slug and m.user_id=p_user and m.role='responsavelTecnica') then
      return p_org;
    end if;
    raise exception using errcode='23505',message='organization already exists';
  end if;
  insert into public.organizations(id,name,slug)values(p_org,p_name,p_slug);
  update public.profiles set display_name=p_display where id=p_user;
  insert into public.organization_memberships(organization_id,user_id,role)values(p_org,p_user,'responsavelTecnica');
  insert into app_private.organization_trials(organization_id)values(p_org);
  insert into app_private.billing_accounts(organization_id,status,period_end)
    select p_org,'trialing',extract(epoch from ends_at)::bigint from app_private.organization_trials where organization_id=p_org;
  return p_org;
end $$;
revoke all on function auth.provision_organization(uuid,uuid,text,text,text) from public,anon,authenticated,service_role;
grant execute on function auth.provision_organization(uuid,uuid,text,text,text) to bopra_auth;
create or replace function app_private.billing_worker(p_action text,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a app_private.billing_accounts; before_event app_private.billing_accounts;
  org uuid; result jsonb; reason text; now_seconds bigint:=extract(epoch from now())::bigint;
begin
  if p_data is null or jsonb_typeof(p_data)<>'object' or pg_column_size(p_data)>16384 then
    raise exception using errcode='22023',message='invalid billing input';
  end if;
  if p_action='event' then
    select * into before_event from app_private.billing_accounts
      where customer_id=p_data->>'customer' for update;
    result:=app_private.billing_worker_core(p_action,p_data);
    -- Replays and terminal-state repeats must not erase a newer pending Checkout.
    if coalesce((result->>'received')::boolean,false)
       and before_event.status not in ('canceled','incomplete_expired') then
      update app_private.billing_accounts
        set checkout_intent=null,checkout_plan=null,checkout_id=null,checkout_expires_at=null,
          checkout_creation_intent=null,checkout_creation_until=null
        where organization_id=before_event.organization_id
          and subscription_id=p_data->>'subscription'
          and status in ('canceled','incomplete_expired');
    end if;
    return result;
  end if;
  if p_action='checkout' then
    result:=app_private.billing_worker_core(p_action,p_data);
    update app_private.billing_accounts
      set checkout_creation_intent=null,checkout_creation_until=null
      where organization_id=(p_data->>'organization')::uuid
        and checkout_intent=(p_data->>'intent')::uuid;
    return result;
  end if;
  if p_action not in ('reserve','renew_checkout','checkout_begin') then
    return app_private.billing_worker_core(p_action,p_data);
  end if;
  org:=(p_data->>'organization')::uuid;
  if not exists(select 1 from public.organizations where id=org and status='active') then
    raise exception using errcode='42501',message='organization inactive';
  end if;
  if coalesce(p_data->>'plan','') !~ '^[a-z0-9][a-z0-9_-]{0,49}$' then
    raise exception using errcode='22023',message='invalid plan';
  end if;
  insert into app_private.billing_accounts(organization_id) values(org) on conflict do nothing;
  select * into a from app_private.billing_accounts where organization_id=org for update;
  if a.status not in ('none','canceled','incomplete_expired') and not(a.status='trialing' and a.subscription_id is null) then
    raise exception using errcode='22023',message='subscription already exists';
  end if;
  if p_action='reserve' then
    if a.checkout_intent is null then
      update app_private.billing_accounts
        set checkout_intent=gen_random_uuid(),checkout_plan=p_data->>'plan',
          checkout_id=null,checkout_expires_at=now_seconds+3600
        where organization_id=org returning * into a;
    end if;
    -- Even an expired intent can represent a completed session with a delayed
    -- webhook. Return the original plan even when another is requested: only
    -- the API's Stripe reconciliation/CAS may replace that intent and plan.
    return to_jsonb(a);
  end if;
  if a.checkout_intent is distinct from (p_data->>'intent')::uuid then
    if p_action='checkout_begin' then
      raise exception using errcode='40001',message='checkout intent changed';
    end if;
    return to_jsonb(a); -- Another request recovered it; keep its new intent.
  end if;
  if p_action='checkout_begin' then
    if a.checkout_plan is distinct from p_data->>'plan' then
      raise exception using errcode='40001',message='checkout plan changed';
    end if;
    if a.checkout_id is not null then return to_jsonb(a); end if;
    if a.checkout_expires_at is null or a.checkout_expires_at<=now_seconds+1900 then
      raise exception using errcode='40001',message='checkout creation window expired';
    end if;
    update app_private.billing_accounts
      set checkout_creation_intent=a.checkout_intent,
        checkout_creation_until=case when a.checkout_creation_intent=a.checkout_intent
          and a.checkout_creation_until>now() then a.checkout_creation_until
          else now()+interval '60 seconds' end
      where organization_id=org returning * into a;
    return to_jsonb(a);
  end if;
  if a.checkout_creation_intent=a.checkout_intent and a.checkout_creation_until>now() then
    raise exception using errcode='40001',message='checkout creation in progress';
  end if;
  reason:=p_data->>'reason';
  if reason='uncreated' then
    if a.checkout_id is not null or a.checkout_expires_at is null
       or a.checkout_expires_at>now_seconds+1900 then
      raise exception using errcode='22023',message='checkout recovery not due';
    end if;
  elsif reason in ('expired','terminal') then
    if coalesce(p_data->>'checkout','') !~ '^cs_[A-Za-z0-9_]+$'
       or (a.checkout_id is not null and a.checkout_id<>p_data->>'checkout') then
      raise exception using errcode='22023',message='checkout recovery mismatch';
    end if;
    if reason='terminal' and (a.status not in ('canceled','incomplete_expired')
       or a.subscription_id is null or a.subscription_id is distinct from p_data->>'subscription') then
      raise exception using errcode='22023',message='completed checkout awaits subscription state';
    end if;
  else
    raise exception using errcode='22023',message='invalid checkout recovery reason';
  end if;
  update app_private.billing_accounts
    set checkout_intent=gen_random_uuid(),checkout_plan=p_data->>'plan',
      checkout_id=null,checkout_expires_at=now_seconds+3600,
      checkout_creation_intent=null,checkout_creation_until=null
    where organization_id=org returning * into a;
  return to_jsonb(a);
end $$;

alter function public.billing_status(uuid) rename to billing_status_before_native;
revoke all on function public.billing_status_before_native(uuid) from public,anon,authenticated,service_role;
create function public.billing_status(p_organization_id uuid)returns jsonb
language sql stable security definer set search_path='' as $$
 select public.billing_status_before_native(p_organization_id)||jsonb_build_object('nativeTrial',
   exists(select 1 from app_private.billing_accounts where organization_id=p_organization_id and status='trialing' and subscription_id is null));
$$;
revoke all on function public.billing_status(uuid) from public,anon,service_role;
grant execute on function public.billing_status(uuid) to authenticated;
commit;
