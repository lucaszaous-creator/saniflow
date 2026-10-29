import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { localIds } from '../scripts/localhost-app.mjs';
import { contaLocal } from './lotes-locais.mjs';

// Recolhimento (docs/plano-ondas-1-4.md, item 15).
// 1) A regra do portal (site/portal/recall.js) segue os mesmos casos do núcleo
//    Kotlin (core/src/test/resources/recall-casos.json).
// 2) O servidor local aceita a baixa com motivo RECOLHIMENTO, como o banco
//    (20261030070000_recall.sql), recusa motivo desconhecido e o snapshot mostra
//    o motivo na lista de baixas e no lote.

async function regrasDoPortal(){
  const codigo=await readFile(new URL('../../site/portal/recall.js',import.meta.url),'utf8');
  const janela={};
  runInNewContext(codigo,{window:janela,Intl,Date,Number,String,Math,Object,Array,Set,Map,Promise,RegExp,JSON});
  return janela.BopraRecall.regras;
}
// Arrays criados no contexto do vm têm outro protótipo: compara pelo JSON.
const simples=valor=>JSON.parse(JSON.stringify(valor));
const casos=async()=>JSON.parse(await readFile(new URL('../../core/src/test/resources/recall-casos.json',import.meta.url),'utf8'));

test('recolhimento por insumo igual ao do núcleo',async()=>{
  const regras=await regrasDoPortal(),c=await casos();
  assert.equal(c.casos.length,5);
  for(const caso of c.casos){
    const atingidos=regras.porInsumo(caso.insumo,caso.de,caso.ate,c.lotes,c.fichas,c.insumos,c.hoje);
    assert.deepEqual(simples(atingidos.map(a=>({codigo:a.lote.codigo,situacao:a.situacao,fichas:a.fichas}))),caso.atingidos,caso.nome);
  }
  for(const comp of c.composicoes){
    const r=regras.composicao(c.lotes.find(l=>l.id===comp.lote),c.fichas,c.insumos);
    assert.deepEqual(simples(r.fichas),comp.fichas,comp.lote);
    assert.deepEqual(simples(r.insumos),comp.insumos,comp.lote);
  }
  assert.deepEqual(simples(regras.insumosRastreaveis(c.fichas,c.insumos)),c.rastreaveis);
  const o=c.observacao;
  assert.equal(regras.observacaoDaBaixa(o.referencia,o.insumo,o.fornecedor,o.motivo),o.texto);
  assert.equal(regras.referencia('2026-10-28',9,5),'R-20261028-0905');
  assert.deepEqual(simples(Object.entries(regras.SITUACOES).filter(([,s])=>s.selecionavel).map(([k])=>k)),['ATIVO','VENCIDO']);
  assert.deepEqual(simples(regras.porInsumo('   ',null,null,c.lotes,c.fichas,c.insumos,c.hoje)),[]);
});

test('servidor aceita baixa por RECOLHIMENTO, recusa motivo desconhecido e mostra o motivo no snapshot',async()=>{
  const {app,enviar,snapshot,novoLote}=await contaLocal();
  try{
    const {id,codigo}=await novoLote('2026-10-27');
    const baixa={unidadeId:localIds.unit,baixaQuantidade:4,baixaObservacao:'Recolhimento R-20261028-1430 · Insumo: Leite integral',baixaEmMillis:Date.now()};
    let r=await enviar({entidade:'lote',registroId:id,tipo:'atualizacao',versaoBase:1,corpo:JSON.stringify({...baixa,baixaMotivo:'RECALL'})});
    assert.equal(r.recusados?.[0]?.motivo,'BAIXA_INVALIDA',JSON.stringify(r));
    r=await enviar({entidade:'lote',registroId:id,tipo:'atualizacao',versaoBase:1,corpo:JSON.stringify({...baixa,baixaMotivo:'RECOLHIMENTO'})});
    assert.equal(r.aceitos?.length,1,JSON.stringify(r));
    const dados=await snapshot();
    const lote=dados.lots.find(l=>l._recordId===id);
    assert.equal(lote.status,'Baixado');
    assert.equal(lote._baixaMotivo,'RECOLHIMENTO');
    const baixaNaLista=dados.disposals.find(d=>d.lot===codigo);
    assert.equal(baixaNaLista.reason,'Recolhimento (recall)');
    assert.equal(baixaNaLista.isLoss,true);
  }finally{await app.close();}
});
