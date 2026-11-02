import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { buildLocalApp,localCredentials,localIds } from '../scripts/localhost-app.mjs';
import { startLocalTrial } from './local-trial.mjs';
import * as api from '../src/alergenos.js';
import { trocarSenhaProvisoria } from './support/troca-de-senha.js';
import { convidarEAceitar } from './support/convite.js';

// Alérgenos para o salão (docs/varredura-concorrentes-2026-10-28.md, G11).
// 1) A regra da API (src/alergenos.js) e a do portal (site/portal/alergenos.js)
//    seguem os casos do núcleo (core/src/test/resources/alergenos-casos.json).
// 2) Link público: só a gestão cria e revoga; a leitura pública não pede sessão,
//    não devolve id nem dado de pessoa, link revogado ou desconhecido dá 404
//    igual, e o limite por IP é estrito.

const origin='http://localhost:4173';
const casos=async()=>JSON.parse(await readFile(new URL('../../core/src/test/resources/alergenos-casos.json',import.meta.url),'utf8')).casos;
async function regrasDoPortal(){
  const codigo=await readFile(new URL('../../site/portal/alergenos.js',import.meta.url),'utf8');
  const janela={};
  runInNewContext(codigo,{window:janela,Intl,Date,Number,String,Math,Object,Array,Set,Map,Promise,RegExp,JSON});
  return janela.BopraAlergenos.regras;
}
const simples=valor=>JSON.parse(JSON.stringify(valor));

for(const [lado,carregar] of [['API',async()=>api],['portal',regrasDoPortal]]){
  test(`matriz de alérgenos do ${lado} igual à do núcleo`,async()=>{
    const regras=await carregar(),lista=await casos();
    assert.equal(lista.length,5);
    for(const caso of lista){
      const m=regras.montar(caso.fichas,caso.insumos);
      assert.deepEqual(simples(m.linhas),caso.linhas,caso.nome);
      assert.deepEqual(simples(m.grupos),[...simples(regras.GRUPOS),...caso.extras],caso.nome);
      assert.deepEqual(simples(m.gruposComOcorrencia),caso.gruposComOcorrencia,caso.nome);
      for(const f of caso.filtros)assert.deepEqual(simples(regras.sem(m,f.sem).map(l=>l.nome)),f.nomes,`${caso.nome} · sem ${f.sem}`);
    }
    assert.equal(regras.GRUPOS.length,23);
    assert.equal(regras.GRUPOS[0].codigo,'GLUTEN');
  });
}

test('página pública leva só nomes e marcas',()=>{
  const r=api.paginaPublica({unidade:'Restaurante Centro',atualizadoEmMillis:1761700000000,
    fichas:[{id:randomUUID(),nome:'Pão de queijo',versao:2,substituiVersao:null,arquivada:false,insumoIds:['a','b']}],
    insumos:[{id:'a',alergenicos:['LEITE'],podeConter:[]},{id:'b',alergenicos:['OVOS'],podeConter:['SOJA']}]});
  assert.deepEqual(r.preparacoes,[{nome:'Pão de queijo',contem:['OVOS','LEITE'],podeConter:['SOJA'],incompleta:false}]);
  assert.equal(r.grupos.find(g=>g.codigo==='LEITE').presente,true);
  assert.equal(r.grupos.find(g=>g.codigo==='PEIXES').presente,false);
  assert.doesNotMatch(JSON.stringify(r),/[0-9a-f]{8}-[0-9a-f]{4}-/);
});

// ---- Fluxo no servidor local ----
async function setup(t){const app=await buildLocalApp();t.after(()=>app.close());await startLocalTrial(app);return app;}
async function login(app,credentials=localCredentials){
  const response=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:credentials});
  assert.equal(response.statusCode,200,response.body);
  return {origin,cookie:response.headers['set-cookie'].map(value=>value.split(';')[0]).join('; '),'x-csrf-token':response.json().csrfToken};
}
async function gravar(app,headers,entidade,corpo){
  const r=await app.inject({method:'POST',url:'/v1/portal/alteracao',headers,payload:{id:randomUUID(),entidade,registroId:corpo.id,tipo:'criacao',
    corpo:JSON.stringify({unidadeId:localIds.unit,...corpo}),criadaEmMillis:Date.now(),versaoBase:0}});
  assert.equal(r.statusCode,200,r.body);
}
const criar=(app,headers,payload)=>app.inject({method:'POST',url:'/v1/portal/alergenos/links',headers,payload});
const ler=token=>({method:'GET',url:`/v1/publico/alergenos/${token}`,headers:{}});

