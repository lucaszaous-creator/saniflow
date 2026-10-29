-- Peso, item crítico e regras nos modelos de visita
-- (G1 e G2 de docs/varredura-concorrentes-2026-10-28.md).
--
--   * Cada item do modelo aceita, todos opcionais:
--       peso       inteiro de 1 a 5 (ausente = 1);
--       critico    boolean (não conforme reprova a visita);
--       condicoes  até duas regras, uma por resposta:
--                  [{"quando":{"resposta":"NAO_CONFORME"|"CONFORME"},
--                    "entao":{"exigirFoto":bool,"exigirComentario":bool,"exigirAcao":bool,"mostrarItens":[ids]}}]
--     Regra sem efeito, chave desconhecida, gatilho repetido, regra em item de
--     texto ou foto, sub-item repetido ou o próprio item são recusados.
--   * No modelo inteiro: todo sub-item citado existe no modelo e as ligações
--     "mostra" não formam ciclo.
--   * Tudo isso entra em app_private.roteiro_contract_error, então vale para
--     criação, rascunho e nova versão, pelo app e pelo portal, com o mesmo
--     ROTEIRO_INVALIDO de antes. Publicado continua imutável: peso e regras só
--     chegam numa nova versão, e as versões antigas (sem os campos) seguem com
--     peso 1, sem regra, e a mesma nota.
--   * A nota da visita continua vindo do app (`score` de 0 a 100, já conferido
--     no contrato da visita); o servidor não recalcula a nota nem confere as
--     pendências do encerramento hoje, e esta migration não muda isso.
--
-- Mesmo estilo das anteriores: renomeia e embrulha a função atual. As mesmas
-- regras estão em api/src/nota-da-visita.js (servidor local e testes) e no
-- núcleo (core/.../checklist/CondicoesDoRoteiro.kt).
begin;

