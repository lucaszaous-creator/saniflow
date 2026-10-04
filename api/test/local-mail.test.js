import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import Fastify from 'fastify';
import { createLocalMailRecovery, registerLocalMailRoutes } from '../scripts/local-mail-recovery.mjs';
import { createLocalMailWeb } from '../scripts/local-mail-web.mjs';
import { hashPassword, checkPassword } from '../scripts/local-members.mjs';

const url = path => new URL('http://localhost:54321/auth/v1/' + path);
const recover = (box, email) => box.handleAuth({ url: url('recover'), method: 'POST', body: { email } });
const rawToken = link => new URLSearchParams(new URL(link).hash.slice(1)).get('recovery_token');
const verify = (box, token) => box.handleAuth({ url: url('verify'), method: 'POST', body: { type: 'recovery', token_hash: token } });

async function fixture(options = {}) {
  let current = 1760000000000, failCommit = false, commits = 0;
  const users = [{ id: 'a', email: 'a@example.invalid', active: true, org: 'org-a', password: await hashPassword('OriginalTeste123!') }, { id: 'b', email: 'b@example.invalid', active: true, org: 'org-b', password: await hashPassword('OutroTeste123!') }];
  const sessions = new Map(), history = [{ organization: 'org-a', lot: 'original' }, { organization: 'org-b', lot: 'externo' }];
  const box = createLocalMailRecovery({
    now: () => current, findUser: email => users.find(user => user.email === email), isActive: id => users.some(user => user.id === id && user.active),
    createSession: async id => { const data = { access_token: randomBytes(32).toString('base64url'), refresh_token: randomBytes(32).toString('base64url'), expires_in: 3600, expires_at: Math.floor(current / 1000) + 3600, token_type: 'bearer', user: { id, email: users.find(user => user.id === id).email } }; sessions.set(data.access_token, data); return data; },
    commitPasswordReset: async (id, password) => {
      const hashed = await hashPassword(password);
      if (failCommit) throw new Error('Falha de persistência simulada');
      users.find(user => user.id === id).password = hashed;
      for (const [token, data] of sessions) if (data.user.id === id) sessions.delete(token);
      commits++;
    }, ...options
  });
  const update = async (data, password) => box.handleAuth({ url: url('user'), method: 'PUT', body: { password }, token: data.access_token, session: sessions.get(data.access_token) });
  return { box, users, sessions, history, update, advance: ms => current += ms, fail: () => failCommit = true, commits: () => commits };
}

test('captura local usa link do portal, não enumera contas e lista não contém tokens', async () => {
  const f = await fixture(); f.users[1].active = false;
  for (const email of ['absent@example.invalid', 'b@example.invalid', '  A@example.invalid ']) {
    const result = await recover(f.box, email); assert.equal(result.status, 200); assert.deepEqual(await result.json(), {});
  }
  assert.equal(f.box.list().length, 1);
  const item = f.box.list()[0], detail = f.box.read(item.id), token = rawToken(detail.link);
  assert.equal(item.modo, 'captura-local-sem-envio'); assert.equal(item.destinatario, 'a@example.invalid');
  assert.equal(JSON.stringify(item).includes(token), false); assert.equal(item.link, undefined);
  assert.equal(new URL(detail.link).pathname, '/portal/index.html'); assert.equal(token.length, 43);
  assert.equal(detail.linkDisponivel, true); assert.equal(f.box.read('not-found'), null);
  assert.equal(await f.box.handleAuth({ url: url('settings') }), null);
});

