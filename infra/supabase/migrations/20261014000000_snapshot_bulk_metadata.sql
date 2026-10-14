-- Resolve lot metadata in bulk within the same MVCC snapshot; keep all live access checks.
begin;

-- This immutable formatter fixes every session setting affecting timestamp JSON.
-- It caches representation only; authorization is still evaluated on each read.
create function app_private.snapshot_record_wire_v1(p_id uuid,p_unit uuid,p_version bigint,p_body jsonb,p_updated timestamptz)
returns json language sql immutable strict security invoker
set search_path='' set timezone='UTC' set datestyle='ISO, YMD' as $$
 select json_build_object('id',p_id,'unidadeId',p_unit,'versao',p_version,'corpo',p_body,'atualizadoEm',p_updated);
$$;
revoke all on function app_private.snapshot_record_wire_v1(uuid,uuid,bigint,jsonb,timestamptz) from public,anon,authenticated,service_role;
alter table public.synced_records add column wire_record json generated always as (
 app_private.snapshot_record_wire_v1(record_id,unit_id,version,body,updated_at)
) stored;
alter table public.synced_records add column wire_record_public json generated always as (
 app_private.snapshot_record_wire_v1(record_id,unit_id,version,
   app_private.without_financial_fields(body)||case when entity='insumo' then '{"custoOculto":true}'::jsonb else '{}'::jsonb end,updated_at)
) stored;
create index record_versions_lot_first_idx on public.record_versions(organization_id,unit_id,record_id)
 where entity='lote' and version=1;
create or replace function app_private.portal_snapshot_json_inner() returns json
language sql stable security definer set search_path='' set jit=off set work_mem='8MB' as $$
  with authorized_units as materialized (
    select u.id,u.time_zone,om.role in('responsavelTecnica','nutricionista') as manager,
      app_private.effective_read_modules(um.modules) as modules
    from public.units u
    join public.organizations o on o.id=u.organization_id and o.status='active'
    join public.organization_memberships om on om.organization_id=u.organization_id
      and om.user_id=auth.uid() and om.status='active'
    left join public.unit_memberships um on um.organization_id=u.organization_id
      and um.unit_id=u.id and um.user_id=auth.uid() and um.active
    where (select app_private.has_active_session()) and u.active
      and(om.role in('responsavelTecnica','nutricionista')
        or(om.role in('equipeCozinha','cliente') and um.user_id is not null))
  ), visible_records as not materialized(
    select r.entity,r.record_id,r.organization_id,r.unit_id,r.version,
      case when r.entity='lote' then case when scope.manager then r.body else r.body_without_costs end else null end as body,r.updated_at,scope.time_zone,
      case when scope.manager then r.wire_record else r.wire_record_public end as wire
    from public.synced_records r join authorized_units scope on scope.id=r.unit_id
    where not r.is_deleted and(scope.manager or(case when r.entity='anexo' then 'visitas'
      else app_private.module_for_entity(r.entity) end)=any(scope.modules))
      and case when r.entity in('resposta_de_visita','nao_conformidade','anexo') then
        app_private.record_parent_visible(r.organization_id,r.unit_id,r.entity,r.record_id,r.body) else true end
  ), rendered_records as not materialized(
    select r.entity,r.updated_at,r.record_id,case when r.entity='lote' then json_build_object('id',r.record_id,'unidadeId',r.unit_id,'versao',r.version,
      'corpo',r.body,'atualizadoEm',r.updated_at,'timeZone',coalesce(l.unit_zone,r.time_zone),
      'registradoEmMillis',case when r.body->>'criadoEmMillis' is null then floor(extract(epoch from v.server_created_at)*1000)::bigint else null end)
      else r.wire end as wire
    from visible_records r
    left join app_private.lot_ranges l on r.entity='lote' and l.id=case when r.entity='lote' then app_private.json_uuid(r.body->'reservaId') else null end
      and l.organization_id=r.organization_id and l.unit_id=r.unit_id
    left join public.record_versions v on case when r.entity='lote' then r.body->>'criadoEmMillis' is null else false end
      and v.organization_id=r.organization_id and v.unit_id=r.unit_id and v.entity='lote'
      and v.record_id=r.record_id and v.version=1
    -- Project the authorized wire value before sorting, without a tuplestore.
    offset 0
  ), grouped as(
    select entity,json_agg(wire) as items
    from (select entity,wire from rendered_records
      order by entity,updated_at desc,record_id) ordered_records
    group by entity
  ) select json_build_object('geradoEm',statement_timestamp(),'registros',
      coalesce((select json_object_agg(entity,items) from grouped),'{}'::json));
$$;
revoke all on function app_private.portal_snapshot_json_inner() from public,anon,authenticated,service_role,
  saniflow_document_validator,saniflow_evidence_validator,saniflow_billing_worker;


commit;
