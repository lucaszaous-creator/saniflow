-- Índices de desempenho, medidos no volume 1× (427 mil registros).
--
-- Criados:
-- * synced_records_medicao_recente_idx: claim_temperature_alerts procura as
--   medições das últimas 6 horas e lia inteiro o índice (organization_id,
--   updated_at) de todas as entidades.
-- * synced_records_lote_vencimento_idx: o resumo de validades convertia
--   venceEmIso com ::date em cada lote (358 ms). A consulta passa a comparar o
--   texto AAAA-MM-DD, que ordena igual à data, e usa o índice.
--
-- Não criado: o índice com ((body->>'emMillis')::bigint). Um emMillis que não
-- seja inteiro (1.5e12, texto) faria o INSERT falhar e travaria a
-- sincronização. O histórico paginado usa o índice protegido de
-- app_private.record_event_at, na migration do snapshot recortado.
--
-- Removidos, sem consulta que os use (pg_stat_user_indexes no volume 10×:
-- idx_scan=0; nenhuma função ou rota filtra por essas colunas):
-- * synced_records_snapshot_parent_idx: repete as colunas da chave primária
--   (organization_id, entity, record_id), só que parcial.
-- * record_versions_unit_created_idx (44 MB no 1×): nada filtra o histórico por
--   unidade e data. A FK (organization_id, unit_id) só o usaria ao excluir uma
--   unidade, o que o produto não faz (a unidade é desativada).
-- * notification_log_sent_idx: nenhuma consulta filtra por sent_at.
--
-- Mantido: record_versions_change_idx. A unique (organization_id, change_id)
-- não o cobre: apply_portal_change_before_session procura a versão aceita por
-- change_id sem a organização.
begin;

create index synced_records_medicao_recente_idx on public.synced_records(updated_at)
  where entity='medicao' and not is_deleted;

create index synced_records_lote_vencimento_idx on public.synced_records((left(body->>'venceEmIso',10)))
  where entity='lote' and not is_deleted and not (body ? 'baixaEmMillis');

drop index public.synced_records_snapshot_parent_idx;
drop index public.record_versions_unit_created_idx;
drop index app_private.notification_log_sent_idx;

create or replace function app_private.claim_daily_expiry_digest(p_day date)
returns table(organization_id uuid, lotes jsonb, destinatarios text[])
language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
begin
  return query
  with candidatos as (
    select r.organization_id,
           jsonb_agg(jsonb_build_object('produto',coalesce(r.body->>'nomeDoProduto','Produto'),'codigo',coalesce(r.body->>'codigo',''),
             'unidade',u.name,'vence',r.body->>'venceEmIso') order by r.body->>'venceEmIso', r.body->>'nomeDoProduto') as lotes
      from public.synced_records r
      join public.units u on u.id=r.unit_id and u.active
     where r.entity='lote' and not r.is_deleted and not (r.body ? 'baixaEmMillis')
       and left(r.body->>'venceEmIso',10) between to_char(p_day-7,'YYYY-MM-DD') and to_char(p_day+1,'YYYY-MM-DD')
       and r.body->>'venceEmIso' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}'
       and coalesce(r.body->>'baixaMotivo','')=''
       and not exists (select 1 from app_private.notification_log l
                        where l.kind='validades' and l.organization_id=r.organization_id and l.ref=p_day::text)
     group by r.organization_id
  ), marcados as (
    insert into app_private.notification_log(kind,organization_id,ref)
    select 'validades', c.organization_id, p_day::text from candidatos c
    on conflict do nothing
    returning organization_id
  )
  select c.organization_id, c.lotes, app_private.notification_recipients(c.organization_id,'validades')
    from candidatos c join marcados k on k.organization_id=c.organization_id;
end $$;

commit;
