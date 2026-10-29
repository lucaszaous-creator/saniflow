-- Cronograma de implantação por cliente (varredura de concorrentes, G4).
--
-- Etapas com prazo e conclusão por cliente da consultoria (diagnóstico,
-- Manual de Boas Práticas, POPs, laudos, treinamento, adequações, APPCC). Etapa
-- com código conhecido recebe uma sugestão de conclusão quando o documento
-- correspondente já existe nas unidades do cliente; quem conclui é sempre a
-- gestão (o servidor grava quem e quando). Só a gestão lê e grava.

create table app_private.implementation_steps (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  client_id uuid not null references app_private.consultancy_clients(id) on delete cascade,
  code text check (code is null or code in ('DIAGNOSTICO','MANUAL','POPS','LAUDOS','TREINAMENTO','ADEQUACOES','APPCC')),
  title text not null check (length(btrim(title)) between 2 and 160),
  due_on date,
  position integer not null default 0 check (position between 0 and 999),
  done_at timestamptz,
  done_by uuid references auth.users(id),
  version bigint not null default 1,
  updated_at timestamptz not null default now()
);
create index implementation_steps_client_idx on app_private.implementation_steps(client_id);
alter table app_private.implementation_steps enable row level security;
alter table app_private.implementation_steps force row level security;
revoke all on table app_private.implementation_steps from public, anon, authenticated, service_role;

-- Documento vigente de um tipo nas unidades do cliente (ou com título que começa por um prefixo).
create function app_private.client_has_document(p_client uuid, p_kind text, p_title_prefix text default null, p_minimum integer default 1)
returns boolean language sql stable security definer set search_path = '' as $$
  -- Conta documentos diferentes (título), não versões: 4 versões do mesmo POP não são 4 POPs.
  select count(distinct lower(btrim(coalesce(r.body->>'titulo', r.record_id::text)))) >= p_minimum from public.synced_records r
    join app_private.consultancy_client_units cu on cu.unit_id = r.unit_id and cu.client_id = p_client
   where r.entity = 'documento' and not r.is_deleted
     and (p_kind is null or r.body->>'tipo' = p_kind)
     and (p_title_prefix is null or coalesce(r.body->>'titulo', '') like p_title_prefix || '%')
     and (coalesce(r.body->>'venceEmIso', '') = '' or left(r.body->>'venceEmIso', 10) >= to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD'));
$$;
revoke all on function app_private.client_has_document(uuid, text, text, integer) from public, anon, authenticated, service_role;

create function app_private.step_json(s app_private.implementation_steps) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'clienteId', s.client_id, 'codigo', s.code, 'titulo', s.title, 'prazo', s.due_on, 'ordem', s.position,
    'concluidaEmMillis', case when s.done_at is null then null else floor(extract(epoch from s.done_at) * 1000)::bigint end,
    'concluidaPorNome', (select nullif(btrim(p.display_name), '') from public.profiles p where p.id = s.done_by),
    'sugestao', case when s.done_at is not null then null
      when s.code = 'MANUAL' and app_private.client_has_document(s.client_id, 'MANUAL_BOAS_PRATICAS') then 'Manual de Boas Práticas vigente em Documentos'
      when s.code = 'POPS' and app_private.client_has_document(s.client_id, 'POP', null, 4) then '4 ou mais POPs vigentes em Documentos'
      when s.code = 'LAUDOS' and app_private.client_has_document(s.client_id, 'LAUDO_AGUA') and app_private.client_has_document(s.client_id, 'LAUDO_PRAGAS') then 'Laudos de água e de controle de pragas vigentes'
      when s.code = 'APPCC' and app_private.client_has_document(s.client_id, null, 'Plano APPCC') then 'Plano APPCC validado em Documentos'
      else null end,
    'versao', s.version);
$$;
revoke all on function app_private.step_json(app_private.implementation_steps) from public, anon, authenticated, service_role;

