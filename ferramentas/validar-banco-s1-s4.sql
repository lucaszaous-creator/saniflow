-- Validação S1-S4 (Teste 3, rodada 2026-10-28) num PostgreSQL 16 descartável com
-- infra/postgres/bootstrap.sql e todas as migrations (api/scripts/migrate-postgres.mjs).
-- Depois das correções (infra/postgres/migrations/20261029002000_rls_force_e_tabelas_internas.sql)
-- o bloco VEREDITO no fim mostra S3 e S4 "corrigido" e S1 "igual".
-- Rodar como postgres (porta do seu cluster):
--   /usr/lib/postgresql/16/bin/psql -h 127.0.0.1 -p 55440 -U postgres -d postgres -X -q -A \
--     -f ferramentas/validar-banco-s1-s4.sql 2>&1
-- Idempotente: as fixtures usam ON CONFLICT DO NOTHING; os testes de erro rodam em transações próprias.
\set ON_ERROR_STOP off
\pset footer off

-- ====================================================================
-- Fixtures (formato de ferramentas/testar-postgres-local.py:482-505)
--   org      c1000000-...-000000000010
--   unid. A  ...011   unid. B ...012
--   gestor   ...001 (responsavelTecnica)   sessão ...501
--   membro   ...002 (equipeCozinha, só unidade A, módulo fichas)   sessão ...502
--   insumo A ...101   insumo B ...102  (ambos com campos de custo)
-- ====================================================================
begin;
insert into auth.users(id,email) values
 ('c1000000-0000-4000-8000-000000000001','s1-gestor@example.invalid'),
 ('c1000000-0000-4000-8000-000000000002','s1-membro@example.invalid')
 on conflict do nothing;
insert into auth.sessions(id,user_id,not_after,access_hash,access_expires_at,refresh_hash) values
 ('c1000000-0000-4000-8000-000000000501','c1000000-0000-4000-8000-000000000001',now()+interval '1 day',
  repeat('1',64),now()+interval '1 day',repeat('a',64)),
 ('c1000000-0000-4000-8000-000000000502','c1000000-0000-4000-8000-000000000002',now()+interval '1 day',
  repeat('2',64),now()+interval '1 day',repeat('b',64))
 on conflict do nothing;
-- renova a validade se o script for rodado de novo depois de 1 dia
update auth.sessions set not_after=now()+interval '1 day',access_expires_at=now()+interval '1 day'
 where id in('c1000000-0000-4000-8000-000000000501','c1000000-0000-4000-8000-000000000502');
insert into public.organizations(id,name,slug) values
 ('c1000000-0000-4000-8000-000000000010','Empresa S1 fictícia','empresa-s1') on conflict do nothing;
insert into app_private.billing_accounts(organization_id,status,price_id,period_end) values
 ('c1000000-0000-4000-8000-000000000010','trialing','price_DomainFixtureRede',extract(epoch from now()+interval '14 days')::bigint)
 on conflict(organization_id) do update set status=excluded.status,period_end=excluded.period_end;
insert into public.organization_memberships(organization_id,user_id,role) values
 ('c1000000-0000-4000-8000-000000000010','c1000000-0000-4000-8000-000000000001','responsavelTecnica'),
 ('c1000000-0000-4000-8000-000000000010','c1000000-0000-4000-8000-000000000002','equipeCozinha')
 on conflict do nothing;
insert into public.units(id,organization_id,name,segment) values
 ('c1000000-0000-4000-8000-000000000011','c1000000-0000-4000-8000-000000000010','Unidade A','restaurante'),
 ('c1000000-0000-4000-8000-000000000012','c1000000-0000-4000-8000-000000000010','Unidade B','restaurante')
 on conflict do nothing;
insert into public.unit_memberships(organization_id,unit_id,user_id,modules) values
 ('c1000000-0000-4000-8000-000000000010','c1000000-0000-4000-8000-000000000011','c1000000-0000-4000-8000-000000000002',array['fichas'])
 on conflict do nothing;
