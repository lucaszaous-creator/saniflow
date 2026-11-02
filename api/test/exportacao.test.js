import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { buildLocalApp,localCredentials,localIds } from '../scripts/localhost-app.mjs';
import { startLocalTrial } from './local-trial.mjs';
import { trocarSenhaProvisoria } from './support/troca-de-senha.js';
import { convidarEAceitar } from './support/convite.js';

// Exportação CSV de todos os registros (docs/plano-ondas-1-4.md, item 4).
// 1) As regras do arquivo no portal (site/portal/exportacao.js) seguem os
//    mesmos casos do núcleo Kotlin (core/src/test/resources/exportacao-csv-casos.json).
// 2) A rota dos resfriamentos devolve só o que o snapshot do portal devolveria.

async function regrasDoPortal(){
  const codigo=await readFile(new URL('../../site/portal/exportacao.js',import.meta.url),'utf8');
  const janela={};
  runInNewContext(codigo,{window:janela,Intl,TextEncoder,Blob,Uint8Array,Uint32Array,DataView,ArrayBuffer,Date,Number,String,Math,Object,Array,Set,Map,Promise,RegExp,JSON});
  return janela.BopraExportacao.regras;
}
const casos=async()=>JSON.parse(await readFile(new URL('../../core/src/test/resources/exportacao-csv-casos.json',import.meta.url),'utf8'));

test('célula, número, data e colunas iguais às do núcleo',async()=>{
  const regras=await regrasDoPortal(),c=await casos();
  assert.equal(c.celulas.length,15);
  for(const caso of c.celulas)assert.equal(regras.celula(caso.entrada),caso.saida,JSON.stringify(caso.entrada));
  for(const caso of c.numeros)assert.equal(regras.numero(caso.valor,caso.casas),caso.saida,`${caso.valor} com ${caso.casas} casas`);
  for(const caso of c.datas)assert.equal(regras.dataHoraDeMillis(caso.millis),caso.saida);
  assert.deepEqual(Object.keys(regras.COLUNAS),Object.keys(c.colunas));
  for(const [area,colunas] of Object.entries(c.colunas))assert.deepEqual([...regras.COLUNAS[area]],colunas,area);
  for(const coluna of regras.COLUNAS_DA_ACAO)assert.ok(regras.COLUNAS.naoConformidades.includes(coluna),coluna);
});

test('arquivo com BOM, ponto e vírgula, CRLF e proteção contra fórmula',async()=>{
  const regras=await regrasDoPortal();
  assert.equal(regras.arquivoCsv(['Registro','Leitura (°C)'],[['abc',regras.numero(-18.5)],[null,'=1']]),'﻿"Registro";"Leitura (°C)"\r\n"abc";"-18,5"\r\n"";"\'=1"\r\n');
  assert.equal(regras.numero(null),'');
  assert.equal(regras.dataDeIso('2026-03-05'),'05/03/2026');
});

test('período: últimos 30 dias inclui hoje; mês passado vai do dia 1 ao último dia',async()=>{
  const {periodo}=await regrasDoPortal();
  assert.deepEqual({...periodo('30','','','2026-10-28')},{de:'2026-09-29',ate:'2026-10-28'});
  assert.deepEqual({...periodo('7','','','2026-03-03')},{de:'2026-02-25',ate:'2026-03-03'});
  assert.deepEqual({...periodo('mes','','','2026-10-28')},{de:'2026-10-01',ate:'2026-10-28'});
  assert.deepEqual({...periodo('mes-passado','','','2026-03-15')},{de:'2026-02-01',ate:'2026-02-28'});
  assert.deepEqual({...periodo('datas','2026-01-02','2026-01-09','2026-10-28')},{de:'2026-01-02',ate:'2026-01-09'});
});

