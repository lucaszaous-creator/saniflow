// Plano de ação em 5W2H (G17 de docs/varredura-concorrentes-2026-10-28.md).
//
// Na não conformidade, o quê, quem e quando já existiam (acaoCorretiva,
// responsavel, prazoIso). Por quê, onde, como e quanto são opcionais:
//   porQue                 texto até 500
//   onde                   texto até 200
//   como                   texto até 1000
//   custoEstimadoCentavos  inteiro de 0 a 10^10 (R$ 100 milhões)
// O banco recusa o resto com ACAO_CORRETIVA_INVALIDA
// (infra/supabase/migrations/20261030160000_5w2h_e_referencia.sql); este
// arquivo é a mesma regra no servidor local e nos testes, e o núcleo
// (core/.../relatorio/Acao5W2H.kt) confere os mesmos casos
// (core/src/test/resources/acao-5w2h-casos.json).

export const LIMITES_5W2H=Object.freeze({porQue:500,onde:200,como:1000,custoMaximoCentavos:10_000_000_000});

const ausente=valor=>valor===undefined||valor===null;
const textoOk=(valor,maximo)=>ausente(valor)||(typeof valor==='string'&&valor.length<=maximo);

/** Devolve null ou ACAO_CORRETIVA_INVALIDA para o corpo resultante da não conformidade. */
export function acao5w2hError(corpo){
  if(!corpo||typeof corpo!=='object')return null;
  if(!textoOk(corpo.porQue,LIMITES_5W2H.porQue)||!textoOk(corpo.onde,LIMITES_5W2H.onde)||!textoOk(corpo.como,LIMITES_5W2H.como))return 'ACAO_CORRETIVA_INVALIDA';
  const custo=corpo.custoEstimadoCentavos;
  if(!ausente(custo)&&!(Number.isInteger(custo)&&custo>=0&&custo<=LIMITES_5W2H.custoMaximoCentavos))return 'ACAO_CORRETIVA_INVALIDA';
  return null;
}
