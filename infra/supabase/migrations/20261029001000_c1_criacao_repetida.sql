-- C1 (rodada de testes de 28/10/2026, Teste 5): o portal gera o id do registro
-- quando o formulário abre; se a resposta da criação se perde e a pessoa salva
-- de novo, chega uma segunda criação com o MESMO registroId e o MESMO corpo,
-- mas com outro id de mudança. Antes ela era recusada (REGISTRO_JA_EXISTE, 422)
-- embora o efeito já estivesse gravado. Agora ela responde "já aplicado": o id
-- da mudança volta em `aceitos`, sem nova versão, sem nova auditoria e sem
-- tocar no registro. Mesmo registroId com corpo diferente continua recusado.
--
-- Renomeia e embrulha a função de gravação atual (seja qual for o corpo dela
-- depois das migrations anteriores); a validação, as permissões, a trava da
-- organização e a gravação continuam todas no núcleo, que roda primeiro.
begin;
alter function public.apply_portal_change(jsonb) rename to _c1_apply_portal_change;
alter function public._c1_apply_portal_change(jsonb) set schema app_private;
revoke all on function app_private._c1_apply_portal_change(jsonb)
  from public,anon,authenticated,service_role,saniflow_billing_worker,
    saniflow_document_validator,saniflow_evidence_validator;

create function public.apply_portal_change(p_change jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  v_result jsonb;
  v_change_id text;
  v_entity text;
  v_record uuid;
  v_unit uuid;
  v_body jsonb;
  v_stored jsonb;
  v_server_keys text[];
begin
  -- O núcleo autentica, exige sessão ativa, valida, confere permissão e
  -- assinatura e trava a organização antes de decidir.
  v_result := app_private._c1_apply_portal_change(p_change);
  v_change_id := p_change->>'id';
  if not exists(select 1 from pg_catalog.jsonb_array_elements(coalesce(v_result->'recusados','[]'::jsonb)) r(item)
                 where r.item->>'id'=v_change_id and r.item->>'motivo'='REGISTRO_JA_EXISTE') then
    return v_result;
  end if;

  v_entity := app_private.normalize_entity(p_change->>'entidade');
  v_record := app_private.try_uuid(p_change->>'registroId');
  v_body := app_private.try_json_object(p_change->>'corpo');
  v_unit := app_private.json_uuid(coalesce(v_body->'unidadeId',v_body->'unitId'));
  if v_entity is null or v_record is null or v_body is null or v_unit is null then
    return v_result;
  end if;

  -- Só a criação original, feita pela mesma pessoa, na mesma unidade, que ela
  -- ainda pode gravar. O núcleo já recusou antes por permissão quando é o caso.
  select rv.submitted_body into v_stored
    from public.record_versions rv
   where rv.entity=v_entity and rv.record_id=v_record and rv.unit_id=v_unit
     and rv.version=1 and rv.change_type='criacao' and rv.actor_id=auth.uid()
     and app_private.can_write_unit(rv.unit_id,app_private.module_for_entity(rv.entity))
   limit 1;
  if v_stored is null then
    return v_result;
  end if;

  -- Campos que o servidor preenche (autoria; faixa e avaliação da medição a
  -- partir do equipamento) não distinguem um pedido do outro. Todo o resto
  -- precisa ser idêntico.
  v_server_keys := array['autorId','autorNome','autorRegistro']
    || case when v_entity='medicao' then array['minimo','maximo','nomeDoEquipamento','dentroDaFaixa'] else '{}'::text[] end;
  if (v_stored - v_server_keys) is distinct from (v_body - v_server_keys) then
    return v_result;
  end if;

  return v_result || pg_catalog.jsonb_build_object(
    'aceitos',coalesce(v_result->'aceitos','[]'::jsonb) || pg_catalog.jsonb_build_array(v_change_id),
    'recusados',coalesce((select pg_catalog.jsonb_agg(r.item) from pg_catalog.jsonb_array_elements(v_result->'recusados') r(item)
                           where not (r.item->>'id'=v_change_id and r.item->>'motivo'='REGISTRO_JA_EXISTE')),'[]'::jsonb));
end $$;
revoke all on function public.apply_portal_change(jsonb)
  from public,anon,service_role,saniflow_billing_worker,saniflow_document_validator,saniflow_evidence_validator;
grant execute on function public.apply_portal_change(jsonb) to authenticated;
comment on function public.apply_portal_change(jsonb) is
'C1: a repetição idêntica de uma criação (mesmo registroId e corpo, outro id de mudança) responde como já aplicada, sem nova versão; corpo diferente continua recusado.';
commit;