test('a gestão cria o link; a leitura pública funciona sem sessão e não leva id nem pessoa',async t=>{
  const app=await setup(t),gestor=await login(app);
  const farinha=randomUUID(),leite=randomUUID(),tomate=randomUUID(),pao=randomUUID(),molho=randomUUID();
  await gravar(app,gestor,'insumo',{id:farinha,nome:'Farinha de trigo',alergenicos:['TRIGO'],podeConter:['SOJA']});
  await gravar(app,gestor,'insumo',{id:leite,nome:'Leite integral',alergenicos:['LEITE'],podeConter:[]});
  await gravar(app,gestor,'insumo',{id:tomate,nome:'Tomate',alergenicos:[],podeConter:[]});
  await gravar(app,gestor,'ficha_tecnica',{id:pao,nome:'Pão de leite',versao:1,porcoes:10,ingredientes:[{insumoId:farinha,nome:'Farinha',quantidade:1,unidade:'QUILO'},{insumoId:leite,nome:'Leite',quantidade:1,unidade:'LITRO'}]});
  await gravar(app,gestor,'ficha_tecnica',{id:molho,nome:'Molho de tomate',versao:1,porcoes:10,ingredientes:[{insumoId:tomate,nome:'Tomate',quantidade:2,unidade:'QUILO'}]});

  const id=randomUUID();
  const criado=await criar(app,gestor,{id,unidadeId:localIds.unit,nomePublico:'Restaurante Sabor · Centro'});
  assert.equal(criado.statusCode,200,criado.body);
  const {link,token}=criado.json();
  assert.match(token,/^[A-Za-z0-9_-]{43}$/);
  assert.equal(link.nomePublico,'Restaurante Sabor · Centro');
  assert.equal(link.token,undefined);
  // A lista da gestão nunca devolve o segredo.
  const lista=await app.inject({url:'/v1/portal/alergenos/links',headers:gestor});
  assert.equal(lista.statusCode,200,lista.body);
  assert.deepEqual(lista.json().links.map(l=>l.id),[id]);
  assert.doesNotMatch(lista.body,new RegExp(token));

  const publica=await app.inject(ler(token));
  assert.equal(publica.statusCode,200,publica.body);
  assert.equal(publica.headers['cache-control'],'no-store');
  assert.equal(publica.headers['referrer-policy'],'no-referrer');
  assert.equal(publica.headers['x-ratelimit-limit'],'30');
  const corpo=publica.json();
  assert.equal(corpo.unidade,'Restaurante Sabor · Centro');
  assert.ok(corpo.atualizadoEmMillis>0);
  assert.deepEqual(corpo.preparacoes,[
    {nome:'Molho de tomate',contem:[],podeConter:[],incompleta:false},
    {nome:'Pão de leite',contem:['GLUTEN','TRIGO','LEITE'],podeConter:['SOJA'],incompleta:false}
  ]);
  // Nenhum id (de registro, unidade ou organização), e-mail, nome de pessoa ou custo.
  const texto=publica.body;
  for(const proibido of [farinha,leite,pao,molho,localIds.unit,localIds.organization,localIds.user,localCredentials.email,'Responsável técnica','insumoIds','precoCentavos'])
    assert.ok(!texto.includes(proibido),`a página pública não pode levar ${proibido}`);
  assert.doesNotMatch(texto,/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-/i);
  assert.deepEqual(Object.keys(corpo).sort(),['atualizadoEmMillis','grupos','preparacoes','unidade']);

  // Ficha nova versão: a próxima leitura já mostra a versão vigente (nada fica em cache).
  await gravar(app,gestor,'ficha_tecnica',{id:randomUUID(),nome:'Pão de leite',versao:2,substituiVersao:pao,porcoes:10,ingredientes:[{insumoId:farinha,nome:'Farinha',quantidade:1,unidade:'QUILO'}]});
  const depois=(await app.inject(ler(token))).json();
  assert.deepEqual(depois.preparacoes.find(p=>p.nome==='Pão de leite').contem,['GLUTEN','TRIGO']);
});

