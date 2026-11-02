import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp,readFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildLocalApp,localCredentials,localIds } from '../scripts/localhost-app.mjs';
import { startLocalTrial } from './local-trial.mjs';
import { convidarEAceitar } from './support/convite.js';

const origin='http://localhost:4173',password='MembroLocal123!';
async function setup(t,options){const app=await buildLocalApp(options);t.after(()=>app.close());await startLocalTrial(app);for(const other of options?.additionalOrganizations||[])await startLocalTrial(app,{credentials:{email:other.email,senha:other.senha}});return app;}
async function webLogin(app,credentials=localCredentials){
  const response=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:credentials});
  assert.equal(response.statusCode,200,response.body);
  return {origin,cookie:response.headers['set-cookie'].map(value=>value.split(';')[0]).join('; '),'x-csrf-token':response.json().csrfToken};
}
const input=(overrides={})=>({operacaoId:randomUUID(),nome:'Membro de teste',email:'membro@example.invalid',senha:password,perfil:'equipeCozinha',unidades:[{unidadeId:localIds.unit,modulos:['temperaturas']}],...overrides});
// Cadastro só por convite: a gestão convida, a pessoa aceita pelo link da caixa
// local com a própria senha (support/convite.js) e volta como membro.
const create=(app,headers,body=input())=>convidarEAceitar(app,{headers,payload:body});
const edit=(app,headers,member,overrides={})=>app.inject({method:'PATCH',url:'/v1/portal/membros/'+member.id,headers,payload:{operacaoId:randomUUID(),versaoBase:member.versao,nome:member.nome,perfil:member.perfil,ativo:member.ativo,unidades:member.unidades,...overrides}});
async function mobileLogin(app,email){
  const response=await app.inject({method:'POST',url:'/v1/acesso/entrar',payload:{email,senha:password}});
  assert.equal(response.statusCode,200,response.body);return response.json();
}
const temperatureChange=unit=>({id:randomUUID(),entidade:'MEDICAO',registroId:randomUUID(),tipo:'CRIACAO',corpo:JSON.stringify({unidadeId:unit,equipamentoId:'00000000-0000-0000-0000-000000000021',leitura:3,minimo:0,maximo:4,dentroDaFaixa:true,emMillis:Date.now(),autorId:'foreign',autorNome:'foreign'}),criadaEmMillis:Date.now(),versaoBase:0});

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
  assert.equal(state.users.find(user=>user.id===member.id).password.algorithm,'scrypt');assert.equal(state.sessionMetadata.filter(row=>!row.revokedAt).length,3,'gestão, entrada ao aceitar o convite e app do membro');
  assert.equal(state.users.find(user=>user.id===member.id).mustChangePassword,undefined,'a senha do convite é da própria pessoa');
  // O convite fica com o hash do token; o link (com o token) só existe na caixa.
  const convite=state.invites.find(item=>item.email===member.email);
  assert.match(convite.token_hash,/^[0-9a-f]{64}$/);assert.equal(convite.accepted_user_id,member.id);
  assert.equal(bytes.includes(new URL(app.localMailRecovery.read(app.localMailRecovery.list()[0].id).link).hash.slice(9)),false);
  assert.equal(state.audit.find(event=>event.targetId===convite.id&&event.action==='convite.criado').actorId,localIds.user);
  assert.equal(state.audit.find(event=>event.targetId===member.id).action,'membro.entrou_por_convite');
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

