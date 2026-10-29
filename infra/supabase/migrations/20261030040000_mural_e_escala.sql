-- Mural de avisos e escala de turnos (itens 11 e 13 de docs/plano-ondas-1-4.md).
--
-- Mural: a gestão (responsável técnica ou nutricionista) publica um aviso para
-- uma unidade ou para todas. Quem recebe é a equipe da cozinha e o cliente com
-- acesso ativo à unidade; cada pessoa confirma "Li e entendi" uma vez e a
-- gestão vê quem leu e quem não leu. Mudar o título ou o texto pede nova
-- confirmação de todos (a confirmação é sobre o que a pessoa leu). Aviso não é
-- apagado: é encerrado e continua no histórico da gestão.
--
-- Escala: a gestão monta a semana por unidade (pessoa, dia, turno e função) e a
-- pessoa confirma presença no começo do turno com "Estou no turno", que grava a
-- hora do servidor. NÃO é registro de ponto (Portaria MTP 671/2021): não há
-- entrada e saída, nem cálculo de horas ou de horas extras. Serve para saber
-- quem estava na cozinha em cada turno.
--
-- Os turnos são os do núcleo (core Turno): Manhã antes das 12 h, Tarde das 12 h
-- às 18 h, Noite depois das 18 h, no fuso da unidade. A presença vale no dia do
-- turno, de uma hora antes do início até o fim (core escala/PresencaNoTurno.kt).

