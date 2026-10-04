import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { randomUUID } from 'node:crypto';
import { registerMembers,authAdminConfiguration,isolatedAuthAdmin } from '../src/member-management.js';
import { subscriptionAccess } from '../src/subscription-access.js';

const origin='http://localhost:4173',organization=randomUUID(),actor=randomUUID();
const env={SUPABASE_URL:'http://localhost:54321',SUPABASE_AUTH_ADMIN_KEY:'sb_secret_local_members_mock'};
const createInput=()=>({operacaoId:randomUUID(),nome:'Pessoa nova',email:'pessoa@example.invalid',senha:'SenhaLocalSegura123!',perfil:'equipeCozinha',unidades:[]});
async function setup(t,{configured=true,finalizeError,existingForeign=false,entitled=true}={}){
  const seen=[],users=new Map(),reservations=new Map(),receipts=new Map();let createCount=0;
  const app=Fastify({logger:false,ajv:{customOptions:{removeAdditional:false}}});t.after(()=>app.close());
  const fetchImplementation=async(input,options={})=>{
    const url=new URL(input instanceof Request?input.url:input),headers=new Headers(options.headers),path=url.pathname;
    seen.push({path,method:options.method,authorization:headers.get('authorization')});
    assert.equal(url.origin,env.SUPABASE_URL);assert.ok(path.startsWith('/auth/v1/admin/users'));
    assert.equal(headers.get('authorization'),'Bearer '+env.SUPABASE_AUTH_ADMIN_KEY);
    if(options.method==='POST'){
      const body=JSON.parse(options.body);createCount++;
      assert.equal(body.email_confirm,true);assert.equal(body.password,'SenhaLocalSegura123!');assert.ok(body.app_metadata.saniflowProvision.nonce);
      const user={id:body.id,email:body.email,app_metadata:body.app_metadata};users.set(body.id,user);return Response.json(user);
    }
    const id=path.split('/').at(-1),user=users.get(id);
    if(existingForeign)return Response.json({id,email:'pessoa@example.invalid',app_metadata:{}});
    return user?Response.json(user):Response.json({msg:'User not found'},{status:404});
  };
  const context={account:{id:actor,perfil:'responsavelTecnica',organizacao:{id:organization}},supabase:{rpc:async(name,args)=>{
    if(name==='subscription_access')return {data:subscriptionAccess({status:entitled?'active':'past_due',periodEnd:Math.floor(Date.now()/1000)+86400}),error:null};
    if(name==='organization_members_context')return {data:{membros:[],uso:{membros:1,unidades:1},limites:{membros:3,unidades:1}},error:null};
    if(name==='prepare_member_creation'){
      assert.equal(args.p_body.senha,undefined);assert.equal(args.p_body.passwordProof.length,128);
      const id=args.p_operation_id;
      if(receipts.has(id))return {data:{estado:'concluido',membro:receipts.get(id)},error:null};
      if(!reservations.has(id))reservations.set(id,{estado:'reservado',usuarioId:randomUUID(),nonce:randomUUID(),organizacaoId:organization});
      return {data:reservations.get(id),error:null};
    }
    if(name==='finalize_member_creation'){
      if(finalizeError)return {data:null,error:{code:finalizeError}};
      const member={id:args.p_user_id,nome:'Pessoa nova',email:'pessoa@example.invalid',perfil:'equipeCozinha',ativo:true,versao:1,unidades:[]};receipts.set(args.p_operation_id,member);return {data:{membro:member},error:null};
    }
    if(name==='save_organization_member'){assert.equal(args.p_body.senha,undefined);return {data:{membro:{id:args.p_user_id,...args.p_body,versao:args.p_base_version+1}},error:null};}
    throw new Error('RPC inesperada');
  }}};
  await registerMembers(app,{env:configured?env:{SUPABASE_URL:env.SUPABASE_URL},fetchImplementation,
    requireWebOrigin:request=>{if(request.headers.origin!==origin)throw Object.assign(new Error('origin'),{statusCode:403});},
    requireCsrf:request=>{if(request.headers['x-csrf-token']!=='test')throw Object.assign(new Error('csrf'),{statusCode:403});},
    requireWebSession:async request=>{if(request.headers['x-test-auth']!=='manager')throw Object.assign(new Error('auth'),{statusCode:401});return context;}});
  const headers={origin,'x-csrf-token':'test','x-test-auth':'manager'};
  return {app,headers,seen,users,receipts,reservations,setEntitled:value=>{entitled=value;},get createCount(){return createCount;}};
}