test('situação do resfriamento com os rótulos do núcleo',async()=>{
  const {situacaoDoResfriamento}=await regrasDoPortal(),h=3600000,inicio=1_000_000_000_000;
  assert.equal(situacaoDoResfriamento({startedAt:inicio,limitHours:2,concludedAt:inicio+h},inicio+3*h),'Concluído no prazo');
  assert.equal(situacaoDoResfriamento({startedAt:inicio,limitHours:2,concludedAt:inicio+3*h},inicio+4*h),'Concluído fora do prazo');
  assert.equal(situacaoDoResfriamento({startedAt:inicio,limitHours:2,concludedAt:null},inicio+h),'Resfriamento ativo');
  assert.equal(situacaoDoResfriamento({startedAt:inicio,limitHours:2,concludedAt:null},inicio+3*h),'Limite de tempo estourado');
});

test('o .zip do navegador abre com cada arquivo inteiro e o CRC certo',async()=>{
  const {zip,crc32}=await regrasDoPortal();
  const utf8=new TextEncoder(),csv=utf8.encode('﻿"Registro"\r\n"á"\r\n'),leia=utf8.encode('LEIA-ME');
  const bytes=new Uint8Array(await zip([{nome:'temperaturas.csv',bytes:csv},{nome:'LEIA-ME.txt',bytes:leia}],new Date(2026,9,28,14,30)).arrayBuffer());
  const view=new DataView(bytes.buffer),lidos={};
  let p=0;
  while(view.getUint32(p,true)===0x04034b50){
    const tamanho=view.getUint32(p+18,true),nome=new TextDecoder().decode(bytes.subarray(p+30,p+30+view.getUint16(p+26,true)));
    const inicio=p+30+view.getUint16(p+26,true)+view.getUint16(p+28,true),conteudo=bytes.subarray(inicio,inicio+tamanho);
    assert.equal(view.getUint32(p+14,true),crc32(conteudo),nome);
    lidos[nome]=new TextDecoder('utf-8',{ignoreBOM:true}).decode(conteudo);p=inicio+tamanho;
  }
  assert.deepEqual(Object.keys(lidos),['temperaturas.csv','LEIA-ME.txt']);
  assert.equal(lidos['temperaturas.csv'],'﻿"Registro"\r\n"á"\r\n');
  assert.equal(crc32(utf8.encode('123456789')),0xcbf43926);
  const fim=bytes.length-22;
  assert.equal(view.getUint32(fim,true),0x06054b50);
  assert.equal(view.getUint16(fim+10,true),2);
});

