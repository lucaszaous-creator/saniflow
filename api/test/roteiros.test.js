import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { buildLocalApp,localCredentials,localIds } from '../scripts/localhost-app.mjs';
import { startLocalTrial } from './local-trial.mjs';
import { roteiroDoSistema,roteiroContractError,roteiroChangeError,respostaError,itensExtrasValidos,vigentes,findItem,rdc216ItemUuid } from '../src/roteiros.js';
import { trocarSenhaProvisoria } from './support/troca-de-senha.js';
import { convidarEAceitar } from './support/convite.js';

// Modelos de visita (docs/contrato-modelos-de-visita.md). As mesmas regras estão
// no banco (migration 20261030000000_modelos_de_visita, conferida em
// ferramentas/testar-postgres-local.py); aqui ficam as regras puras e o caminho
// HTTP real pelo servidor local simulado.
const item=(ordem,extra={})=>({id:randomUUID(),ordem,bloco:'Câmaras',titulo:`Item ${ordem}`,texto:`Critério ${ordem}.`,...extra});
const modelo=(extra={})=>({nome:'Câmaras frias',segmento:'RESTAURANTE',versao:1,substituiVersao:null,origemId:null,situacao:'rascunho',doSistema:false,
  itens:[item(1),item(2,{tipo:'numero',faixa:{minimo:0,maximo:5,unidade:'°C'}}),item(3,{tipo:'texto'})],...extra});

