-- A missing/empty rule means unavailable legacy/manual information. A supplied
-- rule must be readable by every client; validation never recalculates expiry.
begin;
create function app_private.valid_validity_rule(p_rule jsonb) returns boolean
language sql immutable security invoker set search_path='' as $$
  select coalesce(jsonb_typeof(p_rule)='object'
    and jsonb_typeof(p_rule->'quantidade')='number'
    and app_private.try_bigint(p_rule->>'quantidade') between 1 and 36500
    and p_rule->>'unidade' in('HORAS','DIAS')
    and p_rule->>'base' in('MANIPULACAO','PRODUCAO','ABERTURA','FIM_DO_DESCONGELAMENTO')
    and jsonb_typeof(p_rule->'venceNoFimDoDia')='boolean'
    and (p_rule->>'normaReferencia' is null or(jsonb_typeof(p_rule->'normaReferencia')='string' and length(p_rule->>'normaReferencia')<=2000))
    and (p_rule->>'observacao' is null or(jsonb_typeof(p_rule->'observacao')='string' and length(p_rule->>'observacao')<=2000)),false);
$$;

alter function app_private.record_contract_error(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid)
  rename to record_contract_before_lot_metadata;
create function app_private.record_contract_error(p_entity text,p_body jsonb,p_old jsonb,
  p_organization uuid,p_unit uuid,p_record uuid,p_type text,p_actor uuid) returns text
language plpgsql stable security invoker set search_path='' as $$
begin
  if p_entity='lote' and p_body ? 'regra' and p_body->'regra'<>'{}'::jsonb
    and not app_private.valid_validity_rule(p_body->'regra') then
    return 'LOTE_REGRA_INVALIDA';
  end if;
  return app_private.record_contract_before_lot_metadata(p_entity,p_body,p_old,p_organization,p_unit,p_record,p_type,p_actor);
end $$;
revoke all on function app_private.valid_validity_rule(jsonb),
  app_private.record_contract_before_lot_metadata(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid),
  app_private.record_contract_error(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid)
  from public,anon,authenticated,service_role,
    saniflow_document_validator,saniflow_evidence_validator,saniflow_billing_worker;
commit;
