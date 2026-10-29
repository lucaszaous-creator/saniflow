-- Financeiro da consultoria (varredura de concorrentes, G13).
--
-- Despesas por cliente (ou gerais, sem cliente), cobranças por cliente e mês a
-- partir do valor mensal dos contratos, custo da hora técnica da organização e
-- uma leitura com previsto, recebido, horas, custo das horas, despesas e margem
-- por cliente e mês.
--
-- Cobrança de contrato não precisa ser gerada antes: para cada mês em que o
-- contrato ativo vale em algum dia, a leitura devolve a cobrança PREVISTA com o
-- valor mensal e um id fixo (md5 de contrato + mês). A linha só passa a existir
-- na tabela quando a gestão registra um recebimento ou ajusta o valor; a partir
-- daí ela guarda o valor daquele mês, mesmo que o contrato mude depois.
--
-- Margem = previsto − minutos × custo da hora ÷ 60 − despesas do cliente no mês.
-- Os casos de core/src/test/resources/financeiro-casos.json conferem a conta
-- aqui (teste em Postgres real) e no portal (api/test/financeiro.test.js).
--
-- Mesmo modelo do resto da gestão: tabelas privadas, versão otimista (40001),
-- códigos em maiúsculas e só a gestão lê e grava.

create table app_private.consultancy_expenses (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  client_id uuid references app_private.consultancy_clients(id) on delete cascade,
  spent_on date not null,
  category text not null check (category in ('DESLOCAMENTO','MATERIAL','LABORATORIO','TERCEIROS','IMPOSTOS','OUTRO')),
  amount_cents bigint not null check (amount_cents between 1 and 10000000000),
  description text not null default '' check (length(description) <= 300),
  version bigint not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);
create index consultancy_expenses_org_date_idx on app_private.consultancy_expenses(organization_id, spent_on);
create index consultancy_expenses_client_idx on app_private.consultancy_expenses(client_id);

create table app_private.consultancy_receivables (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  client_id uuid not null references app_private.consultancy_clients(id) on delete cascade,
  contract_id uuid references app_private.consultancy_contracts(id) on delete set null,
  month date not null check (extract(day from month) = 1),
  origin text not null check (origin in ('CONTRATO','MANUAL')),
  expected_cents bigint not null check (expected_cents between 0 and 10000000000),
  adjusted boolean not null default false,
  status text not null check (status in ('PREVISTA','RECEBIDA')),
  received_cents bigint not null default 0 check (received_cents >= 0 and received_cents <= expected_cents),
  received_on date,
  notes text not null default '' check (length(notes) <= 300),
  version bigint not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id),
  check ((status = 'PREVISTA') = (received_cents = 0)),
  check ((received_cents = 0) = (received_on is null))
);
create unique index consultancy_receivables_contract_month_idx on app_private.consultancy_receivables(contract_id, month) where contract_id is not null;
create index consultancy_receivables_org_month_idx on app_private.consultancy_receivables(organization_id, month);
create index consultancy_receivables_client_idx on app_private.consultancy_receivables(client_id);

create table app_private.consultancy_finance_settings (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  hourly_cost_cents bigint not null default 0 check (hourly_cost_cents between 0 and 100000000),
  version bigint not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

alter table app_private.consultancy_expenses enable row level security;
alter table app_private.consultancy_expenses force row level security;
alter table app_private.consultancy_receivables enable row level security;
alter table app_private.consultancy_receivables force row level security;
alter table app_private.consultancy_finance_settings enable row level security;
alter table app_private.consultancy_finance_settings force row level security;
revoke all on table app_private.consultancy_expenses, app_private.consultancy_receivables, app_private.consultancy_finance_settings
  from public, anon, authenticated, service_role;

-- Cliente com despesa, cobrança avulsa ou recebimento registrado não é excluído
-- (arquiva-se), como já acontece com contrato e horas. Na exclusão da
-- organização inteira a trava não vale.
create function app_private.guard_client_finance() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.organizations where id = old.organization_id) then return old; end if;
  if exists (select 1 from app_private.consultancy_expenses where client_id = old.id)
     or exists (select 1 from app_private.consultancy_receivables where client_id = old.id and (received_cents > 0 or origin = 'MANUAL')) then
    raise exception using errcode = '22023', message = 'CLIENTE_COM_HISTORICO';
  end if;
  return old;
