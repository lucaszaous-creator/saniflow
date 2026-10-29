-- Página pública de alérgenos por unidade (varredura de concorrentes, G11).
--
-- A gestão cria um link por unidade para o salão consultar a matriz de
-- alérgenos pelo QR, sem login. O segredo do link (32 bytes aleatórios) nasce
-- na API e é entregue uma única vez; aqui fica só o SHA-256 dele. Revogar ou
-- gerar outro link derruba o anterior na hora.
--
-- A leitura pública devolve só o nome de exibição da unidade, a data da última
-- alteração e as fichas e insumos da unidade com os campos que a matriz usa
-- (nome, versão, vínculo de versão, arquivada, ids dos insumos, alergênicos e
-- "pode conter"). A API monta a matriz e responde só com nomes de preparação e
-- marcas: nenhum id interno nem dado de pessoa sai na resposta. Nada de custo,
-- quantidade, autoria ou modo de preparo.

create table app_private.allergen_public_links (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  unit_id uuid not null,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  display_name text not null check (length(btrim(display_name)) between 2 and 120),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz,
  revoked_by uuid references auth.users(id) on delete set null,
  foreign key (organization_id, unit_id) references public.units (organization_id, id) on delete cascade
);
-- Um link ativo por unidade: gerar outro revoga o anterior.
create unique index allergen_public_links_active_unit_idx on app_private.allergen_public_links(unit_id) where revoked_at is null;
alter table app_private.allergen_public_links enable row level security;
alter table app_private.allergen_public_links force row level security;
revoke all on table app_private.allergen_public_links from public, anon, authenticated, service_role;

create function app_private.allergen_link_json(l app_private.allergen_public_links) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', l.id, 'unidadeId', l.unit_id, 'nomePublico', l.display_name,
    'criadoEmMillis', floor(extract(epoch from l.created_at) * 1000)::bigint,
    'criadoPorNome', (select nullif(btrim(p.display_name), '') from public.profiles p where p.id = l.created_by));
$$;
revoke all on function app_private.allergen_link_json(app_private.allergen_public_links) from public, anon, authenticated, service_role;

-- Links ativos da organização (só a gestão).
create function public.allergen_public_links(p_organization_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app_private.require_manager(p_organization_id);
  return coalesce((select jsonb_agg(app_private.allergen_link_json(l) order by l.created_at desc)
    from app_private.allergen_public_links l
    join public.units u on u.id = l.unit_id and u.organization_id = l.organization_id
   where l.organization_id = p_organization_id and l.revoked_at is null), '[]'::jsonb);
end $$;

-- Cria o link da unidade e revoga o que estava ativo. O id nasce no
-- formulário: repetir o mesmo id é recusado (23505) em vez de gerar dois links.
create function public.create_allergen_public_link(p_organization_id uuid, p_id uuid, p_unit_id uuid, p_token_hash text, p_display_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_name text; l app_private.allergen_public_links;
begin
  perform app_private.require_manager(p_organization_id);
  perform pg_advisory_xact_lock(hashtextextended('allergen-link:' || p_organization_id::text, 0));
  if p_id is null or exists (select 1 from app_private.allergen_public_links where id = p_id) then
    raise exception using errcode = '23505', message = 'LINK_REPETIDO';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then raise exception using errcode = '22023', message = 'TOKEN_INVALIDO'; end if;
  select coalesce(nullif(app_private.gestao_text(p_display_name, 120), ''), btrim(u.name)) into v_name
    from public.units u where u.id = p_unit_id and u.organization_id = p_organization_id and u.active;
  if not found then raise exception using errcode = '22023', message = 'UNIDADE_INVALIDA'; end if;
  if length(v_name) < 2 then raise exception using errcode = '22023', message = 'NOME_INVALIDO'; end if;
  update app_private.allergen_public_links set revoked_at = now(), revoked_by = auth.uid()
   where unit_id = p_unit_id and organization_id = p_organization_id and revoked_at is null;
  insert into app_private.allergen_public_links (id, organization_id, unit_id, token_hash, display_name, created_by)
  values (p_id, p_organization_id, p_unit_id, p_token_hash, left(v_name, 120), auth.uid())
  returning * into l;
  return app_private.allergen_link_json(l);
end $$;

create function public.revoke_allergen_public_link(p_organization_id uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.require_manager(p_organization_id);
  update app_private.allergen_public_links set revoked_at = now(), revoked_by = auth.uid()
   where id = p_id and organization_id = p_organization_id and revoked_at is null;
  if not found then raise exception using errcode = '22023', message = 'NAO_ENCONTRADO'; end if;
end $$;

-- Leitura pública, sem sessão (role anon). Recebe só o hash do segredo; link
-- revogado, desconhecido ou de unidade inativa devolve null (a API responde 404
-- igual para todos). O índice único no hash torna a busca independente do
-- segredo: comparar hashes não vaza nada sobre o link verdadeiro.
create function public.public_allergen_matrix(p_token_hash text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare l app_private.allergen_public_links;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into l from app_private.allergen_public_links where token_hash = p_token_hash and revoked_at is null;
  if l.id is null then return null; end if;
  if not exists (select 1 from public.units u where u.id = l.unit_id and u.organization_id = l.organization_id and u.active) then return null; end if;
  return jsonb_build_object(
    'unidade', l.display_name,
    'atualizadoEmMillis', (select floor(extract(epoch from max(r.updated_at)) * 1000)::bigint from public.synced_records r
      where r.organization_id = l.organization_id and r.unit_id = l.unit_id and r.entity in ('ficha_tecnica', 'insumo')),
    'fichas', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.record_id,
        'nome', left(coalesce(r.body->>'nome', 'Preparação'), 160),
        'versao', case when jsonb_typeof(r.body->'versao') = 'number' then r.body->'versao' else '1'::jsonb end,
        'substituiVersao', case when jsonb_typeof(r.body->'substituiVersao') = 'string' then r.body->'substituiVersao' else 'null'::jsonb end,
        'arquivada', coalesce(r.body->'arquivado' = 'true'::jsonb, false),
        'insumoIds', coalesce((select jsonb_agg(case when jsonb_typeof(i->'insumoId') = 'string' then i->'insumoId' else 'null'::jsonb end)
          from jsonb_array_elements(case when jsonb_typeof(r.body->'ingredientes') = 'array' then r.body->'ingredientes' else '[]'::jsonb end) i), '[]'::jsonb)))
      from public.synced_records r
     where r.organization_id = l.organization_id and r.unit_id = l.unit_id and r.entity = 'ficha_tecnica' and not r.is_deleted), '[]'::jsonb),
    'insumos', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.record_id,
        'alergenicos', case when jsonb_typeof(r.body->'alergenicos') = 'array' then r.body->'alergenicos' else '[]'::jsonb end,
        'podeConter', case when jsonb_typeof(r.body->'podeConter') = 'array' then r.body->'podeConter' else '[]'::jsonb end))
      from public.synced_records r
     where r.organization_id = l.organization_id and r.unit_id = l.unit_id and r.entity = 'insumo' and not r.is_deleted), '[]'::jsonb));
end $$;

revoke all on function public.allergen_public_links(uuid), public.create_allergen_public_link(uuid, uuid, uuid, text, text),
  public.revoke_allergen_public_link(uuid, uuid), public.public_allergen_matrix(text) from public, anon, authenticated, service_role;
grant execute on function public.allergen_public_links(uuid), public.create_allergen_public_link(uuid, uuid, uuid, text, text),
  public.revoke_allergen_public_link(uuid, uuid) to authenticated;
grant execute on function public.public_allergen_matrix(text) to anon;
