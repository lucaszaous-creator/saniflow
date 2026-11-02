import test from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from './support/legacy-server.js';
import { validateEnvironment } from './support/legacy-environment.js';

const origin='https://app.bopra.example';
const env={NODE_ENV:'production',SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLIC_KEY:'sb_publishable_test',WEB_ORIGINS:origin};
const jwt=payload=>`eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${Buffer.from('test-signature').toString('base64url')}`;
async function setup(t,overrides={},fetchImplementation=async()=>{throw new Error('Rede não esperada neste teste');}){
  const app=await buildApp({env:{...env,...overrides},logger:false,fetchImplementation});
  t.after(()=>app.close());
  return app;
}

test('configuração recusa service_role antiga e nova, aceita anon pública',()=>{
  for(const key of ['sb_secret_example',jwt({role:'service_role'}),'invalid']){
    assert.throws(()=>validateEnvironment({...env,SUPABASE_PUBLIC_KEY:key}));
  }
  assert.doesNotThrow(()=>validateEnvironment({...env,SUPABASE_PUBLIC_KEY:jwt({role:'anon'})}));
});
test('produção exige HTTPS e origens exatas',()=>{
  for(const change of [{SUPABASE_URL:'http://example.com'},{WEB_ORIGINS:'http://example.com'},{WEB_ORIGINS:'*'},{WEB_ORIGINS:origin+'/path'},{SUPABASE_URL:'https://user:password@example.com'}]){
    assert.throws(()=>validateEnvironment({...env,...change}));
  }
});
test('proxy exige lista explícita e produção exige cookies seguros',async()=>{
  for(const value of ['true','*','0.0.0.0/0','::/0','127.0.0.1/99','localhost'])assert.throws(()=>validateEnvironment({...env,TRUSTED_PROXIES:value}));
  assert.doesNotThrow(()=>validateEnvironment({...env,TRUSTED_PROXIES:'127.0.0.1,::1,10.0.0.0/24'}));
  await assert.rejects(buildApp({env:{...env,COOKIE_SECURE:'false'},logger:false}));
});
test('health informa vida do processo e proíbe cache',async t=>{
  const app=await setup(t);
  const response=await app.inject('/health');
  assert.equal(response.statusCode,200);
  assert.deepEqual(response.json(),{status:'ok'});
  assert.equal(response.headers['cache-control'],'no-store');
  assert.equal(response.headers['x-content-type-options'],'nosniff');
});
test('origem externa recebe 403 sem permissão CORS',async t=>{
  const app=await setup(t);
  const response=await app.inject({url:'/v1/web/acesso/sessao',headers:{origin:'https://evil.example'}});
  assert.equal(response.statusCode,403);
  assert.equal(response.headers['access-control-allow-origin'],undefined);
});

test('GET/HEAD same-origin sem Origin exigem Fetch Metadata, Referer autorizado e Host coincidente',async t=>{
  const app=await setup(t);
  const headers={host:'app.bopra.example',referer:origin+'/portal/index.html','sec-fetch-site':'same-origin'};
  for(const method of ['GET','HEAD']){
    const response=await app.inject({method,url:'/v1/web/acesso/sessao',headers});
    assert.equal(response.statusCode,401,'passa pela origem, continua exigindo sessão');
  }
  for(const invalid of [
    {},{...headers,'sec-fetch-site':undefined},{...headers,'sec-fetch-site':'same-site'},
    {...headers,'sec-fetch-site':'cross-site'},{...headers,referer:undefined},
    {...headers,referer:'not-a-url'},{...headers,referer:'https://evil.example/portal/'},
    {...headers,host:'api.bopra.example'},{...headers,host:'app.bopra.example:8443'},
    {...headers,origin:'https://evil.example'},{...headers,origin:''},
    {...headers,referer:'https://user:password@app.bopra.example/portal/'}
  ]){
    const response=await app.inject({url:'/v1/web/acesso/sessao',headers:Object.fromEntries(Object.entries(invalid).filter(([,value])=>value!==undefined))});
    assert.equal(response.statusCode,403,JSON.stringify(invalid));
  }
  const mutation=await app.inject({method:'POST',url:'/v1/web/acesso/sair',headers:{...headers,cookie:'__Host-sf_csrf=fixture-csrf','x-csrf-token':'fixture-csrf'},payload:{}});
  assert.equal(mutation.statusCode,403,'Fetch Metadata não substitui Origin em mutações');
});

test('readiness diferencia processo vivo de dependências indisponíveis',async t=>{
  const failed=await setup(t);
  assert.equal((await failed.inject('/health')).statusCode,200);
  const unavailable=await failed.inject('/ready');
  assert.equal(unavailable.statusCode,503);
  assert.deepEqual(unavailable.json(),{status:'unavailable'});
  const ready=await setup(t,{},async input=>{
    const path=new URL(input instanceof Request?input.url:input).pathname;
    return new Response(JSON.stringify(path==='/rest/v1/rpc/api_readiness_v2'?true:{}),{headers:{'content-type':'application/json'}});
  });
  assert.deepEqual((await ready.inject('/ready')).json(),{status:'ready'});
});

