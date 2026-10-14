-- Resolve lot metadata in bulk within the same MVCC snapshot; keep all live access checks.
begin;
-- JSON wire bodies are derived from the same source row, not a permission cache.
alter table public.synced_records add column wire_body json generated always as (body::json) stored;
alter table public.synced_records add column wire_body_public json generated always as (
 (app_private.without_financial_fields(body)||case when entity='insumo' then '{"custoOculto":true}'::jsonb else '{}'::jsonb end)::json
) stored;
create index record_versions_lot_first_idx on public.record_versions(organization_id,unit_id,record_id)
 where entity='lote' and version=1;
create or replace function app_private.portal_snapshot_json_inner() returns json
language sql stable security definer set search_path='' set jit=off as $$
  with authorized_units as materialized (
    select u.id,u.time_zone,om.role in('responsavelTecnica','nutricionista') as manager,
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
      case when scope.manager then r.wire_body else r.wire_body_public end as body,r.updated_at,scope.time_zone
    from public.synced_records r join authorized_units scope on scope.id=r.unit_id
    where not r.is_deleted and(scope.manager or(case when r.entity='anexo' then 'visitas'
      else app_private.module_for_entity(r.entity) end)=any(scope.modules))
      and case when r.entity in('resposta_de_visita','nao_conformidade','anexo') then
        app_private.record_parent_visible(r.organization_id,r.unit_id,r.entity,r.record_id,r.body) else true end
  ), grouped as(
    select r.entity,json_agg(case when r.entity='lote' then json_build_object('id',r.record_id,'unidadeId',r.unit_id,'versao',r.version,
      'corpo',r.body,'atualizadoEm',r.updated_at,'timeZone',coalesce(l.unit_zone,r.time_zone),
      'registradoEmMillis',case when r.body->>'criadoEmMillis' is null then floor(extract(epoch from v.server_created_at)*1000)::bigint else null end)
      else row_to_json(dto) end order by r.updated_at desc,r.record_id) as items
    from visible_records r
    cross join lateral(select r.record_id as id,r.unit_id as "unidadeId",r.version as versao,r.body as corpo,r.updated_at as "atualizadoEm") dto
    left join app_private.lot_ranges l on r.entity='lote' and l.id=app_private.json_uuid((r.body->'reservaId')::jsonb)
      and l.organization_id=r.organization_id and l.unit_id=r.unit_id
    left join public.record_versions v on r.entity='lote' and r.body->>'criadoEmMillis' is null
      and v.organization_id=r.organization_id and v.unit_id=r.unit_id and v.entity='lote'
      and v.record_id=r.record_id and v.version=1
    group by r.entity
  ) select json_build_object('geradoEm',statement_timestamp(),'registros',
      coalesce((select json_object_agg(entity,items) from grouped),'{}'::json));
$$;
revoke all on function app_private.portal_snapshot_json_inner() from public,anon,authenticated,service_role,
  saniflow_document_validator,saniflow_evidence_validator,saniflow_billing_worker;


commit;
