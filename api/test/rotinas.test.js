import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { buildLocalApp,localCredentials,localIds } from '../scripts/localhost-app.mjs';
import { startLocalTrial } from './local-trial.mjs';
import { ocorrencias,pendencias,rotuloDosDias,horarioNoTurno,horaLocal,projetarRotinas,erroNaProgramacao,MENSAGENS } from '../src/rotinas.js';
import { trocarSenhaProvisoria } from './support/troca-de-senha.js';
import { convidarEAceitar } from './support/convite.js';

// Rotinas da equipe com cobrança (G18, docs/varredura-concorrentes-2026-10-28.md).
// 1) api/src/rotinas.js segue os casos do núcleo (core/src/test/resources/rotinas-casos.json).
// 2) O servidor local espelha o banco (20261030170000_checkin_e_rotinas.sql):
//    só a gestão programa, modelo publicado da organização, horário dentro do
//    turno, C1 e versão; quem lê visitas na unidade vê as rotinas; a rotina sem
//    início vira pendência e some quando a visita com o modelo começa.

const casos=async()=>JSON.parse(await readFile(new URL('../../core/src/test/resources/rotinas-casos.json',import.meta.url),'utf8'));
const origin='http://localhost:4173',password='MembroLocal123!';

test('regra igual à do núcleo: ocorrências, pendências, dias e horário no turno',async()=>{
  const c=await casos();
  assert.equal(c.casos.length,17);
  const rotina=ref=>{const base=typeof ref==='string'?c.rotinas[ref]:c.rotinas[ref.base];const {base:_,...ajuste}=typeof ref==='string'?{}:ref;return {...base,...ajuste};};
  for(const caso of c.casos){
    const lista=caso.rotinas.map(rotina);
    const obtido=ocorrencias(lista,caso.inicios,caso.agora).map(o=>({rotinaId:o.rotinaId,data:o.data,turno:o.turno,situacao:o.situacao,titulo:o.titulo,detalhe:o.detalhe}));
    assert.deepEqual(obtido,caso.esperado,caso.nome);
    assert.equal(pendencias(lista,caso.inicios,caso.agora).length,caso.esperado.filter(e=>e.situacao==='ATRASADA').length,caso.nome);
  }
  for(const caso of c.dias)assert.equal(rotuloDosDias(caso.dias),caso.rotulo);
  for(const caso of c.horariosNoTurno)assert.equal(horarioNoTurno(caso.turno,caso.inicio),caso.aceito,JSON.stringify(caso));
});

