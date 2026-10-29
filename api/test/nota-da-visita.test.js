import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { buildLocalApp,localCredentials,localIds } from '../scripts/localhost-app.mjs';
import { startLocalTrial } from './local-trial.mjs';
import { notaDaVisita,avaliarCondicoes,problemasDasRegras,regrasDoItemValidas,motivoDaReprovacao } from '../src/nota-da-visita.js';
import { roteiroContractError } from '../src/roteiros.js';

// G1 (peso e item crítico) e G2 (regras nos modelos). As tabelas são as mesmas
// do núcleo Kotlin (core/src/test/resources/nota-da-visita-casos.json e
// condicoes-casos.json, conferidas em NotaDaVisitaTest.kt); aqui elas passam
// pela API (src/nota-da-visita.js) e pelo portal (site/portal/modelos-regras.js).
// O banco recusa o mesmo conjunto (migration 20261030080000, conferida em
// test/native-postgres.integration.mjs).
const ler=async nome=>JSON.parse(await readFile(new URL(`../../core/src/test/resources/${nome}`,import.meta.url),'utf8'));
async function regrasDoPortal(){
  const codigo=await readFile(new URL('../../site/portal/modelos-regras.js',import.meta.url),'utf8');
  const janela={};
  runInNewContext(codigo,{window:janela,Object,Array,Set,Map,String,Number,Math,JSON,setTimeout,clearTimeout});
  return janela.BopraModelosRegras.regras;
}
const simples=valor=>JSON.parse(JSON.stringify(valor));

for(const [origem,carregar] of [['API',async()=>({notaDaVisita,avaliarCondicoes,problemasDasRegras})],['portal',regrasDoPortal]]){
  test(`${origem}: nota com peso e item crítico igual à do núcleo`,async()=>{
    const regras=await carregar(),{casos}=await ler('nota-da-visita-casos.json');
    assert.equal(casos.length,14);
    for(const caso of casos){
      const nota=simples(regras.notaDaVisita(caso.itens,caso.respostas)),e=caso.esperado;
      for(const campo of ['percentual','faixa','conformes','naoConformes','naoSeAplica','naoRespondidos','registrados','ocultos','ponderado'])
        assert.equal(nota[campo],e[campo],`${caso.nome} · ${campo}`);
      assert.deepEqual(nota.itensCriticosReprovados.map(item=>item.id),e.itensCriticosReprovados,caso.nome);
    }
  });
  test(`${origem}: regras avaliadas e validadas igual ao núcleo`,async()=>{
    const regras=await carregar(),{avaliacoes,validacoes}=await ler('condicoes-casos.json');
    assert.equal(avaliacoes.length,9);assert.equal(validacoes.length,12);
    for(const caso of avaliacoes){
      const a=simples(regras.avaliarCondicoes(caso.itens,caso.respostas));
      assert.deepEqual(a.visiveis,caso.visiveis,caso.nome);
      assert.deepEqual([...a.ocultos].sort(),[...caso.ocultos].sort(),caso.nome);
      assert.deepEqual(a.exigencias,caso.exigencias,caso.nome);
      assert.deepEqual(a.abertoPor,caso.abertoPor,caso.nome);
    }
    for(const caso of validacoes)
      assert.deepEqual([...new Set(regras.problemasDasRegras(caso.itens).map(p=>p.codigo))].sort(),[...caso.codigos].sort(),caso.nome);
  });
}

test('portal: frase do problema diz o item e o que fazer',async()=>{
  const {problemasDasRegras:problemas,descreverRegras}=await regrasDoPortal();
  const itens=[{id:'a',ordem:1,titulo:'Câmara fria',condicoes:[{quando:{resposta:'NAO_CONFORME'},entao:{mostrarItens:['b']}}]},
    {id:'b',ordem:2,titulo:'Termômetro',condicoes:[{quando:{resposta:'CONFORME'},entao:{mostrarItens:['a']}}]}];
  assert.match(problemas(itens)[0].mensagem,/^As regras formam um ciclo: Item 1 \(Câmara fria\) → Item 2 \(Termômetro\) → Item 1/);
  assert.deepEqual([...descreverRegras({tipo:'numero',condicoes:[{quando:{resposta:'NAO_CONFORME'},entao:{exigirFoto:true,exigirComentario:true,mostrarItens:['b']}}]},itens)],
    ['Se o valor ficar fora da faixa: exige foto e comentário; mostra Termômetro.']);
});