// ---- O que entra no arquivo: recorte de perfil, unidade e período ----
async function portal(){
  const codigo=await readFile(new URL('../../site/portal/exportacao.js',import.meta.url),'utf8');
  const janela={};
  runInNewContext(codigo,{window:janela,Intl,TextEncoder,Blob,Uint8Array,Uint32Array,DataView,ArrayBuffer,Date,Number,String,Math,Object,Array,Set,Map,Promise,RegExp,JSON});
  return janela.BopraExportacao;
}
const hoje=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const diasAtras=dias=>{const d=new Date(`${hoje}T12:00:00Z`);d.setUTCDate(d.getUTCDate()-dias);return d.toISOString().slice(0,10);};
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
function dadosDaConta(){
  return {units:[{id:A,name:'Cozinha A'},{id:B,name:'Cozinha B'}],
    temperatures:[
      {_recordId:'t1',_unitId:A,unit:'Cozinha A',equipment:'Câmara 1',_equipmentId:'e1',date:diasAtras(2),time:'08:10',value:-18.5,minimum:-22,maximum:-15,status:'Dentro da faixa',person:'Ana'},
      {_recordId:'t2',_unitId:B,unit:'Cozinha B',equipment:'Balcão',_equipmentId:'e2',date:diasAtras(1),time:'09:00',value:7.1,minimum:0,maximum:5,status:'Acompanhar',person:'=Bia',correction:'Porta ajustada',correctionBy:'Ana',correctionAt:Date.parse('2026-10-28T12:00:00Z')},
      {_recordId:'t3',_unitId:A,unit:'Cozinha A',equipment:'Câmara 1',_equipmentId:'e1',date:diasAtras(45),time:'10:00',value:3,status:'Dentro da faixa',person:'Ana'}],
    lots:[{_recordId:'l1',_unitId:A,id:'L-0101-01',product:'Arroz',unit:'Cozinha A',prepared:diasAtras(40),expires:diasAtras(35),owner:'Ana',status:'Baixado',_quantidade:12}],
    disposals:[{id:'l1',lot:'L-0101-01',product:'Arroz',unit:'Cozinha A',reason:'Descarte por vencimento',isLoss:true,quantity:2,measure:'kg',person:'Ana',notes:'',date:diasAtras(3),cost:12.5,_unitId:A}],
    routines:[],
    issues:[{_recordId:'n1',id:'n1',_unitId:A,unit:'Cozinha A',title:'Pia sem sabão',section:'Higiene',severity:'Alta',date:diasAtras(5),person:'Ana',due:diasAtras(1),status:'Em andamento',_actionText:'Repor sabão',_execution:'Reposto',_executionAt:Date.parse('2026-10-27T13:00:00Z'),_efficacy:'',_verification:'',_verificationAt:null,_visitId:'v1'}],
    actions:[],documents:[],appointments:[]};
}
function exportador(Bopra,{conta={id:'u1',canSeeCosts:true},podeVer=()=>true,unidades,dados=dadosDaConta()}={}){
  return Bopra.create({api:{loadCoolings:async()=>[]},dialog:null,toast(){},getAccount:()=>conta,getData:()=>dados,getUnits:()=>unidades??dados.units,getActiveUnit:()=>'all',
    podeVer,pessoa:()=>({name:'Ana'}),organizacao:()=>'Consultoria Teste'});
}
const linhasDoCsv=texto=>texto.replace(/^﻿/,'').trim().split('\r\n');

test('temperaturas: período e unidade filtram, número com vírgula, fórmula neutralizada',async()=>{
  const e=exportador(await portal());
  const todas=e.montar(['temperaturas'],{unidade:'all',de:diasAtras(29),ate:hoje},false);
  const linhas=linhasDoCsv(todas.planilhas[0].texto);
  assert.equal(linhas.length,3,'cabeçalho e as duas leituras dos últimos 30 dias');
  assert.match(linhas[1],/^"t1";"Cozinha A";"11111111-1111-4111-8111-111111111111";"Câmara 1";"e1";"\d{2}\/\d{2}\/\d{4} 08:10";"-18,5";"-22,0";"-15,0";"Dentro da faixa";"Ana"/);
  assert.match(linhas[2],/"Fora da faixa";"'=Bia";"Porta ajustada";"Ana";"28\/10\/2026 09:00"$/);
  assert.match(todas.nome,new RegExp(`^bopra-temperaturas-todas-as-unidades-${diasAtras(29)}-a-${hoje}\\.csv$`));
  const soB=e.montar(['temperaturas'],{unidade:B,de:diasAtras(29),ate:hoje},false);
  assert.equal(linhasDoCsv(soB.planilhas[0].texto).length,2);
  assert.match(soB.nome,/^bopra-temperaturas-cozinha-b-/);
  assert.throws(()=>e.montar(['temperaturas'],{unidade:A,de:diasAtras(200),ate:diasAtras(100)},false),/Nenhum registro de temperaturas/);
});