end $$;
revoke all on function app_private.guard_client_finance() from public, anon, authenticated, service_role;
create trigger consultancy_clients_finance_guard before delete on app_private.consultancy_clients
  for each row execute function app_private.guard_client_finance();

-- ── Conta da margem (a mesma do portal) ──────────────────────────────────

create function app_private.finance_hours_cost(p_minutes bigint, p_hourly_cents bigint) returns bigint
language sql immutable set search_path = '' as $$
  select round(coalesce(p_minutes, 0)::numeric * coalesce(p_hourly_cents, 0) / 60)::bigint;
$$;
create function app_private.finance_margin(p_expected bigint, p_minutes bigint, p_hourly_cents bigint, p_expenses bigint) returns bigint
language sql immutable set search_path = '' as $$
  select coalesce(p_expected, 0) - app_private.finance_hours_cost(p_minutes, p_hourly_cents) - coalesce(p_expenses, 0);
$$;
revoke all on function app_private.finance_hours_cost(bigint, bigint), app_private.finance_margin(bigint, bigint, bigint, bigint)
  from public, anon, authenticated, service_role;

-- ── Auxiliares ────────────────────────────────────────────────────────────

-- Id fixo da cobrança de um contrato num mês: a mesma em toda leitura, para a
-- versão otimista valer também na primeira gravação.
create function app_private.receivable_id(p_contract uuid, p_month date) returns uuid
language sql stable set search_path = '' as $$
  select md5('cobranca:' || p_contract::text || ':' || to_char(p_month, 'YYYY-MM'))::uuid;
$$;
revoke all on function app_private.receivable_id(uuid, date) from public, anon, authenticated, service_role;