test('recuperação é de uso único, expira, substitui link antigo e recusa suspensão', async () => {
  const f = await fixture();
  await recover(f.box, 'a@example.invalid'); const old = rawToken(f.box.read(f.box.list()[0].id).link);
  await recover(f.box, 'a@example.invalid'); const current = rawToken(f.box.read(f.box.list()[0].id).link);
  assert.equal((await verify(f.box, old)).status, 400);
  const results = await Promise.all([verify(f.box, current), verify(f.box, current)]);
  assert.deepEqual(results.map(item => item.status).sort(), [200, 400]);
  assert.equal((await verify(f.box, current)).status, 400);
  await recover(f.box, 'a@example.invalid'); const expired = rawToken(f.box.read(f.box.list()[0].id).link);
  f.advance(30 * 60 * 1000); assert.equal((await verify(f.box, expired)).status, 400);
  await recover(f.box, 'a@example.invalid'); const suspended = rawToken(f.box.read(f.box.list()[0].id).link);
  f.users[0].active = false; assert.equal((await verify(f.box, suspended)).status, 400);
  for (const value of ['', undefined, 'x'.repeat(43), '$'.repeat(43)]) assert.equal((await verify(f.box, value)).status, 400);
});

test('nova senha revoga sessões próprias, preserva outra empresa e o histórico', async () => {
  const f = await fixture(); const originalHistory = JSON.stringify(f.history);
  const a = { access_token: 'sessao-original-a', user: { id: 'a' } }, b = { access_token: 'sessao-original-b', user: { id: 'b' } };
  f.sessions.set(a.access_token, a); f.sessions.set(b.access_token, b);
  assert.equal((await f.update(a, 'NovaSenhaTeste123!')).status, 400, 'sessão comum não é token de recuperação');
  await recover(f.box, 'a@example.invalid');
  const data = await (await verify(f.box, rawToken(f.box.read(f.box.list()[0].id).link))).json();
  assert.equal((await f.update(data, 'fraquinha')).status, 400);
  assert.equal((await f.update(data, 'NovaSenhaTeste123!')).status, 200);
  assert.equal(await checkPassword('OriginalTeste123!', f.users[0].password), false);
  assert.equal(await checkPassword('NovaSenhaTeste123!', f.users[0].password), true);
  assert.equal(f.sessions.has(a.access_token), false); assert.equal(f.sessions.has(data.access_token), false); assert.equal(f.sessions.has(b.access_token), true);
  assert.equal(await checkPassword('OutroTeste123!', f.users[1].password), true);
  assert.equal(JSON.stringify(f.history), originalHistory);
  assert.equal((await f.update(data, 'OutraSenhaTeste123!')).status, 400); assert.equal(f.commits(), 1);
});

test('falha de commit não troca senha/revoga sessão e requer novo link', async () => {
  const f = await fixture(); const oldHash = JSON.stringify(f.users[0].password);
  const original = { user: { id: 'a' }, access_token: 'original' }; f.sessions.set('original', original);
  await recover(f.box, 'a@example.invalid'); const raw = rawToken(f.box.read(f.box.list()[0].id).link);
  const data = await (await verify(f.box, raw)).json(); f.fail();
  await assert.rejects(f.update(data, 'NovaSenhaTeste123!'), /Falha de persistência/);
  assert.equal(JSON.stringify(f.users[0].password), oldHash); assert.equal(f.sessions.has('original'), true); assert.equal(f.commits(), 0);
  assert.equal((await verify(f.box, raw)).status, 400); assert.equal((await f.update(data, 'NovaSenhaTeste123!')).status, 400);
});

test('sessão temporária expira, capacidade limitada e encerrar limpa links', async () => {
  const f = await fixture({ maxMessages: 1 });
  await recover(f.box, 'a@example.invalid'); const displaced = rawToken(f.box.read(f.box.list()[0].id).link);
  await recover(f.box, 'b@example.invalid'); assert.equal(f.box.list().length, 1); assert.equal((await verify(f.box, displaced)).status, 400);
  const latest = rawToken(f.box.read(f.box.list()[0].id).link), data = await (await verify(f.box, latest)).json();
  f.advance(5 * 60 * 1000); assert.equal((await f.update(data, 'OutraSenhaTeste123!')).status, 400);
  await recover(f.box, 'a@example.invalid'); const pending = rawToken(f.box.read(f.box.list()[0].id).link); f.box.clear();
  assert.equal(f.box.list().length, 0); assert.equal((await verify(f.box, pending)).status, 400);
});

