-- Plano de ação em 5W2H (G17) e orientação no item do modelo (G15)
-- de docs/varredura-concorrentes-2026-10-28.md.
--
-- G17 · Não conformidade. O quê, quem e quando já existiam (acaoCorretiva,
-- responsavel, prazoIso). Entram, todos opcionais:
--     porQue                 texto até 500 (causa raiz)
--     onde                   texto até 200
--     como                   texto até 1000
--     custoEstimadoCentavos  inteiro de 0 a 10^10 (R$ 100 milhões)
--   Formato errado é recusado com o ACAO_CORRETIVA_INVALIDA de sempre.
--   A conferência roda DEPOIS da cadeia anterior: quem fecha ou reabre a NC e
--   o grafo de situacaoAcao (T2, 20261029000100) e a autoria da sessão (T4)
--   continuam iguais e vêm primeiro. Os campos não mudam quem pode editar a
--   ação: valem as mesmas regras da ação corretiva.
--
-- G15 · Modelo de visita. Cada item aceita `referencia`, opcional: texto de 1
--   a 500 caracteres com a orientação para quem responde ("como avaliar").
--   Caractere de controle só tabulação e quebra de linha. Fica dentro de
--   roteiro_contract_error, então vale para criação, rascunho e nova versão,
--   pelo app e pelo portal, com o mesmo ROTEIRO_INVALIDO. Publicado continua
--   imutável; a RDC 216 do sistema não muda. Foto de referência fica de fora:
--   o modelo é JSON sincronizado sem unidade, e o anexo de hoje é evidência
--   de unidade e visita (20261003011000_evidence_access) — não há caminho
--   seguro para guardar imagem no modelo sem embutir base64.
--
-- Mesmo estilo das anteriores: renomeia e embrulha. As mesmas regras estão em
-- api/src/acao-5w2h.js e api/src/roteiros.js (servidor local e testes) e no
-- núcleo (core/.../relatorio/Acao5W2H.kt, ItemDeRoteiro.referencia).
-- Mostrar ao proprietário antes de rodar em banco real.
begin;

-- ---------------------------------------------------------------------------
-- G17 · 5W2H na não conformidade
-- ---------------------------------------------------------------------------
create function app_private.acao_5w2h_texto_ok(p_value jsonb, p_max integer) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(p_value), 'null') = 'null'
      or (jsonb_typeof(p_value) = 'string' and char_length(p_value #>> '{}') <= p_max);
$$;

create function app_private.acao_5w2h_ok(p_body jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select app_private.acao_5w2h_texto_ok(p_body->'porQue', 500)
     and app_private.acao_5w2h_texto_ok(p_body->'onde', 200)
     and app_private.acao_5w2h_texto_ok(p_body->'como', 1000)
     and (coalesce(jsonb_typeof(p_body->'custoEstimadoCentavos'), 'null') = 'null'
          or (jsonb_typeof(p_body->'custoEstimadoCentavos') = 'number'
              and (p_body->>'custoEstimadoCentavos') ~ '^[0-9]{1,11}$'
              and (p_body->>'custoEstimadoCentavos')::numeric <= 10000000000));
$$;

alter function app_private.record_contract_error(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid)
  rename to _g17_record_contract_before_5w2h;
create function app_private.record_contract_error(p_entity text,p_body jsonb,p_old jsonb,
  p_organization uuid,p_unit uuid,p_record uuid,p_type text,p_actor uuid) returns text
language plpgsql stable security invoker set search_path='' as $$
declare problem text;
begin
  problem:=app_private._g17_record_contract_before_5w2h(p_entity,p_body,p_old,p_organization,p_unit,p_record,p_type,p_actor);
  if problem is not null then return problem; end if;
  if p_entity='nao_conformidade' and jsonb_typeof(p_body)='object' and not app_private.acao_5w2h_ok(p_body) then
    return 'ACAO_CORRETIVA_INVALIDA';
  end if;
  return null;
end $$;

-- ---------------------------------------------------------------------------
-- G15 · Orientação no item do modelo
-- ---------------------------------------------------------------------------
create function app_private.roteiro_referencias_ok(p_items jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select not exists (
    select 1 from jsonb_array_elements(case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end) i
     where coalesce(jsonb_typeof(i->'referencia'), 'null') <> 'null'
       and (jsonb_typeof(i->'referencia') <> 'string'
            or char_length(i->>'referencia') > 500
            or char_length(btrim(i->>'referencia', E' \t\r\n')) < 1
            or (i->>'referencia') ~ '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]'));
$$;

alter function app_private.roteiro_contract_error(jsonb,uuid) rename to _g15_roteiro_contract_before_referencia;
create function app_private.roteiro_contract_error(p_body jsonb, p_record uuid) returns text
language plpgsql immutable set search_path = '' as $$
declare v_error text;
begin
  v_error := app_private._g15_roteiro_contract_before_referencia(p_body, p_record);
  if v_error is not null then return v_error; end if;
  if not app_private.roteiro_referencias_ok(p_body->'itens') then return 'ROTEIRO_INVALIDO'; end if;
  return null;
end $$;

revoke all on function app_private.acao_5w2h_texto_ok(jsonb,integer), app_private.acao_5w2h_ok(jsonb),
  app_private._g17_record_contract_before_5w2h(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid),
  app_private.record_contract_error(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid),
  app_private.roteiro_referencias_ok(jsonb),
  app_private._g15_roteiro_contract_before_referencia(jsonb,uuid), app_private.roteiro_contract_error(jsonb,uuid)
  from public,anon,authenticated,service_role,saniflow_billing_worker,saniflow_document_validator,saniflow_evidence_validator;

comment on function app_private.roteiro_contract_error(jsonb,uuid) is
'Contrato do modelo de visita, com peso (1 a 5), item crítico, regras (sub-itens existentes, sem ciclo) e orientação do item (referencia, até 500). Recusa com ROTEIRO_INVALIDO.';
commit;
