// Explicit commercial fixture: uses the normal authenticated/CSRF-protected trial
// flow, without bypassing subscription guards or fabricating a paid subscription.
import assert from 'node:assert/strict';
import { localCredentials } from '../scripts/localhost-app.mjs';
export async function startLocalTrial(app, { credentials = localCredentials, plano = 'essencial', origin = 'http://localhost:4173' } = {}) {
  const login = await app.inject({ method: 'POST', url: '/v1/web/acesso/entrar', headers: { origin }, payload: credentials });
  assert.equal(login.statusCode, 200, login.body);
  const headers = { origin, cookie: login.headers['set-cookie'].map(row => row.split(';')[0]).join('; '), 'x-csrf-token': login.json().csrfToken };
  const checkout = await app.inject({ method: 'POST', url: '/v1/portal/assinatura/checkout', headers, payload: { plano } });
  assert.equal(checkout.statusCode, 200, checkout.body);
  assert.equal(checkout.json().simulado, true);
  assert.equal(checkout.json().assinatura.status, 'trialing');
  await app.inject({ method: 'POST', url: '/v1/web/acesso/sair', headers, payload: {} });
  return checkout.json().assinatura;
}
