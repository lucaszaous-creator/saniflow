-- Treinamentos (onda 3, item 12 de docs/plano-ondas-1-4.md).
--
-- Cursos curtos para a equipe da cozinha, com questionário. O texto das lições
-- e das perguntas mora em site/portal/dados/treinamentos.json (portal e APK);
-- aqui fica só o que decide a nota: versão, nota mínima, validade em meses e o
-- gabarito de cada curso. A pessoa manda as respostas, nunca a nota: o banco
-- confere, calcula a nota, decide se passou e até quando vale. Quem chama a RPC
-- grava sempre para si mesmo (auth.uid()); não há parâmetro de pessoa.
--
-- api/test/treinamentos-conteudo.test.js confere que o catálogo abaixo é igual
-- ao do JSON. Mudou o gabarito ou a nota mínima? Nova versão do curso no JSON e
-- nova migration com a linha nova (as versões antigas ficam, porque são elas
-- que as conclusões já registradas citam).
--
-- A gestão (RT e nutricionista) atribui cursos a pessoas da equipe ou à unidade
-- inteira e vê quem está em dia, pendente ou vencido. O cliente da unidade vê a
-- situação das unidades dele, como vê os documentos. Cada tentativa fica
-- registrada e não muda depois (evidência para a fiscalização).

create table app_private.training_courses (
  id text not null check (id ~ '^[a-z0-9-]{3,60}$'),
  version integer not null check (version between 1 and 1000),
  title text not null check (length(btrim(title)) between 2 and 160),
  duration_minutes integer not null check (duration_minutes between 1 and 600),
  min_score integer not null check (min_score between 1 and 100),
  validity_months integer not null check (validity_months between 1 and 60),
  answer_key jsonb not null check (jsonb_typeof(answer_key) = 'object' and answer_key <> '{}'::jsonb),
  primary key (id, version)
);

insert into app_private.training_courses (id, version, title, duration_minutes, min_score, validity_months, answer_key)
select c->>'id', (c->>'versao')::integer, c->>'titulo', (c->>'duracaoMinutos')::integer, (c->>'notaMinima')::integer,
       (c->>'validadeMeses')::integer, c->'gabarito'
  from jsonb_array_elements($catalogo$[
{"id":"higiene-das-maos","versao":1,"titulo":"Higiene pessoal e das mãos","duracaoMinutos":7,"notaMinima":80,"validadeMeses":12,"gabarito":{"hm-q1":1,"hm-q2":3,"hm-q3":0,"hm-q4":2,"hm-q5":1}},
{"id":"temperaturas-seguras","versao":1,"titulo":"Temperaturas seguras","duracaoMinutos":8,"notaMinima":80,"validadeMeses":12,"gabarito":{"ts-q1":2,"ts-q2":1,"ts-q3":0,"ts-q4":1,"ts-q5":2}},
{"id":"validade-e-identificacao","versao":1,"titulo":"Validade e identificação de alimentos","duracaoMinutos":6,"notaMinima":80,"validadeMeses":12,"gabarito":{"vi-q1":1,"vi-q2":0,"vi-q3":1,"vi-q4":3,"vi-q5":1}},
{"id":"contaminacao-cruzada","versao":1,"titulo":"Contaminação cruzada","duracaoMinutos":6,"notaMinima":80,"validadeMeses":12,"gabarito":{"cc-q1":2,"cc-q2":1,"cc-q3":1,"cc-q4":2,"cc-q5":0}},
{"id":"alergenicos","versao":1,"titulo":"Alergênicos","duracaoMinutos":7,"notaMinima":80,"validadeMeses":12,"gabarito":{"al-q1":1,"al-q2":2,"al-q3":3,"al-q4":0,"al-q5":1}},
{"id":"higienizacao-ambientes-utensilios","versao":1,"titulo":"Higienização de ambientes e utensílios","duracaoMinutos":6,"notaMinima":80,"validadeMeses":12,"gabarito":{"hi-q1":1,"hi-q2":2,"hi-q3":3,"hi-q4":0,"hi-q5":1}}
]$catalogo$::jsonb) c;

