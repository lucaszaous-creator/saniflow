-- Registration time is server metadata, never the captured/manipulated time.
-- Preserve stored bodies, submitted bodies, hashes and historical versions.
begin;
create function app_private.lot_record_registered_at(p_organization uuid,p_unit uuid,p_record uuid)
returns bigint language sql stable security definer set search_path='' as $$
  select floor(extract(epoch from v.server_created_at)*1000)::bigint
  from public.record_versions v
  where v.organization_id=p_organization and v.unit_id=p_unit and v.entity='lote'
    and v.record_id=p_record and v.version=1;
$$;
revoke all on function app_private.lot_record_registered_at(uuid,uuid,uuid) from public,anon,authenticated,service_role,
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
      'corpo',r.body,'atualizadoEm',r.updated_at,'timeZone',app_private.lot_snapshot_zone(r.organization_id,r.unit_id,r.body),
      'registradoEmMillis',case when r.body->>'criadoEmMillis' is null then
        app_private.lot_record_registered_at(r.organization_id,r.unit_id,r.record_id) else null end)
      else json_build_object('id',r.record_id,'unidadeId',r.unit_id,'versao',r.version,
      'corpo',r.body,'atualizadoEm',r.updated_at) end order by r.updated_at desc,r.record_id) as items
    from visible_records r group by r.entity
  ) select json_build_object('geradoEm',statement_timestamp(),'registros',
      coalesce((select json_object_agg(entity,items) from grouped),'{}'::json));
$$;
revoke all on function app_private.portal_snapshot_json_inner() from public,anon,authenticated,service_role,
  saniflow_document_validator,saniflow_evidence_validator,saniflow_billing_worker;

-- Optional source metadata may remain absent/null. Values supplied by a writer
-- must decode consistently; do not manufacture captured time or attribution.
create function app_private.valid_lot_optional_metadata(p_body jsonb) returns boolean
language sql immutable security invoker set search_path='' as $$
  select coalesce(
    (p_body->'criadoEmMillis' is null or p_body->'criadoEmMillis'='null'::jsonb
      or(jsonb_typeof(p_body->'criadoEmMillis')='number'
        and app_private.try_bigint(p_body->>'criadoEmMillis') between 0 and 4102444800000))
    and(p_body->'autorId' is null or p_body->'autorId'='null'::jsonb
      or(jsonb_typeof(p_body->'autorId')='string'
        and lower(p_body->>'autorId')=app_private.json_uuid(p_body->'autorId')::text))
    and(p_body->'autorNome' is null or p_body->'autorNome'='null'::jsonb
      or(jsonb_typeof(p_body->'autorNome')='string' and length(btrim(p_body->>'autorNome')) between 1 and 200))
    and(p_body->'autorRegistro' is null or p_body->'autorRegistro'='null'::jsonb
      or(jsonb_typeof(p_body->'autorRegistro')='string' and length(p_body->>'autorRegistro')<=128)),false);
$$;
alter function app_private.record_contract_error(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid)
  rename to record_contract_before_lot_optionals;
create function app_private.record_contract_error(p_entity text,p_body jsonb,p_old jsonb,
  p_organization uuid,p_unit uuid,p_record uuid,p_type text,p_actor uuid) returns text
language plpgsql stable security invoker set search_path='' as $$
begin
  if p_entity='lote' and jsonb_typeof(p_body)='object'
    and not app_private.valid_lot_optional_metadata(p_body) then return 'LOTE_METADATA_INVALIDA'; end if;
  return app_private.record_contract_before_lot_optionals(p_entity,p_body,p_old,p_organization,p_unit,p_record,p_type,p_actor);
end $$;
revoke all on function app_private.valid_lot_optional_metadata(jsonb),
  app_private.record_contract_before_lot_optionals(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid),
  app_private.record_contract_error(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid)
  from public,anon,authenticated,service_role,
    saniflow_document_validator,saniflow_evidence_validator,saniflow_billing_worker;
commit;