test('readiness recusa banco antigo mesmo quando Auth funciona e a função anterior retorna true',async t=>{
  const seen=[];
  const app=await setup(t,{},async input=>{
    const path=new URL(input instanceof Request?input.url:input).pathname;
    seen.push(path);
    if(path==='/rest/v1/rpc/api_readiness_v2')return Response.json({code:'PGRST202',message:'Function not found'},{status:404});
    if(path==='/rest/v1/rpc/api_readiness')return Response.json(true);
    if(path==='/auth/v1/settings')return Response.json({external:{email:true}});
    throw new Error('Rede não esperada neste teste');
  });
  const response=await app.inject('/ready');
  assert.equal(response.statusCode,503);
  assert.deepEqual(response.json(),{status:'unavailable'});
  assert.ok(seen.includes('/auth/v1/settings'));
  assert.ok(seen.includes('/rest/v1/rpc/api_readiness_v2'));
  assert.ok(!seen.includes('/rest/v1/rpc/api_readiness'));
});
test('preflight permite somente origem autorizada com credenciais',async t=>{
  const app=await setup(t);
  const response=await app.inject({method:'OPTIONS',url:'/v1/web/acesso/entrar',headers:{origin,'access-control-request-method':'POST','access-control-request-headers':'content-type,x-csrf-token'}});
  assert.equal(response.statusCode,204);
  assert.equal(response.headers['access-control-allow-origin'],origin);
  assert.equal(response.headers['access-control-allow-credentials'],'true');
});
test('leituras privadas exigem sessão ou bearer',async t=>{
  const app=await setup(t);
  for(const url of ['/v1/sincronizacao/snapshot','/v1/documentos/00000000-0000-0000-0000-000000000001/arquivo','/v1/portal/snapshot','/v1/web/acesso/sessao']){
    const response=await app.inject({url,headers:{origin}});
    assert.equal(response.statusCode,401,url);
    assert.equal(response.headers['cache-control'],'no-store');
  }
});
test('logout web recusa CSRF ausente ou diferente antes de acessar Auth',async t=>{
  const app=await setup(t);
  for(const headers of [{origin},{origin,cookie:'__Host-sf_csrf=known','x-csrf-token':'wrong'}]){
    const response=await app.inject({method:'POST',url:'/v1/web/acesso/sair',headers,payload:{}});
    assert.equal(response.statusCode,403);
  }
});
test('login recusa corpo inválido antes de acessar Auth',async t=>{
  const app=await setup(t);
  const response=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:{email:'x',senha:'short'}});
  assert.equal(response.statusCode,400);
  const unknown=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:{email:'test@example.invalid',senha:'FakePassword123!',organizationId:'foreign'}});
  assert.equal(unknown.statusCode,400);
  assert.deepEqual(unknown.json(),{erro:'Revise os campos enviados.',codigo:'DADOS_INVALIDOS'});
});

test('sessão revogada no banco recebe 401 em vez de falha de infraestrutura',async t=>{
  const user={id:'00000000-0000-0000-0000-000000000001',email:'test@example.invalid'};
  const app=await setup(t,{},async input=>{
    const path=new URL(input instanceof Request?input.url:input).pathname;
    return new Response(JSON.stringify(path==='/auth/v1/user'?user:{code:'28000',message:'session required'}),{status:path==='/auth/v1/user'?200:400,headers:{'content-type':'application/json'}});
  });
  const response=await app.inject({url:'/v1/sincronizacao/snapshot',headers:{authorization:`Bearer ${jwt({sub:user.id})}`}});
  assert.equal(response.statusCode,401);
  assert.equal(response.json().erro,'Sessão inválida ou expirada.');
});

test('portal sends the strict RPC shape without an external actor and retains verified body authorship',async t=>{
  const user={id:'00000000-0000-0000-0000-000000000001',email:'test@example.invalid'};
  const changeId='00000000-0000-0000-0000-000000000801';let received;
  const app=await setup(t,{},async(input,options)=>{
    const path=new URL(input instanceof Request?input.url:input).pathname;
    if(path==='/auth/v1/user')return Response.json(user);
    if(path==='/rest/v1/rpc/account_context')return Response.json({id:user.id,nome:'Verified author',perfil:'responsavelTecnica',organizacao:{id:'fixture-org'}});
    if(path==='/rest/v1/rpc/apply_portal_change'){
      received=JSON.parse(options.body).p_change;
      assert.deepEqual(Object.keys(received).sort(),['id','entidade','registroId','tipo','corpo','criadaEmMillis','versaoBase'].sort());
      return Response.json({aceitos:[changeId],recusados:[]});
    }
    throw new Error('Unexpected fixture request');
  });
  const access=jwt({sub:user.id,exp:Math.floor(Date.now()/1000)+3600});
  const payload={id:changeId,entidade:'lote',registroId:changeId,tipo:'CRIACAO',corpo:JSON.stringify({autorId:'foreign',autorNome:'Impersonated'}),criadaEmMillis:Date.now(),versaoBase:0};
  const response=await app.inject({method:'POST',url:'/v1/portal/alteracao',headers:{origin,
    cookie:`__Host-sf_access=${access}; __Host-sf_refresh=fake-refresh-token-for-test; __Host-sf_csrf=fixture-csrf`,'x-csrf-token':'fixture-csrf'},payload});
  assert.equal(response.statusCode,200);
  assert.deepEqual(response.json(),{aceitos:[changeId],recusados:[]});
  assert.equal(JSON.parse(received.corpo).autorId,user.id);
  assert.equal(JSON.parse(received.corpo).autorNome,'Verified author');
  const injected=await app.inject({method:'POST',url:'/v1/portal/alteracao',headers:{origin},payload:{...payload,autorId:user.id}});
  assert.equal(injected.statusCode,400);
});
test('limite de corpo rejeita carga excessiva',async t=>{
  const app=await setup(t);
  const response=await app.inject({method:'POST',url:'/v1/sincronizacao/alteracoes',payload:{data:'x'.repeat(512*1024)}});
  assert.equal(response.statusCode,413);
});

