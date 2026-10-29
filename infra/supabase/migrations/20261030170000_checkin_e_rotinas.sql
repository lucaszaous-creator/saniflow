-- G7 · Check-in e check-out da visita com localização
-- G18 · Rotinas da equipe com cobrança
-- (docs/varredura-concorrentes-2026-10-28.md)
--
-- G7. O app grava, no corpo da visita (public.synced_records, entidade
-- `visita`), o ponto onde a visita começou e onde foi encerrada:
--     checkInLatitude, checkInLongitude, checkInPrecisaoM, checkInEmMillis
--     checkOutLatitude, checkOutLongitude, checkOutPrecisaoM, checkOutEmMillis
--   * Tudo opcional: sem permissão ou sem sinal a visita segue igual.
--   * Quando vem, o ponto vem completo (latitude, longitude e hora; precisão
--     opcional, de 0 a 100 km) e dentro da faixa. Recusa: VISITA_INVALIDA.
--   * O check-in só é gravado pela dona da visita (SEM_PERMISSAO) e não muda
--     depois de gravado (VISITA_CHECKIN_IMUTAVEL).
--   * O check-out só entra junto do encerramento (com encerradaEmMillis), também
--     pela dona; visita encerrada já é imutável no núcleo.
--   * Nada de distância aqui: a unidade não tem coordenada cadastrada. O portal
--     mostra o ponto com um link simples para o OpenStreetMap.
--   Embrulha app_private.record_contract_error, como as anteriores; as demais
--   entidades e as regras de visita existentes seguem a cadeia sem mudança.
--   O mesmo contrato está em api/src/checkin.js (servidor local e testes).
--
-- G18. Um modelo de visita publicado vira rotina da equipe numa unidade:
--   turnos com horário (Manhã até 11:59, Tarde de 12:00 a 17:59, Noite a partir
--   de 18:00), dias da semana e tolerância de 5 a 240 minutos.
--   * app_private.team_routines, da organização, com versão otimista (40001),
--     C1 na criação repetida e quem/quando da sessão (T4).
--   * Gravar é só da gestão (require_manager). A unidade não muda depois de
--     criada (ROTINA_UNIDADE_IMUTAVEL); rotina é desativada, não apagada.
--   * Ler: quem lê visitas na unidade (can_read_record 'visita'). A leitura traz
--     também as visitas das últimas 48 horas com os modelos programados (só
--     unidade, modelo e hora), para o app e a API calcularem as pendências
--     com a regra do núcleo (core/rotinas/RotinaDaEquipe.kt, api/src/rotinas.js).
--   * Iniciar a rotina é iniciar uma visita com o modelo: quem cria visita
--     continua sendo quem tem o módulo de visitas na unidade (nada muda aqui).
--   * A nota do dia não muda: rotina esquecida é pendência, não ponto a menos.
--
-- Mostrar ao proprietário antes de rodar em banco real.
begin;

-- ---------------------------------------------------------------------------
-- G7 · Pontos da visita
-- ---------------------------------------------------------------------------
create function app_private.visit_point_present(p_body jsonb, p_prefix text) returns boolean
language sql immutable set search_path = '' as $$
  select p_body is not null and jsonb_typeof(p_body) = 'object' and exists (
    select 1 from unnest(array['Latitude','Longitude','PrecisaoM','EmMillis']) c
     where not app_private.roteiro_absent(p_body -> (p_prefix || c)));
$$;

create function app_private.visit_point_same(p_old jsonb, p_new jsonb, p_prefix text) returns boolean
language sql immutable set search_path = '' as $$
  select not exists (
    select 1 from unnest(array['Latitude','Longitude','PrecisaoM','EmMillis']) c
     where coalesce(p_old -> (p_prefix || c), 'null'::jsonb) is distinct from coalesce(p_new -> (p_prefix || c), 'null'::jsonb));
$$;

create function app_private.visit_point_ok(p_body jsonb, p_prefix text) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  v_lat jsonb := p_body -> (p_prefix || 'Latitude');
  v_lon jsonb := p_body -> (p_prefix || 'Longitude');
  v_prec jsonb := p_body -> (p_prefix || 'PrecisaoM');
  v_em jsonb := p_body -> (p_prefix || 'EmMillis');
