-- JSON aggregation keeps the same response while avoiding repeated JSONB copies.
-- Authorization is evaluated from current rows for every call; nothing is cached.
begin;
create function app_private.portal_snapshot_json_inner() returns json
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
      'corpo',case when scope.manager then r.body else app_private.without_financial_fields(r.body)
        ||case when r.entity='insumo' then '{"custoOculto":true}'::jsonb else '{}'::jsonb end end,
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

create function public.portal_snapshot_json() returns json
language plpgsql stable security definer set search_path='' set jit=off as $$
begin
  if not app_private.has_active_session() then
    raise exception using errcode='28000',message='active session required';
  end if;
  return app_private.portal_snapshot_json_inner();
end $$;
revoke all on function public.portal_snapshot_json() from public,anon,authenticated,service_role,
  saniflow_document_validator,saniflow_evidence_validator,saniflow_billing_worker;
grant execute on function public.portal_snapshot_json() to authenticated;
comment on function public.portal_snapshot_json() is
'Current caller-scoped snapshot as JSON. Same wire shape and authorization as portal_snapshot(); no cross-request cache.';

-- Preserve the existing SQL JSONB contract through the shared implementation.
create or replace function app_private.portal_snapshot_before_session() returns jsonb
language sql stable security definer set search_path='' set jit=off as $$
  select app_private.portal_snapshot_json_inner()::jsonb;
$$;
revoke all on function app_private.portal_snapshot_before_session() from public,anon,authenticated,service_role,
  saniflow_document_validator,saniflow_evidence_validator,saniflow_billing_worker;
commit;
