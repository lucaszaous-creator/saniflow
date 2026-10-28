-- T2 (rodada de testes de 28/10/2026): fechar uma não conformidade, por
-- qualquer caminho (fechada ou fechadaEmMillis), exige gestor (responsável
-- técnica ou nutricionista), inclusive a NC antiga sem situacaoAcao. Reabrir
-- também. E a situacaoAcao segue um grafo de transições no servidor:
--   (nova)          -> PENDENTE | EM_ANDAMENTO
--   PENDENTE        -> EM_ANDAMENTO
--   EM_ANDAMENTO    -> EM_VERIFICACAO
--   EM_VERIFICACAO  -> CONCLUIDA | EM_ANDAMENTO (só gestor: é a verificação de eficácia)
--   CONCLUIDA       -> (fim)
-- A NC sem situacaoAcao conta como PENDENTE. Ficar no mesmo estado é permitido.
begin;
alter function app_private.record_contract_error(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid)
  rename to _t2_record_contract_before_nc_transitions;
create function app_private.record_contract_error(p_entity text,p_body jsonb,p_old jsonb,
  p_organization uuid,p_unit uuid,p_record uuid,p_type text,p_actor uuid) returns text
language plpgsql stable security invoker set search_path='' as $$
declare problem text; closed_before boolean; closed_after boolean; state_before text; state_after text; manager boolean;
begin
  problem:=app_private._t2_record_contract_before_nc_transitions(p_entity,p_body,p_old,p_organization,p_unit,p_record,p_type,p_actor);
  if problem is not null then return problem; end if;
  if p_entity='nao_conformidade' and jsonb_typeof(p_body)='object' then
    manager:=coalesce(app_private.is_organization_manager(p_organization),false);
    closed_after:=coalesce(p_body->>'fechada','false')='true'
      or coalesce(jsonb_typeof(p_body->'fechadaEmMillis'),'null')<>'null';
    closed_before:=p_old is not null and (coalesce(p_old->>'fechada','false')='true'
      or coalesce(jsonb_typeof(p_old->'fechadaEmMillis'),'null')<>'null');
    if closed_after is distinct from closed_before and not manager then return 'SEM_PERMISSAO'; end if;
    state_after:=coalesce(p_body->>'situacaoAcao','PENDENTE');
    if p_old is null then
      if state_after not in('PENDENTE','EM_ANDAMENTO') then return 'ACAO_TRANSICAO_INVALIDA'; end if;
    else
      state_before:=coalesce(p_old->>'situacaoAcao','PENDENTE');
      if state_before<>state_after then
        if state_before='EM_VERIFICACAO' and not manager then return 'SEM_PERMISSAO'; end if;
        if (state_before,state_after) not in(('PENDENTE','EM_ANDAMENTO'),('EM_ANDAMENTO','EM_VERIFICACAO'),
            ('EM_VERIFICACAO','CONCLUIDA'),('EM_VERIFICACAO','EM_ANDAMENTO')) then
          return 'ACAO_TRANSICAO_INVALIDA';
        end if;
      end if;
    end if;
  end if;
  return null;
end $$;
revoke all on function app_private._t2_record_contract_before_nc_transitions(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid),
  app_private.record_contract_error(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid)
  from public,anon,authenticated,service_role,
    saniflow_document_validator,saniflow_evidence_validator,saniflow_billing_worker;
commit;
