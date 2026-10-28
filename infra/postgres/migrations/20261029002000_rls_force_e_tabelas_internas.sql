-- Só RLS e policies (Teste 3, S3 e S4 da rodada de 28/10/2026).
--
-- Fica em infra/postgres/migrations, e não em infra/supabase/migrations, porque
-- o runner (api/scripts/migrate-postgres.mjs) aplica as migrations do supabase
-- ANTES de infra/postgres/platform.sql e esta migration precisa das tabelas que
-- a plataforma e as migrations nativas criam (auth.download_tickets,
-- auth.mail_outbox, app_private.organization_trials, notification_log).
--
-- S3: FORCE ROW LEVEL SECURITY nas tabelas expostas a anon/authenticated. O dono
-- delas e das funções SECURITY DEFINER é o postgres, superusuário na instalação
-- (POSTGRES_USER=postgres em infra/deploy/instalar.sh); superusuário sempre passa
-- por cima do RLS, então as funções do servidor não mudam. O FORCE passa a valer
-- se um dia o dono deixar de ser superusuário: aí o dono também obedece às
-- policies. Para não quebrar as funções do servidor em silêncio nesse caso, a
-- migration recusa rodar se algum dono não for superusuário nem bypassrls.
--
-- S4: RLS ligado, sem policy, nas 12 tabelas internas. Ninguém além do dono lê
-- ou grava nelas; as funções do servidor são SECURITY DEFINER do postgres. A
-- exceção é o bopra_auth (serviço de login), que acessa as tabelas de auth
-- direto (api/src/postgres/auth.js, backend.js, mail.js, maintenance.js): ele
-- recebe policies só para os comandos que o grant de hoje já dá, sobre todas as
-- linhas, como hoje (o login procura a conta por e-mail, a limpeza apaga sessões
-- vencidas de qualquer pessoa). Nenhum grant muda.
do $$
declare dono text;
begin
  select string_agg(distinct r.rolname, ', ') into dono
    from pg_class c join pg_namespace n on n.oid=c.relnamespace join pg_roles r on r.oid=c.relowner
   where n.nspname in ('public','auth','storage','app_private') and c.relkind in ('r','p','v')
     and not (r.rolsuper or r.rolbypassrls);
  if dono is null then
    select string_agg(distinct r.rolname, ', ') into dono
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace join pg_roles r on r.oid=p.proowner
     where n.nspname in ('public','auth','storage','app_private') and p.prosecdef
       and not (r.rolsuper or r.rolbypassrls);
  end if;
  if dono is not null then
    raise exception using errcode='42501',
      message='FORCE RLS recusado: dono sem superuser/bypassrls ('||dono||'); as funções SECURITY DEFINER dele passariam a obedecer às policies.';
  end if;
end $$;

-- S3 · tabelas com grant a anon/authenticated.
alter table public.organizations force row level security;
alter table public.profiles force row level security;
alter table public.organization_memberships force row level security;
alter table public.units force row level security;
alter table public.unit_memberships force row level security;
alter table public.synced_records force row level security;
alter table public.record_versions force row level security;
alter table public.audit_events force row level security;
alter table storage.objects force row level security;
alter table storage.object_data force row level security;

-- S4 · tabelas internas.
alter table app_private.lot_code_claims enable row level security;
alter table app_private.lot_ranges enable row level security;
alter table app_private.lot_sequence_counters enable row level security;
alter table app_private.notification_log enable row level security;
alter table app_private.organization_trials enable row level security;
alter table auth.download_tickets enable row level security;
alter table auth.mail_outbox enable row level security;
alter table auth.recovery enable row level security;
alter table auth.sessions enable row level security;
alter table auth.used_refresh enable row level security;
alter table auth.users enable row level security;
alter table storage.buckets enable row level security;

-- bopra_auth: exatamente o acesso de hoje, comando por comando do grant.
-- users, sessions, used_refresh, recovery, mail_outbox: select, insert, update, delete.
-- download_tickets: select, insert, delete (sem update, como o grant).
do $$
declare t text; cmd text;
begin
  foreach t in array array['users','sessions','used_refresh','recovery','mail_outbox','download_tickets'] loop
    foreach cmd in array array['select','insert','update','delete'] loop
      continue when t='download_tickets' and cmd='update';
      execute format(
        'create policy %I on auth.%I as permissive for %s to bopra_auth %s',
        'bopra_auth_'||cmd, t, cmd,
        case cmd when 'insert' then 'with check (true)'
                 when 'update' then 'using (true) with check (true)'
                 else 'using (true)' end);
    end loop;
  end loop;
end $$;
