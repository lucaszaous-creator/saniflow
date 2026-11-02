import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { buildLocalApp,localCredentials,localIds } from '../scripts/localhost-app.mjs';
import { startLocalTrial } from './local-trial.mjs';
import { erroDoPin } from '../src/regra-do-pin.js';
import { PIN_REFUSED_MESSAGE,PIN_LOCKED_MESSAGE } from '../src/shared-devices.js';
import { trocarSenhaProvisoria } from './support/troca-de-senha.js';
import { convidarEAceitar } from './support/convite.js';

// Item 9 · Assinatura por PIN em aparelho compartilhado (docs/plano-ondas-1-4.md).
// O simulador local espelha a migration 20261030110000 e o serviço do
// PostgreSQL próprio; o caminho real está em native-postgres.integration.mjs.
const origin='http://localhost:4173',password='MembroLocal123!';

test('regra do PIN: casos compartilhados com o núcleo Kotlin',async()=>{
  const {casos}=JSON.parse(await readFile(new URL('../../core/src/test/resources/regra-do-pin-casos.json',import.meta.url),'utf8'));
  assert.equal(casos.length,20);
  for(const caso of casos)assert.equal(erroDoPin(caso.pin),caso.erro,`PIN "${caso.pin}"`);
});

async function setup(t){
  let clock=Date.now();
  const app=await buildLocalApp({now:()=>clock});t.after(()=>app.close());
  await startLocalTrial(app,{plano:'profissional'});
  const web=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:localCredentials});
  assert.equal(web.statusCode,200,web.body);
  const admin={origin,cookie:web.headers['set-cookie'].map(value=>value.split(';')[0]).join('; '),'x-csrf-token':web.json().csrfToken};
  const member=async(nome,email,unidades)=>{
    const r=await convidarEAceitar(app,{headers:admin,payload:{operacaoId:randomUUID(),nome,email,senha:password,perfil:'equipeCozinha',unidades}});
    assert.equal(r.statusCode,200,r.body);await trocarSenhaProvisoria(app,{email,senha:password});return r.json().membro.id;
  };
  return {app,admin,member,advance:ms=>{clock+=ms;}};
}
const bearerOf=async(app,email,senha=password)=>{
  const r=await app.inject({method:'POST',url:'/v1/acesso/entrar',payload:{email,senha}});
  assert.equal(r.statusCode,200,r.body);return {authorization:'Bearer '+r.json().token};
};