test('caixa de operador não aceita origem externa, IP externo, chave errada ou lista pública', async t => {
  const f = await fixture(), key = randomBytes(32).toString('base64url'), app = Fastify({ logger: false });
  registerLocalMailRoutes(app, { recovery: f.box, adminKey: key }); t.after(() => app.close());
  const valid = { host: 'localhost:8080', authorization: 'Bearer ' + key };
  for (const headers of [{ host: 'localhost:8080' }, { ...valid, authorization: 'Bearer ' + 'x'.repeat(43) }, { ...valid, origin: 'http://localhost:4173' }, { ...valid, host: 'evil.invalid:8080' }]) assert.equal((await app.inject({ url: '/v1/local/emails', headers })).statusCode, 401);
  assert.equal((await app.inject({ url: '/v1/local/emails', headers: valid, remoteAddress: '203.0.113.10' })).statusCode, 401);
  await recover(f.box, 'a@example.invalid');
  const list = await app.inject({ url: '/v1/local/emails', headers: valid }); assert.equal(list.statusCode, 200); assert.equal(list.headers['cache-control'], 'no-store'); assert.equal(list.json().mensagens[0].link, undefined);
  const detail = await app.inject({ url: '/v1/local/emails/' + list.json().mensagens[0].id, headers: valid }); assert.equal(detail.statusCode, 200); assert.ok(detail.json().link);
});

test('interface da caixa exige login próprio, cookie HttpOnly e encerra a sessão', async t => {
  const f = await fixture(), key = randomBytes(32).toString('base64url'), app = await createLocalMailWeb({ recovery: f.box, adminKey: key }); t.after(() => app.close());
  const headers = { host: 'localhost:8291', origin: 'http://localhost:8291' };
  assert.equal((await app.inject({ url: '/', headers })).statusCode, 200);
  assert.equal((await app.inject({ url: '/emails', headers })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/login', headers: { ...headers, origin: 'http://evil.invalid' }, payload: { key } })).statusCode, 403);
  assert.equal((await app.inject({ url: '/', headers: { host: 'evil.invalid:8291' } })).statusCode, 403);
  assert.equal((await app.inject({ url: '/', headers, remoteAddress: '203.0.113.10' })).statusCode, 403);
  const login = await app.inject({ method: 'POST', url: '/login', headers, payload: { key } }); assert.equal(login.statusCode, 200);
  assert.match(login.headers['set-cookie'], /HttpOnly/); assert.match(login.headers['set-cookie'], /SameSite=Strict/);
  const authenticated = { ...headers, cookie: login.headers['set-cookie'].split(';')[0] };
  await recover(f.box, 'a@example.invalid');
  const list = await app.inject({ url: '/emails', headers: authenticated }); assert.equal(list.statusCode, 200); assert.equal(list.json().mensagens[0].link, undefined);
  const detail = await app.inject({ url: '/emails/' + list.json().mensagens[0].id, headers: authenticated }); assert.equal(detail.statusCode, 200); assert.ok(detail.json().link.includes('/portal/index.html#recovery_token='));
  assert.equal((await app.inject({ method: 'POST', url: '/logout', headers: authenticated, payload: {} })).statusCode, 200);
  assert.equal((await app.inject({ url: '/emails', headers: authenticated })).statusCode, 401);
});

test('configurações locais recusam URL externa, credenciais e limites inválidos', () => {
  for (const recoveryUrl of ['https://example.invalid/portal/index.html', 'http://localhost:4173/', 'http://user:pass@localhost:4173/portal/index.html', 'http://localhost:4173/portal/index.html?token=x']) assert.throws(() => createLocalMailRecovery({ recoveryUrl }));
  assert.throws(() => createLocalMailRecovery({ lifetimeMs: Infinity })); assert.throws(() => createLocalMailRecovery());
});
