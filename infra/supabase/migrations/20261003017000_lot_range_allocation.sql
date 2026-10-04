-- Offline printing consumes a durable server range. Allocation is scoped to
-- a full local calendar date (including year), never to the DDMM label alone.
begin;

create function app_private.lot_local_time(p_value text,p_zone text) returns timestamp
language plpgsql immutable security invoker set search_path='' as $$
begin
  if p_value ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}(T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]{1,9})?)?)?$' then
    return p_value::timestamp;
  elsif p_value ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]{1,9})?)?([Zz]|[+-][0-9]{2}:[0-9]{2})$' then
    return p_value::timestamptz at time zone p_zone;
  end if;
  return null;
exception when invalid_datetime_format or datetime_field_overflow or invalid_parameter_value then
  return null;
end $$;

create table app_private.lot_ranges (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique,
  organization_id uuid not null references public.organizations(id),
  unit_id uuid not null,
  owner_id uuid not null references auth.users(id),
  device_id uuid not null,
  local_date date not null,
  unit_zone text not null,
  start_sequence integer not null check(start_sequence between 1 and 999),
  end_sequence integer not null check(end_sequence between start_sequence and least(start_sequence+98,999)),
  created_at timestamptz not null default now(),
  foreign key(organization_id,unit_id) references public.units(organization_id,id),
  unique(unit_id,local_date,start_sequence)
);
create index lot_ranges_owner_unit_date on app_private.lot_ranges(owner_id,unit_id,local_date);
create table app_private.lot_sequence_counters (
  organization_id uuid not null,
  unit_id uuid not null,
  local_date date not null,
  next_sequence integer not null check(next_sequence between 1 and 1000),
  primary key(unit_id,local_date),
  foreign key(organization_id,unit_id) references public.units(organization_id,id)
);
create table app_private.lot_code_claims (
  organization_id uuid not null,
  unit_id uuid not null,
  local_date date not null,
  code text not null,
  record_id uuid not null,
  primary key(unit_id,local_date,code),
  foreign key(organization_id,unit_id) references public.units(organization_id,id)
);
revoke all on app_private.lot_ranges,app_private.lot_sequence_counters,app_private.lot_code_claims
  from public,anon,authenticated,service_role,saniflow_document_validator,saniflow_evidence_validator,saniflow_billing_worker;

create function app_private.immutable_lot_allocation() returns trigger
language plpgsql set search_path='' as $$
begin
  raise exception using errcode='42501',message='issued lot allocations and codes are immutable';
end $$;
create trigger immutable_lot_ranges before update or delete on app_private.lot_ranges
for each row execute function app_private.immutable_lot_allocation();
create trigger immutable_lot_code_claims before update or delete on app_private.lot_code_claims
for each row execute function app_private.immutable_lot_allocation();
create trigger immutable_lot_ranges_truncate before truncate on app_private.lot_ranges
for each statement execute function app_private.immutable_lot_allocation();
create trigger immutable_lot_code_claims_truncate before truncate on app_private.lot_code_claims
for each statement execute function app_private.immutable_lot_allocation();

-- Legacy labels remain untouched, including historical duplicates. The first
-- registered record claims their code, so a new record cannot reuse it.
insert into app_private.lot_code_claims(organization_id,unit_id,local_date,code,record_id)
select distinct on(r.unit_id,app_private.lot_local_time(r.body->>'manipuladoEmIso',u.time_zone)::date,upper(btrim(r.body->>'codigo')))
  r.organization_id,r.unit_id,app_private.lot_local_time(r.body->>'manipuladoEmIso',u.time_zone)::date,
  upper(btrim(r.body->>'codigo')),r.record_id
from public.synced_records r join public.units u on u.id=r.unit_id and u.organization_id=r.organization_id
where r.entity='lote' and r.body->>'codigo' is not null
  and app_private.lot_local_time(r.body->>'manipuladoEmIso',u.time_zone) is not null
order by r.unit_id,app_private.lot_local_time(r.body->>'manipuladoEmIso',u.time_zone)::date,
  upper(btrim(r.body->>'codigo')),r.updated_at,r.record_id;