create function app_private.finance_cents(p_value jsonb) returns bigint
language plpgsql immutable set search_path = '' as $$
declare v numeric;
begin
  if p_value is null or jsonb_typeof(p_value) <> 'number' then raise exception using errcode = '22023', message = 'VALOR_INVALIDO'; end if;
  v := (p_value #>> '{}')::numeric;
  if v <> trunc(v) or v < 0 or v > 10000000000 then raise exception using errcode = '22023', message = 'VALOR_INVALIDO'; end if;
  return v::bigint;
end $$;
revoke all on function app_private.finance_cents(jsonb) from public, anon, authenticated, service_role;

create function app_private.finance_month(p_value jsonb) returns date
language plpgsql immutable set search_path = '' as $$
begin
  if p_value is null or jsonb_typeof(p_value) <> 'string' or (p_value #>> '{}') !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception using errcode = '22023', message = 'MES_INVALIDO';
  end if;
  return ((p_value #>> '{}') || '-01')::date;
end $$;
revoke all on function app_private.finance_month(jsonb) from public, anon, authenticated, service_role;

create function app_private.receivable_json(r app_private.consultancy_receivables) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'clienteId', r.client_id, 'contratoId', r.contract_id, 'mes', to_char(r.month, 'YYYY-MM'),
    'previstoCentavos', r.expected_cents, 'recebidoCentavos', r.received_cents, 'recebidoEm', r.received_on,
    'situacao', case when r.received_cents = 0 then 'PREVISTA' when r.received_cents < r.expected_cents then 'PARCIAL' else 'RECEBIDA' end,
    'observacoes', r.notes, 'origem', r.origin, 'ajustada', r.adjusted, 'versao', r.version);
$$;
revoke all on function app_private.receivable_json(app_private.consultancy_receivables) from public, anon, authenticated, service_role;

create function app_private.expense_json(e app_private.consultancy_expenses) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', e.id, 'clienteId', e.client_id, 'data', e.spent_on, 'categoria', e.category,
    'valorCentavos', e.amount_cents, 'descricao', e.description, 'versao', e.version);
$$;
revoke all on function app_private.expense_json(app_private.consultancy_expenses) from public, anon, authenticated, service_role;

-- ── Leitura ───────────────────────────────────────────────────────────────

-- Os últimos p_months meses (1 a 12, contando o atual). Horas = visitas
-- encerradas nas unidades do cliente (como em consultancy_overview) + horas
-- lançadas. Despesas sem cliente saem em despesasGerais.
create function public.consultancy_finance(p_organization_id uuid, p_months integer default 6) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_inicio date; v_fim date; v_custo bigint; v_versao bigint;
begin
  perform app_private.require_manager(p_organization_id);
  if p_months is null or p_months < 1 or p_months > 12 then raise exception using errcode = '22023', message = 'MESES_INVALIDOS'; end if;
  v_inicio := (date_trunc('month', v_hoje) - make_interval(months => p_months - 1))::date;
  v_fim := (date_trunc('month', v_hoje) + interval '1 month' - interval '1 day')::date;
  select s.hourly_cost_cents, s.version into v_custo, v_versao from app_private.consultancy_finance_settings s where s.organization_id = p_organization_id;
  v_custo := coalesce(v_custo, 0);
  return (
    with meses as (
      select generate_series(v_inicio, v_fim, interval '1 month')::date as mes
    ),
    cobrancas as (
      select app_private.receivable_json(r) as j, r.client_id, r.month as mes, r.expected_cents, r.received_cents
        from app_private.consultancy_receivables r
       where r.organization_id = p_organization_id and r.month between v_inicio and v_fim
      union all
      select jsonb_build_object('id', app_private.receivable_id(k.id, m.mes), 'clienteId', k.client_id, 'contratoId', k.id, 'mes', to_char(m.mes, 'YYYY-MM'),
               'previstoCentavos', k.monthly_cents, 'recebidoCentavos', 0, 'recebidoEm', null, 'situacao', 'PREVISTA',
               'observacoes', '', 'origem', 'CONTRATO', 'ajustada', false, 'versao', 0),
             k.client_id, m.mes, k.monthly_cents, 0::bigint
        from app_private.consultancy_contracts k cross join meses m
       where k.organization_id = p_organization_id and k.active and k.monthly_cents > 0
         and k.starts_on <= (m.mes + interval '1 month' - interval '1 day')::date and (k.ends_on is null or k.ends_on >= m.mes)
         and not exists (select 1 from app_private.consultancy_receivables r where r.contract_id = k.id and r.month = m.mes)
    ),
    visitas as (
      select cu.client_id,
             date_trunc('month', to_timestamp((r.body->>'encerradaEmMillis')::numeric / 1000) at time zone 'America/Sao_Paulo')::date as mes,
             sum(greatest(0, least(720, round(((r.body->>'encerradaEmMillis')::numeric - (r.body->>'iniciadaEmMillis')::numeric) / 60000))))::bigint as minutos
        from public.synced_records r
        join app_private.consultancy_client_units cu on cu.unit_id = r.unit_id
       where r.organization_id = p_organization_id and r.entity = 'visita' and not r.is_deleted
         and jsonb_typeof(r.body->'encerradaEmMillis') = 'number' and jsonb_typeof(r.body->'iniciadaEmMillis') = 'number'
         and (to_timestamp((r.body->>'encerradaEmMillis')::numeric / 1000) at time zone 'America/Sao_Paulo')::date between v_inicio and v_fim
       group by 1, 2
    ),
    lancadas as (
      select h.client_id, date_trunc('month', h.work_date)::date as mes, sum(h.minutes)::bigint as minutos
        from app_private.consultancy_time_entries h
       where h.organization_id = p_organization_id and h.work_date between v_inicio and v_fim
       group by 1, 2
    ),
    gastos as (
      select e.client_id, date_trunc('month', e.spent_on)::date as mes, sum(e.amount_cents)::bigint as total
        from app_private.consultancy_expenses e
       where e.organization_id = p_organization_id and e.spent_on between v_inicio and v_fim
       group by 1, 2
    ),
    linhas as (
      select c.id as client_id, m.mes,
             coalesce((select sum(x.expected_cents) from cobrancas x where x.client_id = c.id and x.mes = m.mes), 0)::bigint as previsto,
             coalesce((select sum(x.received_cents) from cobrancas x where x.client_id = c.id and x.mes = m.mes), 0)::bigint as recebido,
             coalesce((select sum(greatest(0, x.expected_cents - x.received_cents)) from cobrancas x where x.client_id = c.id and x.mes = m.mes), 0)::bigint as aberto,
             (coalesce(v.minutos, 0) + coalesce(l.minutos, 0))::bigint as minutos,
             coalesce(gs.total, 0)::bigint as despesas
        from app_private.consultancy_clients c
        cross join meses m
        left join visitas v on v.client_id = c.id and v.mes = m.mes
        left join lancadas l on l.client_id = c.id and l.mes = m.mes
        left join gastos gs on gs.client_id = c.id and gs.mes = m.mes
       where c.organization_id = p_organization_id
    )
    select jsonb_build_object(
      'meses', (select jsonb_agg(to_char(mes, 'YYYY-MM') order by mes) from meses),
      'custoHoraCentavos', v_custo,
      'ajustesVersao', coalesce(v_versao, 0),
      'porCliente', coalesce((select jsonb_agg(jsonb_build_object(
          'clienteId', client_id, 'mes', to_char(mes, 'YYYY-MM'), 'previstoCentavos', previsto, 'recebidoCentavos', recebido,
          'emAbertoCentavos', aberto, 'minutos', minutos, 'custoHorasCentavos', app_private.finance_hours_cost(minutos, v_custo),
          'despesasCentavos', despesas, 'margemCentavos', app_private.finance_margin(previsto, minutos, v_custo, despesas)
        ) order by client_id, mes) from linhas), '[]'::jsonb),
      'despesasGerais', coalesce((select jsonb_agg(jsonb_build_object('mes', to_char(mes, 'YYYY-MM'), 'despesasCentavos', total) order by mes)
          from gastos where client_id is null), '[]'::jsonb),
      'cobrancas', coalesce((select jsonb_agg(j order by mes desc, client_id) from cobrancas), '[]'::jsonb),
      'despesas', coalesce((select jsonb_agg(app_private.expense_json(e) order by e.spent_on desc, e.updated_at desc)
          from app_private.consultancy_expenses e where e.organization_id = p_organization_id and e.spent_on between v_inicio and v_fim), '[]'::jsonb)
    )
  );
end $$;

-- ── Gravação ──────────────────────────────────────────────────────────────

create function public.save_consultancy_expense(p_organization_id uuid, p_id uuid, p_base_version bigint, p_body jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare atual bigint; v_cliente uuid; v_data date; v_categoria text; v_valor bigint; s app_private.consultancy_expenses;
begin
  perform app_private.require_manager(p_organization_id);
  perform pg_advisory_xact_lock(hashtextextended('consultancy:' || p_organization_id::text, 0));
  select version into atual from app_private.consultancy_expenses where id = p_id and organization_id = p_organization_id;
  if atual is null and exists (select 1 from app_private.consultancy_expenses where id = p_id) then
    raise exception using errcode = '42501', message = 'Gestão indisponível';
  end if;
  if coalesce(atual, 0) <> p_base_version then raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE'; end if;
  v_cliente := app_private.json_uuid(p_body->'clienteId');
  if v_cliente is not null and not exists (select 1 from app_private.consultancy_clients where id = v_cliente and organization_id = p_organization_id) then
    raise exception using errcode = '22023', message = 'CLIENTE_INVALIDO';
  end if;
  v_data := app_private.json_date(p_body->'data');
  if v_data is null or v_data > (now() at time zone 'America/Sao_Paulo')::date + 1 then raise exception using errcode = '22023', message = 'DATA_INVALIDA'; end if;
  v_categoria := coalesce(p_body->>'categoria', '');
  if v_categoria not in ('DESLOCAMENTO','MATERIAL','LABORATORIO','TERCEIROS','IMPOSTOS','OUTRO') then
    raise exception using errcode = '22023', message = 'CATEGORIA_INVALIDA';
  end if;
  v_valor := app_private.finance_cents(p_body->'valorCentavos');
  if v_valor < 1 then raise exception using errcode = '22023', message = 'VALOR_INVALIDO'; end if;
  insert into app_private.consultancy_expenses as t (id, organization_id, client_id, spent_on, category, amount_cents, description, version, updated_at, updated_by)
  values (p_id, p_organization_id, v_cliente, v_data, v_categoria, v_valor, app_private.gestao_text(p_body->>'descricao', 300), 1, now(), auth.uid())
  on conflict (id) do update set client_id = excluded.client_id, spent_on = excluded.spent_on, category = excluded.category,
    amount_cents = excluded.amount_cents, description = excluded.description, version = t.version + 1, updated_at = now(), updated_by = auth.uid()
  returning * into s;
  return app_private.expense_json(s);
end $$;

-- Cobrança: de contrato (id fixo de contrato + mês) ou avulsa (id livre, com
-- cliente e valor). Registrar recebimento grava valor e data; recebido menor
-- que o previsto é recebimento parcial; zero volta para PREVISTA.
create function public.save_consultancy_receivable(p_organization_id uuid, p_id uuid, p_base_version bigint, p_body jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  atual app_private.consultancy_receivables; k app_private.consultancy_contracts; s app_private.consultancy_receivables;
  v_cliente uuid; v_contrato uuid; v_mes date; v_origem text; v_previsto bigint; v_ajustada boolean; v_recebido bigint; v_data date; v_notas text;
begin
  perform app_private.require_manager(p_organization_id);
  perform pg_advisory_xact_lock(hashtextextended('consultancy:' || p_organization_id::text, 0));
  select * into atual from app_private.consultancy_receivables where id = p_id;
  if atual.id is not null and atual.organization_id <> p_organization_id then raise exception using errcode = '42501', message = 'Gestão indisponível'; end if;
  if coalesce(atual.version, 0) <> p_base_version then raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE'; end if;
  if atual.id is not null then
    v_cliente := atual.client_id; v_contrato := atual.contract_id; v_mes := atual.month; v_origem := atual.origin;
    if v_contrato is not null then select * into k from app_private.consultancy_contracts where id = v_contrato; end if;
  else
    v_mes := app_private.finance_month(p_body->'mes');
    v_contrato := app_private.json_uuid(p_body->'contratoId');
    if v_contrato is not null then
      select * into k from app_private.consultancy_contracts where id = v_contrato and organization_id = p_organization_id;
      if k.id is null or p_id <> app_private.receivable_id(k.id, v_mes) then raise exception using errcode = '22023', message = 'COBRANCA_INVALIDA'; end if;
      if k.starts_on > (v_mes + interval '1 month' - interval '1 day')::date or (k.ends_on is not null and k.ends_on < v_mes) then
        raise exception using errcode = '22023', message = 'COBRANCA_FORA_DO_CONTRATO';
      end if;
      v_cliente := k.client_id; v_origem := 'CONTRATO';
    else
      v_cliente := app_private.json_uuid(p_body->'clienteId');
      if v_cliente is null or not exists (select 1 from app_private.consultancy_clients where id = v_cliente and organization_id = p_organization_id) then
        raise exception using errcode = '22023', message = 'CLIENTE_INVALIDO';
      end if;
      v_origem := 'MANUAL';
    end if;
  end if;
  if p_body ? 'previstoCentavos' then
    v_previsto := app_private.finance_cents(p_body->'previstoCentavos');
    v_ajustada := v_origem = 'CONTRATO' and v_previsto <> coalesce(k.monthly_cents, v_previsto);
  else
    v_previsto := coalesce(atual.expected_cents, k.monthly_cents);
    v_ajustada := coalesce(atual.adjusted, false);
  end if;
  if v_previsto is null or (v_origem = 'MANUAL' and v_previsto < 1) then raise exception using errcode = '22023', message = 'VALOR_INVALIDO'; end if;
  v_recebido := case when p_body ? 'recebidoCentavos' then app_private.finance_cents(p_body->'recebidoCentavos') else coalesce(atual.received_cents, 0) end;
  if v_recebido > v_previsto then raise exception using errcode = '22023', message = 'RECEBIDO_MAIOR_QUE_PREVISTO'; end if;
  v_data := case when p_body ? 'recebidoEm' then app_private.json_date(p_body->'recebidoEm') else atual.received_on end;
  if v_recebido = 0 then v_data := null;
  elsif v_data is null or v_data > (now() at time zone 'America/Sao_Paulo')::date + 1 then
    raise exception using errcode = '22023', message = 'DATA_INVALIDA';
  end if;
  v_notas := case when p_body ? 'observacoes' then app_private.gestao_text(p_body->>'observacoes', 300, true) else coalesce(atual.notes, '') end;
  insert into app_private.consultancy_receivables as t (id, organization_id, client_id, contract_id, month, origin, expected_cents, adjusted, status,
    received_cents, received_on, notes, version, updated_at, updated_by)
  values (p_id, p_organization_id, v_cliente, v_contrato, v_mes, v_origem, v_previsto, v_ajustada,
          case when v_recebido > 0 then 'RECEBIDA' else 'PREVISTA' end, v_recebido, v_data, v_notas, 1, now(), auth.uid())
  on conflict (id) do update set expected_cents = excluded.expected_cents, adjusted = excluded.adjusted, status = excluded.status,
    received_cents = excluded.received_cents, received_on = excluded.received_on, notes = excluded.notes,
    version = t.version + 1, updated_at = now(), updated_by = auth.uid()
  returning * into s;
  return app_private.receivable_json(s);
end $$;

create function public.save_consultancy_finance_settings(p_organization_id uuid, p_base_version bigint, p_body jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare atual bigint; v_custo bigint; s app_private.consultancy_finance_settings;
begin
  perform app_private.require_manager(p_organization_id);
  perform pg_advisory_xact_lock(hashtextextended('consultancy:' || p_organization_id::text, 0));
  select version into atual from app_private.consultancy_finance_settings where organization_id = p_organization_id;
  if coalesce(atual, 0) <> p_base_version then raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE'; end if;
  v_custo := app_private.finance_cents(p_body->'custoHoraCentavos');
  if v_custo > 100000000 then raise exception using errcode = '22023', message = 'VALOR_INVALIDO'; end if;
  insert into app_private.consultancy_finance_settings as t (organization_id, hourly_cost_cents, version, updated_at, updated_by)
  values (p_organization_id, v_custo, 1, now(), auth.uid())
  on conflict (organization_id) do update set hourly_cost_cents = excluded.hourly_cost_cents, version = t.version + 1, updated_at = now(), updated_by = auth.uid()
  returning * into s;
  return jsonb_build_object('custoHoraCentavos', s.hourly_cost_cents, 'versao', s.version);
end $$;

-- Excluir despesa; excluir cobrança de contrato a devolve ao valor do contrato
-- (volta a ser PREVISTA, versão 0); cobrança avulsa sai da lista.
create function public.delete_consultancy_finance_record(p_organization_id uuid, p_kind text, p_id uuid, p_base_version bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare atual bigint;
begin
  perform app_private.require_manager(p_organization_id);
  perform pg_advisory_xact_lock(hashtextextended('consultancy:' || p_organization_id::text, 0));
  if p_kind = 'despesa' then
    select version into atual from app_private.consultancy_expenses where id = p_id and organization_id = p_organization_id;
    if atual is null then raise exception using errcode = '22023', message = 'NAO_ENCONTRADO'; end if;
    if atual <> p_base_version then raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE'; end if;
    delete from app_private.consultancy_expenses where id = p_id;
  elsif p_kind = 'cobranca' then
    select version into atual from app_private.consultancy_receivables where id = p_id and organization_id = p_organization_id;
    if atual is null then raise exception using errcode = '22023', message = 'NAO_ENCONTRADO'; end if;
    if atual <> p_base_version then raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE'; end if;
    delete from app_private.consultancy_receivables where id = p_id;
  else
    raise exception using errcode = '22023', message = 'TIPO_INVALIDO';
  end if;
end $$;

revoke all on function public.consultancy_finance(uuid, integer), public.save_consultancy_expense(uuid, uuid, bigint, jsonb),
  public.save_consultancy_receivable(uuid, uuid, bigint, jsonb), public.save_consultancy_finance_settings(uuid, bigint, jsonb),
  public.delete_consultancy_finance_record(uuid, text, uuid, bigint) from public, anon, service_role;
grant execute on function public.consultancy_finance(uuid, integer), public.save_consultancy_expense(uuid, uuid, bigint, jsonb),
  public.save_consultancy_receivable(uuid, uuid, bigint, jsonb), public.save_consultancy_finance_settings(uuid, bigint, jsonb),
  public.delete_consultancy_finance_record(uuid, text, uuid, bigint) to authenticated;
