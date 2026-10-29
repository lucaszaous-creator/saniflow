-- G9 · Manutenção, chamados e calibração de termômetros (registro, sem hardware).
-- docs/varredura-concorrentes-2026-10-28.md.
--
-- Por equipamento (o registro `equipamento` de public.synced_records):
--   * plano preventivo: o que fazer, de quanto em quanto tempo e quando foi
--     feito pela última vez; a próxima data é calculada no núcleo
--     (core/manutencao), a partir da última realização;
--   * chamados: abertos por quem registra temperatura na unidade (equipe da
--     cozinha com o módulo e a gestão), com descrição, urgência e, se houver, a
--     leitura fora da faixa que motivou; ABERTO -> EM_ATENDIMENTO -> RESOLVIDO
--     (ou ABERTO -> RESOLVIDO), só pela gestão; resolver exige o que foi feito;
--   * calibrações de termômetro e instrumentos: data, padrão de referência,
--     desvio medido e tolerância; o banco decide se ficou dentro da tolerância
--     e calcula a próxima calibração. A calibração é evidência: depois de
--     gravada, só o certificado (um registro de Documentos da mesma unidade)
--     pode ser ligado ou trocado. Errou? Registre uma nova; a mais recente vale.
--
-- Não são registros sincronizados: não mudam a lista de tipos nem o banco do
-- app. Ficam em tabelas privadas da organização, com unidade e equipamento
-- conferidos no servidor (a unidade vem do próprio equipamento, nunca do
-- corpo), versão otimista (40001) e quem/quando sempre da sessão (T4).
-- Leitura: quem lê equipamentos da unidade (módulo temperaturas, ou a gestão).
--
-- Mostrar ao proprietário antes de rodar em banco real.

create table app_private.maintenance_plans (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  unit_id uuid not null references public.units(id) on delete cascade,
  equipment_id uuid not null,
  title text not null check (length(btrim(title)) between 2 and 160),
  periodicity text not null check (periodicity in ('SEMANAL','QUINZENAL','MENSAL','BIMESTRAL','TRIMESTRAL','SEMESTRAL','ANUAL')),
  starts_on date not null,
  last_done_on date,
  -- [{feitaEm, porId, porNome, registradaEmMillis, observacao}], as 50 mais recentes.
  history jsonb not null default '[]' check (jsonb_typeof(history) = 'array' and jsonb_array_length(history) <= 50),
  notes text not null default '' check (length(notes) <= 500),
  active boolean not null default true,
  version bigint not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);
create index maintenance_plans_org_idx on app_private.maintenance_plans(organization_id, unit_id);

create table app_private.maintenance_tickets (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  unit_id uuid not null references public.units(id) on delete cascade,
  equipment_id uuid not null,
  reading_id uuid,
  description text not null check (length(btrim(description)) between 10 and 1000),
  urgency text not null check (urgency in ('BAIXA','MEDIA','ALTA')),
  status text not null default 'ABERTO' check (status in ('ABERTO','EM_ATENDIMENTO','RESOLVIDO')),
  resolution text not null default '' check (length(resolution) <= 1000),
  opened_by uuid not null references auth.users(id),
  opened_at timestamptz not null default now(),
  started_by uuid references auth.users(id),
  started_at timestamptz,
  resolved_by uuid references auth.users(id),
  resolved_at timestamptz,
  version bigint not null default 1,
  updated_at timestamptz not null default now(),
  check (status <> 'RESOLVIDO' or (length(btrim(resolution)) >= 10 and resolved_by is not null and resolved_at is not null))
);
create index maintenance_tickets_org_idx on app_private.maintenance_tickets(organization_id, unit_id);

