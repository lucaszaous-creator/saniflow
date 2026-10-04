import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildLocalApp, localCredentials, localIds } from '../scripts/localhost-app.mjs';
const origin = 'http://localhost:4173';
async function login(app, credentials = localCredentials, web = true) {
  const response = await app.inject({ method: 'POST', url: web ? '/v1/web/acesso/entrar' : '/v1/acesso/entrar', headers: web ? { origin } : {}, payload: credentials });
  assert.equal(response.statusCode, 200, response.body);
  return web ? { origin, cookie: response.headers['set-cookie'].map(value => value.split(';')[0]).join('; '), 'x-csrf-token': response.json().csrfToken }
    : { authorization: 'Bearer ' + response.json().token };
}
const post = (app, url, headers, payload) => app.inject({ method: 'POST', url, headers, payload });
const change = () => ({ id: randomUUID(), entidade: 'PRODUTO', registroId: randomUUID(), tipo: 'CRIACAO',
  corpo: JSON.stringify({ unidadeId: localIds.unit, nome: 'Produção preservada', ativo: true, regras: {} }), criadaEmMillis: Date.now(), versaoBase: 0 });
const trial = async (app, headers) => { const response = await post(app, '/v1/portal/assinatura/checkout', headers, { plano: 'essencial' });assert.equal(response.statusCode, 200, response.body);return response.json().assinatura; };

test('assinatura local: sem plano mantém autenticação/leitura, nega portal/faixa/membro e sync permanece recusado', async t => {
  const app = await buildLocalApp();t.after(() => app.close());const headers = await login(app), native = await login(app, localCredentials, false), item = change();
  assert.equal((await app.inject({ url: '/v1/portal/assinatura', headers })).json().assinatura.status, 'none');
  const portal = await post(app, '/v1/portal/alteracao', headers, item);assert.equal(portal.statusCode, 402, portal.body);
  assert.equal(portal.json().recusados[0].motivo, 'ASSINATURA_NECESSARIA');
  const sync = await post(app, '/v1/sincronizacao/alteracoes', native, [item]);assert.equal(sync.statusCode, 200);assert.deepEqual(sync.json().aceitos, []);assert.equal(sync.json().recusados[0].id, item.id);
  const range = await post(app, '/v1/portal/lotes/faixa', headers, { unidadeId: localIds.unit, deviceId: randomUUID(), data: new Date().toISOString().slice(0, 10), requestId: randomUUID() });assert.equal(range.statusCode, 402, range.body);
  const member = await post(app, '/v1/portal/membros', headers, { operacaoId: randomUUID(), nome: 'Membro', email: 'new@example.invalid', senha: 'SenhaMembro123!', perfil: 'cliente', unidades: [] });assert.equal(member.statusCode, 402, member.body);
  assert.equal((await app.inject({ url: '/v1/portal/snapshot', headers })).statusCode, 200);
  assert.equal((await app.inject({ url: '/v1/sincronizacao/snapshot', headers: native })).statusCode, 200);
});

test('assinatura local: pendência e recibo sobrevivem restart e invoice.paid fictício libera reentrega exata', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'saniflow-billing-integration-'));t.after(() => rm(directory, { recursive: true, force: true }));
  const now = Date.now(), options = { statePath: join(directory, 'state.json'), allowBillingSimulation: true, now: () => now };
  let app = await buildLocalApp(options), headers = await login(app), native = await login(app, localCredentials, false);await trial(app, headers);
  const accepted = change(), pending = change();
  assert.deepEqual((await post(app, '/v1/sincronizacao/alteracoes', native, [accepted])).json().aceitos, [accepted.id]);
  const created = Math.floor(now / 1000), failed = { id: 'evt_LocalFailed', type: 'invoice.payment_failed', created };
  assert.equal((await post(app, '/v1/local/assinatura/evento', headers, failed)).statusCode, 200);
  const denied = (await post(app, '/v1/sincronizacao/alteracoes', native, [accepted, pending])).json();
  assert.deepEqual(denied.aceitos, [accepted.id]);assert.deepEqual(denied.recusados, [{ id: pending.id, motivo: 'ASSINATURA_NECESSARIA' }]);
  let state = JSON.parse(await readFile(options.statePath, 'utf8'));
  assert.equal(state.records.produto.filter(row => row.id === accepted.registroId).length, 1);
  assert.equal(state.records.produto.some(row => row.id === pending.registroId), false);
  assert.equal(Object.keys(state.operations).filter(key => key.endsWith(':' + pending.id)).length, 0, 'recusa não vira recibo aceito');
  await app.close();app = await buildLocalApp(options);t.after(() => app.close());headers = await login(app);native = await login(app, localCredentials, false);
  assert.equal((await app.inject({ url: '/v1/portal/assinatura', headers })).json().acesso.permiteOperacoes, false);
  assert.equal((await post(app, '/v1/local/assinatura/evento', headers, failed)).json().repetido, true);
  const paid = { id: 'evt_LocalPaid', type: 'invoice.paid', created, periodEnd: created + 30 * 86400 };
  const event = await post(app, '/v1/local/assinatura/evento', headers, paid);assert.equal(event.statusCode, 200, event.body);assert.equal(event.json().simulado, true);
  assert.deepEqual((await post(app, '/v1/sincronizacao/alteracoes', native, [accepted, pending])).json().aceitos, [accepted.id, pending.id]);
  state = JSON.parse(await readFile(options.statePath, 'utf8'));
  assert.equal(state.records.produto.find(row => row.id === pending.registroId).versao, 1);
  assert.equal(state.records.produto.find(row => row.id === accepted.registroId).versao, 1);
  assert.equal((await post(app, '/v1/local/assinatura/evento', headers, { ...paid, periodEnd: paid.periodEnd + 1 })).statusCode, 409);
});

test('assinatura local: simulador é opt-in e exige CSRF, manager e isolamento da organização', async t => {
  const event = { id: 'evt_LocalFailed', type: 'invoice.payment_failed', created: Math.floor(Date.now() / 1000) };
  const disabled = await buildLocalApp();t.after(() => disabled.close());assert.equal((await post(disabled, '/v1/local/assinatura/evento', {}, event)).statusCode, 404);
  const other = { id: randomUUID(), userId: randomUUID(), email: 'billingother@example.invalid', senha: 'OutraSenha123!' };
  const app = await buildLocalApp({ allowBillingSimulation: true, additionalOrganizations: [other] });t.after(() => app.close());const headers = await login(app);await trial(app, headers);
  assert.equal((await post(app, '/v1/local/assinatura/evento', { ...headers, 'x-csrf-token': '' }, event)).statusCode, 403);
  assert.equal((await post(app, '/v1/local/assinatura/evento', headers, event)).statusCode, 200);
  const second = await login(app, { email: other.email, senha: other.senha });
  const status = (await app.inject({ url: '/v1/portal/assinatura', headers: second })).json();assert.equal(status.assinatura.status, 'none');assert.equal(status.acesso.permiteOperacoes, false);
  assert.equal((await post(app, '/v1/local/assinatura/evento', second, event)).statusCode, 409);
});
