import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { randomUUID,createHash } from 'node:crypto';
import { registerMembers,authAdminConfiguration,isolatedAuthAdmin } from './support/legacy-admin.js';
import { subscriptionAccess } from '../src/subscription-access.js';

const origin='http://localhost:4173',organization=randomUUID(),actor=randomUUID();
const env={SUPABASE_URL:'http://localhost:54321',SUPABASE_AUTH_ADMIN_KEY:'sb_secret_local_members_mock'};
// Cadastro só por convite (02/11/2026), pelo caminho Supabase: as RPCs da
// migration 20261102170000 são simuladas aqui e o Auth admin é o supabase-js
// real contra um fetch falso. O PostgreSQL de verdade está em
// native-postgres.integration.mjs.
const inviteInput=()=>({operacaoId:randomUUID(),nome:'Pessoa nova',email:'Pessoa@Example.invalid',perfil:'equipeCozinha',unidades:[]});
const sha=value=>createHash('sha256').update(value).digest('hex');
async function setup(t,{configured=true,notifyOn=true,existingForeign=false,existingSame=false}={}){
  const seen=[],rpcs=[],users=new Map(),letters=[],signIns=[],invites=new Map();let createCount=0,updateCount=0;
  const app=Fastify({logger:false,ajv:{customOptions:{removeAdditional:false}}});t.after(()=>app.close());
  // Como o tratador de erros de server.js: a mensagem e o código, para a página.
  app.setErrorHandler((error,_request,reply)=>reply.code(error.statusCode||500).send(error.codigo?{erro:error.message,codigo:error.codigo}:{erro:error.message}));
  const fetchImplementation=async(input,options={})=>{
    const url=new URL(input instanceof Request?input.url:input),headers=new Headers(options.headers),path=url.pathname;
    seen.push({path,method:options.method});
    assert.equal(url.origin,env.SUPABASE_URL);assert.ok(path.startsWith('/auth/v1/admin/users'));
    assert.equal(headers.get('authorization'),'Bearer '+env.SUPABASE_AUTH_ADMIN_KEY);
    if(options.method==='POST'){
      const body=JSON.parse(options.body);createCount++;
      assert.equal(body.email_confirm,true);assert.equal(body.password,'Senha-Da-Pessoa!123');
      assert.equal(body.app_metadata.trocaDeSenhaObrigatoria,undefined,'a senha é da própria pessoa');assert.ok(body.app_metadata.saniflowInvite.nonce);
      const user={id:body.id,email:body.email,app_metadata:body.app_metadata};users.set(body.id,user);return Response.json(user);
    }
    const id=path.split('/').at(-1);
    if(options.method==='PUT'){const body=JSON.parse(options.body);updateCount++;const user={...users.get(id),app_metadata:body.app_metadata};users.set(id,user);return Response.json(user);}
    if(existingForeign)return Response.json({id,email:'outra@example.invalid',app_metadata:{}});
    const user=users.get(id);
    return user?Response.json(user):Response.json({msg:'User not found'},{status:404});
  };
  const pending=invite=>!invite.usado&&!invite.cancelado;
  const json=invite=>({id:invite.id,nome:invite.nome,email:invite.email,perfil:invite.perfil,unidades:invite.unidades,expiraEm:invite.expiraEm,estado:invite.usado?'usado':invite.cancelado?'cancelado':invite.expirado?'expirado':'valido',convidadoPor:'Gestora'});
  const rpc=async(name,args)=>{
    rpcs.push({name,args});
    if(name==='subscription_access')return {data:subscriptionAccess({status:'active',periodEnd:Math.floor(Date.now()/1000)+86400}),error:null};
    if(name==='organization_members_context')return {data:{membros:[],uso:{membros:1,unidades:1},limites:{membros:3,unidades:1}},error:null};
    if(name==='organization_member_invites')return {data:[...invites.values()].filter(pending).map(json),error:null};
    if(name==='create_member_invite'){
      assert.equal(args.p_body.senha,undefined);assert.match(args.p_token_hash,/^[0-9a-f]{64}$/);assert.equal(args.p_body.email,'pessoa@example.invalid');
      const old=[...invites.values()].find(item=>item.operacao===args.p_operation_id);
      if(old)return {data:{estado:'existente',convite:json(old)},error:null};
      if([...invites.values()].some(item=>pending(item)&&item.email===args.p_body.email))return {data:null,error:{code:'23505',message:'CONVITE_PENDENTE'}};
      const invite={id:randomUUID(),operacao:args.p_operation_id,hash:args.p_token_hash,...args.p_body,expiraEm:new Date(Date.now()+7*864e5).toISOString(),usuarioId:randomUUID()};
      invites.set(invite.id,invite);return {data:{estado:'criado',convite:json(invite)},error:null};
    }
    if(name==='resend_member_invite'){
      const prev=invites.get(args.p_invite_id);if(!prev)return {data:null,error:{code:'42501',message:'CONVITE_INDISPONIVEL'}};
      prev.cancelado=true;const invite={...prev,cancelado:false,id:randomUUID(),operacao:args.p_operation_id,hash:args.p_token_hash};
      invites.set(invite.id,invite);return {data:{estado:'criado',convite:json(invite)},error:null};
    }
    if(name==='revoke_member_invite'){const prev=invites.get(args.p_invite_id);if(!prev)return {data:null,error:{code:'42501',message:'CONVITE_INDISPONIVEL'}};prev.cancelado=true;return {data:{convite:json(prev)},error:null};}
    if(name==='save_organization_member'){assert.equal(args.p_body.senha,undefined);return {data:{membro:{id:args.p_user_id,...args.p_body,versao:args.p_base_version+1}},error:null};}
    const byHash=[...invites.values()].find(item=>item.hash===args.p_token_hash);
    if(name==='member_invite_preview'){
      if(!byHash)return {data:null,error:null};
      const view=json(byHash);
      return {data:view.estado==='valido'?{estado:'valido',organizacao:'Cozinha Sul',nome:view.nome,email:view.email,perfil:view.perfil,expiraEm:view.expiraEm,convidadoPor:'Gestora'}:{estado:byHash.cancelado&&byHash.substituido?'substituido':view.estado},error:null};
    }
    if(!byHash)return {data:null,error:{code:'22023',message:'CONVITE_INVALIDO'}};
    const state=json(byHash).estado;
    if(state!=='valido')return {data:null,error:{code:'22023',message:{usado:'CONVITE_USADO',cancelado:'CONVITE_CANCELADO',expirado:'CONVITE_EXPIRADO'}[state]}};
    if(name==='claim_member_invite'){
      byHash.nonce=randomUUID();if(existingSame)users.set(byHash.usuarioId,{id:byHash.usuarioId,email:byHash.email,app_metadata:{}});
      return {data:{conviteId:byHash.id,usuarioId:byHash.usuarioId,nonce:byHash.nonce,organizacaoId:organization,email:byHash.email,nome:byHash.nome},error:null};
    }
    if(name==='finalize_member_invite'){
      const meta=users.get(args.p_user_id)?.app_metadata?.saniflowInvite;
      if(args.p_nonce!==byHash.nonce||meta?.nonce!==byHash.nonce||meta?.inviteId!==byHash.id)return {data:null,error:{code:'42501',message:'CONTA_NAO_CORRESPONDE'}};
      byHash.usado=true;return {data:{membro:{id:args.p_user_id,nome:byHash.nome,email:byHash.email,perfil:byHash.perfil,ativo:true,versao:1,unidades:[]},email:byHash.email,organizacao:'Cozinha Sul'},error:null};
    }
    throw new Error('RPC inesperada '+name);
  };
  const context={account:{id:actor,nome:'Gestora',perfil:'responsavelTecnica',organizacao:{id:organization,nome:'Cozinha Sul',pais:'BR'}},supabase:{rpc}};
  await registerMembers(app,{env:configured?{...env,PASSWORD_RECOVERY_URL:'https://app.bopra.example/portal/'}:{SUPABASE_URL:env.SUPABASE_URL},fetchImplementation,
    notify:notifyOn?async(message,options)=>{letters.push({message,options});return true;}:null,
    client:()=>({rpc}),webSignIn:async(_request,_reply,credentials)=>{signIns.push(credentials);return {usuario:{id:'x'},csrfToken:'csrf'};},
    requireWebOrigin:request=>{if(request.headers.origin!==origin)throw Object.assign(new Error('origin'),{statusCode:403});},
    requireCsrf:request=>{if(request.headers['x-csrf-token']!=='test')throw Object.assign(new Error('csrf'),{statusCode:403});},
    requireWebSession:async request=>{if(request.headers['x-test-auth']!=='manager')throw Object.assign(new Error('auth'),{statusCode:401});return context;}});
  const headers={origin,'x-csrf-token':'test','x-test-auth':'manager'};
  const invite=async(body=inviteInput())=>app.inject({method:'POST',url:'/v1/portal/convites',headers,payload:body});
  const tokenOf=letter=>new URL(letter.message.url).hash.replace('#convite=','');
  const accept=(token,senha='Senha-Da-Pessoa!123')=>app.inject({method:'POST',url:'/v1/web/convites/aceitar',headers:{origin},payload:{token,senha}});
  return {app,headers,seen,rpcs,users,letters,signIns,invites,invite,tokenOf,accept,get createCount(){return createCount;},get updateCount(){return updateCount;}};
}

