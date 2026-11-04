import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { localIds } from '../scripts/localhost-app.mjs';
import { contaLocal } from './lotes-locais.mjs';

// QR da etiqueta (/l/<id>, 20261104100000_rastreio_do_lote): sem login, só o
// que a etiqueta imprime; com login, quem etiquetou, descongelamentos e histórico.

test('resumo público do lote não traz nome de pessoa e o histórico pede sessão',async()=>{
  const {app,headers,enviar,novoLote}=await contaLocal();
  try{
    const congelado=await novoLote('2026-11-04',{conservacao:'CONGELADO',venceEmIso:'2027-02-02T23:59',autorNome:'Carla Cozinha'});
    const movimento=randomUUID();
    let r=await enviar({entidade:'movimento_de_lote',registroId:movimento,tipo:'criacao',versaoBase:0,corpo:JSON.stringify({id:movimento,loteId:congelado.id,unidadeId:localIds.unit,
      tipo:'ETIQUETA_EMITIDA',detalhe:'Etiqueta em PDF · 2 cópias · Etiqueta 60 × 40 mm',temperatura:null,autorId:localIds.user,autorNome:'Carla Cozinha',emMillis:Date.now(),latitude:null,longitude:null})});
    assert.equal(r.aceitos?.length,1,JSON.stringify(r));
    const descongelado=await novoLote('2026-11-10',{conservacao:'DESCONGELAMENTO',venceEmIso:'2026-11-11T08:00',loteDeOrigemId:congelado.id,congeladoEmIso:'2026-11-04T14:20'});

    const publico=await app.inject({url:`/v1/publico/lote/${congelado.id}`});
    assert.equal(publico.statusCode,200,publico.body);
    assert.equal(publico.headers['x-robots-tag'],'noindex, nofollow');
    const resumo=publico.json();
    assert.deepEqual({produto:resumo.produto,codigo:resumo.codigo,unidade:resumo.unidade,conservacao:resumo.conservacao,venceEmIso:resumo.venceEmIso,baixado:resumo.baixado},
      {produto:'Arroz cozido',codigo:congelado.codigo,unidade:'Cozinha local de teste',conservacao:'CONGELADO',venceEmIso:'2027-02-02T23:59',baixado:false});
    // T4: o servidor grava o nome da sessão, não o que o aparelho mandou.
    const QUEM='Responsável técnica · teste local';
    assert.ok(!publico.body.includes('Responsável técnica'),'o resumo público não mostra quem etiquetou');

    assert.equal((await app.inject({url:`/v1/publico/lote/${randomUUID()}`})).statusCode,404);
    assert.equal((await app.inject({url:'/v1/publico/lote/nao-e-uuid'})).statusCode,404);
    assert.equal((await app.inject({url:`/v1/portal/lote/${congelado.id}/historico`,headers:{origin:headers.origin}})).statusCode,401);

    const comSessao=await app.inject({url:`/v1/portal/lote/${congelado.id}/historico`,headers});
    assert.equal(comSessao.statusCode,200,comSessao.body);
    const h=comSessao.json();
    assert.equal(h.autorNome,QUEM);
    assert.deepEqual(h.movimentos.map(m=>[m.tipo,m.autorNome]),[['ETIQUETA_EMITIDA',QUEM]]);
    assert.deepEqual(h.derivados.map(d=>[d.loteId,d.conservacao]),[[descongelado.id,'DESCONGELAMENTO']]);
    const filho=(await app.inject({url:`/v1/portal/lote/${descongelado.id}/historico`,headers})).json();
    assert.equal(filho.origem?.loteId,congelado.id);
    assert.equal((await app.inject({url:`/v1/publico/lote/${descongelado.id}`})).json().congeladoEmIso,'2026-11-04T14:20');
  }finally{await app.close();}
});
