-- Observação e manutenção do PostgreSQL próprio (VPS de 4 GB).
--
-- * pg_stat_statements: o compose carrega a biblioteca em
--   shared_preload_libraries; a extensão expõe a view para achar consulta lenta
--   (só o superusuário lê: o select
--   que a extensão dá a public é revogado).
-- * autovacuum: synced_records e record_versions crescem sem parar. Com o
--   padrão (20% das linhas), o vacuum e o analyze passam semanas sem rodar e as
--   estatísticas envelhecem. Aqui disparam a 2% de linhas mortas e 1% de
--   linhas alteradas.
begin;

create extension if not exists pg_stat_statements with schema extensions;
-- A extensão pode já existir noutro schema (instalação antiga): revoga onde estiver.
do $$
declare s text;
begin
  select n.nspname into s from pg_extension e join pg_namespace n on n.oid=e.extnamespace
   where e.extname='pg_stat_statements';
  execute format('revoke all on %I.pg_stat_statements,%I.pg_stat_statements_info from public',s,s);
end $$;

alter table public.synced_records set(autovacuum_vacuum_scale_factor=0.02,autovacuum_analyze_scale_factor=0.01);
alter table public.record_versions set(autovacuum_vacuum_scale_factor=0.02,autovacuum_analyze_scale_factor=0.01);

commit;