-- Atribuição a uma pessoa da equipe ou à unidade inteira (quem tem acesso a ela).
create table app_private.training_assignments (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  course_id text not null,
  course_version integer not null,
  user_id uuid references public.profiles(id) on delete cascade,
  unit_id uuid references public.units(id) on delete cascade,
  due_on date,
  version bigint not null default 1,
  assigned_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((user_id is null) <> (unit_id is null)),
  foreign key (course_id, course_version) references app_private.training_courses(id, version)
);
create unique index training_assignments_person_uq on app_private.training_assignments(organization_id, course_id, user_id) where user_id is not null;
create unique index training_assignments_unit_uq on app_private.training_assignments(organization_id, course_id, unit_id) where unit_id is not null;

-- Cada tentativa, aprovada ou não. O id nasce no aparelho quando o questionário
-- abre: reenviar a mesma tentativa (rede caiu) devolve o resultado já gravado.
create table app_private.training_attempts (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  course_id text not null,
  course_version integer not null,
  answers jsonb not null check (jsonb_typeof(answers) = 'object'),
  correct integer not null check (correct >= 0),
  total integer not null check (total > 0 and correct <= total),
  score integer not null check (score between 0 and 100),
  passed boolean not null,
  completed_at timestamptz not null default now(),
  valid_until date,
  check (passed = (valid_until is not null)),
  foreign key (course_id, course_version) references app_private.training_courses(id, version)
);
create index training_attempts_org_user_idx on app_private.training_attempts(organization_id, user_id, course_id, completed_at desc);

create function app_private.training_attempt_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception using errcode = '22023', message = 'TENTATIVA_IMUTAVEL';
end $$;
revoke all on function app_private.training_attempt_immutable() from public, anon, authenticated, service_role;
create trigger training_attempts_immutable before update on app_private.training_attempts
  for each row execute function app_private.training_attempt_immutable();

alter table app_private.training_courses enable row level security;
alter table app_private.training_courses force row level security;
alter table app_private.training_assignments enable row level security;
alter table app_private.training_assignments force row level security;
alter table app_private.training_attempts enable row level security;
alter table app_private.training_attempts force row level security;
revoke all on table app_private.training_courses, app_private.training_assignments, app_private.training_attempts
  from public, anon, authenticated, service_role;

-- ── Regras ────────────────────────────────────────────────────────────────

create function app_private.training_today() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;
revoke all on function app_private.training_today() from public, anon, authenticated, service_role;

-- Versão atual de cada curso (a maior).
create function app_private.training_current_courses() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'versao', c.version, 'titulo', c.title, 'duracaoMinutos', c.duration_minutes,
    'notaMinima', c.min_score, 'validadeMeses', c.validity_months, 'perguntas', (select count(*) from jsonb_object_keys(c.answer_key))) order by c.id), '[]'::jsonb)
  from (select distinct on (id) * from app_private.training_courses order by id, version desc) c;
$$;
revoke all on function app_private.training_current_courses() from public, anon, authenticated, service_role;

/*
 * Situação de cada pessoa em cada curso, no dia de hoje (horário de Brasília):
 *  - em-dia: a última aprovação vale até hoje ou depois;
 *  - vencido: já foi aprovada, mas a validade passou;
 *  - pendente: atribuído (à pessoa ou à unidade dela) e sem aprovação;
 *  - disponivel: não atribuído e nunca aprovado.
 * A atribuição da unidade vale para quem é da equipe da cozinha e tem acesso
 * ativo a ela. Com p_all_courses falso só saem pares atribuídos ou tentados.
 */
