import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp,readFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildLocalApp,localCredentials,localIds } from '../scripts/localhost-app.mjs';
import { startLocalTrial } from './local-trial.mjs';

const origin='http://localhost:4173',password='MembroLocal123!';
async function setup(t,options){const app=await buildLocalApp(options);t.after(()=>app.close());await startLocalTrial(app);for(const other of options?.additionalOrganizations||[])await startLocalTrial(app,{credentials:{email:other.email,senha:other.senha}});return app;}
async function webLogin(app,credentials=localCredentials){
  const response=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:credentials});
  assert.equal(response.statusCode,200,response.body);
  return {origin,cookie:response.headers['set-cookie'].map(value=>value.split(';')[0]).join('; '),'x-csrf-token':response.json().csrfToken};
}
const input=(overrides={})=>({operacaoId:randomUUID(),nome:'Membro de teste',email:'membro@example.invalid',senha:password,perfil:'equipeCozinha',unidades:[{unidadeId:localIds.unit,modulos:['temperaturas']}],...overrides});
const create=(app,headers,body=input())=>app.inject({method:'POST',url:'/v1/portal/membros',headers,payload:body});
const edit=(app,headers,member,overrides={})=>app.inject({method:'PATCH',url:'/v1/portal/membros/'+member.id,headers,payload:{operacaoId:randomUUID(),versaoBase:member.versao,nome:member.nome,perfil:member.perfil,ativo:member.ativo,unidades:member.unidades,...overrides}});
async function mobileLogin(app,email){
  const response=await app.inject({method:'POST',url:'/v1/acesso/entrar',payload:{email,senha:password}});
  assert.equal(response.statusCode,200,response.body);return response.json();
}
const temperatureChange=unit=>({id:randomUUID(),entidade:'MEDICAO',registroId:randomUUID(),tipo:'CRIACAO',corpo:JSON.stringify({unidadeId:unit,equipamentoId:'00000000-0000-0000-0000-000000000021',leitura:3,emMillis:Date.now(),autorId:'foreign',autorNome:'foreign'}),criadaEmMillis:Date.now(),versaoBase:0});

test('cada membro autentica individualmente, aplica perfil/módulos e autoria nativa correta',async t=>{
  const app=await setup(t),admin=await webLogin(app);
  const response=await create(app,admin);assert.equal(response.statusCode,200,response.body);const member=response.json().membro;
  const session=await mobileLogin(app,member.email);assert.equal(session.profissionalId,member.id);assert.equal(session.perfil,'EQUIPE_COZINHA');
  const bearer={authorization:'Bearer '+session.token};
  const snapshot=await app.inject({url:'/v1/sincronizacao/snapshot',headers:bearer});
  assert.equal(snapshot.statusCode,200,snapshot.body);assert.deepEqual(snapshot.json().unidades.map(unit=>unit.id),[localIds.unit]);
  const change=temperatureChange(localIds.unit),saved=await app.inject({method:'POST',url:'/v1/sincronizacao/alteracoes',headers:bearer,payload:[change]});
  assert.equal(saved.statusCode,200,saved.body);assert.deepEqual(saved.json().aceitos,[change.id]);
  const record=(await app.inject({url:'/v1/sincronizacao/snapshot',headers:bearer})).json().registros.medicao[0];
  assert.equal(record.corpo.autorId,member.id);assert.equal(record.corpo.autorNome,member.nome);
  const forbidden={...temperatureChange(localIds.unit),entidade:'PRODUTO'};
  assert.equal((await app.inject({method:'POST',url:'/v1/sincronizacao/alteracoes',headers:bearer,payload:[forbidden]})).json().recusados[0].motivo,'SEM_PERMISSAO');
  const cook=await webLogin(app,{email:member.email,senha:password});
  assert.equal((await create(app,cook,input({email:'nao@example.invalid'}))).statusCode,403);
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers:cook,payload:{plano:'rede'}})).statusCode,403);
  const readonly=(await create(app,admin,input({email:'cliente@example.invalid',perfil:'cliente'}))).json().membro;
  const client=await mobileLogin(app,readonly.email);
  const attempt=await app.inject({method:'POST',url:'/v1/sincronizacao/alteracoes',headers:{authorization:'Bearer '+client.token},payload:[temperatureChange(localIds.unit)]});
  assert.equal(attempt.json().recusados[0].motivo,'SEM_PERMISSAO');
});

