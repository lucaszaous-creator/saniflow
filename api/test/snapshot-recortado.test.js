import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildLocalApp,localCredentials,localIds } from '../scripts/localhost-app.mjs';
import { mkdtemp,rm,readFile,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startLocalTrial } from './local-trial.mjs';

// Tarefa 2 do relatório de desempenho de 02/11: snapshot do portal com janela
// (?dias=), delta com lápides (?desde=) e histórico paginado. Sem os parâmetros
// novos, o snapshot do portal e o do app respondem como antes.
const origin='http://localhost:4173',DIA=86_400_000,equipamento='00000000-0000-0000-0000-000000000021';
async function login(app){
  const response=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:localCredentials});
  assert.equal(response.statusCode,200,response.body);
  return {origin,cookie:response.headers['set-cookie'].map(value=>value.split(';')[0]).join('; '),'x-csrf-token':response.json().csrfToken};
}
const change=(entity,id,body,{base=0,tipo}={})=>({id:randomUUID(),entidade:entity,registroId:id,tipo:tipo||(base?'ATUALIZACAO':'CRIACAO'),
  corpo:JSON.stringify({unidadeId:localIds.unit,...body}),criadaEmMillis:Date.now(),versaoBase:base});
const medicao=(leitura,emMillis)=>({equipamentoId:equipamento,leitura,minimo:0,maximo:4,emMillis,turno:'MANHA',dentroDaFaixa:leitura<=4});
const lote=(codigo,extra={})=>({produtoId:'00000000-0000-0000-0000-000000000020',nomeDoProduto:'Arroz cozido',codigo,condicao:'RESFRIADO',quantidade:2,unidadeDeMedida:'kg',
  manipuladoEmIso:'2026-07-01T10:00:00-03:00',venceEmIso:'2026-07-04T23:59:00-03:00',...extra});