create function app_private.training_status(p_organization_id uuid, p_users uuid[], p_all_courses boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  with cursos as (select distinct on (id) id from app_private.training_courses order by id, version desc),
  pessoas as (select distinct unnest(p_users) as user_id),
  alvo as (
    select a.course_id, p.user_id, min(a.due_on) as prazo
      from app_private.training_assignments a
      join pessoas p on a.user_id = p.user_id
        or (a.unit_id is not null and exists (
              select 1 from public.unit_memberships um
                join public.organization_memberships m on m.organization_id = um.organization_id and m.user_id = um.user_id
               where um.organization_id = a.organization_id and um.unit_id = a.unit_id and um.user_id = p.user_id and um.active
                 and m.status = 'active' and m.role = 'equipeCozinha'))
     where a.organization_id = p_organization_id
     group by a.course_id, p.user_id
  ),
  aprovado as (
    select distinct on (t.user_id, t.course_id) t.user_id, t.course_id, t.course_version, t.score, t.completed_at, t.valid_until
      from app_private.training_attempts t join pessoas p on p.user_id = t.user_id
     where t.organization_id = p_organization_id and t.passed
     order by t.user_id, t.course_id, t.completed_at desc
  ),
  tentou as (
    select distinct t.user_id, t.course_id from app_private.training_attempts t join pessoas p on p.user_id = t.user_id
     where t.organization_id = p_organization_id
  ),
  pares as (
    select p.user_id, c.id as course_id from pessoas p cross join cursos c
     where p_all_courses
        or exists (select 1 from alvo a where a.user_id = p.user_id and a.course_id = c.id)
        or exists (select 1 from tentou x where x.user_id = p.user_id and x.course_id = c.id)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'pessoaId', pr.user_id, 'cursoId', pr.course_id,
      'situacao', case when u.valid_until >= app_private.training_today() then 'em-dia'
                       when u.valid_until is not null then 'vencido'
                       when a.course_id is not null then 'pendente'
                       else 'disponivel' end,
      'atribuido', a.course_id is not null, 'prazo', a.prazo,
      'nota', u.score, 'cursoVersao', u.course_version, 'concluidoEm', u.completed_at, 'validoAte', u.valid_until
    ) order by pr.user_id, pr.course_id), '[]'::jsonb)
    from pares pr
    left join alvo a on a.user_id = pr.user_id and a.course_id = pr.course_id
    left join aprovado u on u.user_id = pr.user_id and u.course_id = pr.course_id;
$$;
revoke all on function app_private.training_status(uuid, uuid[], boolean) from public, anon, authenticated, service_role;

create function app_private.training_attempt_json(t app_private.training_attempts, p_replay boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', t.id, 'pessoaId', t.user_id, 'cursoId', t.course_id, 'cursoVersao', t.course_version,
    'acertos', t.correct, 'total', t.total, 'nota', t.score, 'notaMinima', c.min_score, 'aprovado', t.passed,
    'concluidoEm', t.completed_at, 'validoAte', t.valid_until, 'jaRegistrada', p_replay,
    'erradas', coalesce((select jsonb_agg(k.key order by k.key) from jsonb_each(c.answer_key) k where t.answers->k.key is distinct from k.value), '[]'::jsonb))
  from app_private.training_courses c where c.id = t.course_id and c.version = t.course_version;
$$;
revoke all on function app_private.training_attempt_json(app_private.training_attempts, boolean) from public, anon, authenticated, service_role;

create function app_private.training_assignment_json(a app_private.training_assignments) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', a.id, 'cursoId', a.course_id, 'cursoVersao', a.course_version, 'pessoaId', a.user_id,
    'unidadeId', a.unit_id, 'prazo', a.due_on, 'versao', a.version, 'atribuidaEm', a.created_at);
$$;
revoke all on function app_private.training_assignment_json(app_private.training_assignments) from public, anon, authenticated, service_role;

