import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { buildLocalApp,localCredentials,localIds } from '../scripts/localhost-app.mjs';
import { startLocalTrial } from './local-trial.mjs';
import { acao5w2hError,LIMITES_5W2H } from '../src/acao-5w2h.js';
import { roteiroContractError,roteiroDoSistema,referenciaValida,LIMITE_DA_REFERENCIA } from '../src/roteiros.js';

// G17 (plano de ação em 5W2H) e G15 (orientação no item do modelo). Os casos do
// 5W2H são os mesmos do núcleo (core/src/test/resources/acao-5w2h-casos.json,
// conferidos em Acao5W2HTest.kt); aqui passam pela API (src/acao-5w2h.js) e
// pelo portal (site/portal/plano-5w2h.js). O banco recusa o mesmo conjunto
// (migration 20261030160000, conferida em test/native-postgres.integration.mjs).
const origin='http://localhost:4173';
const casos=JSON.parse(await readFile(new URL('../../core/src/test/resources/acao-5w2h-casos.json',import.meta.url),'utf8'));
// O que vem do portal nasce em outro contexto (vm): compara-se pelo JSON.
const simples=valor=>JSON.parse(JSON.stringify(valor));
const texto=valor=>typeof valor==='string'&&valor.startsWith('#')?'a'.repeat(Number(valor.slice(1))):valor;
async function portal(arquivo,nome){
  const codigo=await readFile(new URL(`../../site/portal/${arquivo}`,import.meta.url),'utf8');
  const janela={};
  runInNewContext(codigo,{window:janela,Object,Array,String,Number,Math,JSON,BigInt,Error});
  return janela[nome];
}

test('API: contrato do 5W2H igual ao do núcleo e do banco',()=>{
  assert.deepEqual({...LIMITES_5W2H},casos.limites);
  assert.equal(casos.contrato.length,14);
  for(const caso of casos.contrato){
    const corpo=Object.fromEntries(Object.entries(caso.corpo).map(([k,v])=>[k,texto(v)]));
    assert.equal(acao5w2hError({acaoCorretiva:'Trocar a vedação',...corpo}),caso.aceito?null:'ACAO_CORRETIVA_INVALIDA',caso.nome);
  }
});

test('portal: custo na tela, no CSV e leitura do valor digitado iguais às do núcleo',async()=>{
  const plano=await portal('plano-5w2h.js','BopraPlano5W2H');
  assert.deepEqual({...plano.LIMITES},casos.limites);
  for(const caso of casos.custo){assert.equal(plano.custo(caso.centavos),caso.tela);assert.equal(plano.custoNoCsv(caso.centavos),caso.csv);}
  for(const caso of casos.leitura){
    if(caso.erro)assert.throws(()=>plano.lerCusto(caso.texto),undefined,caso.texto);
    else assert.equal(plano.lerCusto(caso.texto),caso.centavos,caso.texto);
  }
  // Resumo: só o que foi preenchido, na ordem do 5W2H, com o texto escapado.
  const issue={_actionText:'Trocar a vedação',person:'Rita',due:'2026-11-05',_porQue:'Borracha <ressecada>',_onde:'',_como:'Comprar e instalar',_custoCentavos:25000};
  assert.deepEqual(simples(plano.campos5w2h(issue).map(([r])=>r)),['O quê','Por quê','Quem','Quando','Como','Quanto']);
  assert.match(plano.resumo(issue),/Borracha &lt;ressecada&gt;/);
  assert.equal(plano.resumo({_actionText:'Só a ação',person:'Rita',due:'2026-11-05'}),'');
  // O campo de custo só aparece para quem vê custo, e a leitura só manda a chave nesse caso.
  assert.doesNotMatch(plano.campos(issue,{podeCusto:false}),/name="custo"/);
  assert.match(plano.campos(issue,{podeCusto:true}),/Quanto \(custo estimado\)/);
  const form=valores=>({get:nome=>valores[nome]??null});
  assert.deepEqual(simples(plano.ler(form({porQue:' Causa\r\nraiz ',onde:'',como:'Passos'}),{podeCusto:false})),{porQue:'Causa\nraiz',onde:null,como:'Passos'});
  assert.deepEqual(simples(plano.ler(form({custo:'1.250,90'}),{podeCusto:true})),{porQue:null,onde:null,como:null,custoEstimadoCentavos:125090});
  assert.throws(()=>plano.ler(form({onde:'a'.repeat(201)}),{podeCusto:false}),/até 200/);
});

test('G15: orientação do item no contrato do modelo; a RDC 216 do sistema não ganha orientação',async()=>{
  const item=(extra={})=>({id:randomUUID(),ordem:1,bloco:'Câmaras',titulo:'Vedação',texto:'Borracha íntegra.',...extra});
  const corpo=itens=>({nome:'Câmaras',versao:1,situacao:'rascunho',itens});
  assert.equal(LIMITE_DA_REFERENCIA,500);
  assert.equal(roteiroContractError(corpo([item({referencia:'Feche a porta com uma folha de papel.\nConfira as bordas.'})]),randomUUID()),null);
  assert.equal(roteiroContractError(corpo([item({referencia:'a'.repeat(500)})]),randomUUID()),null);
  assert.equal(roteiroContractError(corpo([item({referencia:null})]),randomUUID()),null);
  for(const referencia of ['a'.repeat(501),5,'   ','Olhe\u0007 a borda'])
   assert.equal(roteiroContractError(corpo([item({referencia})]),randomUUID()),'ROTEIRO_INVALIDO',JSON.stringify(referencia).slice(0,30));
  assert.ok(referenciaValida(undefined)&&referenciaValida('Com\ttabulação'));
  assert.ok(roteiroDoSistema().itens.every(i=>i.referencia===undefined));
  const orientacao=await portal('orientacao-do-item.js','BopraOrientacao');
  assert.match(orientacao.bloco('Use <b> termômetro'),/Como avaliar[\s\S]*Use &lt;b&gt; termômetro/);
  assert.equal(orientacao.bloco('   '),'');
  const lido=orientacao.ler({elements:{guide3:{value:' Meça no centro\r\n do produto '}}},3,{});
  assert.equal(lido.referencia,'Meça no centro\n do produto');
  assert.deepEqual(simples(orientacao.ler({elements:{guide3:{value:''}}},3,{referencia:'antiga'})),{});
  assert.throws(()=>orientacao.ler({elements:{guide1:{value:'a'.repeat(501)}}},1,{},'Item 2'),/Item 2: a orientação aceita até 500/);
});