test('aparelho da cozinha: PIN abre sessão da própria pessoa, com autoria do servidor e recusas genéricas',async t=>{
  const {app,admin,member,advance}=await setup(t);
  const rita=await member('Rita Equipe','rita@example.invalid',[{unidadeId:localIds.unit,modulos:['temperaturas']}]);
  const caio=await member('Caio Equipe','caio@example.invalid',[{unidadeId:localIds.unit,modulos:['temperaturas']}]);
  const bia=await member('Bia Sem Unidade','bia@example.invalid',[]);
  const manager=await bearerOf(app,localCredentials.email,localCredentials.senha);
  const tokens={rita:await bearerOf(app,'rita@example.invalid'),caio:await bearerOf(app,'caio@example.invalid'),bia:await bearerOf(app,'bia@example.invalid')};

  // Só a gestão habilita o aparelho; o segredo sai uma vez.
  assert.equal((await app.inject({method:'POST',url:'/v1/aparelhos-cozinha',headers:tokens.rita,payload:{unidadeId:localIds.unit}})).statusCode,403);
  const created=await app.inject({method:'POST',url:'/v1/aparelhos-cozinha',headers:manager,payload:{unidadeId:localIds.unit,nome:'Celular da cozinha'}});
  assert.equal(created.statusCode,201,created.body);
  const {aparelho,segredo}=created.json();
  assert.match(segredo,/^[A-Za-z0-9_-]{43}$/);assert.equal(aparelho.nome,'Celular da cozinha');
  const listed=await app.inject({url:'/v1/aparelhos-cozinha',headers:manager});
  assert.equal(listed.json().aparelhos.length,1);assert.equal(JSON.stringify(listed.json()).includes(segredo),false);

  // PIN da própria pessoa: trivial recusado; gestão não usa PIN.
  const definir=(headers,pin)=>app.inject({method:'POST',url:'/v1/acesso/pin/definir',headers,payload:{pin}});
  for(const [pin,motivo] of [['123456','SEQUENCIA'],['654321','SEQUENCIA'],['000000','REPETIDO'],['12345','FORMATO'],['12a456','FORMATO']]){
    const r=await definir(tokens.rita,pin);assert.equal(r.statusCode,400,pin);assert.equal(r.json().motivo,motivo,pin);
  }
  assert.equal((await definir(manager,'482915')).statusCode,403);
  assert.equal((await definir(tokens.rita,'482915')).json().definido,true);
  assert.equal((await definir(tokens.caio,'730194')).statusCode,200);
  assert.equal((await definir(tokens.bia,'551902')).statusCode,200);
  assert.equal((await app.inject({url:'/v1/acesso/pin',headers:tokens.rita})).json().definido,true);

  // Lista do aparelho: só nomes de quem tem PIN e acesso à unidade.
  const pessoas=payload=>app.inject({method:'POST',url:'/v1/acesso/pin/pessoas',payload});
  assert.equal((await pessoas({aparelhoId:aparelho.id,segredo:'A'.repeat(43)})).statusCode,401);
  const lista=(await pessoas({aparelhoId:aparelho.id,segredo})).json();
  assert.deepEqual(lista.pessoas.map(p=>p.nome),['Caio Equipe','Rita Equipe']);
  assert.equal(lista.unidadeId,localIds.unit);
  assert.equal(JSON.stringify(lista).includes('@'),false);

  // Recusas iguais para aparelho errado, pessoa sem acesso, pessoa inexistente e PIN errado.
  const entrar=payload=>app.inject({method:'POST',url:'/v1/acesso/pin',payload});
  const recusas=[
    await entrar({aparelhoId:aparelho.id,segredo:'B'.repeat(43),pessoaId:rita,pin:'482915'}),
    await entrar({aparelhoId:aparelho.id,segredo,pessoaId:bia,pin:'551902'}),
    await entrar({aparelhoId:aparelho.id,segredo,pessoaId:randomUUID(),pin:'482915'}),
    await entrar({aparelhoId:randomUUID(),segredo,pessoaId:rita,pin:'482915'}),
    await entrar({aparelhoId:aparelho.id,segredo,pessoaId:caio,pin:'111222'})
  ];
  for(const r of recusas){assert.equal(r.statusCode,401);assert.deepEqual(r.json(),{erro:PIN_REFUSED_MESSAGE});}

  // PIN certo: sessão comum da Rita; a autoria do registro é dela, não a enviada.
  const sessao=await entrar({aparelhoId:aparelho.id,segredo,pessoaId:rita,pin:'482915'});
  assert.equal(sessao.statusCode,200,sessao.body);
  const corpo=sessao.json();
  assert.equal(corpo.profissionalId,rita);assert.equal(corpo.perfil,'EQUIPE_COZINHA');assert.equal(corpo.aparelhoId,aparelho.id);
  assert.ok(corpo.expiraEmMillis<=Date.now()+12*3600_000+5000);
  const ritaPin={authorization:'Bearer '+corpo.token};
  const reading=randomUUID();
  const medicao={id:randomUUID(),entidade:'MEDICAO',registroId:reading,tipo:'CRIACAO',criadaEmMillis:Date.now(),versaoBase:0,
    corpo:JSON.stringify({unidadeId:localIds.unit,equipamentoId:'00000000-0000-0000-0000-000000000021',leitura:3,minimo:0,maximo:4,dentroDaFaixa:true,emMillis:Date.now(),autorId:localIds.user,autorNome:'Outra pessoa'})};
  const enviado=await app.inject({method:'POST',url:'/v1/sincronizacao/alteracoes',headers:ritaPin,payload:[medicao]});
  assert.equal(enviado.statusCode,200,enviado.body);assert.equal(enviado.json().aceitos.length,1,enviado.body);
  const snapshot=(await app.inject({url:'/v1/sincronizacao/snapshot',headers:manager})).json();
  const linha=Object.values(snapshot.registros).flat().find(row=>row.id===reading);
  const gravado=typeof linha.corpo==='string'?JSON.parse(linha.corpo):linha.corpo;
  assert.equal(gravado.autorId,rita);assert.equal(gravado.autorNome,'Rita Equipe');

  // Outra pessoa no mesmo aparelho derruba a sessão por PIN anterior.
  const caioSessao=await entrar({aparelhoId:aparelho.id,segredo,pessoaId:caio,pin:'730194'});
  assert.equal(caioSessao.statusCode,200,caioSessao.body);
  assert.equal((await app.inject({url:'/v1/acesso/pin',headers:ritaPin})).statusCode,401);
  const caioPin={authorization:'Bearer '+caioSessao.json().token};
  assert.equal((await app.inject({url:'/v1/acesso/pin',headers:caioPin})).statusCode,200);

  // 5 PINs errados bloqueiam a pessoa por 15 minutos, mesmo com o PIN certo.
  for(let i=1;i<=4;i++)assert.equal((await entrar({aparelhoId:aparelho.id,segredo,pessoaId:rita,pin:'999111'})).statusCode,401,`erro ${i}`);
  const bloqueio=await entrar({aparelhoId:aparelho.id,segredo,pessoaId:rita,pin:'999111'});
  assert.equal(bloqueio.statusCode,423);assert.equal(bloqueio.json().erro,PIN_LOCKED_MESSAGE);
  assert.equal((await entrar({aparelhoId:aparelho.id,segredo,pessoaId:rita,pin:'482915'})).statusCode,423);
  advance(16*60_000);
  const depois=await entrar({aparelhoId:aparelho.id,segredo,pessoaId:rita,pin:'482915'});
  assert.equal(depois.statusCode,200,depois.body);

  // A sessão por PIN não se renova além de 12 horas.
  advance(12*3600_000+60_000);
  assert.equal((await app.inject({method:'POST',url:'/v1/acesso/renovar',payload:{renovacao:depois.json().renovacao}})).statusCode,401);

  // Revogar o aparelho: lista e PIN recusados, sessão por PIN derrubada.
  const novo=await entrar({aparelhoId:aparelho.id,segredo,pessoaId:caio,pin:'730194'});
  assert.equal(novo.statusCode,200,novo.body);
  const caioNovo={authorization:'Bearer '+novo.json().token};
  // A sessão aberta por PIN é da equipe: não revoga aparelho.
  assert.equal((await app.inject({method:'POST',url:'/v1/aparelhos-cozinha/revogar',headers:caioNovo,payload:{id:aparelho.id}})).statusCode,403);
  // O relógio andou 12 horas: a gestão entra de novo no portal.
  const web=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:localCredentials});
  const gestao={origin,cookie:web.headers['set-cookie'].map(value=>value.split(';')[0]).join('; '),'x-csrf-token':web.json().csrfToken};
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/aparelhos-cozinha/revogar',headers:{origin,cookie:gestao.cookie},payload:{id:aparelho.id}})).statusCode,403);
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/aparelhos-cozinha/revogar',headers:gestao,payload:{id:aparelho.id}})).statusCode,204);
  assert.equal((await app.inject({url:'/v1/acesso/pin',headers:caioNovo})).statusCode,401);
  assert.equal((await pessoas({aparelhoId:aparelho.id,segredo})).statusCode,401);
  const revogado=await entrar({aparelhoId:aparelho.id,segredo,pessoaId:caio,pin:'730194'});
  assert.equal(revogado.statusCode,401);assert.deepEqual(revogado.json(),{erro:PIN_REFUSED_MESSAGE});
  const portal=(await app.inject({url:'/v1/portal/aparelhos-cozinha',headers:gestao})).json().aparelhos;
  assert.equal(portal.length,1);assert.ok(portal[0].revogadoEm);assert.equal(portal[0].unidade,'Cozinha local de teste');
});