insert into public.record_versions(organization_id,unit_id,entity,record_id,version,change_id,change_type,body,submitted_body,is_deleted,actor_id,client_created_at,request_hash)
select 'c1000000-0000-4000-8000-000000000010',u,'insumo',r,1,c,'criacao',b,b,false,'c1000000-0000-4000-8000-000000000001',now(),repeat('a',64)
from (values
 ('c1000000-0000-4000-8000-000000000011'::uuid,'c1000000-0000-4000-8000-000000000101'::uuid,'c1000000-0000-4000-8000-000000001101'::uuid,
  '{"nome":"Insumo A","precoCentavos":4999,"precoPorQuantidade":1000,"precoPorUnidade":"GRAMA","composicaoPor100":{"proteina":10},"extras":[{"detalhes":{"custoTotal":6000,"quantidade":2}}]}'::jsonb),
 ('c1000000-0000-4000-8000-000000000012'::uuid,'c1000000-0000-4000-8000-000000000102'::uuid,'c1000000-0000-4000-8000-000000001102'::uuid,
  '{"nome":"Insumo B","precoCentavos":7777,"precoPorQuantidade":500,"precoPorUnidade":"GRAMA","composicaoPor100":{"proteina":20},"extras":[{"detalhes":{"custoTotal":9000,"quantidade":1}}]}'::jsonb)
) v(u,r,c,b)
where not exists(select 1 from public.record_versions x where x.record_id=v.r);
insert into public.synced_records(organization_id,unit_id,entity,record_id,version,body,last_change_id,updated_by)
select organization_id,unit_id,entity,record_id,version,body,change_id,actor_id from public.record_versions
where organization_id='c1000000-0000-4000-8000-000000000010' and version=1
on conflict do nothing;
commit;

\echo '#### S1.0 dados gravados (como postgres, sem RLS)'
select unit_id, record_id, body->>'precoCentavos' preco, body#>>'{extras,0,detalhes,custoTotal}' custo_total
from public.synced_records where organization_id='c1000000-0000-4000-8000-000000000010' order by unit_id;

-- ====================================================================
-- S1 · igual a api/src/postgres/backend.js:35-41 (asActor)
-- ====================================================================
\echo '#### S1.1 MEMBRO (equipeCozinha, só unidade A) -> view'
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','c1000000-0000-4000-8000-000000000002',true) is not null as sub_ok,
       set_config('request.jwt.claims','{"sub":"c1000000-0000-4000-8000-000000000002","session_id":"c1000000-0000-4000-8000-000000000502"}',true) is not null as claims_ok;
select current_user, auth.uid(), app_private.has_active_session() as sessao_ativa;
select unit_id, record_id, body->>'nome' nome, body->>'precoCentavos' preco,
       body#>>'{extras,0,detalhes,custoTotal}' custo_total, body->>'custoOculto' custo_oculto, body#>>'{composicaoPor100,proteina}' proteina
from public.accessible_synced_records order by unit_id;
select count(*) filter (where unit_id='c1000000-0000-4000-8000-000000000012') as linhas_unidade_b,
       count(*) filter (where body::text ~* '(pre[cç]o|price|custo|cost|margem|margin|cmv)"\s*:') as linhas_com_chave_de_custo
from public.accessible_synced_records;
\echo '#### S1.2 MEMBRO -> filtro explícito pela unidade B / pelo registro B'
select count(*) as linhas_b from public.accessible_synced_records where unit_id='c1000000-0000-4000-8000-000000000012';
select count(*) as linhas_b from public.accessible_synced_records where record_id='c1000000-0000-4000-8000-000000000102';
\echo '#### S1.3 MEMBRO -> leitura direta em public.synced_records'
select unit_id, body->>'precoCentavos' preco from public.synced_records;
select count(*) as linhas_diretas from public.synced_records;
\echo '#### S1.3b MEMBRO -> public.record_versions (histórico com custo)'
select count(*) as versoes_diretas from public.record_versions;
rollback;