test('servidor local: 5W2H da ação e orientação do modelo chegam ao snapshot do portal',async t=>{
  const app=await buildLocalApp();t.after(()=>app.close());await startLocalTrial(app);
  const login=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:localCredentials});
  const web={origin,cookie:login.headers['set-cookie'].map(value=>value.split(';')[0]).join('; '),'x-csrf-token':login.json().csrfToken};
  const mobile=await app.inject({method:'POST',url:'/v1/acesso/entrar',payload:localCredentials});
  const bearer={authorization:'Bearer '+mobile.json().token};
  const change=(entidade,registroId,corpo,versaoBase=0)=>({id:randomUUID(),entidade,registroId,tipo:versaoBase?'ATUALIZACAO':'CRIACAO',corpo:JSON.stringify({unidadeId:localIds.unit,...corpo}),criadaEmMillis:Date.now(),versaoBase});
  const sync=async c=>(await app.inject({method:'POST',url:'/v1/sincronizacao/alteracoes',headers:bearer,payload:[c]})).json();
  const visit=randomUUID(),issue=randomUUID();
  assert.deepEqual((await sync(change('VISITA',visit,{roteiroId:'roteiro-rdc216',donoId:localIds.user,iniciadaEmMillis:Date.now()-1000,situacao:'EM_ANDAMENTO'}))).recusados,[]);
  assert.deepEqual((await sync(change('NAO_CONFORMIDADE',issue,{visitaId:visit,descricao:'Porta sem vedação',fechada:false,fechadaEmMillis:null}))).recusados,[]);
  const acao={acaoCorretiva:'Trocar a vedação',responsavel:'Rita Equipe',prazoIso:'2026-11-05',situacaoAcao:'EM_ANDAMENTO'};
  // Formato errado: o mesmo código do banco, e o grafo do T2 continua valendo.
  assert.equal((await sync(change('NAO_CONFORMIDADE',issue,{...acao,custoEstimadoCentavos:-1},1))).recusados[0]?.motivo,'ACAO_CORRETIVA_INVALIDA');
  assert.equal((await sync(change('NAO_CONFORMIDADE',issue,{...acao,como:'a'.repeat(1001)},1))).recusados[0]?.motivo,'ACAO_CORRETIVA_INVALIDA');
  assert.equal((await sync(change('NAO_CONFORMIDADE',issue,{situacaoAcao:'EM_VERIFICACAO',porQue:'Causa'},1))).recusados[0]?.motivo,'ACAO_TRANSICAO_INVALIDA');
  const portal=body=>app.inject({method:'POST',url:'/v1/portal/alteracao',headers:web,payload:body});
  const definida=await portal(change('NAO_CONFORMIDADE',issue,{...acao,porQue:'Borracha ressecada',onde:'Câmara 2',como:'Comprar e instalar',custoEstimadoCentavos:25000},1));
  assert.equal(definida.statusCode,200,definida.body);
  const dados=(await app.inject({url:'/v1/portal/snapshot',headers:web})).json().dados;
  const nc=dados.issues.find(row=>row._recordId===issue),plano=dados.actions.find(row=>row._recordId===issue);
  assert.deepEqual([nc._porQue,nc._onde,nc._como,nc._custoCentavos],['Borracha ressecada','Câmara 2','Comprar e instalar',25000]);
  assert.deepEqual([plano._porQue,plano._custoCentavos],['Borracha ressecada',25000]);

  // G15: orientação gravada pelo portal volta no snapshot; longa demais é recusada.
  const item={id:randomUUID(),ordem:1,bloco:'Câmaras',titulo:'Vedação da porta',texto:'Borracha íntegra.',referencia:'Feche a porta com uma folha de papel: ela não pode sair puxada.'};
  const modelo=itens=>({nome:'Câmaras com orientação',segmento:'RESTAURANTE',versao:1,substituiVersao:null,origemId:null,situacao:'rascunho',doSistema:false,itens});
  const semUnidade=(registroId,corpo)=>({id:randomUUID(),entidade:'ROTEIRO',registroId,tipo:'CRIACAO',corpo:JSON.stringify(corpo),criadaEmMillis:Date.now(),versaoBase:0});
  const recusa=await portal(semUnidade(randomUUID(),modelo([{...item,referencia:'a'.repeat(501)}])));
  assert.equal(recusa.statusCode,422);assert.equal(recusa.json().recusados[0].motivo,'ROTEIRO_INVALIDO');
  const id=randomUUID();
  assert.equal((await portal(semUnidade(id,modelo([item])))).statusCode,200);
  const roteiros=(await app.inject({url:'/v1/portal/snapshot',headers:web})).json().dados.roteiros;
  assert.equal(roteiros.find(r=>r.id===id).corpo.itens[0].referencia,item.referencia);
  assert.ok(roteiros.find(r=>r.id==='roteiro-rdc216').corpo.itens.every(i=>i.referencia===undefined));
});
