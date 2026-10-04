-- Read-only deployment probe for the dedicated billing connection.
-- Does not expose accounts or grant client access to private functions/tables.
begin;
create function app_private.billing_readiness() returns boolean
language sql stable security invoker set search_path='' as $$
  select coalesce(current_user='saniflow_billing_worker'
    and exists(select 1 from pg_catalog.pg_roles r where r.rolname=current_user
      and not r.rolsuper and not r.rolbypassrls and not r.rolcreaterole
      and not r.rolcreatedb and not r.rolreplication and not r.rolinherit)
    and not exists(select 1 from pg_catalog.pg_auth_members m
      join pg_catalog.pg_roles r on r.oid=m.member where r.rolname=current_user)
    and pg_catalog.has_schema_privilege(current_user,'app_private','USAGE')
    and not pg_catalog.has_schema_privilege(current_user,'app_private','CREATE')
    and pg_catalog.to_regprocedure('app_private.billing_worker(text,jsonb)') is not null
    and pg_catalog.to_regprocedure('app_private.billing_worker_core(text,jsonb)') is not null
    and pg_catalog.has_function_privilege(current_user,
      pg_catalog.to_regprocedure('app_private.billing_worker(text,jsonb)'),'EXECUTE')
    and not pg_catalog.has_function_privilege(current_user,
      pg_catalog.to_regprocedure('app_private.billing_worker_core(text,jsonb)'),'EXECUTE')
    and not exists(select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid=p.pronamespace
      where n.nspname='app_private' and p.prosecdef
        and p.oid<>pg_catalog.to_regprocedure('app_private.billing_worker(text,jsonb)')
        and pg_catalog.has_function_privilege(current_user,p.oid,'EXECUTE'))
    and not exists(select 1 from pg_catalog.pg_roles r
      where r.rolname in('anon','authenticated','service_role')
        and (pg_catalog.has_function_privilege(r.oid,
          pg_catalog.to_regprocedure('app_private.billing_worker(text,jsonb)'),'EXECUTE')
          or pg_catalog.has_function_privilege(r.oid,
            pg_catalog.to_regprocedure('app_private.billing_worker_core(text,jsonb)'),'EXECUTE')
          or pg_catalog.has_function_privilege(r.oid,
            pg_catalog.to_regprocedure('app_private.billing_readiness()'),'EXECUTE')))
    and (select count(*)=2 from pg_catalog.pg_proc p
      where p.oid in(pg_catalog.to_regprocedure('app_private.billing_worker(text,jsonb)'),
        pg_catalog.to_regprocedure('app_private.billing_worker_core(text,jsonb)'))
        and p.prosecdef and p.proconfig @> array['search_path=""'])
    and (select count(*)=2 from pg_catalog.pg_class t
      where t.oid in(pg_catalog.to_regclass('app_private.billing_accounts'),
        pg_catalog.to_regclass('app_private.billing_events')) and t.relrowsecurity)
    and not exists(select 1 from pg_catalog.pg_roles r
      where r.rolname in('anon','authenticated','service_role','saniflow_billing_worker')
        and (pg_catalog.has_table_privilege(r.oid,
          pg_catalog.to_regclass('app_private.billing_accounts'),'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
          or pg_catalog.has_table_privilege(r.oid,
            pg_catalog.to_regclass('app_private.billing_events'),'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')))
    and (select count(*)=5 from pg_catalog.pg_attribute a
      where a.attrelid=pg_catalog.to_regclass('app_private.billing_accounts') and not a.attisdropped
        and ((a.attname='checkout_intent' and a.atttypid='uuid'::pg_catalog.regtype)
          or(a.attname='checkout_id' and a.atttypid='text'::pg_catalog.regtype)
          or(a.attname='checkout_expires_at' and a.atttypid='bigint'::pg_catalog.regtype)
          or(a.attname='checkout_creation_intent' and a.atttypid='uuid'::pg_catalog.regtype)
          or(a.attname='checkout_creation_until' and a.atttypid='timestamptz'::pg_catalog.regtype))),false);
$$;
revoke all on function app_private.billing_readiness()
  from public,anon,authenticated,service_role,saniflow_document_validator,saniflow_evidence_validator;
grant execute on function app_private.billing_readiness() to saniflow_billing_worker;
commit;