create function app_private.training_role(p_organization_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.role from public.organization_memberships m
   where m.organization_id = p_organization_id and m.user_id = auth.uid() and m.status = 'active'
     and app_private.is_organization_member(p_organization_id);
$$;
revoke all on function app_private.training_role(uuid) from public, anon, authenticated, service_role;

-- ── Leitura ───────────────────────────────────────────────────────────────

-- Painel da gestão (todas as unidades) e do cliente (só as unidades dele).
create function public.training_overview(p_organization_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_papel text := app_private.training_role(p_organization_id); v_gestor boolean; v_unidades uuid[]; v_pessoas uuid[];
begin
  if not app_private.has_active_session() or v_papel is null or v_papel not in ('responsavelTecnica', 'nutricionista', 'cliente') then
    raise exception using errcode = '42501', message = 'Treinamentos indisponíveis';
  end if;
  v_gestor := v_papel <> 'cliente';
  select coalesce(array_agg(u.id), '{}') into v_unidades from public.units u
   where u.organization_id = p_organization_id and u.active and (v_gestor or app_private.can_read_unit(u.id));
  select coalesce(array_agg(m.user_id), '{}') into v_pessoas from public.organization_memberships m
   where m.organization_id = p_organization_id and m.status = 'active' and m.role = 'equipeCozinha'
     and (v_gestor or exists (select 1 from public.unit_memberships um where um.organization_id = p_organization_id
                                and um.user_id = m.user_id and um.active and um.unit_id = any(v_unidades)));
  return jsonb_build_object(
    'hoje', app_private.training_today(),
    'podeAtribuir', v_gestor,
    'cursos', app_private.training_current_courses(),
    'unidades', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'nome', u.name) order by lower(u.name))
       from public.units u where u.id = any(v_unidades)), '[]'::jsonb),
    'pessoas', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.display_name,
         'unidades', coalesce((select jsonb_agg(um.unit_id order by um.unit_id) from public.unit_memberships um
            where um.organization_id = p_organization_id and um.user_id = p.id and um.active and um.unit_id = any(v_unidades)), '[]'::jsonb)
       ) order by lower(p.display_name)) from public.profiles p where p.id = any(v_pessoas)), '[]'::jsonb),
    'atribuicoes', coalesce((select jsonb_agg(app_private.training_assignment_json(a) order by a.created_at)
       from app_private.training_assignments a where a.organization_id = p_organization_id
        and (v_gestor or a.unit_id = any(v_unidades) or a.user_id = any(v_pessoas))), '[]'::jsonb),
    'situacoes', app_private.training_status(p_organization_id, v_pessoas, false),
    'conclusoes', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'pessoaId', t.user_id, 'cursoId', t.course_id,
         'cursoVersao', t.course_version, 'acertos', t.correct, 'total', t.total, 'nota', t.score, 'aprovado', t.passed,
         'concluidoEm', t.completed_at, 'validoAte', t.valid_until) order by t.completed_at desc)
       from app_private.training_attempts t where t.organization_id = p_organization_id and t.user_id = any(v_pessoas)), '[]'::jsonb)
  );
end $$;

