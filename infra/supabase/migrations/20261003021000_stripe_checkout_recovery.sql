-- Preserve a Checkout intent until Stripe confirms whether it created a session.
-- Recovery rotates the intent only after a server-side reconciliation, under CAS.
begin;
alter table app_private.billing_accounts
  add column checkout_creation_intent uuid,
  add column checkout_creation_until timestamptz;
alter function app_private.billing_worker(text,jsonb) rename to billing_worker_core;
revoke all on function app_private.billing_worker_core(text,jsonb)
  from public,anon,authenticated,service_role,saniflow_billing_worker;

create function app_private.billing_worker(p_action text,p_data jsonb) returns jsonb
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
  if a.status not in ('none','canceled','incomplete_expired') then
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
revoke all on function app_private.billing_worker(text,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function app_private.billing_worker(text,jsonb) to saniflow_billing_worker;
comment on function app_private.billing_worker(text,jsonb) is
  'Dedicated billing RPC. renew_checkout trusts only server Stripe reconciliation; never grant to client roles.';
commit;
