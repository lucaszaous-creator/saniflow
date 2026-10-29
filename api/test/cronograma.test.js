import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildLocalApp,localCredentials,localIds } from '../scripts/localhost-app.mjs';
import { startLocalTrial } from './local-trial.mjs';

// Cronograma de implantação por cliente (docs/varredura-concorrentes-2026-10-28.md, G4).
const origin='http://localhost:4173';
async function setup(t){const app=await buildLocalApp();t.after(()=>app.close());await startLocalTrial(app);return app;}
async function login(app){
  const response=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:localCredentials});
  assert.equal(response.statusCode,200,response.body);
  return {origin,cookie:response.headers['set-cookie'].map(value=>value.split(';')[0]).join('; '),'x-csrf-token':response.json().csrfToken};
}
const salvar=(app,headers,id,versaoBase,dados)=>app.inject({method:'POST',url:'/v1/portal/gestao/cronograma',headers,payload:{id,versaoBase,dados}});
const ler=async(app,headers)=>(await app.inject({url:'/v1/portal/gestao/cronograma',headers})).json().etapas;

test('etapas com prazo; concluir grava quem e quando; documento vigente sugere a conclusão',async t=>{
  const app=await setup(t),headers=await login(app),cliente=randomUUID();
  await app.inject({method:'POST',url:'/v1/portal/gestao/clientes',headers,payload:{id:cliente,versaoBase:0,dados:{nome:'Rede Sabor',unidades:[localIds.unit]}}});
  const manual=randomUUID(),diag=randomUUID();
  assert.equal((await salvar(app,headers,diag,0,{clienteId:cliente,codigo:'DIAGNOSTICO',titulo:'Diagnóstico inicial',prazo:'2026-11-15',ordem:1})).statusCode,200);
  assert.equal((await salvar(app,headers,manual,0,{clienteId:cliente,codigo:'MANUAL',titulo:'Manual de Boas Práticas',prazo:'2026-11-30',ordem:2})).statusCode,200);
  assert.equal((await salvar(app,headers,randomUUID(),0,{clienteId:randomUUID(),titulo:'Sem cliente'})).statusCode,400);
  assert.equal((await salvar(app,headers,randomUUID(),0,{clienteId:cliente,titulo:'Prazo errado',prazo:'30/11/2026'})).statusCode,400);
  // Sem documento, nada sugerido; com o manual vigente na unidade do cliente, a sugestão aparece.
  assert.equal((await ler(app,headers)).find(e=>e.id===manual).sugestao,null);
  const doc=randomUUID();
  const change={id:randomUUID(),entidade:'documento',registroId:doc,tipo:'criacao',corpo:JSON.stringify({id:doc,unidadeId:localIds.unit,titulo:'Manual de Boas Práticas',tipo:'MANUAL_BOAS_PRATICAS',versao:1,emitidoEmIso:'2026-10-01',venceEmIso:'2027-10-01'}),criadaEmMillis:Date.now(),versaoBase:0};
  const gravado=await app.inject({method:'POST',url:'/v1/portal/alteracao',headers,payload:change});
  assert.equal(gravado.statusCode,200,gravado.body);
  assert.match((await ler(app,headers)).find(e=>e.id===manual).sugestao,/Manual de Boas Práticas vigente/);
  // Concluir grava quem está na sessão; versão antiga é recusada.
  const concluida=await salvar(app,headers,manual,1,{concluida:true});
  assert.equal(concluida.statusCode,200,concluida.body);
  assert.ok(concluida.json().registro.concluidaEmMillis);assert.ok(concluida.json().registro.concluidaPorNome);
  assert.equal(concluida.json().registro.sugestao,null);
  assert.equal((await salvar(app,headers,manual,1,{concluida:false})).statusCode,409);
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/gestao/cronograma/excluir',headers,payload:{id:diag,versaoBase:1}})).statusCode,200);
  assert.deepEqual((await ler(app,headers)).map(e=>e.id),[manual]);
});
