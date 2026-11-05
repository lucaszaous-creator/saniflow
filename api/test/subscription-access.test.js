import test from 'node:test';
import assert from 'node:assert/strict';
import { subscriptionAccess, readSubscriptionAccess, requireSubscriptionWrite,
  subscriptionRpcError, SUBSCRIPTION_REQUIRED, SUBSCRIPTION_POLICY } from '../src/subscription-access.js';

const nowMs = Date.parse('2026-10-04T03:00:00.000Z'), end = nowMs / 1000 + 14 * 86400;
const day = 86400, grace = 7 * day;
test('assinatura: período UTC exclusivo; cancelamento agendado não antecipa perda de acesso nem ganha tolerância', () => {
  for (const status of ['active', 'trialing']) {
    const state = { status, periodEnd: end, cancelAtPeriodEnd: true, subscriptionId: 'sub_Teste' };
    assert.equal(subscriptionAccess(state, { nowMs: end * 1000 - 1 }).permiteOperacoes, true);
    assert.equal(subscriptionAccess(state, { nowMs: end * 1000 }).permiteOperacoes, false);
    assert.equal(subscriptionAccess(state, { nowMs: end * 1000 + 1 }).motivo, SUBSCRIPTION_REQUIRED);
    assert.equal(subscriptionAccess(state, { nowMs: end * 1000 }).tolerancia, false);
  }
  assert.equal(SUBSCRIPTION_POLICY.graceSeconds, grace);
  assert.equal(SUBSCRIPTION_POLICY.version, '2026-11-05');
});
test('assinatura: período pago que terminou sem renovação tem 7 dias de tolerância, com fim exclusivo', () => {
  for (const state of [{ status: 'active', periodEnd: end }, { status: 'trialing', periodEnd: end, subscriptionId: 'sub_Teste' }]) {
    const vigente = subscriptionAccess(state, { nowMs: end * 1000 - 1 });
    assert.deepEqual([vigente.permiteOperacoes, vigente.tolerancia, vigente.toleranciaAte], [true, false, null]);
    const noInicio = subscriptionAccess(state, { nowMs: end * 1000 });
    assert.deepEqual([noInicio.permiteOperacoes, noInicio.tolerancia, noInicio.toleranciaAte, noInicio.motivo], [true, true, end + grace, null]);
    assert.equal(subscriptionAccess(state, { nowMs: (end + grace) * 1000 - 1 }).permiteOperacoes, true);
    const depois = subscriptionAccess(state, { nowMs: (end + grace) * 1000 });
    assert.deepEqual([depois.permiteOperacoes, depois.tolerancia, depois.toleranciaAte, depois.motivo], [false, false, null, SUBSCRIPTION_REQUIRED]);
  }
});
test('assinatura: avaliação gratuita sem cartão termina no último dia, sem tolerância', () => {
  const trial = { status: 'trialing', current_period_end: end, trial_end: end };
  assert.equal(subscriptionAccess(trial, { nowMs: end * 1000 - 1 }).permiteOperacoes, true);
  const fim = subscriptionAccess(trial, { nowMs: end * 1000 });
  assert.deepEqual([fim.permiteOperacoes, fim.tolerancia], [false, false]);
});
test('assinatura: pagamento recusado (past_due) libera 7 dias a partir da recusa, nunca depois do fim do período', () => {
  const failedAt = nowMs / 1000 - 2 * day;
  // A Stripe adianta o período ao tentar renovar: a tolerância conta da recusa.
  const stripe = { status: 'past_due', periodEnd: failedAt + 30 * day, pastDueSince: failedAt };
  const access = subscriptionAccess(stripe, { nowMs });
  assert.deepEqual([access.permiteOperacoes, access.tolerancia, access.toleranciaAte], [true, true, failedAt + grace]);
  assert.equal(subscriptionAccess(stripe, { nowMs: (failedAt + grace) * 1000 }).permiteOperacoes, false);
  // Recusa registrada depois do fim do período: conta do fim do período.
  const late = subscriptionAccess({ status: 'past_due', periodEnd: failedAt, past_due_since: failedAt + day }, { nowMs });
  assert.equal(late.toleranciaAte, failedAt + grace);
  // Sem o instante da recusa não há tolerância (como antes da regra).
  assert.equal(subscriptionAccess({ status: 'past_due', periodEnd: end }, { nowMs }).permiteOperacoes, false);
  for (const status of ['unpaid', 'canceled', 'paused', 'incomplete', 'incomplete_expired']) {
    assert.equal(subscriptionAccess({ status, periodEnd: failedAt, pastDueSince: failedAt }, { nowMs }).permiteOperacoes, false, status);
  }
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
test('assinatura: a API aceita a tolerância do banco e recusa tolerância incoerente ou de política antiga', async () => {
  const failedAt = nowMs / 1000 - day;
  const data = subscriptionAccess({ status: 'past_due', periodEnd: failedAt + 30 * day, pastDueSince: failedAt }, { nowMs });
  assert.deepEqual(await requireSubscriptionWrite({ rpc: async () => ({ data }) }, 'tenant-a'), data);
  for (const wrong of [{ ...data, status: 'canceled' }, { ...data, toleranciaAte: null }, { ...data, permiteOperacoes: false, motivo: SUBSCRIPTION_REQUIRED },
    { ...data, tolerancia: false }, { ...data, tolerancia: undefined }, { ...data, politica: '2026-10-04' }]) {
    await assert.rejects(requireSubscriptionWrite({ rpc: async () => ({ data: wrong }) }, 'tenant-a'), error => error.statusCode === 503, JSON.stringify(wrong));
  }
});
