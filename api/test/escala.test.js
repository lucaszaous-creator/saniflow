import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildLocalApp,localCredentials,localIds } from '../scripts/localhost-app.mjs';
import { startLocalTrial } from './local-trial.mjs';

// Escala de turnos e presença (docs/plano-ondas-1-4.md, item 13). Não é ponto
// eletrônico: a pessoa só confirma que está no turno, com a hora do servidor.
const origin='http://localhost:4173';
// Relógio do servidor local parado no início do teste (a sessão segue o relógio
// real, então ele não volta no tempo). O turno aberto e o fechado vêm da hora de
// São Paulo nesse instante, como no núcleo (PresencaNoTurno).
const inicio=Date.now();
const hojeSp=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date(inicio));
const horaSp=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'America/Sao_Paulo',hour:'2-digit',hourCycle:'h23'}).format(new Date(inicio)));
const ABERTO=horaSp<12?'MANHA':horaSp<18?'TARDE':'NOITE',FECHADO=horaSp<12?'NOITE':'MANHA';
const somaDias=(iso,n)=>new Date(Date.parse(iso+'T12:00:00Z')+n*86_400_000).toISOString().slice(0,10);
async function setup(t){
  const relogio={agora:inicio};
  const app=await buildLocalApp({now:()=>relogio.agora});t.after(()=>app.close());await startLocalTrial(app,{plano:'profissional'});
  return {app,relogio};
}
async function login(app,credentials=localCredentials){
  const response=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:credentials});
  assert.equal(response.statusCode,200,response.body);
  return {origin,cookie:response.headers['set-cookie'].map(value=>value.split(';')[0]).join('; '),'x-csrf-token':response.json().csrfToken};
}
async function membro(app,gestor,{nome,email,perfil='equipeCozinha',unidades=[{unidadeId:localIds.unit,modulos:['temperaturas']}]}){
  const senha='Escala-Equipe!123';
  const criado=await app.inject({method:'POST',url:'/v1/portal/membros',headers:gestor,payload:{operacaoId:randomUUID(),nome,email,senha,perfil,unidades}});
  assert.equal(criado.statusCode,200,criado.body);
  return {email,senha};
}
const salvar=(app,headers,id,versaoBase,dados)=>app.inject({method:'POST',url:'/v1/portal/escala/turnos',headers,payload:{id,versaoBase,dados}});
const semana=async(app,headers,semanaIso=hojeSp)=>{const r=await app.inject({url:`/v1/portal/escala?unidade=${localIds.unit}&semana=${semanaIso}`,headers});assert.equal(r.statusCode,200,r.body);return r.json().escala;};

test('a gestão monta a semana com quem tem acesso à unidade; duplicado e pessoa sem acesso são explicados',async t=>{
  const {app}=await setup(t),gestor=await login(app);
  await membro(app,gestor,{nome:'Bruna Cozinha',email:'bruna-escala@example.invalid'});
  const vazia=await semana(app,gestor);
  assert.equal(vazia.gestao,true);assert.equal(new Date(vazia.inicio+'T12:00:00Z').getUTCDay(),1);assert.equal(vazia.fim,somaDias(vazia.inicio,6));
  const pessoaId=vazia.pessoas.find(p=>p.nome==='Bruna Cozinha')?.id;assert.ok(pessoaId,JSON.stringify(vazia.pessoas));
  const id=randomUUID();
  const criado=await salvar(app,gestor,id,0,{unidadeId:localIds.unit,pessoaId,data:hojeSp,turno:'MANHA',funcao:' Cozinheira '});
  assert.equal(criado.statusCode,200,criado.body);
  assert.deepEqual([criado.json().turno.pessoaNome,criado.json().turno.funcao,criado.json().turno.presencaEm],['Bruna Cozinha','Cozinheira',null]);
  const repetido=await salvar(app,gestor,randomUUID(),0,{unidadeId:localIds.unit,pessoaId,data:hojeSp,turno:'MANHA'});
  assert.equal(repetido.statusCode,400);assert.match(repetido.json().erro,/já está escalada/);
  assert.match((await salvar(app,gestor,randomUUID(),0,{unidadeId:localIds.unit,pessoaId:localIds.user,data:hojeSp,turno:'TARDE'})).json().erro,/equipe da cozinha/);
  assert.match((await salvar(app,gestor,randomUUID(),0,{unidadeId:localIds.unit,pessoaId,data:hojeSp,turno:'MADRUGADA'})).json().erro,/Manhã, Tarde ou Noite/);
  assert.equal((await salvar(app,gestor,randomUUID(),0,{unidadeId:localIds.unit,pessoaId,data:somaDias(hojeSp,400),turno:'TARDE'})).statusCode,400);
  assert.equal((await salvar(app,gestor,id,0,{unidadeId:localIds.unit,pessoaId,data:hojeSp,turno:'TARDE'})).statusCode,409);
  const lida=await semana(app,gestor);
  assert.deepEqual(lida.turnos.map(x=>[x.data,x.turno,x.pessoaNome]),[[hojeSp,'MANHA','Bruna Cozinha']]);
  // A semana seguinte começa vazia.
  assert.deepEqual((await semana(app,gestor,somaDias(lida.inicio,7))).turnos,[]);
  // Sem CSRF nada muda; excluir confere a versão.
  const semCsrf={...gestor};delete semCsrf['x-csrf-token'];
  assert.equal((await salvar(app,semCsrf,randomUUID(),0,{unidadeId:localIds.unit,pessoaId,data:hojeSp,turno:'NOITE'})).statusCode,403);
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/escala/excluir',headers:gestor,payload:{id,versaoBase:2}})).statusCode,409);
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/escala/excluir',headers:gestor,payload:{id,versaoBase:1}})).statusCode,200);
});