test('dependências de leitura não ampliam escrita e custos ficam ocultos em objetos aninhados',async t=>{
  const app=await setup(t),admin=await webLogin(app);
  const login=await app.inject({method:'POST',url:'/v1/acesso/entrar',payload:localCredentials}),manager={authorization:'Bearer '+login.json().token};
  const lotId=randomUUID(),insumoId=randomUUID();
  const make=(entidade,registroId,corpo,versaoBase=0)=>({id:randomUUID(),entidade,registroId,tipo:versaoBase?'ATUALIZACAO':'CRIACAO',corpo:JSON.stringify({unidadeId:localIds.unit,...corpo}),criadaEmMillis:Date.now(),versaoBase});
  const seed=[make('LOTE',lotId,{nome:'Lote de teste'}),make('INSUMO',insumoId,{nome:'Arroz',preco:150,nutricional:{proteinas:8,custo:77},itens:[{quantidade:2,price:50}]})];
  assert.equal((await app.inject({method:'POST',url:'/v1/sincronizacao/alteracoes',headers:manager,payload:seed})).json().aceitos.length,2);
  const member=(await create(app,admin,input({unidades:[{unidadeId:localIds.unit,modulos:['etiquetagem','rotulagem','fichas']}]}))).json().membro;
  const session=await mobileLogin(app,member.email),headers={authorization:'Bearer '+session.token};
  const snapshot=(await app.inject({url:'/v1/sincronizacao/snapshot',headers})).json();
  assert.equal(snapshot.registros.lote.length,1);
  const safe=snapshot.registros.insumo[0].corpo;
  assert.equal(safe.preco,undefined);assert.deepEqual(safe.nutricional,{proteinas:8});assert.deepEqual(safe.itens,[{quantidade:2}]);
  const denied=[make('LOTE',lotId,{nome:'Alterado'},1),make('INSUMO',insumoId,{custo:90},1)];
  const result=(await app.inject({method:'POST',url:'/v1/sincronizacao/alteracoes',headers,payload:denied})).json();
  assert.deepEqual(result.recusados.map(item=>item.motivo),['SEM_PERMISSAO','CAMPO_FINANCEIRO_NAO_PERMITIDO']);
  const operational=make('INSUMO',insumoId,{nome:'Arroz integral',preco:null},1);
  assert.deepEqual((await app.inject({method:'POST',url:'/v1/sincronizacao/alteracoes',headers,payload:[operational]})).json().aceitos,[operational.id]);
  const original=(await app.inject({url:'/v1/sincronizacao/snapshot',headers:manager})).json().registros.insumo[0].corpo;
  assert.equal(original.preco,150);assert.equal(original.nome,'Arroz integral');
});

test('limite3 inclui administrador, replay não conta novamente, reativação e downgrade verificam uso',async t=>{
  const app=await setup(t),headers=await webLogin(app),first=input();
  const a=await create(app,headers,first);assert.equal(a.statusCode,200,a.body);
  assert.deepEqual((await create(app,headers,first)).json(),a.json());
  assert.equal((await create(app,headers,input({email:'segundo@example.invalid'}))).statusCode,200);
  assert.equal((await create(app,headers,input({email:'terceiro@example.invalid'}))).statusCode,409);
  const listed=(await app.inject({url:'/v1/portal/membros',headers})).json();assert.equal(listed.uso.membros,3);assert.equal(listed.limites.membros,3);
  const inactive=(await edit(app,headers,a.json().membro,{ativo:false})).json().membro;
  assert.equal((await create(app,headers,input({email:'terceiro@example.invalid'}))).statusCode,200);
  assert.equal((await edit(app,headers,inactive,{ativo:true})).statusCode,409);
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers,payload:{plano:'profissional'}})).statusCode,200);
  assert.equal((await edit(app,headers,inactive,{ativo:true})).statusCode,200);
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers,payload:{plano:'essencial'}})).statusCode,409);
});

test('trial vencido retorna quota Essencial sem apagar membros existentes',async t=>{
  let now=Date.now();const app=await setup(t,{now:()=>now}),headers=await webLogin(app);
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers,payload:{plano:'profissional'}})).statusCode,200);
  for(let index=0;index<3;index++)assert.equal((await create(app,headers,input({email:`expira${index}@example.invalid`}))).statusCode,200);
  now+=15*86400000;const refreshed=await webLogin(app);
  const listed=(await app.inject({url:'/v1/portal/membros',headers:refreshed})).json();
  assert.equal(listed.uso.membros,4);assert.equal(listed.limites.membros,3);assert.equal(listed.membros.length,4);
  assert.equal((await create(app,refreshed,input({email:'semvaga@example.invalid'}))).statusCode,402);
});

