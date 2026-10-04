-- Operational writes require a current commercial entitlement. Authentication,
-- reads, immutable exports, billing and revocation remain available. No trial or
-- payment is created by this migration. UTC end boundaries are exclusive.
begin;

create or replace function public.billing_entitled(p_organization_id uuid) returns boolean
language plpgsql stable security definer set search_path='' as $$
begin
  if not app_private.is_organization_member(p_organization_id) then
    raise exception using errcode='42501',message='organization access denied';
  end if;
  return exists(select 1 from app_private.billing_accounts where organization_id=p_organization_id
    and status in('active','trialing') and period_end>extract(epoch from statement_timestamp()));
end $$;

create function public.subscription_access(p_organization_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare a app_private.billing_accounts; entitled boolean;
begin
  if not app_private.is_organization_member(p_organization_id) then
    raise exception using errcode='42501',message='organization access denied';
  end if;
  select * into a from app_private.billing_accounts where organization_id=p_organization_id;
  entitled:=coalesce(a.status in('active','trialing') and a.period_end>extract(epoch from statement_timestamp()),false);
  return jsonb_build_object('status',coalesce(a.status,'none'),'periodEnd',a.period_end,
    'cancelAtPeriodEnd',coalesce(a.cancel_at_period_end,false),'permiteOperacoes',entitled,
    'motivo',case when entitled then null else 'ASSINATURA_NECESSARIA' end,'politica','2026-10-04');
end $$;
revoke all on function public.subscription_access(uuid) from public,anon,service_role,
  saniflow_billing_worker,saniflow_document_validator,saniflow_evidence_validator;
grant execute on function public.subscription_access(uuid) to authenticated;

create function app_private.assert_operational_subscription(p_org uuid) returns void
language plpgsql security definer set search_path='' as $$
declare a app_private.billing_accounts;
begin
  -- A JWT must have membership independently of commercial entitlement. Database
  -- owners doing migrations/restoration without JWT claims retain their existing
  -- privileged maintenance access; no client/worker is granted this helper.
  if auth.uid() is null then return; end if;
  if not app_private.is_organization_member(p_org) then
    raise exception using errcode='42501',message='organization access denied';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
  -- This row lock prevents a webhook updating billing state while the authorized
  -- mutation commits. The worker does not take tenant locks, avoiding inversion.
  select * into a from app_private.billing_accounts where organization_id=p_org for share;
  if a.organization_id is null or a.status not in('active','trialing') or a.period_end is null
    or a.period_end<=extract(epoch from statement_timestamp()) then
    raise exception using errcode='P4020',message='ASSINATURA_NECESSARIA';
  end if;
end $$;
revoke all on function app_private.assert_operational_subscription(uuid) from public,anon,authenticated,service_role,
  saniflow_billing_worker,saniflow_document_validator,saniflow_evidence_validator;

create function app_private.guard_operational_subscription() returns trigger
language plpgsql security definer set search_path='' as $$
declare org uuid; cap jsonb;
begin
  if tg_op='DELETE' then org:=old.organization_id; else org:=new.organization_id; end if;
  perform app_private.assert_operational_subscription(org);
  if tg_table_schema='public' and tg_table_name='units' then
    if auth.uid() is not null and tg_op='INSERT' and new.active then
      cap:=app_private.organization_capacity(org);
      if(select count(*) from public.units where organization_id=org and active)>=(cap->>'unidades')::integer then
        raise exception using errcode='54000',message='unit capacity exceeded';
      end if;
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function app_private.guard_operational_subscription() from public,anon,authenticated,service_role,
  saniflow_billing_worker,saniflow_document_validator,saniflow_evidence_validator;
create trigger subscription_record_versions before insert on public.record_versions
  for each row execute function app_private.guard_operational_subscription();
create trigger subscription_synced_records before insert or update or delete on public.synced_records
  for each row execute function app_private.guard_operational_subscription();
create trigger subscription_units before insert or update or delete on public.units
  for each row execute function app_private.guard_operational_subscription();
create trigger subscription_lot_ranges before insert on app_private.lot_ranges
  for each row execute function app_private.guard_operational_subscription();
create trigger subscription_evidence_reservations before insert or update on app_private.evidence_uploads
  for each row execute function app_private.guard_operational_subscription();
create trigger subscription_document_approvals before insert on app_private.document_approvals
  for each row execute function app_private.guard_operational_subscription();

create function app_private.guard_subscription_storage() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.bucket_id in('saniflow-documentos','saniflow-evidencias') then
    perform app_private.assert_operational_subscription(app_private.try_uuid(split_part(new.name,'/',1)));
  end if;
  return new;
end $$;
revoke all on function app_private.guard_subscription_storage() from public,anon,authenticated,service_role,
  saniflow_billing_worker,saniflow_document_validator,saniflow_evidence_validator;
create trigger subscription_storage before insert on storage.objects
  for each row execute function app_private.guard_subscription_storage();

create function app_private.guard_member_subscription() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_table_schema='app_private' and tg_table_name='member_requests' then
    if new.kind='create' then perform app_private.assert_operational_subscription(new.organization_id); end if;
  elsif tg_table_name='organization_memberships' then
    if new.status='active' and(tg_op='INSERT' or old.status<>'active') then
      perform app_private.assert_operational_subscription(new.organization_id);
    end if;
  elsif tg_table_name='unit_memberships' then
    -- Keeping stored grants on an inactive account does not restore access.
    -- Reactivation is gated independently. Revocation remains available even
    -- during delinquency; it must never be blocked by a commercial condition.
    if new.active and exists(select 1 from public.organization_memberships
      where organization_id=new.organization_id and user_id=new.user_id and status='active') then
      perform app_private.assert_operational_subscription(new.organization_id);
    end if;
  end if;
  return new;
end $$;
revoke all on function app_private.guard_member_subscription() from public,anon,authenticated,service_role,
  saniflow_billing_worker,saniflow_document_validator,saniflow_evidence_validator;
create trigger subscription_member_reservations before insert on app_private.member_requests
  for each row execute function app_private.guard_member_subscription();
create trigger subscription_member_acquisition before insert or update on public.organization_memberships
  for each row execute function app_private.guard_member_subscription();
create trigger subscription_unit_access before insert or update on public.unit_memberships
  for each row execute function app_private.guard_member_subscription();

-- Keep the established authorization/validation/idempotency core private. Each
-- rejected pending change returns its own ID, with zero effects on receipts,
-- current rows and versions. Client timestamps do not create a grace period.
alter function public.apply_sync_batch(jsonb) rename to apply_sync_batch_before_subscription;
alter function public.apply_sync_batch_before_subscription(jsonb) set schema app_private;
revoke all on function app_private.apply_sync_batch_before_subscription(jsonb) from public,anon,authenticated,service_role,
  saniflow_billing_worker,saniflow_document_validator,saniflow_evidence_validator;
create function public.apply_sync_batch(p_changes jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare item jsonb; result jsonb; accepted jsonb:='[]'; rejected jsonb:='[]'; org uuid;
begin
  if not app_private.has_active_session() then raise exception using errcode='28000',message='active session required'; end if;
  if p_changes is null or jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes)>50 then
    raise exception using errcode='22023',message='p_changes must be an array of at most 50 items';
  end if;
  for org in select organization_id from public.organization_memberships
    where user_id=auth.uid() and status='active' order by organization_id loop
    perform pg_advisory_xact_lock(hashtextextended(org::text,0));
  end loop;
  for item in select value from jsonb_array_elements(p_changes) loop
    begin
      result:=app_private.apply_sync_batch_before_subscription(jsonb_build_array(item));
      accepted:=accepted||coalesce(result->'aceitos','[]'::jsonb);
      rejected:=rejected||coalesce(result->'recusados','[]'::jsonb);
    exception when sqlstate 'P4020' then
      rejected:=rejected||jsonb_build_array(jsonb_build_object('id',coalesce(item->>'id',''),'motivo','ASSINATURA_NECESSARIA'));
    end;
  end loop;
  return jsonb_build_object('aceitos',accepted,'recusados',rejected);
end $$;
revoke all on function public.apply_sync_batch(jsonb) from public,anon,service_role;
grant execute on function public.apply_sync_batch(jsonb) to authenticated;

-- Active member editing may alter role and grants, so it requires entitlement.
-- Deactivation follows the original last-manager and optimistic-version checks.
-- A completed identical operation can still be acknowledged after expiry.
alter function public.save_organization_member(uuid,uuid,bigint,jsonb) rename to save_organization_member_before_subscription;
alter function public.save_organization_member_before_subscription(uuid,uuid,bigint,jsonb) set schema app_private;
revoke all on function app_private.save_organization_member_before_subscription(uuid,uuid,bigint,jsonb)
  from public,anon,authenticated,service_role,saniflow_billing_worker,saniflow_document_validator,saniflow_evidence_validator;
create function public.save_organization_member(p_user_id uuid,p_operation_id uuid,p_base_version bigint,p_body jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare org uuid;
begin
  org:=(public.account_context()->'organizacao'->>'id')::uuid;
  if not app_private.is_organization_manager(org) then raise exception using errcode='42501',message='Gestão indisponível'; end if;
  perform pg_advisory_xact_lock(hashtextextended(org::text,0));
  if coalesce(p_body->>'ativo','true')<>'false' and not exists(select 1 from app_private.member_requests
    where id=p_operation_id and organization_id=org and actor_id=auth.uid() and result is not null) then
    perform app_private.assert_operational_subscription(org);
  end if;
  return app_private.save_organization_member_before_subscription(p_user_id,p_operation_id,p_base_version,p_body);
end $$;
revoke all on function public.save_organization_member(uuid,uuid,bigint,jsonb) from public,anon,service_role;
grant execute on function public.save_organization_member(uuid,uuid,bigint,jsonb) to authenticated;

comment on function public.subscription_access(uuid) is 'Public commercial access projection scoped to active authenticated tenant membership; no financial identifiers.';
comment on function public.apply_sync_batch(jsonb) is 'Per-change subscription gate, immutable accepted replay and unchanged domain permissions. ASSINATURA_NECESSARIA never acknowledges unsaved offline work.';
commit;
