import test from 'node:test';
import assert from 'node:assert/strict';
import { subscriptionAccess, readSubscriptionAccess, requireSubscriptionWrite,
  subscriptionRpcError, SUBSCRIPTION_REQUIRED, SUBSCRIPTION_POLICY } from '../src/subscription-access.js';

const nowMs = Date.parse('2026-10-04T03:00:00.000Z'), end = nowMs / 1000 + 14 * 86400;
test('assinatura: período UTC exclusivo; cancelamento agendado não antecipa perda de acesso', () => {
  for (const status of ['active', 'trialing']) {
    const state = { status, periodEnd: end, cancelAtPeriodEnd: true };
    assert.equal(subscriptionAccess(state, { nowMs: end * 1000 - 1 }).permiteOperacoes, true);
    assert.equal(subscriptionAccess(state, { nowMs: end * 1000 }).permiteOperacoes, false);
    assert.equal(subscriptionAccess(state, { nowMs: end * 1000 + 1 }).motivo, SUBSCRIPTION_REQUIRED);
  }
  assert.equal(SUBSCRIPTION_POLICY.graceSeconds, 0);
});
test('assinatura: inadimplência/cancelamento/ausência não inventam direito apesar de período futuro', () => {
  for (const status of ['past_due', 'canceled', 'unpaid', 'paused', 'none', 'incomplete', 'incomplete_expired', 'unknown']) {
    assert.equal(subscriptionAccess({ status, periodEnd: end }, { nowMs }).permiteOperacoes, false, status);
  }
  assert.equal(subscriptionAccess(null, { nowMs }).status, 'none');
});
test('assinatura: trial nunca ultrapassa trial_end e limites inválidos fecham a escrita', () => {
  const trialEnd = nowMs / 1000;
  assert.equal(subscriptionAccess({ status: 'trialing', current_period_end: end, trial_end: trialEnd }, { nowMs }).permiteOperacoes, false);
  for (const periodEnd of [null, undefined, NaN, Infinity, -1, '9999999999', 9999999999.5]) {
    assert.equal(subscriptionAccess({ status: 'active', periodEnd }, { nowMs }).permiteOperacoes, false);
  }
});
test('assinatura: RPC usa tenant autenticado e só projeta campos públicos', async () => {
  const access = subscriptionAccess({ status: 'active', periodEnd: end }, { nowMs });
  const calls = [], supabase = { rpc: async (name, args) => { calls.push({ name, args }); return { data: { ...access, customerId: 'private' }, error: null }; } };
  assert.deepEqual(await readSubscriptionAccess(supabase, 'tenant-a'), access);
  assert.deepEqual(calls, [{ name: 'subscription_access', args: { p_organization_id: 'tenant-a' } }]);
  await assert.rejects(readSubscriptionAccess({ rpc: async () => ({ error: { code: '42501' } }) }, 'tenant-b'), error => error.statusCode === 403);
});
test('assinatura: falha de banco/migration/resposta malformada é 503; estado restrito é 402', async () => {
  for (const response of [{ error: { code: 'PGRST202' } }, { data: null }, { data: { permiteOperacoes: true } }]) {
    await assert.rejects(requireSubscriptionWrite({ rpc: async () => response }, 'tenant-a'), error => error.statusCode === 503 && error.code === 'ASSINATURA_INDISPONIVEL');
  }
  const data = subscriptionAccess({ status: 'past_due', periodEnd: end }, { nowMs });
  await assert.rejects(requireSubscriptionWrite({ rpc: async () => ({ data }) }, 'tenant-a'), error => error.statusCode === 402 && error.code === SUBSCRIPTION_REQUIRED);
  assert.equal(subscriptionRpcError({ code: 'P4020' }).statusCode, 402);
  assert.equal(subscriptionRpcError({ code: '42501' }), null);
});
