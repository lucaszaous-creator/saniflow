import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildLocalApp,localCredentials,localIds } from '../scripts/localhost-app.mjs';
import { startLocalTrial } from './local-trial.mjs';

// Conta local com teste de assinatura ativo, como em localhost.test.js.
export async function contaLocal(){
  const app=await buildLocalApp({globalRateLimitMax:1000});
  await startLocalTrial(app);
  const origin='http://localhost:4173';
  const login=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:localCredentials});
  assert.equal(login.statusCode,200,login.body);
  const headers={origin,cookie:login.headers['set-cookie'].map(row=>row.split(';')[0]).join('; '),'x-csrf-token':login.json().csrfToken};
  const enviar=async change=>(await app.inject({method:'POST',url:'/v1/portal/alteracao',headers,payload:{id:randomUUID(),criadaEmMillis:Date.now(),...change}})).json();
  const snapshot=async()=>(await app.inject({url:'/v1/portal/snapshot',headers})).json().dados;
  // Lote do produto semeado (Arroz cozido), com código da faixa reservada.
  async function novoLote(dia,extra={}){
    const faixa=await app.inject({method:'POST',url:'/v1/portal/lotes/faixa',headers,payload:{unidadeId:localIds.unit,deviceId:randomUUID(),data:dia,requestId:randomUUID()}});
    assert.equal(faixa.statusCode,200,faixa.body);
    const {reservaId,inicio}=faixa.json(),id=randomUUID();
    const corpo={id,unidadeId:localIds.unit,produtoId:'00000000-0000-0000-0000-000000000020',nomeDoProduto:'Arroz cozido',
      codigo:`L-${dia.slice(8,10)}${dia.slice(5,7)}-${String(inicio).padStart(2,'0')}`,reservaId,manipuladoEmIso:`${dia}T14:20`,venceEmIso:`${dia}T23:59`,
      conservacao:'RESFRIADO',regra:{},regraSugerida:false,quantidade:4,unidadeDeMedida:'QUILO',autorId:localIds.user,autorNome:'x',criadoEmMillis:Date.now(),etiquetasImpressas:0,...extra};
    const r=await enviar({entidade:'lote',registroId:id,tipo:'criacao',corpo:JSON.stringify(corpo),versaoBase:0});
    assert.equal(r.aceitos?.length,1,JSON.stringify(r));
    return {id,codigo:corpo.codigo};
  }
  return {app,headers,enviar,snapshot,novoLote};
}

