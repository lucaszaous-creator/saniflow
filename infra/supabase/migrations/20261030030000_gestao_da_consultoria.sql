-- Gestão da consultoria (onda 2, itens 5, 6 e 7 de docs/plano-ondas-1-4.md).
--
-- Clientes (quem paga) agrupam unidades; contratos dizem vigência, valor e o que
-- foi combinado por mês (visitas e horas); lançamentos de horas registram o
-- trabalho fora da visita; fornecedores guardam os documentos com validade.
--
-- Não são registros sincronizados da unidade: são dados da gestão da
-- organização, sem uso offline na cozinha. Ficam em tabelas privadas, com
-- versão otimista (40001 quando outra pessoa gravou antes) e só a gestão lê e
-- grava. A exceção é a lista de fornecedores ativos, que toda a equipe lê
-- (é com ela que a cozinha confere quem entregou).

create table app_private.consultancy_clients (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (length(btrim(name)) between 2 and 160),
  document text not null default '' check (document = '' or document ~ '^[0-9]{11}$' or document ~ '^[0-9]{14}$'),
  contact_name text not null default '' check (length(contact_name) <= 120),
  contact_email text not null default '' check (length(contact_email) <= 160),
  contact_phone text not null default '' check (length(contact_phone) <= 40),
  notes text not null default '' check (length(notes) <= 1000),
  active boolean not null default true,
  version bigint not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);
create index consultancy_clients_org_idx on app_private.consultancy_clients(organization_id);