test('"Estou no turno" grava a hora do servidor, só no dia e na janela do turno, só para a própria pessoa',async t=>{
  const {app,relogio}=await setup(t),gestor=await login(app);
  const cred=await membro(app,gestor,{nome:'Bruna Cozinha',email:'bruna-turno@example.invalid'});
  const pessoaId=(await semana(app,gestor)).pessoas.find(p=>p.nome==='Bruna Cozinha').id;
  const aberto=randomUUID(),fechado=randomUUID(),amanha=randomUUID();
  for(const [id,data,turno] of [[aberto,hojeSp,ABERTO],[fechado,hojeSp,FECHADO],[amanha,somaDias(hojeSp,1),ABERTO]])
    assert.equal((await salvar(app,gestor,id,0,{unidadeId:localIds.unit,pessoaId,data,turno})).statusCode,200);
  const movel=(await app.inject({method:'POST',url:'/v1/acesso/entrar',payload:{email:cred.email,senha:cred.senha}})).json();
  const bearer={authorization:'Bearer '+movel.token};
  const minha=await app.inject({url:'/v1/escala',headers:bearer});
  assert.equal(minha.statusCode,200,minha.body);
  const turnos=minha.json().escala.turnos;
  assert.deepEqual(Object.fromEntries(turnos.map(x=>[x.id,x.podeConfirmar])),{[aberto]:true,[fechado]:false,[amanha]:false});
  // A gestão não confirma por outra pessoa.
  const outra=await app.inject({method:'POST',url:'/v1/portal/escala/presenca',headers:gestor,payload:{id:aberto}});
  assert.equal(outra.statusCode,400);assert.match(outra.json().erro,/própria pessoa/);
  const foraDaJanela=await app.inject({method:'POST',url:'/v1/escala/presenca',headers:bearer,payload:{id:fechado}});
  assert.equal(foraDaJanela.statusCode,400);assert.match(foraDaJanela.json().erro,/uma hora antes/);
  assert.match((await app.inject({method:'POST',url:'/v1/escala/presenca',headers:bearer,payload:{id:amanha}})).json().erro,/no dia do turno/);
  const presenca=await app.inject({method:'POST',url:'/v1/escala/presenca',headers:bearer,payload:{id:aberto}});
  assert.equal(presenca.statusCode,200,presenca.body);assert.equal(presenca.json().presenca.presencaEm,new Date(inicio).toISOString());
  // Repetir mais tarde devolve a primeira confirmação, com a hora do servidor de quando foi feita.
  relogio.agora=inicio+5*60_000;
  assert.equal((await app.inject({method:'POST',url:'/v1/escala/presenca',headers:bearer,payload:{id:aberto}})).json().presenca.presencaEm,new Date(inicio).toISOString());
  // A gestão vê quem confirmou; turno com presença não sai nem muda de pessoa ou dia.
  const vista=(await semana(app,gestor)).turnos.find(x=>x.id===aberto);
  assert.equal(vista.presencaEm,new Date(inicio).toISOString());
  const excluir=await app.inject({method:'POST',url:'/v1/portal/escala/excluir',headers:gestor,payload:{id:aberto,versaoBase:1}});
  assert.equal(excluir.statusCode,400);assert.match(excluir.json().erro,/já foi confirmada/);
  assert.equal((await salvar(app,gestor,aberto,1,{unidadeId:localIds.unit,pessoaId,data:somaDias(hojeSp,2),turno:ABERTO})).statusCode,400);
  assert.equal((await salvar(app,gestor,aberto,1,{unidadeId:localIds.unit,pessoaId,data:hojeSp,turno:ABERTO,funcao:'Chefe de cozinha'})).json().turno.funcao,'Chefe de cozinha');
});

test('a equipe vê só os próprios turnos e não monta a escala; cliente não vê a escala da unidade sem acesso',async t=>{
  const {app}=await setup(t),gestor=await login(app);
  const a=await membro(app,gestor,{nome:'Ana Equipe',email:'ana-escala@example.invalid'});
  await membro(app,gestor,{nome:'Caio Equipe',email:'caio-escala@example.invalid'});
  const pessoas=(await semana(app,gestor)).pessoas;
  for(const p of pessoas)assert.equal((await salvar(app,gestor,randomUUID(),0,{unidadeId:localIds.unit,pessoaId:p.id,data:hojeSp,turno:'NOITE'})).statusCode,200);
  const ana=await login(app,a);
  const vista=await semana(app,ana);
  assert.equal(vista.gestao,false);assert.deepEqual(vista.pessoas,[]);assert.deepEqual(vista.turnos.map(x=>x.pessoaNome),['Ana Equipe']);
  const minha=await app.inject({url:'/v1/portal/escala/minha',headers:ana});
  assert.equal(minha.statusCode,200,minha.body);assert.deepEqual(minha.json().escala.turnos.map(x=>x.pessoaNome),['Ana Equipe']);
  const invasao=await salvar(app,ana,randomUUID(),0,{unidadeId:localIds.unit,pessoaId:pessoas[0].id,data:hojeSp,turno:'MANHA'});
  assert.equal(invasao.statusCode,403);assert.match(invasao.json().erro,/gestão/);
  const cliente=await login(app,await membro(app,gestor,{nome:'Cliente',email:'cliente-escala@example.invalid',perfil:'cliente',unidades:[]}));
  assert.equal((await app.inject({url:`/v1/portal/escala?unidade=${localIds.unit}`,headers:cliente})).statusCode,403);
  assert.equal((await app.inject({url:'/v1/portal/escala?unidade=nao-e-uuid',headers:gestor})).statusCode,400);
});
