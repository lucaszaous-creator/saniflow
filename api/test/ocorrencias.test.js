import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { localCredentials,localIds } from '../scripts/localhost-app.mjs';
import { contaLocal } from './lotes-locais.mjs';
import { CATEGORIAS_DE_OCORRENCIA } from '../src/ocorrencias.js';
import { trocarSenhaProvisoria } from './support/troca-de-senha.js';
import { convidarEAceitar } from './support/convite.js';

// Ocorrências e reclamações (G8, docs/varredura-concorrentes-2026-10-28.md).
// 1) A regra do portal (site/portal/ocorrencias.js) segue os casos do núcleo
//    (core/src/test/resources/ocorrencias-casos.json), com as mesmas frases.
// 2) O servidor local espelha o banco (20261030120000_ocorrencias.sql): equipe
//    sem módulo novo registra, autoria da sessão, grafo só da gestão, conclusão
//    para encerrar, encerrada imutável, lote da mesma unidade, linha do tempo
//    com a autoria da sessão, C1 e exclusão só da gestão.

const origin='http://localhost:4173',password='MembroLocal123!';
const casos=async()=>JSON.parse(await readFile(new URL('../../core/src/test/resources/ocorrencias-casos.json',import.meta.url),'utf8'));
async function regrasDoPortal(){
  const codigo=await readFile(new URL('../../site/portal/ocorrencias.js',import.meta.url),'utf8');
  const janela={};
  runInNewContext(codigo,{window:janela,Intl,Date,Number,String,Math,Object,Array,Set,Map,Promise,RegExp,JSON});
  return janela.BopraOcorrencias.regras;
}
const simples=valor=>JSON.parse(JSON.stringify(valor));

test('regra do portal igual à do núcleo: registro, grafo, categorias e frases',async()=>{
  const regras=await regrasDoPortal(),c=await casos();
  assert.equal(c.registros.length,8);
  for(const caso of c.registros)
    assert.equal(regras.erroNoRegistro(caso.categoria,caso.descricao,caso.ocorridoEmMillis,c.agoraMillis,caso.lotes),caso.motivo,caso.nome);
  for(const caso of c.transicoes)
    assert.equal(regras.erroNaMudanca(caso.antes,caso.depois,caso.gestao,caso.conclusao),caso.motivo,`${caso.antes}>${caso.depois} ${caso.gestao}`);
  for(const caso of c.proximas)assert.deepEqual(simples(regras.proximas(caso.atual,caso.gestao)),caso.situacoes);
  assert.deepEqual(simples(Object.fromEntries(Object.entries(regras.CATEGORIAS).map(([k,v])=>[k,v.rotulo]))),c.categorias);
  assert.deepEqual({...CATEGORIAS_DE_OCORRENCIA},c.categorias,'a projeção da API usa os mesmos rótulos');
  for(const [motivo,frase] of Object.entries(c.mensagens))assert.equal(regras.mensagem(motivo),frase,motivo);
});

async function cenario(){
  const conta=await contaLocal();
  const {app,headers:admin}=conta;
  const membro=await convidarEAceitar(app,{headers:admin,payload:{operacaoId:randomUUID(),nome:'Lia Cozinha',email:'lia@example.invalid',senha:password,perfil:'equipeCozinha',unidades:[{unidadeId:localIds.unit,modulos:['temperaturas']}]}});
  assert.equal(membro.statusCode,200,membro.body);
  await trocarSenhaProvisoria(app,{email:'lia@example.invalid',senha:password});
  const bearer=async credentials=>{const r=await app.inject({method:'POST',url:'/v1/acesso/entrar',payload:credentials});assert.equal(r.statusCode,200,r.body);return {authorization:'Bearer '+r.json().token};};
  const equipe=await bearer({email:'lia@example.invalid',senha:password}),gestao=await bearer(localCredentials);
  const sync=async(h,change)=>(await app.inject({method:'POST',url:'/v1/sincronizacao/alteracoes',headers:h,payload:[change]})).json();
  return {...conta,membroId:membro.json().membro.id,equipe,gestao,sync};
}
const mudanca=(registroId,corpo,versaoBase=0,tipo=versaoBase?'ATUALIZACAO':'CRIACAO')=>({id:randomUUID(),entidade:'OCORRENCIA',registroId,tipo,
  corpo:JSON.stringify({unidadeId:localIds.unit,...corpo}),criadaEmMillis:Date.now(),versaoBase});

