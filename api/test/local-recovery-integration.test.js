import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildLocalApp, localCredentials, localIds } from '../scripts/localhost-app.mjs';
import { startLocalTrial } from './local-trial.mjs';
import { convidarEAceitar } from './support/convite.js';

const origin = 'http://localhost:4173', newPassword = 'LocalNova123!';
async function setup(t, options) { const app = await buildLocalApp(options); t.after(() => app.close()); return app; }
const recovery = (app, email) => app.inject({ method: 'POST', url: '/v1/web/acesso/recuperar', headers: { origin }, payload: { email } });
const reset = (app, tokenHash, senha = newPassword) => app.inject({ method: 'POST', url: '/v1/web/acesso/redefinir', headers: { origin }, payload: { tokenHash, senha } });
const latestToken = app => new URLSearchParams(new URL(app.localMailRecovery.read(app.localMailRecovery.list()[0].id).link).hash.slice(1)).get('recovery_token');
async function webLogin(app, credentials = localCredentials) {
  const response = await app.inject({ method: 'POST', url: '/v1/web/acesso/entrar', headers: { origin }, payload: credentials });
  assert.equal(response.statusCode, 200, response.body);
  return { origin, cookie: response.headers['set-cookie'].map(value => value.split(';')[0]).join('; '), 'x-csrf-token': response.json().csrfToken };
}
const mobileLogin = (app, credentials = localCredentials) => app.inject({ method: 'POST', url: '/v1/acesso/entrar', payload: credentials });

test('endpoints reais recuperam senha, revogam web/bearer/refresh e preservam dados no reinício', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'saniflow-recovery-')); t.after(() => rm(directory, { recursive: true, force: true }));
  const statePath = join(directory, 'state.json'), app = await buildLocalApp({ statePath });
  const web = await webLogin(app), login = await mobileLogin(app); assert.equal(login.statusCode, 200, login.body);
  const session = login.json(), headers = { authorization: 'Bearer ' + session.token };
  const before = (await app.inject({ url: '/v1/sincronizacao/snapshot', headers })).json().registros;
  const requested = await recovery(app, localCredentials.email); assert.equal(requested.statusCode, 202, requested.body); assert.equal(requested.json().token, undefined);
  const raw = latestToken(app), changed = await reset(app, raw); assert.equal(changed.statusCode, 200, changed.body); assert.match(changed.json().mensagem, /Senha redefinida/);
  assert.equal((await reset(app, raw)).statusCode, 400, 'não aceita replay');
  assert.equal((await app.inject({ url: '/v1/web/acesso/sessao', headers: web })).statusCode, 401);
  assert.equal((await app.inject({ url: '/v1/sincronizacao/snapshot', headers })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/v1/acesso/renovar', payload: { renovacao: session.renovacao } })).statusCode, 401);
  assert.equal((await mobileLogin(app)).statusCode, 401, 'senha antiga recusada');
  const newLogin = await mobileLogin(app, { email: localCredentials.email, senha: newPassword }); assert.equal(newLogin.statusCode, 200, newLogin.body);
  assert.deepEqual((await app.inject({ url: '/v1/sincronizacao/snapshot', headers: { authorization: 'Bearer ' + newLogin.json().token } })).json().registros, before);
  const persisted = await readFile(statePath, 'utf8'); assert.equal(persisted.includes(raw), false); assert.equal(persisted.includes(newPassword), false); assert.equal(persisted.includes(session.token), false); assert.equal(persisted.includes(session.renovacao), false);
  await app.close();
  const restarted = await setup(t, { statePath }); assert.equal(restarted.localMailRecovery.list().length, 0);
  assert.equal((await mobileLogin(restarted, { email: localCredentials.email, senha: newPassword })).statusCode, 200);
  assert.equal((await reset(restarted, raw)).statusCode, 400);
});

test('recuperação pública não enumera; valida origem, senha forte, expiração e substituição', async t => {
  let current = Date.now(); const app = await setup(t, { now: () => current });
  const missing = await recovery(app, 'absent@example.invalid'), known = await recovery(app, localCredentials.email);
  assert.equal(missing.statusCode, 202); assert.equal(known.statusCode, 202); assert.equal(missing.body, known.body);
  const old = latestToken(app); assert.equal((await reset(app, old, 'semmaiusculas123!')).statusCode, 400);
  assert.equal((await app.inject({ method: 'POST', url: '/v1/web/acesso/redefinir', headers: { origin: 'http://evil.invalid' }, payload: { tokenHash: old, senha: newPassword } })).statusCode, 403);
  assert.equal((await recovery(app, localCredentials.email)).statusCode, 202); const fresh = latestToken(app);
  assert.equal((await reset(app, old)).statusCode, 400);
  current += 30 * 60 * 1000; assert.equal((await reset(app, fresh)).statusCode, 400);
  assert.equal((await mobileLogin(app)).statusCode, 200, 'links inválidos não alteram a senha');
});

