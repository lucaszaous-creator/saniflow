import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildLocalApp,localCredentials,localIds } from '../scripts/localhost-app.mjs';
import { startLocalTrial } from './local-trial.mjs';
import { trocarSenhaProvisoria } from './support/troca-de-senha.js';
import { convidarEAceitar } from './support/convite.js';

// Aprovação do gerente em checagem crítica (docs/plano-ondas-1-4.md, item 10).
// A decisão fica fora da medição, que é imutável depois da ação corretiva; o
// simulador espelha infra/supabase/migrations/20261030060000.
const origin='http://localhost:4173',password='MembroLocal123!';
async function setup(t){const app=await buildLocalApp();t.after(()=>app.close());await startLocalTrial(app);return app;}
async function webLogin(app,credentials=localCredentials){
  const response=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:credentials});
  assert.equal(response.statusCode,200,response.body);
  return {origin,cookie:response.headers['set-cookie'].map(value=>value.split(';')[0]).join('; '),'x-csrf-token':response.json().csrfToken};
}
async function bearer(app,credentials){
  const response=await app.inject({method:'POST',url:'/v1/acesso/entrar',payload:credentials});
  assert.equal(response.statusCode,200,response.body);return {authorization:'Bearer '+response.json().token};
}

test('a gestão aprova ou devolve com motivo; a medição com ação continua imutável e a equipe não decide',async t=>{
  const app=await setup(t),admin=await webLogin(app);
  await convidarEAceitar(app,{headers:admin,payload:{operacaoId:randomUUID(),nome:'Rita Equipe',email:'rita@example.invalid',senha:password,perfil:'equipeCozinha',unidades:[{unidadeId:localIds.unit,modulos:['temperaturas']}]}});
  await trocarSenhaProvisoria(app,{email:'rita@example.invalid',senha:password});
  const manager=await bearer(app,localCredentials),team=await bearer(app,{email:'rita@example.invalid',senha:password});
  const make=(registroId,corpo,versaoBase=0)=>({id:randomUUID(),entidade:'MEDICAO',registroId,tipo:versaoBase?'ATUALIZACAO':'CRIACAO',corpo:JSON.stringify({unidadeId:localIds.unit,...corpo}),criadaEmMillis:Date.now(),versaoBase});
  const sync=async(headers,change)=>(await app.inject({method:'POST',url:'/v1/sincronizacao/alteracoes',headers,payload:[change]})).json();
  const equipment='00000000-0000-0000-0000-000000000021',reading=randomUUID(),semAcao=randomUUID();
  const base={equipamentoId:equipment,leitura:9,minimo:0,maximo:4,dentroDaFaixa:false,emMillis:Date.now()};
  assert.equal((await sync(team,make(reading,{...base,acaoCorretiva:'Porta fechada'}))).aceitos.length,1);
  assert.equal((await sync(team,make(semAcao,base))).aceitos.length,1);
  // Imutável depois da ação: nem a equipe nem a gestão reescrevem a ação.
  assert.equal((await sync(team,make(reading,{acaoCorretiva:'Outra ação'},1))).recusados[0].motivo,'MEDICAO_IMUTAVEL');
  assert.equal((await sync(manager,make(reading,{leitura:3},1))).recusados[0].motivo,'MEDICAO_IMUTAVEL');

  const revisar=(headers,body)=>app.inject({method:'POST',url:'/v1/portal/temperaturas/revisao',headers,payload:body});
  const equipeWeb=await webLogin(app,{email:'rita@example.invalid',senha:password});
  assert.equal((await revisar(equipeWeb,{registroId:reading,versaoBase:0,decisao:'APROVADA'})).statusCode,403);
  assert.equal((await revisar(admin,{registroId:semAcao,versaoBase:0,decisao:'APROVADA'})).statusCode,400);
  const semMotivo=await revisar(admin,{registroId:reading,versaoBase:0,decisao:'DEVOLVIDA',motivo:'x'});
  assert.equal(semMotivo.statusCode,400);assert.match(semMotivo.json().erro,/Explique/);
  const devolvida=await revisar(admin,{registroId:reading,versaoBase:0,decisao:'DEVOLVIDA',motivo:'Transferir os alimentos e medir de novo'});
  assert.equal(devolvida.statusCode,200,devolvida.body);
  assert.equal(devolvida.json().revisao.decididoPorId,localIds.user);
  assert.equal((await revisar(admin,{registroId:reading,versaoBase:0,decisao:'APROVADA'})).statusCode,409);

  // O portal mostra a decisão; a equipe lê pelo app.
  const dados=(await app.inject({url:'/v1/portal/snapshot',headers:admin})).json().dados;
  const linha=dados.temperatures.find(item=>item._recordId===reading);
  assert.equal(linha.decision,'DEVOLVIDA');assert.equal(linha.decisionReason,'Transferir os alimentos e medir de novo');assert.equal(linha._reviewVersion,1);
  assert.equal(dados.temperatures.find(item=>item._recordId===semAcao).decision,null);
  const movel=(await app.inject({url:'/v1/revisoes-de-acao',headers:team})).json().revisoes;
  assert.equal(movel[0].decisao,'DEVOLVIDA');assert.ok(movel[0].decididoPorNome.length>0);
  assert.equal((await app.inject({method:'POST',url:'/v1/revisoes-de-acao',headers:team,payload:{registroId:reading,versaoBase:1,decisao:'APROVADA'}})).statusCode,403);
  assert.equal((await app.inject({method:'POST',url:'/v1/revisoes-de-acao',headers:manager,payload:{registroId:reading,versaoBase:1,decisao:'APROVADA'}})).statusCode,200);
});