test('modelo do sistema: RDC 216 com 48 itens, publicado e igual ao core',async()=>{
  const sistema=roteiroDoSistema();
  assert.equal(sistema.id,'roteiro-rdc216');assert.equal(sistema.doSistema,true);assert.equal(sistema.situacao,'publicado');
  assert.equal(sistema.itens.length,48);assert.equal(sistema.itens[0].id,'rdc216-01');assert.equal(sistema.itens[47].id,'rdc216-48');
  assert.equal(new Set(sistema.itens.map(entry=>entry.bloco)).size,12);
  // Fonte única na API, espelho do domínio: título, texto, gravidade e "não se aplica" iguais aos do Kotlin.
  const kotlin=await readFile(new URL('../../core/src/main/kotlin/br/com/saniflow/core/checklist/RoteiroRdc216.kt',import.meta.url),'utf8').catch(()=>null);
  if(!kotlin)return;
  const blocks=Object.fromEntries([...kotlin.matchAll(/private const val (B\d+) = "([^"]+)"/g)].map(match=>[match[1],match[2]]));
  const fromKotlin=[...kotlin.matchAll(/item\((\d+), (B\d+), "([^"]+)",\s*"([^"]+)"(?:,\s*Gravidade\.(\w+))?(?:,\s*permiteNaoSeAplica = (\w+))?\)/g)]
    .map(match=>({ordem:Number(match[1]),bloco:blocks[match[2]],titulo:match[3],texto:match[4],gravidadePadrao:match[5]||'MEDIA',permiteNaoSeAplica:match[6]!=='false'}));
  assert.deepEqual(sistema.itens.map(({ordem,bloco,titulo,texto,gravidadePadrao,permiteNaoSeAplica})=>({ordem,bloco,titulo,texto,gravidadePadrao,permiteNaoSeAplica})),fromKotlin);
});

test('contrato do modelo: campos, tipos de item, faixa, opções e ordem',()=>{
  const id=randomUUID();
  assert.equal(roteiroContractError(modelo(),id),null);
  assert.equal(roteiroContractError(modelo({nome:'ab'}),id),'ROTEIRO_INVALIDO');
  assert.equal(roteiroContractError(modelo({doSistema:true}),id),'ROTEIRO_INVALIDO');
  assert.equal(roteiroContractError(modelo({id:randomUUID()}),id),'ROTEIRO_INVALIDO');
  assert.equal(roteiroContractError(modelo({segmento:'restaurante'}),id),'ROTEIRO_INVALIDO');
  assert.equal(roteiroContractError(modelo({itens:[]}),id),'ROTEIRO_INVALIDO');
  assert.equal(roteiroContractError(modelo({itens:[item(1),item(3)]}),id),'ROTEIRO_INVALIDO');
  assert.equal(roteiroContractError(modelo({itens:[item(1,{id:'rdc216-01'})]}),id),'ROTEIRO_INVALIDO');
  assert.equal(roteiroContractError(modelo({itens:[item(1,{tipo:'numero'})]}),id),'ROTEIRO_INVALIDO');
  assert.equal(roteiroContractError(modelo({itens:[item(1,{tipo:'numero',faixa:{}})]}),id),'ROTEIRO_INVALIDO');
  assert.equal(roteiroContractError(modelo({itens:[item(1,{tipo:'numero',faixa:{minimo:6,maximo:5}})]}),id),'ROTEIRO_INVALIDO');
  assert.equal(roteiroContractError(modelo({itens:[item(1,{tipo:'numero',faixa:{maximo:5}})]}),id),null);
  assert.equal(roteiroContractError(modelo({itens:[item(1,{faixa:{minimo:0}})]}),id),'ROTEIRO_INVALIDO');
  assert.equal(roteiroContractError(modelo({itens:[item(1,{tipo:'multipla_escolha',opcoes:[{rotulo:'A',conforme:true}]})]}),id),'ROTEIRO_INVALIDO');
  assert.equal(roteiroContractError(modelo({itens:[item(1,{tipo:'multipla_escolha',opcoes:[{rotulo:'A',conforme:true},{rotulo:' A ',conforme:false}]})]}),id),'ROTEIRO_INVALIDO');
  assert.equal(roteiroContractError(modelo({itens:[item(1,{tipo:'multipla_escolha',opcoes:[{rotulo:'A',conforme:true},{rotulo:'B',conforme:false}]})]}),id),null);
  assert.equal(roteiroContractError(modelo({itens:[item(1,{tipo:'sim_nao',naoConformeQuando:'talvez'})]}),id),'ROTEIRO_INVALIDO');
  assert.equal(roteiroContractError(modelo({itens:[item(1,{naoConformeQuando:'sim'})]}),id),'ROTEIRO_INVALIDO');
  assert.equal(roteiroContractError(modelo({itens:[item(1,{tipo:'checkbox'})]}),id),'ROTEIRO_INVALIDO');
});

test('versões e situação: criação, rascunho livre, publicado imutável, arquivar e desarquivar',()=>{
  const v1=randomUUID(),anterior={...modelo({situacao:'publicado'}),id:v1},find=id=>id===v1?anterior:null;
  assert.equal(roteiroChangeError({type:'criacao',previous:null,merged:modelo(),findById:find}),null);
  assert.equal(roteiroChangeError({type:'criacao',previous:null,merged:modelo({situacao:'arquivado'}),findById:find}),'ROTEIRO_INVALIDO');
  assert.equal(roteiroChangeError({type:'criacao',previous:null,merged:modelo({substituiVersao:v1}),findById:find}),'ROTEIRO_VERSAO_INVALIDA');
  assert.equal(roteiroChangeError({type:'criacao',previous:null,merged:modelo({versao:2,substituiVersao:v1}),findById:find}),null);
  assert.equal(roteiroChangeError({type:'criacao',previous:null,merged:modelo({versao:3,substituiVersao:v1}),findById:find}),'ROTEIRO_VERSAO_INVALIDA');
  assert.equal(roteiroChangeError({type:'criacao',previous:null,merged:modelo({versao:2,substituiVersao:randomUUID()}),findById:find}),'ROTEIRO_VERSAO_INVALIDA');
  const rascunho=modelo();
  assert.equal(roteiroChangeError({type:'atualizacao',previous:rascunho,merged:{...rascunho,nome:'Outro nome',itens:[item(1)]},findById:find}),null);
  assert.equal(roteiroChangeError({type:'atualizacao',previous:rascunho,merged:{...rascunho,situacao:'publicado'},findById:find}),null);
  assert.equal(roteiroChangeError({type:'atualizacao',previous:rascunho,merged:{...rascunho,versao:2},findById:find}),'ROTEIRO_VERSAO_INVALIDA');
  assert.equal(roteiroChangeError({type:'exclusao',previous:rascunho,merged:rascunho,findById:find}),null);
  const publicado={...rascunho,situacao:'publicado'};
  assert.equal(roteiroChangeError({type:'atualizacao',previous:publicado,merged:{...publicado,nome:'Outro nome'},findById:find}),'ROTEIRO_PUBLICADO_IMUTAVEL');
  assert.equal(roteiroChangeError({type:'atualizacao',previous:publicado,merged:{...publicado,situacao:'rascunho'},findById:find}),'ROTEIRO_PUBLICADO_IMUTAVEL');
  assert.equal(roteiroChangeError({type:'exclusao',previous:publicado,merged:publicado,findById:find}),'ROTEIRO_PUBLICADO_IMUTAVEL');
  assert.equal(roteiroChangeError({type:'atualizacao',previous:publicado,merged:{...publicado,situacao:'arquivado'},findById:find}),null);
  // A ordem das chaves do JSON não conta, como no jsonb do banco.
  const reordenado=Object.fromEntries(Object.entries({...publicado,situacao:'arquivado'}).reverse());
  assert.equal(roteiroChangeError({type:'atualizacao',previous:publicado,merged:reordenado,findById:find}),null);
  const arquivado={...publicado,situacao:'arquivado'};
  assert.equal(roteiroChangeError({type:'atualizacao',previous:arquivado,merged:publicado,findById:find}),null);
  assert.equal(roteiroChangeError({type:'atualizacao',previous:arquivado,merged:{...arquivado,itens:[item(1)]},findById:find}),'ROTEIRO_PUBLICADO_IMUTAVEL');
  // Vigente: publicado e não substituído por outra versão publicada.
  const a={id:'a',situacao:'publicado'},b={id:'b',situacao:'publicado',substituiVersao:'a'},c={id:'c',situacao:'rascunho',substituiVersao:'b'},d={id:'d',situacao:'arquivado'};
  assert.deepEqual([...vigentes([a,b,c,d])],['b']);
});

test('resposta: coerência entre valor e resposta para cada tipo de item',()=>{
  const body=(resposta,valor=null,anexos=[])=>({resposta,valor,anexos});
  const conformidade={tipo:'conformidade'},simNao={tipo:'sim_nao',naoConformeQuando:'sim'},numero={tipo:'numero',faixa:{minimo:0,maximo:5}};
  const escolha={tipo:'multipla_escolha',opcoes:[{rotulo:'Funcionando',conforme:true},{rotulo:'Parado',conforme:false}]};
  assert.equal(respostaError(conformidade,body('CONFORME')),null);
  assert.equal(respostaError(conformidade,body('CONFORME','x')),'RESPOSTA_INCOERENTE');
  assert.equal(respostaError(conformidade,body('REGISTRADO')),'RESPOSTA_INCOERENTE');
  assert.equal(respostaError(conformidade,body('TALVEZ')),'RESPOSTA_INVALIDA');
  assert.equal(respostaError(simNao,body('NAO_CONFORME','sim')),null);
  assert.equal(respostaError(simNao,body('CONFORME','nao')),null);
  assert.equal(respostaError({tipo:'sim_nao'},body('NAO_CONFORME','nao')),null);
  assert.equal(respostaError(simNao,body('CONFORME','sim')),'RESPOSTA_INCOERENTE');
  assert.equal(respostaError(numero,body('CONFORME','4.5')),null);
  assert.equal(respostaError(numero,body('CONFORME','5')),null);
  assert.equal(respostaError(numero,body('NAO_CONFORME','5.1')),null);
  assert.equal(respostaError(numero,body('CONFORME','4,5')),'RESPOSTA_INCOERENTE');
  assert.equal(respostaError(escolha,body('NAO_CONFORME','Parado')),null);
  assert.equal(respostaError(escolha,body('CONFORME','Outro')),'RESPOSTA_INCOERENTE');
  assert.equal(respostaError({tipo:'texto'},body('REGISTRADO','Câmara limpa')),null);
  assert.equal(respostaError({tipo:'texto'},body('REGISTRADO','   ')),'RESPOSTA_INCOERENTE');
  assert.equal(respostaError({tipo:'foto'},body('REGISTRADO',null,[randomUUID()])),null);
  assert.equal(respostaError({tipo:'foto'},body('REGISTRADO')),'RESPOSTA_INCOERENTE');
  assert.equal(respostaError(numero,body('NAO_SE_APLICA')),null);
  assert.equal(respostaError({...numero,permiteNaoSeAplica:false},body('NAO_SE_APLICA')),'RESPOSTA_INCOERENTE');
  // Item desconhecido: só o formato é conferido.
  assert.equal(respostaError(null,body('REGISTRADO','qualquer')),null);
  // Itens extras: bloco "Itens extras", tipo conformidade ou texto, ordem contínua.
  const extra=(ordem,tipo='texto')=>({id:randomUUID(),ordem,bloco:'Itens extras',titulo:'Ralo',texto:'Ralo entupido.',tipo});
  assert.equal(itensExtrasValidos([extra(1),extra(2,'conformidade')]),true);
  assert.equal(itensExtrasValidos([extra(1,'numero')]),false);
  assert.equal(itensExtrasValidos([{...extra(1),bloco:'Outro'}]),false);
  assert.equal(itensExtrasValidos([extra(2)]),false);
  // O id rdc216-NN e o UUID estável do app apontam para o mesmo item.
  assert.equal(findItem(roteiroDoSistema().itens,rdc216ItemUuid(7))?.id,'rdc216-07');
});

const origin='http://localhost:4173';
async function setup(t){const app=await buildLocalApp();t.after(()=>app.close());await startLocalTrial(app);return app;}
async function webLogin(app,credentials=localCredentials){
  const response=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:credentials});
  assert.equal(response.statusCode,200,response.body);
  return {origin,cookie:response.headers['set-cookie'].map(value=>value.split(';')[0]).join('; '),'x-csrf-token':response.json().csrfToken};
}
const change=(entidade,registroId,corpo,versaoBase=0,tipo=versaoBase?'ATUALIZACAO':'CRIACAO')=>({id:randomUUID(),entidade,registroId,tipo,corpo:JSON.stringify(corpo),criadaEmMillis:Date.now(),versaoBase});