test('reset de membro suspenso é recusado e reset de uma empresa não revoga outra', async t => {
  const organization = randomUUID(), otherUser = randomUUID(), other = { email: 'another@example.invalid', senha: 'OutraEmpresa123!' };
  const app = await setup(t, { additionalOrganizations: [{ id: organization, userId: otherUser, ...other }] });
  await startLocalTrial(app);
  const admin = await webLogin(app), externalLogin = await mobileLogin(app, other); assert.equal(externalLogin.statusCode, 200, externalLogin.body);
  const externalHeader = { authorization: 'Bearer ' + externalLogin.json().token };
  const externalSnapshot = (await app.inject({ url: '/v1/sincronizacao/snapshot', headers: externalHeader })).json();
  const created = await convidarEAceitar(app,{headers: admin, payload: { operacaoId: randomUUID(), nome: 'Membro isolado', email: 'member@example.invalid', senha: 'MembroTeste123!', perfil: 'equipeCozinha', unidades: [{ unidadeId: localIds.unit, modulos: ['temperaturas'] }] } });
  assert.equal(created.statusCode, 200, created.body); const member = created.json().membro;
  assert.equal((await recovery(app, member.email)).statusCode, 202); const suspendedToken = latestToken(app);
  assert.equal((await app.inject({ method: 'PATCH', url: '/v1/portal/membros/' + member.id, headers: admin, payload: { operacaoId: randomUUID(), versaoBase: member.versao, nome: member.nome, perfil: member.perfil, ativo: false, unidades: member.unidades } })).statusCode, 200);
  assert.equal((await reset(app, suspendedToken)).statusCode, 400);
  const messageCount = app.localMailRecovery.list().length;
  assert.equal((await recovery(app, member.email)).statusCode, 202); assert.equal(app.localMailRecovery.list().length, messageCount, 'suspensão não envia outro link');
  assert.equal((await recovery(app, localCredentials.email)).statusCode, 202); assert.equal((await reset(app, latestToken(app))).statusCode, 200);
  assert.equal((await app.inject({ url: '/v1/portal/membros', headers: admin })).statusCode, 401);
  assert.equal((await app.inject({ url: '/v1/sincronizacao/snapshot', headers: externalHeader })).statusCode, 200);
  assert.deepEqual((await app.inject({ url: '/v1/sincronizacao/snapshot', headers: externalHeader })).json().registros, externalSnapshot.registros);
});

test('app pede o link para /redefinir-senha/ e redefine sem origem nem cookies', async t => {
  const app = await setup(t), login = await mobileLogin(app); assert.equal(login.statusCode, 200, login.body);
  const missing = await app.inject({ method: 'POST', url: '/v1/acesso/recuperar', payload: { email: 'absent@example.invalid' } });
  const known = await app.inject({ method: 'POST', url: '/v1/acesso/recuperar', payload: { email: localCredentials.email } });
  assert.equal(known.statusCode, 202, known.body); assert.equal(missing.body, known.body);
  const link = new URL(app.localMailRecovery.read(app.localMailRecovery.list()[0].id).link);
  assert.equal(link.origin + link.pathname, origin + '/redefinir-senha/');
  const raw = new URLSearchParams(link.hash.slice(1)).get('recovery_token');
  const weak = await app.inject({ method: 'POST', url: '/v1/acesso/redefinir', payload: { tokenHash: raw, senha: 'semmaiusculas123!' } });
  assert.equal(weak.statusCode, 400);
  const changed = await app.inject({ method: 'POST', url: '/v1/acesso/redefinir', payload: { tokenHash: raw, senha: newPassword } });
  assert.equal(changed.statusCode, 200, changed.body); assert.equal(changed.headers['set-cookie'], undefined);
  assert.equal((await app.inject({ method: 'POST', url: '/v1/acesso/redefinir', payload: { tokenHash: raw, senha: newPassword } })).statusCode, 400, 'não aceita replay');
  assert.equal((await app.inject({ method: 'POST', url: '/v1/acesso/renovar', payload: { renovacao: login.json().renovacao } })).statusCode, 401, 'sessões antigas encerradas');
  assert.equal((await mobileLogin(app, { email: localCredentials.email, senha: newPassword })).statusCode, 200);
});
