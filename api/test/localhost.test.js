import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildLocalApp,localCredentials,localIds } from '../scripts/localhost-app.mjs';
import { startLocalTrial } from './local-trial.mjs';
import { trocarSenhaProvisoria } from './support/troca-de-senha.js';
import { convidarEAceitar } from './support/convite.js';

const origin='http://localhost:4173';
async function setup(t,options){const app=await buildLocalApp(options);t.after(()=>app.close());await startLocalTrial(app);return app;}
async function login(app){
  const response=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:localCredentials});
  assert.equal(response.statusCode,200,response.body);
  const cookie=response.headers['set-cookie'].map(value=>value.split(';')[0]).join('; ');
  assert.ok(response.headers['set-cookie'].some(value=>value.includes('HttpOnly')));
  assert.equal(response.json().token,undefined);
  return {origin,cookie,'x-csrf-token':response.json().csrfToken};
}
const change=(entity,id,body,base=0)=>({id:randomUUID(),entidade:entity,registroId:id,tipo:base?'ATUALIZACAO':'CRIACAO',corpo:JSON.stringify({unidadeId:localIds.unit,...body}),criadaEmMillis:Date.now(),versaoBase:base});

test('localhost autentica via API real, recusa senha incorreta, bearer inventado e CSRF ausente',async t=>{
  const app=await setup(t);
  const bad=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:{...localCredentials,senha:'SenhaIncorreta!'}});
  assert.equal(bad.statusCode,401);
  assert.equal((await app.inject({url:'/v1/sincronizacao/snapshot',headers:{authorization:'Bearer '+('a'.repeat(40))}})).statusCode,401);
  assert.equal((await app.inject({url:'/v1/portal/assinatura',headers:{origin}})).statusCode,401);
  const headers=await login(app);
  const csrfMissing={...headers};delete csrfMissing['x-csrf-token'];
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers:csrfMissing,payload:{plano:'essencial'}})).statusCode,403);
  const status=await app.inject({url:'/v1/portal/assinatura',headers});assert.equal(status.json().modo,'local');
  assert.equal(status.json().catalogo[0].precoMensalCentavos,9900);
  assert.equal((await app.inject({method:'POST',url:'/v1/web/acesso/sair',headers,payload:{}})).statusCode,204);
  assert.equal((await app.inject({url:'/v1/portal/assinatura',headers})).statusCode,401);
});

test('alteração portal persiste após reiniciar e aparece no snapshot móvel com versão e autoria',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'saniflow-local-test-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const options={statePath:join(directory,'state.json')};const app=await buildLocalApp(options);
  await startLocalTrial(app);
  const headers=await login(app),id=randomUUID();
  const payload=change('medicao',id,{equipamentoId:'00000000-0000-0000-0000-000000000021',leitura:3,emMillis:Date.now(),autorId:'foreign',autorNome:'foreign',dentroDaFaixa:true});
  const response=await app.inject({method:'POST',url:'/v1/portal/alteracao',headers,payload});
  assert.equal(response.statusCode,200,response.body);assert.deepEqual(response.json().aceitos,[payload.id]);
  const portal=await app.inject({url:'/v1/portal/snapshot',headers});assert.equal(portal.json().dados.temperatures[0].value,3);
  await app.close();
  const restarted=await buildLocalApp(options);t.after(()=>restarted.close());
  const mobile=await restarted.inject({method:'POST',url:'/v1/acesso/entrar',payload:localCredentials});assert.equal(mobile.statusCode,200,mobile.body);
  const snapshot=await restarted.inject({url:'/v1/sincronizacao/snapshot',headers:{authorization:'Bearer '+mobile.json().token}});
  const record=snapshot.json().registros.medicao[0];assert.equal(record.id,id);assert.equal(record.versao,1);assert.equal(record.corpo.autorId,localIds.user);
  assert.equal((await restarted.inject({url:'/v1/portal/snapshot',headers})).statusCode,401,'sessões não são gravadas no disco');
});

test('versão conflitante não sobrescreve e reentrega é idempotente; unidade externa é recusada',async t=>{
  const app=await setup(t),headers=await login(app),id=randomUUID();const payload=change('produto',id,{nome:'Feijão',ativo:true});
  for(let attempt=0;attempt<2;attempt++)assert.equal((await app.inject({method:'POST',url:'/v1/portal/alteracao',headers,payload})).statusCode,200);
  const stale=await app.inject({method:'POST',url:'/v1/portal/alteracao',headers,payload:change('produto',id,{nome:'Sobrescrever'})});
  assert.equal(stale.statusCode,409);assert.equal(stale.json().recusados[0].motivo,'VERSAO_CONFLITANTE');
  const foreign=await app.inject({method:'POST',url:'/v1/portal/alteracao',headers,payload:change('produto',randomUUID(),{nome:'Externo',unidadeId:randomUUID()})});
  assert.equal(foreign.statusCode,403);
  const snapshot=(await app.inject({url:'/v1/portal/snapshot',headers})).json().dados;assert.equal(snapshot.products.filter(product=>product.name==='Feijão').length,1);
});

