// Deterministic provider simulator for isolated localhost tests. Never registered
// by the production API and never interprets a redirect as payment confirmation.
import { createHash } from 'node:crypto';
import { subscriptionAccess } from '../src/subscription-access.js';
const failure = message => Object.assign(new Error(message), { statusCode: 409 });
export const localBillingEventSchema = { body: {
  type: 'object', additionalProperties: false, required: ['id', 'type', 'created'], properties: {
    id: { type: 'string', pattern: '^evt_[A-Za-z0-9]+$', maxLength: 100 },
    type: { type: 'string', enum: ['invoice.paid', 'invoice.payment_failed', 'customer.subscription.deleted', 'customer.subscription.updated'] },
    created: { type: 'integer', minimum: 0, maximum: 4102444800 },
    plano: { type: 'string', enum: ['essencial', 'profissional', 'rede'] },
    cancelAtPeriodEnd: { type: 'boolean' },
    status: { type: 'string', enum: ['active', 'past_due', 'paused', 'unpaid', 'canceled'] },
    periodEnd: { type: 'integer', minimum: 1, maximum: 4102444800 }
  }
} };

export function applyLocalBillingEvent(organization, event, { nowMs, plans, usage }) {
  const nowSeconds = Math.floor(nowMs / 1000);
  if (!Number.isSafeInteger(nowSeconds) || event.created > nowSeconds) throw failure('O evento local não pode vir do futuro.');
  const digest = createHash('sha256').update(JSON.stringify(event)).digest('hex');
  const old = organization.billingEvents?.[event.id];
  if (old) {
    if (old.digest !== digest) throw failure('Identificador de evento já utilizado com outros dados.');
    return { ...old.result, repetido: true };
  }
  if (!organization.subscription) throw failure('Inicie uma avaliação local antes de simular o ciclo da assinatura.');
  if (event.created < (organization.lastBillingEventCreated ?? 0)) return { simulado: true, ignorado: true, motivo: 'EVENTO_ANTERIOR' };
  const previous = organization.subscription, next = { ...previous };
  if (event.type === 'invoice.paid') {
    const plan = plans.find(row => row.id === (event.plano || previous.plano));
    if (!plan || usage.membros > plan.membros || usage.unidades > plan.unidades) throw failure('O uso atual excede os limites deste plano local.');
    if (!Number.isSafeInteger(event.periodEnd) || event.periodEnd <= nowSeconds
      || event.periodEnd > nowSeconds + 31 * 86400) throw failure('Informe um período pago fictício futuro de até 31 dias.');
    Object.assign(next, { status: 'active', plano: plan.id, current_period_end: event.periodEnd,
      cancel_at_period_end: false, trial_end: null });
  } else if (event.type === 'invoice.payment_failed') next.status = 'past_due';
  else if (event.type === 'customer.subscription.deleted') next.status = 'canceled';
  else {
    if (Object.hasOwn(event, 'status')) {
      // A local subscription update cannot fabricate a successful payment.
      if (event.status === 'active' && previous.status !== 'active') throw failure('A ativação paga local exige invoice.paid fictício.');
      next.status = event.status;
    }
    if (Object.hasOwn(event, 'cancelAtPeriodEnd')) next.cancel_at_period_end = event.cancelAtPeriodEnd;
    if (Object.hasOwn(event, 'periodEnd') || Object.hasOwn(event, 'plano')) throw failure('A mudança do período/plano exige invoice.paid fictício.');
  }
  // Como o gatilho de app_private.billing_accounts: o instante do evento que
  // trouxe o `past_due` abre a tolerância de 7 dias; sair dele a apaga.
  if (next.status === 'past_due') { if (previous.status !== 'past_due') next.past_due_since = event.created; }
  else delete next.past_due_since;
  organization.subscription = next;
  organization.lastBillingEventCreated = event.created;
  organization.billingEvents ??= {};
  const result = { simulado: true, assinatura: next, acesso: subscriptionAccess(next, { nowMs }) };
  organization.billingEvents[event.id] = { digest, result: structuredClone(result) };
  return result;
}
