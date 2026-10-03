-- Derived record data shares the source row and its MVCC version.
-- Session, tenant, module and parent authorization remain live on every read.
begin;
alter table public.synced_records add column body_without_costs jsonb generated always as (
  app_private.without_financial_fields(body)
  ||case when entity='insumo' then '{"custoOculto":true}'::jsonb else '{}'::jsonb end
) stored;
comment on column public.synced_records.body_without_costs is
'Database-generated financial-free body. Recomputed with its source row; cannot be supplied by a client. Does not cache authorization.';

create or replace view public.accessible_synced_records with(security_barrier=true) as
select r.organization_id,r.unit_id,r.entity,r.record_id,r.version,
  case when app_private.is_organization_manager(r.organization_id) then r.body
    else r.body_without_costs end as body,
  r.is_deleted,r.last_change_id,r.updated_by,r.updated_at
from public.synced_records r
where app_private.has_active_session()
  and case when r.entity='anexo' then app_private.can_read_evidence(r.record_id)
    else app_private.can_read_record(r.unit_id,r.entity) end
  and app_private.record_parent_visible(r.organization_id,r.unit_id,r.entity,r.record_id,r.body);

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
  ), grouped as(
    select r.entity,json_agg(json_build_object('id',r.record_id,'unidadeId',r.unit_id,'versao',r.version,
      'corpo',case when scope.manager then r.body else r.body_without_costs end,
      'atualizadoEm',r.updated_at) order by r.updated_at desc,r.record_id) as items
    from public.synced_records r join authorized_units scope on scope.id=r.unit_id
    where not r.is_deleted and(scope.manager or(case when r.entity='anexo' then 'visitas'
      else app_private.module_for_entity(r.entity) end)=any(scope.modules))
      and case when r.entity in('resposta_de_visita','nao_conformidade','anexo') then
        app_private.record_parent_visible(r.organization_id,r.unit_id,r.entity,r.record_id,r.body) else true end
    group by r.entity
  ) select json_build_object('geradoEm',statement_timestamp(),'registros',
      coalesce((select json_object_agg(entity,items) from grouped),'{}'::json));
$$;
revoke all on function app_private.portal_snapshot_json_inner() from public,anon,authenticated,service_role,
  saniflow_document_validator,saniflow_evidence_validator,saniflow_billing_worker;
commit;