create function public.implementation_plan(p_organization_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app_private.require_manager(p_organization_id);
  return coalesce((select jsonb_agg(app_private.step_json(s) order by s.client_id, s.position, s.due_on nulls last)
    from app_private.implementation_steps s where s.organization_id = p_organization_id), '[]'::jsonb);
end $$;

-- Cria ou altera uma etapa. "concluida" true grava quem está na sessão e agora;
-- false reabre. Versão otimista como nas outras tabelas da gestão.
create function public.save_implementation_step(p_organization_id uuid, p_id uuid, p_base_version bigint, p_body jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare atual app_private.implementation_steps; v_client uuid; v_title text; v_code text; v_due date; v_done boolean; s app_private.implementation_steps;
begin
  perform app_private.require_manager(p_organization_id);
  perform pg_advisory_xact_lock(hashtextextended('consultancy:' || p_organization_id::text, 0));
  select * into atual from app_private.implementation_steps where id = p_id;
  if atual.id is not null and atual.organization_id <> p_organization_id then raise exception using errcode = '42501', message = 'Gestão indisponível'; end if;
  if coalesce(atual.version, 0) <> p_base_version then raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE'; end if;
  v_client := coalesce(atual.client_id, app_private.json_uuid(p_body->'clienteId'));
  if v_client is null or not exists (select 1 from app_private.consultancy_clients where id = v_client and organization_id = p_organization_id) then
    raise exception using errcode = '22023', message = 'CLIENTE_INVALIDO';
  end if;
  v_title := app_private.gestao_text(coalesce(p_body->>'titulo', atual.title), 160);
  if length(v_title) < 2 then raise exception using errcode = '22023', message = 'TITULO_OBRIGATORIO'; end if;
  v_code := coalesce(atual.code, nullif(p_body->>'codigo', ''));
  if v_code is not null and v_code not in ('DIAGNOSTICO','MANUAL','POPS','LAUDOS','TREINAMENTO','ADEQUACOES','APPCC') then
    raise exception using errcode = '22023', message = 'TIPO_INVALIDO';
  end if;
  v_due := case when p_body ? 'prazo' then app_private.json_date(p_body->'prazo') else atual.due_on end;
  v_done := case when p_body ? 'concluida' then (p_body->>'concluida')::boolean else atual.done_at is not null end;
  insert into app_private.implementation_steps as t (id, organization_id, client_id, code, title, due_on, position, done_at, done_by, version, updated_at)
  values (p_id, p_organization_id, v_client, v_code, v_title, v_due, coalesce((p_body->>'ordem')::integer, 0),
          case when v_done then now() end, case when v_done then auth.uid() end, 1, now())
  on conflict (id) do update set title = excluded.title, due_on = excluded.due_on,
    position = case when p_body ? 'ordem' then excluded.position else t.position end,
    done_at = case when v_done and t.done_at is null then now() when not v_done then null else t.done_at end,
    done_by = case when v_done and t.done_at is null then auth.uid() when not v_done then null else t.done_by end,
    version = t.version + 1, updated_at = now()
  returning * into s;
  return app_private.step_json(s);
end $$;

create function public.delete_implementation_step(p_organization_id uuid, p_id uuid, p_base_version bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare atual bigint;
begin
  perform app_private.require_manager(p_organization_id);
  select version into atual from app_private.implementation_steps where id = p_id and organization_id = p_organization_id;
  if atual is null then raise exception using errcode = '22023', message = 'NAO_ENCONTRADO'; end if;
  if atual <> p_base_version then raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE'; end if;
  delete from app_private.implementation_steps where id = p_id;
end $$;

revoke all on function public.implementation_plan(uuid), public.save_implementation_step(uuid, uuid, bigint, jsonb),
  public.delete_implementation_step(uuid, uuid, bigint) from public, anon, service_role;
grant execute on function public.implementation_plan(uuid), public.save_implementation_step(uuid, uuid, bigint, jsonb),
  public.delete_implementation_step(uuid, uuid, bigint) to authenticated;
