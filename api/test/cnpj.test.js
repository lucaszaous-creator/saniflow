import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cnpjValido } from '../src/cnpj.js';
import { buildLocalApp, localCredentials, localIds } from '../scripts/localhost-app.mjs';
import { startLocalTrial } from './local-trial.mjs';

test('CNPJ confere os dois dígitos verificadores', () => {
  for (const valido of ['11222333000181', '11444777000161', '04252011000110', '33000167000101']) assert.equal(cnpjValido(valido), true, valido);
  for (const invalido of ['11222333000180', '11222333000191', '11444777000162', '00000000000000', '11111111111111', '1122233300018', '112223330001810', '11.222.333/0001-81', '', null])
    assert.equal(cnpjValido(invalido), false, String(invalido));
});

test('unidade: CNPJ com dígito errado é recusado; o válido é aceito; o já gravado sem mudança continua', async t => {
  const origin = 'http://localhost:4173';
  const directory = await mkdtemp(join(tmpdir(), 'saniflow-cnpj-test-')); t.after(() => rm(directory, { recursive: true, force: true }));
  const statePath = join(directory, 'state.json');
  const first = await buildLocalApp({ statePath }); await startLocalTrial(first); await first.close();
  // Unidade com um CNPJ gravado antes da regra (dígito errado): não é apagado.
  const state = JSON.parse(await readFile(statePath, 'utf8'));
  const stored = state.units.find(u => u.id === localIds.unit); stored.cnpj = '11222333000180';
  await writeFile(statePath, JSON.stringify(state));
  const app = await buildLocalApp({ statePath }); t.after(() => app.close());
  const login = await app.inject({ method: 'POST', url: '/v1/web/acesso/entrar', headers: { origin }, payload: localCredentials });
  const headers = { origin, cookie: login.headers['set-cookie'].map(v => v.split(';')[0]).join('; '), 'x-csrf-token': login.json().csrfToken };
  let version = stored.version;
  const save = cnpj => app.inject({ method: 'POST', url: '/v1/portal/unidades', headers,
    payload: { id: localIds.unit, operacaoId: randomUUID(), versaoBase: version, dados: { nome: stored.name, segmento: 'restaurante', fuso: 'America/Sao_Paulo', cnpj } } });
  const kept = await save('11222333000180');
  assert.equal(kept.statusCode, 200, kept.body); version = kept.json().versao;
  const wrong = await save('11222333000191');
  assert.equal(wrong.statusCode, 400, wrong.body);
  assert.match(wrong.json().erro, /CNPJ inválido/);
  const repeated = await save('00000000000000');
  assert.equal(repeated.statusCode, 400, repeated.body);
  const other = await app.inject({ method: 'POST', url: '/v1/portal/unidades', headers,
    payload: { id: randomUUID(), operacaoId: randomUUID(), versaoBase: 0, dados: { nome: 'Outra', segmento: 'restaurante', fuso: 'America/Sao_Paulo', cnpj: '11222333000180' } } });
  assert.equal(other.statusCode, 400, 'o CNPJ antigo só passa na própria unidade, sem mudança');
  const ok = await save('11222333000181');
  assert.equal(ok.statusCode, 200, ok.body);
  const snapshot = await app.inject({ url: '/v1/portal/snapshot', headers });
  assert.equal(snapshot.json().dados.units.find(u => u.id === localIds.unit).cnpj, '11222333000181');
});
