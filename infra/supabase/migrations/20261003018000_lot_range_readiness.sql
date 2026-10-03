-- A versioned endpoint keeps a new API from declaring an old schema ready.
begin;
create function public.api_readiness_v2() returns boolean
language sql stable security definer set search_path='' as $$
  select coalesce(public.api_readiness()
    and pg_catalog.to_regprocedure('public.reserve_lot_range(uuid,uuid,date,uuid)') is not null
    and pg_catalog.to_regprocedure('app_private.lot_snapshot_zone(uuid,uuid,jsonb)') is not null
    and pg_catalog.to_regprocedure('app_private.valid_validity_rule(jsonb)') is not null
    and pg_catalog.to_regprocedure('app_private.lot_record_registered_at(uuid,uuid,uuid)') is not null
    and pg_catalog.to_regprocedure('app_private.valid_lot_optional_metadata(jsonb)') is not null
    and pg_catalog.to_regprocedure('app_private.record_contract_before_lot_metadata(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid)') is not null
    and pg_catalog.to_regclass('app_private.lot_code_claims') is not null
    and exists(select 1 from pg_catalog.pg_attribute a
      where a.attrelid=pg_catalog.to_regclass('app_private.lot_ranges')
        and a.attname='unit_zone' and a.attnotnull and not a.attisdropped)
    and exists(select 1 from pg_catalog.pg_trigger t
      where t.tgrelid=pg_catalog.to_regclass('public.synced_records')
        and t.tgname='claim_issued_lot_code' and t.tgenabled in('O','A'))
    and pg_catalog.has_function_privilege('authenticated',
      pg_catalog.to_regprocedure('public.reserve_lot_range(uuid,uuid,date,uuid)'),'EXECUTE')
    and not pg_catalog.has_function_privilege('anon',
      pg_catalog.to_regprocedure('public.reserve_lot_range(uuid,uuid,date,uuid)'),'EXECUTE')
    and not pg_catalog.has_function_privilege('authenticated',
      pg_catalog.to_regprocedure('app_private.lot_snapshot_zone(uuid,uuid,jsonb)'),'EXECUTE')
    and not pg_catalog.has_function_privilege('authenticated',
      pg_catalog.to_regprocedure('app_private.valid_validity_rule(jsonb)'),'EXECUTE')
    and not pg_catalog.has_function_privilege('authenticated',
      pg_catalog.to_regprocedure('app_private.lot_record_registered_at(uuid,uuid,uuid)'),'EXECUTE')
    and not pg_catalog.has_function_privilege('authenticated',
      pg_catalog.to_regprocedure('app_private.valid_lot_optional_metadata(jsonb)'),'EXECUTE')
    and not pg_catalog.has_function_privilege('authenticated',
      pg_catalog.to_regprocedure('app_private.record_contract_before_lot_metadata(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid)'),'EXECUTE')
    and not pg_catalog.has_table_privilege('authenticated',
      pg_catalog.to_regclass('app_private.lot_ranges'),'SELECT,INSERT,UPDATE,DELETE')
    and not pg_catalog.has_table_privilege('anon',
      pg_catalog.to_regclass('app_private.lot_code_claims'),'SELECT,INSERT,UPDATE,DELETE'),false);
$$;
revoke all on function public.api_readiness_v2() from public,anon,authenticated,service_role;
grant execute on function public.api_readiness_v2() to anon,authenticated;
commit;
