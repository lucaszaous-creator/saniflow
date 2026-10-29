-- Aprovação do gerente em checagem crítica (onda 3, item 10 de docs/plano-ondas-1-4.md).
--
-- Leitura de temperatura fora da faixa com ação corretiva fica "aguardando
-- aprovação" até a responsável técnica ou a nutricionista decidir: aprovar ou
-- devolver com motivo.
--
-- A decisão fica fora da medição de propósito. Medição com ação corretiva é
-- imutável (MEDICAO_IMUTAVEL, desde 20260927000000): a leitura e a ação são a
-- evidência e não mudam depois. Devolver quer dizer "a ação não bastou": a
-- equipe registra uma nova medição com a nova ação, e o histórico mostra as
-- duas. Quem decidiu vem da sessão (auth.uid()), nunca do corpo.

create table app_private.corrective_action_reviews (
  record_id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  unit_id uuid not null references public.units(id) on delete cascade,
  decision text not null check (decision in ('APROVADA','DEVOLVIDA')),
  reason text not null default '' check (length(reason) <= 300),
  decided_by uuid not null references auth.users(id),
  decided_at timestamptz not null default now(),
  version bigint not null default 1,
  check (decision = 'APROVADA' or length(btrim(reason)) >= 3)
);
create index corrective_action_reviews_org_idx on app_private.corrective_action_reviews(organization_id);
alter table app_private.corrective_action_reviews enable row level security;
alter table app_private.corrective_action_reviews force row level security;
revoke all on table app_private.corrective_action_reviews from public, anon, authenticated, service_role;

create function app_private.review_json(r app_private.corrective_action_reviews) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('registroId', r.record_id, 'unidadeId', r.unit_id, 'decisao', r.decision, 'motivo', r.reason,
    'decididoPorId', r.decided_by, 'decididoPorNome', coalesce((select nullif(btrim(p.display_name), '') from public.profiles p where p.id = r.decided_by), 'Gestão'),
    'decididoEmMillis', floor(extract(epoch from r.decided_at) * 1000)::bigint, 'versao', r.version);
$$;
revoke all on function app_private.review_json(app_private.corrective_action_reviews) from public, anon, authenticated, service_role;

-- Decisões das unidades que a pessoa pode ler (equipe e cliente veem as da unidade deles).
create function public.corrective_action_reviews(p_organization_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app_private.has_active_session() or not app_private.is_organization_member(p_organization_id) then
    raise exception using errcode = '42501', message = 'Revisões indisponíveis';
  end if;
  return coalesce((select jsonb_agg(app_private.review_json(r) order by r.decided_at desc)
    from app_private.corrective_action_reviews r
   where r.organization_id = p_organization_id and app_private.can_read_record(r.unit_id, 'medicao')), '[]'::jsonb);
end $$;

-- Decide sobre a ação de uma leitura. Versão 0 para a primeira decisão; mudar
-- de ideia (devolver uma aprovada, ou o contrário) usa a versão lida.
create function public.review_corrective_action(p_organization_id uuid, p_record_id uuid, p_base_version bigint, p_decision text, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare m record; atual bigint; v_reason text := btrim(coalesce(p_reason, '')); r app_private.corrective_action_reviews;
begin
  perform app_private.require_manager(p_organization_id);
  perform pg_advisory_xact_lock(hashtextextended('review:' || p_record_id::text, 0));
  select s.unit_id, s.body into m from public.synced_records s
   where s.organization_id = p_organization_id and s.entity = 'medicao' and s.record_id = p_record_id and not s.is_deleted;
  if m.unit_id is null then raise exception using errcode = '22023', message = 'NAO_ENCONTRADO'; end if;
  if coalesce(jsonb_typeof(m.body->'acaoCorretiva'), 'null') <> 'string' or btrim(m.body->>'acaoCorretiva') = '' then
    raise exception using errcode = '22023', message = 'APROVACAO_SEM_ACAO';
  end if;
  if p_decision not in ('APROVADA', 'DEVOLVIDA') then raise exception using errcode = '22023', message = 'APROVACAO_INVALIDA'; end if;
  if v_reason ~ '[[:cntrl:]]' or length(v_reason) > 300 or (p_decision = 'DEVOLVIDA' and length(v_reason) < 3) then
    raise exception using errcode = '22023', message = 'MOTIVO_OBRIGATORIO';
  end if;
  select version into atual from app_private.corrective_action_reviews where record_id = p_record_id;
  if coalesce(atual, 0) <> p_base_version then raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE'; end if;
  insert into app_private.corrective_action_reviews as t (record_id, organization_id, unit_id, decision, reason, decided_by, decided_at, version)
  values (p_record_id, p_organization_id, m.unit_id, p_decision, case when p_decision = 'DEVOLVIDA' then v_reason else '' end, auth.uid(), now(), 1)
  on conflict (record_id) do update set decision = excluded.decision, reason = excluded.reason, decided_by = auth.uid(),
    decided_at = now(), version = t.version + 1
  returning * into r;
  return app_private.review_json(r);
end $$;

revoke all on function public.corrective_action_reviews(uuid), public.review_corrective_action(uuid, uuid, bigint, text, text) from public, anon, service_role;
grant execute on function public.corrective_action_reviews(uuid), public.review_corrective_action(uuid, uuid, bigint, text, text) to authenticated;