-- Cada unidade pertence a no máximo um cliente.
create table app_private.consultancy_client_units (
  unit_id uuid primary key references public.units(id) on delete cascade,
  client_id uuid not null references app_private.consultancy_clients(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade
);
create index consultancy_client_units_client_idx on app_private.consultancy_client_units(client_id);

create table app_private.consultancy_contracts (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  client_id uuid not null references app_private.consultancy_clients(id) on delete cascade,
  title text not null check (length(btrim(title)) between 2 and 160),
  starts_on date not null,
  ends_on date check (ends_on is null or ends_on >= starts_on),
  monthly_cents bigint not null default 0 check (monthly_cents between 0 and 10000000000),
  visits_per_month integer not null default 0 check (visits_per_month between 0 and 60),
  hours_per_month numeric(6,2) not null default 0 check (hours_per_month between 0 and 744),
  auto_renew boolean not null default false,
  notes text not null default '' check (length(notes) <= 1000),
  active boolean not null default true,
  version bigint not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);
create index consultancy_contracts_org_idx on app_private.consultancy_contracts(organization_id);

create table app_private.consultancy_time_entries (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  client_id uuid not null references app_private.consultancy_clients(id) on delete cascade,
  unit_id uuid references public.units(id) on delete set null,
  work_date date not null,
  minutes integer not null check (minutes between 1 and 1440),
  kind text not null check (kind in ('remoto','deslocamento','documentacao','treinamento','reuniao','outro')),
  description text not null default '' check (length(description) <= 300),
  author_id uuid references auth.users(id),
  version bigint not null default 1,
  updated_at timestamptz not null default now()
);
create index consultancy_time_entries_org_date_idx on app_private.consultancy_time_entries(organization_id, work_date);

create table app_private.consultancy_suppliers (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (length(btrim(name)) between 2 and 160),
  cnpj text not null default '' check (cnpj = '' or cnpj ~ '^[0-9]{14}$'),
  contact text not null default '' check (length(contact) <= 160),
  categories text[] not null default '{}' check (cardinality(categories) <= 10),
  -- [{tipo, numero, validade}] — validade nula é documento sem vencimento.
  documents jsonb not null default '[]' check (jsonb_typeof(documents) = 'array' and jsonb_array_length(documents) <= 20),
  notes text not null default '' check (length(notes) <= 1000),
  active boolean not null default true,
  version bigint not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);
create index consultancy_suppliers_org_idx on app_private.consultancy_suppliers(organization_id);

alter table app_private.consultancy_clients enable row level security;
alter table app_private.consultancy_clients force row level security;
alter table app_private.consultancy_client_units enable row level security;
alter table app_private.consultancy_client_units force row level security;
alter table app_private.consultancy_contracts enable row level security;
alter table app_private.consultancy_contracts force row level security;
alter table app_private.consultancy_time_entries enable row level security;
alter table app_private.consultancy_time_entries force row level security;
alter table app_private.consultancy_suppliers enable row level security;
alter table app_private.consultancy_suppliers force row level security;
revoke all on table app_private.consultancy_clients, app_private.consultancy_client_units, app_private.consultancy_contracts,
  app_private.consultancy_time_entries, app_private.consultancy_suppliers from public, anon, authenticated, service_role;

-- Texto de uma linha (ou parágrafo curto), sem caracteres de controle além de quebra de linha.
create function app_private.gestao_text(p_value text, p_max integer, p_multiline boolean default false) returns text
language plpgsql immutable set search_path = '' as $$
declare v text := btrim(coalesce(p_value, ''));
begin
  if (not p_multiline and v ~ '[[:cntrl:]]') or (p_multiline and regexp_replace(v, '[\n\r\t]', '', 'g') ~ '[[:cntrl:]]') then
    raise exception using errcode = '22023', message = 'TEXTO_INVALIDO';
  end if;
  if length(v) > p_max then raise exception using errcode = '22023', message = 'TEXTO_LONGO'; end if;
  return v;
end $$;
revoke all on function app_private.gestao_text(text, integer, boolean) from public, anon, authenticated, service_role;

create function app_private.require_manager(p_organization_id uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app_private.has_active_session() or not app_private.is_organization_manager(p_organization_id) then
    raise exception using errcode = '42501', message = 'Gestão indisponível';
  end if;
end $$;
revoke all on function app_private.require_manager(uuid) from public, anon, authenticated, service_role;

create function app_private.json_date(p_value jsonb) returns date
language plpgsql immutable set search_path = '' as $$
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then return null; end if;
  if jsonb_typeof(p_value) <> 'string' or (p_value #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception using errcode = '22023', message = 'DATA_INVALIDA';
  end if;
  return (p_value #>> '{}')::date;
exception when datetime_field_overflow or invalid_datetime_format then
  raise exception using errcode = '22023', message = 'DATA_INVALIDA';
end $$;
revoke all on function app_private.json_date(jsonb) from public, anon, authenticated, service_role;

-- ── Leitura ───────────────────────────────────────────────────────────────

-- Tudo o que a área "Clientes e contratos" mostra, numa leitura só. Horas de
-- visita vêm das visitas encerradas (início ao encerramento), por cliente e
-- mês, nos últimos seis meses; as horas lançadas vêm dos lançamentos.
create function public.consultancy_overview(p_organization_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_desde date := (date_trunc('month', now() at time zone 'America/Sao_Paulo') - interval '5 months')::date;
begin
  perform app_private.require_manager(p_organization_id);
  return jsonb_build_object(
    'clientes', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'nome', c.name, 'documento', c.document, 'contatoNome', c.contact_name, 'contatoEmail', c.contact_email,
        'contatoTelefone', c.contact_phone, 'observacoes', c.notes, 'ativo', c.active, 'versao', c.version,
        'unidades', coalesce((select jsonb_agg(cu.unit_id order by cu.unit_id) from app_private.consultancy_client_units cu where cu.client_id = c.id), '[]'::jsonb)
      ) order by c.active desc, lower(c.name)) from app_private.consultancy_clients c where c.organization_id = p_organization_id), '[]'::jsonb),
    'contratos', coalesce((select jsonb_agg(jsonb_build_object(
        'id', k.id, 'clienteId', k.client_id, 'titulo', k.title, 'inicio', k.starts_on, 'fim', k.ends_on,
        'valorMensalCentavos', k.monthly_cents, 'visitasPorMes', k.visits_per_month, 'horasPorMes', k.hours_per_month,
        'renovacaoAutomatica', k.auto_renew, 'observacoes', k.notes, 'ativo', k.active, 'versao', k.version
      ) order by k.ends_on nulls last, k.title) from app_private.consultancy_contracts k where k.organization_id = p_organization_id), '[]'::jsonb),
    'horas', coalesce((select jsonb_agg(jsonb_build_object(
        'id', h.id, 'clienteId', h.client_id, 'unidadeId', h.unit_id, 'data', h.work_date, 'minutos', h.minutes,
        'tipo', h.kind, 'descricao', h.description, 'autorId', h.author_id, 'versao', h.version
      ) order by h.work_date desc, h.updated_at desc) from app_private.consultancy_time_entries h
       where h.organization_id = p_organization_id and h.work_date >= v_desde), '[]'::jsonb),
    'visitasPorMes', coalesce((select jsonb_agg(jsonb_build_object('clienteId', x.client_id, 'mes', x.mes, 'visitas', x.visitas, 'minutos', x.minutos) order by x.mes, x.client_id)
       from (
         select cu.client_id, to_char(to_timestamp((r.body->>'encerradaEmMillis')::numeric / 1000) at time zone 'America/Sao_Paulo', 'YYYY-MM') as mes,
                count(*) as visitas,
                sum(greatest(0, least(720, round(((r.body->>'encerradaEmMillis')::numeric - (r.body->>'iniciadaEmMillis')::numeric) / 60000))))::integer as minutos
           from public.synced_records r
           join app_private.consultancy_client_units cu on cu.unit_id = r.unit_id
          where r.organization_id = p_organization_id and r.entity = 'visita' and not r.is_deleted
            and jsonb_typeof(r.body->'encerradaEmMillis') = 'number' and jsonb_typeof(r.body->'iniciadaEmMillis') = 'number'
            and (to_timestamp((r.body->>'encerradaEmMillis')::numeric / 1000) at time zone 'America/Sao_Paulo')::date >= v_desde
          group by 1, 2
       ) x), '[]'::jsonb),
    'fornecedores', coalesce((select jsonb_agg(app_private.supplier_json(s) order by s.active desc, lower(s.name))
       from app_private.consultancy_suppliers s where s.organization_id = p_organization_id), '[]'::jsonb)
  );
end $$;

create function app_private.supplier_json(s app_private.consultancy_suppliers) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'nome', s.name, 'cnpj', s.cnpj, 'contato', s.contact, 'categorias', to_jsonb(s.categories),
    'documentos', s.documents, 'observacoes', s.notes, 'ativo', s.active, 'versao', s.version);
