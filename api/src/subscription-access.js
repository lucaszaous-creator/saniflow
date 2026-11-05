// Commercial access is independent of authentication and of module permissions.
// Times are UTC epoch seconds, with an exclusive end boundary. No fabricated
// payment or client timestamp can unlock operational writes.
//
// Tolerância (decisão de produto de 05/11/2026, docs/planos-e-precos.md): quando
// o período pago termina sem renovação confirmada ou o pagamento falha, as
// gravações continuam liberadas por 7 dias. Vale para:
// - `active` (e `trialing` de uma assinatura do provedor, com cartão) cujo fim
//   do período passou sem renovação confirmada e sem cancelamento agendado:
//   conta a partir do fim do período;
// - `past_due`: conta a partir de quando o pagamento falhou (`pastDueSince`,
//   gravado pelo banco ao ver o `past_due` pela primeira vez), nunca depois do
//   fim do período. Sem esse instante não há tolerância.
// `unpaid`, `canceled`, `paused`, `incomplete*`, o cancelamento agendado que
// chegou ao fim e a avaliação gratuita de 14 dias sem cartão não têm tolerância. A mesma regra está no banco
// (app_private.billing_entitlement, migration 20261105100000_tolerancia_da_assinatura.sql).
export const SUBSCRIPTION_POLICY = Object.freeze({
  version: '2026-11-05', trialDays: 14, graceSeconds: 7 * 86400,
  allowedStatuses: Object.freeze(['active', 'trialing']),
  graceStatuses: Object.freeze(['active', 'trialing', 'past_due']),
  preserveHistory: true, preserveOfflineQueue: true
});
export const SUBSCRIPTION_REQUIRED = 'ASSINATURA_NECESSARIA';
export const SUBSCRIPTION_MESSAGE = 'Sua assinatura precisa estar vigente para salvar novas operações. Seu histórico e suas pendências continuam disponíveis.';
const validSeconds = value => Number.isSafeInteger(value) && value > 0;
const failure = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, code });

export function subscriptionAccess(subscription, { nowMs = Date.now() } = {}) {
  if (!Number.isFinite(nowMs) || nowMs < 0) throw new Error('Relógio de assinatura inválido.');
  const status = typeof subscription?.status === 'string' ? subscription.status : 'none';
  const periodEnd = subscription?.periodEnd ?? subscription?.current_period_end ?? null;
  const trialEnd = subscription?.trialEnd ?? subscription?.trial_end ?? null;
  const pastDueSince = subscription?.pastDueSince ?? subscription?.past_due_since ?? null;
  const cancelAtPeriodEnd = (subscription?.cancelAtPeriodEnd ?? subscription?.cancel_at_period_end) === true;
  const boundary = status === 'trialing' && validSeconds(trialEnd)
    ? Math.min(periodEnd ?? 0, trialEnd) : periodEnd;
  const nowSeconds = nowMs / 1000;
  const paidStatus = SUBSCRIPTION_POLICY.allowedStatuses.includes(status) && validSeconds(periodEnd) && validSeconds(boundary);
  const current = paidStatus && nowSeconds < boundary;
  // A avaliação gratuita sem cartão (trialing sem assinatura no provedor)
  // termina no 14º dia, sem tolerância: não há pagamento pendente.
  const providerSubscription = typeof (subscription?.subscriptionId ?? subscription?.subscription_id) === 'string';
  let anchor = null;
  if (paidStatus && !cancelAtPeriodEnd && (status === 'active' || providerSubscription)) anchor = boundary;
  else if (status === 'past_due' && validSeconds(pastDueSince)) {
    anchor = validSeconds(periodEnd) ? Math.min(pastDueSince, periodEnd) : pastDueSince;
  }
  const graceEnd = anchor === null ? null : anchor + SUBSCRIPTION_POLICY.graceSeconds;
  const inGrace = !current && graceEnd !== null && nowSeconds < graceEnd;
  const permits = current || inGrace;
  return {
    status, periodEnd: validSeconds(periodEnd) ? periodEnd : null, cancelAtPeriodEnd,
    permiteOperacoes: permits, motivo: permits ? null : SUBSCRIPTION_REQUIRED,
    tolerancia: inGrace, toleranciaAte: inGrace ? graceEnd : null,
    politica: SUBSCRIPTION_POLICY.version
  };
}

// This RPC uses the caller's verified JWT and checks organization membership in
// the database. It never exposes Customer IDs, prices or private billing events.
export async function readSubscriptionAccess(supabase, organizationId) {
  const { data, error } = await supabase.rpc('subscription_access', { p_organization_id: organizationId });
  if (error) throw failure(error.code === '42501' ? 403 : 503,
    error.code === '42501' ? 'Esta organização não está disponível para sua conta.' : 'Não foi possível verificar a assinatura. Tente novamente.',
    error.code === '42501' ? 'SEM_PERMISSAO' : 'ASSINATURA_INDISPONIVEL');
  if (!data || typeof data.permiteOperacoes !== 'boolean' || typeof data.status !== 'string'
    || data.politica !== SUBSCRIPTION_POLICY.version
    || !(data.periodEnd === null || validSeconds(data.periodEnd))
    || typeof data.cancelAtPeriodEnd !== 'boolean'
    || typeof data.tolerancia !== 'boolean'
    || (data.tolerancia
      // Tolerância só libera, só vale para os estados com tolerância e sempre tem prazo.
      ? !data.permiteOperacoes || !validSeconds(data.toleranciaAte) || !SUBSCRIPTION_POLICY.graceStatuses.includes(data.status)
      : data.toleranciaAte !== null
        || data.permiteOperacoes && (!SUBSCRIPTION_POLICY.allowedStatuses.includes(data.status) || !validSeconds(data.periodEnd)))
    || data.motivo !== (data.permiteOperacoes ? null : SUBSCRIPTION_REQUIRED)) {
    throw failure(503, 'Não foi possível verificar a assinatura. Tente novamente.', 'ASSINATURA_INDISPONIVEL');
  }
  return { status: data.status, periodEnd: data.periodEnd, cancelAtPeriodEnd: data.cancelAtPeriodEnd,
    permiteOperacoes: data.permiteOperacoes, motivo: data.motivo,
    tolerancia: data.tolerancia, toleranciaAte: data.toleranciaAte, politica: data.politica };
}

export async function requireSubscriptionWrite(supabase, organizationId) {
  const access = await readSubscriptionAccess(supabase, organizationId);
  if (!access.permiteOperacoes) throw subscriptionRequiredError();
  return access;
}
export function subscriptionRequiredError() {
  return failure(402, SUBSCRIPTION_MESSAGE, SUBSCRIPTION_REQUIRED);
}
export function subscriptionRpcError(error) {
  return error?.code === 'P4020' ? subscriptionRequiredError() : null;
}
