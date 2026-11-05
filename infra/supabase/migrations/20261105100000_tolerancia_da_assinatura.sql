-- Tolerância de 7 dias para assinatura não paga (decisão do produto, 05/11/2026;
-- docs/planos-e-precos.md e docs/integracao-stripe.md).
--
-- Antes (20261004000000_subscription_access.sql), qualquer estado fora de
-- `active`/`trialing` com período vigente bloqueava as gravações na hora. Agora
-- as gravações seguem liberadas por 7 dias:
-- - `active`/`trialing` cujo `period_end` passou sem renovação confirmada e sem
--   cancelamento agendado: 7 dias a partir do `period_end`;
-- - `past_due`: 7 dias a partir de quando o pagamento falhou (`past_due_since`,
--   abaixo), nunca depois do `period_end`. A Stripe adianta o `period_end` ao
--   tentar renovar, então ele sozinho daria mais de um mês.
-- `unpaid`, `canceled`, `paused`, `incomplete*`, o cancelamento agendado que
-- chegou ao fim e a avaliação gratuita sem cartão (`trialing` sem assinatura na
-- Stripe, que termina no 14º dia) continuam bloqueando na hora. Leitura, histórico, exportação e
-- fila offline nunca foram bloqueados e continuam assim.
--
-- Durante a tolerância vale o limite do plano pago (unidades e membros).
--
-- A regra é uma função só (app_private.subscription_entitlement), usada aqui
-- por billing_entitled, subscription_access, assert_operational_subscription e
-- organization_capacity. organization_entitled (convites) e billing_status
-- (portal) existem no PostgreSQL próprio depois de platform.sql e passam a
-- usá-la em infra/postgres/migrations/20261105100000_tolerancia_da_assinatura_nativa.sql.
-- A mesma regra em JS: api/src/subscription-access.js (SUBSCRIPTION_POLICY
-- versão 2026-11-05, igual à `politica` daqui).
begin;

-- Quando o pagamento falhou. O webhook grava `event_created` junto com o
-- estado; um gatilho guarda o instante em que o `past_due` apareceu e o apaga
-- quando a assinatura sai dele. O billing_worker e a leitura de prontidão
-- (billing_readiness) não mudam.
alter table app_private.billing_accounts add column past_due_since bigint check(past_due_since is null or past_due_since>0);
-- Contas que já estavam em `past_due`: o evento que as deixou assim é a melhor
-- data guardada. Sem evento (0), ficam sem tolerância, como antes.
update app_private.billing_accounts set past_due_since=event_created where status='past_due' and event_created>0;

create function app_private.mark_past_due_since() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.status is distinct from 'past_due' then
    new.past_due_since:=null;
  elsif tg_op='INSERT' or old.status is distinct from 'past_due' then
    -- Evento novo nesta escrita: o instante dele. Escrita sem evento (operador, teste): agora.
    new.past_due_since:=case when new.event_created>0 and (tg_op='INSERT' or new.event_created>old.event_created)
      then new.event_created else floor(extract(epoch from statement_timestamp()))::bigint end;
  end if;
  return new;
end $$;
revoke all on function app_private.mark_past_due_since() from public,anon,authenticated,service_role,
  saniflow_billing_worker,saniflow_document_validator,saniflow_evidence_validator;
create trigger billing_accounts_past_due_since before insert or update of status on app_private.billing_accounts
  for each row execute function app_private.mark_past_due_since();

-- A regra, sem tabela: vigente (período pago em curso), tolerância e até quando.
-- Fim exclusivo, como no resto: no segundo `tolerancia_ate` já bloqueia.
create function app_private.subscription_entitlement(p_status text,p_period_end bigint,p_cancel_at_period_end boolean,
  p_past_due_since bigint,p_subscription_id text,p_now numeric,out vigente boolean,out tolerancia boolean,out tolerancia_ate bigint)
language plpgsql immutable set search_path='' as $$
declare pago boolean:=coalesce(p_status in('active','trialing') and p_period_end>0,false); ancora bigint;
begin
  vigente:=pago and p_period_end>p_now;
  -- A avaliação gratuita sem cartão (trialing sem assinatura na Stripe) termina
  -- no 14º dia, sem tolerância: não há pagamento pendente.
  if pago and not coalesce(p_cancel_at_period_end,false) and(p_status='active' or p_subscription_id is not null) then
    ancora:=p_period_end;
  elsif p_status='past_due' and p_past_due_since>0 then
    ancora:=case when p_period_end>0 then least(p_past_due_since,p_period_end) else p_past_due_since end;
  end if;
  tolerancia:=not vigente and ancora is not null and ancora+604800>p_now;
  tolerancia_ate:=case when tolerancia then ancora+604800 end;
end $$;
revoke all on function app_private.subscription_entitlement(text,bigint,boolean,bigint,text,numeric) from public,anon,authenticated,service_role,
  saniflow_billing_worker,saniflow_document_validator,saniflow_evidence_validator;

create function app_private.organization_entitlement(p_org uuid,out vigente boolean,out tolerancia boolean,out tolerancia_ate bigint)
language sql stable set search_path='' as $$
  select coalesce(e.vigente,false),coalesce(e.tolerancia,false),e.tolerancia_ate
  from (select 1) um
  left join app_private.billing_accounts b on b.organization_id=p_org
  left join lateral app_private.subscription_entitlement(b.status,b.period_end,b.cancel_at_period_end,b.past_due_since,b.subscription_id,
    extract(epoch from statement_timestamp())) e on true;