async function cenario(t){
  const directory=await mkdtemp(join(tmpdir(),'bopra-recorte-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const statePath=join(directory,'state.json');
  let app=await buildLocalApp({statePath});
  await startLocalTrial(app);
  let headers=await login(app);
  const send=async payload=>{const r=await app.inject({method:'POST',url:'/v1/portal/alteracao',headers,payload});assert.equal(r.statusCode,200,r.body);};
  const ids={velha:randomUUID(),nova:randomUUID(),loteAberto:randomUUID(),loteBaixado:randomUUID(),loteBaixadoNovo:randomUUID(),produto:randomUUID()};
  await send(change('medicao',ids.velha,medicao(3,Date.now())));
  await send(change('lote',ids.loteAberto,lote('L-ABERTO')));
  await send(change('lote',ids.loteBaixado,lote('L-BAIXADO',{baixaEmMillis:Date.now(),baixaMotivo:'CONSUMO',baixaQuantidade:2})));
  await send(change('produto',ids.produto,{nome:'Feijão',categoria:'Preparações',ativo:true}));
  await send(change('medicao',ids.nova,medicao(9,Date.now())));
  await send(change('lote',ids.loteBaixadoNovo,lote('L-BAIXADO-NOVO',{baixaEmMillis:Date.now(),baixaMotivo:'DESCARTE_AVARIA',baixaQuantidade:1})));
  await app.close();
  // Envelhece 120 dias a medição, os dois lotes e o produto, como se viessem de antes.
  const state=JSON.parse(await readFile(statePath,'utf8')),velho=Date.now()-120*DIA;
  for(const rows of Object.values(state.records))for(const row of rows)if([ids.velha,ids.loteAberto,ids.loteBaixado,ids.produto].includes(row.id)){
    row.atualizadoEm=new Date(velho).toISOString();
    if(row.corpo.emMillis)row.corpo.emMillis=velho;
    if(row.corpo.baixaEmMillis)row.corpo.baixaEmMillis=velho;
  }
  await writeFile(statePath,JSON.stringify(state));
  app=await buildLocalApp({statePath});t.after(()=>app.close());
  headers=await login(app);
  return {app,headers:()=>headers,send,ids};
}

test('sem parâmetros o snapshot do portal e o do app seguem completos, como antes',async t=>{
  const {app,headers,ids}=await cenario(t);
  const portal=(await app.inject({url:'/v1/portal/snapshot',headers:headers()})).json();
  assert.deepEqual(new Set(portal.dados.temperatures.map(row=>row._recordId)),new Set([ids.velha,ids.nova]));
  assert.equal(portal.janela,undefined);assert.equal(portal.delta,undefined);
  assert.ok(portal.dados.labels.every(row=>!('_recordId' in row)),'formato antigo sem campo novo');
  const mobile=await app.inject({method:'POST',url:'/v1/acesso/entrar',payload:localCredentials});
  const snapshot=(await app.inject({url:'/v1/sincronizacao/snapshot',headers:{authorization:'Bearer '+mobile.json().token}})).json();
  assert.deepEqual(new Set(snapshot.registros.medicao.map(row=>row.id)),new Set([ids.velha,ids.nova]));
  assert.equal(snapshot.registros.lote.length,3);
});

test('?dias=90 recorta medição e lote baixado e mantém lote aberto e cadastros',async t=>{
  const {app,headers,ids}=await cenario(t);
  const r=await app.inject({url:'/v1/portal/snapshot?dias=90',headers:headers()});
  assert.equal(r.statusCode,200,r.body);
  const {dados,janela}=r.json();
  assert.equal(janela.dias,90);assert.ok(Number.isFinite(Date.parse(janela.geradoEm)));
  assert.ok(Math.abs(Date.parse(janela.desde)-(Date.now()-90*DIA))<60_000);
  assert.deepEqual(janela.entidades,['medicao','resposta_de_visita','lote_baixado','movimento_de_lote']);
  assert.deepEqual(dados.temperatures.map(row=>row._recordId),[ids.nova]);
  assert.deepEqual(new Set(dados.lots.map(row=>row._recordId)),new Set([ids.loteAberto,ids.loteBaixadoNovo]));
  assert.deepEqual(dados.disposals.map(row=>row._recordId),[ids.loteBaixadoNovo]);
  assert.ok(dados.labels.every(row=>typeof row._recordId==='string'));
  assert.ok(dados.products.some(row=>row._recordId===ids.produto),'cadastro antigo vem sempre');
  assert.ok(Array.isArray(dados.units)&&dados.units.length===1&&dados.units[0].daily);
  for(const query of ['dias=0','dias=401','dias=abc','dias=90&desde=2026-01-01T00:00:00Z','desde=ontem','desde='+encodeURIComponent(new Date(Date.now()+DIA).toISOString())]){
    const bad=await app.inject({url:'/v1/portal/snapshot?'+query,headers:headers()});
    assert.equal(bad.statusCode,400,query);assert.equal(bad.json().codigo,'PARAMETROS_INVALIDOS');
  }
});

test('?desde= traz só o que mudou, os cadastros inteiros e a exclusão como lápide',async t=>{
  const {app,headers,send,ids}=await cenario(t);
  const base=(await app.inject({url:'/v1/portal/snapshot?dias=90',headers:headers()})).json();
  const desde=base.janela.geradoEm;
  const outra=randomUUID();
  await send(change('medicao',outra,medicao(2,Date.now())));
  await send(change('produto',ids.produto,{nome:'Feijão',ativo:true},{base:1,tipo:'EXCLUSAO'}));
  const r=await app.inject({url:'/v1/portal/snapshot?desde='+encodeURIComponent(desde),headers:headers()});
  assert.equal(r.statusCode,200,r.body);
  const {dados,delta}=r.json();
  assert.equal(delta.desde,desde);assert.ok(Number.isFinite(Date.parse(delta.geradoEm)));
  assert.deepEqual(dados.units.map(unit=>unit.id),[localIds.unit],'units vem completo, para unidade nova aparecer');
  assert.ok(dados.temperatures.some(row=>row._recordId===outra));
  assert.ok(!dados.temperatures.some(row=>row._recordId===ids.velha),'medição antiga não volta');
  assert.ok(!dados.lots.some(row=>row._recordId===ids.loteAberto),'lote sem mudança não volta');
  assert.deepEqual(delta.excluidos.map(row=>[row.entidade,row.id,row.excluido]),[['produto',ids.produto,true]]);
  assert.ok(Array.isArray(dados.products)&&Array.isArray(dados.team)&&typeof dados.writeModules==='object');
});

test('histórico paginado por período, com cursor, limite e validação',async t=>{
  const {app,headers,ids}=await cenario(t);
  const dia=ms=>new Date(ms-3*3600_000).toISOString().slice(0,10);
  const de=dia(Date.now()-130*DIA),ate=dia(Date.now());
  const page1=await app.inject({url:`/v1/portal/registros?entidade=medicao&de=${de}&ate=${ate}&limite=1`,headers:headers()});
  assert.equal(page1.statusCode,200,page1.body);
  const um=page1.json();
  assert.equal(um.itens.length,1);assert.equal(um.itens[0]._recordId,ids.nova,'mais recente primeiro');
  assert.equal(um.itens[0].value,9);assert.equal(um.registros[0].id,ids.nova);assert.ok(um.proximoCursor);
  const page2=(await app.inject({url:`/v1/portal/registros?entidade=medicao&de=${de}&ate=${ate}&limite=1&cursor=${um.proximoCursor}`,headers:headers()})).json();
  assert.deepEqual(page2.itens.map(row=>row._recordId),[ids.velha]);assert.equal(page2.proximoCursor,null);
  const recente=(await app.inject({url:`/v1/portal/registros?entidade=medicao&de=${dia(Date.now()-DIA)}&ate=${ate}&unidade=${localIds.unit}`,headers:headers()})).json();
  assert.deepEqual(recente.itens.map(row=>row._recordId),[ids.nova]);
  const lotes=(await app.inject({url:`/v1/portal/registros?entidade=lote&de=${de}&ate=${ate}`,headers:headers()})).json();
  assert.equal(lotes.itens.length,3);
  for(const query of [`entidade=visita&de=${de}&ate=${ate}`,`entidade=medicao&de=${de}&ate=${ate}&limite=501`,`entidade=medicao&de=${de}&ate=${ate}&limite=0`,
    `entidade=medicao&de=2025-01-01&ate=2026-02-06`,`entidade=medicao&de=${ate}&ate=${de}`,`entidade=medicao&de=2026-02-30&ate=${ate}`,
    `entidade=medicao&de=${de}&ate=${ate}&cursor=abc`,`entidade=medicao&de=${de}&ate=${ate}&visita=${randomUUID()}`,`entidade=medicao&de=${de}&ate=${ate}&extra=1`]){
    const bad=await app.inject({url:'/v1/portal/registros?'+query,headers:headers()});
    assert.equal(bad.statusCode,400,query);assert.equal(bad.json().codigo,'PARAMETROS_INVALIDOS');
  }
  assert.equal((await app.inject({url:`/v1/portal/registros?entidade=medicao&de=${de}&ate=${ate}`,headers:{origin}})).statusCode,401);
});