test('teste de assinatura não renova ao trocar plano, suporta cancelamento e termina sem inventar pagamento',async t=>{
  let current=Date.now();const app=await setup(t,{now:()=>current});let headers=await login(app);
  const checkout=async plano=>(await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers,payload:{plano}}));
  const first=await checkout('essencial');assert.equal(first.statusCode,200,first.body);assert.equal(first.json().simulado,true);const end=first.json().assinatura.trial_end;
  assert.equal((await checkout('rede')).json().assinatura.trial_end,end);
  for(const [action,canceled] of [['cancelar',true],['reativar',false]]){
    const response=await app.inject({method:'POST',url:`/v1/portal/assinatura/${action}`,headers,payload:{}});assert.equal(response.statusCode,200,response.body);assert.equal(response.json().assinatura.cancel_at_period_end,canceled);
  }
  current+=15*86400000;headers=await login(app);
  const status=(await app.inject({url:'/v1/portal/assinatura',headers})).json();assert.equal(status.assinatura.status,'expired');
  assert.equal((await checkout('profissional')).statusCode,409);assert.equal((await app.inject({url:'/v1/portal/assinatura/faturas',headers})).json().faturas.length,0);
});

test('limites locais impedem criar segunda unidade no Essencial e downgrade com uso acima do plano',async t=>{
  const app=await setup(t),headers=await login(app);
  const unit={id:randomUUID(),operacaoId:randomUUID(),versaoBase:0,dados:{nome:'Segunda cozinha',segmento:'restaurante',fuso:'America/Sao_Paulo'}};
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/unidades',headers,payload:unit})).statusCode,409);
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers,payload:{plano:'profissional'}})).statusCode,200);
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/unidades',headers,payload:unit})).statusCode,200);
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers,payload:{plano:'essencial'}})).statusCode,409);
});

test('reserva de lote repete requestId sem reutilizar faixas entre aparelhos',async t=>{
  const app=await setup(t),headers=await login(app);
  const payload={unidadeId:localIds.unit,deviceId:randomUUID(),data:'2026-10-03',requestId:randomUUID()};
  const reserve=async body=>(await app.inject({method:'POST',url:'/v1/portal/lotes/faixa',headers,payload:body}));
  const first=await reserve(payload);assert.equal(first.statusCode,200,first.body);
  assert.deepEqual((await reserve(payload)).json(),first.json());
  const other=(await reserve({...payload,requestId:randomUUID(),deviceId:randomUUID()})).json();assert.ok(other.inicio>first.json().fim);
});