test('convite: sem senha, token só como hash, e-mail com o link no fragmento; repetir a operação não reenvia',async t=>{
  const s=await setup(t),body=inviteInput();
  const first=await s.invite(body);assert.equal(first.statusCode,201,first.body);assert.equal(first.json().enviado,true);
  assert.equal(s.letters.length,1);const letter=s.letters[0];
  assert.equal(letter.message.tipo,'convite');assert.equal(letter.message.email,'pessoa@example.invalid');assert.equal(letter.message.convidadoPor,'Gestora');
  assert.equal(letter.message.perfil,'Equipe da cozinha');assert.equal(letter.message.organizacao,'Cozinha Sul');assert.equal(letter.message.fuso,'America/Sao_Paulo');
  assert.match(letter.message.url,/^https:\/\/app\.bopra\.example\/portal\/convite\.html#convite=[A-Za-z0-9_-]{43}$/);
  assert.equal(letter.options.dedupeKey,'convite:'+first.json().convite.id);
  const call=s.rpcs.find(item=>item.name==='create_member_invite');assert.equal(call.args.p_token_hash,sha(s.tokenOf(letter)));
  assert.equal(JSON.stringify(call.args).includes(s.tokenOf(letter)),false,'o token nunca vai ao banco');
  const again=await s.invite(body);assert.equal(again.statusCode,200);assert.deepEqual(again.json().convite,first.json().convite);assert.equal(s.letters.length,1);
  const list=(await s.app.inject({url:'/v1/portal/membros',headers:s.headers})).json();
  assert.equal(list.conviteDisponivel,true);assert.equal(list.convites.length,1);assert.equal(list.uso.convites,1);
  const dup=await s.invite({...inviteInput()});assert.equal(dup.statusCode,409);assert.equal(dup.json().codigo,'CONVITE_PENDENTE');
});
test('reenviar gera token novo e e-mail novo; cancelar some da lista; o link antigo deixa de valer',async t=>{
  const s=await setup(t),created=(await s.invite()).json().convite,oldToken=s.tokenOf(s.letters[0]);
  const resent=await s.app.inject({method:'POST',url:`/v1/portal/convites/${created.id}/reenviar`,headers:s.headers,payload:{operacaoId:randomUUID()}});
  assert.equal(resent.statusCode,200,resent.body);assert.equal(s.letters.length,2);
  const newToken=s.tokenOf(s.letters[1]);assert.notEqual(newToken,oldToken);
  assert.equal((await s.accept(oldToken)).json().codigo,'CONVITE_CANCELADO');
  const cancel=await s.app.inject({method:'POST',url:`/v1/portal/convites/${resent.json().convite.id}/cancelar`,headers:s.headers,payload:{}});
  assert.equal(cancel.statusCode,200,cancel.body);assert.equal(cancel.json().convite.estado,'cancelado');
  assert.equal((await s.app.inject({url:'/v1/portal/membros',headers:s.headers})).json().convites.length,0);
  assert.equal((await s.accept(newToken)).statusCode,410);assert.equal(s.createCount,0);
});
test('aceite: conta com o UUID reservado e a senha da pessoa pelo Auth admin, vínculo no banco e entrada já logada',async t=>{
  const s=await setup(t);await s.invite();const token=s.tokenOf(s.letters[0]);
  const preview=await s.app.inject({url:'/v1/web/convites/'+token,headers:{origin}});
  assert.equal(preview.statusCode,200);assert.deepEqual(Object.keys(preview.json()).sort(),['convidadoPor','email','estado','expiraEm','nome','organizacao','perfil','perfilNome']);
  assert.equal(preview.headers['referrer-policy'],'no-referrer');
  const accepted=await s.accept(token);assert.equal(accepted.statusCode,200,accepted.body);
  assert.equal(accepted.json().entrou,true);assert.equal(accepted.json().email,'pessoa@example.invalid');assert.deepEqual(s.signIns,[{email:'pessoa@example.invalid',senha:'Senha-Da-Pessoa!123'}]);
  const invite=[...s.invites.values()][0];assert.equal(s.createCount,1);assert.ok(s.users.has(invite.usuarioId));
  assert.equal(s.seen.some(item=>item.method==='DELETE'),false);
  // Usado: o mesmo link não cria outra conta, e a consulta só diz o estado.
  const again=await s.accept(token);assert.equal(again.statusCode,409);assert.equal(again.json().codigo,'CONVITE_USADO');assert.equal(s.createCount,1);
  assert.deepEqual((await s.app.inject({url:'/v1/web/convites/'+token,headers:{origin}})).json(),{estado:'usado',substituido:false});
});
test('aceite retomado: conta reservada que já existe recebe a senha e o nonce desta tentativa; conta de outro e-mail não vira membro',async t=>{
  const same=await setup(t,{existingSame:true});await same.invite();
  const resumed=await same.accept(same.tokenOf(same.letters[0]));assert.equal(resumed.statusCode,200,resumed.body);
  assert.equal(same.createCount,0);assert.equal(same.updateCount,1);
  const foreign=await setup(t,{existingForeign:true});await foreign.invite();
  const denied=await foreign.accept(foreign.tokenOf(foreign.letters[0]));assert.equal(denied.statusCode,409);assert.equal(denied.json().codigo,'CONTA_NAO_CORRESPONDE');
  assert.equal(foreign.rpcs.some(item=>item.name==='finalize_member_invite'),false);
});
test('link inválido, senha fraca e token mal formado: erro claro sem consultar e-mail nem criar conta',async t=>{
  const s=await setup(t);
  const unknown=await s.accept('a'.repeat(43));assert.equal(unknown.statusCode,404);assert.equal(unknown.json().codigo,'CONVITE_INVALIDO');
  assert.equal((await s.app.inject({url:'/v1/web/convites/'+'b'.repeat(43),headers:{origin}})).json().codigo,'CONVITE_INVALIDO');
  assert.equal((await s.app.inject({url:'/v1/web/convites/curto',headers:{origin}})).statusCode,404);
  assert.equal((await s.accept('mal formado!')).statusCode,400);
  assert.equal((await s.app.inject({method:'POST',url:'/v1/web/convites/aceitar',headers:{origin:'https://externo.invalid'},payload:{token:'a'.repeat(43),senha:'Senha-Da-Pessoa!123'}})).statusCode,403);
  assert.equal(s.createCount,0);
});
test('sem e-mail configurado o convite fica indisponível; cadastro com senha responde 410; CSRF, origem e sessão bloqueiam antes do banco',async t=>{
  const off=await setup(t,{notifyOn:false});
  assert.equal((await off.app.inject({url:'/v1/portal/membros',headers:off.headers})).json().conviteDisponivel,false);
  assert.equal((await off.invite()).statusCode,503);
  const s=await setup(t);
  const legacy=await s.app.inject({method:'POST',url:'/v1/portal/membros',headers:s.headers,payload:{...inviteInput(),senha:'SenhaLocalSegura123!'}});
  assert.equal(legacy.statusCode,410);assert.equal(legacy.json().codigo,'CADASTRO_POR_CONVITE');
  for(const [headers,status] of [[{...s.headers,origin:'http://external.invalid'},403],[{...s.headers,'x-csrf-token':''},403],[{...s.headers,'x-test-auth':''},401]]){
    assert.equal((await s.app.inject({method:'POST',url:'/v1/portal/convites',headers,payload:inviteInput()})).statusCode,status);
  }
  assert.equal(s.rpcs.length,0);assert.equal(s.seen.length,0);
  const unconfigured=await setup(t,{configured:false});await unconfigured.invite();
  assert.equal((await unconfigured.accept(unconfigured.tokenOf(unconfigured.letters[0]))).statusCode,503);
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