test('portal e app: modelo criado no portal, vigência, snapshots e respostas pelo tipo do item',async t=>{
  const app=await setup(t),web=await webLogin(app);
  const portal=body=>app.inject({method:'POST',url:'/v1/portal/alteracao',headers:web,payload:body});
  const id=randomUUID(),corpo=modelo();
  assert.equal((await portal(change('ROTEIRO',id,{...corpo,itens:[]}))).statusCode,422);
  assert.equal((await portal(change('ROTEIRO','roteiro-rdc216',corpo))).json().recusados[0].motivo,'ROTEIRO_PUBLICADO_IMUTAVEL');
  assert.equal((await portal(change('ROTEIRO',id,{...corpo,unidadeId:localIds.unit}))).statusCode,200);
  assert.equal((await portal(change('ROTEIRO',id,{situacao:'publicado'},1))).statusCode,200);
  const imutavel=await portal(change('ROTEIRO',id,{nome:'Outro nome'},2));
  assert.equal(imutavel.statusCode,422);assert.equal(imutavel.json().recusados[0].motivo,'ROTEIRO_PUBLICADO_IMUTAVEL');
  const v2=randomUUID();
  assert.equal((await portal(change('ROTEIRO',v2,{...corpo,versao:2,substituiVersao:id,situacao:'publicado'}))).statusCode,200);

  const dados=(await app.inject({url:'/v1/portal/snapshot',headers:web})).json().dados;
  assert.equal(dados.models,undefined);
  const byId=Object.fromEntries(dados.roteiros.map(row=>[row.id,row]));
  assert.equal(byId['roteiro-rdc216'].corpo.doSistema,true);assert.equal(byId['roteiro-rdc216'].vigente,true);
  assert.equal(byId[id].vigente,false);assert.equal(byId[v2].vigente,true);assert.equal(byId[id].versao,2);
  assert.equal(byId[id].corpo.unidadeId,undefined);assert.equal(byId[id].corpo.id,id);

  // App: roteiros fica no topo do snapshot, fora de `registros`, sempre com a RDC 216.
  const mobile=await app.inject({method:'POST',url:'/v1/acesso/entrar',payload:localCredentials});
  const bearer={authorization:'Bearer '+mobile.json().token};
  const snapshot=(await app.inject({url:'/v1/sincronizacao/snapshot',headers:bearer})).json();
  assert.equal(snapshot.registros.roteiro,undefined);
  assert.deepEqual(Object.keys(snapshot.roteiros[0]).sort(),['atualizadoEm','corpo','id','versao']);
  assert.equal(snapshot.roteiros[0].id,'roteiro-rdc216');assert.equal(snapshot.roteiros[0].corpo.itens.length,48);
  assert.ok(snapshot.roteiros.some(row=>row.id===v2&&row.versao===1&&row.corpo.substituiVersao===id));

  // Visita com o modelo, item extra e respostas pelo tipo; título vem do modelo da visita.
  const sync=async changes=>(await app.inject({method:'POST',url:'/v1/sincronizacao/alteracoes',headers:bearer,payload:changes})).json();
  const visit=randomUUID(),extra={id:randomUUID(),ordem:1,bloco:'Itens extras',titulo:'Ralo entupido',texto:'Ralo da área de lavagem.',tipo:'texto'};
  const base={unidadeId:localIds.unit,roteiroId:v2,roteiroVersao:2,donoId:localIds.user,iniciadaEmMillis:Date.now()-1000,situacao:'EM_ANDAMENTO'};
  assert.equal((await sync([change('VISITA',randomUUID(),{...base,itensExtras:[{...extra,tipo:'numero'}]})])).recusados[0].motivo,'VISITA_INVALIDA');
  assert.deepEqual((await sync([change('VISITA',visit,{...base,itensExtras:[extra]})])).recusados,[]);
  const answer=(itemId,resposta,valor)=>change('RESPOSTA_DE_VISITA',itemId,{unidadeId:localIds.unit,visitaId:visit,itemId,resposta,valor,anexos:[],respondidoEmMillis:Date.now()});
  const numerico=corpo.itens[1].id,texto=corpo.itens[2].id;
  assert.equal((await sync([answer(numerico,'CONFORME','9')])).recusados[0].motivo,'RESPOSTA_INCOERENTE');
  const accepted=await sync([answer(numerico,'NAO_CONFORME','9'),answer(texto,'REGISTRADO','Câmara limpa'),answer(extra.id,'REGISTRADO','Chamado aberto')]);
  assert.equal(accepted.aceitos.length,3,JSON.stringify(accepted));
  const routine=(await app.inject({url:'/v1/portal/snapshot',headers:web})).json().dados.routines.find(row=>row._recordId===visit);
  assert.equal(routine.name,'Câmaras frias');assert.equal(routine._roteiroVersao,2);
  assert.deepEqual(routine.answers.map(row=>[row.itemTitle,row.response,row.value,row.extra]),
    [['Item 2','Não conforme','9',false],['Item 3','Registrado','Câmara limpa',false],['Ralo entupido','Registrado','Chamado aberto',true]]);
});