create function public.reserve_lot_range(p_unit_id uuid,p_device_id uuid,p_date date,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare organization uuid; zone text; today date; previous app_private.lot_ranges;
  first_sequence integer; last_sequence integer; reserved app_private.lot_ranges;
begin
  if not app_private.has_active_session() then
    raise exception using errcode='28000',message='active session required';
  end if;
  if p_unit_id is null or p_device_id is null or p_date is null or p_request_id is null
    or p_device_id='00000000-0000-0000-0000-000000000000'::uuid
    or p_request_id='00000000-0000-0000-0000-000000000000'::uuid then
    raise exception using errcode='22023',message='invalid lot allocation request';
  end if;
  select u.organization_id,u.time_zone into organization,zone from public.units u
    where u.id=p_unit_id and u.active;
  if organization is null or not app_private.can_write_unit(p_unit_id,'validades') then
    raise exception using errcode='42501',message='unit lot allocation denied';
  end if;
  -- Match the sync lock order: organization first, then the unit/day allocator.
  perform pg_advisory_xact_lock(hashtextextended(organization::text,0));
  perform pg_advisory_xact_lock(hashtextextended('lot:'||p_unit_id::text||':'||p_date::text,0));
  select * into previous from app_private.lot_ranges where request_id=p_request_id;
  if found then
    if previous.owner_id is distinct from auth.uid() then
      raise exception using errcode='42501',message='lot allocation request belongs to another user';
    end if;
    if previous.unit_id<>p_unit_id or previous.device_id<>p_device_id or previous.local_date<>p_date then
      raise exception using errcode='22023',message='lot allocation request id reused';
    end if;
    reserved:=previous;
  else
    today:=(statement_timestamp() at time zone zone)::date;
    if p_date not between today and today+7 then
      raise exception using errcode='22023',message='lot date must be today through the next seven unit-local days';
    end if;
    select greatest(coalesce((select c.next_sequence from app_private.lot_sequence_counters c
      where c.unit_id=p_unit_id and c.local_date=p_date),1),
      coalesce((select max(a.end_sequence)+1 from app_private.lot_ranges a
        where a.organization_id=organization and a.unit_id=p_unit_id and a.local_date=p_date),1),
      coalesce(max(case when upper(btrim(r.body->>'codigo')) ~ ('^L-'||to_char(p_date,'DDMM')||'-[0-9]{2,3}$')
        then split_part(upper(btrim(r.body->>'codigo')),'-',3)::integer end),0)+1)
      into first_sequence
    from public.synced_records r
    where r.organization_id=organization and r.unit_id=p_unit_id and r.entity='lote'
      and app_private.lot_local_time(r.body->>'manipuladoEmIso',zone)::date=p_date;
    if first_sequence>999 then
      raise exception using errcode='54000',message='daily lot sequence exhausted';
    end if;
    last_sequence:=least(first_sequence+98,999);
    insert into app_private.lot_ranges(request_id,organization_id,unit_id,owner_id,device_id,local_date,unit_zone,start_sequence,end_sequence)
      values(p_request_id,organization,p_unit_id,auth.uid(),p_device_id,p_date,zone,first_sequence,last_sequence)
      returning * into reserved;
    insert into app_private.lot_sequence_counters(organization_id,unit_id,local_date,next_sequence)
      values(organization,p_unit_id,p_date,last_sequence+1)
      on conflict(unit_id,local_date) do update set next_sequence=excluded.next_sequence;
  end if;
  return jsonb_build_object('reservaId',reserved.id,'unidadeId',reserved.unit_id,'data',reserved.local_date,
    'inicio',reserved.start_sequence,'fim',reserved.end_sequence,'timeZone',reserved.unit_zone);
end $$;
revoke all on function public.reserve_lot_range(uuid,uuid,date,uuid) from public,anon,service_role,
  saniflow_document_validator,saniflow_evidence_validator,saniflow_billing_worker;
grant execute on function public.reserve_lot_range(uuid,uuid,date,uuid) to authenticated;

create function app_private.claim_lot_code() returns trigger
language plpgsql security definer set search_path='' as $$
declare zone text; day date; v_code text; claimed uuid; existing public.synced_records;
begin
  if tg_op='UPDATE' and old.entity='lote' and new.entity<>'lote' then
    raise exception using errcode='22023',message='issued lot identity is immutable';
  end if;
  if new.entity<>'lote' then return new; end if;
  if tg_op='INSERT' then
    select * into existing from public.synced_records r where r.organization_id=new.organization_id
      and r.entity=new.entity and r.record_id=new.record_id;
    if found then
      select coalesce((select a.unit_zone from app_private.lot_ranges a
        where a.id=app_private.json_uuid(existing.body->'reservaId')
          and a.organization_id=existing.organization_id and a.unit_id=existing.unit_id),u.time_zone)
        into zone from public.units u where u.id=existing.unit_id and u.organization_id=existing.organization_id;
      if new.unit_id is distinct from existing.unit_id or new.body->>'codigo' is distinct from existing.body->>'codigo'
        or app_private.lot_instant(new.body->>'manipuladoEmIso',zone) is distinct from app_private.lot_instant(existing.body->>'manipuladoEmIso',zone)
        or new.body->>'reservaId' is distinct from existing.body->>'reservaId' then
        raise exception using errcode='22023',message='issued lot identity is immutable';
      end if;
      return new;
    end if;
  end if;
  if tg_op='UPDATE' and old.entity='lote' then
    select coalesce((select a.unit_zone from app_private.lot_ranges a
      where a.id=app_private.json_uuid(old.body->'reservaId')
        and a.organization_id=old.organization_id and a.unit_id=old.unit_id),u.time_zone)
      into zone from public.units u where u.id=old.unit_id and u.organization_id=old.organization_id;
    if new.unit_id is distinct from old.unit_id or new.organization_id is distinct from old.organization_id
      or new.body->>'codigo' is distinct from old.body->>'codigo'
      or app_private.lot_instant(new.body->>'manipuladoEmIso',zone) is distinct from app_private.lot_instant(old.body->>'manipuladoEmIso',zone)
      or new.body->>'reservaId' is distinct from old.body->>'reservaId' then
      raise exception using errcode='22023',message='issued lot identity is immutable';
    end if;
    return new;
  end if;
  select time_zone into zone from public.units where id=new.unit_id and organization_id=new.organization_id;
  select a.unit_zone into zone from app_private.lot_ranges a where a.id=app_private.json_uuid(new.body->'reservaId')
    and a.organization_id=new.organization_id and a.unit_id=new.unit_id;
  if not found then select time_zone into zone from public.units where id=new.unit_id and organization_id=new.organization_id; end if;
  day:=app_private.lot_local_time(new.body->>'manipuladoEmIso',zone)::date;
  v_code:=upper(btrim(new.body->>'codigo'));
  if day is null or v_code is null then raise exception using errcode='22023',message='invalid issued lot identity'; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.organization_id::text,0));
  perform pg_advisory_xact_lock(hashtextextended('lot:'||new.unit_id::text||':'||day::text,0));
  insert into app_private.lot_code_claims(organization_id,unit_id,local_date,code,record_id)
    values(new.organization_id,new.unit_id,day,v_code,new.record_id)
    on conflict(unit_id,local_date,code) do nothing;
  select record_id into claimed from app_private.lot_code_claims
    where unit_id=new.unit_id and local_date=day and code=v_code;
  if claimed is distinct from new.record_id then
    raise exception using errcode='23505',message='lot code already issued in unit and date',constraint='lot_code_unit_day_unique';
  end if;
  return new;
