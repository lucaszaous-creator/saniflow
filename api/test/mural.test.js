import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildLocalApp,localCredentials,localIds } from '../scripts/localhost-app.mjs';
import { startLocalTrial } from './local-trial.mjs';
import { trocarSenhaProvisoria } from './support/troca-de-senha.js';
import { convidarEAceitar } from './support/convite.js';

// Mural de avisos (docs/plano-ondas-1-4.md, item 11): a gestão publica para uma
// unidade ou para todas; quem recebe confirma "Li e entendi"; a gestão vê quem leu.
const origin='http://localhost:4173';
async function setup(t){const app=await buildLocalApp();t.after(()=>app.close());await startLocalTrial(app);return app;}
async function login(app,credentials=localCredentials){
  const response=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:credentials});
  assert.equal(response.statusCode,200,response.body);
  return {origin,cookie:response.headers['set-cookie'].map(value=>value.split(';')[0]).join('; '),'x-csrf-token':response.json().csrfToken};
}
const salvar=(app,headers,id,versaoBase,dados)=>app.inject({method:'POST',url:'/v1/portal/mural/avisos',headers,payload:{id,versaoBase,dados}});
const ler=async(app,headers)=>{const r=await app.inject({url:'/v1/portal/mural',headers});assert.equal(r.statusCode,200,r.body);return r.json().mural;};
async function membro(app,gestor,{nome,email,perfil,unidades}){
  const senha='Mural-Equipe!123';
  const criado=await convidarEAceitar(app,{headers:gestor,payload:{operacaoId:randomUUID(),nome,email,senha,perfil,unidades}});
  assert.equal(criado.statusCode,200,criado.body);
  await trocarSenhaProvisoria(app,{email,senha});
  return {email,senha};
}

test('aviso da unidade chega à equipe dela; a gestão vê quem leu e a versão protege a edição',async t=>{
  const app=await setup(t),gestor=await login(app),id=randomUUID();
  const cred=await membro(app,gestor,{nome:'Bruna Cozinha',email:'bruna@example.invalid',perfil:'equipeCozinha',unidades:[{unidadeId:localIds.unit,modulos:['temperaturas']}]});
  const criado=await salvar(app,gestor,id,0,{titulo:'  Troca do óleo  ',texto:'A fritadeira 2 recebe óleo novo na quarta.',unidadeId:localIds.unit,importante:true});
  assert.equal(criado.statusCode,200,criado.body);
  const aviso=criado.json().aviso;
  assert.equal(aviso.titulo,'Troca do óleo');assert.equal(aviso.importante,true);assert.equal(aviso.unidadeNome,'Cozinha local de teste');
  assert.deepEqual(aviso.leitura.map(p=>[p.nome,p.lidoEm]),[['Bruna Cozinha',null]]);
  assert.equal((await salvar(app,gestor,id,0,{titulo:'Outro',texto:'x'})).statusCode,409);

  const equipe=await login(app,cred);
  const mural=await ler(app,equipe);
  assert.equal(mural.gestao,false);assert.deepEqual(mural.avisos.map(a=>a.titulo),['Troca do óleo']);
  assert.equal('leitura' in mural.avisos[0],false);assert.equal(mural.avisos[0].lidoEm,null);
  const lido=await app.inject({method:'POST',url:'/v1/portal/mural/lido',headers:equipe,payload:{id,versao:1}});
  assert.equal(lido.statusCode,200,lido.body);assert.ok(lido.json().leitura.lidoEm);
  // Repetir devolve a mesma confirmação.
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/mural/lido',headers:equipe,payload:{id,versao:1}})).json().leitura.lidoEm,lido.json().leitura.lidoEm);
  assert.ok((await ler(app,gestor)).avisos[0].leitura[0].lidoEm);

  // Texto novo pede nova leitura; confirmar a versão antiga é recusado com explicação.
  const editado=await salvar(app,gestor,id,1,{titulo:'Troca do óleo',texto:'A fritadeira 2 recebe óleo novo na quinta.',unidadeId:localIds.unit,importante:true});
  assert.equal(editado.statusCode,200,editado.body);assert.equal(editado.json().aviso.leitura[0].lidoEm,null);
  const antiga=await app.inject({method:'POST',url:'/v1/portal/mural/lido',headers:equipe,payload:{id,versao:1}});
  assert.equal(antiga.statusCode,409);assert.match(antiga.json().erro,/alterado/);
  // Só mudar a marcação de importante mantém as confirmações.
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/mural/lido',headers:equipe,payload:{id,versao:2}})).statusCode,200);
  const marcado=await salvar(app,gestor,id,2,{titulo:'Troca do óleo',texto:'A fritadeira 2 recebe óleo novo na quinta.',unidadeId:localIds.unit,importante:false});
  assert.ok(marcado.json().aviso.leitura[0].lidoEm);
});