test('portal: equipe da cozinha não grava modelo (403) e lê os modelos publicados',async t=>{
  const app=await setup(t),admin=await webLogin(app);
  const created=await convidarEAceitar(app,{headers:admin,payload:{operacaoId:randomUUID(),nome:'Rita Equipe',email:'rita@example.invalid',senha:'MembroLocal123!',perfil:'equipeCozinha',unidades:[{unidadeId:localIds.unit,modulos:['visitas']}]}});
  assert.equal(created.statusCode,200,created.body);
  await trocarSenhaProvisoria(app,{email:'rita@example.invalid',senha:'MembroLocal123!'});
  const cook=await webLogin(app,{email:'rita@example.invalid',senha:'MembroLocal123!'});
  const refused=await app.inject({method:'POST',url:'/v1/portal/alteracao',headers:cook,payload:change('ROTEIRO',randomUUID(),modelo())});
  assert.equal(refused.statusCode,403);assert.equal(refused.json().recusados[0].motivo,'PERFIL_SEM_PERMISSAO');
  const dados=(await app.inject({url:'/v1/portal/snapshot',headers:cook})).json().dados;
  assert.equal(dados.canManageTemplates,false);assert.equal(dados.roteiros[0].id,'roteiro-rdc216');
});

test('app: PDF do documento sobe com o token do profissional e passa pela mesma validação do portal',async t=>{
  const app=await setup(t),url='/v1/documentos/00000000-0000-0000-0000-000000000099/arquivo';
  const payload={conteudo:Buffer.from('%PDF-1.4\n%%EOF\n').toString('base64'),nome:'alvara.pdf'};
  assert.equal((await app.inject({method:'POST',url,payload})).statusCode,401);
  const mobile=await app.inject({method:'POST',url:'/v1/acesso/entrar',payload:localCredentials});
  const bearer={authorization:'Bearer '+mobile.json().token};
  assert.equal((await app.inject({method:'POST',url,headers:bearer,payload:{...payload,extra:true}})).statusCode,400);
  // Documento fora do acervo desta conta: nada é enviado ao armazenamento.
  assert.equal((await app.inject({method:'POST',url,headers:bearer,payload})).statusCode,404);
});