test('hora local por fuso, formato da programação e projeção por unidade',()=>{
  assert.equal(horaLocal(Date.UTC(2026,9,29,10,5),'America/Sao_Paulo'),'2026-10-29T07:05');
  assert.equal(horaLocal(Date.UTC(2026,9,29,10,5),'America/Manaus'),'2026-10-29T06:05');
  assert.equal(horaLocal(Date.UTC(2026,9,29,3,0),'America/Sao_Paulo'),'2026-10-29T00:00');
  const ok={nome:'Rotina de abertura',horarios:[{turno:'MANHA',inicio:'07:00'}],dias:[1,2,3,4,5],toleranciaMin:30};
  assert.equal(erroNaProgramacao(ok),null);
  for(const [motivo,ajuste] of [['ROTINA_NOME_OBRIGATORIO',{nome:' a '}],['TEXTO_LONGO',{nome:'x'.repeat(81)}],['TEXTO_INVALIDO',{nome:'Abertura\u0007'}],
    ['ROTINA_HORARIOS_INVALIDOS',{horarios:[]}],['ROTINA_HORARIOS_INVALIDOS',{horarios:[{turno:'MANHA',inicio:'12:00'}]}],['ROTINA_HORARIOS_INVALIDOS',{horarios:[{turno:'NOITE',inicio:'7:00'}]}],
    ['ROTINA_HORARIOS_INVALIDOS',{horarios:[{turno:'MANHA',inicio:'07:00'},{turno:'MANHA',inicio:'08:00'}]}],['ROTINA_HORARIOS_INVALIDOS',{horarios:[{turno:'MANHA',inicio:'07:00',extra:1}]}],
    ['ROTINA_DIAS_INVALIDOS',{dias:[]}],['ROTINA_DIAS_INVALIDOS',{dias:[0]}],['ROTINA_DIAS_INVALIDOS',{dias:[1,1]}],
    ['ROTINA_TOLERANCIA_INVALIDA',{toleranciaMin:4}],['ROTINA_TOLERANCIA_INVALIDA',{toleranciaMin:241}],['ROTINA_TOLERANCIA_INVALIDA',{toleranciaMin:'30'}]])
    assert.equal(erroNaProgramacao({...ok,...ajuste}),motivo,JSON.stringify(ajuste));
  for(const codigo of ['ROTINA_NOME_OBRIGATORIO','ROTINA_MODELO_INVALIDO','ROTINA_UNIDADE_INVALIDA','ROTINA_UNIDADE_IMUTAVEL','ROTINA_HORARIOS_INVALIDOS','ROTINA_DIAS_INVALIDOS','ROTINA_TOLERANCIA_INVALIDA'])
    assert.ok(MENSAGENS[codigo],codigo);
  // 10:40 UTC = 07:40 em São Paulo e 06:40 em Manaus: a mesma programação, situações diferentes.
  // Criadas na noite de ontem (hora local), as de ontem às 07:00 não são cobradas.
  const rotina=(id,unidadeId,fuso)=>({id,unidadeId,unidadeNome:id,unidadeFuso:fuso,roteiroId:'m',roteiroIds:['m'],nome:'Rotina de abertura',horarios:[{turno:'MANHA',inicio:'07:00'}],dias:[1,2,3,4,5,6,7],toleranciaMin:30,ativa:true,criadaEmMillis:Date.UTC(2026,9,29,0,0)});
  const p=projetarRotinas({rotinas:[rotina('sp','u-sp','America/Sao_Paulo'),rotina('am','u-am','America/Manaus')],inicios:[]},Date.UTC(2026,9,29,10,40));
  assert.deepEqual(p.ocorrencias.map(o=>[o.unidadeId,o.situacao]).sort(),[['u-am','PREVISTA'],['u-sp','ATRASADA']]);
  assert.deepEqual(p.pendencias.map(o=>o.titulo),['Rotina de abertura não iniciada']);
  assert.equal(p.rotinas[0].diasRotulo,'Todos os dias');assert.equal(p.rotinas[0].horariosRotulo,'Manhã 07:00');
});

const item=(ordem,extra={})=>({id:randomUUID(),ordem,bloco:'Abertura',titulo:`Item ${ordem}`,texto:`Critério ${ordem}.`,...extra});
const modelo=(extra={})=>({nome:'Checklist de abertura',segmento:'RESTAURANTE',versao:1,substituiVersao:null,origemId:null,situacao:'publicado',doSistema:false,itens:[item(1),item(2)],...extra});
const change=(entidade,registroId,corpo,versaoBase=0,tipo=versaoBase?'ATUALIZACAO':'CRIACAO')=>({id:randomUUID(),entidade,registroId,tipo,corpo:JSON.stringify(corpo),criadaEmMillis:Date.now(),versaoBase});