test('link revogado, substituído, desconhecido ou malformado dá o mesmo 404',async t=>{
  const app=await setup(t),gestor=await login(app);
  const primeiro=await criar(app,gestor,{id:randomUUID(),unidadeId:localIds.unit});
  assert.equal(primeiro.statusCode,200,primeiro.body);
  assert.equal(primeiro.json().link.nomePublico,'Cozinha local de teste');
  const t1=primeiro.json().token;
  assert.equal((await app.inject(ler(t1))).statusCode,200);
  // Gerar outro link para a mesma unidade derruba o anterior.
  const segundo=await criar(app,gestor,{id:randomUUID(),unidadeId:localIds.unit});
  const t2=segundo.json().token;
  const antigo=await app.inject(ler(t1));
  assert.equal(antigo.statusCode,404);
  assert.equal((await app.inject(ler(t2))).statusCode,200);
  // Repetir o mesmo pedido não cria um segundo link.
  assert.equal((await criar(app,gestor,{id:segundo.json().link.id,unidadeId:localIds.unit})).statusCode,409);
  // Revogar: o QR para de funcionar na hora.
  const revogado=await app.inject({method:'POST',url:'/v1/portal/alergenos/links/revogar',headers:gestor,payload:{id:segundo.json().link.id}});
  assert.equal(revogado.statusCode,200,revogado.body);
  const depois=await app.inject(ler(t2));
  assert.equal(depois.statusCode,404);
  assert.deepEqual((await app.inject({url:'/v1/portal/alergenos/links',headers:gestor})).json().links,[]);
  const desconhecido=await app.inject(ler('A'.repeat(43)));
  const malformado=await app.inject(ler('curto'));
  for(const r of [antigo,depois,desconhecido,malformado])assert.equal(r.body,depois.body);
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/alergenos/links/revogar',headers:gestor,payload:{id:segundo.json().link.id}})).statusCode,400);
  // Unidade de fora e nome com caractere de controle.
  assert.equal((await criar(app,gestor,{id:randomUUID(),unidadeId:randomUUID()})).statusCode,400);
  assert.equal((await criar(app,gestor,{id:randomUUID(),unidadeId:localIds.unit,nomePublico:'Sala\u0007'})).statusCode,400);
});

test('quem não é da gestão não cria, não lista e não revoga; mutação pede CSRF',async t=>{
  const app=await setup(t),gestor=await login(app);
  const senha='Alergenos-Equipe!123',email='equipe-alergenos@example.invalid';
  const membro=await convidarEAceitar(app,{headers:gestor,payload:{operacaoId:randomUUID(),nome:'Caio Cozinha',email,senha,perfil:'equipeCozinha',unidades:[{unidadeId:localIds.unit,modulos:['fichas']}]}});
  assert.equal(membro.statusCode,200,membro.body);
  await trocarSenhaProvisoria(app,{email,senha});
  const equipe=await login(app,{email,senha});
  assert.equal((await criar(app,equipe,{id:randomUUID(),unidadeId:localIds.unit})).statusCode,403);
  assert.equal((await app.inject({url:'/v1/portal/alergenos/links',headers:equipe})).statusCode,403);
  const link=(await criar(app,gestor,{id:randomUUID(),unidadeId:localIds.unit})).json().link;
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/alergenos/links/revogar',headers:equipe,payload:{id:link.id}})).statusCode,403);
  const semCsrf={...gestor};delete semCsrf['x-csrf-token'];
  assert.equal((await criar(app,semCsrf,{id:randomUUID(),unidadeId:localIds.unit})).statusCode,403);
  // Sem sessão nenhuma, a gestão também não abre.
  assert.equal((await app.inject({url:'/v1/portal/alergenos/links',headers:{origin}})).statusCode,401);
});

test('leitura pública tem limite estrito por IP',async t=>{
  const app=await setup(t);
  let ultima;
  for(let i=0;i<31;i++)ultima=await app.inject(ler('B'.repeat(43)));
  assert.equal(ultima.statusCode,429);
});