// T1 a T5 da rodada de 28/10/2026: o simulador local recusa o mesmo que o banco
// (migrations 20261029000000 a 20261029000400) e aceita o caminho legítimo.
test('simulador local espelha T1 a T5: faixa, NC, exclusão, autoria e validade',async t=>{
  const app=await setup(t),admin=await webLogin(app);
  const login=await app.inject({method:'POST',url:'/v1/acesso/entrar',payload:localCredentials}),manager={authorization:'Bearer '+login.json().token};
  const member=(await create(app,admin,input({nome:'Rita Equipe',unidades:[{unidadeId:localIds.unit,modulos:['temperaturas','visitas','validades','agenda']}]}))).json().membro;
  const team={authorization:'Bearer '+(await mobileLogin(app,member.email)).token};
  const make=(entidade,registroId,corpo,versaoBase=0,tipo=versaoBase?'ATUALIZACAO':'CRIACAO')=>({id:randomUUID(),entidade,registroId,tipo,corpo:JSON.stringify({unidadeId:localIds.unit,...corpo}),criadaEmMillis:Date.now(),versaoBase});
  const sync=async(headers,change)=>(await app.inject({method:'POST',url:'/v1/sincronizacao/alteracoes',headers,payload:[change]})).json();
  const reason=async(headers,change)=>(await sync(headers,change)).recusados[0]?.motivo;
  const ok=async(headers,change)=>assert.deepEqual((await sync(headers,change)).aceitos,[change.id]);
  const snapshot=async entity=>(await app.inject({url:'/v1/sincronizacao/snapshot',headers:manager})).json().registros[entity]||[];
  const equipment='00000000-0000-0000-0000-000000000021';
  const reading=(leitura,minimo,maximo,dentroDaFaixa,extra={})=>({equipamentoId:equipment,leitura,minimo,maximo,dentroDaFaixa,emMillis:Date.now(),...extra});
  // T1: faixa inventada e avaliação invertida; a faixa antiga do equipamento continua valendo.
  assert.equal(await reason(team,make('MEDICAO',randomUUID(),reading(20,-100,300,true))),'MEDICAO_FAIXA_DIVERGENTE');
  assert.equal(await reason(team,make('MEDICAO',randomUUID(),reading(20,0,4,true))),'MEDICAO_AVALIACAO_DIVERGENTE');
  await ok(manager,make('EQUIPAMENTO',equipment,{nome:'Geladeira de preparo',minimo:2,maximo:8,turnos:['MANHA'],ativo:true},1));
  await ok(team,make('MEDICAO',randomUUID(),reading(1,0,4,true)));
  await ok(team,make('MEDICAO',randomUUID(),reading(1,2,8,false)));
  // T4: autoria da sessão, também na ação corretiva enviada junto com a leitura.
  const forged=randomUUID();
  await ok(team,make('MEDICAO',forged,reading(9,2,8,false,{autorId:'x',autorNome:'Fiscal',acaoCorretiva:'Porta fechada',acaoAutorId:'x',acaoAutorNome:'Fiscal'})));
  const stored=(await snapshot('medicao')).find(row=>row.id===forged).corpo;
  assert.equal(stored.autorId,member.id);assert.equal(stored.autorNome,'Rita Equipe');
  assert.equal(stored.acaoAutorId,member.id);assert.equal(stored.acaoAutorNome,'Rita Equipe');
  // T2: a equipe não fecha nem tira a NC de EM_VERIFICACAO; a gestora conclui.
  const visit=randomUUID(),issue=randomUUID();
  await ok(manager,make('VISITA',visit,{roteiroId:'roteiro-rdc216',donoId:localIds.user,iniciadaEmMillis:Date.now(),situacao:'EM_ANDAMENTO'}));
  await ok(team,make('NAO_CONFORMIDADE',issue,{visitaId:visit,descricao:'Porta sem vedação',fechada:false,fechadaEmMillis:null}));
  assert.equal(await reason(team,make('NAO_CONFORMIDADE',issue,{fechada:true},1)),'SEM_PERMISSAO');
  assert.equal(await reason(team,make('NAO_CONFORMIDADE',issue,{fechadaEmMillis:Date.now()},1)),'SEM_PERMISSAO');
  assert.equal(await reason(team,make('NAO_CONFORMIDADE',issue,{situacaoAcao:'EM_VERIFICACAO'},1)),'ACAO_TRANSICAO_INVALIDA');
  await ok(team,make('NAO_CONFORMIDADE',issue,{acaoCorretiva:'Trocar vedação',situacaoAcao:'EM_ANDAMENTO'},1));
  await ok(team,make('NAO_CONFORMIDADE',issue,{execucaoDescricao:'Trocada',execucaoEmMillis:Date.now(),situacaoAcao:'EM_VERIFICACAO'},2));
  assert.equal(await reason(team,make('NAO_CONFORMIDADE',issue,{situacaoAcao:'EM_ANDAMENTO'},3)),'SEM_PERMISSAO');
  await ok(manager,make('NAO_CONFORMIDADE',issue,{resultadoEficacia:'EFICAZ',situacaoAcao:'CONCLUIDA',fechada:true,fechadaEmMillis:Date.now()},3));
  assert.equal(await reason(manager,make('NAO_CONFORMIDADE',issue,{situacaoAcao:'EM_ANDAMENTO',fechada:false,fechadaEmMillis:null},4)),'ACAO_TRANSICAO_INVALIDA');
  // T5 e T3: validade imutável; só a gestora exclui.
  const lot=randomUUID();
  await ok(team,make('LOTE',lot,{nomeDoProduto:'Arroz',codigo:'L-0101-01',manipuladoEmIso:'2026-10-28',venceEmIso:'2026-10-31',autorId:'x',autorNome:'Fiscal'}));
  assert.equal((await snapshot('lote')).find(row=>row.id===lot).corpo.autorNome,'Rita Equipe');
  assert.equal(await reason(team,make('LOTE',lot,{venceEmIso:'2026-12-27'},1)),'LOTE_VALIDADE_IMUTAVEL');
  assert.equal(await reason(manager,make('LOTE',lot,{venceEmIso:'2026-12-27'},1)),'LOTE_VALIDADE_IMUTAVEL');
  await ok(manager,make('LOTE',lot,{observacao:'Conferido',autorNome:'Outra pessoa'},1));
  assert.equal((await snapshot('lote')).find(row=>row.id===lot).corpo.autorNome,'Rita Equipe');
  assert.equal(await reason(team,make('LOTE',lot,{},2,'EXCLUSAO')),'SEM_PERMISSAO');
  assert.equal(await reason(team,make('MEDICAO',forged,{},1,'EXCLUSAO')),'SEM_PERMISSAO');
  assert.equal(await reason(team,make('NAO_CONFORMIDADE',issue,{},4,'EXCLUSAO')),'SEM_PERMISSAO');
  await ok(manager,make('LOTE',lot,{},2,'EXCLUSAO'));
  assert.equal((await snapshot('lote')).some(row=>row.id===lot),false);
});