end $$;
create trigger claim_issued_lot_code before insert or update on public.synced_records
for each row execute function app_private.claim_lot_code();

-- Preserve the old wire body. Only the validation copy converts ISO instants
-- to UTC local timestamps, so expiry comparison remains correct across offsets.
create function app_private.lot_instant(p_value text,p_zone text) returns timestamptz
language plpgsql immutable set search_path='' as $$
declare local_time timestamp;
begin
  local_time:=app_private.lot_local_time(p_value,p_zone);
  if local_time is null then return null; end if;
  if p_value ~ '([Zz]|[+-][0-9]{2}:[0-9]{2})$' then return p_value::timestamptz; end if;
  return local_time at time zone p_zone;
end $$;

alter function app_private.record_contract_error(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid)
  rename to record_contract_before_lot_ranges;
create function app_private.record_contract_error(p_entity text,p_body jsonb,p_old jsonb,
  p_organization uuid,p_unit uuid,p_record uuid,p_type text,p_actor uuid) returns text
language plpgsql stable set search_path='' as $$
declare validation_body jsonb:=p_body; zone text; reserved_zone text; day date; seq integer; claim app_private.lot_ranges;
  started timestamptz; expires timestamptz; v_code text; error text;
begin
  if p_entity='lote' then
    select u.time_zone into zone from public.units u where u.id=p_unit and u.organization_id=p_organization;
    select a.unit_zone into reserved_zone from app_private.lot_ranges a where a.id=app_private.json_uuid(p_body->'reservaId')
      and a.organization_id=p_organization and a.unit_id=p_unit
      and(p_old is not null or(a.owner_id=auth.uid() and a.owner_id=p_actor));
    if found then zone:=reserved_zone; end if;
    started:=app_private.lot_instant(p_body->>'manipuladoEmIso',zone);
    expires:=app_private.lot_instant(p_body->>'venceEmIso',zone);
    if started is null or expires is null or expires<started then return 'LOTE_INVALIDO'; end if;
    day:=app_private.lot_local_time(p_body->>'manipuladoEmIso',zone)::date;
    validation_body:=p_body||jsonb_build_object(
      'manipuladoEmIso',to_char(started at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US'),
      'venceEmIso',to_char(expires at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US'));
    if p_old is not null and (p_body->>'codigo' is distinct from p_old->>'codigo'
      or started is distinct from app_private.lot_instant(p_old->>'manipuladoEmIso',zone)
      or p_body->>'reservaId' is distinct from p_old->>'reservaId') then
      return 'LOTE_IDENTIDADE_IMUTAVEL';
    end if;
    error:=app_private.record_contract_before_lot_ranges(p_entity,validation_body,p_old,p_organization,p_unit,p_record,p_type,p_actor);
    if error is not null then return error; end if;
    -- An ATUALIZACAO with base zero may create a fresh offline record too.
    if p_old is null then
      if p_body->>'autorId' is not null and app_private.json_uuid(p_body->'autorId') is distinct from p_actor then return 'AUTORIA_INVALIDA'; end if;
      if app_private.json_uuid(p_body->'reservaId') is null then return 'FAIXA_DE_LOTE_OBRIGATORIA'; end if;
      select * into claim from app_private.lot_ranges a where a.id=app_private.json_uuid(p_body->'reservaId')
        and a.organization_id=p_organization and a.unit_id=p_unit and a.owner_id=auth.uid() and a.owner_id=p_actor
        and a.local_date=day;
      if not found then return 'FAIXA_DE_LOTE_INVALIDA'; end if;
      v_code:=p_body->>'codigo';
      if v_code !~ ('^L-'||to_char(day,'DDMM')||'-[0-9]{2,3}$') then return 'FAIXA_DE_LOTE_INVALIDA'; end if;
      seq:=split_part(v_code,'-',3)::integer;
      if seq not between claim.start_sequence and claim.end_sequence
        or v_code<>('L-'||to_char(day,'DDMM')||'-'||lpad(seq::text,case when seq<100 then 2 else 3 end,'0')) then
        return 'FAIXA_DE_LOTE_INVALIDA';
      end if;
      if exists(select 1 from app_private.lot_code_claims c where c.organization_id=p_organization
        and c.unit_id=p_unit and c.local_date=day and c.code=upper(btrim(v_code)) and c.record_id<>p_record) then
        return 'LOTE_CODIGO_DUPLICADO';
      end if;
    end if;
  else
    return app_private.record_contract_before_lot_ranges(p_entity,p_body,p_old,p_organization,p_unit,p_record,p_type,p_actor);
  end if;
  return null;
end $$;

-- The input validator prepares a whole batch before writing. Run its mutation
-- core per item so two different lot IDs in the same batch cannot claim one
-- printed code; the second conflict is an explicit rejection, not a lost batch.
alter function app_private.apply_sync_batch_internal(jsonb) rename to apply_sync_before_lot_claims;
create function app_private.apply_sync_batch_internal(p_changes jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare item jsonb; result jsonb; accepted jsonb:='[]'::jsonb; rejected jsonb:='[]'::jsonb; violated text;
begin
  for item in select value from jsonb_array_elements(p_changes) loop
    begin
      result:=app_private.apply_sync_before_lot_claims(jsonb_build_array(item));
      accepted:=accepted||coalesce(result->'aceitos','[]'::jsonb);
      rejected:=rejected||coalesce(result->'recusados','[]'::jsonb);
    exception when unique_violation then
      get stacked diagnostics violated=constraint_name;
      if violated is distinct from 'lot_code_unit_day_unique' then raise; end if;
      rejected:=rejected||jsonb_build_array(jsonb_build_object('id',coalesce(item->>'id',''),'motivo','LOTE_CODIGO_DUPLICADO'));
    end;
  end loop;
  return jsonb_build_object('aceitos',accepted,'recusados',rejected);
end $$;

revoke all on function app_private.lot_local_time(text,text),app_private.lot_instant(text,text),app_private.immutable_lot_allocation(),
  app_private.claim_lot_code(),app_private.record_contract_before_lot_ranges(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid),
  app_private.record_contract_error(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid),app_private.apply_sync_before_lot_claims(jsonb),
  app_private.apply_sync_batch_internal(jsonb) from public,anon,authenticated,service_role,
  saniflow_document_validator,saniflow_evidence_validator,saniflow_billing_worker;

-- Authoritative display metadata stays outside the immutable record body.
-- The snapshot already selected authorized rows. This helper also binds both
-- reservation and fallback unit to the row's organization/unit explicitly.
create function app_private.lot_snapshot_zone(p_organization uuid,p_unit uuid,p_body jsonb)
returns text language sql stable security definer set search_path='' as $$
  select coalesce((select a.unit_zone from app_private.lot_ranges a
    where a.id=app_private.json_uuid(p_body->'reservaId')
      and a.organization_id=p_organization and a.unit_id=p_unit),u.time_zone)
  from public.units u where u.id=p_unit and u.organization_id=p_organization;
$$;
revoke all on function app_private.lot_snapshot_zone(uuid,uuid,jsonb) from public,anon,authenticated,service_role,
  saniflow_document_validator,saniflow_evidence_validator,saniflow_billing_worker;

create or replace function app_private.portal_snapshot_json_inner() returns json
language sql stable security definer set search_path='' set jit=off as $$
  with authorized_units as materialized (
    select u.id,om.role in('responsavelTecnica','nutricionista') as manager,
      app_private.effective_read_modules(um.modules) as modules
    from public.units u
    join public.organizations o on o.id=u.organization_id and o.status='active'
    join public.organization_memberships om on om.organization_id=u.organization_id
      and om.user_id=auth.uid() and om.status='active'
    left join public.unit_memberships um on um.organization_id=u.organization_id
      and um.unit_id=u.id and um.user_id=auth.uid() and um.active
    where app_private.has_active_session() and u.active
      and(om.role in('responsavelTecnica','nutricionista')
        or(om.role in('equipeCozinha','cliente') and um.user_id is not null))
  ), visible_records as materialized(
    select r.entity,r.record_id,r.organization_id,r.unit_id,r.version,
      case when scope.manager then r.body else r.body_without_costs end as body,r.updated_at
    from public.synced_records r join authorized_units scope on scope.id=r.unit_id
    where not r.is_deleted and(scope.manager or(case when r.entity='anexo' then 'visitas'
      else app_private.module_for_entity(r.entity) end)=any(scope.modules))
      and case when r.entity in('resposta_de_visita','nao_conformidade','anexo') then
        app_private.record_parent_visible(r.organization_id,r.unit_id,r.entity,r.record_id,r.body) else true end
  ), grouped as(
    select r.entity,json_agg(case when r.entity='lote' then json_build_object('id',r.record_id,'unidadeId',r.unit_id,'versao',r.version,
      'corpo',r.body,'atualizadoEm',r.updated_at,'timeZone',app_private.lot_snapshot_zone(r.organization_id,r.unit_id,r.body))
      else json_build_object('id',r.record_id,'unidadeId',r.unit_id,'versao',r.version,
      'corpo',r.body,'atualizadoEm',r.updated_at) end order by r.updated_at desc,r.record_id) as items
    from visible_records r group by r.entity
  ) select json_build_object('geradoEm',statement_timestamp(),'registros',
      coalesce((select json_object_agg(entity,items) from grouped),'{}'::json));
$$;
commit;