create table app_private.notice_posts (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  -- Nulo: todas as unidades da organização.
  unit_id uuid references public.units(id) on delete cascade,
  title text not null check (length(btrim(title)) between 2 and 120),
  body text not null check (length(btrim(body)) between 1 and 2000),
  important boolean not null default false,
  expires_on date,
  author_id uuid references auth.users(id) on delete set null,
  author_name text not null default '' check (length(author_name) <= 160),
  created_at timestamptz not null default now(),
  content_changed_at timestamptz not null default now(),
  archived_at timestamptz,
  version bigint not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
create index notice_posts_org_idx on app_private.notice_posts(organization_id, archived_at, created_at desc);

create table app_private.notice_reads (
  post_id uuid not null references app_private.notice_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table app_private.shift_assignments (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  unit_id uuid not null references public.units(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  work_date date not null,
  shift text not null check (shift in ('MANHA','TARDE','NOITE')),
  role_label text not null default '' check (length(role_label) <= 60),
  version bigint not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  unique (unit_id, user_id, work_date, shift)
);
create index shift_assignments_unit_date_idx on app_private.shift_assignments(organization_id, unit_id, work_date);
create index shift_assignments_user_date_idx on app_private.shift_assignments(user_id, work_date);

-- Uma confirmação por turno escalado, com a hora do servidor.
create table app_private.shift_presence (
  assignment_id uuid primary key references app_private.shift_assignments(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  confirmed_at timestamptz not null default now()
);

alter table app_private.notice_posts enable row level security;
alter table app_private.notice_posts force row level security;
alter table app_private.notice_reads enable row level security;
alter table app_private.notice_reads force row level security;
alter table app_private.shift_assignments enable row level security;
alter table app_private.shift_assignments force row level security;
alter table app_private.shift_presence enable row level security;
alter table app_private.shift_presence force row level security;
revoke all on table app_private.notice_posts, app_private.notice_reads, app_private.shift_assignments, app_private.shift_presence
  from public, anon, authenticated, service_role;

create function app_private.require_member(p_organization_id uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app_private.has_active_session() or not app_private.is_organization_member(p_organization_id) then
    raise exception using errcode = '42501', message = 'Área indisponível';
  end if;
end $$;
revoke all on function app_private.require_member(uuid) from public, anon, authenticated, service_role;

-- ── Mural ─────────────────────────────────────────────────────────────────

-- Quem recebe um aviso: equipe da cozinha e cliente ativos, com acesso ativo à
-- unidade do aviso (ou a qualquer unidade ativa, quando o aviso é para todas).
create function app_private.notice_audience(p_organization_id uuid, p_unit_id uuid)
returns table(user_id uuid, display_name text, role text)
language sql stable security definer set search_path = '' as $$
  select m.user_id, coalesce(nullif(btrim(p.display_name), ''), 'Pessoa sem nome'), m.role
    from public.organization_memberships m
    join public.organizations o on o.id = m.organization_id and o.status = 'active'
    join public.profiles p on p.id = m.user_id
   where m.organization_id = p_organization_id and m.status = 'active' and m.role in ('equipeCozinha', 'cliente')
     and exists (select 1 from public.unit_memberships um join public.units u on u.id = um.unit_id and u.active
                  where um.organization_id = p_organization_id and um.user_id = m.user_id and um.active
                    and (p_unit_id is null or um.unit_id = p_unit_id));
$$;
revoke all on function app_private.notice_audience(uuid, uuid) from public, anon, authenticated, service_role;

create function app_private.notice_json(n app_private.notice_posts, p_gestao boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
      'id', n.id, 'unidadeId', n.unit_id, 'unidadeNome', (select u.name from public.units u where u.id = n.unit_id),
      'titulo', n.title, 'texto', n.body, 'importante', n.important, 'validoAte', n.expires_on,
      'autorNome', n.author_name, 'publicadoEm', n.created_at, 'alteradoEm', n.content_changed_at, 'encerradoEm', n.archived_at,
      'expirado', n.expires_on is not null and n.expires_on < (now() at time zone 'America/Sao_Paulo')::date,
      'versao', n.version,
      'lidoEm', (select r.read_at from app_private.notice_reads r where r.post_id = n.id and r.user_id = auth.uid()))
    || case when p_gestao then jsonb_build_object('leitura', coalesce((
         select jsonb_agg(jsonb_build_object('pessoaId', a.user_id, 'nome', a.display_name, 'perfil', a.role, 'lidoEm', r.read_at)
                          order by r.read_at is not null, lower(a.display_name))
           from app_private.notice_audience(n.organization_id, n.unit_id) a
           left join app_private.notice_reads r on r.post_id = n.id and r.user_id = a.user_id), '[]'::jsonb))
       else '{}'::jsonb end;
$$;
revoke all on function app_private.notice_json(app_private.notice_posts, boolean) from public, anon, authenticated, service_role;

-- A gestão vê todos os avisos (encerrados há até 90 dias também) com a lista de
-- leitura; as demais pessoas veem só os avisos em vigor que são para elas.
create function public.notice_board(p_organization_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  perform app_private.require_member(p_organization_id);
  if app_private.is_organization_manager(p_organization_id) then
    return jsonb_build_object('gestao', true, 'avisos', coalesce((
      select jsonb_agg(app_private.notice_json(n, true) order by (n.archived_at is null) desc, n.created_at desc)
        from app_private.notice_posts n
       where n.organization_id = p_organization_id and (n.archived_at is null or n.archived_at > now() - interval '90 days')), '[]'::jsonb));
  end if;
  return jsonb_build_object('gestao', false, 'avisos', coalesce((
    select jsonb_agg(app_private.notice_json(n, false) order by n.important desc, n.created_at desc)
      from app_private.notice_posts n
     where n.organization_id = p_organization_id and n.archived_at is null
       and (n.expires_on is null or n.expires_on >= v_hoje)
       and exists (select 1 from app_private.notice_audience(p_organization_id, n.unit_id) a where a.user_id = auth.uid())), '[]'::jsonb));
end $$;

create function public.save_notice(p_organization_id uuid, p_id uuid, p_base_version bigint, p_body jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare atual app_private.notice_posts; existe boolean; n app_private.notice_posts;
  v_titulo text; v_texto text; v_unidade uuid; v_validade date; v_importante boolean; v_nome text;
begin
  perform app_private.require_manager(p_organization_id);
  perform pg_advisory_xact_lock(hashtextextended('mural:' || p_organization_id::text, 0));
  select * into atual from app_private.notice_posts where id = p_id;
  existe := found;
  if existe and atual.organization_id <> p_organization_id then
    raise exception using errcode = '42501', message = 'Gestão indisponível';
  end if;
  if (case when existe then atual.version else 0 end) <> p_base_version then
    raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE';
  end if;
  if existe and atual.archived_at is not null then raise exception using errcode = '22023', message = 'AVISO_ENCERRADO'; end if;
  v_titulo := app_private.gestao_text(p_body->>'titulo', 120);
  if length(v_titulo) < 2 then raise exception using errcode = '22023', message = 'TITULO_OBRIGATORIO'; end if;
  v_texto := app_private.gestao_text(p_body->>'texto', 2000, true);
  if length(v_texto) < 1 then raise exception using errcode = '22023', message = 'TEXTO_OBRIGATORIO'; end if;
  if p_body ? 'unidadeId' and jsonb_typeof(p_body->'unidadeId') not in ('null', 'string') then
    raise exception using errcode = '22023', message = 'UNIDADE_INVALIDA';
  end if;
  v_unidade := app_private.json_uuid(p_body->'unidadeId');
  if (v_unidade is null and jsonb_typeof(p_body->'unidadeId') = 'string')
     or (v_unidade is not null and not exists (select 1 from public.units where id = v_unidade and organization_id = p_organization_id and active)) then
    raise exception using errcode = '22023', message = 'UNIDADE_INVALIDA';
  end if;
  v_validade := app_private.json_date(p_body->'validoAte');
  if v_validade is not null and v_validade < (now() at time zone 'America/Sao_Paulo')::date then
    raise exception using errcode = '22023', message = 'VALIDADE_PASSADA';
  end if;
  if jsonb_typeof(coalesce(p_body->'importante', 'false')) <> 'boolean' then
    raise exception using errcode = '22023', message = 'IMPORTANTE_INVALIDO';
  end if;
  v_importante := coalesce((p_body->>'importante')::boolean, false);
  if existe then
    update app_private.notice_posts set unit_id = v_unidade, title = v_titulo, body = v_texto, important = v_importante, expires_on = v_validade,
      content_changed_at = case when title <> v_titulo or body <> v_texto then now() else content_changed_at end,
      version = version + 1, updated_at = now(), updated_by = auth.uid()
     where id = p_id returning * into n;
    -- Texto novo pede nova leitura de todos.
    if atual.title <> v_titulo or atual.body <> v_texto then
      delete from app_private.notice_reads where post_id = p_id;
    end if;
  else
    select coalesce(nullif(btrim(display_name), ''), '') into v_nome from public.profiles where id = auth.uid();
    insert into app_private.notice_posts (id, organization_id, unit_id, title, body, important, expires_on, author_id, author_name, updated_by)
    values (p_id, p_organization_id, v_unidade, v_titulo, v_texto, v_importante, v_validade, auth.uid(), left(coalesce(v_nome, ''), 160), auth.uid())
    returning * into n;
  end if;
  return app_private.notice_json(n, true);
end $$;

-- Encerrar tira o aviso do mural de quem recebe; a gestão continua vendo quem leu.
create function public.archive_notice(p_organization_id uuid, p_id uuid, p_base_version bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare atual bigint; n app_private.notice_posts;
begin
  perform app_private.require_manager(p_organization_id);
  perform pg_advisory_xact_lock(hashtextextended('mural:' || p_organization_id::text, 0));
  select version into atual from app_private.notice_posts where id = p_id and organization_id = p_organization_id;
  if atual is null then raise exception using errcode = '22023', message = 'NAO_ENCONTRADO'; end if;
  if atual <> p_base_version then raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE'; end if;
  update app_private.notice_posts set archived_at = coalesce(archived_at, now()), version = version + 1, updated_at = now(), updated_by = auth.uid()
   where id = p_id returning * into n;
  return app_private.notice_json(n, true);
end $$;

-- "Li e entendi": só quem recebe o aviso, na versão que leu. Repetir devolve a
-- primeira confirmação.
create function public.confirm_notice_read(p_organization_id uuid, p_id uuid, p_version bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n app_private.notice_posts; v_lido timestamptz;
begin
  perform app_private.require_member(p_organization_id);
  select * into n from app_private.notice_posts where id = p_id and organization_id = p_organization_id;
  if not found then raise exception using errcode = '22023', message = 'NAO_ENCONTRADO'; end if;
  if not exists (select 1 from app_private.notice_audience(p_organization_id, n.unit_id) a where a.user_id = auth.uid()) then
    raise exception using errcode = '22023', message = 'NAO_E_DESTINATARIO';
  end if;
  select read_at into v_lido from app_private.notice_reads where post_id = p_id and user_id = auth.uid();
  if v_lido is not null then return jsonb_build_object('id', p_id, 'lidoEm', v_lido); end if;
  if n.archived_at is not null or (n.expires_on is not null and n.expires_on < (now() at time zone 'America/Sao_Paulo')::date) then
    raise exception using errcode = '22023', message = 'AVISO_ENCERRADO';
  end if;
  if n.version <> p_version then raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE'; end if;
  insert into app_private.notice_reads (post_id, user_id, read_at) values (p_id, auth.uid(), now())
  on conflict (post_id, user_id) do nothing;
  return jsonb_build_object('id', p_id, 'lidoEm', (select read_at from app_private.notice_reads where post_id = p_id and user_id = auth.uid()));
end $$;

-- ── Escala ────────────────────────────────────────────────────────────────

-- Janela da confirmação, igual ao núcleo (PresencaNoTurno): Manhã até 12 h;
-- Tarde das 11 h às 18 h; Noite das 17 h à meia-noite. Hora local da unidade.
create function app_private.shift_window_open(p_shift text, p_local timestamp) returns boolean
language sql immutable set search_path = '' as $$
  select case p_shift
    when 'MANHA' then extract(hour from p_local) < 12
    when 'TARDE' then extract(hour from p_local) >= 11 and extract(hour from p_local) < 18
    when 'NOITE' then extract(hour from p_local) >= 17
    else false end;
$$;
revoke all on function app_private.shift_window_open(text, timestamp) from public, anon, authenticated, service_role;

-- Quem pode ser escalado numa unidade: equipe da cozinha ativa com acesso ativo a ela.
create function app_private.shift_people(p_organization_id uuid, p_unit_id uuid)
returns table(user_id uuid, display_name text)
language sql stable security definer set search_path = '' as $$
  select m.user_id, coalesce(nullif(btrim(p.display_name), ''), 'Pessoa sem nome')
    from public.organization_memberships m
    join public.profiles p on p.id = m.user_id
   where m.organization_id = p_organization_id and m.status = 'active' and m.role = 'equipeCozinha'
     and exists (select 1 from public.unit_memberships um where um.organization_id = p_organization_id and um.unit_id = p_unit_id
                   and um.user_id = m.user_id and um.active);
$$;
revoke all on function app_private.shift_people(uuid, uuid) from public, anon, authenticated, service_role;

create function app_private.shift_json(s app_private.shift_assignments) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'unidadeId', s.unit_id, 'unidadeNome', u.name, 'pessoaId', s.user_id,
      'pessoaNome', coalesce(nullif(btrim(p.display_name), ''), 'Pessoa sem nome'), 'data', s.work_date, 'turno', s.shift,
      'funcao', s.role_label, 'versao', s.version, 'presencaEm', pr.confirmed_at,
      'podeConfirmar', pr.confirmed_at is null and s.work_date = (now() at time zone u.time_zone)::date
        and app_private.shift_window_open(s.shift, now() at time zone u.time_zone))
    from public.units u
    left join public.profiles p on p.id = s.user_id
    left join app_private.shift_presence pr on pr.assignment_id = s.id
   where u.id = s.unit_id;
$$;
revoke all on function app_private.shift_json(app_private.shift_assignments) from public, anon, authenticated, service_role;

-- A semana (segunda a domingo) de uma unidade. A gestão vê todos e a lista de
-- quem pode ser escalado; as demais pessoas, só os próprios turnos.
create function public.shift_week(p_organization_id uuid, p_unit_id uuid, p_week date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_gestao boolean; v_inicio date; v_tz text;
begin
  perform app_private.require_member(p_organization_id);
  select time_zone into v_tz from public.units where id = p_unit_id and organization_id = p_organization_id and active;
  if v_tz is null then raise exception using errcode = '22023', message = 'UNIDADE_INVALIDA'; end if;
  v_gestao := app_private.is_organization_manager(p_organization_id);
  if not v_gestao and not app_private.can_read_unit(p_unit_id) then
    raise exception using errcode = '42501', message = 'Área indisponível';
  end if;
  v_inicio := date_trunc('week', coalesce(p_week, (now() at time zone v_tz)::date)::timestamp)::date;
  return jsonb_build_object('unidadeId', p_unit_id, 'inicio', v_inicio, 'fim', v_inicio + 6, 'hoje', (now() at time zone v_tz)::date, 'gestao', v_gestao,
    'pessoas', case when v_gestao then coalesce((select jsonb_agg(jsonb_build_object('id', x.user_id, 'nome', x.display_name) order by lower(x.display_name))
                 from app_private.shift_people(p_organization_id, p_unit_id) x), '[]'::jsonb) else '[]'::jsonb end,
    'turnos', coalesce((select jsonb_agg(app_private.shift_json(s) order by s.work_date, array_position(array['MANHA','TARDE','NOITE'], s.shift))
                 from app_private.shift_assignments s
                where s.organization_id = p_organization_id and s.unit_id = p_unit_id and s.work_date between v_inicio and v_inicio + 6
                  and (v_gestao or s.user_id = auth.uid())), '[]'::jsonb));
end $$;

-- "Minha escala": os turnos da própria pessoa, de 7 dias atrás a 21 dias à frente.
create function public.my_shifts(p_organization_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  perform app_private.require_member(p_organization_id);
  return jsonb_build_object('hoje', v_hoje, 'agora', now(), 'turnos', coalesce((
    select jsonb_agg(app_private.shift_json(s) order by s.work_date, array_position(array['MANHA','TARDE','NOITE'], s.shift))
      from app_private.shift_assignments s join public.units u on u.id = s.unit_id and u.active
     where s.organization_id = p_organization_id and s.user_id = auth.uid() and s.work_date between v_hoje - 7 and v_hoje + 21
       and app_private.can_read_unit(s.unit_id)), '[]'::jsonb));
end $$;

create function public.save_shift_assignment(p_organization_id uuid, p_id uuid, p_base_version bigint, p_body jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare atual app_private.shift_assignments; existe boolean; s app_private.shift_assignments;
  v_unidade uuid; v_pessoa uuid; v_data date; v_turno text; v_funcao text; v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  perform app_private.require_manager(p_organization_id);
  perform pg_advisory_xact_lock(hashtextextended('escala:' || p_organization_id::text, 0));
  select * into atual from app_private.shift_assignments where id = p_id;
  existe := found;
  if existe and atual.organization_id <> p_organization_id then
    raise exception using errcode = '42501', message = 'Gestão indisponível';
  end if;
  if (case when existe then atual.version else 0 end) <> p_base_version then
    raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE';
  end if;
  v_unidade := app_private.json_uuid(p_body->'unidadeId');
  if v_unidade is null or not exists (select 1 from public.units where id = v_unidade and organization_id = p_organization_id and active) then
    raise exception using errcode = '22023', message = 'UNIDADE_INVALIDA';
  end if;
  v_pessoa := app_private.json_uuid(p_body->'pessoaId');
  if v_pessoa is null or not exists (select 1 from app_private.shift_people(p_organization_id, v_unidade) x where x.user_id = v_pessoa) then
    raise exception using errcode = '22023', message = 'PESSOA_SEM_ACESSO';
  end if;
  v_data := app_private.json_date(p_body->'data');
  if v_data is null or v_data < v_hoje - 30 or v_data > v_hoje + 370 then
    raise exception using errcode = '22023', message = 'DATA_INVALIDA';
  end if;
  v_turno := p_body->>'turno';
  if v_turno is null or v_turno not in ('MANHA', 'TARDE', 'NOITE') then raise exception using errcode = '22023', message = 'TURNO_INVALIDO'; end if;
  v_funcao := app_private.gestao_text(p_body->>'funcao', 60);
  if existe and exists (select 1 from app_private.shift_presence where assignment_id = p_id)
     and (atual.unit_id <> v_unidade or atual.user_id <> v_pessoa or atual.work_date <> v_data or atual.shift <> v_turno) then
    raise exception using errcode = '22023', message = 'PRESENCA_REGISTRADA';
  end if;
  begin
    if existe then
      update app_private.shift_assignments set unit_id = v_unidade, user_id = v_pessoa, work_date = v_data, shift = v_turno, role_label = v_funcao,
        version = version + 1, updated_at = now(), updated_by = auth.uid()
       where id = p_id returning * into s;
    else
      insert into app_private.shift_assignments (id, organization_id, unit_id, user_id, work_date, shift, role_label, updated_by)
      values (p_id, p_organization_id, v_unidade, v_pessoa, v_data, v_turno, v_funcao, auth.uid())
      returning * into s;
    end if;
  exception when unique_violation then
    raise exception using errcode = '22023', message = 'TURNO_DUPLICADO';
  end;
  return app_private.shift_json(s);
end $$;

-- Turno com presença confirmada não sai da escala: é o registro de quem estava.
create function public.delete_shift_assignment(p_organization_id uuid, p_id uuid, p_base_version bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare atual bigint;
begin
  perform app_private.require_manager(p_organization_id);
  perform pg_advisory_xact_lock(hashtextextended('escala:' || p_organization_id::text, 0));
  select version into atual from app_private.shift_assignments where id = p_id and organization_id = p_organization_id;
  if atual is null then raise exception using errcode = '22023', message = 'NAO_ENCONTRADO'; end if;
  if atual <> p_base_version then raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE'; end if;
  if exists (select 1 from app_private.shift_presence where assignment_id = p_id) then
    raise exception using errcode = '22023', message = 'PRESENCA_REGISTRADA';
  end if;
  delete from app_private.shift_assignments where id = p_id;
end $$;

-- "Estou no turno": só a própria pessoa, no dia e na janela do turno, com a hora
-- do servidor. Repetir devolve a primeira confirmação.
create function public.confirm_shift_presence(p_organization_id uuid, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s app_private.shift_assignments; v_tz text; v_local timestamp; v_em timestamptz;
begin
  perform app_private.require_member(p_organization_id);
  select * into s from app_private.shift_assignments where id = p_id and organization_id = p_organization_id;
  if not found then raise exception using errcode = '22023', message = 'NAO_ENCONTRADO'; end if;
  if s.user_id <> auth.uid() then raise exception using errcode = '22023', message = 'TURNO_DE_OUTRA_PESSOA'; end if;
  if not app_private.can_read_unit(s.unit_id) then raise exception using errcode = '42501', message = 'Área indisponível'; end if;
  select confirmed_at into v_em from app_private.shift_presence where assignment_id = p_id;
  if v_em is not null then return jsonb_build_object('id', p_id, 'presencaEm', v_em); end if;
  select time_zone into v_tz from public.units where id = s.unit_id;
  v_local := now() at time zone v_tz;
  if s.work_date <> v_local::date then raise exception using errcode = '22023', message = 'FORA_DO_DIA'; end if;
  if not app_private.shift_window_open(s.shift, v_local) then raise exception using errcode = '22023', message = 'FORA_DO_HORARIO'; end if;
  insert into app_private.shift_presence (assignment_id, user_id, confirmed_at) values (p_id, auth.uid(), now())
  on conflict (assignment_id) do nothing;
  return jsonb_build_object('id', p_id, 'presencaEm', (select confirmed_at from app_private.shift_presence where assignment_id = p_id));
end $$;

revoke all on function public.notice_board(uuid), public.save_notice(uuid, uuid, bigint, jsonb), public.archive_notice(uuid, uuid, bigint),
  public.confirm_notice_read(uuid, uuid, bigint), public.shift_week(uuid, uuid, date), public.my_shifts(uuid),
  public.save_shift_assignment(uuid, uuid, bigint, jsonb), public.delete_shift_assignment(uuid, uuid, bigint),
  public.confirm_shift_presence(uuid, uuid) from public, anon, service_role;
grant execute on function public.notice_board(uuid), public.save_notice(uuid, uuid, bigint, jsonb), public.archive_notice(uuid, uuid, bigint),
  public.confirm_notice_read(uuid, uuid, bigint), public.shift_week(uuid, uuid, date), public.my_shifts(uuid),
  public.save_shift_assignment(uuid, uuid, bigint, jsonb), public.delete_shift_assignment(uuid, uuid, bigint),
  public.confirm_shift_presence(uuid, uuid) to authenticated;
