import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { buildLocalApp,localCredentials,localIds } from '../scripts/localhost-app.mjs';
import { startLocalTrial } from './local-trial.mjs';
import { trocarSenhaProvisoria } from './support/troca-de-senha.js';
import { convidarEAceitar } from './support/convite.js';

// Financeiro da consultoria (docs/varredura-concorrentes-2026-10-28.md, G13).
// 1) A conta da margem do portal (site/portal/financeiro.js) segue os casos de
//    core/src/test/resources/financeiro-casos.json, os mesmos do banco.
// 2) O servidor local, espelho de 20261030150000_financeiro_da_consultoria.sql:
//    cobrança sai do contrato, recebimento inteiro e em parte, despesas, custo
//    da hora, margem, versões, CSRF e acesso só da gestão.
const origin='http://localhost:4173';
async function setup(t){const app=await buildLocalApp();t.after(()=>app.close());await startLocalTrial(app);return app;}
async function login(app,credentials=localCredentials){
  const response=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:credentials});
  assert.equal(response.statusCode,200,response.body);
  return {origin,cookie:response.headers['set-cookie'].map(value=>value.split(';')[0]).join('; '),'x-csrf-token':response.json().csrfToken};
}
const salvar=(app,headers,tipo,id,versaoBase,dados)=>app.inject({method:'POST',url:`/v1/portal/gestao/${tipo}`,headers,payload:{id,versaoBase,dados}});
const ler=async(app,headers,meses=6)=>{const r=await app.inject({url:`/v1/portal/gestao/financeiro?meses=${meses}`,headers});assert.equal(r.statusCode,200,r.body);return r.json().financeiro;};
const hoje=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date());
const idDaCobranca=(contrato,mes)=>{const h=createHash('md5').update(`cobranca:${contrato}:${mes}`).digest('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;};
const casos=async()=>JSON.parse(await readFile(new URL('../../core/src/test/resources/financeiro-casos.json',import.meta.url),'utf8')).casos;
async function regrasDoPortal(){
  const codigo=await readFile(new URL('../../site/portal/financeiro.js',import.meta.url),'utf8');
  const janela={};
  runInNewContext(codigo,{window:janela,crypto:globalThis.crypto,Intl,Date,Number,String,Math,Object,Array,Set,Map,Promise,RegExp,JSON});
  return janela.BopraFinanceiro.regras;
}
async function clienteComContrato(app,headers,{nome='Rede Sabor',valor=350000,inicio='2025-01-01',fim=null}={}){
  const cliente=randomUUID(),contrato=randomUUID();
  assert.equal((await salvar(app,headers,'clientes',cliente,0,{nome})).statusCode,200);
  const k=await salvar(app,headers,'contratos',contrato,0,{clienteId:cliente,titulo:'Assessoria mensal',inicio,fim,valorMensalCentavos:valor,visitasPorMes:4,horasPorMes:12});
  assert.equal(k.statusCode,200,k.body);
  return {cliente,contrato};
}

test('margem do portal igual aos casos do banco',async()=>{
  const regras=await regrasDoPortal(),lista=await casos();
  assert.ok(lista.length>=5);
  for(const c of lista){
    assert.equal(regras.custoDasHoras(c.minutos,c.custoHoraCentavos),c.custoHorasCentavos,c.nome);
    assert.equal(regras.margem(c),c.margemCentavos,c.nome);
  }
  assert.equal(regras.paraCentavos('3.500,00'),350000);
  assert.equal(regras.paraCentavos('R$ 90,5'),9050);
  assert.equal(regras.paraCentavos(''),0);
  assert.ok(Number.isNaN(regras.paraCentavos('90.50')));
  assert.equal(regras.situacao({previstoCentavos:1000,recebidoCentavos:400}),'PARCIAL');
});

test('o servidor local calcula a margem como os casos: previsto − horas × custo − despesas',async t=>{
  const app=await setup(t),headers=await login(app),lista=await casos();
  const caso=lista.find(c=>c.nome==='contrato com visitas, horas e despesa');
  const {cliente}=await clienteComContrato(app,headers,{valor:caso.previstoCentavos});
  const sem=await ler(app,headers);
  assert.equal(sem.custoHoraCentavos,0);
  const ajuste=await app.inject({method:'POST',url:'/v1/portal/gestao/financeiro/ajustes',headers,payload:{versaoBase:0,dados:{custoHoraCentavos:caso.custoHoraCentavos}}});
  assert.equal(ajuste.statusCode,200,ajuste.body);assert.deepEqual(ajuste.json().ajustes,{custoHoraCentavos:caso.custoHoraCentavos,versao:1});
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/gestao/financeiro/ajustes',headers,payload:{versaoBase:0,dados:{custoHoraCentavos:1}}})).statusCode,409);
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/gestao/financeiro/ajustes',headers,payload:{versaoBase:1,dados:{custoHoraCentavos:12.5}}})).statusCode,400);
  assert.equal((await salvar(app,headers,'horas',randomUUID(),0,{clienteId:cliente,data:hoje(),minutos:caso.minutos,tipo:'documentacao'})).statusCode,200);
  assert.equal((await salvar(app,headers,'despesas',randomUUID(),0,{clienteId:cliente,data:hoje(),categoria:'LABORATORIO',valorCentavos:caso.despesasCentavos,descricao:'Análise de água'})).statusCode,200);
  const f=await ler(app,headers);
  const mes=hoje().slice(0,7),linha=f.porCliente.find(r=>r.clienteId===cliente&&r.mes===mes);
  assert.equal(f.meses.length,6);assert.equal(f.meses.at(-1),mes);
  assert.equal(linha.previstoCentavos,caso.previstoCentavos);
  assert.equal(linha.minutos,caso.minutos);
  assert.equal(linha.custoHorasCentavos,caso.custoHorasCentavos);
  assert.equal(linha.despesasCentavos,caso.despesasCentavos);
  assert.equal(linha.margemCentavos,caso.margemCentavos);
  assert.equal(linha.emAbertoCentavos,caso.previstoCentavos);
  assert.equal((await app.inject({url:'/v1/portal/gestao/financeiro?meses=13',headers})).statusCode,400);
});

test('cobrança sai do contrato; recebimento parcial, total, ajuste e desfazer',async t=>{
  const app=await setup(t),headers=await login(app);
  const {cliente,contrato}=await clienteComContrato(app,headers,{inicio:'2025-01-01'});
  const mes=hoje().slice(0,7),id=idDaCobranca(contrato,mes);
  let f=await ler(app,headers,3);
  const minhas=f.cobrancas.filter(c=>c.clienteId===cliente);
  assert.equal(minhas.length,3,'uma cobrança por mês do período');
  const doMes=minhas.find(c=>c.mes===mes);
  assert.deepEqual({id:doMes.id,situacao:doMes.situacao,versao:doMes.versao,origem:doMes.origem,previsto:doMes.previstoCentavos},{id,situacao:'PREVISTA',versao:0,origem:'CONTRATO',previsto:350000});
  // Recebimento em parte.
  const parcial=await salvar(app,headers,'cobrancas',id,0,{contratoId:contrato,mes,recebidoCentavos:150000,recebidoEm:hoje(),observacoes:'Primeira parcela'});
  assert.equal(parcial.statusCode,200,parcial.body);
  assert.equal(parcial.json().registro.situacao,'PARCIAL');assert.equal(parcial.json().registro.versao,1);
  assert.equal((await salvar(app,headers,'cobrancas',id,0,{contratoId:contrato,mes,recebidoCentavos:350000,recebidoEm:hoje()})).statusCode,409);
  const demais=await salvar(app,headers,'cobrancas',id,1,{recebidoCentavos:400000,recebidoEm:hoje()});
  assert.equal(demais.statusCode,400);assert.match(demais.json().erro,/passa do previsto/);
  assert.equal((await salvar(app,headers,'cobrancas',id,1,{recebidoCentavos:200000})).statusCode,200,'a data já registrada vale');
  // Ajuste do mês (reajuste) e o restante recebido.
  const total=await salvar(app,headers,'cobrancas',id,2,{previstoCentavos:380000,recebidoCentavos:380000,recebidoEm:hoje()});
  assert.equal(total.statusCode,200,total.body);
  assert.equal(total.json().registro.situacao,'RECEBIDA');assert.equal(total.json().registro.ajustada,true);
  f=await ler(app,headers,3);
  const linha=f.porCliente.find(r=>r.clienteId===cliente&&r.mes===mes);
  assert.deepEqual([linha.previstoCentavos,linha.recebidoCentavos,linha.emAbertoCentavos],[380000,380000,0]);
  // Recebimento sem data, data no futuro, mês fora do contrato e id que não é do contrato.
  const anterior=f.meses[0];
  assert.equal((await salvar(app,headers,'cobrancas',idDaCobranca(contrato,anterior),0,{contratoId:contrato,mes:anterior,recebidoCentavos:1000})).statusCode,400);
  assert.equal((await salvar(app,headers,'cobrancas',idDaCobranca(contrato,anterior),0,{contratoId:contrato,mes:anterior,recebidoCentavos:1000,recebidoEm:'2099-01-01'})).statusCode,400);
  const fora=await salvar(app,headers,'cobrancas',idDaCobranca(contrato,'2024-06'),0,{contratoId:contrato,mes:'2024-06',recebidoCentavos:1000,recebidoEm:hoje()});
  assert.equal(fora.statusCode,400);assert.match(fora.json().erro,/fora da vigência/);
  assert.equal((await salvar(app,headers,'cobrancas',randomUUID(),0,{contratoId:contrato,mes,recebidoCentavos:1000,recebidoEm:hoje()})).statusCode,400);
  assert.equal((await salvar(app,headers,'cobrancas',randomUUID(),0,{contratoId:contrato,mes:'2026-13'})).statusCode,400);
  // Desfazer volta a cobrança ao valor do contrato, prevista.
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/gestao/financeiro/excluir',headers,payload:{tipo:'cobranca',id,versaoBase:2}})).statusCode,409);
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/gestao/financeiro/excluir',headers,payload:{tipo:'cobranca',id,versaoBase:3}})).statusCode,200);
  const volta=(await ler(app,headers,3)).cobrancas.find(c=>c.id===id);
  assert.deepEqual([volta.situacao,volta.versao,volta.previstoCentavos],['PREVISTA',0,350000]);
});

test('cobrança avulsa e despesas por cliente ou gerais; cliente com lançamento não é excluído',async t=>{
  const app=await setup(t),headers=await login(app),cliente=randomUUID(),mes=hoje().slice(0,7);
  assert.equal((await salvar(app,headers,'clientes',cliente,0,{nome:'Hospital Norte',unidades:[localIds.unit]})).statusCode,200);
  assert.equal((await salvar(app,headers,'cobrancas',randomUUID(),0,{clienteId:cliente,mes,previstoCentavos:0})).statusCode,400);
  assert.equal((await salvar(app,headers,'cobrancas',randomUUID(),0,{clienteId:randomUUID(),mes,previstoCentavos:80000})).statusCode,400);
  const avulsa=await salvar(app,headers,'cobrancas',randomUUID(),0,{clienteId:cliente,mes,previstoCentavos:80000,observacoes:'Treinamento extra'});
  assert.equal(avulsa.statusCode,200,avulsa.body);assert.equal(avulsa.json().registro.origem,'MANUAL');
  const despesa=randomUUID();
  assert.equal((await salvar(app,headers,'despesas',despesa,0,{clienteId:cliente,data:hoje(),categoria:'DESLOCAMENTO',valorCentavos:6400,descricao:'Combustível'})).statusCode,200);
  const categoria=await salvar(app,headers,'despesas',randomUUID(),0,{data:hoje(),categoria:'viagem',valorCentavos:100});
  assert.equal(categoria.statusCode,400);assert.match(categoria.json().erro,/categoria/);
  assert.equal((await salvar(app,headers,'despesas',randomUUID(),0,{data:'2099-01-01',categoria:'OUTRO',valorCentavos:100})).statusCode,400);
  assert.equal((await salvar(app,headers,'despesas',randomUUID(),0,{data:hoje(),categoria:'OUTRO',valorCentavos:0})).statusCode,400);
  assert.equal((await salvar(app,headers,'despesas',randomUUID(),0,{data:hoje(),categoria:'OUTRO',valorCentavos:10.5})).statusCode,400);
  assert.equal((await salvar(app,headers,'despesas',randomUUID(),0,{clienteId:randomUUID(),data:hoje(),categoria:'OUTRO',valorCentavos:100})).statusCode,400);
  assert.equal((await salvar(app,headers,'despesas',randomUUID(),0,{clienteId:null,data:hoje(),categoria:'IMPOSTOS',valorCentavos:21000,descricao:'Simples Nacional'})).statusCode,200);
  assert.equal((await salvar(app,headers,'despesas',despesa,1,{clienteId:cliente,data:hoje(),categoria:'DESLOCAMENTO',valorCentavos:7000,descricao:'Combustível e pedágio'})).statusCode,200);
  assert.equal((await salvar(app,headers,'despesas',despesa,1,{clienteId:cliente,data:hoje(),categoria:'DESLOCAMENTO',valorCentavos:1})).statusCode,409);
  const f=await ler(app,headers);
  const linha=f.porCliente.find(r=>r.clienteId===cliente&&r.mes===mes);
  assert.deepEqual([linha.previstoCentavos,linha.despesasCentavos,linha.margemCentavos],[80000,7000,73000]);
  assert.deepEqual(f.despesasGerais,[{mes,despesasCentavos:21000}]);
  assert.equal(f.despesas.length,2);
  const excluirCliente=await app.inject({method:'POST',url:'/v1/portal/gestao/excluir',headers,payload:{tipo:'cliente',id:cliente,versaoBase:1}});
  assert.equal(excluirCliente.statusCode,400);assert.match(excluirCliente.json().erro,/inativo/);
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/gestao/financeiro/excluir',headers,payload:{tipo:'despesa',id:despesa,versaoBase:2}})).statusCode,200);
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/gestao/financeiro/excluir',headers,payload:{tipo:'despesa',id:despesa,versaoBase:2}})).statusCode,400);
});

test('só a gestão vê e grava o financeiro; sem CSRF nada muda',async t=>{
  const app=await setup(t),gestor=await login(app);
  const {cliente}=await clienteComContrato(app,gestor);
  const semCsrf={...gestor};delete semCsrf['x-csrf-token'];
  assert.equal((await salvar(app,semCsrf,'despesas',randomUUID(),0,{clienteId:cliente,data:hoje(),categoria:'OUTRO',valorCentavos:100})).statusCode,403);
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/gestao/financeiro/ajustes',headers:semCsrf,payload:{versaoBase:0,dados:{custoHoraCentavos:100}}})).statusCode,403);
  assert.equal((await ler(app,gestor)).despesas.length,0);
  const senha='Equipe-Financeiro!123';
  const criado=await convidarEAceitar(app,{headers:gestor,payload:{operacaoId:randomUUID(),nome:'Equipe',email:'equipe-fin@example.invalid',senha,perfil:'equipeCozinha',unidades:[{unidadeId:localIds.unit,modulos:['temperaturas']}]}});
  assert.equal(criado.statusCode,200,criado.body);
  await trocarSenhaProvisoria(app,{email:'equipe-fin@example.invalid',senha});
  const equipe=await login(app,{email:'equipe-fin@example.invalid',senha});
  const leitura=await app.inject({url:'/v1/portal/gestao/financeiro',headers:equipe});
  assert.equal(leitura.statusCode,403);assert.match(leitura.json().erro,/gestão/);
  assert.equal((await salvar(app,equipe,'despesas',randomUUID(),0,{data:hoje(),categoria:'OUTRO',valorCentavos:100})).statusCode,403);
  assert.equal((await salvar(app,equipe,'cobrancas',randomUUID(),0,{clienteId:cliente,mes:hoje().slice(0,7),previstoCentavos:100})).statusCode,403);
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/gestao/financeiro/ajustes',headers:equipe,payload:{versaoBase:0,dados:{custoHoraCentavos:100}}})).statusCode,403);
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/gestao/financeiro/excluir',headers:equipe,payload:{tipo:'despesa',id:randomUUID(),versaoBase:1}})).statusCode,403);
});
