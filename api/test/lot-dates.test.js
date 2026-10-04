import test from 'node:test';
import assert from 'node:assert/strict';
import {lotDate,projectLotDates,lotValidityOrigin} from '../src/lot-dates.js';

test('lot projection converts an instant using its captured zone and preserves its wire body',()=>{
  const body={reservaId:'fixture',codigo:'L-0310-01',manipuladoEmIso:'2026-10-04T02:30:00Z',venceEmIso:'2026-10-05T02:30:00Z'};
  const original=JSON.stringify(body);
  assert.deepEqual(projectLotDates(body,'America/Sao_Paulo',Date.parse('2026-10-04T02:45:00Z')),
    {prepared:'2026-10-03',expires:'2026-10-04',status:'Vence em 1 dia',timeZone:'America/Sao_Paulo',validityOrigin:'ORIGEM_INDISPONIVEL'});
  assert.equal(JSON.stringify(body),original);
  assert.equal(lotDate(body.manipuladoEmIso,'UTC'),'2026-10-04');
  assert.equal(lotDate('2026-10-04T00:30:00+03:00','America/Sao_Paulo'),'2026-10-03');
});

test('lot projection preserves literal dates and local timestamps in every zone',()=>{
  for(const zone of ['America/Sao_Paulo','Pacific/Kiritimati','Pacific/Honolulu']){
    assert.equal(lotDate('2026-10-03',zone),'2026-10-03');
    assert.equal(lotDate('2026-10-03T23:30:00',zone),'2026-10-03');
  }
});

test('lot projection rejects missing or invalid authoritative zone before reprinting',()=>{
  for(const zone of [null,undefined,'invalid/Zone',{},'x'.repeat(101)]){
    assert.throws(()=>projectLotDates({manipuladoEmIso:'2026-10-03',venceEmIso:'2026-10-04'},zone),{statusCode:503});
  }
});

test('manual and legacy lot dates expose unavailable rule origin without inventing a deadline',()=>{
  for(const regra of [undefined,{},null,{quantidade:3}]){
    const body={manipuladoEmIso:'2026-10-03',venceEmIso:'2026-10-07',regra,regraSugerida:false};
    const projected=projectLotDates(body,'America/Sao_Paulo',Date.parse('2026-10-03T12:00:00Z'));
    assert.equal(projected.validityOrigin,'ORIGEM_INDISPONIVEL');
    assert.equal(projected.expires,'2026-10-07');
    assert.equal(body.regra,regra);
  }
  const regra={quantidade:24,unidade:'HORAS',base:'MANIPULACAO',venceNoFimDoDia:false};
  assert.equal(lotValidityOrigin({regra,regraSugerida:false}),'REGRA_REGISTRADA');
  assert.equal(lotValidityOrigin({regra,regraSugerida:true}),'REGRA_SUGERIDA');
});