test('equipe registra sem módulo novo; gestão investiga, encerra com conclusão e a linha do tempo leva a autoria da sessão',async()=>{
  const {app,snapshot,novoLote,membroId,equipe,gestao,sync}=await cenario();
  try{
    const {id:lote,codigo}=await novoLote('2026-10-28');
    const oc=randomUUID(),agora=Date.now();
    const novo={id:oc,categoria:'SUSPEITA_DTA',descricao:'Dois clientes passaram mal depois do almoço',ocorridoEmMillis:agora-7200000,registradoEmMillis:agora,
      situacao:'ABERTA',lotesIds:[lote],autorId:membroId,autorNome:'Fiscal da Vigilância'};
    const motivo=async(h,c)=>(await sync(h,c)).recusados?.[0]?.motivo;
    assert.equal(await motivo(equipe,mudanca(randomUUID(),{...novo,id:undefined,categoria:'BARULHO'})),'OCORRENCIA_INVALIDA');
    assert.equal(await motivo(equipe,mudanca(randomUUID(),{...novo,id:undefined,lotesIds:[randomUUID()]})),'OCORRENCIA_LOTE_INVALIDO');
    assert.equal((await sync(equipe,mudanca(oc,novo))).aceitos.length,1);
    // Nota da equipe; situação, lotes e o que foi dito ficam com a gestão.
    const nota=mudanca(oc,{novaNota:'Os dois comeram a maionese do buffet'},1);
    assert.equal((await sync(equipe,nota)).aceitos.length,1);
    assert.equal((await sync(equipe,nota)).aceitos.length,1,'o mesmo envio repetido é reconhecido');
    assert.equal(await motivo(equipe,mudanca(oc,{situacao:'EM_INVESTIGACAO'},2)),'SEM_PERMISSAO');
    assert.equal(await motivo(equipe,mudanca(oc,{descricao:'Outra versão do que aconteceu'},2)),'OCORRENCIA_IMUTAVEL');
    assert.equal(await motivo(gestao,mudanca(oc,{situacao:'ENCERRADA',conclusao:'Sem investigação não encerra'},2)),'OCORRENCIA_TRANSICAO_INVALIDA');
    assert.equal((await sync(gestao,mudanca(oc,{situacao:'EM_INVESTIGACAO'},2))).aceitos.length,1);
    assert.equal((await sync(gestao,mudanca(oc,{acaoCorretiva:'Descartar a maionese caseira e trocar pela industrializada',acaoPrazoIso:'2026-11-05'},3))).aceitos.length,1);
    assert.equal(await motivo(gestao,mudanca(oc,{situacao:'ENCERRADA'},4)),'OCORRENCIA_CONCLUSAO_OBRIGATORIA');
    assert.equal((await sync(gestao,mudanca(oc,{situacao:'ENCERRADA',conclusao:'Maionese caseira fora de temperatura; lote descartado.'},4))).aceitos.length,1);
    assert.equal(await motivo(gestao,mudanca(oc,{novaNota:'Depois de encerrada'},5)),'OCORRENCIA_ENCERRADA');
    assert.equal(await motivo(equipe,mudanca(oc,{},5,'EXCLUSAO')),'SEM_PERMISSAO');

    const linha=(await snapshot()).ocorrencias.find(o=>o.id===oc);
    assert.equal(linha.situacao,'ENCERRADA');assert.equal(linha.categoriaRotulo,'Suspeita de DTA');
    assert.equal(linha.autorNome,'Lia Cozinha');assert.equal(linha.encerradaPorNome!=null,true);
    assert.deepEqual(linha.lotes.map(l=>l.codigo),[codigo]);
    assert.deepEqual(linha.notas.map(n=>[n.situacao??null,n.autorId]),[[null,membroId],['EM_INVESTIGACAO',localIds.user],[null,localIds.user],['ENCERRADA',localIds.user]]);
    assert.equal(linha.notas[0].texto,'Os dois comeram a maionese do buffet');
  }finally{await app.close();}
});

test('portal: id nasce com o formulário, repetição idêntica é já aplicada e a equipe vê só a escrita da própria unidade',async()=>{
  const {app,enviar,snapshot}=await cenario();
  try{
    const oc=randomUUID(),corpo=JSON.stringify({id:oc,unidadeId:localIds.unit,categoria:'FALTA_ENERGIA_AGUA',descricao:'Queda de energia das 14h às 15h20',
      ocorridoEmMillis:Date.now()-3600000,registradoEmMillis:Date.now(),situacao:'ABERTA',lotesIds:[],autorId:localIds.user,autorNome:'x'});
    assert.equal((await enviar({entidade:'ocorrencia',registroId:oc,tipo:'criacao',corpo,versaoBase:0})).aceitos.length,1);
    assert.equal((await enviar({entidade:'ocorrencia',registroId:oc,tipo:'criacao',corpo,versaoBase:0})).aceitos.length,1,'repetição idêntica');
    const dados=await snapshot();
    assert.equal(dados.ocorrencias.filter(o=>o.id===oc).length,1);
    assert.equal(dados.ocorrencias.find(o=>o.id===oc)._version,1);
    assert.deepEqual(dados.writeUnitsByModule.ocorrencias,[localIds.unit]);
    // Equipe entra pelo portal: lê e grava ocorrência sem módulo novo; não muda situação.
    const login=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:{email:'lia@example.invalid',senha:password}});
    const equipeWeb={origin,cookie:login.headers['set-cookie'].map(v=>v.split(';')[0]).join('; '),'x-csrf-token':login.json().csrfToken};
    const daEquipe=(await app.inject({url:'/v1/portal/snapshot',headers:equipeWeb})).json().dados;
    assert.deepEqual(daEquipe.writeUnitsByModule.ocorrencias,[localIds.unit]);
    assert.equal(daEquipe.canManageUnits,false);
    assert.ok(daEquipe.ocorrencias.some(o=>o.id===oc));
    const r=(await app.inject({method:'POST',url:'/v1/portal/alteracao',headers:equipeWeb,payload:{id:randomUUID(),entidade:'ocorrencia',registroId:oc,tipo:'atualizacao',
      corpo:JSON.stringify({unidadeId:localIds.unit,situacao:'EM_INVESTIGACAO'}),criadaEmMillis:Date.now(),versaoBase:1}})).json();
    assert.equal(r.recusados?.[0]?.motivo,'SEM_PERMISSAO');
  }finally{await app.close();}
});
