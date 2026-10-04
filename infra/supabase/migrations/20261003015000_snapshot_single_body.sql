-- Resolve the allowed body before sorting. Materialization belongs to this
-- single SQL statement and MVCC snapshot; no authorization survives the call.
begin;

-- This helper only maps fixed literals. A parsed SQL-standard body binds its
-- operators at creation, allows inlining and requires no privilege elevation.
create or replace function app_private.module_for_entity(p_entity text)
returns text language sql immutable security invoker
return case p_entity
    when 'produto' then 'validades'
    when 'equipamento' then 'temperaturas'
    when 'local' then 'etiquetagem'
    when 'insumo' then 'fichas'
    when 'unidade' then 'equipe'
    when 'profissional' then 'equipe'
    when 'ficha_tecnica' then 'fichas'
    when 'lote' then 'validades'
    when 'movimento_de_lote' then 'validades'
    when 'medicao' then 'temperaturas'
    when 'resfriamento' then 'temperaturas'
    when 'visita' then 'visitas'
    when 'resposta_de_visita' then 'visitas'
    when 'nao_conformidade' then 'visitas'
    when 'documento' then 'documentos'
    when 'anexo' then 'documentos'
    when 'compromisso' then 'agenda'
    else null
end;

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
    select r.entity,r.record_id,r.unit_id,r.version,
      case when scope.manager then r.body else r.body_without_costs end as body,r.updated_at
    from public.synced_records r join authorized_units scope on scope.id=r.unit_id
    where not r.is_deleted and(scope.manager or(case when r.entity='anexo' then 'visitas'
      else app_private.module_for_entity(r.entity) end)=any(scope.modules))
      and case when r.entity in('resposta_de_visita','nao_conformidade','anexo') then
        app_private.record_parent_visible(r.organization_id,r.unit_id,r.entity,r.record_id,r.body) else true end
  ), grouped as(
    select r.entity,json_agg(json_build_object('id',r.record_id,'unidadeId',r.unit_id,'versao',r.version,
      'corpo',r.body,'atualizadoEm',r.updated_at) order by r.updated_at desc,r.record_id) as items
    from visible_records r group by r.entity
  ) select json_build_object('geradoEm',statement_timestamp(),'registros',
      coalesce((select json_object_agg(entity,items) from grouped),'{}'::json));
$$;
revoke all on function app_private.portal_snapshot_json_inner() from public,anon,authenticated,service_role,
  saniflow_document_validator,saniflow_evidence_validator,saniflow_billing_worker;
commit;
