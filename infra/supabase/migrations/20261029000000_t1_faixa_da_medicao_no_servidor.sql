-- T1 (rodada de testes de 28/10/2026): a medição nova não grava mais faixa e
-- avaliação inventadas pelo cliente. Vale para a rota de sincronização e para
-- o portal quando o corpo traz acaoCorretiva (os dois passam por aqui).
--   * minimo/maximo precisam ser a faixa atual do equipamento ou a de uma
--     versão anterior dele em public.record_versions: o app sem rede guarda a
--     faixa da hora da leitura, e essa leitura continua válida;
--   * dentroDaFaixa precisa ser o que se calcula com a leitura e essa faixa.
-- A regra do alerta por e-mail (claim_temperature_alerts) não muda: ela passa
-- a ler uma avaliação que o servidor conferiu.
begin;
alter function app_private.record_contract_error(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid)
  rename to _t1_record_contract_before_reading_range;
create function app_private.record_contract_error(p_entity text,p_body jsonb,p_old jsonb,
  p_organization uuid,p_unit uuid,p_record uuid,p_type text,p_actor uuid) returns text
language plpgsql stable security invoker set search_path='' as $$
declare problem text; equipment uuid; reading numeric; low numeric; high numeric;
begin
  problem:=app_private._t1_record_contract_before_reading_range(p_entity,p_body,p_old,p_organization,p_unit,p_record,p_type,p_actor);
  if problem is not null then return problem; end if;
  -- Só a criação: a ação corretiva posterior não altera a leitura (MEDICAO_IMUTAVEL).
  if p_entity='medicao' and p_old is null and jsonb_typeof(p_body)='object' then
    equipment:=app_private.json_uuid(p_body->'equipamentoId');
    if equipment is null
      or jsonb_typeof(p_body->'leitura') is distinct from 'number'
      or coalesce(jsonb_typeof(p_body->'minimo'),'null') not in('number','null')
      or coalesce(jsonb_typeof(p_body->'maximo'),'null') not in('number','null') then
      return 'MEDICAO_FAIXA_DIVERGENTE';
    end if;
    reading:=(p_body->>'leitura')::numeric;
    low:=(p_body->>'minimo')::numeric;
    high:=(p_body->>'maximo')::numeric;
    if (low is null and high is null) or not exists(
      select 1 from(
        select r.body from public.synced_records r
         where r.organization_id=p_organization and r.unit_id=p_unit
           and r.entity='equipamento' and r.record_id=equipment
        union all
        select v.body from public.record_versions v
         where v.organization_id=p_organization and v.unit_id=p_unit
           and v.entity='equipamento' and v.record_id=equipment
      ) faixa(body)
      where app_private.try_numeric(faixa.body->>'minimo') is not distinct from low
        and app_private.try_numeric(faixa.body->>'maximo') is not distinct from high) then
      return 'MEDICAO_FAIXA_DIVERGENTE';
    end if;
    if jsonb_typeof(p_body->'dentroDaFaixa') is distinct from 'boolean'
      or (p_body->>'dentroDaFaixa')::boolean is distinct from
         ((low is null or reading>=low) and (high is null or reading<=high)) then
      return 'MEDICAO_AVALIACAO_DIVERGENTE';
    end if;
  end if;
  return null;
end $$;
revoke all on function app_private._t1_record_contract_before_reading_range(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid),
  app_private.record_contract_error(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid)
  from public,anon,authenticated,service_role,
    saniflow_document_validator,saniflow_evidence_validator,saniflow_billing_worker;
commit;