test('validação explica o erro; equipe não publica; cliente sem a unidade não vê nem confirma',async t=>{
  const app=await setup(t),gestor=await login(app);
  const semTitulo=await salvar(app,gestor,randomUUID(),0,{titulo:'A',texto:'x'});
  assert.equal(semTitulo.statusCode,400);assert.match(semTitulo.json().erro,/título/);
  assert.match((await salvar(app,gestor,randomUUID(),0,{titulo:'Aviso',texto:'   '})).json().erro,/texto/);
  assert.match((await salvar(app,gestor,randomUUID(),0,{titulo:'Aviso',texto:'x',validoAte:'2020-01-01'})).json().erro,/já passou/);
  assert.equal((await salvar(app,gestor,randomUUID(),0,{titulo:'Aviso',texto:'x',unidadeId:randomUUID()})).statusCode,400);
  assert.equal((await salvar(app,gestor,randomUUID(),0,{titulo:'Aviso',texto:'x',importante:'sim'})).statusCode,400);
  const cozinha=await membro(app,gestor,{nome:'Equipe',email:'equipe-mural@example.invalid',perfil:'equipeCozinha',unidades:[{unidadeId:localIds.unit,modulos:['temperaturas']}]});
  const cliente=await membro(app,gestor,{nome:'Cliente sem unidade',email:'cliente-mural@example.invalid',perfil:'cliente',unidades:[]});
  const equipe=await login(app,cozinha),visitante=await login(app,cliente);
  const invasao=await salvar(app,equipe,randomUUID(),0,{titulo:'Invasão',texto:'x'});
  assert.equal(invasao.statusCode,403);assert.match(invasao.json().erro,/gestão/);
  const id=randomUUID();await salvar(app,gestor,id,0,{titulo:'Recesso',texto:'Sem visita na sexta.'});
  assert.deepEqual((await ler(app,visitante)).avisos,[]);
  const recusa=await app.inject({method:'POST',url:'/v1/portal/mural/lido',headers:visitante,payload:{id,versao:1}});
  assert.equal(recusa.statusCode,400);assert.match(recusa.json().erro,/não é para/);
  assert.equal((await ler(app,equipe)).avisos.length,1);
  // Sem CSRF nada muda.
  const semCsrf={...gestor};delete semCsrf['x-csrf-token'];
  assert.equal((await salvar(app,semCsrf,randomUUID(),0,{titulo:'Sem token',texto:'x'})).statusCode,403);
});

test('aviso encerrado sai do mural de quem recebe e fica no histórico da gestão; o app lê e confirma com o token',async t=>{
  const app=await setup(t),gestor=await login(app),id=randomUUID();
  const cred=await membro(app,gestor,{nome:'Equipe App',email:'app-mural@example.invalid',perfil:'equipeCozinha',unidades:[{unidadeId:localIds.unit,modulos:['temperaturas']}]});
  await salvar(app,gestor,id,0,{titulo:'Uniforme novo',texto:'Retirar na administração.'});
  const movel=(await app.inject({method:'POST',url:'/v1/acesso/entrar',payload:{email:cred.email,senha:cred.senha}})).json();
  const bearer={authorization:'Bearer '+movel.token};
  const doApp=await app.inject({url:'/v1/mural',headers:bearer});
  assert.equal(doApp.statusCode,200,doApp.body);assert.equal(doApp.json().mural.avisos[0].titulo,'Uniforme novo');
  assert.equal((await app.inject({method:'POST',url:'/v1/mural/lido',headers:bearer,payload:{id,versao:1}})).statusCode,200);
  assert.equal((await app.inject({url:'/v1/mural'})).statusCode,401);
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/mural/encerrar',headers:gestor,payload:{id,versaoBase:9}})).statusCode,409);
  const encerrado=await app.inject({method:'POST',url:'/v1/portal/mural/encerrar',headers:gestor,payload:{id,versaoBase:1}});
  assert.equal(encerrado.statusCode,200,encerrado.body);assert.ok(encerrado.json().aviso.encerradoEm);
  assert.deepEqual((await app.inject({url:'/v1/mural',headers:bearer})).json().mural.avisos,[]);
  const historico=(await ler(app,gestor)).avisos.find(a=>a.id===id);
  assert.ok(historico.encerradoEm);assert.ok(historico.leitura[0].lidoEm);
  assert.equal((await salvar(app,gestor,id,2,{titulo:'Reabrir',texto:'x'})).statusCode,400);
});