$$;
revoke all on function app_private.supplier_json(app_private.consultancy_suppliers) from public, anon, authenticated, service_role;

-- Fornecedores ativos para toda a equipe (app e portal), sem observações internas.
create function public.organization_suppliers(p_organization_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app_private.has_active_session() or not app_private.is_organization_member(p_organization_id) then
    raise exception using errcode = '42501', message = 'Fornecedores indisponíveis';
  end if;
  return coalesce((select jsonb_agg(app_private.supplier_json(s) - 'observacoes' order by lower(s.name))
    from app_private.consultancy_suppliers s where s.organization_id = p_organization_id and s.active), '[]'::jsonb);
end $$;

-- ── Gravação ──────────────────────────────────────────────────────────────

create function public.save_consultancy_client(p_organization_id uuid, p_id uuid, p_base_version bigint, p_body jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare atual bigint; v_nome text; v_doc text; v_unidades uuid[];
begin
  perform app_private.require_manager(p_organization_id);
  perform pg_advisory_xact_lock(hashtextextended('consultancy:' || p_organization_id::text, 0));
  select version into atual from app_private.consultancy_clients where id = p_id and organization_id = p_organization_id;
  if atual is null and exists (select 1 from app_private.consultancy_clients where id = p_id) then
    raise exception using errcode = '42501', message = 'Gestão indisponível';
  end if;
  if coalesce(atual, 0) <> p_base_version then raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE'; end if;
  v_nome := app_private.gestao_text(p_body->>'nome', 160);
  if length(v_nome) < 2 then raise exception using errcode = '22023', message = 'NOME_OBRIGATORIO'; end if;
  v_doc := regexp_replace(coalesce(p_body->>'documento', ''), '\D', '', 'g');
  if v_doc <> '' and length(v_doc) not in (11, 14) then raise exception using errcode = '22023', message = 'DOCUMENTO_INVALIDO'; end if;
  if p_body ? 'unidades' and jsonb_typeof(p_body->'unidades') <> 'array' then raise exception using errcode = '22023', message = 'UNIDADES_INVALIDAS'; end if;
  begin
    select coalesce(array_agg(distinct value::uuid), '{}') into v_unidades from jsonb_array_elements_text(coalesce(p_body->'unidades', '[]'));
  exception when invalid_text_representation then raise exception using errcode = '22023', message = 'UNIDADES_INVALIDAS';
  end;
  if exists (select 1 from unnest(v_unidades) u where not exists (select 1 from public.units x where x.id = u and x.organization_id = p_organization_id)) then
    raise exception using errcode = '22023', message = 'UNIDADES_INVALIDAS';
  end if;
  insert into app_private.consultancy_clients as t (id, organization_id, name, document, contact_name, contact_email, contact_phone, notes, active, version, updated_at, updated_by)
  values (p_id, p_organization_id, v_nome, v_doc,
          app_private.gestao_text(p_body->>'contatoNome', 120), app_private.gestao_text(p_body->>'contatoEmail', 160),
          app_private.gestao_text(p_body->>'contatoTelefone', 40), app_private.gestao_text(p_body->>'observacoes', 1000, true),
          coalesce((p_body->>'ativo')::boolean, true), 1, now(), auth.uid())
  on conflict (id) do update set name = excluded.name, document = excluded.document, contact_name = excluded.contact_name,
    contact_email = excluded.contact_email, contact_phone = excluded.contact_phone, notes = excluded.notes, active = excluded.active,
    version = t.version + 1, updated_at = now(), updated_by = auth.uid();
  if p_body ? 'unidades' then
    delete from app_private.consultancy_client_units where client_id = p_id and unit_id <> all(v_unidades);
    -- Unidade que estava com outro cliente passa para este: um dono por unidade.
    insert into app_private.consultancy_client_units (unit_id, client_id, organization_id)
    select u, p_id, p_organization_id from unnest(v_unidades) u
    on conflict (unit_id) do update set client_id = excluded.client_id;
  end if;
  return (select c from jsonb_array_elements(public.consultancy_overview(p_organization_id)->'clientes') c where c->>'id' = p_id::text);
end $$;

create function public.save_consultancy_contract(p_organization_id uuid, p_id uuid, p_base_version bigint, p_body jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare atual bigint; v_cliente uuid; v_titulo text; v_inicio date; v_fim date; v_valor bigint; v_visitas integer; v_horas numeric;
begin
  perform app_private.require_manager(p_organization_id);
  perform pg_advisory_xact_lock(hashtextextended('consultancy:' || p_organization_id::text, 0));
  select version into atual from app_private.consultancy_contracts where id = p_id and organization_id = p_organization_id;
  if atual is null and exists (select 1 from app_private.consultancy_contracts where id = p_id) then
    raise exception using errcode = '42501', message = 'Gestão indisponível';
  end if;
  if coalesce(atual, 0) <> p_base_version then raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE'; end if;
  v_cliente := app_private.json_uuid(p_body->'clienteId');
  if v_cliente is null or not exists (select 1 from app_private.consultancy_clients where id = v_cliente and organization_id = p_organization_id) then
    raise exception using errcode = '22023', message = 'CLIENTE_INVALIDO';
  end if;
  v_titulo := app_private.gestao_text(p_body->>'titulo', 160);
  if length(v_titulo) < 2 then raise exception using errcode = '22023', message = 'TITULO_OBRIGATORIO'; end if;
  v_inicio := app_private.json_date(p_body->'inicio');
  if v_inicio is null then raise exception using errcode = '22023', message = 'INICIO_OBRIGATORIO'; end if;
  v_fim := app_private.json_date(p_body->'fim');
  if v_fim is not null and v_fim < v_inicio then raise exception using errcode = '22023', message = 'FIM_ANTES_DO_INICIO'; end if;
  if jsonb_typeof(coalesce(p_body->'valorMensalCentavos', '0')) <> 'number' or jsonb_typeof(coalesce(p_body->'visitasPorMes', '0')) <> 'number'
     or jsonb_typeof(coalesce(p_body->'horasPorMes', '0')) <> 'number' then
    raise exception using errcode = '22023', message = 'NUMERO_INVALIDO';
  end if;
  v_valor := coalesce((p_body->>'valorMensalCentavos')::numeric, 0);
  v_visitas := coalesce((p_body->>'visitasPorMes')::numeric, 0);
  v_horas := coalesce((p_body->>'horasPorMes')::numeric, 0);
  if v_valor < 0 or v_valor > 10000000000 or v_visitas < 0 or v_visitas > 60 or v_horas < 0 or v_horas > 744 then
    raise exception using errcode = '22023', message = 'NUMERO_INVALIDO';
  end if;
  insert into app_private.consultancy_contracts as t (id, organization_id, client_id, title, starts_on, ends_on, monthly_cents, visits_per_month,
    hours_per_month, auto_renew, notes, active, version, updated_at, updated_by)
  values (p_id, p_organization_id, v_cliente, v_titulo, v_inicio, v_fim, v_valor, v_visitas, round(v_horas, 2),
          coalesce((p_body->>'renovacaoAutomatica')::boolean, false), app_private.gestao_text(p_body->>'observacoes', 1000, true),
          coalesce((p_body->>'ativo')::boolean, true), 1, now(), auth.uid())
  on conflict (id) do update set client_id = excluded.client_id, title = excluded.title, starts_on = excluded.starts_on, ends_on = excluded.ends_on,
    monthly_cents = excluded.monthly_cents, visits_per_month = excluded.visits_per_month, hours_per_month = excluded.hours_per_month,
    auto_renew = excluded.auto_renew, notes = excluded.notes, active = excluded.active,
    version = t.version + 1, updated_at = now(), updated_by = auth.uid();
  return (select c from jsonb_array_elements(public.consultancy_overview(p_organization_id)->'contratos') c where c->>'id' = p_id::text);
end $$;

create function public.save_consultancy_time_entry(p_organization_id uuid, p_id uuid, p_base_version bigint, p_body jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare atual bigint; v_cliente uuid; v_unidade uuid; v_data date; v_minutos integer; v_tipo text;
begin
  perform app_private.require_manager(p_organization_id);
  perform pg_advisory_xact_lock(hashtextextended('consultancy:' || p_organization_id::text, 0));
  select version into atual from app_private.consultancy_time_entries where id = p_id and organization_id = p_organization_id;
  if atual is null and exists (select 1 from app_private.consultancy_time_entries where id = p_id) then
    raise exception using errcode = '42501', message = 'Gestão indisponível';
  end if;
  if coalesce(atual, 0) <> p_base_version then raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE'; end if;
  v_cliente := app_private.json_uuid(p_body->'clienteId');
  if v_cliente is null or not exists (select 1 from app_private.consultancy_clients where id = v_cliente and organization_id = p_organization_id) then
    raise exception using errcode = '22023', message = 'CLIENTE_INVALIDO';
  end if;
  v_unidade := app_private.json_uuid(p_body->'unidadeId');
  if v_unidade is not null and not exists (select 1 from public.units where id = v_unidade and organization_id = p_organization_id) then
    raise exception using errcode = '22023', message = 'UNIDADES_INVALIDAS';
  end if;
  v_data := app_private.json_date(p_body->'data');
  if v_data is null or v_data > (now() at time zone 'America/Sao_Paulo')::date + 1 then raise exception using errcode = '22023', message = 'DATA_INVALIDA'; end if;
  if jsonb_typeof(p_body->'minutos') <> 'number' then raise exception using errcode = '22023', message = 'MINUTOS_INVALIDOS'; end if;
  v_minutos := (p_body->>'minutos')::numeric;
  if v_minutos < 1 or v_minutos > 1440 then raise exception using errcode = '22023', message = 'MINUTOS_INVALIDOS'; end if;
  v_tipo := coalesce(p_body->>'tipo', 'outro');
  if v_tipo not in ('remoto','deslocamento','documentacao','treinamento','reuniao','outro') then raise exception using errcode = '22023', message = 'TIPO_INVALIDO'; end if;
  insert into app_private.consultancy_time_entries as t (id, organization_id, client_id, unit_id, work_date, minutes, kind, description, author_id, version, updated_at)
  values (p_id, p_organization_id, v_cliente, v_unidade, v_data, v_minutos, v_tipo, app_private.gestao_text(p_body->>'descricao', 300), auth.uid(), 1, now())
  on conflict (id) do update set client_id = excluded.client_id, unit_id = excluded.unit_id, work_date = excluded.work_date, minutes = excluded.minutes,
    kind = excluded.kind, description = excluded.description, version = t.version + 1, updated_at = now();
  return (select h from jsonb_array_elements(public.consultancy_overview(p_organization_id)->'horas') h where h->>'id' = p_id::text);
end $$;

create function public.save_consultancy_supplier(p_organization_id uuid, p_id uuid, p_base_version bigint, p_body jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare atual bigint; v_nome text; v_cnpj text; v_categorias text[]; v_documentos jsonb; d jsonb; s app_private.consultancy_suppliers;
begin
  perform app_private.require_manager(p_organization_id);
  perform pg_advisory_xact_lock(hashtextextended('consultancy:' || p_organization_id::text, 0));
  select version into atual from app_private.consultancy_suppliers where id = p_id and organization_id = p_organization_id;
  if atual is null and exists (select 1 from app_private.consultancy_suppliers where id = p_id) then
    raise exception using errcode = '42501', message = 'Gestão indisponível';
  end if;
  if coalesce(atual, 0) <> p_base_version then raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE'; end if;
  v_nome := app_private.gestao_text(p_body->>'nome', 160);
  if length(v_nome) < 2 then raise exception using errcode = '22023', message = 'NOME_OBRIGATORIO'; end if;
  v_cnpj := regexp_replace(coalesce(p_body->>'cnpj', ''), '\D', '', 'g');
  if v_cnpj <> '' and length(v_cnpj) <> 14 then raise exception using errcode = '22023', message = 'DOCUMENTO_INVALIDO'; end if;
  if jsonb_typeof(coalesce(p_body->'categorias', '[]')) <> 'array' or jsonb_array_length(coalesce(p_body->'categorias', '[]')) > 10 then
    raise exception using errcode = '22023', message = 'CATEGORIAS_INVALIDAS';
  end if;
  select coalesce(array_agg(distinct app_private.gestao_text(value, 40)) filter (where btrim(value) <> ''), '{}') into v_categorias
    from jsonb_array_elements_text(coalesce(p_body->'categorias', '[]'));
  if jsonb_typeof(coalesce(p_body->'documentos', '[]')) <> 'array' or jsonb_array_length(coalesce(p_body->'documentos', '[]')) > 20 then
    raise exception using errcode = '22023', message = 'DOCUMENTOS_INVALIDOS';
  end if;
  v_documentos := '[]'::jsonb;
  for d in select value from jsonb_array_elements(coalesce(p_body->'documentos', '[]')) loop
    if jsonb_typeof(d) <> 'object' or length(app_private.gestao_text(d->>'tipo', 60)) < 2 then
      raise exception using errcode = '22023', message = 'DOCUMENTOS_INVALIDOS';
    end if;
    v_documentos := v_documentos || jsonb_build_array(jsonb_build_object(
      'tipo', app_private.gestao_text(d->>'tipo', 60), 'numero', app_private.gestao_text(d->>'numero', 60),
      'validade', app_private.json_date(d->'validade')));
  end loop;
  insert into app_private.consultancy_suppliers as t (id, organization_id, name, cnpj, contact, categories, documents, notes, active, version, updated_at, updated_by)
  values (p_id, p_organization_id, v_nome, v_cnpj, app_private.gestao_text(p_body->>'contato', 160), v_categorias, v_documentos,
          app_private.gestao_text(p_body->>'observacoes', 1000, true), coalesce((p_body->>'ativo')::boolean, true), 1, now(), auth.uid())
  on conflict (id) do update set name = excluded.name, cnpj = excluded.cnpj, contact = excluded.contact, categories = excluded.categories,
    documents = excluded.documents, notes = excluded.notes, active = excluded.active, version = t.version + 1, updated_at = now(), updated_by = auth.uid()
  returning * into s;
  return app_private.supplier_json(s);
end $$;

-- Exclusão com versão. Cliente com contrato ou horas não sai: arquiva-se (ativo = falso).
create function public.delete_consultancy_record(p_organization_id uuid, p_kind text, p_id uuid, p_base_version bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare atual bigint;
begin
  perform app_private.require_manager(p_organization_id);
  perform pg_advisory_xact_lock(hashtextextended('consultancy:' || p_organization_id::text, 0));
  if p_kind = 'cliente' then
    select version into atual from app_private.consultancy_clients where id = p_id and organization_id = p_organization_id;
    if atual is null then raise exception using errcode = '22023', message = 'NAO_ENCONTRADO'; end if;
    if atual <> p_base_version then raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE'; end if;
    if exists (select 1 from app_private.consultancy_contracts where client_id = p_id)
       or exists (select 1 from app_private.consultancy_time_entries where client_id = p_id) then
      raise exception using errcode = '22023', message = 'CLIENTE_COM_HISTORICO';
    end if;
    delete from app_private.consultancy_clients where id = p_id;
  elsif p_kind = 'contrato' then
    select version into atual from app_private.consultancy_contracts where id = p_id and organization_id = p_organization_id;
    if atual is null then raise exception using errcode = '22023', message = 'NAO_ENCONTRADO'; end if;
    if atual <> p_base_version then raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE'; end if;
    delete from app_private.consultancy_contracts where id = p_id;
  elsif p_kind = 'horas' then
    select version into atual from app_private.consultancy_time_entries where id = p_id and organization_id = p_organization_id;
    if atual is null then raise exception using errcode = '22023', message = 'NAO_ENCONTRADO'; end if;
    if atual <> p_base_version then raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE'; end if;
    delete from app_private.consultancy_time_entries where id = p_id;
  elsif p_kind = 'fornecedor' then
    select version into atual from app_private.consultancy_suppliers where id = p_id and organization_id = p_organization_id;
    if atual is null then raise exception using errcode = '22023', message = 'NAO_ENCONTRADO'; end if;
    if atual <> p_base_version then raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE'; end if;
    delete from app_private.consultancy_suppliers where id = p_id;
  else
    raise exception using errcode = '22023', message = 'TIPO_INVALIDO';
  end if;
end $$;

revoke all on function public.consultancy_overview(uuid), public.organization_suppliers(uuid),
  public.save_consultancy_client(uuid, uuid, bigint, jsonb), public.save_consultancy_contract(uuid, uuid, bigint, jsonb),
  public.save_consultancy_time_entry(uuid, uuid, bigint, jsonb), public.save_consultancy_supplier(uuid, uuid, bigint, jsonb),
  public.delete_consultancy_record(uuid, text, uuid, bigint) from public, anon, service_role;
grant execute on function public.consultancy_overview(uuid), public.organization_suppliers(uuid),
  public.save_consultancy_client(uuid, uuid, bigint, jsonb), public.save_consultancy_contract(uuid, uuid, bigint, jsonb),
  public.save_consultancy_time_entry(uuid, uuid, bigint, jsonb), public.save_consultancy_supplier(uuid, uuid, bigint, jsonb),
  public.delete_consultancy_record(uuid, text, uuid, bigint) to authenticated;
