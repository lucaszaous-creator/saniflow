-- Conta e modelos de visita numa consulta só, para o snapshot do aplicativo.
--
-- O snapshot móvel já busca a conta antes de tudo. Buscar os modelos numa RPC
-- própria somava uma terceira consulta simultânea por pessoa; com cinquenta
-- aparelhos sincronizando ao mesmo tempo, ela esperava atrás dos snapshots
-- pesados no pool de conexões e atrasava cada resposta. Aqui os modelos saem
-- junto da conta, sem ida e volta extra.
begin;

create function public.account_context_roteiros() returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare
  v_conta jsonb;
  v_organizacao uuid;
begin
  v_conta := public.account_context();
  if v_conta is null then return null; end if;
  v_organizacao := nullif(v_conta->'organizacao'->>'id','')::uuid;
  if v_organizacao is null then return v_conta; end if;
  return v_conta || jsonb_build_object('roteiros', public.visit_templates_json(v_organizacao));
end $$;
revoke all on function public.account_context_roteiros() from public,anon,service_role,
  saniflow_billing_worker,saniflow_document_validator,saniflow_evidence_validator;
grant execute on function public.account_context_roteiros() to authenticated;

comment on function public.account_context_roteiros() is
'account_context() mais os modelos de visita da organização (mesmo formato de visit_templates_json), para o snapshot do aplicativo.';
commit;
