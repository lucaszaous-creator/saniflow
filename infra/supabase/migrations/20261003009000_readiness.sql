-- Exposes only a boolean dependency check, never tenant data or credentials.
create function public.api_readiness() returns boolean
language sql stable security definer set search_path = '' as $$
  select pg_catalog.to_regprocedure('public.account_context()') is not null
    and pg_catalog.to_regprocedure('public.portal_snapshot()') is not null
    and pg_catalog.to_regprocedure('public.apply_sync_batch(jsonb)') is not null
    and pg_catalog.to_regclass('public.accessible_synced_records') is not null
    and pg_catalog.to_regclass('app_private.document_approvals') is not null;
$$;
revoke all on function public.api_readiness() from public,anon,authenticated,service_role;
grant execute on function public.api_readiness() to anon,authenticated;
