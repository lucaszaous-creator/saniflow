-- Tolerância de 7 dias para assinatura não paga, no PostgreSQL próprio.
--
-- A regra está em infra/supabase/migrations/20261105100000_tolerancia_da_assinatura.sql
-- (app_private.subscription_entitlement e organization_entitlement). Aqui
-- passam a usá-la as duas funções que só existem depois de platform.sql:
-- - organization_entitled (convites, 20261102170000_convites_de_membro.sql):
--   convite aceito na tolerância entra, como o cadastro de membro;
-- - billing_status (invólucro de platform.sql): o portal recebe a tolerância,
--   o uso e o limite do plano em vigor (GET /v1/portal/assinatura).
begin;

create or replace function app_private.organization_entitled(p_org uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select e.vigente or e.tolerancia from app_private.organization_entitlement(p_org) e;
$$;

-- Ninguém é desativado quando o uso passa do limite (plano menor): só novas
-- unidades, membros e convites ficam recusados até caber.
create or replace function public.billing_status(p_organization_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare base jsonb; e record;
begin
  base:=public.billing_status_before_native(p_organization_id);
  e:=app_private.organization_entitlement(p_organization_id);
  return base||jsonb_build_object('nativeTrial',
    exists(select 1 from app_private.billing_accounts where organization_id=p_organization_id and status='trialing' and subscription_id is null),
    'tolerancia',e.tolerancia,'toleranciaAte',e.tolerancia_ate,
    'uso',jsonb_build_object(
      'unidades',(select count(*) from public.units where organization_id=p_organization_id and active),
      'membros',(select count(*) from public.organization_memberships where organization_id=p_organization_id and status='active')),
    'limite',app_private.organization_capacity(p_organization_id));
end $$;
revoke all on function public.billing_status(uuid) from public,anon,service_role;
grant execute on function public.billing_status(uuid) to authenticated;

commit;
