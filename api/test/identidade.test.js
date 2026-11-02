import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildLocalApp,localCredentials,localIds } from '../scripts/localhost-app.mjs';
import { startLocalTrial } from './local-trial.mjs';
import { trocarSenhaProvisoria } from './support/troca-de-senha.js';
import { convidarEAceitar } from './support/convite.js';

// Identidade da consultoria nos relatórios (docs/plano-ondas-1-4.md, item 1).
const origin='http://localhost:4173';
const PNG=Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000','hex').toString('base64');
const JPEG=Buffer.from('ffd8ffe000104a46494600','hex').toString('base64');
async function setup(t){const app=await buildLocalApp();t.after(()=>app.close());await startLocalTrial(app);return app;}
async function login(app,credentials=localCredentials){
  const response=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:credentials});
  assert.equal(response.statusCode,200,response.body);
  return {origin,cookie:response.headers['set-cookie'].map(value=>value.split(';')[0]).join('; '),'x-csrf-token':response.json().csrfToken};
}
const ler=(app,headers)=>app.inject({url:'/v1/portal/identidade',headers});
const salvar=(app,headers,versaoBase,dados)=>app.inject({method:'POST',url:'/v1/portal/identidade',headers,payload:{versaoBase,dados}});
const logo=(app,headers,versaoBase,mime,base64)=>app.inject({method:'POST',url:'/v1/portal/identidade/logo',headers,payload:{versaoBase,mime,base64}});

test('sem identidade gravada o relatório usa o nome da organização',async t=>{
  const app=await setup(t),headers=await login(app);
  const response=await ler(app,headers);
  assert.equal(response.statusCode,200,response.body);
  const {identidade}=response.json();
  assert.ok(identidade.nomeDeExibicao.length>=2);
  assert.equal(identidade.versao,0);
  assert.equal(identidade.logoSha256,null);
});

test('gestão grava textos com versão e recusa quem salva por cima de outra pessoa',async t=>{
  const app=await setup(t),headers=await login(app);
  const gravada=await salvar(app,headers,0,{nomeDeExibicao:'  Nutri Consultoria  ',registro:'CRN-3 12345',contato:'(11) 4000-0000',rodape:'Atendimento técnico em segurança dos alimentos'});
  assert.equal(gravada.statusCode,200,gravada.body);
  assert.equal(gravada.json().identidade.nomeDeExibicao,'Nutri Consultoria');
  assert.equal(gravada.json().identidade.versao,1);
  const atrasada=await salvar(app,headers,0,{nomeDeExibicao:'Outro nome'});
  assert.equal(atrasada.statusCode,409);
  assert.equal((await ler(app,headers)).json().identidade.nomeDeExibicao,'Nutri Consultoria');
  assert.equal((await salvar(app,headers,1,{nomeDeExibicao:'Linha\nquebrada'})).statusCode,400);
});

test('logo aceita só PNG ou JPEG verdadeiros e chega ao app pelo snapshot e pela rota do logo',async t=>{
  const app=await setup(t),headers=await login(app);
  const falso=await logo(app,headers,0,'image/png',Buffer.from('<svg onload=alert(1)>').toString('base64'));
  assert.equal(falso.statusCode,400);
  assert.match(falso.json().erro,/PNG ou JPEG/);
  const trocado=await logo(app,headers,0,'image/png',JPEG);
  assert.equal(trocado.statusCode,400);
  const enviado=await logo(app,headers,0,'image/png',PNG);
  assert.equal(enviado.statusCode,200,enviado.body);
  const {logoSha256,versao}=enviado.json().identidade;
  assert.match(logoSha256,/^[0-9a-f]{64}$/);

  const baixado=await app.inject({url:'/v1/portal/identidade/logo',headers});
  assert.equal(baixado.statusCode,200);
  assert.equal(baixado.headers['content-type'],'image/png');
  assert.equal(baixado.rawPayload.toString('base64'),PNG);
  assert.equal((await app.inject({url:'/v1/portal/identidade/logo',headers:{...headers,'if-none-match':`"${logoSha256}"`}})).statusCode,304);

  const movel=(await app.inject({method:'POST',url:'/v1/acesso/entrar',payload:localCredentials})).json();
  const bearer={authorization:'Bearer '+movel.token};
  const snapshot=(await app.inject({url:'/v1/sincronizacao/snapshot',headers:bearer})).json();
  assert.equal(snapshot.identidade.logoSha256,logoSha256);
  const doApp=await app.inject({url:'/v1/identidade/logo',headers:bearer});
  assert.equal(doApp.statusCode,200);
  assert.equal(doApp.rawPayload.toString('base64'),PNG);

  const removido=await logo(app,headers,versao,'image/png',null);
  assert.equal(removido.statusCode,200,removido.body);
  assert.equal(removido.json().identidade.logoSha256,null);
  assert.equal((await app.inject({url:'/v1/portal/identidade/logo',headers})).statusCode,404);
});

test('equipe da cozinha lê a identidade mas não altera; sem CSRF nada muda',async t=>{
  const app=await setup(t),gestor=await login(app);
  const senha='MembroTeste123!';
  const criado=await convidarEAceitar(app,{headers:gestor,payload:{operacaoId:randomUUID(),nome:'Equipe',email:'equipe@example.invalid',senha,perfil:'equipeCozinha',unidades:[{unidadeId:localIds.unit,modulos:['temperaturas']}]}});
  assert.equal(criado.statusCode,200,criado.body);
  await trocarSenhaProvisoria(app,{email:'equipe@example.invalid',senha});
  const equipe=await login(app,{email:'equipe@example.invalid',senha});
  assert.equal((await ler(app,equipe)).statusCode,200);
  assert.equal((await salvar(app,equipe,0,{nomeDeExibicao:'Invasão'})).statusCode,403);
  assert.equal((await logo(app,equipe,0,'image/png',PNG)).statusCode,403);
  const semCsrf={...gestor};delete semCsrf['x-csrf-token'];
  assert.equal((await salvar(app,semCsrf,0,{nomeDeExibicao:'Sem token'})).statusCode,403);
  assert.equal((await ler(app,gestor)).json().identidade.versao,0);
});

test('voltar ao cabeçalho padrão apaga textos e logo, com versão',async t=>{
  const app=await setup(t),headers=await login(app);
  const gravada=(await salvar(app,headers,0,{nomeDeExibicao:'Nutri Consultoria'})).json().identidade;
  const comLogo=(await logo(app,headers,gravada.versao,'image/png',PNG)).json().identidade;
  const restaurar=versaoBase=>app.inject({method:'POST',url:'/v1/portal/identidade/restaurar',headers,payload:{versaoBase}});
  assert.equal((await restaurar(gravada.versao)).statusCode,409);
  const padrao=await restaurar(comLogo.versao);
  assert.equal(padrao.statusCode,200,padrao.body);
  assert.equal(padrao.json().identidade.versao,0);
  assert.equal(padrao.json().identidade.logoSha256,null);
  assert.equal((await app.inject({url:'/v1/portal/identidade/logo',headers})).statusCode,404);
});