begin
  if not app_private.visit_point_present(p_body, p_prefix) then return true; end if;
  if jsonb_typeof(v_lat) is distinct from 'number' or jsonb_typeof(v_lon) is distinct from 'number'
     or jsonb_typeof(v_em) is distinct from 'number' then return false; end if;
  if (v_lat #>> '{}')::numeric not between -90 and 90 or (v_lon #>> '{}')::numeric not between -180 and 180 then return false; end if;
  if not app_private.roteiro_absent(v_prec)
     and (jsonb_typeof(v_prec) <> 'number' or (v_prec #>> '{}')::numeric not between 0 and 100000) then return false; end if;
  if (v_em #>> '{}') !~ '^[0-9]{1,13}$' or (v_em #>> '{}')::bigint > 4102444800000 then return false; end if;
  return true;
end $$;

-- p_old é nulo na criação (inclusive na repetição C1, que chega como criação).
create function app_private.visit_checkin_error(p_body jsonb, p_old jsonb, p_actor uuid) returns text
language plpgsql immutable set search_path = '' as $$
begin
  if not app_private.visit_point_ok(p_body, 'checkIn') or not app_private.visit_point_ok(p_body, 'checkOut') then
    return 'VISITA_INVALIDA';
  end if;
  if app_private.visit_point_present(p_body, 'checkOut') and app_private.roteiro_absent(p_body -> 'encerradaEmMillis') then
    return 'VISITA_INVALIDA';
  end if;
  if app_private.visit_point_present(p_old, 'checkIn') and not app_private.visit_point_same(p_old, p_body, 'checkIn') then
    return 'VISITA_CHECKIN_IMUTAVEL';
  end if;
  if app_private.visit_point_present(p_body, 'checkIn') and not app_private.visit_point_present(p_old, 'checkIn')
     and app_private.json_uuid(p_body -> 'donoId') is distinct from p_actor then
    return 'SEM_PERMISSAO';
  end if;
  if app_private.visit_point_present(p_body, 'checkOut') and not app_private.visit_point_same(p_old, p_body, 'checkOut')
     and app_private.json_uuid(p_body -> 'donoId') is distinct from p_actor then
    return 'SEM_PERMISSAO';
  end if;
  return null;
end $$;

alter function app_private.record_contract_error(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid)
  rename to _ci_record_contract_before_checkin;
create function app_private.record_contract_error(p_entity text,p_body jsonb,p_old jsonb,
  p_organization uuid,p_unit uuid,p_record uuid,p_type text,p_actor uuid) returns text
language plpgsql stable security invoker set search_path='' as $$
declare problem text;
begin
  problem := app_private._ci_record_contract_before_checkin(p_entity,p_body,p_old,p_organization,p_unit,p_record,p_type,p_actor);
  if problem is not null or p_entity <> 'visita' or jsonb_typeof(p_body) is distinct from 'object' then return problem; end if;
  return app_private.visit_checkin_error(p_body, case when upper(p_type) = 'CRIACAO' then null else p_old end, p_actor);
end $$;

revoke all on function app_private.visit_point_present(jsonb,text), app_private.visit_point_same(jsonb,jsonb,text),
  app_private.visit_point_ok(jsonb,text), app_private.visit_checkin_error(jsonb,jsonb,uuid),
  app_private._ci_record_contract_before_checkin(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid),
  app_private.record_contract_error(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid)
  from public, anon, authenticated, service_role;

comment on function app_private.record_contract_error(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid) is
'Contrato dos registros sincronizados; a visita aceita check-in e check-out com localização (G7): par completo, check-in da dona e imutável, check-out só no encerramento.';

-- ---------------------------------------------------------------------------
-- G18 · Rotinas da equipe
-- ---------------------------------------------------------------------------
create table app_private.team_routines (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  unit_id uuid not null,
  template_id uuid not null,
  name text not null check (length(btrim(name)) between 2 and 80),
  -- [{"turno":"MANHA","inicio":"07:00"}], de 1 a 3, um por turno (conferido em team_routine_schedule_ok).
  schedule jsonb not null check (jsonb_typeof(schedule) = 'array' and jsonb_array_length(schedule) between 1 and 3),
  weekdays smallint[] not null check (cardinality(weekdays) between 1 and 7 and weekdays <@ array[1,2,3,4,5,6,7]::smallint[]),
  tolerance_minutes integer not null check (tolerance_minutes between 5 and 240),
  active boolean not null default true,
  version bigint not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid not null references auth.users(id),
  foreign key (organization_id, unit_id) references public.units(organization_id, id) on delete cascade,
  foreign key (organization_id, template_id) references public.visit_templates(organization_id, record_id)
);
create index team_routines_org_unit_idx on app_private.team_routines(organization_id, unit_id);

alter table app_private.team_routines enable row level security;
alter table app_private.team_routines force row level security;
revoke all on table app_private.team_routines from public, anon, authenticated, service_role;

-- Um horário por turno, dentro dele, só com turno e início.
create function app_private.team_routine_schedule_ok(p_schedule jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(p_schedule) = 'array' and jsonb_array_length(p_schedule) between 1 and 3
    and not exists (
      select 1 from jsonb_array_elements(p_schedule) h
       where jsonb_typeof(h) <> 'object' or (h - array['turno','inicio']::text[]) <> '{}'::jsonb
          or jsonb_typeof(h -> 'turno') is distinct from 'string' or jsonb_typeof(h -> 'inicio') is distinct from 'string'
          or (h ->> 'inicio') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
          or h ->> 'turno' is distinct from (case when substr(h ->> 'inicio', 1, 2)::int < 12 then 'MANHA'
                                                  when substr(h ->> 'inicio', 1, 2)::int < 18 then 'TARDE' else 'NOITE' end))
    and (select count(distinct h ->> 'turno') from jsonb_array_elements(p_schedule) h) = jsonb_array_length(p_schedule);
$$;

-- Todas as versões da linhagem do modelo (substituiVersao), como ModelosDeVisita.linhagem.
create function app_private.template_lineage(p_organization_id uuid, p_template uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  with recursive antes(id) as (
    select p_template
    union
    select app_private.json_uuid(t.body -> 'substituiVersao')
      from antes a join public.visit_templates t on t.organization_id = p_organization_id and t.record_id = a.id
     where app_private.json_uuid(t.body -> 'substituiVersao') is not null
  ), depois(id) as (
    select p_template
    union
    select t.record_id
      from depois d join public.visit_templates t
        on t.organization_id = p_organization_id and app_private.json_uuid(t.body -> 'substituiVersao') = d.id
  )
  select array_agg(distinct x.id order by x.id) from (select id from antes union select id from depois) x;
$$;

create function app_private.team_routine_json(r app_private.team_routines) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'unidadeId', r.unit_id,
    'unidadeNome', (select u.name from public.units u where u.id = r.unit_id),
    'unidadeFuso', (select u.time_zone from public.units u where u.id = r.unit_id),
    'roteiroId', r.template_id,
    'roteiroNome', coalesce((select nullif(btrim(t.body ->> 'nome'), '') from public.visit_templates t
                              where t.organization_id = r.organization_id and t.record_id = r.template_id), 'Modelo de visita'),
    'roteiroIds', (select coalesce(jsonb_agg(x::text), '[]'::jsonb) from unnest(app_private.template_lineage(r.organization_id, r.template_id)) x),
    'nome', r.name, 'horarios', r.schedule, 'dias', to_jsonb(r.weekdays), 'toleranciaMin', r.tolerance_minutes, 'ativa', r.active,
    'criadaEmMillis', floor(extract(epoch from r.created_at) * 1000)::bigint,
    'atualizadaPorNome', coalesce((select nullif(btrim(p.display_name), '') from public.profiles p where p.id = r.updated_by), 'Equipe'),
    'versao', r.version);
$$;

-- Rotinas das unidades em que a pessoa lê visitas, e as visitas das últimas
-- 48 horas com os modelos das rotinas ativas (unidade, modelo e hora).
create function public.team_routines(p_organization_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_limite bigint := floor(extract(epoch from now() - interval '48 hours') * 1000)::bigint;
begin
  if not app_private.has_active_session() or not app_private.is_organization_member(p_organization_id) then
    raise exception using errcode = '42501', message = 'Rotinas indisponíveis';
  end if;
  return (
    with visiveis as (
      select r as rotina, r.unit_id, r.active, r.name, u.name as unidade, r.organization_id, r.template_id
        from app_private.team_routines r join public.units u on u.id = r.unit_id and u.active
       where r.organization_id = p_organization_id and app_private.can_read_record(r.unit_id, 'visita')
    ), modelos as (
      select distinct v.unit_id, lower(x::text) as roteiro_id
        from visiveis v, unnest(app_private.template_lineage(v.organization_id, v.template_id)) x
       where v.active
    )
    select jsonb_build_object(
      'rotinas', coalesce((select jsonb_agg(app_private.team_routine_json(v.rotina) order by v.active desc, v.unidade, lower(v.name))
                   from visiveis v), '[]'::jsonb),
      'inicios', coalesce((select jsonb_agg(jsonb_build_object('unidadeId', s.unit_id, 'roteiroId', lower(s.body ->> 'roteiroId'),
                   'iniciadaEmMillis', (s.body ->> 'iniciadaEmMillis')::bigint) order by (s.body ->> 'iniciadaEmMillis')::bigint)
                   from public.synced_records s
                  where s.organization_id = p_organization_id and s.entity = 'visita' and not s.is_deleted
                    and jsonb_typeof(s.body -> 'iniciadaEmMillis') = 'number'
                    and coalesce(app_private.try_bigint(s.body ->> 'iniciadaEmMillis'), 0) >= v_limite
                    and exists (select 1 from modelos m where m.unit_id = s.unit_id and m.roteiro_id = lower(s.body ->> 'roteiroId'))), '[]'::jsonb))
  );
end $$;

-- Programar, editar ou desativar: só a gestão.
create function public.save_team_routine(p_organization_id uuid, p_id uuid, p_base_version bigint, p_body jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare atual app_private.team_routines; v_unit uuid; v_template uuid; v_name text; v_schedule jsonb; v_days smallint[];
  v_tolerance integer; v_active boolean; r app_private.team_routines;
begin
  perform app_private.require_manager(p_organization_id);
  if jsonb_typeof(p_body) is distinct from 'object' then raise exception using errcode = '22023', message = 'DADOS_INVALIDOS'; end if;
  perform pg_advisory_xact_lock(hashtextextended('team-routines:' || p_organization_id::text, 0));
  select * into atual from app_private.team_routines where id = p_id;
  if atual.id is not null and atual.organization_id <> p_organization_id then
    raise exception using errcode = '42501', message = 'Gestão indisponível';
  end if;
  if atual.id is not null and p_body ? 'unidadeId' and app_private.json_uuid(p_body -> 'unidadeId') is distinct from atual.unit_id then
    raise exception using errcode = '22023', message = 'ROTINA_UNIDADE_IMUTAVEL';
  end if;
  v_unit := coalesce(atual.unit_id, app_private.json_uuid(p_body -> 'unidadeId'));
  if v_unit is null or not exists (select 1 from public.units u where u.id = v_unit and u.organization_id = p_organization_id and u.active) then
    raise exception using errcode = '22023', message = 'ROTINA_UNIDADE_INVALIDA';
  end if;
  v_template := case when p_body ? 'roteiroId' then app_private.json_uuid(p_body -> 'roteiroId') else atual.template_id end;
  if atual.id is null or p_body ? 'roteiroId' then
    if v_template is null or not exists (select 1 from public.visit_templates t where t.organization_id = p_organization_id
         and t.record_id = v_template and not t.is_deleted and t.body ->> 'situacao' = 'publicado') then
      raise exception using errcode = '22023', message = 'ROTINA_MODELO_INVALIDO';
    end if;
  end if;
  v_name := app_private.gestao_text(case when p_body ? 'nome' then p_body ->> 'nome' else atual.name end, 80);
  if length(v_name) < 2 then raise exception using errcode = '22023', message = 'ROTINA_NOME_OBRIGATORIO'; end if;
  v_schedule := case when p_body ? 'horarios' then p_body -> 'horarios' else atual.schedule end;
  if v_schedule is null or not app_private.team_routine_schedule_ok(v_schedule) then
    raise exception using errcode = '22023', message = 'ROTINA_HORARIOS_INVALIDOS';
  end if;
  if p_body ? 'dias' then
    if jsonb_typeof(p_body -> 'dias') is distinct from 'array' or jsonb_array_length(p_body -> 'dias') not between 1 and 7
       or exists (select 1 from jsonb_array_elements(p_body -> 'dias') d where jsonb_typeof(d) <> 'number' or (d #>> '{}') !~ '^[1-7]$')
       or (select count(distinct d #>> '{}') from jsonb_array_elements(p_body -> 'dias') d) <> jsonb_array_length(p_body -> 'dias') then
      raise exception using errcode = '22023', message = 'ROTINA_DIAS_INVALIDOS';
    end if;
    v_days := (select array_agg((d #>> '{}')::smallint order by (d #>> '{}')::smallint) from jsonb_array_elements(p_body -> 'dias') d);
  else
    v_days := atual.weekdays;
  end if;
  if v_days is null then raise exception using errcode = '22023', message = 'ROTINA_DIAS_INVALIDOS'; end if;
  if p_body ? 'toleranciaMin' then
    if jsonb_typeof(p_body -> 'toleranciaMin') is distinct from 'number' or (p_body ->> 'toleranciaMin') !~ '^[0-9]{1,3}$'
       or (p_body ->> 'toleranciaMin')::int not between 5 and 240 then
      raise exception using errcode = '22023', message = 'ROTINA_TOLERANCIA_INVALIDA';
    end if;
    v_tolerance := (p_body ->> 'toleranciaMin')::int;
  else
    v_tolerance := coalesce(atual.tolerance_minutes, 30);
  end if;
  if p_body ? 'ativa' and jsonb_typeof(p_body -> 'ativa') is distinct from 'boolean' then
    raise exception using errcode = '22023', message = 'DADOS_INVALIDOS';
  end if;
  v_active := coalesce((p_body ->> 'ativa')::boolean, atual.active, true);
  -- Repetição idêntica da criação (C1): "já aplicado", sem nova versão.
  if atual.id is not null and p_base_version = 0 and atual.version = 1 and atual.unit_id = v_unit and atual.template_id = v_template
     and atual.name = v_name and atual.schedule = v_schedule and atual.weekdays = v_days and atual.tolerance_minutes = v_tolerance
     and atual.active = v_active then
    return app_private.team_routine_json(atual);
  end if;
  if coalesce(atual.version, 0) <> p_base_version then raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE'; end if;
  insert into app_private.team_routines as t (id, organization_id, unit_id, template_id, name, schedule, weekdays, tolerance_minutes, active,
    version, created_by, updated_by)
  values (p_id, p_organization_id, v_unit, v_template, v_name, v_schedule, v_days, v_tolerance, v_active, 1, auth.uid(), auth.uid())
  on conflict (id) do update set template_id = excluded.template_id, name = excluded.name, schedule = excluded.schedule,
    weekdays = excluded.weekdays, tolerance_minutes = excluded.tolerance_minutes, active = excluded.active,
    version = t.version + 1, updated_at = now(), updated_by = auth.uid()
  returning * into r;
  return app_private.team_routine_json(r);
end $$;

revoke all on function app_private.team_routine_schedule_ok(jsonb), app_private.template_lineage(uuid, uuid),
  app_private.team_routine_json(app_private.team_routines)
  from public, anon, authenticated, service_role;
revoke all on function public.team_routines(uuid), public.save_team_routine(uuid, uuid, bigint, jsonb) from public, anon, service_role;
grant execute on function public.team_routines(uuid), public.save_team_routine(uuid, uuid, bigint, jsonb) to authenticated;

comment on table app_private.team_routines is
'Rotinas da equipe (G18): modelo de visita publicado programado por unidade, turnos, dias e tolerância. Só a gestão grava; desativa, não apaga.';
commit;