test('lote entra pela data da baixa; custo só para quem vê custo; NC sem ação para quem não vê o plano',async()=>{
  const Bopra=await portal();
  const gestor=exportador(Bopra);
  const lotes=linhasDoCsv(gestor.montar(['lotes'],{unidade:'all',de:diasAtras(29),ate:hoje},false).planilhas[0].texto);
  assert.equal(lotes.length,2,'preparado há 40 dias, baixado há 3: entra');
  assert.ok(lotes[0].endsWith('"Custo registrado (R$)"'));
  assert.ok(lotes[1].includes('"Descarte por vencimento";"Sim";"2,00";"kg"'));
  assert.ok(lotes[1].endsWith('"12,50"'));
  const cliente=exportador(Bopra,{conta:{id:'c1',canSeeCosts:false},podeVer:tela=>tela!=='actions'&&tela!=='agenda'});
  assert.ok(!cliente.areas().includes('agenda'));
  assert.ok(!linhasDoCsv(cliente.montar(['lotes'],{unidade:'all',de:diasAtras(29),ate:hoje},false).planilhas[0].texto)[0].includes('Custo'));
  const nc=linhasDoCsv(cliente.montar(['naoConformidades'],{unidade:'all',de:diasAtras(29),ate:hoje},false).planilhas[0].texto);
  assert.equal(nc[0],'"Registro";"Unidade";"Id da unidade";"Descrição";"Seção";"Gravidade";"Aberta em";"Responsável";"Prazo";"Situação";"Visita de origem"');
  const ncGestor=linhasDoCsv(gestor.montar(['naoConformidades'],{unidade:'all',de:diasAtras(29),ate:hoje},false).planilhas[0].texto);
  assert.ok(ncGestor[1].includes('"Repor sabão";"Reposto";"27/10/2026 10:00"'));
});

test('tudo do período sai em .zip com LEIA-ME e uma planilha por área visível',async()=>{
  const e=exportador(await portal());
  const {nome,blob}=e.montar(e.areas(),{unidade:'all',de:diasAtras(29),ate:hoje},true);
  assert.match(nome,/^bopra-registros-todas-as-unidades-.*\.zip$/);
  const texto=new TextDecoder().decode(new Uint8Array(await blob.arrayBuffer()));
  for(const arquivo of ['temperaturas.csv','resfriamentos.csv','lotes-e-baixas.csv','visitas.csv','nao-conformidades.csv','documentos.csv','agenda.csv','LEIA-ME.txt'])assert.ok(texto.includes(arquivo),arquivo);
  assert.ok(texto.includes('- temperaturas.csv: Temperaturas, 2 registros'));
  assert.ok(texto.includes('Organização: Consultoria Teste'));
  assert.ok(!texto.includes('DADOS ILUSTRATIVOS'));
});

test('na demonstração, perfil de uma unidade só exporta a própria unidade e o arquivo avisa que é ilustrativo',async()=>{
  const dados={...dadosDaConta(),units:[{id:'CC',name:'Cozinha Central'},{id:'RS',name:'Restaurante Sabor'}],
    temperatures:[{time:'09:20',equipment:'Câmara fria 01',unit:'Cozinha Central',value:3.2,person:'Ana',status:'Dentro da faixa'},{time:'Ontem · 15:05',equipment:'Balcão',unit:'Restaurante Sabor',value:7.1,person:'Marina',status:'Acompanhar'}]};
  const e=exportador(await portal(),{conta:null,dados,unidades:[{id:'RS',name:'Restaurante Sabor'}]});
  const {nome,planilhas}=e.montar(['temperaturas'],{unidade:'all',de:'',ate:''},false);
  const linhas=linhasDoCsv(planilhas[0].texto);
  assert.equal(linhas.length,2,'só a unidade do perfil');
  assert.ok(linhas[1].includes('"Restaurante Sabor";"RS";"Balcão"'));
  assert.equal(nome,'bopra-demonstracao-temperaturas-todas-as-unidades.csv');
  await e.carregarResfriamentos();
  const pacote=e.montar(e.areas(),{unidade:'all',de:'',ate:''},true);
  const texto=new TextDecoder().decode(new Uint8Array(await pacote.blob.arrayBuffer()));
  assert.ok(texto.includes('DADOS ILUSTRATIVOS DA DEMONSTRAÇÃO'));
  assert.ok(texto.includes('Molho bechamel'),'resfriamento de exemplo da unidade do perfil');
  assert.ok(!texto.includes('Arroz cozido'),'resfriamento de exemplo de outra unidade fica de fora');
});