test('aparelho da cozinha: conta desativada deixa de assinar e perde o PIN',async t=>{
  const {app,admin,member}=await setup(t);
  const rita=await member('Rita Equipe','rita@example.invalid',[{unidadeId:localIds.unit,modulos:['temperaturas']}]);
  const manager=await bearerOf(app,localCredentials.email,localCredentials.senha),ritaToken=await bearerOf(app,'rita@example.invalid');
  const {aparelho,segredo}=(await app.inject({method:'POST',url:'/v1/aparelhos-cozinha',headers:manager,payload:{unidadeId:localIds.unit}})).json();
  assert.equal(aparelho.nome,'Aparelho da cozinha');
  assert.equal((await app.inject({method:'POST',url:'/v1/acesso/pin/definir',headers:ritaToken,payload:{pin:'482915'}})).statusCode,200);
  const membros=(await app.inject({url:'/v1/portal/membros',headers:admin})).json().membros;
  const atual=membros.find(m=>m.id===rita);
  const off=await app.inject({method:'PATCH',url:'/v1/portal/membros/'+rita,headers:admin,payload:{operacaoId:randomUUID(),nome:atual.nome,perfil:'equipeCozinha',ativo:false,versaoBase:atual.versao,unidades:atual.unidades}});
  assert.equal(off.statusCode,200,off.body);
  assert.deepEqual((await app.inject({method:'POST',url:'/v1/acesso/pin/pessoas',payload:{aparelhoId:aparelho.id,segredo}})).json().pessoas,[]);
  const r=await app.inject({method:'POST',url:'/v1/acesso/pin',payload:{aparelhoId:aparelho.id,segredo,pessoaId:rita,pin:'482915'}});
  assert.equal(r.statusCode,401);assert.deepEqual(r.json(),{erro:PIN_REFUSED_MESSAGE});
});
