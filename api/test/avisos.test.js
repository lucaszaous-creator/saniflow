import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildLocalApp,localCredentials,localIds } from '../scripts/localhost-app.mjs';
import { startLocalTrial } from './local-trial.mjs';
import { trocarSenhaProvisoria } from './support/troca-de-senha.js';
import { convidarEAceitar } from './support/convite.js';

// Avisos por e-mail e prévia do resumo semanal (docs/plano-ondas-1-4.md, item 2).
const origin='http://localhost:4173';
async function setup(t){const app=await buildLocalApp();t.after(()=>app.close());await startLocalTrial(app);return app;}
async function login(app,credentials=localCredentials){
  const response=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:credentials});
  assert.equal(response.statusCode,200,response.body);
  return {origin,cookie:response.headers['set-cookie'].map(value=>value.split(';')[0]).join('; '),'x-csrf-token':response.json().csrfToken};
}
const ler=(app,headers)=>app.inject({url:'/v1/portal/avisos',headers});
const salvar=(app,headers,payload)=>app.inject({method:'POST',url:'/v1/portal/avisos',headers,payload});

test('quem nunca escolheu recebe tudo; a escolha fica gravada para a próxima leitura',async t=>{
  const app=await setup(t),headers=await login(app);
  const inicial=await ler(app,headers);
  assert.equal(inicial.statusCode,200,inicial.body);
  assert.deepEqual(inicial.json().avisos,{temperatura:true,validades:true,semanal:true,recebe:true});
  const gravada=await salvar(app,headers,{temperatura:true,validades:false,semanal:false});
  assert.equal(gravada.statusCode,200,gravada.body);
  assert.deepEqual((await ler(app,headers)).json().avisos,{temperatura:true,validades:false,semanal:false,recebe:true});
});

test('preferência incompleta ou sem CSRF é recusada e nada muda',async t=>{
  const app=await setup(t),headers=await login(app);
  assert.equal((await salvar(app,headers,{temperatura:true,validades:true})).statusCode,400);
  assert.equal((await salvar(app,headers,{temperatura:'sim',validades:true,semanal:true})).statusCode,400);
  const semCsrf={...headers};delete semCsrf['x-csrf-token'];
  assert.equal((await salvar(app,semCsrf,{temperatura:false,validades:false,semanal:false})).statusCode,403);
  assert.deepEqual((await ler(app,headers)).json().avisos,{temperatura:true,validades:true,semanal:true,recebe:true});
});

test('a gestão vê a prévia do resumo semanal com a semana passada e o assunto do e-mail',async t=>{
  const app=await setup(t),headers=await login(app);
  const response=await app.inject({url:'/v1/portal/resumo-semanal/previa',headers});
  assert.equal(response.statusCode,200,response.body);
  const {resumo,assunto}=response.json();
  assert.match(resumo.de,/^\d{4}-\d{2}-\d{2}$/);
  assert.equal(new Date(resumo.de+'T12:00:00Z').getUTCDay(),1);
  assert.equal(Date.parse(resumo.ate)-Date.parse(resumo.de),6*86_400_000);
  for(const chave of ['visitas','naoConformidades','temperaturas','atencao'])assert.ok(chave in resumo,chave);
  assert.match(assunto,/^Semana \d{2}\/\d{2} a \d{2}\/\d{2} em /);
});

test('equipe da cozinha guarda a própria escolha, não recebe resumos e não vê a prévia',async t=>{
  const app=await setup(t),gestor=await login(app),senha='Equipe-Avisos!123';
  const criado=await convidarEAceitar(app,{headers:gestor,payload:{operacaoId:randomUUID(),nome:'Equipe',email:'equipe@example.invalid',senha,perfil:'equipeCozinha',unidades:[{unidadeId:localIds.unit,modulos:['temperaturas']}]}});
  assert.equal(criado.statusCode,200,criado.body);
  await trocarSenhaProvisoria(app,{email:'equipe@example.invalid',senha});
  const equipe=await login(app,{email:'equipe@example.invalid',senha});
  assert.equal((await ler(app,equipe)).json().avisos.recebe,false);
  assert.equal((await app.inject({url:'/v1/portal/resumo-semanal/previa',headers:equipe})).statusCode,403);
});

test('o app lê e grava as mesmas preferências com o token do aparelho',async t=>{
  const app=await setup(t),web=await login(app);
  const movel=(await app.inject({method:'POST',url:'/v1/acesso/entrar',payload:localCredentials})).json();
  const bearer={authorization:'Bearer '+movel.token};
  assert.deepEqual((await app.inject({url:'/v1/avisos',headers:bearer})).json().avisos,{temperatura:true,validades:true,semanal:true,recebe:true});
  const gravada=await app.inject({method:'POST',url:'/v1/avisos',headers:bearer,payload:{temperatura:false,validades:true,semanal:true}});
  assert.equal(gravada.statusCode,200,gravada.body);
  assert.equal((await ler(app,web)).json().avisos.temperatura,false);
  assert.equal((await app.inject({url:'/v1/avisos'})).statusCode,401);
});