test('motivo da reprovação lista os itens críticos',()=>{
  const nota=notaDaVisita([{id:'a',ordem:1,titulo:'Potabilidade da água',critico:true},{id:'b',ordem:2,titulo:'Lavatório',critico:true}],{a:'NAO_CONFORME',b:'NAO_CONFORME'});
  assert.equal(motivoDaReprovacao(nota),'Reprovada por item crítico: Potabilidade da água, Lavatório');
  assert.equal(motivoDaReprovacao(notaDaVisita([{id:'a',ordem:1}],{a:'CONFORME'})),null);
});

// ── Contrato do modelo no servidor local (espelho do banco) ────────────────
const uuid=letra=>{const h=createHash('md5').update(letra).digest('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-8${h.slice(17,20)}-${h.slice(20,32)}`;};
const item=(ordem,extra={})=>({id:randomUUID(),ordem,bloco:'Câmaras',titulo:`Item ${ordem}`,texto:`Critério ${ordem}.`,...extra});
const modelo=itens=>({nome:'Câmaras frias',segmento:'RESTAURANTE',versao:1,substituiVersao:null,origemId:null,situacao:'rascunho',doSistema:false,itens});

test('contrato: peso, item crítico e regras no formato certo',()=>{
  const id=randomUUID(),b=item(2);
  const regra=(entao,quando='NAO_CONFORME')=>[{quando:{resposta:quando},entao}];
  assert.equal(roteiroContractError(modelo([item(1),b]),id),null,'modelo antigo continua válido');
  assert.equal(roteiroContractError(modelo([item(1,{peso:5,critico:true,condicoes:regra({exigirFoto:true,mostrarItens:[b.id]})}),b]),id),null);
  assert.equal(roteiroContractError(modelo([item(1,{peso:null,critico:null,condicoes:null})]),id),null);
  for(const [nome,extra] of [
    ['peso decimal',{peso:2.5}],['peso em texto',{peso:'3'}],['peso zero',{peso:0}],['crítico em texto',{critico:'sim'}],
    ['condições fora de lista',{condicoes:{}}],['três regras',{condicoes:[...regra({exigirFoto:true}),...regra({exigirFoto:true},'CONFORME'),...regra({exigirAcao:true})]}],
    ['gatilho N/A',{condicoes:regra({exigirFoto:true},'NAO_SE_APLICA')}],['chave a mais em quando',{condicoes:[{quando:{resposta:'CONFORME',valor:'1'},entao:{exigirFoto:true}}]}],
    ['chave a mais em então',{condicoes:regra({exigirFoto:true,notificar:true})}],['exigência em texto',{condicoes:regra({exigirFoto:'sim'})}],
    ['regra sem efeito',{condicoes:regra({})}],['sub-item inexistente',{condicoes:regra({mostrarItens:[randomUUID()]})}],
    ['regra em item de texto',{tipo:'texto',condicoes:regra({exigirFoto:true})}]
  ]){
    assert.equal(regrasDoItemValidas({id:'x',ordem:1,...extra})&&problemasDasRegras([{id:'x',ordem:1,...extra}]).length===0,false,nome);
    assert.equal(roteiroContractError(modelo([item(1,extra)]),id),'ROTEIRO_INVALIDO',nome);
  }
  const a=uuid('a'),c=uuid('c');
  assert.equal(roteiroContractError(modelo([{...item(1),id:a,condicoes:regra({mostrarItens:[c]})},{...item(2),id:c,condicoes:regra({mostrarItens:[a]},'CONFORME')}]),id),'ROTEIRO_INVALIDO','ciclo');
  assert.equal(roteiroContractError(modelo([{...item(1),id:a,condicoes:regra({mostrarItens:[a]})}]),id),'ROTEIRO_INVALIDO','autorreferência');
});

const origin='http://localhost:4173';
const change=(entidade,registroId,corpo,versaoBase=0,tipo=versaoBase?'ATUALIZACAO':'CRIACAO')=>({id:randomUUID(),entidade,registroId,tipo,corpo:JSON.stringify(corpo),criadaEmMillis:Date.now(),versaoBase});

test('portal: modelo com item crítico e sub-item; a visita mostra a reprovação e esconde o sub-item fechado',async t=>{
  const app=await buildLocalApp();t.after(()=>app.close());await startLocalTrial(app);
  const login=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:localCredentials});
  const web={origin,cookie:login.headers['set-cookie'].map(value=>value.split(';')[0]).join('; '),'x-csrf-token':login.json().csrfToken};
  const portal=body=>app.inject({method:'POST',url:'/v1/portal/alteracao',headers:web,payload:body});
  const agua=item(1,{titulo:'Potabilidade da água',critico:true}),camara=item(2,{titulo:'Câmara fria',peso:3}),termometro=item(3,{titulo:'Termômetro calibrado'});
  camara.condicoes=[{quando:{resposta:'NAO_CONFORME'},entao:{exigirFoto:true,mostrarItens:[termometro.id]}}];
  const id=randomUUID(),corpo={...modelo([agua,camara,termometro]),situacao:'publicado'};
  // Ciclo recusado pelo servidor, mesmo vindo de um cliente que não conferiu.
  const ciclico={...corpo,itens:[agua,camara,{...termometro,condicoes:[{quando:{resposta:'CONFORME'},entao:{mostrarItens:[camara.id]}}]}]};
  const recusa=await portal(change('ROTEIRO',randomUUID(),ciclico));
  assert.equal(recusa.statusCode,422);assert.equal(recusa.json().recusados[0].motivo,'ROTEIRO_INVALIDO');
  assert.equal((await portal(change('ROTEIRO',id,corpo))).statusCode,200);

  const mobile=await app.inject({method:'POST',url:'/v1/acesso/entrar',payload:localCredentials});
  const bearer={authorization:'Bearer '+mobile.json().token};
  const sync=async changes=>(await app.inject({method:'POST',url:'/v1/sincronizacao/alteracoes',headers:bearer,payload:changes})).json();
  const visit=randomUUID();
  assert.deepEqual((await sync([change('VISITA',visit,{unidadeId:localIds.unit,roteiroId:id,roteiroVersao:1,donoId:localIds.user,iniciadaEmMillis:Date.now()-1000,situacao:'EM_ANDAMENTO'})])).recusados,[]);
  const answer=(itemId,resposta)=>change('RESPOSTA_DE_VISITA',itemId,{unidadeId:localIds.unit,visitaId:visit,itemId,resposta,anexos:[],respondidoEmMillis:Date.now()});
  assert.equal((await sync([answer(agua.id,'NAO_CONFORME'),answer(camara.id,'CONFORME')])).aceitos.length,2);
  const routine=(await app.inject({url:'/v1/portal/snapshot',headers:web})).json().dados.routines.find(row=>row._recordId===visit);
  assert.deepEqual(routine._nota.criticos,['Potabilidade da água']);
  assert.equal(routine._nota.faixa,'CRITICA');
  assert.equal(routine._nota.percentual,75);assert.equal(routine._nota.ponderado,true);
  assert.deepEqual(routine._nota.ocultos,[termometro.id]);

  // Câmara não conforme: o termômetro aparece e a foto passa a ser exigida.
  assert.equal((await sync([answer(camara.id,'NAO_CONFORME')].map(c=>({...c,tipo:'ATUALIZACAO',versaoBase:1})))).aceitos.length,1);
  const depois=(await app.inject({url:'/v1/portal/snapshot',headers:web})).json().dados.routines.find(row=>row._recordId===visit);
  assert.deepEqual(depois._nota.ocultos,[]);
  assert.deepEqual(depois._nota.exigencias,{[camara.id]:{foto:true,comentario:false,acao:false}});

  // Visita de modelo sem peso, crítico ou regra: nada muda (sem `_nota`).
  const rdc=randomUUID();
  await sync([change('VISITA',rdc,{unidadeId:localIds.unit,roteiroId:'roteiro-rdc216',donoId:localIds.user,iniciadaEmMillis:Date.now()-1000,situacao:'EM_ANDAMENTO'})]);
  assert.equal((await app.inject({url:'/v1/portal/snapshot',headers:web})).json().dados.routines.find(row=>row._recordId===rdc)._nota,null);
});
