import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import Fastify from 'fastify';
import { bindRequestSignal } from '../src/network.js';
import { buildApp } from './support/legacy-server.js';

const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function listening(t,app){
  await app.listen({host:'127.0.0.1',port:0});
  t.after(()=>app.close());
  return `http://127.0.0.1:${app.server.address().port}`;
}
const aborted=signal=>signal.aborted?Promise.resolve():new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));

test('HTTP real mantém trabalho ativo após receber corpo POST completo e limpa o prazo após resposta',async t=>{
  const app=Fastify({handlerTimeout:30000});let serviceSignal;
  app.addHook('onRequest',async(request,reply)=>{request.serviceSignal=bindRequestSignal(request,reply,{timeout:150});});
  app.post('/post',async request=>{
    serviceSignal=request.serviceSignal;
    await pause(30);
    return {complete:request.raw.complete,active:!serviceSignal.aborted};
  });
  const base=await listening(t,app);
  const response=await fetch(base+'/post',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{complete:true,active:true});
  await pause(170);
  assert.equal(serviceSignal.aborted,false);
});

test('HTTP real cancela trabalho quando o cliente desconecta antes da resposta',async t=>{
  const app=Fastify();let entered;
  const started=new Promise(resolve=>{entered=resolve;});let serviceSignal;
  app.addHook('onRequest',async(request,reply)=>{request.serviceSignal=bindRequestSignal(request,reply);});
  app.get('/slow',async request=>{serviceSignal=request.serviceSignal;entered();await aborted(serviceSignal);return {};});
  const base=await listening(t,app);
  const req=http.get(base+'/slow');req.on('error',()=>{});
  await started;req.destroy();
  await Promise.race([aborted(serviceSignal),pause(1000).then(()=>{throw new Error('Cliente desconectado não cancelou o trabalho.');})]);
  assert.equal(serviceSignal.aborted,true);
});

test('HTTP real cancela requisição com corpo truncado',async t=>{
  const app=Fastify();let entered,serviceSignal;
  const started=new Promise(resolve=>{entered=resolve;});
  app.addHook('onRequest',async(request,reply)=>{serviceSignal=bindRequestSignal(request,reply);entered();});
  app.post('/body',async()=>({}));
  const base=await listening(t,app);
  const req=http.request(base+'/body',{method:'POST',headers:{'content-type':'application/json','content-length':100}});
  req.on('error',()=>{});req.write('{');await started;req.destroy();
  await Promise.race([aborted(serviceSignal),pause(1000).then(()=>{throw new Error('Corpo truncado não cancelou o trabalho.');})]);
  assert.equal(serviceSignal.aborted,true);
});

test('HTTP real aplica prazo máximo mesmo depois que o corpo POST terminou',async t=>{
  const app=Fastify();
  app.addHook('onRequest',async(request,reply)=>{request.serviceSignal=bindRequestSignal(request,reply,{timeout:30});});
  app.post('/deadline',async request=>{await aborted(request.serviceSignal);return {name:request.serviceSignal.reason.name};});
  const base=await listening(t,app);
  const response=await fetch(base+'/deadline',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
  assert.deepEqual(await response.json(),{name:'TimeoutError'});
});

test('API por HTTP real verifica bearer e perfil antes de aplicar POST sem cancelar Auth',async t=>{
  const userId='00000000-0000-0000-0000-000000000001',changeId='00000000-0000-0000-0000-000000000002',calls=[];
  const app=await buildApp({env:{NODE_ENV:'development',SUPABASE_URL:'http://127.0.0.1:54321',SUPABASE_PUBLIC_KEY:'sb_publishable_test'},logger:false,
    fetchImplementation:async(input,{signal})=>{
      const path=new URL(input instanceof Request?input.url:input).pathname;calls.push(path);
      await new Promise((resolve,reject)=>{
        if(signal.aborted)return reject(signal.reason);
        const timer=setTimeout(resolve,30);
        signal.addEventListener('abort',()=>{clearTimeout(timer);reject(signal.reason);},{once:true});
      });
      const body=path==='/auth/v1/user'?{id:userId,email:'fixture@example.invalid'}:
        path==='/rest/v1/rpc/account_context'?{id:userId,nome:'Fixture',perfil:'responsavelTecnica',organizacao:{id:'00000000-0000-0000-0000-000000000003'}}:
        {aceitos:[changeId],recusados:[]};
      return new Response(JSON.stringify(body),{headers:{'content-type':'application/json'}});
    }});
  const base=await listening(t,app);
  const response=await fetch(base+'/v1/sincronizacao/alteracoes',{method:'POST',headers:{authorization:'Bearer fixture-token-with-more-than-twenty-characters','content-type':'application/json'},
    body:JSON.stringify([{id:changeId,entidade:'produto',registroId:changeId,tipo:'CRIACAO',corpo:'{}',criadaEmMillis:Date.now(),versaoBase:0}])});
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{aceitos:[changeId],recusados:[]});
  assert.deepEqual(calls,['/auth/v1/user','/rest/v1/rpc/account_context','/rest/v1/rpc/apply_sync_batch']);
});

test('API por HTTP real renova formato legado GoTrue de 12 caracteres e recusa token curto',async t=>{
  const userId='00000000-0000-0000-0000-000000000001',calls=[];
  const token=[{alg:'HS256',typ:'JWT'},{sub:userId,exp:Math.floor(Date.now()/1000)+3600},'fixture'].map(part=>
    Buffer.from(typeof part==='string'?part:JSON.stringify(part)).toString('base64url')).join('.');
  const app=await buildApp({env:{NODE_ENV:'development',SUPABASE_URL:'http://127.0.0.1:54321',SUPABASE_PUBLIC_KEY:'sb_publishable_test'},logger:false,
    fetchImplementation:async(input,options)=>{
      const target=new URL(input instanceof Request?input.url:input);calls.push(target.pathname);
      const body=target.pathname==='/auth/v1/token'?{access_token:token,refresh_token:'abcdef012345',token_type:'bearer',expires_in:3600,user:{id:userId,email:'fixture@example.invalid'}}:
        {id:userId,nome:'Fixture',perfil:'cliente',organizacao:{id:'00000000-0000-0000-0000-000000000003'}};
      if(target.pathname==='/auth/v1/token'){
        assert.equal(target.searchParams.get('grant_type'),'refresh_token');
        assert.equal(JSON.parse(options.body).refresh_token,'012345abcdef');
      }
      return new Response(JSON.stringify(body),{headers:{'content-type':'application/json'}});
    }});
  const base=await listening(t,app);
  const response=await fetch(base+'/v1/acesso/renovar',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({renovacao:'012345abcdef'})});
  assert.equal(response.status,200);
  const renewed=await response.json();assert.equal(renewed.token,token);assert.equal(renewed.renovacao,'abcdef012345');
  assert.deepEqual(calls,['/auth/v1/token','/rest/v1/rpc/account_context']);
  const short=await fetch(base+'/v1/acesso/renovar',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({renovacao:'012345abcde'})});
  assert.equal(short.status,400);assert.equal(calls.length,2);
});
