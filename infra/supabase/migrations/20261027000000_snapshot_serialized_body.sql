-- Snapshot sem reserializar o corpo a cada leitura.
-- O perfil de carga mostrou que montar o snapshot gasta a maior parte do tempo
-- convertendo 5 mil corpos jsonb em texto. As colunas abaixo guardam o mesmo
-- corpo já serializado, gerado pelo banco junto com a linha (mesma versão MVCC,
-- não aceita valor do cliente). Sessão, tenant, módulo e pai continuam
-- verificados a cada leitura; nenhuma autorização fica em cache.
begin;
alter table public.synced_records
  add column body_wire json generated always as (body::json) stored,
  add column body_without_costs_wire json generated always as ((
    app_private.without_financial_fields(body)
    ||case when entity='insumo' then '{"custoOculto":true}'::jsonb else '{}'::jsonb end
  )::json) stored;
comment on column public.synced_records.body_wire is
'Database-generated JSON text of body for snapshot output. Same content and MVCC version as body; cannot be supplied by a client.';
comment on column public.synced_records.body_without_costs_wire is
'Database-generated JSON text of body_without_costs for snapshot output. Same expression as body_without_costs; cannot be supplied by a client.';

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
      case when scope.manager then r.body_wire else r.body_without_costs_wire end as body,r.updated_at,
      case when r.entity='lote' then case when scope.manager then r.body else r.body_without_costs end end as lot_body
    from public.synced_records r join authorized_units scope on scope.id=r.unit_id
    where not r.is_deleted and(scope.manager or(case when r.entity='anexo' then 'visitas'
      else app_private.module_for_entity(r.entity) end)=any(scope.modules))
      and case when r.entity in('resposta_de_visita','nao_conformidade','anexo') then
        app_private.record_parent_visible(r.organization_id,r.unit_id,r.entity,r.record_id,r.body) else true end
  ), grouped as(
    select r.entity,json_agg(case when r.entity='lote' then json_build_object('id',r.record_id,'unidadeId',r.unit_id,'versao',r.version,
      'corpo',r.body,'atualizadoEm',r.updated_at,'timeZone',app_private.lot_snapshot_zone(r.organization_id,r.unit_id,r.lot_body),
      'registradoEmMillis',case when r.lot_body->>'criadoEmMillis' is null then
        app_private.lot_record_registered_at(r.organization_id,r.unit_id,r.record_id) else null end)
      else json_build_object('id',r.record_id,'unidadeId',r.unit_id,'versao',r.version,
      'corpo',r.body,'atualizadoEm',r.updated_at) end order by r.updated_at desc,r.record_id) as items
    from visible_records r group by r.entity
  ) select json_build_object('geradoEm',statement_timestamp(),'registros',
      coalesce((select json_object_agg(entity,items) from grouped),'{}'::json));
$$;
revoke all on function app_private.portal_snapshot_json_inner() from public,anon,authenticated,service_role,
  saniflow_document_validator,saniflow_evidence_validator,saniflow_billing_worker;
commit;
