-- Item 15 (recolhimento / recall, docs/plano-ondas-1-4.md): a baixa do lote
-- aceita o motivo RECOLHIMENTO.
--
-- A lista de motivos da baixa vive dentro do núcleo de gravação
-- (app_private.apply_sync_before_lot_claims, a função de 20260927000000 que as
-- migrações seguintes só embrulham). Reescrever aquela função inteira aqui
-- copiaria centenas de linhas que outras migrações já endureceram. Em vez
-- disso, a definição atual é lida do catálogo e só a lista muda: o resto do
-- corpo, o dono, as permissões, o SECURITY DEFINER e o search_path ficam como
-- estão (CREATE OR REPLACE preserva dono e permissões).
--
-- A troca exige achar a lista exatamente uma vez; se a função mudar de forma,
-- a migração para com erro em vez de gravar uma regra pela metade. Rodar de
-- novo não muda nada. Mostrar ao proprietário antes de rodar em banco real.
begin;
do $$
declare
  alvo regprocedure := 'app_private.apply_sync_before_lot_claims(jsonb)'::regprocedure;
  antes constant text := '''DESCARTE_TEMPERATURA'',''DEVOLUCAO'')';
  depois constant text := '''DESCARTE_TEMPERATURA'',''DEVOLUCAO'',''RECOLHIMENTO'')';
  definicao text;
  ocorrencias integer;
begin
  definicao := pg_catalog.pg_get_functiondef(alvo);
  if pg_catalog.strpos(definicao, depois) > 0 then
    return;
  end if;
  ocorrencias := (pg_catalog.length(definicao) - pg_catalog.length(pg_catalog.replace(definicao, antes, ''))) / pg_catalog.length(antes);
  if ocorrencias <> 1 then
    raise exception 'RECALL_LISTA_DE_MOTIVOS_NAO_ENCONTRADA (% ocorrências)', ocorrencias;
  end if;
  execute pg_catalog.replace(definicao, antes, depois);
end $$;
comment on function app_private.apply_sync_before_lot_claims(jsonb) is
  'Núcleo de gravação (20260927000000). Motivos da baixa: CONSUMO, TRANSFERENCIA, DESCARTE_VENCIMENTO, DESCARTE_AVARIA, DESCARTE_TEMPERATURA, DEVOLUCAO e RECOLHIMENTO (20261030070000_recall).';
commit;
