// Commercial access is independent of authentication and of module permissions.
// Times are UTC epoch seconds, with an exclusive end boundary. No implicit grace
// period, fabricated payment or client timestamp can unlock operational writes.
export const SUBSCRIPTION_POLICY = Object.freeze({
  version: '2026-10-04', trialDays: 14, graceSeconds: 0,
  allowedStatuses: Object.freeze(['active', 'trialing']),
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
  const boundary = status === 'trialing' && validSeconds(trialEnd)
    ? Math.min(periodEnd ?? 0, trialEnd) : periodEnd;
  const validPeriod = validSeconds(periodEnd) && validSeconds(boundary) && nowMs / 1000 < boundary;
  const permits = SUBSCRIPTION_POLICY.allowedStatuses.includes(status) && validPeriod;
  return {
    status, periodEnd: validSeconds(periodEnd) ? periodEnd : null,
    cancelAtPeriodEnd: (subscription?.cancelAtPeriodEnd ?? subscription?.cancel_at_period_end) === true,
    permiteOperacoes: permits, motivo: permits ? null : SUBSCRIPTION_REQUIRED,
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
    || data.permiteOperacoes && (!SUBSCRIPTION_POLICY.allowedStatuses.includes(data.status) || !validSeconds(data.periodEnd))
    || data.motivo !== (data.permiteOperacoes ? null : SUBSCRIPTION_REQUIRED)) {
    throw failure(503, 'Não foi possível verificar a assinatura. Tente novamente.', 'ASSINATURA_INDISPONIVEL');
  }
  return { status: data.status, periodEnd: data.periodEnd, cancelAtPeriodEnd: data.cancelAtPeriodEnd,
    permiteOperacoes: data.permiteOperacoes, motivo: data.motivo, politica: data.politica };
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