test('login web entrega cookies seguros, sem JWT no corpo',async t=>{
  const user={id:'00000000-0000-0000-0000-000000000001',email:'test@example.invalid'};
  const access=jwt({sub:user.id,exp:Math.floor(Date.now()/1000)+3600});
  const seen=[];
  const app=await setup(t,{},async(input,options)=>{
    const url=new URL(input instanceof Request?input.url:input);seen.push(url.pathname);
    let data;
    if(url.pathname==='/auth/v1/token')data={access_token:access,refresh_token:'fake-refresh-token-for-test',token_type:'bearer',expires_in:3600,user};
    else if(url.pathname==='/auth/v1/user')data=user;
    else if(url.pathname==='/auth/v1/logout')return new Response(null,{status:204});
    else if(url.pathname==='/rest/v1/rpc/account_context')data={id:user.id,nome:'Teste',perfil:'nutricionista',organizacao:{id:'test-org',nome:'Organização fictícia'}};
    else if(url.pathname==='/rest/v1/profiles')data={id:user.id,display_name:'Teste'};
    else if(url.pathname==='/rest/v1/organization_memberships')data=[{organization_id:'test-org',role:'nutricionista',status:'active'}];
    else if(url.pathname==='/rest/v1/organizations')data=[{id:'test-org',name:'Organização fictícia'}];
    else throw new Error('Rota inesperada '+url.pathname);
    return new Response(JSON.stringify(data),{status:200,headers:{'content-type':'application/json'}});
  });
  const response=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:{email:user.email,senha:'FakePassword123!'}});
  assert.equal(response.statusCode,200,response.body);
  assert.equal(response.json().usuario.id,user.id);
  assert.ok(response.json().csrfToken);
  assert.ok(!response.body.includes(access));
  assert.ok(!response.body.includes('fake-refresh-token'));
  const cookies=response.cookies;
  for(const name of ['__Host-sf_access','__Host-sf_refresh','__Host-sf_csrf']){
    const value=cookies.find(cookie=>cookie.name===name);
    assert.ok(value,name);assert.equal(value.secure,true);assert.equal(Boolean(value.httpOnly),name!=='__Host-sf_csrf');assert.equal(value.path,'/');assert.equal(value.domain,undefined);
    assert.equal(value.sameSite,name==='__Host-sf_csrf'?'Strict':'Lax');
  }
  assert.ok(seen.includes('/auth/v1/token'));
  const cookieHeader=cookies.map(cookie=>`${cookie.name}=${cookie.value}`).join('; ');
  const restored=await app.inject({url:'/v1/web/acesso/sessao',headers:{origin,cookie:cookieHeader}});
  assert.equal(restored.statusCode,200,restored.body);
  assert.equal(restored.json().usuario.id,user.id);
  const sameOriginRead=await app.inject({url:'/v1/web/acesso/sessao',headers:{host:'app.bopra.example',referer:origin+'/portal/','sec-fetch-site':'same-origin',cookie:cookieHeader}});
  assert.equal(sameOriginRead.statusCode,200,sameOriginRead.body);
  assert.equal(sameOriginRead.json().usuario.id,user.id);
  const logout=await app.inject({method:'POST',url:'/v1/web/acesso/sair',headers:{origin,cookie:cookieHeader,'x-csrf-token':response.json().csrfToken},payload:{}});
  assert.equal(logout.statusCode,204);
  assert.ok(logout.cookies.every(cookie=>cookie.value===''));
});

test('IP encaminhado só participa do rate limit quando proxy é confiável',async t=>{
  const rejectLogin=async()=>new Response(JSON.stringify({msg:'Invalid credentials'}),{status:400,headers:{'content-type':'application/json'}});
  for(const trusted of [false,true]){
    const app=await setup(t,trusted?{TRUSTED_PROXIES:'127.0.0.1'}:{},rejectLogin);
    for(let i=0;i<6;i++){
      const response=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',remoteAddress:'127.0.0.1',headers:{origin,'x-forwarded-for':`192.0.2.${i+1}`},payload:{email:'test@example.invalid',senha:'FakePassword123!'}});
      assert.equal(response.statusCode,!trusted&&i===5?429:401);
    }
  }
});
