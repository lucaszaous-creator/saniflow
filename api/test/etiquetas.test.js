import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { localIds } from '../scripts/localhost-app.mjs';
import { contaLocal } from './lotes-locais.mjs';

// Etiquetas com registro (docs/plano-ondas-1-4.md, item 14).
// 1) O conteúdo da etiqueta no portal (site/portal/etiquetas.js) segue os
//    mesmos casos do núcleo Kotlin (core/src/test/resources/etiqueta-casos.json).
// 2) O servidor aceita registrar a emissão no lote (etiquetasImpressas e o
//    movimento) e o snapshot traz o que a etiqueta precisa; a validade continua
//    imutável (T5).

async function regrasDoPortal(){
  const codigo=await readFile(new URL('../../site/portal/etiquetas.js',import.meta.url),'utf8');
  const janela={};
  runInNewContext(codigo,{window:janela,Intl,Date,Number,String,Math,Object,Array,Set,Map,Promise,RegExp,JSON,Infinity});
  return janela.BopraEtiquetas.regras;
}
// Arrays criados no contexto do vm têm outro protótipo: compara pelo JSON.
const simples=valor=>JSON.parse(JSON.stringify(valor));
const casos=async()=>JSON.parse(await readFile(new URL('../../core/src/test/resources/etiqueta-casos.json',import.meta.url),'utf8'));

test('conteúdo da etiqueta igual ao do núcleo',async()=>{
  const regras=await regrasDoPortal(),c=await casos();
  assert.equal(c.casos.length,8);
  for(const caso of c.casos){
    const conteudo=regras.conteudo(caso.dados,caso.formato);
    assert.equal(conteudo.cabecalho,caso.conteudo.cabecalho,caso.nome);
    assert.deepEqual(simples(conteudo.titulo),caso.conteudo.titulo,caso.nome);
    assert.deepEqual(simples(conteudo.campos),caso.conteudo.campos,caso.nome);
    assert.deepEqual(simples(conteudo.alergicos),caso.conteudo.alergicos,caso.nome);
    assert.equal(conteudo.rodape,caso.conteudo.rodape,caso.nome);
    assert.deepEqual(simples(conteudo.avisos),caso.conteudo.avisos,caso.nome);
  }
  assert.deepEqual(simples(Object.keys(regras.FORMATOS)),Object.keys(c.formatos));
  for(const [chave,f] of Object.entries(c.formatos))for(const [campo,valor] of Object.entries(f))assert.equal(regras.FORMATOS[chave][campo],valor,`${chave}.${campo}`);
});

test('hora com fuso vira hora local da unidade; norma estadual só onde vale',async()=>{
  const regras=await regrasDoPortal();
  assert.equal(regras.isoLocal('2026-10-28T17:20:00.000Z','America/Sao_Paulo'),'2026-10-28T14:20');
  assert.equal(regras.isoLocal('2026-10-28T14:20','America/Sao_Paulo'),'2026-10-28T14:20');
  assert.equal(regras.isoLocal('2026-10-28','America/Sao_Paulo'),'2026-10-28');
  assert.equal(regras.normasPara('sp'),'RDC 216/2004 · CVS 5/2013');
  assert.equal(regras.normasPara('RJ'),'RDC 216/2004');
  const fichas=[{id:'v1',substituiVersao:null,insumoIds:['ovo']},{id:'v2',substituiVersao:'v1',insumoIds:['leite','farinha']}];
  const insumos=new Map([['leite',{alergenicos:['LEITE'],podeConter:[]}],['farinha',{alergenicos:['TRIGO'],podeConter:['SOJA','LEITE']}],['ovo',{alergenicos:['OVOS'],podeConter:[]}]]);
  const r=regras.alergicosDoProduto(fichas,insumos);
  assert.deepEqual(simples(r),{alergenicos:['LEITE','TRIGO'],podeConter:['SOJA']});
});

test('prazo após descongelar vem da regra DESCONGELAMENTO do produto',async()=>{
  const regras=await regrasDoPortal();
  assert.deepEqual(simples(regras.aposDescongelarDoProduto({DESCONGELAMENTO:{quantidade:72,unidade:'HORAS',base:'FIM_DO_DESCONGELAMENTO'}})),{quantidade:72,unidade:'HORAS'});
  assert.equal(regras.aposDescongelarDoProduto({CONGELADO:{quantidade:90,unidade:'DIAS'}}),null);
  assert.equal(regras.aposDescongelarDoProduto({DESCONGELAMENTO:{quantidade:0,unidade:'HORAS'}}),null);
  assert.equal(regras.aposDescongelarDoProduto(undefined),null);
});

test('servidor registra a emissão no lote e o snapshot traz o que a etiqueta precisa',async()=>{
  const {app,enviar,snapshot,novoLote}=await contaLocal();
  try{
    const {id}=await novoLote('2026-10-28');
    const movimento=randomUUID();
    let r=await enviar({entidade:'movimento_de_lote',registroId:movimento,tipo:'criacao',versaoBase:0,corpo:JSON.stringify({id:movimento,loteId:id,unidadeId:localIds.unit,tipo:'ETIQUETA_EMITIDA',detalhe:'Etiqueta em PDF · 2 cópias · Etiqueta 60 × 40 mm',temperatura:null,autorId:localIds.user,autorNome:'x',emMillis:Date.now(),latitude:null,longitude:null})});
    assert.equal(r.aceitos?.length,1,JSON.stringify(r));
    r=await enviar({entidade:'lote',registroId:id,tipo:'atualizacao',versaoBase:1,corpo:JSON.stringify({unidadeId:localIds.unit,etiquetasImpressas:2})});
    assert.equal(r.aceitos?.length,1,JSON.stringify(r));
    // T5 continua valendo: a validade não muda junto com a contagem.
    r=await enviar({entidade:'lote',registroId:id,tipo:'atualizacao',versaoBase:2,corpo:JSON.stringify({unidadeId:localIds.unit,etiquetasImpressas:3,venceEmIso:'2026-11-30T23:59'})});
    assert.equal(r.recusados?.[0]?.motivo,'LOTE_VALIDADE_IMUTAVEL',JSON.stringify(r));
    const lote=(await snapshot()).lots.find(l=>l._recordId===id);
    assert.equal(lote._etiquetas,2);
    assert.equal(lote._conservacao,'RESFRIADO');
    assert.equal(lote._manipuladoEmIso,'2026-10-28T14:20');
    assert.equal(lote._venceEmIso,'2026-10-28T23:59');
    assert.equal(lote._baixaMotivo,null);
  }finally{await app.close();}
});