\echo '#### S1.4 GESTOR (responsavelTecnica) -> view'
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','c1000000-0000-4000-8000-000000000001',true) is not null as sub_ok,
       set_config('request.jwt.claims','{"sub":"c1000000-0000-4000-8000-000000000001","session_id":"c1000000-0000-4000-8000-000000000501"}',true) is not null as claims_ok;
select current_user, auth.uid(), app_private.has_active_session() as sessao_ativa;
select unit_id, record_id, body->>'nome' nome, body->>'precoCentavos' preco,
       body#>>'{extras,0,detalhes,custoTotal}' custo_total, body->>'custoOculto' custo_oculto
from public.accessible_synced_records order by unit_id;
\echo '#### S1.5 GESTOR -> leitura direta em public.synced_records (policy synced_records_unit_read)'
select unit_id, body->>'precoCentavos' preco from public.synced_records order by unit_id;
rollback;

\echo '#### S1.6 MEMBRO com claims mas sessão inexistente -> view'
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','c1000000-0000-4000-8000-000000000002',true) is not null,
       set_config('request.jwt.claims','{"sub":"c1000000-0000-4000-8000-000000000002","session_id":"c1000000-0000-4000-8000-000000009999"}',true) is not null;
select count(*) as linhas_sem_sessao from public.accessible_synced_records;
rollback;

\echo '#### S1.7 MEMBRO usando a sessão do GESTOR (session_id de outro usuário) -> view'
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','c1000000-0000-4000-8000-000000000002',true) is not null,
       set_config('request.jwt.claims','{"sub":"c1000000-0000-4000-8000-000000000002","session_id":"c1000000-0000-4000-8000-000000000501"}',true) is not null;
select count(*) as linhas_sessao_alheia from public.accessible_synced_records;
rollback;

\echo '#### S1.8 anon -> view'
begin; set local role anon; select count(*) from public.accessible_synced_records; rollback;

-- ====================================================================
-- S2 · api_readiness*/anon
-- ====================================================================
\echo '#### S2.1 ACL e assinatura'
select p.oid::regprocedure as funcao, p.prosecdef as security_definer, p.proowner::regrole as dono,
       pg_get_function_result(p.oid) as retorno, pg_get_function_arguments(p.oid) as args, p.proacl
from pg_proc p where p.proname like 'api_readiness%' order by 1;
\echo '#### S2.2 como anon'
begin;
set local role anon;
select current_user, public.api_readiness() as v1, public.api_readiness_v2() as v2;
rollback;

