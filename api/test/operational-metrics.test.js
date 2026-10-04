import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { registerOperationalMetrics } from '../src/operational-metrics.js';
import { advanceMonitor, localOrigin, probeLocal } from '../scripts/monitor-local.mjs';
import { createServer } from 'node:http';

test('métricas exigem chave e não expõem IDs, query, headers nem corpo',async t=>{
  const token='M'.repeat(43), secret='DADO_PRIVADO_NAO_DEVE_APARECER';
  const app=Fastify(); t.after(()=>app.close());
  registerOperationalMetrics(app,{METRICS_TOKEN:token});
  app.post('/v1/item/:id',async()=>({ok:true}));
  app.get('/health',async()=>({status:'ok'}));
  for(const headers of [{},{authorization:'Bearer incorreto'}]) assert.equal((await app.inject({url:'/internal/metrics',headers})).statusCode,404);
  await app.inject({method:'POST',url:`/v1/item/${secret}?token=${secret}`,headers:{authorization:secret},payload:{senha:secret}});
  await app.inject({url:`/nao-existe/${secret}`});
  await app.inject({url:'/health'});
  const response=await app.inject({url:'/internal/metrics',headers:{authorization:`Bearer ${token}`}});
  assert.equal(response.statusCode,200);
  assert.match(response.body,/route="\/v1\/item\/:id",status="2xx"} 1/);
  assert.match(response.body,/route="__unmatched__",status="4xx"} 1/);
  assert.doesNotMatch(response.body,new RegExp(secret));
  assert.doesNotMatch(response.body,/route="\/(health|internal\/metrics)"/);
  assert.match(response.body,/saniflow_http_duration_seconds_bucket/);
});

test('métricas desativadas não se tornam públicas e configuração fraca é recusada',async t=>{
  const app=Fastify();t.after(()=>app.close());registerOperationalMetrics(app,{});
  assert.equal((await app.inject({url:'/internal/metrics'})).statusCode,404);
  assert.throws(()=>registerOperationalMetrics(Fastify(),{METRICS_TOKEN:'123'}));
});

test('monitor de HTTP real registra falha/recuperação sem reter body sensível',async t=>{
  let ready=false;
  const server=createServer((req,res)=>{res.writeHead(req.url==='/ready'&&!ready?503:200);res.end('SEGREDO_NO_BODY');});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve)); t.after(()=>new Promise(resolve=>server.close(resolve)));
  const origin=`http://127.0.0.1:${server.address().port}`;
  let state;
  for(let i=0;i<3;i++) state=advanceMonitor(state,await probeLocal(origin));
  assert.equal(state.incident,true);assert.deepEqual(state.events.map(x=>x.type),['indisponivel']);
  ready=true;
  state=advanceMonitor(state,await probeLocal(origin));assert.equal(state.incident,true);
  state=advanceMonitor(state,await probeLocal(origin));assert.equal(state.incident,false);
  state=advanceMonitor(state,await probeLocal(origin));
  assert.deepEqual(state.events.map(x=>x.type),['indisponivel','recuperado']);
  assert.doesNotMatch(JSON.stringify(state),/SEGREDO_NO_BODY/);
});

test('monitor recusa destinos externos e desvio por redirecionamento',async()=>{
  for(const value of ['https://example.com','http://user:senha@localhost:8080','http://localhost:8080?key=x','file:///tmp']) assert.throws(()=>localOrigin(value));
  const probe=await probeLocal('http://localhost:8080',{fetchImplementation:async(_url,options)=>{assert.equal(options.redirect,'error');throw new Error('redirect/timeout');}});
  assert.equal(probe.ok,false);assert.equal(probe.endpoints.length,2);
});
