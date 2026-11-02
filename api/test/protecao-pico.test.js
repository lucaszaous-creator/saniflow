import test from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/server.js';
import { result,databaseUnavailable } from '../src/postgres/database.js';

// Tarefa 3 do relatório de 02/11: no máximo 3 snapshots ao mesmo tempo por
// processo (o excedente recebe 503 com Retry-After: 2 e SNAPSHOT_OCUPADO) e
// banco ou pool indisponível vira 503 BANCO_INDISPONIVEL, nunca 500.
const origin='http://localhost:4173',user='00000000-0000-4000-8000-000000000001',org='00000000-0000-4000-8000-000000000010';
const env={NODE_ENV:'test',WEB_ORIGINS:origin,PASSWORD_RECOVERY_URL:origin+'/portal/',COOKIE_SECURE:'false'};
const cookie='__Host-sf_access='+'a'.repeat(43)+'; __Host-sf_refresh='+'r'.repeat(43);
const fora=()=>Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'),{code:'ECONNREFUSED'});

function fakeBackend({snapshot=async()=>({geradoEm:new Date().toISOString(),registros:{}}),sessao='ok',unidades='ok'}={}){
  return {createClient:(headers,signal)=>{
    const query={select:()=>query,eq:()=>query,in:()=>query,order:()=>query,limit:()=>query,
      then:(resolve,reject)=>result(async()=>{if(unidades==='fora')throw fora();return [];},signal).then(resolve,reject)};
    return {
      auth:{
        setSession:()=>result(async()=>{if(sessao==='fora')throw fora();return {session:{access_token:'a'.repeat(43),refresh_token:'r'.repeat(43),expires_in:900,expires_at:Math.floor(Date.now()/1000)+900}};},signal),
        getUser:()=>Promise.resolve({data:{user:{id:user,email:'rt@example.invalid',app_metadata:{}},sessionId:'s'},error:null})
      },
      rpc:(name)=>result(async()=>{
        if(name==='account_context')return {id:user,nome:'RT',perfil:'responsavelTecnica',organizacao:{id:org,nome:'Org'}};
        if(name==='portal_snapshot_json')return snapshot();
        return [];
      },signal),
      from:()=>query
    };
  },close:async()=>{}};
}
async function app(t,options,extra={}){
  const instance=await buildApp({env,logger:false,environmentValidator:()=>{},backendImplementation:fakeBackend(options),documentStoreImplementation:null,evidenceStoreImplementation:null,...extra});
  t.after(()=>instance.close());return instance;
}
const pedir=instance=>instance.inject({url:'/v1/portal/snapshot',headers:{origin,cookie}});

test('o quarto snapshot simultâneo recebe 503 SNAPSHOT_OCUPADO com Retry-After: 2; depois a vaga volta',async t=>{
  let abrir;const portao=new Promise(resolve=>{abrir=resolve;});let entraram=0;
  const instance=await app(t,{snapshot:async()=>{entraram++;await portao;return {geradoEm:new Date().toISOString(),registros:{}};}});
  const tres=[pedir(instance),pedir(instance),pedir(instance)];
  while(entraram<3)await new Promise(resolve=>setTimeout(resolve,5));
  const quarto=await pedir(instance);
  assert.equal(quarto.statusCode,503);assert.equal(quarto.headers['retry-after'],'2');
  assert.equal(quarto.json().codigo,'SNAPSHOT_OCUPADO');
  abrir();
  assert.deepEqual((await Promise.all(tres)).map(r=>r.statusCode),[200,200,200]);
  assert.equal((await pedir(instance)).statusCode,200,'as vagas voltam depois');
  // Falha dentro do snapshot também devolve a vaga.
  const falhas=await app(t,{snapshot:async()=>{throw new Error('x');}},{snapshotConcurrency:1});
  for(let i=0;i<3;i++)assert.equal((await pedir(falhas)).statusCode,503);
  assert.notEqual((await pedir(falhas)).json().codigo,'SNAPSHOT_OCUPADO');
});

test('SNAPSHOT_SIMULTANEOS muda o limite e valor inválido não sobe',async t=>{
  let abrir;const portao=new Promise(resolve=>{abrir=resolve;});let entraram=0;
  const instance=await app(t,{snapshot:async()=>{entraram++;await portao;return {geradoEm:null,registros:{}};}},{env:{...env,SNAPSHOT_SIMULTANEOS:'1'}});
  const primeiro=pedir(instance);while(entraram<1)await new Promise(resolve=>setTimeout(resolve,5));
  assert.equal((await pedir(instance)).json().codigo,'SNAPSHOT_OCUPADO');
  abrir();assert.equal((await primeiro).statusCode,200);
  await assert.rejects(buildApp({env:{...env,SNAPSHOT_SIMULTANEOS:'0'},logger:false,environmentValidator:()=>{},backendImplementation:fakeBackend(),documentStoreImplementation:null,evidenceStoreImplementation:null}),/SNAPSHOT_SIMULTANEOS/);
});

test('banco fora do ar dá 503 BANCO_INDISPONIVEL, nunca 500, e não derruba a sessão',async t=>{
  const consulta=await pedir(await app(t,{unidades:'fora'}));
  assert.equal(consulta.statusCode,503,consulta.body);assert.equal(consulta.json().codigo,'BANCO_INDISPONIVEL');assert.equal(consulta.headers['retry-after'],'2');
  const snapshot=await pedir(await app(t,{snapshot:async()=>{throw fora();}}));
  assert.equal(snapshot.statusCode,503);assert.equal(snapshot.json().codigo,'BANCO_INDISPONIVEL');
  const sessao=await pedir(await app(t,{sessao:'fora'}));
  assert.equal(sessao.statusCode,503,'banco fora do ar não é sessão encerrada');assert.equal(sessao.json().codigo,'BANCO_INDISPONIVEL');
  assert.ok(!(sessao.headers['set-cookie']||[]).toString().includes('sf_access=;'),'o cookie não é apagado');
});

test('classificação: pool esgotado, conexão caída e prazo são indisponibilidade; erro de regra não',()=>{
  for(const e of [new Error('timeout exceeded when trying to connect'),new Error('Connection terminated unexpectedly'),{code:'57P01'},{code:'53300'},{code:'08006'},{code:'57014'},{code:'ECONNRESET'}])
    assert.equal(databaseUnavailable(e),true,String(e.message||e.code));
  for(const e of [{code:'42501'},{code:'23505'},{code:'P0001',message:'FIM_ANTES_DO_INICIO'},new Error('Sessão inválida.'),null])
    assert.equal(databaseUnavailable(e),false,String(e?.code));
});