-- O que a própria pessoa vê no app e no portal: todos os cursos, com a situação dela.
create function public.my_trainings(p_organization_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_papel text := app_private.training_role(p_organization_id);
begin
  if not app_private.has_active_session() or v_papel is null or v_papel = 'cliente' then
    raise exception using errcode = '42501', message = 'Treinamentos indisponíveis';
  end if;
  return jsonb_build_object(
    'hoje', app_private.training_today(),
    'cursos', app_private.training_current_courses(),
    'situacoes', app_private.training_status(p_organization_id, array[auth.uid()], true),
    'conclusoes', coalesce((select jsonb_agg(x.j order by x.completed_at desc) from (
        select jsonb_build_object('id', t.id, 'pessoaId', t.user_id, 'cursoId', t.course_id, 'cursoVersao', t.course_version,
          'acertos', t.correct, 'total', t.total, 'nota', t.score, 'aprovado', t.passed, 'concluidoEm', t.completed_at,
          'validoAte', t.valid_until) as j, t.completed_at
          from app_private.training_attempts t where t.organization_id = p_organization_id and t.user_id = auth.uid()
         order by t.completed_at desc limit 100) x), '[]'::jsonb)
  );
end $$;

-- ── Gravação ──────────────────────────────────────────────────────────────

-- A pessoa manda as respostas ({"hm-q1": 1, ...}); o banco calcula o resto.
create function public.submit_training_attempt(p_organization_id uuid, p_id uuid, p_course_id text, p_course_version integer, p_answers jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_papel text := app_private.training_role(p_organization_id); c app_private.training_courses; t app_private.training_attempts;
        v_acertos integer := 0; v_total integer; v_nota integer; k text; v jsonb;
begin
  if not app_private.has_active_session() or v_papel is null or v_papel = 'cliente' then
    raise exception using errcode = '42501', message = 'Treinamentos indisponíveis';
  end if;
  if p_id is null then raise exception using errcode = '22023', message = 'TENTATIVA_INVALIDA'; end if;
  perform pg_advisory_xact_lock(hashtextextended('training-attempt:' || p_id::text, 0));
  select * into t from app_private.training_attempts where id = p_id;
  if found then
    -- Repetição idêntica (rede caiu depois de gravar) devolve o que já está gravado.
    if t.user_id <> auth.uid() or t.organization_id <> p_organization_id or t.course_id <> p_course_id
       or t.course_version <> p_course_version or t.answers <> p_answers then
      raise exception using errcode = '22023', message = 'TENTATIVA_REPETIDA';
    end if;
    return app_private.training_attempt_json(t, true);
  end if;
  select * into c from app_private.training_courses where id = p_course_id and version = p_course_version;
  if not found then raise exception using errcode = '22023', message = 'CURSO_INVALIDO'; end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object'
     or (select array_agg(x order by x) from jsonb_object_keys(p_answers) x) is distinct from (select array_agg(x order by x) from jsonb_object_keys(c.answer_key) x) then
    raise exception using errcode = '22023', message = 'RESPOSTAS_INCOMPLETAS';
  end if;
  for k, v in select key, value from jsonb_each(p_answers) loop
    if jsonb_typeof(v) <> 'number' or (v #>> '{}') !~ '^[0-9]$' then raise exception using errcode = '22023', message = 'RESPOSTAS_INVALIDAS'; end if;
    if v = c.answer_key->k then v_acertos := v_acertos + 1; end if;
  end loop;
  v_total := (select count(*) from jsonb_object_keys(c.answer_key));
  v_nota := round(100.0 * v_acertos / v_total);
  insert into app_private.training_attempts (id, organization_id, user_id, course_id, course_version, answers, correct, total, score, passed, completed_at, valid_until)
  values (p_id, p_organization_id, auth.uid(), c.id, c.version, p_answers, v_acertos, v_total, v_nota, v_nota >= c.min_score, now(),
          case when v_nota >= c.min_score then (app_private.training_today() + make_interval(months => c.validity_months))::date end)
  returning * into t;
  return app_private.training_attempt_json(t, false);
end $$;

create function public.save_training_assignment(p_organization_id uuid, p_id uuid, p_base_version bigint, p_body jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare atual app_private.training_assignments; v_curso text; v_versao integer; v_pessoa uuid; v_unidade uuid; v_prazo date; a app_private.training_assignments;
begin
  perform app_private.require_manager(p_organization_id);
  perform pg_advisory_xact_lock(hashtextextended('training-assignment:' || p_organization_id::text, 0));
  select * into atual from app_private.training_assignments where id = p_id and organization_id = p_organization_id;
  if not found and exists (select 1 from app_private.training_assignments where id = p_id) then
    raise exception using errcode = '42501', message = 'Gestão indisponível';
  end if;
  if coalesce(atual.version, 0) <> p_base_version then raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE'; end if;
  if p_body is null or jsonb_typeof(p_body) <> 'object' then raise exception using errcode = '22023', message = 'CURSO_INVALIDO'; end if;
  v_curso := p_body->>'cursoId';
  select max(version) into v_versao from app_private.training_courses where id = v_curso;
  if v_versao is null then raise exception using errcode = '22023', message = 'CURSO_INVALIDO'; end if;
  v_pessoa := app_private.json_uuid(p_body->'pessoaId');
  v_unidade := app_private.json_uuid(p_body->'unidadeId');
  if (v_pessoa is null) = (v_unidade is null) then raise exception using errcode = '22023', message = 'DESTINO_INVALIDO'; end if;
  if v_pessoa is not null and not exists (select 1 from public.organization_memberships m where m.organization_id = p_organization_id
       and m.user_id = v_pessoa and m.status = 'active' and m.role = 'equipeCozinha') then
    raise exception using errcode = '22023', message = 'PESSOA_INVALIDA';
  end if;
  if v_unidade is not null and not exists (select 1 from public.units u where u.id = v_unidade and u.organization_id = p_organization_id and u.active) then
    raise exception using errcode = '22023', message = 'UNIDADES_INVALIDAS';
  end if;
  v_prazo := app_private.json_date(p_body->'prazo');
  if v_prazo is not null and v_prazo < app_private.training_today() and v_prazo is distinct from atual.due_on then
    raise exception using errcode = '22023', message = 'PRAZO_INVALIDO';
  end if;
  if atual.id is not null then
    -- Depois de criada, a atribuição muda só o prazo; outro curso ou destino é outra atribuição.
    if atual.course_id <> v_curso or atual.user_id is distinct from v_pessoa or atual.unit_id is distinct from v_unidade then
      raise exception using errcode = '22023', message = 'ATRIBUICAO_IMUTAVEL';
    end if;
    update app_private.training_assignments set due_on = v_prazo, version = version + 1, updated_at = now()
     where id = p_id returning * into a;
  else
    if exists (select 1 from app_private.training_assignments x where x.organization_id = p_organization_id and x.course_id = v_curso
                 and (x.user_id = v_pessoa or x.unit_id = v_unidade)) then
      raise exception using errcode = '22023', message = 'JA_ATRIBUIDO';
    end if;
    insert into app_private.training_assignments (id, organization_id, course_id, course_version, user_id, unit_id, due_on, version, assigned_by)
    values (p_id, p_organization_id, v_curso, v_versao, v_pessoa, v_unidade, v_prazo, 1, auth.uid())
    returning * into a;
  end if;
  return app_private.training_assignment_json(a);
end $$;

create function public.remove_training_assignment(p_organization_id uuid, p_id uuid, p_base_version bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare atual bigint;
begin
  perform app_private.require_manager(p_organization_id);
  perform pg_advisory_xact_lock(hashtextextended('training-assignment:' || p_organization_id::text, 0));
  select version into atual from app_private.training_assignments where id = p_id and organization_id = p_organization_id;
  if atual is null then raise exception using errcode = '22023', message = 'NAO_ENCONTRADO'; end if;
  if atual <> p_base_version then raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE'; end if;
  -- As conclusões ficam: são evidência e não dependem da atribuição.
  delete from app_private.training_assignments where id = p_id;
end $$;

revoke all on function public.training_overview(uuid), public.my_trainings(uuid),
  public.submit_training_attempt(uuid, uuid, text, integer, jsonb), public.save_training_assignment(uuid, uuid, bigint, jsonb),
  public.remove_training_assignment(uuid, uuid, bigint) from public, anon, service_role;
grant execute on function public.training_overview(uuid), public.my_trainings(uuid),
  public.submit_training_attempt(uuid, uuid, text, integer, jsonb), public.save_training_assignment(uuid, uuid, bigint, jsonb),
  public.remove_training_assignment(uuid, uuid, bigint) to authenticated;