-- ====================================================================
-- S3 · donos das tabelas expostas x papéis com login
-- ====================================================================
\echo '#### S3.1 papéis com login / bypass'
select rolname, rolcanlogin, rolsuper, rolbypassrls, rolinherit from pg_roles
where rolcanlogin or rolsuper or rolbypassrls order by 1;
\echo '#### S3.2 tabelas com grant a anon/authenticated (expostas): dono, RLS, FORCE'
select c.oid::regclass as tabela, c.relowner::regrole as dono, c.relrowsecurity as rls, c.relforcerowsecurity as force
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where c.relkind in('r','p','v') and n.nspname not in('pg_catalog','information_schema')
  and (has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE'))
order by 1;
\echo '#### S3.3 algum papel com login é dono, membro do dono ou bypassrls? (0 linhas = não)'
select r.rolname as papel_login, c.oid::regclass as tabela, c.relowner::regrole as dono,
       pg_has_role(r.oid,c.relowner,'USAGE') as herda_dono, pg_has_role(r.oid,c.relowner,'MEMBER') as pode_set_role_dono
from pg_roles r cross join pg_class c join pg_namespace n on n.oid=c.relnamespace
where r.rolcanlogin and r.rolname in('bopra_api','bopra_auth')
  and c.relkind in('r','p') and n.nspname in('public','storage','auth','app_private')
  and (c.relowner=r.oid or pg_has_role(r.oid,c.relowner,'MEMBER') or r.rolbypassrls or r.rolsuper);
\echo '#### S3.4 donos distintos de todas as tabelas nos schemas da aplicação'
select n.nspname, c.relowner::regrole as dono, count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
where c.relkind in('r','p') and n.nspname in('public','storage','auth','app_private') group by 1,2 order by 1,2;
\echo '#### S3.5 papéis que bopra_api/bopra_auth podem assumir'
select r.rolname as papel_login, m.rolname as pode_assumir
from pg_roles r join pg_roles m on pg_has_role(r.oid,m.oid,'MEMBER') and m.oid<>r.oid
where r.rolname in('bopra_api','bopra_auth') order by 1,2;

\echo '#### S3.6 donos das funções SECURITY DEFINER nos schemas da aplicação (superusuário passa por cima do FORCE)'
select r.rolname as dono, r.rolsuper, r.rolbypassrls, count(*) as funcoes_definer
from pg_proc p join pg_namespace n on n.oid=p.pronamespace join pg_roles r on r.oid=p.proowner
where p.prosecdef and n.nspname in('public','auth','storage','app_private') group by 1,2,3 order by 1;
\echo '#### S3.7 efeito do FORCE: um dono SEM superuser, sem sessão, conta as linhas de public.units (rollback)'
\echo '####      sem FORCE o dono vê todas; com FORCE obedece às policies e vê 0'
begin;
create role s3_dono_teste nologin;
alter table public.units owner to s3_dono_teste;
select (select count(*) from public.units) as linhas_como_postgres;
set local role s3_dono_teste;
select current_user, (select relforcerowsecurity from pg_class where oid='public.units'::regclass) as force,
       (select count(*) from public.units) as linhas_como_dono_sem_superuser;
rollback;

-- ====================================================================
-- S4 · as 12 tabelas internas: RLS, policies, grants e tentativa real
-- ====================================================================
\echo '#### S4.1 as 12 tabelas internas: RLS, policies e grants'
select c.oid::regclass as tabela, c.relrowsecurity as rls,
       (select count(*) from pg_policies p where p.schemaname=n.nspname and p.tablename=c.relname) as policies,
       (select string_agg(distinct array_to_string(p.roles,','),',') from pg_policies p where p.schemaname=n.nspname and p.tablename=c.relname) as policies_para,
       has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as anon_algum,
       has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as auth_algum,
       c.relacl
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where c.oid::regclass::text in('app_private.lot_code_claims','app_private.lot_ranges','app_private.lot_sequence_counters',
  'app_private.notification_log','app_private.organization_trials','auth.download_tickets','auth.mail_outbox','auth.recovery',
  'auth.sessions','auth.used_refresh','auth.users','storage.buckets')
order by 1;
\echo '#### S4.1b policies das tabelas internas (cada uma em português: bopra_auth faz o que o grant já dava, em todas as linhas)'
select schemaname||'.'||tablename as tabela, policyname, cmd, roles, qual, with_check
from pg_policies where schemaname in('auth','app_private') or (schemaname='storage' and tablename='buckets') order by 1,2;
\echo '#### S4.1c tabelas com RLS desligado nos schemas da aplicação (0 linhas = nenhuma)'
select c.oid::regclass as tabela from pg_class c join pg_namespace n on n.oid=c.relnamespace
where c.relkind in('r','p') and not c.relrowsecurity and n.nspname in('public','storage','auth','app_private') order by 1;

\echo '#### S4.2 select real em cada tabela interna, como authenticated (com sessão do gestor) e anon'
do $$
declare t text; r text; msg text; st text; n bigint;
begin
  for r in select unnest(array['authenticated','anon']) loop
    foreach t in array array['app_private.lot_code_claims','app_private.lot_ranges','app_private.lot_sequence_counters',
      'app_private.notification_log','app_private.organization_trials','auth.download_tickets','auth.mail_outbox','auth.recovery',
      'auth.sessions','auth.used_refresh','auth.users','storage.buckets'] loop
      begin
        execute format('set local role %I', r);
        if r='authenticated' then
          perform set_config('request.jwt.claim.sub','c1000000-0000-4000-8000-000000000001',true);
          perform set_config('request.jwt.claims','{"sub":"c1000000-0000-4000-8000-000000000001","session_id":"c1000000-0000-4000-8000-000000000501"}',true);
        end if;
        execute format('select count(*) from %s', t) into n;
        raise notice 'S4 % | % | LEU % linhas', r, t, n;
        raise exception using errcode='P0001', message='rollback';
      exception when others then
        get stacked diagnostics msg=message_text, st=returned_sqlstate;
        if msg<>'rollback' then raise notice 'S4 % | % | SQLSTATE % | %', r, t, st, msg; end if;
      end;
      reset role;
    end loop;
  end loop;
end $$;

\echo '#### S4.3 grant dado por engano: GRANT SELECT a authenticated e leitura com sessão do gestor (rollback)'
\echo '####      sem RLS leria as linhas; com RLS e sem policy para authenticated lê 0'
do $$
declare t text; n bigint; total bigint; msg text; st text;
begin
  foreach t in array array['app_private.lot_code_claims','app_private.lot_ranges','app_private.lot_sequence_counters',
    'app_private.notification_log','app_private.organization_trials','auth.download_tickets','auth.mail_outbox','auth.recovery',
    'auth.sessions','auth.used_refresh','auth.users','storage.buckets'] loop
    begin
      execute format('select count(*) from %s', t) into total;
      execute format('grant usage on schema %I to authenticated', split_part(t,'.',1));
      execute format('grant select on %s to authenticated', t);
      set local role authenticated;
      perform set_config('request.jwt.claim.sub','c1000000-0000-4000-8000-000000000001',true);
      perform set_config('request.jwt.claims','{"sub":"c1000000-0000-4000-8000-000000000001","session_id":"c1000000-0000-4000-8000-000000000501"}',true);
      execute format('select count(*) from %s', t) into n;
      raise notice 'S4.3 % | % linhas no total | authenticated com grant indevido leu %', t, total, n;
      raise exception using errcode='P0001', message='rollback';
    exception when others then
      get stacked diagnostics msg=message_text, st=returned_sqlstate;
      if msg<>'rollback' then raise notice 'S4.3 % | SQLSTATE % | %', t, st, msg; end if;
    end;
    reset role;
  end loop;
end $$;

\echo '#### S4.4 bopra_auth (serviço de login) continua com o acesso de hoje (rollback)'
do $$
declare t text; n bigint; msg text; st text; u uuid:=gen_random_uuid(); s uuid:=gen_random_uuid();
begin
  begin
    set local role bopra_auth;
    foreach t in array array['auth.users','auth.sessions','auth.used_refresh','auth.recovery','auth.mail_outbox','auth.download_tickets'] loop
      execute format('select count(*) from %s', t) into n;
      raise notice 'S4.4 bopra_auth | % | LEU % linhas', t, n;
    end loop;
    insert into auth.users(id,email) values(u,'s4-'||u||'@example.invalid');
    update auth.users set disabled=false where id=u;
    insert into auth.sessions(id,user_id,not_after,access_hash,access_expires_at,refresh_hash)
      values(s,u,now()+interval '1 hour',md5(u::text)||md5(s::text),now()+interval '1 hour',md5(s::text)||md5(u::text));
    update auth.sessions set not_after=now()+interval '2 hours' where id=s;
    insert into auth.used_refresh(hash,session_id,expires_at) values(md5(s::text),s,now()+interval '5 seconds');
    delete from auth.used_refresh where session_id=s;
    insert into auth.recovery(user_id,token_hash,expires_at) values(u,md5(u::text),now()+interval '1 hour');
    update auth.recovery set expires_at=now() where user_id=u;
    delete from auth.recovery where user_id=u;
    insert into auth.mail_outbox(payload) values('teste S4');
    update auth.mail_outbox set attempts=attempts+1 where payload='teste S4';
    delete from auth.mail_outbox where payload='teste S4';
    insert into auth.download_tickets(token_hash,user_id,session_id,bucket,name,expires_at)
      values(md5(s::text),u,s,'saniflow-documentos','x.pdf',now()+interval '60 seconds');
    delete from auth.download_tickets where token_hash=md5(s::text) returning 1 into n;
    raise notice 'S4.4 bopra_auth | insert/update/delete em users, sessions, used_refresh, recovery, mail_outbox; insert/delete...returning em download_tickets: OK (ticket consumido: %)', n;
    delete from auth.sessions where id=s; delete from auth.users where id=u;
    raise exception using errcode='P0001', message='rollback';
  exception when others then
    get stacked diagnostics msg=message_text, st=returned_sqlstate;
    if msg<>'rollback' then raise notice 'S4.4 bopra_auth | FALHOU | SQLSTATE % | %', st, msg; end if;
  end;
  reset role;
  begin
    set local role bopra_auth;
    update auth.download_tickets set expires_at=now();
    raise notice 'S4.4 bopra_auth | update em download_tickets: PASSOU (não deveria)';
  exception when others then
    get stacked diagnostics msg=message_text, st=returned_sqlstate;
    raise notice 'S4.4 bopra_auth | update em download_tickets continua recusado | SQLSTATE % | %', st, msg;
  end;
  reset role;
  foreach t in array array['app_private.lot_ranges','app_private.notification_log','app_private.organization_trials','storage.buckets'] loop
    begin
      set local role bopra_auth;
      execute format('select count(*) from %s', t) into n;
      raise notice 'S4.4 bopra_auth | % | LEU % linhas (não deveria)', t, n;
    exception when others then
      get stacked diagnostics msg=message_text, st=returned_sqlstate;
      raise notice 'S4.4 bopra_auth | % | SQLSTATE % | %', t, st, msg;
    end;
    reset role;
  end loop;
end $$;

-- ====================================================================
-- Veredito
-- ====================================================================
\echo '#### VEREDITO'
with expostas as (
  select c.oid, c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where c.relkind in('r','p') and n.nspname not in('pg_catalog','information_schema')
    and (has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE'))
), internas as (
  select c.oid, c.relrowsecurity, c.oid::regclass::text as nome from pg_class c
  where c.oid::regclass::text in('app_private.lot_code_claims','app_private.lot_ranges','app_private.lot_sequence_counters',
    'app_private.notification_log','app_private.organization_trials','auth.download_tickets','auth.mail_outbox','auth.recovery',
    'auth.sessions','auth.used_refresh','auth.users','storage.buckets')
)
select 'S1' as achado,
  case when (select reloptions is null or not ('security_invoker=true'=any(reloptions)) from pg_class where oid='public.accessible_synced_records'::regclass)
    then 'igual (view sem security_invoker; o filtro dela segue protegendo, ver S1.1 a S1.8)' else 'MUDOU' end as situacao
union all
select 'S3', case when (select bool_and(relforcerowsecurity) from expostas)
  and not exists(select 1 from pg_proc p join pg_roles r on r.oid=p.proowner join pg_namespace n on n.oid=p.pronamespace
                  where p.prosecdef and n.nspname in('public','auth','storage','app_private') and not (r.rolsuper or r.rolbypassrls))
  then 'corrigido ('||(select count(*) from expostas)||' tabelas expostas com FORCE; donos das funções definer são superusuário)'
  else 'NÃO corrigido ('||(select count(*) filter (where not relforcerowsecurity) from expostas)||' tabelas expostas sem FORCE)' end
union all
select 'S4', case when (select count(*) filter (where relrowsecurity) from internas)=12
  and not exists(select 1 from pg_policies p join internas i on i.nome=p.schemaname||'.'||p.tablename where not p.roles<@array['bopra_auth']::name[])
  then 'corrigido (12 de 12 tabelas internas com RLS; policies só para bopra_auth)'
  else 'NÃO corrigido ('||(select count(*) filter (where not relrowsecurity) from internas)||' tabelas internas sem RLS)' end;