test('provisionamento usa UUID reservado e somente AuthAdmin; reentrega retorna membro sem recriar',async t=>{
  const s=await setup(t),body=createInput();
  const first=await s.app.inject({method:'POST',url:'/v1/portal/membros',headers:s.headers,payload:body});assert.equal(first.statusCode,200,first.body);
  assert.equal(first.json().membro.id,s.reservations.get(body.operacaoId).usuarioId);assert.equal(s.createCount,1);
  const again=await s.app.inject({method:'POST',url:'/v1/portal/membros',headers:s.headers,payload:body});assert.deepEqual(again.json(),first.json());assert.equal(s.createCount,1);
  assert.equal((await s.app.inject({url:'/v1/portal/membros',headers:s.headers})).json().cadastroDisponivel,true);
});
test('falha SQL retém conta reservada para recuperação, sem DELETE nem sucesso falso',async t=>{
  const s=await setup(t,{finalizeError:'54000'}),body=createInput();
  const first=await s.app.inject({method:'POST',url:'/v1/portal/membros',headers:s.headers,payload:body});assert.equal(first.statusCode,409);
  const retry=await s.app.inject({method:'POST',url:'/v1/portal/membros',headers:s.headers,payload:body});assert.equal(retry.statusCode,409);assert.equal(s.createCount,1);
  assert.equal(s.users.size,1);assert.equal(s.seen.some(item=>item.method==='DELETE'),false);
});
test('metadados ausentes ou de outro provisionamento não concedem membership',async t=>{
  const s=await setup(t,{existingForeign:true});
  const response=await s.app.inject({method:'POST',url:'/v1/portal/membros',headers:s.headers,payload:createInput()});assert.equal(response.statusCode,409);assert.equal(s.createCount,0);assert.equal(s.receipts.size,0);
});
test('reserva anterior vencida não cria Auth órfão; recibo finalizado continua idempotente sem entitlement',async t=>{
  const expired=await setup(t,{entitled:false});
  const denied=await expired.app.inject({method:'POST',url:'/v1/portal/membros',headers:expired.headers,payload:createInput()});
  assert.equal(denied.statusCode,402);assert.equal(expired.createCount,0);assert.equal(expired.seen.length,0);
  const active=await setup(t),body=createInput();
  const first=await active.app.inject({method:'POST',url:'/v1/portal/membros',headers:active.headers,payload:body});assert.equal(first.statusCode,200);
  active.setEntitled(false);
  const replay=await active.app.inject({method:'POST',url:'/v1/portal/membros',headers:active.headers,payload:body});
  assert.equal(replay.statusCode,200);assert.deepEqual(replay.json(),first.json());assert.equal(active.createCount,1);
});
test('configuração ausente publica capacidadefalse; CSRF/origem/sessão bloqueiam antes do Auth',async t=>{
  const s=await setup(t,{configured:false}),body=createInput();
  assert.equal((await s.app.inject({url:'/v1/portal/membros',headers:s.headers})).json().cadastroDisponivel,false);
  assert.equal((await s.app.inject({method:'POST',url:'/v1/portal/membros',headers:s.headers,payload:body})).statusCode,503);
  for(const [headers,status] of [[{...s.headers,origin:'http://external.invalid'},403],[{...s.headers,'x-csrf-token':''},403],[{...s.headers,'x-test-auth':''},401]]){
    assert.equal((await s.app.inject({method:'POST',url:'/v1/portal/membros',headers,payload:body})).statusCode,status);
  }
  assert.equal(s.seen.length,0);
});
test('edição envia somente escopo permitido; passwordresetprodução exige titular sem parcial',async t=>{
  const s=await setup(t),id=randomUUID(),body={operacaoId:randomUUID(),versaoBase:1,nome:'Novo nome',perfil:'cliente',ativo:false,unidades:[]};
  const response=await s.app.inject({method:'PATCH',url:'/v1/portal/membros/'+id,headers:s.headers,payload:body});assert.equal(response.statusCode,200);assert.equal(response.json().membro.versao,2);
  assert.equal((await s.app.inject({method:'PATCH',url:'/v1/portal/membros/'+id,headers:s.headers,payload:{...body,senha:'SenhaLocalSegura123!'}})).statusCode,409);
});
test('chave AuthAdmin não aceita publishable; fetch administrativo rejeita SDK fora dos paths usuários',async()=>{
  assert.throws(()=>authAdminConfiguration({...env,SUPABASE_AUTH_ADMIN_KEY:'sb_publishable_bad'}));
  const admin=isolatedAuthAdmin(authAdminConfiguration(env),async()=>{throw new Error('Não deve alcançar rede');});
  assert.equal(typeof admin.createUser,'function');assert.equal(admin.from,undefined);
  const response=await admin.generateLink({type:'magiclink',email:'pessoa@example.invalid'});
  assert.match(response.error?.message,/fora do escopo Auth/);
});