async function cenario(t){
  // O relógio do servidor local pode voltar três horas: a rotina "nasce" antes do horário de hoje.
  let atraso=0;
  const app=await buildLocalApp({globalRateLimitMax:1000,now:()=>Date.now()-atraso});t.after(()=>app.close());
  await startLocalTrial(app);
  const login=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:localCredentials});
  assert.equal(login.statusCode,200,login.body);
  const web={origin,cookie:login.headers['set-cookie'].map(v=>v.split(';')[0]).join('; '),'x-csrf-token':login.json().csrfToken};
  const portal=body=>app.inject({method:'POST',url:'/v1/portal/alteracao',headers:web,payload:body});
  const v1=randomUUID(),v2=randomUUID(),rascunho=randomUUID();
  assert.equal((await portal(change('ROTEIRO',v1,modelo()))).statusCode,200);
  assert.equal((await portal(change('ROTEIRO',v2,modelo({versao:2,substituiVersao:v1})))).statusCode,200);
  assert.equal((await portal(change('ROTEIRO',rascunho,modelo({nome:'Rascunho de limpeza',situacao:'rascunho'})))).statusCode,200);
  const membro=async(nome,email,modulos)=>{const r=await convidarEAceitar(app,{headers:web,payload:{operacaoId:randomUUID(),nome,email,senha:password,perfil:'equipeCozinha',unidades:[{unidadeId:localIds.unit,modulos}]}});
    assert.equal(r.statusCode,200,r.body);await trocarSenhaProvisoria(app,{email,senha:password});const m=await app.inject({method:'POST',url:'/v1/acesso/entrar',payload:{email,senha:password}});assert.equal(m.statusCode,200,m.body);
    return {headers:{authorization:'Bearer '+m.json().token},id:r.json().membro.id};};
  const rui=await membro('Rui Abertura','rui-rotina@example.invalid',['visitas','temperaturas']),cozinha=rui.headers,cozinhaId=rui.id;
  const semVisitas=(await membro('Bia Validades','bia-rotina@example.invalid',['validades'])).headers;
  const salvar=(id,versaoBase,dados,headers=web)=>app.inject({method:'POST',url:'/v1/portal/rotinas',headers,payload:{id,versaoBase,dados}});
  return {app,web,v1,v2,rascunho,cozinha,cozinhaId,semVisitas,salvar,voltar:()=>{atraso=3*3600_000;},avancar:()=>{atraso=0;}};
}

test('servidor local: só a gestão programa, com modelo publicado, horário no turno e versão',async t=>{
  const {app,v1,rascunho,cozinha,semVisitas,salvar}=await cenario(t);
  const id=randomUUID(),dados={unidadeId:localIds.unit,roteiroId:v1,nome:'Rotina de abertura',horarios:[{turno:'MANHA',inicio:'07:00'}],dias:[1,2,3,4,5,6,7],toleranciaMin:30,ativa:true};
  const erro=async(ajuste,codigo=400)=>{const r=await salvar(randomUUID(),0,{...dados,...ajuste});assert.equal(r.statusCode,codigo,r.body);return r.json().erro;};
  assert.equal(await erro({nome:'a'}),MENSAGENS.ROTINA_NOME_OBRIGATORIO);
  assert.equal(await erro({horarios:[{turno:'TARDE',inicio:'07:00'}]}),MENSAGENS.ROTINA_HORARIOS_INVALIDOS);
  assert.equal(await erro({dias:[]}),MENSAGENS.ROTINA_DIAS_INVALIDOS);
  assert.equal(await erro({toleranciaMin:2}),MENSAGENS.ROTINA_TOLERANCIA_INVALIDA);
  assert.equal(await erro({roteiroId:rascunho}),MENSAGENS.ROTINA_MODELO_INVALIDO);
  assert.equal(await erro({roteiroId:'roteiro-rdc216'}),MENSAGENS.ROTINA_MODELO_INVALIDO);
  assert.equal(await erro({unidadeId:randomUUID()}),MENSAGENS.ROTINA_UNIDADE_INVALIDA);
  // A equipe não programa, nem com o módulo de visitas.
  assert.equal((await app.inject({method:'GET',url:'/v1/rotinas',headers:cozinha})).json().rotinas.rotinas.length,0);
  const criada=await salvar(id,0,dados);
  assert.equal(criada.statusCode,200,criada.body);
  const rotina=criada.json().rotina;
  assert.equal(rotina.versao,1);assert.equal(rotina.unidadeFuso,'America/Sao_Paulo');assert.equal(rotina.roteiroNome,'Checklist de abertura');
  assert.equal(rotina.atualizadaPorNome.length>0,true);
  // C1: a mesma criação repetida é "já aplicada"; outra criação no mesmo id é conflito.
  assert.equal((await salvar(id,0,dados)).json().rotina.versao,1);
  assert.equal((await salvar(id,0,{...dados,nome:'Outro nome'})).statusCode,409);
  assert.equal((await salvar(id,1,{unidadeId:randomUUID()})).json().erro,MENSAGENS.ROTINA_UNIDADE_IMUTAVEL);
  const editada=await salvar(id,1,{toleranciaMin:45});
  assert.equal(editada.statusCode,200,editada.body);assert.equal(editada.json().rotina.versao,2);assert.equal(editada.json().rotina.toleranciaMin,45);
  assert.equal((await salvar(id,1,{toleranciaMin:50})).statusCode,409);
  // Leitura: quem lê visitas na unidade; sem o módulo, nada.
  const lida=(await app.inject({method:'GET',url:'/v1/rotinas',headers:cozinha})).json().rotinas;
  assert.equal(lida.rotinas.length,1);assert.equal(lida.rotinas[0].nome,'Rotina de abertura');
  assert.equal(lida.rotinas[0].roteiroIds.length,2,'a linhagem inteira do modelo');
  assert.deepEqual((await app.inject({method:'GET',url:'/v1/rotinas',headers:semVisitas})).json().rotinas.rotinas,[]);
  // A equipe recebe 403 ao tentar gravar pelo portal.
  const cozinhaWeb=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:{email:'rui-rotina@example.invalid',senha:password}});
  const headers={origin,cookie:cozinhaWeb.headers['set-cookie'].map(v=>v.split(';')[0]).join('; '),'x-csrf-token':cozinhaWeb.json().csrfToken};
  assert.equal((await salvar(randomUUID(),0,dados,headers)).statusCode,403);
});