create table app_private.instrument_calibrations (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  unit_id uuid not null references public.units(id) on delete cascade,
  equipment_id uuid not null,
  instrument text not null default '' check (length(instrument) <= 120),
  calibrated_on date not null,
  reference_standard text not null check (length(btrim(reference_standard)) between 2 and 160),
  deviation_c numeric(4,2) not null check (deviation_c between -10 and 10),
  tolerance_c numeric(3,2) not null check (tolerance_c between 0.1 and 5),
  approved boolean not null,
  validity_months integer not null check (validity_months between 1 and 36),
  next_due_on date not null,
  certificate_document_id uuid,
  notes text not null default '' check (length(notes) <= 500),
  recorded_by uuid not null references auth.users(id),
  recorded_at timestamptz not null default now(),
  version bigint not null default 1,
  updated_at timestamptz not null default now(),
  -- A mesma regra do núcleo (RegraDeManutencao.dentroDaTolerancia e proximaCalibracao).
  check (approved = (abs(deviation_c) <= tolerance_c)),
  check (next_due_on = (calibrated_on + make_interval(months => validity_months))::date)
);
create index instrument_calibrations_org_idx on app_private.instrument_calibrations(organization_id, unit_id, equipment_id);

alter table app_private.maintenance_plans enable row level security;
alter table app_private.maintenance_plans force row level security;
alter table app_private.maintenance_tickets enable row level security;
alter table app_private.maintenance_tickets force row level security;
alter table app_private.instrument_calibrations enable row level security;
alter table app_private.instrument_calibrations force row level security;
revoke all on table app_private.maintenance_plans, app_private.maintenance_tickets, app_private.instrument_calibrations
  from public, anon, authenticated, service_role;

-- ── Apoio ─────────────────────────────────────────────────────────────────

-- Unidade do equipamento, se ele existe nesta organização e não foi excluído.
create function app_private.maintenance_equipment_unit(p_organization_id uuid, p_equipment_id uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select r.unit_id from public.synced_records r
   where r.organization_id = p_organization_id and r.entity = 'equipamento' and r.record_id = p_equipment_id and not r.is_deleted;
$$;

create function app_private.maintenance_person(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select nullif(btrim(p.display_name), '') from public.profiles p where p.id = p_user), 'Equipe');
$$;

create function app_private.maintenance_millis(p_value timestamptz) returns bigint
language sql stable set search_path = '' as $$
  select case when p_value is null then null else floor(extract(epoch from p_value) * 1000)::bigint end;
$$;

create function app_private.maintenance_equipment_name(p_organization_id uuid, p_equipment_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select nullif(btrim(r.body->>'nome'), '') from public.synced_records r
    where r.organization_id = p_organization_id and r.entity = 'equipamento' and r.record_id = p_equipment_id), 'Equipamento');
$$;

create function app_private.maintenance_today() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'America/Sao_Paulo')::date;
$$;

create function app_private.plan_json(p app_private.maintenance_plans) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'unidadeId', p.unit_id, 'equipamentoId', p.equipment_id,
    'equipamentoNome', app_private.maintenance_equipment_name(p.organization_id, p.equipment_id),
    'titulo', p.title, 'periodicidade', p.periodicity, 'inicio', p.starts_on, 'ultimaRealizacao', p.last_done_on,
    'realizacoes', p.history, 'observacoes', p.notes, 'ativo', p.active, 'versao', p.version);
$$;

create function app_private.ticket_json(t app_private.maintenance_tickets) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', t.id, 'unidadeId', t.unit_id, 'equipamentoId', t.equipment_id,
    'equipamentoNome', app_private.maintenance_equipment_name(t.organization_id, t.equipment_id),
    'medicaoId', t.reading_id,
    'medicaoLeitura', (select case when jsonb_typeof(r.body->'leitura') = 'number' then (r.body->>'leitura')::numeric end
      from public.synced_records r where r.organization_id = t.organization_id and r.entity = 'medicao' and r.record_id = t.reading_id),
    'medicaoEmMillis', (select case when jsonb_typeof(r.body->'emMillis') = 'number' then (r.body->>'emMillis')::bigint end
      from public.synced_records r where r.organization_id = t.organization_id and r.entity = 'medicao' and r.record_id = t.reading_id),
    'descricao', t.description, 'urgencia', t.urgency, 'situacao', t.status, 'resolucao', nullif(t.resolution, ''),
    'abertoPorId', t.opened_by, 'abertoPorNome', app_private.maintenance_person(t.opened_by), 'abertoEmMillis', app_private.maintenance_millis(t.opened_at),
    'atendimentoPorNome', case when t.started_by is null then null else app_private.maintenance_person(t.started_by) end,
    'atendimentoEmMillis', app_private.maintenance_millis(t.started_at),
    'resolvidoPorNome', case when t.resolved_by is null then null else app_private.maintenance_person(t.resolved_by) end,
    'resolvidoEmMillis', app_private.maintenance_millis(t.resolved_at),
    'versao', t.version);
