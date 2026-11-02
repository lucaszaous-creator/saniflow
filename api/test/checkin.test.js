import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { buildLocalApp,localCredentials,localIds } from '../scripts/localhost-app.mjs';
import { startLocalTrial } from './local-trial.mjs';
import { frase,linkDoMapa,metros,pontoValido,checkInError,localizacaoDaVisita } from '../src/checkin.js';
import { trocarSenhaProvisoria } from './support/troca-de-senha.js';
import { convidarEAceitar } from './support/convite.js';

// Check-in e check-out da visita com localização (G7, docs/varredura-concorrentes-2026-10-28.md).
// 1) api/src/checkin.js segue os casos do núcleo (core/src/test/resources/checkin-casos.json).
// 2) O servidor local espelha o contrato do banco (20261030170000_checkin_e_rotinas.sql):
//    par completo e na faixa, check-in só da dona e imutável, check-out só no
//    encerramento; o portal recebe a frase e o link do mapa prontos.

const origin='http://localhost:4173',password='MembroLocal123!';
const casos=async()=>JSON.parse(await readFile(new URL('../../core/src/test/resources/checkin-casos.json',import.meta.url),'utf8'));
const change=(entidade,registroId,corpo,versaoBase=0,tipo=versaoBase?'ATUALIZACAO':'CRIACAO')=>({id:randomUUID(),entidade,registroId,tipo,corpo:JSON.stringify(corpo),criadaEmMillis:Date.now(),versaoBase});

test('frase, link do mapa e validação iguais aos do núcleo',async()=>{
  const c=await casos();
  assert.equal(c.frases.length,7);
  for(const caso of c.frases){
    assert.equal(frase(caso.rotulo,caso.hora,caso.ponto,caso.unidade?.latitude??null,caso.unidade?.longitude??null),caso.frase,caso.nome);
    assert.equal(caso.ponto?linkDoMapa(caso.ponto):null,caso.mapa,caso.nome);
  }
  for(const caso of c.metros)assert.equal(metros(caso.valor),caso.texto);
  for(const caso of c.pontos)assert.equal(pontoValido(caso.latitude,caso.longitude,caso.precisaoM),caso.valido,JSON.stringify(caso));
});

test('contrato dos pontos no corpo da visita',()=>{
  const dona='d',ponto={checkInLatitude:-23.5,checkInLongitude:-46.6,checkInPrecisaoM:15,checkInEmMillis:1_761_730_000_000};
  const aberta={donoId:dona,iniciadaEmMillis:1_761_730_000_000,situacao:'EM_ANDAMENTO'};
  assert.equal(checkInError({...aberta},null,dona),null,'sem localização é válido');
  assert.equal(checkInError({...aberta,...ponto},null,dona),null);
  assert.equal(checkInError({...aberta,...ponto,checkInPrecisaoM:null},null,dona),null,'precisão é opcional');
  assert.equal(checkInError({...aberta,...ponto,checkInLatitude:91},null,dona),'VISITA_INVALIDA');
  assert.equal(checkInError({...aberta,checkInLatitude:-23.5},null,dona),'VISITA_INVALIDA','par incompleto');
  assert.equal(checkInError({...aberta,...ponto,checkInEmMillis:'1761730000000'},null,dona),'VISITA_INVALIDA');
  assert.equal(checkInError({...aberta,...ponto},null,'outra'),'SEM_PERMISSAO','só a dona grava o check-in');
  assert.equal(checkInError({...aberta,...ponto,checkInLatitude:-23.6},{...aberta,...ponto},dona),'VISITA_CHECKIN_IMUTAVEL');
  assert.equal(checkInError({...aberta,...ponto},{...aberta,...ponto},'outra'),null,'outra pessoa pode mexer no resto sem tocar no ponto');
  const saida={checkOutLatitude:-23.5,checkOutLongitude:-46.6,checkOutPrecisaoM:12,checkOutEmMillis:1_761_740_000_000};
  assert.equal(checkInError({...aberta,...saida},aberta,dona),'VISITA_INVALIDA','check-out só no encerramento');
  assert.equal(checkInError({...aberta,...saida,encerradaEmMillis:1_761_740_000_000,situacao:'ENCERRADA'},aberta,dona),null);
  const linhas=localizacaoDaVisita({...aberta,...ponto,encerradaEmMillis:1_761_740_000_000},'America/Sao_Paulo');
  assert.match(linhas.checkIn.frase,/^Check-in \d\d:\d\d · ±15 m$/);
  assert.equal(linhas.checkIn.mapa,'https://www.openstreetmap.org/?mlat=-23.50000&mlon=-46.60000#map=18/-23.50000/-46.60000');
  assert.match(linhas.checkOut.frase,/^Check-out \d\d:\d\d · sem localização$/);assert.equal(linhas.checkOut.mapa,null);
  assert.equal(localizacaoDaVisita(aberta,'America/Sao_Paulo').checkOut,null,'visita aberta não tem check-out');
});