test('desativação e mudança de senha revogam web, bearer e refresh; último administrador protegido',async t=>{
  const app=await setup(t),headers=await webLogin(app),member=(await create(app,headers)).json().membro;
  const web=await webLogin(app,{email:member.email,senha:password}),native=await mobileLogin(app,member.email);
  const inactive=(await edit(app,headers,member,{ativo:false})).json().membro;
  assert.equal((await app.inject({url:'/v1/web/acesso/sessao',headers:web})).statusCode,401);
  assert.equal((await app.inject({url:'/v1/sincronizacao/snapshot',headers:{authorization:'Bearer '+native.token}})).statusCode,401);
  assert.equal((await app.inject({method:'POST',url:'/v1/acesso/renovar',payload:{renovacao:native.renovacao}})).statusCode,401);
  assert.equal((await app.inject({method:'POST',url:'/v1/acesso/entrar',payload:{email:member.email,senha:password}})).statusCode,401);
  const active=(await edit(app,headers,inactive,{ativo:true})).json().membro;
  const renewed=await mobileLogin(app,member.email);
  assert.equal((await edit(app,headers,active,{senha:'NovaSenhaLocal123!'})).statusCode,200);
  assert.equal((await app.inject({url:'/v1/sincronizacao/snapshot',headers:{authorization:'Bearer '+renewed.token}})).statusCode,401);
  const admin=(await app.inject({url:'/v1/portal/membros',headers})).json().membros.find(item=>item.id===localIds.user);
  assert.equal((await edit(app,headers,admin,{ativo:false})).statusCode,409);
  assert.equal((await edit(app,headers,admin,{perfil:'cliente'})).statusCode,409);
});

test('JSON preserva hashes, acessos e auditoria no reinício sem senha ou tokens; sessões isoladas',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'saniflow-members-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const options={statePath:join(directory,'state.json')},app=await buildLocalApp(options);await startLocalTrial(app);const admin=await webLogin(app);
  const member=(await create(app,admin)).json().membro,session=await mobileLogin(app,member.email);
  const bytes=await readFile(options.statePath,'utf8'),state=JSON.parse(bytes);
  assert.equal(bytes.includes(password),false);assert.equal(bytes.includes(localCredentials.senha),false);assert.equal(bytes.includes(session.token),false);assert.equal(bytes.includes(session.renovacao),false);
  assert.equal(state.users.find(user=>user.id===member.id).password.algorithm,'scrypt');assert.equal(state.sessionMetadata.filter(row=>!row.revokedAt).length,2);assert.equal(state.sessionMetadata.filter(row=>row.revokedAt).length,1);
  assert.equal(state.audit.find(event=>event.targetId===member.id).actorId,localIds.user);
  await app.close();const restarted=await setup(t,options),newSession=await mobileLogin(restarted,member.email);
  assert.equal(newSession.profissionalId,member.id);
  assert.equal((await restarted.inject({url:'/v1/sincronizacao/snapshot',headers:{authorization:'Bearer '+session.token}})).statusCode,401);
  const list=(await restarted.inject({url:'/v1/portal/membros',headers:await webLogin(restarted)})).json();assert.equal(list.membros.find(item=>item.id===member.id).unidades[0].unidadeId,localIds.unit);
});

test('CSRF, origem, versão e tenants impedem cadastro externo; limites separados por organização',async t=>{
  const other={id:randomUUID(),userId:randomUUID(),email:'outraempresa@example.invalid',senha:password};
  const app=await setup(t,{additionalOrganizations:[other]}),admin=await webLogin(app),otherAdmin=await webLogin(app,{email:other.email,senha:password});
  assert.equal((await create(app,{...admin,'x-csrf-token':''})).statusCode,403);
  assert.equal((await create(app,{...admin,origin:'https://external.invalid'})).statusCode,403);
  assert.equal((await create(app,admin,input({unidades:[{unidadeId:randomUUID(),modulos:['temperaturas']}]}))).statusCode,403);
  const member=(await create(app,admin)).json().membro;
  assert.equal((await edit(app,otherAdmin,member)).statusCode,404);
  assert.equal((await edit(app,admin,member,{versaoBase:member.versao+1})).statusCode,409);
  const list=(await app.inject({url:'/v1/portal/membros',headers:otherAdmin})).json();assert.equal(list.membros.length,1);assert.equal(list.uso.membros,1);assert.equal(list.uso.unidades,0);
  const another=(await create(app,otherAdmin,input({email:'membrooutra@example.invalid',unidades:[]}))).json().membro;
  const native=await mobileLogin(app,another.email),bearer={authorization:'Bearer '+native.token};
  assert.deepEqual((await app.inject({url:'/v1/sincronizacao/snapshot',headers:bearer})).json().unidades,[]);
  assert.equal((await app.inject({method:'POST',url:'/v1/sincronizacao/alteracoes',headers:bearer,payload:[temperatureChange(localIds.unit)]})).json().recusados[0].motivo,'SEM_PERMISSAO');
});

test('cadastros simultâneos não excedem plano e password/email duplicados não viram operação nova',async t=>{
  const app=await setup(t),headers=await webLogin(app);
  const results=await Promise.all(Array.from({length:4},(_,index)=>create(app,headers,input({email:`concorrente${index}@example.invalid`}))));
  assert.equal(results.filter(response=>response.statusCode===200).length,2);assert.equal(results.filter(response=>response.statusCode===409).length,2);
  const succeeded=results.find(response=>response.statusCode===200).json().membro;
  const update=await edit(app,headers,succeeded,{nome:'Nome atualizado'});assert.equal(update.statusCode,200);
  assert.equal((await edit(app,headers,succeeded,{nome:'Versão antiga'})).statusCode,409);
});