$$;
revoke all on function app_private.organization_entitlement(uuid) from public,anon,authenticated,service_role,
  saniflow_billing_worker,saniflow_document_validator,saniflow_evidence_validator;

create or replace function public.billing_entitled(p_organization_id uuid) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare e record;
begin
  if not app_private.is_organization_member(p_organization_id) then
    raise exception using errcode='42501',message='organization access denied';
  end if;
  e:=app_private.organization_entitlement(p_organization_id);
  return e.vigente or e.tolerancia;
end $$;

create or replace function public.subscription_access(p_organization_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare a app_private.billing_accounts; e record; entitled boolean;
begin
  if not app_private.is_organization_member(p_organization_id) then
    raise exception using errcode='42501',message='organization access denied';
  end if;
  select * into a from app_private.billing_accounts where organization_id=p_organization_id;
  e:=app_private.organization_entitlement(p_organization_id);
  entitled:=e.vigente or e.tolerancia;
  return jsonb_build_object('status',coalesce(a.status,'none'),'periodEnd',a.period_end,
    'cancelAtPeriodEnd',coalesce(a.cancel_at_period_end,false),'permiteOperacoes',entitled,
    'motivo',case when entitled then null else 'ASSINATURA_NECESSARIA' end,
    'tolerancia',e.tolerancia,'toleranciaAte',e.tolerancia_ate,'politica','2026-11-05');
end $$;

create or replace function app_private.assert_operational_subscription(p_org uuid) returns void
language plpgsql security definer set search_path='' as $$
declare a app_private.billing_accounts; e record;
begin
  -- Mesmas garantias de 20261004000000: membro antes do direito comercial, lock
  -- da organização e da linha de cobrança enquanto a escrita autorizada grava.
  if auth.uid() is null then return; end if;
  if not app_private.is_organization_member(p_org) then
    raise exception using errcode='42501',message='organization access denied';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
  select * into a from app_private.billing_accounts where organization_id=p_org for share;
  e:=app_private.subscription_entitlement(a.status,a.period_end,a.cancel_at_period_end,a.past_due_since,a.subscription_id,
    extract(epoch from statement_timestamp()));
  if a.organization_id is null or not(coalesce(e.vigente,false) or coalesce(e.tolerancia,false)) then
    raise exception using errcode='P4020',message='ASSINATURA_NECESSARIA';
  end if;
end $$;

-- Na tolerância vale o plano pago; sem direito, o Essencial (como antes).
create or replace function app_private.organization_capacity(p_org uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('plano',c.plan,'unidades',c.units,'membros',c.members)
  from app_private.plan_capacity c where c.plan=coalesce((
    select p.plan from app_private.billing_accounts b join app_private.plan_capacity p on p.price_id=b.price_id
    cross join lateral app_private.subscription_entitlement(b.status,b.period_end,b.cancel_at_period_end,b.past_due_since,b.subscription_id,
      extract(epoch from statement_timestamp())) e
    where b.organization_id=p_org and(e.vigente or e.tolerancia)
  ),'essencial');
$$;

-- O portal (GET /v1/portal/assinatura) mostra a tolerância e, para a regra do
-- plano menor, o uso e o limite do plano em vigor. Ninguém é desativado quando
-- o uso passa do limite: só novas unidades, membros e convites ficam recusados.
-- No PostgreSQL próprio já instalado, billing_status é o invólucro de
-- platform.sql (billing_status_before_native existe): quem o troca é a
-- migration nativa de mesmo nome. Aqui só se troca a função original, antes de
-- platform.sql (banco novo) ou no Supabase.
do $do$ begin
  if pg_catalog.to_regprocedure('public.billing_status_before_native(uuid)') is null then
    execute $f$
create or replace function public.billing_status(p_organization_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare a app_private.billing_accounts; e record;
begin
  if not app_private.is_organization_manager(p_organization_id) then
    raise exception using errcode = '42501', message = 'billing access denied';
  end if;
  select * into a from app_private.billing_accounts where organization_id = p_organization_id;
  e:=app_private.organization_entitlement(p_organization_id);
  return jsonb_build_object('status',coalesce(a.status,'none'),'priceId',a.price_id,
    'periodEnd',a.period_end,'cancelAtPeriodEnd',coalesce(a.cancel_at_period_end,false),
    'riskEvents',(select count(*) from app_private.billing_events where organization_id=p_organization_id and risk),
    'tolerancia',e.tolerancia,'toleranciaAte',e.tolerancia_ate,
    'uso',jsonb_build_object(
      'unidades',(select count(*) from public.units where organization_id=p_organization_id and active),
      'membros',(select count(*) from public.organization_memberships where organization_id=p_organization_id and status='active')),
    'limite',app_private.organization_capacity(p_organization_id));
end $$$f$;
  end if;
end $do$;

comment on function public.subscription_access(uuid) is 'Public commercial access projection scoped to active authenticated tenant membership; 7-day grace (politica 2026-11-05); no financial identifiers.';
comment on column app_private.billing_accounts.past_due_since is 'Epoch seconds when the subscription first became past_due (Stripe event created); start of the 7-day grace.';
commit;
