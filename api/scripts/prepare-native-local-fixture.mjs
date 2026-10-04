// Prepares only the fictional localhost account for native integration tests.
// Uses the same login/CSRF/trial endpoints as the portal, without paid billing.
import assert from 'node:assert/strict';
import { localCredentials } from './localhost-app.mjs';

const base = 'http://127.0.0.1:8080', origin = 'http://localhost:4173';
const send = (path, payload, headers = {}) => fetch(base + path, {
  method: 'POST', headers: { origin, 'content-type': 'application/json', ...headers },
  body: JSON.stringify(payload), signal: AbortSignal.timeout(10000), redirect: 'error'
});
const login = await send('/v1/web/acesso/entrar', localCredentials);
assert.equal(login.status, 200, 'A conta fictícia não autenticou.');
const body = await login.json();
const headers = { cookie: login.headers.getSetCookie().map(value => value.split(';')[0]).join('; '), 'x-csrf-token': body.csrfToken };
try {
  const checkout = await send('/v1/portal/assinatura/checkout', { plano: 'essencial' }, headers);
  assert.equal(checkout.status, 200, 'O trial da fixture não foi preparado.');
  const trial = await checkout.json();
  assert.equal(trial.simulado, true);
  assert.equal(trial.assinatura.status, 'trialing');
  console.log('Fixture nativa localhost: trial fictício vigente, sem cobrança.');
} finally {
  const logout = await send('/v1/web/acesso/sair', {}, headers);
  assert.equal(logout.status, 204, 'Não foi possível encerrar a sessão de preparação.');
}