// ---- Rota dos resfriamentos ----
const origin='http://localhost:4173';
async function setup(t){const app=await buildLocalApp();t.after(()=>app.close());await startLocalTrial(app);return app;}
async function login(app,credentials=localCredentials){
  const response=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:credentials});
  assert.equal(response.statusCode,200,response.body);
  return {origin,cookie:response.headers['set-cookie'].map(value=>value.split(';')[0]).join('; '),'x-csrf-token':response.json().csrfToken};
}
async function registrarResfriamento(app){
  const sessao=(await app.inject({method:'POST',url:'/v1/acesso/entrar',payload:localCredentials})).json();
  const agora=Date.now(),registroId=randomUUID();
  const corpo={unidadeId:localIds.unit,nomeDoProduto:'Arroz cozido',codigoDoLote:'L-2810-01',iniciadoEmMillis:agora-2*3600000,temperaturaInicial:68,temperaturaAlvo:10,limiteEmHoras:2,
    leituras:[{emMillis:agora-3600000,temperatura:9.5},{emMillis:agora-90*60000,temperatura:31.2}],concluidoEmMillis:agora-3600000,autorId:'qualquer',autorNome:'qualquer'};
  const change={id:randomUUID(),entidade:'RESFRIAMENTO',registroId,tipo:'CRIACAO',corpo:JSON.stringify(corpo),criadaEmMillis:agora,versaoBase:0};
  const salvo=await app.inject({method:'POST',url:'/v1/sincronizacao/alteracoes',headers:{authorization:'Bearer '+sessao.token},payload:[change]});
  assert.equal(salvo.statusCode,200,salvo.body);
  assert.deepEqual(salvo.json().aceitos,[change.id],salvo.body);
  return registroId;
}

test('a gestão recebe os resfriamentos das unidades autorizadas, com as leituras em ordem',async t=>{
  const app=await setup(t),headers=await login(app),id=await registrarResfriamento(app);
  const response=await app.inject({url:'/v1/portal/resfriamentos',headers});
  assert.equal(response.statusCode,200,response.body);
  assert.equal(response.headers['cache-control'],'no-store');
  const [r]=response.json().resfriamentos;
  assert.equal(r.id,id);
  assert.equal(r.unitId,localIds.unit);
  assert.equal(r.product,'Arroz cozido');
  assert.equal(r.lotCode,'L-2810-01');
  assert.equal(r.initial,68);assert.equal(r.target,10);assert.equal(r.limitHours,2);
  assert.deepEqual(r.readings.map(l=>l.temperature),[31.2,9.5]);
  assert.notEqual(r.person,'qualquer','a autoria vem da sessão (T4), não do corpo');
});

test('sem sessão é recusado; quem não tem o módulo de temperaturas não recebe resfriamento',async t=>{
  const app=await setup(t),gestor=await login(app);
  await registrarResfriamento(app);
  assert.equal((await app.inject({url:'/v1/portal/resfriamentos',headers:{origin}})).statusCode,401);
  const senha='Exportacao-Teste!123';
  const criado=await convidarEAceitar(app,{headers:gestor,payload:{operacaoId:randomUUID(),nome:'Equipe validades',email:'validades@example.invalid',senha,perfil:'equipeCozinha',unidades:[{unidadeId:localIds.unit,modulos:['validades']}]}});
  assert.equal(criado.statusCode,200,criado.body);
  await trocarSenhaProvisoria(app,{email:'validades@example.invalid',senha});
  const equipe=await login(app,{email:'validades@example.invalid',senha});
  const response=await app.inject({url:'/v1/portal/resfriamentos',headers:equipe});
  assert.equal(response.statusCode,200,response.body);
  assert.deepEqual(response.json().resfriamentos,[]);
});