-- Formato de peso, item crítico e regras de um item, sem olhar os outros itens.
create function app_private.roteiro_item_regras_ok(p_item jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  v_peso jsonb; v_condicoes jsonb; v_regra jsonb; v_entao jsonb; v_mostra jsonb;
  v_gatilhos text[] := '{}'; v_efeito boolean;
begin
  if p_item is null or jsonb_typeof(p_item) <> 'object' then return false; end if;
  v_peso := p_item->'peso';
  if not app_private.roteiro_absent(v_peso)
     and not (case when jsonb_typeof(v_peso) = 'number' then (v_peso #>> '{}')::numeric in (1,2,3,4,5) else false end) then return false; end if;
  if not app_private.roteiro_absent(p_item->'critico') and jsonb_typeof(p_item->'critico') <> 'boolean' then return false; end if;
  v_condicoes := p_item->'condicoes';
  if app_private.roteiro_absent(v_condicoes) then return true; end if;
  if jsonb_typeof(v_condicoes) <> 'array' or jsonb_array_length(v_condicoes) > 2 then return false; end if;
  if jsonb_array_length(v_condicoes) > 0 and coalesce(p_item->>'tipo','conformidade') in ('texto','foto') then return false; end if;
  for v_regra in select value from jsonb_array_elements(v_condicoes) loop
    if jsonb_typeof(v_regra) <> 'object'
       or (v_regra - array['quando','entao']::text[]) <> '{}'::jsonb
       or jsonb_typeof(v_regra->'quando') is distinct from 'object'
       or ((v_regra->'quando') - 'resposta') <> '{}'::jsonb
       or jsonb_typeof(v_regra->'quando'->'resposta') is distinct from 'string'
       or v_regra->'quando'->>'resposta' not in ('NAO_CONFORME','CONFORME')
       or v_regra->'quando'->>'resposta' = any(v_gatilhos)
       or jsonb_typeof(v_regra->'entao') is distinct from 'object'
       or ((v_regra->'entao') - array['exigirFoto','exigirComentario','exigirAcao','mostrarItens']::text[]) <> '{}'::jsonb then
      return false;
    end if;
    v_gatilhos := v_gatilhos || (v_regra->'quando'->>'resposta');
    v_entao := v_regra->'entao';
    if (not app_private.roteiro_absent(v_entao->'exigirFoto') and jsonb_typeof(v_entao->'exigirFoto') <> 'boolean')
       or (not app_private.roteiro_absent(v_entao->'exigirComentario') and jsonb_typeof(v_entao->'exigirComentario') <> 'boolean')
       or (not app_private.roteiro_absent(v_entao->'exigirAcao') and jsonb_typeof(v_entao->'exigirAcao') <> 'boolean') then
      return false;
    end if;
    v_mostra := v_entao->'mostrarItens';
    if not app_private.roteiro_absent(v_mostra) then
      if jsonb_typeof(v_mostra) <> 'array' or jsonb_array_length(v_mostra) > 50 then return false; end if;
      if exists (select 1 from jsonb_array_elements(v_mostra) m
                  where jsonb_typeof(m) <> 'string' or char_length(m #>> '{}') not between 1 and 128) then return false; end if;
      if (select count(distinct lower(m #>> '{}')) from jsonb_array_elements(v_mostra) m) <> jsonb_array_length(v_mostra) then return false; end if;
      if exists (select 1 from jsonb_array_elements(v_mostra) m where lower(m #>> '{}') = lower(p_item->>'id')) then return false; end if;
    end if;
    v_efeito := coalesce(v_entao->'exigirFoto' = 'true'::jsonb, false)
      or coalesce(v_entao->'exigirComentario' = 'true'::jsonb, false)
      or coalesce(v_entao->'exigirAcao' = 'true'::jsonb, false)
      or (jsonb_typeof(v_mostra) = 'array' and jsonb_array_length(v_mostra) > 0);
    if not coalesce(v_efeito, false) then return false; end if;
  end loop;
  return true;
end $$;

-- Itens do modelo: formato de cada um, sub-itens que existem e nenhum ciclo.
create function app_private.roteiro_regras_error(p_items jsonb) returns text
language plpgsql immutable set search_path = '' as $$
declare v_ciclo boolean;
begin
  if jsonb_typeof(p_items) is distinct from 'array' then return 'ROTEIRO_INVALIDO'; end if;
  if exists (select 1 from jsonb_array_elements(p_items) i where not app_private.roteiro_item_regras_ok(i)) then
    return 'ROTEIRO_INVALIDO';
  end if;
  with recursive arestas as (
    select distinct lower(i->>'id') as origem, lower(m #>> '{}') as destino
      from jsonb_array_elements(p_items) i,
           jsonb_array_elements(case when jsonb_typeof(i->'condicoes') = 'array' then i->'condicoes' else '[]'::jsonb end) c,
           jsonb_array_elements(case when jsonb_typeof(c->'entao'->'mostrarItens') = 'array' then c->'entao'->'mostrarItens' else '[]'::jsonb end) m
  ), alcance(origem, destino) as (
    select origem, destino from arestas
    union
    select a.origem, e.destino from alcance a join arestas e on e.origem = a.destino
  )
  select exists (select 1 from arestas e
                  where e.destino not in (select lower(j->>'id') from jsonb_array_elements(p_items) j))
      or exists (select 1 from alcance where origem = destino)
    into v_ciclo;
  return case when v_ciclo then 'ROTEIRO_INVALIDO' end;
end $$;

alter function app_private.roteiro_contract_error(jsonb,uuid) rename to _pc_roteiro_contract_before_regras;
create function app_private.roteiro_contract_error(p_body jsonb, p_record uuid) returns text
language plpgsql immutable set search_path = '' as $$
declare v_error text;
begin
  v_error := app_private._pc_roteiro_contract_before_regras(p_body, p_record);
  if v_error is not null then return v_error; end if;
  return app_private.roteiro_regras_error(p_body->'itens');
end $$;

revoke all on function app_private.roteiro_item_regras_ok(jsonb), app_private.roteiro_regras_error(jsonb),
  app_private._pc_roteiro_contract_before_regras(jsonb,uuid), app_private.roteiro_contract_error(jsonb,uuid)
  from public,anon,authenticated,service_role,saniflow_billing_worker,saniflow_document_validator,saniflow_evidence_validator;

comment on function app_private.roteiro_contract_error(jsonb,uuid) is
'Contrato do modelo de visita, com peso (1 a 5), item crítico e regras (sub-itens existentes, sem ciclo). Recusa com ROTEIRO_INVALIDO.';
commit;