$$;

create function app_private.calibration_json(c app_private.instrument_calibrations) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'unidadeId', c.unit_id, 'equipamentoId', c.equipment_id,
    'equipamentoNome', app_private.maintenance_equipment_name(c.organization_id, c.equipment_id),
    'instrumento', c.instrument, 'calibradoEm', c.calibrated_on, 'padraoDeReferencia', c.reference_standard,
    'desvioC', c.deviation_c, 'toleranciaC', c.tolerance_c, 'aprovada', c.approved, 'validadeMeses', c.validity_months,
    'proximaEm', c.next_due_on, 'certificadoDocumentoId', c.certificate_document_id,
    'certificadoTitulo', (select nullif(btrim(r.body->>'titulo'), '') from public.synced_records r
      where r.organization_id = c.organization_id and r.entity = 'documento' and r.record_id = c.certificate_document_id and not r.is_deleted),
    'observacoes', c.notes, 'registradaPorNome', app_private.maintenance_person(c.recorded_by),
    'registradaEmMillis', app_private.maintenance_millis(c.recorded_at), 'versao', c.version);
$$;

-- ── Leitura ───────────────────────────────────────────────────────────────

-- Planos, chamados e calibrações das unidades que a pessoa lê.
create function public.maintenance_overview(p_organization_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app_private.has_active_session() or not app_private.is_organization_member(p_organization_id) then
    raise exception using errcode = '42501', message = 'Manutenção indisponível';
  end if;
  return jsonb_build_object(
    'planos', coalesce((select jsonb_agg(app_private.plan_json(p) order by p.active desc, lower(p.title))
      from app_private.maintenance_plans p
     where p.organization_id = p_organization_id and app_private.can_read_record(p.unit_id, 'equipamento')), '[]'::jsonb),
    'chamados', coalesce((select jsonb_agg(app_private.ticket_json(t) order by (t.status = 'RESOLVIDO'), t.opened_at desc)
      from app_private.maintenance_tickets t
     where t.organization_id = p_organization_id and app_private.can_read_record(t.unit_id, 'equipamento')), '[]'::jsonb),
    'calibracoes', coalesce((select jsonb_agg(app_private.calibration_json(c) order by c.calibrated_on desc, c.recorded_at desc)
      from app_private.instrument_calibrations c
     where c.organization_id = p_organization_id and app_private.can_read_record(c.unit_id, 'equipamento')), '[]'::jsonb));
end $$;

-- ── Gravação ──────────────────────────────────────────────────────────────

-- Plano preventivo: só a gestão. `realizadaEm` registra uma realização (com
-- quem está na sessão) e move a última realização para a data mais recente.
create function public.save_maintenance_plan(p_organization_id uuid, p_id uuid, p_base_version bigint, p_body jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare atual app_private.maintenance_plans; v_equipment uuid; v_unit uuid; v_title text; v_period text; v_start date;
  v_done date; v_note text; v_history jsonb; p app_private.maintenance_plans;
begin
  perform app_private.require_manager(p_organization_id);
  perform pg_advisory_xact_lock(hashtextextended('maintenance:' || p_organization_id::text, 0));
  select * into atual from app_private.maintenance_plans where id = p_id;
  if atual.id is not null and atual.organization_id <> p_organization_id then raise exception using errcode = '42501', message = 'Gestão indisponível'; end if;
  v_equipment := coalesce(atual.equipment_id, app_private.json_uuid(p_body->'equipamentoId'));
  if atual.id is not null and p_body ? 'equipamentoId' and app_private.json_uuid(p_body->'equipamentoId') is distinct from atual.equipment_id then
    raise exception using errcode = '22023', message = 'PLANO_IMUTAVEL';
  end if;
  v_unit := coalesce(atual.unit_id, app_private.maintenance_equipment_unit(p_organization_id, v_equipment));
  if v_unit is null then raise exception using errcode = '22023', message = 'EQUIPAMENTO_INVALIDO'; end if;
  v_title := app_private.gestao_text(coalesce(p_body->>'titulo', atual.title), 160);
  if length(v_title) < 2 then raise exception using errcode = '22023', message = 'PLANO_TITULO_OBRIGATORIO'; end if;
  v_period := coalesce(p_body->>'periodicidade', atual.periodicity);
  if v_period is null or v_period not in ('SEMANAL','QUINZENAL','MENSAL','BIMESTRAL','TRIMESTRAL','SEMESTRAL','ANUAL') then
    raise exception using errcode = '22023', message = 'PLANO_PERIODICIDADE_INVALIDA';
  end if;
  v_start := case when p_body ? 'inicio' then app_private.json_date(p_body->'inicio') else atual.starts_on end;
  if v_start is null then raise exception using errcode = '22023', message = 'PLANO_INICIO_OBRIGATORIO'; end if;
  -- Repetição idêntica da criação (C1): "já aplicado", sem nova versão.
  if atual.id is not null and p_base_version = 0 and atual.version = 1 and atual.title = v_title and atual.periodicity = v_period
     and atual.starts_on = v_start and not (p_body ? 'realizadaEm') then
    return app_private.plan_json(atual);
  end if;
  if coalesce(atual.version, 0) <> p_base_version then raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE'; end if;
  v_history := coalesce(atual.history, '[]'::jsonb);
  v_done := atual.last_done_on;
  if p_body ? 'realizadaEm' then
    v_done := app_private.json_date(p_body->'realizadaEm');
    if v_done is null or v_done > app_private.maintenance_today() or v_done < app_private.maintenance_today() - 3660 then
      raise exception using errcode = '22023', message = 'PLANO_REALIZACAO_INVALIDA';
    end if;
    v_note := app_private.gestao_text(p_body->>'observacaoDaRealizacao', 300);
    v_history := jsonb_build_array(jsonb_build_object('feitaEm', v_done, 'porId', auth.uid(), 'porNome', app_private.maintenance_person(auth.uid()),
      'registradaEmMillis', app_private.maintenance_millis(now()), 'observacao', nullif(v_note, ''))) || v_history;
    if jsonb_array_length(v_history) > 50 then
      v_history := (select jsonb_agg(e order by i) from jsonb_array_elements(v_history) with ordinality as x(e, i) where i <= 50);
    end if;
    v_done := greatest(v_done, atual.last_done_on);
  end if;
  insert into app_private.maintenance_plans as t (id, organization_id, unit_id, equipment_id, title, periodicity, starts_on, last_done_on, history, notes, active, version, updated_at, updated_by)
  values (p_id, p_organization_id, v_unit, v_equipment, v_title, v_period, v_start, v_done, v_history,
    app_private.gestao_text(coalesce(p_body->>'observacoes', atual.notes), 500, true),
    coalesce((p_body->>'ativo')::boolean, atual.active, true), 1, now(), auth.uid())
  on conflict (id) do update set title = excluded.title, periodicity = excluded.periodicity, starts_on = excluded.starts_on,
    last_done_on = excluded.last_done_on, history = excluded.history, notes = excluded.notes, active = excluded.active,
    version = t.version + 1, updated_at = now(), updated_by = auth.uid()
  returning * into p;
  return app_private.plan_json(p);
end $$;

-- Chamado: abrir é de quem grava temperatura na unidade; o resto é da gestão.
create function public.save_maintenance_ticket(p_organization_id uuid, p_id uuid, p_base_version bigint, p_body jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare atual app_private.maintenance_tickets; v_equipment uuid; v_unit uuid; v_desc text; v_urgency text; v_reading uuid;
  v_status text; v_resolution text; t app_private.maintenance_tickets;
begin
  if not app_private.has_active_session() or not app_private.is_organization_member(p_organization_id) then
    raise exception using errcode = '42501', message = 'Manutenção indisponível';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('maintenance:' || p_organization_id::text, 0));
  select * into atual from app_private.maintenance_tickets where id = p_id;
  if atual.id is not null and atual.organization_id <> p_organization_id then raise exception using errcode = '42501', message = 'Manutenção indisponível'; end if;

  if atual.id is null or p_base_version = 0 then
    v_equipment := app_private.json_uuid(p_body->'equipamentoId');
    v_unit := app_private.maintenance_equipment_unit(p_organization_id, v_equipment);
    if v_unit is null or (p_body ? 'unidadeId' and app_private.json_uuid(p_body->'unidadeId') is distinct from v_unit) then
      raise exception using errcode = '22023', message = 'EQUIPAMENTO_INVALIDO';
    end if;
    if not app_private.can_write_unit(v_unit, 'temperaturas') then
      raise exception using errcode = '42501', message = 'Manutenção indisponível';
    end if;
    v_desc := app_private.gestao_text(p_body->>'descricao', 1000, true);
    if length(v_desc) < 10 then raise exception using errcode = '22023', message = 'CHAMADO_DESCRICAO_CURTA'; end if;
    v_urgency := p_body->>'urgencia';
    if v_urgency is null or v_urgency not in ('BAIXA','MEDIA','ALTA') then raise exception using errcode = '22023', message = 'CHAMADO_URGENCIA_INVALIDA'; end if;
    if coalesce(p_body->>'situacao', 'ABERTO') <> 'ABERTO' then raise exception using errcode = '22023', message = 'CHAMADO_TRANSICAO_INVALIDA'; end if;
    v_reading := app_private.json_uuid(p_body->'medicaoId');
    if coalesce(jsonb_typeof(p_body->'medicaoId'), 'null') <> 'null' and (v_reading is null or not exists (
        select 1 from public.synced_records r where r.organization_id = p_organization_id and r.unit_id = v_unit and r.entity = 'medicao'
           and r.record_id = v_reading and not r.is_deleted and r.body->>'equipamentoId' = v_equipment::text and r.body->'dentroDaFaixa' = 'false'::jsonb)) then
      raise exception using errcode = '22023', message = 'CHAMADO_LEITURA_INVALIDA';
    end if;
    if atual.id is not null then
      -- Repetição idêntica da abertura (C1): "já aplicado".
      if atual.opened_by = auth.uid() and atual.equipment_id = v_equipment and atual.description = v_desc and atual.urgency = v_urgency
         and atual.reading_id is not distinct from v_reading then
        return app_private.ticket_json(atual);
      end if;
      raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE';
    end if;
    insert into app_private.maintenance_tickets (id, organization_id, unit_id, equipment_id, reading_id, description, urgency, opened_by)
    values (p_id, p_organization_id, v_unit, v_equipment, v_reading, v_desc, v_urgency, auth.uid())
    returning * into t;
    return app_private.ticket_json(t);
  end if;

  perform app_private.require_manager(p_organization_id);
  if atual.version <> p_base_version then raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE'; end if;
  if atual.status = 'RESOLVIDO' then raise exception using errcode = '22023', message = 'CHAMADO_RESOLVIDO'; end if;
  if (p_body ? 'equipamentoId' and app_private.json_uuid(p_body->'equipamentoId') is distinct from atual.equipment_id)
     or (p_body ? 'descricao' and btrim(coalesce(p_body->>'descricao', '')) is distinct from atual.description)
     or (p_body ? 'medicaoId' and app_private.json_uuid(p_body->'medicaoId') is distinct from atual.reading_id) then
    raise exception using errcode = '22023', message = 'CHAMADO_IMUTAVEL';
  end if;
  v_urgency := coalesce(p_body->>'urgencia', atual.urgency);
  if v_urgency not in ('BAIXA','MEDIA','ALTA') then raise exception using errcode = '22023', message = 'CHAMADO_URGENCIA_INVALIDA'; end if;
  v_status := coalesce(p_body->>'situacao', atual.status);
  if v_status is distinct from atual.status and (atual.status, v_status) not in (('ABERTO','EM_ATENDIMENTO'), ('ABERTO','RESOLVIDO'), ('EM_ATENDIMENTO','RESOLVIDO')) then
    raise exception using errcode = '22023', message = 'CHAMADO_TRANSICAO_INVALIDA';
  end if;
  v_resolution := '';
  if v_status = 'RESOLVIDO' then
    v_resolution := app_private.gestao_text(p_body->>'resolucao', 1000, true);
    if length(v_resolution) < 10 then raise exception using errcode = '22023', message = 'CHAMADO_RESOLUCAO_OBRIGATORIA'; end if;
  end if;
  update app_private.maintenance_tickets set urgency = v_urgency, status = v_status, resolution = v_resolution,
    started_by = case when atual.status = 'ABERTO' and v_status = 'EM_ATENDIMENTO' then auth.uid() else started_by end,
    started_at = case when atual.status = 'ABERTO' and v_status = 'EM_ATENDIMENTO' then now() else started_at end,
    resolved_by = case when v_status = 'RESOLVIDO' then auth.uid() else null end,
    resolved_at = case when v_status = 'RESOLVIDO' then now() else null end,
    version = version + 1, updated_at = now()
   where id = p_id
  returning * into t;
  return app_private.ticket_json(t);
end $$;

-- Calibração: só a gestão. Os dados medidos não mudam depois de gravados;
-- o certificado pode ser ligado depois.
create function public.save_calibration(p_organization_id uuid, p_id uuid, p_base_version bigint, p_body jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare atual app_private.instrument_calibrations; v_equipment uuid; v_unit uuid; v_on date; v_standard text; v_instrument text;
  v_dev numeric; v_tol numeric; v_months integer; v_cert uuid; c app_private.instrument_calibrations; k text;
begin
  perform app_private.require_manager(p_organization_id);
  perform pg_advisory_xact_lock(hashtextextended('maintenance:' || p_organization_id::text, 0));
  select * into atual from app_private.instrument_calibrations where id = p_id;
  if atual.id is not null and atual.organization_id <> p_organization_id then raise exception using errcode = '42501', message = 'Gestão indisponível'; end if;
  v_equipment := coalesce(atual.equipment_id, app_private.json_uuid(p_body->'equipamentoId'));
  v_unit := coalesce(atual.unit_id, app_private.maintenance_equipment_unit(p_organization_id, v_equipment));
  if v_unit is null then raise exception using errcode = '22023', message = 'EQUIPAMENTO_INVALIDO'; end if;

  v_cert := case when p_body ? 'certificadoDocumentoId' then app_private.json_uuid(p_body->'certificadoDocumentoId') else atual.certificate_document_id end;
  if coalesce(jsonb_typeof(p_body->'certificadoDocumentoId'), 'null') <> 'null' and (v_cert is null or not exists (
      select 1 from public.synced_records r where r.organization_id = p_organization_id and r.unit_id = v_unit and r.entity = 'documento'
         and r.record_id = v_cert and not r.is_deleted)) then
    raise exception using errcode = '22023', message = 'CALIBRACAO_CERTIFICADO_INVALIDO';
  end if;

  if atual.id is not null and p_base_version > 0 then
    if atual.version <> p_base_version then raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE'; end if;
    foreach k in array array['equipamentoId','instrumento','calibradoEm','padraoDeReferencia','desvioC','toleranciaC','validadeMeses'] loop
      if p_body ? k then raise exception using errcode = '22023', message = 'CALIBRACAO_IMUTAVEL'; end if;
    end loop;
    update app_private.instrument_calibrations set certificate_document_id = v_cert,
      notes = app_private.gestao_text(coalesce(p_body->>'observacoes', atual.notes), 500, true), version = version + 1, updated_at = now()
     where id = p_id returning * into c;
    return app_private.calibration_json(c);
  end if;

  v_on := app_private.json_date(p_body->'calibradoEm');
  if v_on is null or v_on > app_private.maintenance_today() or v_on < app_private.maintenance_today() - 1830 then
    raise exception using errcode = '22023', message = 'CALIBRACAO_DATA_INVALIDA';
  end if;
  v_standard := app_private.gestao_text(p_body->>'padraoDeReferencia', 160);
  if length(v_standard) < 2 then raise exception using errcode = '22023', message = 'CALIBRACAO_PADRAO_OBRIGATORIO'; end if;
  v_instrument := app_private.gestao_text(p_body->>'instrumento', 120);
  if jsonb_typeof(p_body->'desvioC') is distinct from 'number' or (p_body->>'desvioC')::numeric not between -10 and 10 then
    raise exception using errcode = '22023', message = 'CALIBRACAO_DESVIO_INVALIDO';
  end if;
  if jsonb_typeof(p_body->'toleranciaC') is distinct from 'number' or (p_body->>'toleranciaC')::numeric not between 0.1 and 5 then
    raise exception using errcode = '22023', message = 'CALIBRACAO_TOLERANCIA_INVALIDA';
  end if;
  v_months := coalesce(app_private.try_bigint(p_body->>'validadeMeses'), 12)::integer;
  if (p_body ? 'validadeMeses' and jsonb_typeof(p_body->'validadeMeses') is distinct from 'number') or v_months not between 1 and 36
     or (p_body ? 'validadeMeses' and (p_body->>'validadeMeses')::numeric <> v_months) then
    raise exception using errcode = '22023', message = 'CALIBRACAO_VALIDADE_INVALIDA';
  end if;
  v_dev := round((p_body->>'desvioC')::numeric, 2);
  v_tol := round((p_body->>'toleranciaC')::numeric, 2);
  if atual.id is not null then
    -- Repetição idêntica (C1): "já aplicado".
    if atual.equipment_id = v_equipment and atual.calibrated_on = v_on and atual.reference_standard = v_standard
       and atual.deviation_c = v_dev and atual.tolerance_c = v_tol and atual.validity_months = v_months and atual.instrument = v_instrument then
      return app_private.calibration_json(atual);
    end if;
    raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE';
  end if;
  insert into app_private.instrument_calibrations (id, organization_id, unit_id, equipment_id, instrument, calibrated_on, reference_standard,
    deviation_c, tolerance_c, approved, validity_months, next_due_on, certificate_document_id, notes, recorded_by)
  values (p_id, p_organization_id, v_unit, v_equipment, v_instrument, v_on, v_standard, v_dev, v_tol, abs(v_dev) <= v_tol, v_months,
    (v_on + make_interval(months => v_months))::date, v_cert, app_private.gestao_text(p_body->>'observacoes', 500, true), auth.uid())
  returning * into c;
  return app_private.calibration_json(c);
end $$;

revoke all on function app_private.maintenance_equipment_unit(uuid, uuid), app_private.maintenance_person(uuid),
  app_private.maintenance_millis(timestamptz), app_private.maintenance_equipment_name(uuid, uuid), app_private.maintenance_today(),
  app_private.plan_json(app_private.maintenance_plans), app_private.ticket_json(app_private.maintenance_tickets),
  app_private.calibration_json(app_private.instrument_calibrations)
  from public, anon, authenticated, service_role;
revoke all on function public.maintenance_overview(uuid), public.save_maintenance_plan(uuid, uuid, bigint, jsonb),
  public.save_maintenance_ticket(uuid, uuid, bigint, jsonb), public.save_calibration(uuid, uuid, bigint, jsonb) from public, anon, service_role;
grant execute on function public.maintenance_overview(uuid), public.save_maintenance_plan(uuid, uuid, bigint, jsonb),
  public.save_maintenance_ticket(uuid, uuid, bigint, jsonb), public.save_calibration(uuid, uuid, bigint, jsonb) to authenticated;