test('servidor local: check-in da dona aceito, imutável, check-out no encerramento e frase no portal',async t=>{
  const app=await buildLocalApp({globalRateLimitMax:1000});t.after(()=>app.close());
  await startLocalTrial(app);
  const login=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:localCredentials});
  const web={origin,cookie:login.headers['set-cookie'].map(v=>v.split(';')[0]).join('; '),'x-csrf-token':login.json().csrfToken};
  const mobile=await app.inject({method:'POST',url:'/v1/acesso/entrar',payload:localCredentials});
  const dona={authorization:'Bearer '+mobile.json().token};
  const membro=await convidarEAceitar(app,{headers:web,payload:{operacaoId:randomUUID(),nome:'Ana Visitas',email:'ana-checkin@example.invalid',senha:password,perfil:'nutricionista',unidades:[{unidadeId:localIds.unit,modulos:['visitas']}]}});
  assert.equal(membro.statusCode,200,membro.body);
  await trocarSenhaProvisoria(app,{email:'ana-checkin@example.invalid',senha:password});
  const outra={authorization:'Bearer '+(await app.inject({method:'POST',url:'/v1/acesso/entrar',payload:{email:'ana-checkin@example.invalid',senha:password}})).json().token};
  const sync=async(headers,changes)=>(await app.inject({method:'POST',url:'/v1/sincronizacao/alteracoes',headers,payload:changes})).json();
  const visita=randomUUID(),inicio=Date.now()-60_000;
  const base={unidadeId:localIds.unit,roteiroId:'roteiro-rdc216',donoId:localIds.user,iniciadaEmMillis:inicio,situacao:'EM_ANDAMENTO'};
  assert.deepEqual((await sync(dona,[change('VISITA',visita,base)])).recusados,[]);
  const ponto={checkInLatitude:-23.55052,checkInLongitude:-46.63331,checkInPrecisaoM:15,checkInEmMillis:inicio+2000};
  assert.equal((await sync(dona,[change('VISITA',visita,{...ponto,checkInLatitude:120},1)])).recusados[0].motivo,'VISITA_INVALIDA');
  assert.equal((await sync(outra,[change('VISITA',visita,ponto,1)])).recusados[0].motivo,'SEM_PERMISSAO');
  assert.deepEqual((await sync(dona,[change('VISITA',visita,{unidadeId:localIds.unit,...ponto},1)])).recusados,[]);
  assert.equal((await sync(dona,[change('VISITA',visita,{checkInLatitude:-23.6},2)])).recusados[0].motivo,'VISITA_CHECKIN_IMUTAVEL');
  const saida={checkOutLatitude:-23.55060,checkOutLongitude:-46.63340,checkOutPrecisaoM:9,checkOutEmMillis:Date.now()};
  assert.equal((await sync(dona,[change('VISITA',visita,saida,2)])).recusados[0].motivo,'VISITA_INVALIDA');
  const encerrada=await sync(dona,[change('VISITA',visita,{...base,...saida,situacao:'ENCERRADA',encerradaEmMillis:Date.now(),score:100},2)]);
  assert.deepEqual(encerrada.recusados,[],JSON.stringify(encerrada));
  const rotinas=(await app.inject({url:'/v1/portal/snapshot',headers:web})).json().dados.routines;
  const linha=rotinas.find(r=>r._recordId===visita)._localizacao;
  assert.match(linha.checkIn.frase,/^Check-in \d\d:\d\d · ±15 m$/);
  assert.equal(linha.checkIn.mapa,'https://www.openstreetmap.org/?mlat=-23.55052&mlon=-46.63331#map=18/-23.55052/-46.63331');
  assert.match(linha.checkOut.frase,/^Check-out \d\d:\d\d · ±9 m$/);
  // Visita aberta no portal, sem aparelho: sem localização, sem link.
  const semPonto=randomUUID();
  assert.deepEqual((await sync(dona,[change('VISITA',semPonto,base)])).recusados,[]);
  const sem=(await app.inject({url:'/v1/portal/snapshot',headers:web})).json().dados.routines.find(r=>r._recordId===semPonto)._localizacao;
  assert.match(sem.checkIn.frase,/^Check-in \d\d:\d\d · sem localização$/);assert.equal(sem.checkIn.mapa,null);assert.equal(sem.checkOut,null);
});

test('portal: a linha de check-in escapa o texto e abre o mapa em outra aba, sem script de terceiros',async()=>{
  const { runInNewContext }=await import('node:vm');
  const codigo=await readFile(new URL('../../site/portal/rotinas.js',import.meta.url),'utf8');
  const janela={};runInNewContext(codigo,{window:janela,crypto:{randomUUID},String,Number,Array,Object,Math,JSON});
  const {localizacao}=janela.BopraRotinas;
  assert.equal(localizacao({}),'');
  const html=localizacao({_localizacao:{checkIn:{frase:'Check-in 08:12 · ±15 m',mapa:'https://www.openstreetmap.org/?mlat=-23.55052&mlon=-46.63331#map=18/-23.55052/-46.63331'},checkOut:{frase:'Check-out 17:40 · sem localização <b>',mapa:null}}});
  assert.match(html,/Check-in 08:12 · ±15 m · <a class="inline-link" href="https:\/\/www\.openstreetmap\.org\/\?mlat=-23\.55052&amp;mlon=-46\.63331#map=18\/-23\.55052\/-46\.63331" target="_blank" rel="noopener noreferrer">Ver no mapa/);
  assert.match(html,/Check-out 17:40 · sem localização &lt;b&gt;<\/span>/);
  assert.doesNotMatch(html,/<script|<iframe/);
  assert.doesNotMatch(codigo,/<script|leaflet|maps\.google|googleapis/i,'nenhum mapa embutido de terceiros');
});