test('equipe cozinha com validades registra produção; alias etiquetagem só amplia leitura',async t=>{
  const app=await setup(t),admin=await login(app),password='CozinhaLocal123!';
  const createCook=async(module,email)=>{
    const response=await convidarEAceitar(app,{headers:admin,payload:{
      operacaoId:randomUUID(),nome:'Equipe da cozinha',email,senha:password,perfil:'equipeCozinha',
      unidades:[{unidadeId:localIds.unit,modulos:[module]}]
    }});
    assert.equal(response.statusCode,200,response.body);
    await trocarSenhaProvisoria(app,{email,senha:password});
    const loginResponse=await app.inject({method:'POST',url:'/v1/acesso/entrar',payload:{email,senha:password}});
    assert.equal(loginResponse.statusCode,200,loginResponse.body);
    assert.equal(loginResponse.json().perfil,'EQUIPE_COZINHA');
    return {id:response.json().membro.id,headers:{authorization:'Bearer '+loginResponse.json().token}};
  };
  const production=await createCook('validades','producao@example.invalid');
  const catalog=await createCook('etiquetagem','catalogo@example.invalid');
  const snapshot=async account=>{
    const response=await app.inject({url:'/v1/sincronizacao/snapshot',headers:account.headers});
    assert.equal(response.statusCode,200,response.body);return response.json();
  };
  const productId='00000000-0000-0000-0000-000000000020';
  for(const account of [production,catalog]){
    assert.equal((await snapshot(account)).registros.produto.some(product=>product.id===productId),true);
  }
  const request={unidadeId:localIds.unit,deviceId:randomUUID(),data:'2026-10-04',requestId:randomUUID()};
  const reserve=async(account,payload)=>app.inject({method:'POST',url:'/v1/lotes/faixa',headers:account.headers,payload});
  const response=await reserve(production,request);assert.equal(response.statusCode,200,response.body);
  const range=response.json(),lotId=randomUUID();
  const body={produtoId:productId,nomeDoProduto:'Arroz cozido',codigo:`L-0410-${String(range.inicio).padStart(3,'0')}`,
    reservaId:range.reservaId,manipuladoEmIso:'2026-10-04T10:00:00',venceEmIso:'2026-10-07T23:59:59',
    conservacao:'RESFRIADO',quantidade:2.5,unidadeDeMedida:'QUILO',localId:null,
    regra:{quantidade:3,unidade:'DIAS',base:'MANIPULACAO',venceNoFimDoDia:true},autorId:'foreign',autorNome:'foreign'};
  const lot=change('LOTE',lotId,body);
  const saved=await app.inject({method:'POST',url:'/v1/sincronizacao/alteracoes',headers:production.headers,payload:[lot]});
  assert.equal(saved.statusCode,200,saved.body);assert.deepEqual(saved.json().aceitos,[lot.id]);
  for(const account of [production,catalog]){
    const record=(await snapshot(account)).registros.lote.find(row=>row.id===lotId);
    assert.equal(record.corpo.quantidade,2.5);assert.equal(record.corpo.autorId,production.id);
  }
  const deniedRange=await reserve(catalog,{...request,deviceId:randomUUID(),requestId:randomUUID()});
  assert.equal(deniedRange.statusCode,403,deniedRange.body);
  const deniedLot=change('LOTE',randomUUID(),body);
  const denied=await app.inject({method:'POST',url:'/v1/sincronizacao/alteracoes',headers:catalog.headers,payload:[deniedLot]});
  assert.equal(denied.statusCode,200,denied.body);assert.deepEqual(denied.json().aceitos,[]);
  assert.equal(denied.json().recusados[0].motivo,'SEM_PERMISSAO');
  assert.equal((await snapshot(production)).registros.lote.some(row=>row.id===deniedLot.registroId),false);
  const next=await reserve(production,{...request,requestId:randomUUID()});
  assert.equal(next.statusCode,200,next.body);assert.equal(next.json().inicio,range.fim+1,'reserva recusada não consome códigos');
});

test('contrato móvel normaliza entidade enum uppercase e guarda snapshot compartilhado com portal',async t=>{
  const app=await setup(t);
  const loginResponse=await app.inject({method:'POST',url:'/v1/acesso/entrar',payload:localCredentials});
  const headers={authorization:'Bearer '+loginResponse.json().token},id=randomUUID();
  const payload=change('PRODUTO',id,{nome:'Produto móvel',ativo:true});
  const response=await app.inject({method:'POST',url:'/v1/sincronizacao/alteracoes',headers,payload:[payload]});
  assert.equal(response.statusCode,200,response.body);assert.deepEqual(response.json().aceitos,[payload.id]);
  const snapshot=(await app.inject({url:'/v1/sincronizacao/snapshot',headers})).json();
  assert.equal(snapshot.registros.produto.find(row=>row.id===id).corpo.nome,'Produto móvel');
  assert.equal(snapshot.registros.PRODUTO,undefined);
  const web=await login(app);
  assert.equal((await app.inject({url:'/v1/portal/snapshot',headers:web})).json().dados.products.some(row=>row._recordId===id),true);
});

test('contrato Swift camelCase herda unidade do lote para movimento e normaliza exclusão',async t=>{
  const app=await setup(t),headers=await login(app),id=randomUUID(),movementId=randomUUID();
  const lot=change('LOTE',id,{codigo:'L-0310-001',produtoId:'00000000-0000-0000-0000-000000000020'});
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/alteracao',headers,payload:lot})).statusCode,200);
  const movement={...change('movimentoDeLote',movementId,{}),corpo:JSON.stringify({loteId:id,tipo:'PRODUCAO'})};
  const response=await app.inject({method:'POST',url:'/v1/portal/alteracao',headers,payload:movement});
  assert.equal(response.statusCode,200,response.body);assert.deepEqual(response.json().aceitos,[movement.id]);
  const remove={...change('movimentoDeLote',movementId,{loteId:id},1),tipo:'exclusao'};
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/alteracao',headers,payload:remove})).statusCode,200);
  const unknown={...movement,id:randomUUID(),registroId:randomUUID(),corpo:JSON.stringify({loteId:randomUUID()})};
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/alteracao',headers,payload:unknown})).statusCode,403);
});