test('servidor local: rotina sem início vira pendência e some quando a visita com o modelo começa',async t=>{
  const {app,web,v1,v2,cozinha,salvar,voltar,avancar}=await cenario(t);
  // Horário de duas horas atrás, no turno em que ele cai (hora de São Paulo).
  const alvo=Date.now()-2*3600_000,local=horaLocal(alvo,'America/Sao_Paulo'),hora=Number(local.slice(11,13));
  const turno=hora<12?'MANHA':hora<18?'TARDE':'NOITE';
  const id=randomUUID(),nome=`Rotina de abertura ${id.slice(0,4)}`;
  voltar();
  assert.equal((await salvar(id,0,{unidadeId:localIds.unit,roteiroId:v1,nome,horarios:[{turno,inicio:local.slice(11,16)}],dias:[1,2,3,4,5,6,7],toleranciaMin:30,ativa:true})).statusCode,200);
  avancar();
  const ler=async()=>(await app.inject({url:'/v1/portal/rotinas',headers:web})).json().rotinas;
  const antes=await ler();
  assert.equal(antes.pendencias.length,1,JSON.stringify(antes.ocorrencias));
  assert.equal(antes.pendencias[0].titulo,`${nome} não iniciada`);
  assert.match(antes.pendencias[0].detalhe,/prevista para \d\d:\d\d · tolerância de 30 min$/);
  // A gestão inicia a visita com a versão nova do modelo, cinco minutos depois do horário
  // (no banco, visita é só da responsável técnica e da nutricionista; a regra não muda).
  const visita=randomUUID(),gestao={authorization:'Bearer '+(await app.inject({method:'POST',url:'/v1/acesso/entrar',payload:localCredentials})).json().token};
  const r=await app.inject({method:'POST',url:'/v1/sincronizacao/alteracoes',headers:gestao,payload:[change('VISITA',visita,
    {unidadeId:localIds.unit,roteiroId:v2,roteiroVersao:2,donoId:localIds.user,iniciadaEmMillis:alvo+5*60_000,situacao:'EM_ANDAMENTO'})]});
  assert.deepEqual(r.json().recusados,[],r.body);
  const depois=await ler();
  assert.deepEqual(depois.pendencias,[]);
  assert.ok(!depois.ocorrencias.some(o=>o.rotinaId===id&&o.situacao==='ATRASADA'));
  // Perto da meia-noite a ocorrência é de ontem e, iniciada, sai da lista; no mesmo dia ela aparece como iniciada.
  if(local.slice(0,10)===horaLocal(Date.now(),'America/Sao_Paulo').slice(0,10))
    assert.equal(depois.ocorrencias.find(o=>o.rotinaId===id&&o.data===local.slice(0,10))?.situacao,'INICIADA');
  const mobile=(await app.inject({url:'/v1/rotinas',headers:cozinha})).json().rotinas;
  assert.ok(mobile.inicios.some(v=>v.roteiroId===v2&&v.iniciadaEmMillis===alvo+5*60_000));
});
