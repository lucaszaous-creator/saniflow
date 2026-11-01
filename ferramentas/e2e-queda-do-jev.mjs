#!/usr/bin/env node
// Decide se uma fatia do e2e falhou só porque o serviço do Jev caiu.
//
// `MODEL_PROVIDER_FAILED` é a chamada ao modelo que não voltou (limite de
// requisições, serviço fora, 120 s sem resposta): nenhuma asserção da página
// chegou a ser julgada. Rodar a fatia inteira de novo na mão custava minutos de
// runner; aqui o CI tenta de novo na hora, uma vez, só os arquivos atingidos.
//
// Quando há qualquer outra falha (asserção, Jev em dúvida, tempo esgotado,
// erro do app), não imprime nada e a fatia fica vermelha: nova tentativa nunca
// esconde teste reprovado.
//
// O arquivo inteiro roda de novo, não só o teste: o servidor começa com o
// estado zerado a cada execução e o teste do Jev confere o que o teste
// anterior do mesmo arquivo criou.
//
// Uso: node ferramentas/e2e-queda-do-jev.mjs <saida>/report.json
// Imprime os arquivos para a nova tentativa, separados por espaço, ou nada.
import { readFileSync } from 'node:fs';

export const QUEDA_DO_JEV = 'MODEL_PROVIDER_FAILED';
const FALHOU = new Set(['failed', 'timed-out', 'timedOut', 'interrupted']);

export function arquivosParaNovaTentativa(relatorio) {
  const run = relatorio?.run;
  if (!run || (Array.isArray(run.errors) && run.errors.length)) return [];
  const falhas = [];
  for (const r of run.results ?? []) {
    if (!FALHOU.has(r.status)) continue;
    falhas.push({ arquivo: r.file, codigo: r.attempts?.at(-1)?.error?.code });
  }
  for (const g of run.serialGroups ?? []) {
    if (!FALHOU.has(g.status)) continue;
    const ultima = g.attempts?.at(-1);
    const codigo = ultima?.error?.code ?? ultima?.members?.find((m) => FALHOU.has(m.status))?.error?.code;
    falhas.push({ arquivo: g.file, codigo });
  }
  if (!falhas.length || falhas.some((f) => f.codigo !== QUEDA_DO_JEV || !f.arquivo)) return [];
  // O setup da sessão entra sozinho em cada execução que precisa dele.
  return [...new Set(falhas.map((f) => f.arquivo).filter((a) => !a.endsWith('.setup.e2e.ts')))].sort();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const caminho = process.argv[2];
  let relatorio = null;
  try { relatorio = JSON.parse(readFileSync(caminho, 'utf8')); } catch { /* sem relatório: falha de verdade */ }
  const arquivos = arquivosParaNovaTentativa(relatorio);
  if (arquivos.length) process.stdout.write(arquivos.join(' '));
}
