import test from 'node:test';
import assert from 'node:assert/strict';
import { applyLocalBillingEvent } from '../scripts/local-subscriptions.mjs';
const nowMs = Date.parse('2026-10-04T03:00:00Z'), created = nowMs / 1000;
const plans = [{ id: 'essencial', membros: 3, unidades: 1 }, { id: 'profissional', membros: 15, unidades: 5 }];
const options = { nowMs, plans, usage: { membros: 1, unidades: 1 } };
const organization = () => ({ subscription: { status: 'trialing', plano: 'essencial', trial_end: created + 86400, current_period_end: created + 86400, cancel_at_period_end: false }, trialUsed: true });
test('simulador: inadimplência, pagamento, cancelamento e reentrega não renovam trial nem repetem efeitos', () => {
  const org = organization(), event = { id: 'evt_Paid', type: 'invoice.paid', created, periodEnd: created + 30 * 86400 };
  // A recusa abre a tolerância de 7 dias a partir do evento; no 7º dia bloqueia.
  const failed = applyLocalBillingEvent(org, { id: 'evt_Failed', type: 'invoice.payment_failed', created }, options);
  assert.deepEqual([failed.acesso.permiteOperacoes, failed.acesso.tolerancia, failed.acesso.toleranciaAte], [true, true, created + 7 * 86400]);
  assert.equal(org.subscription.past_due_since, created);
  const late = { ...options, nowMs: nowMs + 7 * 86400 * 1000 };
  assert.equal(applyLocalBillingEvent(structuredClone(org), { id: 'evt_FailedAgain', type: 'customer.subscription.updated', created: created + 1, status: 'past_due' }, late).acesso.permiteOperacoes, false);
  const paid = applyLocalBillingEvent(org, event, options);assert.equal(paid.acesso.permiteOperacoes, true);assert.equal(paid.assinatura.trial_end, null);
  assert.equal(paid.assinatura.past_due_since, undefined);assert.equal(paid.acesso.tolerancia, false);
  assert.equal(applyLocalBillingEvent(org, event, options).repetido, true);assert.equal(org.subscription.current_period_end, event.periodEnd);
  assert.equal(applyLocalBillingEvent(org, { id: 'evt_Cancel', type: 'customer.subscription.deleted', created }, options).acesso.permiteOperacoes, false);
  assert.equal(org.trialUsed, true);
});
test('simulador: IDs e tenants independentes; evento anterior/futuro/forjado não restaura assinatura', () => {
  const a = organization(), b = organization(), event = { id: 'evt_Failed', type: 'invoice.payment_failed', created };
  applyLocalBillingEvent(a, event, options);assert.equal(b.subscription.status, 'trialing');
  assert.throws(() => applyLocalBillingEvent(a, { ...event, type: 'invoice.paid' }, options), /Identificador/);
  assert.throws(() => applyLocalBillingEvent(a, { id: 'evt_Future', type: 'invoice.payment_failed', created: created + 1 }, options), /futuro/);
  assert.equal(applyLocalBillingEvent(a, { id: 'evt_Old', type: 'customer.subscription.deleted', created: created - 1 }, options).ignorado, true);
  assert.throws(() => applyLocalBillingEvent(a, { id: 'evt_Fake', type: 'customer.subscription.updated', created, status: 'active' }, options), /invoice.paid/);
  assert.equal(a.subscription.status, 'past_due');
});
test('simulador: downgrade acima da quota e período inválido não alteram a assinatura', () => {
  const org = organization(), event = { id: 'evt_Paid', type: 'invoice.paid', created, periodEnd: created + 30 * 86400 };
  const before = structuredClone(org);
  assert.throws(() => applyLocalBillingEvent(org, event, { ...options, usage: { membros: 4, unidades: 1 } }), /limites/);
  assert.throws(() => applyLocalBillingEvent(org, { ...event, periodEnd: created }, options), /período/);
  assert.deepEqual(org, before);
});
