-- Base multi-tenant schema for Saniflow. Apply to a fresh Supabase project.
-- Client writes are deliberately routed through the two authenticated RPCs below.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists app_private;
revoke all on schema app_private from public, anon, authenticated, service_role;
grant usage on schema app_private to authenticated;

create table public.organizations (
    id uuid primary key default gen_random_uuid(),
    name text not null check (length(btrim(name)) between 2 and 160),
    slug text not null unique check (slug = lower(slug) and slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
    status text not null default 'active' check (status in ('active', 'suspended', 'closed')),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
comment on table public.organizations is 'Tenant root. Provisioned by trusted operations, never by a client supplied organization id.';

create table public.profiles (
    id uuid primary key references auth.users(id) on delete cascade,
    email text,
    display_name text not null default '' check (length(display_name) <= 160),
    professional_registration text check (length(professional_registration) <= 80),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
comment on table public.profiles is 'Private account profile keyed to Supabase Auth. Roles and memberships live in separate tables.';

create table public.organization_memberships (
    organization_id uuid not null references public.organizations(id) on delete restrict,
    user_id uuid not null references public.profiles(id) on delete cascade,
    role text not null check (role in ('responsavelTecnica', 'nutricionista', 'equipeCozinha', 'cliente')),
    status text not null default 'active' check (status in ('invited', 'active', 'suspended')),
    created_at timestamptz not null default now(),
    primary key (organization_id, user_id)
);
create index organization_memberships_user_status_idx
    on public.organization_memberships (user_id, status, organization_id);
comment on table public.organization_memberships is 'Organization access. Memberships are provisioned by trusted administration, never self-assigned.';

create table public.units (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations(id) on delete restrict,
    name text not null check (length(btrim(name)) between 2 and 160),
    segment text not null check (segment in (
        'cozinha_industrial', 'restaurante', 'alimentacao_escolar', 'hospital',
        'padaria', 'hotelaria', 'rede', 'catering'
    )),
    cnpj text check (cnpj is null or cnpj ~ '^[0-9]{14}$'),
    municipality text check (municipality is null or length(municipality) <= 120),
    state_code text check (state_code is null or state_code ~ '^[A-Z]{2}$'),
    local_responsible text check (local_responsible is null or length(local_responsible) <= 160),
    time_zone text not null default 'America/Sao_Paulo',
    active boolean not null default true,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (organization_id, id)
);
create index units_organization_active_idx on public.units (organization_id, active, name);
comment on table public.units is 'A client may read an assigned unit; only organization managers or trusted provisioning may change it.';

create table public.unit_memberships (
    organization_id uuid not null,
    unit_id uuid not null,
    user_id uuid not null references public.profiles(id) on delete cascade,
    modules text[] not null default '{}'::text[],
    active boolean not null default true,
    created_at timestamptz not null default now(),
    primary key (unit_id, user_id),
    foreign key (organization_id, unit_id)
        references public.units (organization_id, id) on delete cascade,
    foreign key (organization_id, user_id)
        references public.organization_memberships (organization_id, user_id) on delete cascade,
    check (modules <@ array[
        'etiquetagem', 'validades', 'visitas', 'temperaturas', 'documentos',
        'equipe', 'fichas', 'rotulagem', 'agenda'
    ]::text[])
);
create index unit_memberships_user_active_idx on public.unit_memberships (user_id, active, unit_id);
create index unit_memberships_org_user_idx on public.unit_memberships (organization_id, user_id);
comment on table public.unit_memberships is 'Per-unit module grants. An active organization membership alone does not grant kitchen team access to every unit.';

create table public.synced_records (
    organization_id uuid not null references public.organizations(id) on delete restrict,
    unit_id uuid not null,
    entity text not null check (entity in (
        'produto', 'equipamento', 'local', 'insumo', 'ficha_tecnica', 'lote',
        'movimento_de_lote', 'medicao', 'resfriamento', 'visita',
        'resposta_de_visita', 'nao_conformidade', 'documento', 'compromisso'
    )),
    record_id uuid not null,
    version bigint not null check (version > 0),
    body jsonb not null check (jsonb_typeof(body) = 'object'),
    is_deleted boolean not null default false,
    last_change_id uuid not null,
    updated_by uuid not null references public.profiles(id) on delete restrict,
    updated_at timestamptz not null default now(),
    primary key (organization_id, entity, record_id),
    foreign key (organization_id, unit_id)
        references public.units (organization_id, id) on delete restrict
);
create index synced_records_unit_entity_updated_idx
    on public.synced_records (unit_id, entity, updated_at desc, record_id);
create index synced_records_org_updated_idx
    on public.synced_records (organization_id, updated_at desc);
comment on table public.synced_records is 'Current server snapshot. Deletes become tombstones; records are never physically removed by sync.';

create table public.record_versions (
    organization_id uuid not null references public.organizations(id) on delete restrict,
    entity text not null check (entity in (
        'produto', 'equipamento', 'local', 'insumo', 'ficha_tecnica', 'lote',
        'movimento_de_lote', 'medicao', 'resfriamento', 'visita',
        'resposta_de_visita', 'nao_conformidade', 'documento', 'compromisso'
    )),
    record_id uuid not null,
    version bigint not null check (version > 0),
    base_version bigint check (base_version is null or base_version >= 0),
    unit_id uuid not null,
    change_id uuid not null,
    change_type text not null check (change_type in ('criacao', 'atualizacao', 'exclusao')),
    body jsonb not null check (jsonb_typeof(body) = 'object'),
    submitted_body jsonb not null check (jsonb_typeof(submitted_body) = 'object'),
    is_deleted boolean not null,
    actor_id uuid not null references public.profiles(id) on delete restrict,
    client_created_at timestamptz not null,
    server_created_at timestamptz not null default now(),
    request_hash text not null check (request_hash ~ '^[0-9a-f]{64}$'),
    primary key (organization_id, entity, record_id, version),
    unique (organization_id, change_id),
    foreign key (organization_id, unit_id)
        references public.units (organization_id, id) on delete restrict
);
create index record_versions_unit_created_idx
    on public.record_versions (unit_id, server_created_at desc, entity, record_id);
create index record_versions_actor_created_idx
    on public.record_versions (actor_id, server_created_at desc);
create index record_versions_change_idx on public.record_versions (change_id);
comment on table public.record_versions is 'Append-only accepted sync history with client payload hash and server-authoritative actor.';

alter table public.synced_records
    add constraint synced_records_last_change_fk
    foreign key (organization_id, last_change_id)
    references public.record_versions (organization_id, change_id) on delete restrict;

create table public.audit_events (
    id uuid primary key,
    organization_id uuid not null references public.organizations(id) on delete restrict,
    unit_id uuid,
    entity text not null check (entity in (
        'produto', 'equipamento', 'local', 'unidade', 'profissional', 'insumo', 'ficha_tecnica',
        'lote', 'movimento_de_lote', 'medicao', 'resfriamento', 'visita',
        'resposta_de_visita', 'nao_conformidade', 'documento', 'anexo', 'compromisso'
    )),
    record_id uuid not null,
    action text not null check (action in (
        'CRIACAO', 'ALTERACAO', 'CORRECAO', 'BAIXA', 'ASSINATURA',
        'IMPRESSAO', 'REIMPRESSAO', 'EXPORTACAO', 'ACESSO'
    )),
    description text not null check (length(btrim(description)) between 1 and 2000),
    actor_id uuid not null references public.profiles(id) on delete restrict,
    actor_name_snapshot text not null check (length(actor_name_snapshot) <= 160),
    actor_registration_snapshot text check (actor_registration_snapshot is null or length(actor_registration_snapshot) <= 80),
    latitude double precision check (latitude is null or latitude between -90 and 90),
    longitude double precision check (longitude is null or longitude between -180 and 180),
    previous_value text check (previous_value is null or length(previous_value) <= 10000),
    new_value text check (new_value is null or length(new_value) <= 10000),
    corrects_event_id uuid,
    client_recorded_at timestamptz not null,
    received_at timestamptz not null default now(),
    organization_sequence bigint not null default 0,
    previous_hash text,
    event_hash text not null default '',
    request_hash text not null check (request_hash ~ '^[0-9a-f]{64}$'),
    unique (organization_id, id),
    unique (organization_id, organization_sequence),
    foreign key (organization_id, unit_id)
        references public.units (organization_id, id) on delete restrict,
    foreign key (organization_id, corrects_event_id)
        references public.audit_events (organization_id, id) on delete restrict,
    check ((previous_hash is null) or previous_hash ~ '^[0-9a-f]{64}$'),
    check (event_hash = '' or event_hash ~ '^[0-9a-f]{64}$')
);
create unique index audit_events_one_correction_idx
    on public.audit_events (organization_id, corrects_event_id)
    where corrects_event_id is not null;
create index audit_events_unit_time_idx
    on public.audit_events (unit_id, client_recorded_at desc, organization_sequence desc);
create index audit_events_record_time_idx
    on public.audit_events (organization_id, entity, record_id, organization_sequence);
create index audit_events_actor_time_idx
    on public.audit_events (actor_id, received_at desc);
comment on table public.audit_events is 'Append-only server ledger. Client supplied descriptions and client timestamps remain assertions, with server actor/time/hash added.';

-- All membership checks run as the table owner, avoid RLS recursion, and derive the caller from auth.uid().
create or replace function app_private.is_organization_member(p_organization_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
    select auth.uid() is not null and exists (
        select 1 from public.organization_memberships m
        join public.organizations o on o.id = m.organization_id
        where m.organization_id = p_organization_id
          and m.user_id = auth.uid()
          and m.status = 'active'
          and o.status = 'active'
    );
$$;

create or replace function app_private.is_organization_manager(p_organization_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
    select auth.uid() is not null and exists (
        select 1 from public.organization_memberships m
        join public.organizations o on o.id = m.organization_id
        where m.organization_id = p_organization_id
          and m.user_id = auth.uid()
          and m.status = 'active'
          and o.status = 'active'
          and m.role in ('responsavelTecnica', 'nutricionista')
    );
$$;

create or replace function app_private.can_read_unit(p_unit_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
    select auth.uid() is not null and exists (
        select 1
        from public.units u
        join public.organizations o on o.id = u.organization_id
        join public.organization_memberships om
          on om.organization_id = u.organization_id and om.user_id = auth.uid()
        where u.id = p_unit_id and u.active and o.status = 'active' and om.status = 'active'
          and (
              om.role in ('responsavelTecnica', 'nutricionista')
              or exists (
                  select 1 from public.unit_memberships um
                  where um.organization_id = u.organization_id and um.unit_id = u.id
                    and um.user_id = auth.uid() and um.active
              )
          )
    );
$$;

create or replace function app_private.can_read_record(p_unit_id uuid, p_entity text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
    select auth.uid() is not null and exists (
        select 1
        from public.units u
        join public.organizations o on o.id = u.organization_id
        join public.organization_memberships om
          on om.organization_id = u.organization_id and om.user_id = auth.uid()
        where u.id = p_unit_id and u.active and o.status = 'active' and om.status = 'active'
          and (
              om.role in ('responsavelTecnica', 'nutricionista')
              or (
                  om.role in ('equipeCozinha', 'cliente')
                  and exists (
                      select 1 from public.unit_memberships um
                      where um.organization_id = u.organization_id and um.unit_id = u.id
                        and um.user_id = auth.uid() and um.active
                        and (case p_entity
                            when 'produto' then 'validades'
                            when 'equipamento' then 'temperaturas'
                            when 'local' then 'etiquetagem'
                            when 'insumo' then 'fichas'
                            when 'unidade' then 'equipe'
                            when 'profissional' then 'equipe'
                            when 'ficha_tecnica' then 'fichas'
                            when 'lote' then 'validades'
                            when 'movimento_de_lote' then 'validades'
                            when 'medicao' then 'temperaturas'
                            when 'resfriamento' then 'temperaturas'
                            when 'visita' then 'visitas'
                            when 'resposta_de_visita' then 'visitas'
                            when 'nao_conformidade' then 'visitas'
                            when 'documento' then 'documentos'
                            when 'anexo' then 'documentos'
                            when 'compromisso' then 'agenda'
                            else null
                        end) = any(um.modules)
                  )
              )
          )
    );
$$;

create or replace function app_private.can_write_unit(p_unit_id uuid, p_module text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
    select auth.uid() is not null and exists (
        select 1
        from public.units u
        join public.organizations o on o.id = u.organization_id
        join public.organization_memberships om
          on om.organization_id = u.organization_id and om.user_id = auth.uid()
        where u.id = p_unit_id and u.active and o.status = 'active' and om.status = 'active'
          and (
              om.role in ('responsavelTecnica', 'nutricionista')
              or (
                  om.role = 'equipeCozinha'
                  and exists (
                      select 1 from public.unit_memberships um
                      where um.organization_id = u.organization_id and um.unit_id = u.id
                        and um.user_id = auth.uid() and um.active and p_module = any(um.modules)
                  )
              )
          )
    );
$$;

create or replace function app_private.can_read_profile(p_user_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
    select auth.uid() = p_user_id or exists (
        select 1
        from public.organization_memberships target
        join public.organization_memberships viewer
          on viewer.organization_id = target.organization_id
         and viewer.user_id = auth.uid()
        join public.organizations o on o.id = target.organization_id
        where target.user_id = p_user_id and target.status = 'active'
          and viewer.status = 'active' and o.status = 'active'
          and viewer.role in ('responsavelTecnica', 'nutricionista')
    );
$$;

create or replace function app_private.try_uuid(p_value text)
returns uuid language plpgsql immutable security definer set search_path = '' as $$
begin
    if p_value is null or length(p_value) > 80 then return null; end if;
    return p_value::uuid;
exception when others then
    return null;
end;
$$;

create or replace function app_private.json_uuid(p_value jsonb)
returns uuid language plpgsql immutable security definer set search_path = '' as $$
declare v_value text;
begin
    if jsonb_typeof(p_value) = 'string' then
        v_value := p_value #>> '{}';
    elsif jsonb_typeof(p_value) = 'object' and jsonb_typeof(p_value->'valor') = 'string' then
        if (p_value - 'valor') <> '{}'::jsonb then return null; end if;
        v_value := p_value->>'valor';
    else
        return null;
    end if;
    return app_private.try_uuid(v_value);
end;
$$;

-- Checklist item IDs are stable domain keys. The RDC 216 seed predates the
-- UUID-only storage contract, so normalize its 48 legacy keys at the boundary.
create or replace function app_private.response_item_uuid(p_value text)
returns uuid language plpgsql immutable security definer set search_path = '' as $$
declare
    v_order integer;
    v_digest bytea;
    v_hex text;
    v_variant text;
begin
    if p_value is null then return null; end if;
    if app_private.try_uuid(p_value) is not null then return app_private.try_uuid(p_value); end if;
    if p_value !~ '^rdc216-(0[1-9]|[1-3][0-9]|4[0-8])$' then return null; end if;
    v_order := split_part(p_value, '-', 2)::integer;
    v_digest := extensions.digest(
        pg_catalog.convert_to('br.com.saniflow:roteiro-rdc216:item:' || v_order::text, 'UTF8'), 'md5'
    );
    v_hex := pg_catalog.encode(v_digest, 'hex');
    v_variant := pg_catalog.substr('89ab', ((pg_catalog.get_byte(v_digest, 8) >> 4) & 3) + 1, 1);
    return (
        pg_catalog.substr(v_hex, 1, 8) || '-' || pg_catalog.substr(v_hex, 9, 4) || '-3'
        || pg_catalog.substr(v_hex, 14, 3) || '-' || v_variant || pg_catalog.substr(v_hex, 18, 3)
        || '-' || pg_catalog.substr(v_hex, 21, 12)
    )::uuid;
end;
$$;

-- Stable UUIDv5 identity for a visit response, shared by clients that still send
-- registroId=itemId on the mobile wire contract.
create or replace function app_private.response_record_id(p_visit_id uuid, p_item_id uuid)
returns uuid language plpgsql immutable security definer set search_path = '' as $$
declare
    v_namespace bytea := pg_catalog.decode('87651e2390ec5f75a9e82c8fb895aed1', 'hex');
    v_hash bytea;
    v_hex text;
begin
    if p_visit_id is null or p_item_id is null then return null; end if;
    v_hash := extensions.digest(
        v_namespace || pg_catalog.convert_to(p_visit_id::text || ':' || p_item_id::text, 'UTF8'),
        'sha1'
    );
    v_hex := pg_catalog.encode(pg_catalog.substr(v_hash, 1, 16), 'hex');
    return (pg_catalog.substr(v_hex, 1, 8) || '-' || pg_catalog.substr(v_hex, 9, 4) || '-'
        || '5' || pg_catalog.substr(v_hex, 14, 3) || '-'
        || pg_catalog.substr('89ab', ((pg_catalog.get_byte(v_hash, 8) >> 4) & 3) + 1, 1)
        || pg_catalog.substr(v_hex, 18, 3) || '-'
        || pg_catalog.substr(v_hex, 21, 12))::uuid;
end;
$$;

create or replace function app_private.try_json_object(p_value text)
returns jsonb language plpgsql immutable security definer set search_path = '' as $$
declare v_value jsonb;
begin
    if p_value is null or octet_length(p_value) > 262144 then return null; end if;
    v_value := p_value::jsonb;
    if jsonb_typeof(v_value) <> 'object' then return null; end if;
    return v_value;
exception when others then
    return null;
end;
$$;

create or replace function app_private.try_bigint(p_value text)
returns bigint language plpgsql immutable security definer set search_path = '' as $$
begin
    if p_value is null or p_value !~ '^-?[0-9]{1,15}$' then return null; end if;
    return p_value::bigint;
exception when others then
    return null;
end;
$$;

create or replace function app_private.try_numeric(p_value text)
returns numeric language plpgsql immutable security definer set search_path = '' as $$
begin
    if p_value is null or length(p_value) > 128 then return null; end if;
    return p_value::numeric;
exception when others then
    return null;
end;
$$;

create or replace function app_private.normalize_entity(p_value text)
returns text language sql immutable security definer set search_path = '' as $$
    select case regexp_replace(lower(coalesce(p_value, '')), '[^a-z0-9]', '', 'g')
        when 'produto' then 'produto'
        when 'equipamento' then 'equipamento'
        when 'local' then 'local'
        when 'insumo' then 'insumo'
        when 'unidade' then 'unidade'
        when 'profissional' then 'profissional'
        when 'fichatecnica' then 'ficha_tecnica'
        when 'lote' then 'lote'
        when 'movimentodelote' then 'movimento_de_lote'
        when 'medicao' then 'medicao'
        when 'resfriamento' then 'resfriamento'
        when 'visita' then 'visita'
        when 'respostadevisita' then 'resposta_de_visita'
        when 'naoconformidade' then 'nao_conformidade'
        when 'documento' then 'documento'
        when 'anexo' then 'anexo'
        when 'compromisso' then 'compromisso'
        else null
    end;
$$;

create or replace function app_private.module_for_entity(p_entity text)
returns text language sql immutable security definer set search_path = '' as $$
    select case p_entity
        when 'produto' then 'validades'
        when 'equipamento' then 'temperaturas'
        when 'local' then 'etiquetagem'
        when 'insumo' then 'fichas'
        when 'unidade' then 'equipe'
        when 'profissional' then 'equipe'
        when 'ficha_tecnica' then 'fichas'
        when 'lote' then 'validades'
        when 'movimento_de_lote' then 'validades'
        when 'medicao' then 'temperaturas'
        when 'resfriamento' then 'temperaturas'
        when 'visita' then 'visitas'
        when 'resposta_de_visita' then 'visitas'
        when 'nao_conformidade' then 'visitas'
        when 'documento' then 'documentos'
        when 'anexo' then 'documentos'
        when 'compromisso' then 'agenda'
        else null
    end;
$$;

create or replace function app_private.handle_auth_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
    v_name := left(coalesce(new.raw_user_meta_data->>'name', new.raw_user_meta_data->>'full_name', ''), 160);
    insert into public.profiles (id, email, display_name)
    values (new.id, new.email, v_name)
    on conflict (id) do update set email = excluded.email, updated_at = now();
    return new;
end;
$$;

create trigger auth_user_profile_insert
after insert on auth.users
for each row execute function app_private.handle_auth_user();
create trigger auth_user_profile_email_update
after update of email on auth.users
for each row execute function app_private.handle_auth_user();

create or replace function app_private.prevent_append_only_mutation()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
    raise exception using errcode = '55000', message = 'append-only table';
end;
$$;

create trigger record_versions_no_update_delete
before update or delete on public.record_versions
for each row execute function app_private.prevent_append_only_mutation();
create trigger record_versions_no_truncate
before truncate on public.record_versions
for each statement execute function app_private.prevent_append_only_mutation();
create trigger audit_events_no_update_delete
before update or delete on public.audit_events
for each row execute function app_private.prevent_append_only_mutation();
create trigger audit_events_no_truncate
before truncate on public.audit_events
for each statement execute function app_private.prevent_append_only_mutation();

create or replace function app_private.stamp_audit_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
    v_sequence bigint;
    v_previous_hash text;
    v_payload jsonb;
begin
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.organization_id::text, 0));
    select e.organization_sequence, e.event_hash
      into v_sequence, v_previous_hash
      from public.audit_events e
     where e.organization_id = new.organization_id
     order by e.organization_sequence desc
     limit 1;

    new.organization_sequence := coalesce(v_sequence, 0) + 1;
    new.previous_hash := v_previous_hash;
    new.received_at := clock_timestamp();
    v_payload := pg_catalog.jsonb_build_object(
        'id', new.id, 'organization_id', new.organization_id, 'unit_id', new.unit_id,
        'entity', new.entity, 'record_id', new.record_id, 'action', new.action,
        'description', new.description, 'actor_id', new.actor_id,
        'actor_name_snapshot', new.actor_name_snapshot,
        'actor_registration_snapshot', new.actor_registration_snapshot,
        'latitude', new.latitude, 'longitude', new.longitude,
        'previous_value', new.previous_value, 'new_value', new.new_value,
        'corrects_event_id', new.corrects_event_id,
        'client_recorded_at', pg_catalog.to_char(new.client_recorded_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        'received_at', pg_catalog.to_char(new.received_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        'organization_sequence', new.organization_sequence, 'previous_hash', new.previous_hash
    );
    new.event_hash := pg_catalog.encode(
        extensions.digest(pg_catalog.convert_to(v_payload::text, 'UTF8'), 'sha256'), 'hex'
    );
    return new;
end;
$$;
create trigger audit_events_stamp_before_insert
before insert on public.audit_events
for each row execute function app_private.stamp_audit_event();

-- RLS policies control reads; there are no client INSERT/DELETE grants on tenant data.
alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
alter table public.organization_memberships enable row level security;
alter table public.units enable row level security;
alter table public.unit_memberships enable row level security;
alter table public.synced_records enable row level security;
alter table public.record_versions enable row level security;
alter table public.audit_events enable row level security;

create policy organizations_member_read on public.organizations
for select to authenticated using (app_private.is_organization_member(id));
create policy profiles_self_or_manager_read on public.profiles
for select to authenticated using (app_private.can_read_profile(id));
create policy profiles_self_name_update on public.profiles
for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy organization_memberships_member_read on public.organization_memberships
for select to authenticated using (user_id = auth.uid() or app_private.is_organization_member(organization_id));
create policy units_assigned_read on public.units
for select to authenticated using (app_private.can_read_unit(id));
create policy unit_memberships_member_read on public.unit_memberships
for select to authenticated using (
    user_id = auth.uid() or app_private.is_organization_manager(organization_id)
);
create policy synced_records_unit_read on public.synced_records
for select to authenticated using (app_private.can_read_record(unit_id, entity));
create policy record_versions_unit_read on public.record_versions
for select to authenticated using (app_private.can_read_record(unit_id, entity));
create policy audit_events_scope_read on public.audit_events
for select to authenticated using (
    (unit_id is not null and app_private.can_read_record(unit_id, entity))
    or (unit_id is null and app_private.is_organization_member(organization_id))
);

revoke all on table public.organizations, public.profiles, public.organization_memberships,
    public.units, public.unit_memberships, public.synced_records, public.record_versions,
    public.audit_events from public, anon, authenticated, service_role;
grant select on table public.organizations, public.profiles, public.organization_memberships,
    public.units, public.unit_memberships, public.synced_records, public.record_versions,
    public.audit_events to authenticated;
grant update (display_name) on public.profiles to authenticated;

-- Helper execution is intentionally limited to authenticated policy evaluation and owner RPCs.
revoke all on all functions in schema app_private from public, anon, authenticated, service_role;
grant execute on function app_private.is_organization_member(uuid) to authenticated;
grant execute on function app_private.is_organization_manager(uuid) to authenticated;
grant execute on function app_private.can_read_unit(uuid) to authenticated;
grant execute on function app_private.can_read_record(uuid, text) to authenticated;
grant execute on function app_private.can_read_profile(uuid) to authenticated;

create or replace function public.apply_sync_batch(p_changes jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
    v_actor uuid := auth.uid();
    v_item jsonb;
    v_body jsonb;
    v_body_text text;
    v_change_id uuid;
    v_wire_record_id uuid;
    v_wire_record_text text;
    v_record_id uuid;
    v_response_visit_id uuid;
    v_response_item_id uuid;
    v_unit_id uuid;
    v_parent_id uuid;
    v_organization_id uuid;
    v_existing_unit uuid;
    v_existing_org uuid;
    v_entity text;
    v_type text;
    v_effective_type text;
    v_wire_id text;
    v_wire_author text;
    v_expected_hash text;
    v_existing_hash text;
    v_created_ms bigint;
    v_base_version bigint;
    v_current_version bigint;
    v_next_version bigint;
    v_current_body jsonb;
    v_result_body jsonb;
    v_is_deleted boolean;
    v_candidate_count bigint;
    v_module text;
    v_is_initial_response boolean;
    v_accepted jsonb := '[]'::jsonb;
    v_rejected jsonb := '[]'::jsonb;
    v_org_lock uuid;
begin
    if v_actor is null then
        raise exception using errcode = '28000', message = 'authentication required';
    end if;
    if p_changes is null or jsonb_typeof(p_changes) is distinct from 'array' then
        raise exception using errcode = '22023', message = 'p_changes must be an array';
    end if;
    if jsonb_array_length(p_changes) > 50 then
        raise exception using errcode = '22023', message = 'p_changes must be an array of at most 50 items';
    end if;

    -- A stable lock order serializes version checks and audit-chain appends per active tenant.
    for v_org_lock in
        select m.organization_id
          from public.organization_memberships m
         where m.user_id = v_actor and m.status = 'active'
         order by m.organization_id
    loop
        perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_org_lock::text, 0));
    end loop;

    for v_item in select value from jsonb_array_elements(p_changes)
    loop
        if jsonb_typeof(v_item) is distinct from 'object' then
            v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id', '', 'motivo', 'DADOS_INVALIDOS'));
            continue;
        end if;
        v_wire_id := v_item->>'id';
        v_change_id := app_private.try_uuid(v_wire_id);
        v_wire_record_text := v_item->>'registroId';
        v_wire_record_id := app_private.try_uuid(v_wire_record_text);
        v_record_id := v_wire_record_id;
        v_wire_author := v_item->>'autorId';
        v_body_text := v_item->>'corpo';
        v_body := app_private.try_json_object(v_body_text);
        v_created_ms := app_private.try_bigint(v_item->>'criadaEmMillis');
        v_base_version := app_private.try_bigint(v_item->>'versaoBase');
        v_entity := app_private.normalize_entity(v_item->>'entidade');
        v_type := case regexp_replace(upper(coalesce(v_item->>'tipo', '')), '[^A-Z0-9]', '', 'g')
            when 'CRIACAO' then 'criacao'
            when 'ATUALIZACAO' then 'atualizacao'
            when 'EXCLUSAO' then 'exclusao'
            else null
        end;
        v_effective_type := v_type;
        v_is_initial_response := false;
        v_response_visit_id := null;
        v_response_item_id := null;

        if (v_item - array['id','entidade','registroId','tipo','corpo','criadaEmMillis','autorId','versaoBase']::text[]) <> '{}'::jsonb
           or jsonb_typeof(v_item->'id') is distinct from 'string'
           or jsonb_typeof(v_item->'entidade') is distinct from 'string'
           or jsonb_typeof(v_item->'registroId') is distinct from 'string'
           or jsonb_typeof(v_item->'tipo') is distinct from 'string'
           or jsonb_typeof(v_item->'corpo') is distinct from 'string'
           or jsonb_typeof(v_item->'criadaEmMillis') is distinct from 'number'
           or jsonb_typeof(v_item->'autorId') is distinct from 'string'
           or (v_item ? 'versaoBase' and jsonb_typeof(v_item->'versaoBase') not in ('number','null'))
           or (v_item ? 'versaoBase' and jsonb_typeof(v_item->'versaoBase') = 'number'
               and app_private.try_bigint(v_item->>'versaoBase') is null)
           or v_change_id is null or (v_entity is distinct from 'resposta_de_visita' and v_wire_record_id is null) or v_body is null or v_created_ms is null
           or v_created_ms < 0 or v_created_ms > 4102444800000
           or v_entity is null or v_type is null then
            v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id', coalesce(v_wire_id, ''), 'motivo', 'DADOS_INVALIDOS'));
            continue;
        end if;
        if app_private.try_uuid(v_wire_author) is distinct from v_actor then
            v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id', v_wire_id, 'motivo', 'AUTORIA_INVALIDA'));
            continue;
        end if;
        if v_body ?| array[
            'organizationId','organization_id','orgId','org_id','organizacaoId','organizacao_id',
            'tenantId','tenant_id','unit_id'
        ] then
            v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id', v_wire_id, 'motivo', 'CAMPO_TENANT_NAO_PERMITIDO'));
            continue;
        end if;
        if v_entity = 'resposta_de_visita' then
            v_response_visit_id := app_private.json_uuid(v_body->'visitaId');
            v_response_item_id := app_private.response_item_uuid(v_body->>'itemId');
            v_wire_record_id := app_private.response_item_uuid(v_wire_record_text);
            if v_response_visit_id is null or v_response_item_id is null
               or v_wire_record_id is null or v_wire_record_id <> v_response_item_id then
                v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id', v_wire_id, 'motivo', 'IDENTIFICADOR_RESPOSTA_INVALIDO'));
                continue;
            end if;
            v_record_id := app_private.response_record_id(v_response_visit_id, v_response_item_id);
        end if;
        if v_entity in ('unidade', 'profissional', 'anexo') then
            v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id', v_wire_id, 'motivo', 'ENTIDADE_GERENCIADA_NO_SERVIDOR'));
            continue;
        end if;

        if (v_body ? 'unidadeId' and app_private.json_uuid(v_body->'unidadeId') is null)
           or (v_body ? 'unitId' and app_private.json_uuid(v_body->'unitId') is null)
           or (v_body ? 'unidadeId' and v_body ? 'unitId'
               and app_private.json_uuid(v_body->'unidadeId') <> app_private.json_uuid(v_body->'unitId')) then
            v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id', v_wire_id, 'motivo', 'UNIDADE_INVALIDA'));
            continue;
        end if;
        v_unit_id := app_private.json_uuid(coalesce(v_body->'unidadeId', v_body->'unitId'));
        if v_unit_id is null and v_entity = 'movimento_de_lote' then
            v_parent_id := app_private.json_uuid(v_body->'loteId');
            select r.unit_id into v_unit_id from public.synced_records r
             where r.entity = 'lote' and r.record_id = v_parent_id
               and app_private.can_read_record(r.unit_id, r.entity)
             order by r.organization_id limit 1;
        elsif v_unit_id is null and v_entity in ('resposta_de_visita', 'nao_conformidade') then
            v_parent_id := app_private.json_uuid(v_body->'visitaId');
            select r.unit_id into v_unit_id from public.synced_records r
             where r.entity = 'visita' and r.record_id = v_parent_id
               and app_private.can_read_record(r.unit_id, r.entity)
             order by r.organization_id limit 1;
        end if;

        v_existing_unit := null;
        v_existing_org := null;
        v_current_version := null;
        v_current_body := null;
        v_is_deleted := false;
        if v_type <> 'criacao' then
            select count(*) into v_candidate_count
             from public.synced_records r
             where r.entity = v_entity and r.record_id = v_record_id
               and app_private.can_read_record(r.unit_id, r.entity);
            if v_candidate_count > 1 then
                v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id', v_wire_id, 'motivo', 'REGISTRO_AMBIGUO'));
                continue;
            elsif v_candidate_count = 1 then
                select r.unit_id, r.organization_id, r.version, r.body, r.is_deleted
                  into v_existing_unit, v_existing_org, v_current_version, v_current_body, v_is_deleted
                  from public.synced_records r
                 where r.entity = v_entity and r.record_id = v_record_id
                   and app_private.can_read_record(r.unit_id, r.entity)
                 limit 1;
            end if;
            if v_existing_unit is null then
                if v_entity = 'resposta_de_visita' and v_type = 'atualizacao' then
                    v_is_initial_response := true;
                    v_effective_type := 'criacao';
                    if v_unit_id is null then
                        v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id', v_wire_id, 'motivo', 'REGISTRO_PAI_NAO_ENCONTRADO'));
                        continue;
                    end if;
                    select u.organization_id into v_organization_id from public.units u where u.id = v_unit_id;
                    if v_organization_id is null then
                        v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id', v_wire_id, 'motivo', 'UNIDADE_NAO_ENCONTRADA'));
                        continue;
                    end if;
                else
                    v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id', v_wire_id, 'motivo', 'REGISTRO_NAO_ENCONTRADO'));
                    continue;
                end if;
            else
                if v_unit_id is not null and v_unit_id <> v_existing_unit then
                    v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id', v_wire_id, 'motivo', 'UNIDADE_NAO_PODE_MUDAR', 'versaoNoServidor', v_current_version));
                    continue;
                end if;
                v_unit_id := v_existing_unit;
                v_organization_id := v_existing_org;
            end if;
        else
            if v_unit_id is null then
                v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id', v_wire_id, 'motivo', 'UNIDADE_OBRIGATORIA'));
                continue;
            end if;
            select u.organization_id into v_organization_id from public.units u where u.id = v_unit_id;
            if v_organization_id is null then
                v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id', v_wire_id, 'motivo', 'UNIDADE_NAO_ENCONTRADA'));
                continue;
            end if;
        end if;

        v_module := app_private.module_for_entity(v_entity);
        if not app_private.can_write_unit(v_unit_id, v_module) then
            v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id', v_wire_id, 'motivo', 'SEM_PERMISSAO'));
            continue;
        end if;
        v_expected_hash := pg_catalog.encode(
            extensions.digest(pg_catalog.convert_to(v_item::text, 'UTF8'), 'sha256'), 'hex'
        );
        select rv.request_hash into v_existing_hash
          from public.record_versions rv
         where rv.organization_id = v_organization_id and rv.change_id = v_change_id;
        if v_existing_hash is not null then
            if v_existing_hash = v_expected_hash then
                v_accepted := v_accepted || jsonb_build_array(v_wire_id);
            else
                v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id', v_wire_id, 'motivo', 'ID_REUTILIZADO'));
            end if;
            continue;
        end if;

        if v_effective_type = 'criacao' and not v_is_initial_response and exists (
            select 1 from public.synced_records r
             where r.organization_id = v_organization_id and r.entity = v_entity and r.record_id = v_record_id
        ) then
            v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id', v_wire_id, 'motivo', 'REGISTRO_JA_EXISTE'));
            continue;
        end if;
        if v_effective_type <> 'criacao' and v_is_deleted then
            v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id', v_wire_id, 'motivo', 'REGISTRO_EXCLUIDO', 'versaoNoServidor', v_current_version));
            continue;
        end if;
        if v_entity = 'movimento_de_lote' and not exists (
            select 1 from public.synced_records r where r.organization_id = v_organization_id
              and r.entity = 'lote' and r.record_id = app_private.json_uuid(coalesce(v_body->'loteId', v_current_body->'loteId'))
              and r.unit_id = v_unit_id and not r.is_deleted
        ) then
            v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id', v_wire_id, 'motivo', 'REGISTRO_PAI_NAO_ENCONTRADO'));
            continue;
        end if;
        if v_entity = 'resposta_de_visita' and not exists (
            select 1 from public.synced_records r where r.organization_id = v_organization_id
              and r.entity = 'visita' and r.record_id = app_private.json_uuid(coalesce(v_body->'visitaId', v_current_body->'visitaId'))
              and r.unit_id = v_unit_id and not r.is_deleted
        ) then
            v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id', v_wire_id, 'motivo', 'REGISTRO_PAI_NAO_ENCONTRADO'));
            continue;
        end if;
        if v_entity = 'nao_conformidade' and not exists (
            select 1 from public.synced_records r where r.organization_id = v_organization_id
              and r.entity = 'visita' and r.record_id = app_private.json_uuid(coalesce(v_body->'visitaId', v_current_body->'visitaId'))
              and r.unit_id = v_unit_id and not r.is_deleted
        ) then
            v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id', v_wire_id, 'motivo', 'REGISTRO_PAI_NAO_ENCONTRADO'));
            continue;
        end if;

        if v_effective_type = 'criacao' then
            if v_base_version is not null and v_base_version <> 0 then
                v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id', v_wire_id, 'motivo', 'VERSAO_BASE_INVALIDA', 'versaoNoServidor', 0));
                continue;
            end if;
            v_next_version := 1;
        else
            if v_base_version is null then
                if v_type = 'exclusao' then
                    v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id', v_wire_id, 'motivo', 'VERSAO_BASE_AUSENTE', 'versaoNoServidor', v_current_version));
                    continue;
                end if;
            elsif v_base_version <> v_current_version then
                v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id', v_wire_id, 'motivo', 'VERSAO_CONFLITANTE', 'versaoNoServidor', v_current_version));
                continue;
            end if;
            v_next_version := v_current_version + 1;
        end if;

        -- Updates can be sparse (for example, closing a nonconformity sends only
        -- its id and state). Store a shallow top-level merge as the new snapshot;
        -- retain the exact wire object separately for audit and idempotency.
        if v_entity='lote' and v_body->>'baixaMotivo' is not null and v_current_body->>'baixaMotivo' is null then
            v_body := v_body || jsonb_build_object('baixaAutorId',v_actor::text,
                'baixaAutorNome',coalesce((select display_name from public.profiles where id=v_actor),'Equipe'),
                'baixaAutorRegistro',(select professional_registration from public.profiles where id=v_actor));
        end if;
        v_result_body := case
            when v_effective_type = 'exclusao' then v_current_body
            when v_effective_type = 'atualizacao' then v_current_body || v_body
            else v_body
        end;

        if v_entity = 'medicao' and v_current_body is not null then
            if (v_result_body - array['acaoCorretiva','acaoCorretivaEmMillis','acaoAutorId','acaoAutorNome','acaoAutorRegistro'])
                is distinct from (v_current_body - array['acaoCorretiva','acaoCorretivaEmMillis','acaoAutorId','acaoAutorNome','acaoAutorRegistro'])
                or (v_current_body->>'acaoCorretiva' is not null and v_result_body is distinct from v_current_body) then
                v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id',v_wire_id,'motivo','MEDICAO_IMUTAVEL'));
                continue;
            end if;
            if v_body ? 'acaoCorretiva' and v_current_body->>'acaoCorretiva' is null then
                if coalesce(length(btrim(v_body->>'acaoCorretiva')),0) not between 4 and 2000
                   or coalesce(v_body->>'acaoCorretivaEmMillis','') !~ '^[0-9]{1,13}$' then
                    v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id',v_wire_id,'motivo','CORRECAO_INVALIDA'));
                    continue;
                end if;
                v_result_body := v_result_body || jsonb_build_object('acaoAutorId',v_actor::text,
                    'acaoAutorNome',(select display_name from public.profiles where id=v_actor),
                    'acaoAutorRegistro',(select professional_registration from public.profiles where id=v_actor));
            end if;
        end if;

        if v_entity = 'equipamento' then
            if not app_private.is_organization_manager(v_organization_id) then
                v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id',v_wire_id,'motivo','SEM_PERMISSAO'));
                continue;
            end if;
            if coalesce(length(btrim(v_result_body->>'nome')),0) not between 2 and 160
               or jsonb_typeof(v_result_body->'ativo') is distinct from 'boolean'
               or jsonb_typeof(v_result_body->'turnos') is distinct from 'array'
               or (jsonb_typeof(v_result_body->'minimo') is distinct from 'number'
                   and jsonb_typeof(v_result_body->'maximo') is distinct from 'number')
               or (v_result_body->>'minimo' is not null and jsonb_typeof(v_result_body->'minimo') <> 'number')
               or (v_result_body->>'maximo' is not null and jsonb_typeof(v_result_body->'maximo') <> 'number') then
                v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id',v_wire_id,'motivo','EQUIPAMENTO_INVALIDO'));
                continue;
            end if;
            if (v_result_body->>'minimo')::numeric not between -100 and 300
               or (v_result_body->>'maximo')::numeric not between -100 and 300
               or (v_result_body->>'minimo')::numeric > (v_result_body->>'maximo')::numeric
               or jsonb_array_length(v_result_body->'turnos') not between 1 and 3
               or exists(select 1 from jsonb_array_elements_text(v_result_body->'turnos') t(valor)
                         where valor is null or valor not in ('MANHA','TARDE','NOITE')) then
                v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id',v_wire_id,'motivo','EQUIPAMENTO_INVALIDO'));
                continue;
            end if;
        end if;

        -- A corrective-action lifecycle is stored on its source nonconformity,
        -- so every transition inherits the same tenant scope and version gate.
        -- Legacy mobile records without these fields remain readable/updatable.
        if v_entity = 'nao_conformidade' then
            if (v_result_body ? 'situacaoAcao' and (
                    jsonb_typeof(v_result_body->'situacaoAcao') is distinct from 'string'
                    or v_result_body->>'situacaoAcao' not in ('PENDENTE','EM_ANDAMENTO','EM_VERIFICACAO','CONCLUIDA')
                ))
               or (v_result_body ? 'resultadoEficacia' and (
                    jsonb_typeof(v_result_body->'resultadoEficacia') is distinct from 'string'
                    or v_result_body->>'resultadoEficacia' not in ('EFICAZ','NAO_EFICAZ')
                ))
               or exists (
                    select 1 from pg_catalog.jsonb_each(v_result_body) kv(key, value)
                     where kv.key in ('acaoCorretiva','execucaoDescricao','verificacaoDescricao')
                       and kv.value <> 'null'::jsonb
                       and (jsonb_typeof(kv.value) is distinct from 'string' or octet_length(kv.value #>> '{}') > 2000)
                )
               or exists (
                    select 1 from pg_catalog.jsonb_each(v_result_body) kv(key, value)
                     where kv.key in ('execucaoEmMillis','verificacaoEmMillis','fechadaEmMillis')
                       and kv.value <> 'null'::jsonb
                       and (jsonb_typeof(kv.value) is distinct from 'number'
                            or app_private.try_bigint(kv.value #>> '{}') is null
                            or app_private.try_bigint(kv.value #>> '{}') < 0
                            or app_private.try_bigint(kv.value #>> '{}') > 4102444800000)
                ) then
                v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id', v_wire_id, 'motivo', 'ACAO_CORRETIVA_INVALIDA'));
                continue;
            end if;

            if (v_body ? 'resultadoEficacia' or v_body->>'situacaoAcao' = 'CONCLUIDA')
               and not app_private.is_organization_manager(v_organization_id) then
                v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id', v_wire_id, 'motivo', 'SEM_PERMISSAO'));
                continue;
            end if;

            if (v_result_body->>'situacaoAcao' = 'EM_ANDAMENTO'
                    and length(btrim(coalesce(v_result_body->>'acaoCorretiva', ''))) < 4)
               or (v_result_body->>'situacaoAcao' = 'EM_VERIFICACAO'
                    and (length(btrim(coalesce(v_result_body->>'acaoCorretiva', ''))) < 4
                         or length(btrim(coalesce(v_result_body->>'execucaoDescricao', ''))) < 4
                         or app_private.try_bigint(v_result_body->>'execucaoEmMillis') is null
                         or (v_current_body->>'situacaoAcao' = 'EM_ANDAMENTO'
                             and v_body->>'situacaoAcao' = 'EM_VERIFICACAO'
                             and (not (v_body ? 'execucaoDescricao') or not (v_body ? 'execucaoEmMillis')))))
               or (v_result_body->>'situacaoAcao' in ('PENDENTE','EM_ANDAMENTO','EM_VERIFICACAO')
                    and v_result_body->'fechada' = 'true'::jsonb)
               or (v_result_body->>'situacaoAcao' = 'CONCLUIDA'
                    and (v_result_body->>'resultadoEficacia' is distinct from 'EFICAZ'
                         or v_result_body->'fechada' is distinct from 'true'::jsonb
                         or length(btrim(coalesce(v_result_body->>'acaoCorretiva', ''))) < 4
                         or length(btrim(coalesce(v_result_body->>'execucaoDescricao', ''))) < 4
                         or app_private.try_bigint(v_result_body->>'execucaoEmMillis') is null
                         or length(btrim(coalesce(v_result_body->>'verificacaoDescricao', ''))) < 4
                         or app_private.try_bigint(v_result_body->>'verificacaoEmMillis') is null))
               or (v_result_body->>'resultadoEficacia' = 'NAO_EFICAZ'
                    and (v_result_body->>'situacaoAcao' is distinct from 'EM_ANDAMENTO'
                         and v_result_body->>'situacaoAcao' is distinct from 'EM_VERIFICACAO'
                         or v_result_body->'fechada' is distinct from 'false'::jsonb))
               or (v_result_body->>'resultadoEficacia' = 'EFICAZ'
                    and v_result_body->>'situacaoAcao' is distinct from 'CONCLUIDA') then
                v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id', v_wire_id, 'motivo', 'ACAO_CORRETIVA_INVALIDA'));
                continue;
            end if;
        end if;

        if v_entity='lote' then
            if v_current_body->>'baixaMotivo' is not null and exists (
                select 1 from unnest(array['baixaMotivo','baixaQuantidade','baixaObservacao','baixaCustoEstimado','baixaEmMillis','baixaAutorId','baixaAutorNome','baixaAutorRegistro']) campo
                 where v_body ? campo and v_body->campo is distinct from v_current_body->campo
            ) then
                v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id',v_wire_id,'motivo','BAIXA_JA_REGISTRADA'));
                continue;
            end if;
            if v_result_body->>'baixaMotivo' is not null and (
                v_result_body->>'baixaMotivo' not in ('CONSUMO','TRANSFERENCIA','DESCARTE_VENCIMENTO','DESCARTE_AVARIA','DESCARTE_TEMPERATURA','DEVOLUCAO')
                or coalesce(app_private.try_numeric(v_result_body->>'baixaQuantidade'),0)<=0
                or coalesce(app_private.try_numeric(v_result_body->>'quantidade'),0)<=0
                or app_private.try_numeric(v_result_body->>'baixaQuantidade')>app_private.try_numeric(v_result_body->>'quantidade')
                or coalesce(app_private.try_bigint(v_result_body->>'baixaEmMillis'),0) not between 1 and 4102444800000
                or length(coalesce(v_result_body->>'baixaObservacao',''))>2000
                or (v_result_body->>'baixaCustoEstimado' is not null and
                    (app_private.try_bigint(v_result_body->>'baixaCustoEstimado') is null or app_private.try_bigint(v_result_body->>'baixaCustoEstimado')<0))
            ) then
                v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id',v_wire_id,'motivo','BAIXA_INVALIDA'));
                continue;
            end if;
        end if;

        if v_entity = 'documento' then
            if v_effective_type not in ('criacao','atualizacao')
               or (v_effective_type='atualizacao' and (v_body-array['id','unidadeId','arquivoCaminho','arquivoNome']::text[])<>'{}'::jsonb)
               or length(btrim(coalesce(v_result_body->>'titulo',''))) not between 3 and 160
               or coalesce(v_result_body->>'tipo','') not in ('POP','MANUAL_BOAS_PRATICAS','LAUDO_AGUA','LAUDO_PRAGAS','LAUDO_LIMPEZA_CAIXA','ALVARA','TREINAMENTO','OUTRO')
               or coalesce(app_private.try_bigint(v_result_body->>'versao'),0) not between 1 and 2147483647
               or coalesce(v_result_body->>'emitidoEmIso','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
               or (v_result_body->>'venceEmIso' is not null and v_result_body->>'venceEmIso' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
               or (v_result_body->>'arquivoCaminho' is not null and v_result_body->>'arquivoCaminho' !~
                    ('^'||v_organization_id::text||'/'||v_unit_id::text||'/'||v_record_id::text||'/[0-9a-f]{32}\.pdf$'))
               or length(coalesce(v_result_body->>'arquivoNome',''))>160
               or (app_private.try_bigint(v_result_body->>'versao')=1 and v_result_body->>'substituiVersao' is not null)
               or (app_private.try_bigint(v_result_body->>'versao')>1 and not exists (
                    select 1 from public.synced_records anterior
                     where anterior.organization_id=v_organization_id and anterior.unit_id=v_unit_id
                       and anterior.entity='documento' and not anterior.is_deleted
                       and anterior.record_id::text=v_result_body->>'substituiVersao'
                       and app_private.try_bigint(anterior.body->>'versao')+1=app_private.try_bigint(v_result_body->>'versao')
               )) then
                v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id',v_wire_id,'motivo','DOCUMENTO_INVALIDO'));
                continue;
            end if;
            begin
                perform (v_result_body->>'emitidoEmIso')::date;
                perform (v_result_body->>'venceEmIso')::date;
                if (v_result_body->>'venceEmIso')::date<(v_result_body->>'emitidoEmIso')::date then
                    v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id',v_wire_id,'motivo','DOCUMENTO_INVALIDO'));
                    continue;
                end if;
            exception when invalid_datetime_format or datetime_field_overflow then
                v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id',v_wire_id,'motivo','DOCUMENTO_INVALIDO'));
                continue;
            end;
        end if;

        if v_entity = 'compromisso' and v_effective_type <> 'exclusao' then
            if coalesce(v_result_body->>'tipo','') not in ('VISITA_TECNICA','REINSPECAO','TREINAMENTO','IMPLANTACAO')
               or coalesce(v_result_body->>'situacao','') not in ('AGENDADA','CONFIRMADA','CONCLUIDA','CANCELADA')
               or coalesce(app_private.try_bigint(v_result_body->>'duracaoEmMinutos'),0) not between 1 and 1440
               or length(coalesce(v_result_body->>'observacao',''))>500
               or coalesce(v_result_body->>'quando','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]{1,9})?)?$'
               or not exists (
                    select 1 from public.organization_memberships pessoa
                     where pessoa.organization_id=v_organization_id and pessoa.status='active'
                       and pessoa.user_id::text=v_result_body->>'profissionalId'
                       and (pessoa.role in ('responsavelTecnica','nutricionista') or exists (
                            select 1 from public.unit_memberships acesso
                             where acesso.organization_id=v_organization_id and acesso.unit_id=v_unit_id
                               and acesso.user_id=pessoa.user_id and acesso.active and 'agenda'=any(acesso.modules)
                       ))
               ) then
                v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id',v_wire_id,'motivo','COMPROMISSO_INVALIDO'));
                continue;
            end if;
            begin
                perform (v_result_body->>'quando')::timestamp;
            exception when invalid_datetime_format or datetime_field_overflow then
                v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id',v_wire_id,'motivo','COMPROMISSO_INVALIDO'));
                continue;
            end;
        end if;

        if v_entity = 'ficha_tecnica' then
            -- Cada revisão tem identidade própria; referências históricas não mudam.
            if v_effective_type <> 'criacao'
               or jsonb_typeof(v_result_body->'nome') is distinct from 'string'
               or length(btrim(coalesce(v_result_body->>'nome',''))) not between 3 and 160
               or coalesce(app_private.try_bigint(v_result_body->>'versao'),0) not between 1 and 2147483647
               or coalesce(app_private.try_bigint(v_result_body->>'porcoes'),0) not between 1 and 1000000000
               or coalesce(app_private.try_numeric(v_result_body->'rendimento'->>'valor'),0) <= 0
               or app_private.try_numeric(v_result_body->'rendimento'->>'valor') > 1000000000
               or coalesce(v_result_body->'rendimento'->>'unidade','') not in ('GRAMA','QUILO','MILILITRO','LITRO','UNIDADE')
               or coalesce(v_result_body->>'conservacao','') not in ('RESFRIADO','CONGELADO','AMBIENTE','DESCONGELAMENTO')
               or jsonb_typeof(v_result_body->'ingredientes') is distinct from 'array'
               or jsonb_array_length(case when jsonb_typeof(v_result_body->'ingredientes')='array' then v_result_body->'ingredientes' else '[]'::jsonb end) not between 1 and 200
               or jsonb_typeof(v_result_body->'modoDePreparo') is distinct from 'array'
               or jsonb_typeof(v_result_body->'utensilios') is distinct from 'array'
            then
                v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id',v_wire_id,'motivo','FICHA_INVALIDA'));
                continue;
            end if;
            if (app_private.try_bigint(v_result_body->>'versao')=1 and nullif(v_result_body->>'substituiVersao','') is not null)
               or (app_private.try_bigint(v_result_body->>'versao')>1 and not exists (
                    select 1 from public.synced_records origem
                     where origem.organization_id=v_organization_id and origem.unit_id=v_unit_id
                       and origem.entity='ficha_tecnica' and not origem.is_deleted
                       and origem.record_id::text=v_result_body->>'substituiVersao'
                       and app_private.try_bigint(origem.body->>'versao')+1=app_private.try_bigint(v_result_body->>'versao')
               ))
               or (nullif(v_result_body->>'produtoId','') is not null and not exists (
                    select 1 from public.synced_records produto
                     where produto.organization_id=v_organization_id and produto.unit_id=v_unit_id
                       and produto.entity='produto' and not produto.is_deleted
                       and produto.record_id::text=v_result_body->>'produtoId'
               ))
               or exists (
                    select 1 from jsonb_array_elements(v_result_body->'ingredientes') ingrediente
                     where coalesce(app_private.try_numeric(ingrediente->>'quantidade'),0)<=0
                        or app_private.try_numeric(ingrediente->>'quantidade')>1000000000
                        or coalesce(app_private.try_numeric(ingrediente->>'fatorDeCorrecao'),0) not between 1 and 1000000
                        or coalesce(ingrediente->>'unidade','') not in ('GRAMA','QUILO','MILILITRO','LITRO','UNIDADE')
                        or not exists (
                            select 1 from public.synced_records insumo
                             where insumo.organization_id=v_organization_id and insumo.unit_id=v_unit_id
                               and insumo.entity='insumo' and not insumo.is_deleted
                               and insumo.record_id::text=ingrediente->>'insumoId'
                               and ((ingrediente->>'unidade'='UNIDADE')=(insumo.body->>'precoPorUnidade'='UNIDADE'))
                        )
               )
               or jsonb_array_length(v_result_body->'modoDePreparo')>50
               or exists (
                    select 1 from jsonb_array_elements(v_result_body->'modoDePreparo') passo
                     where jsonb_typeof(passo->'descricao') is distinct from 'string'
                        or length(btrim(coalesce(passo->>'descricao',''))) not between 1 and 2000
                        or coalesce(app_private.try_bigint(passo->>'ordem'),0) not between 1 and 50
                        or jsonb_typeof(passo->'pontoCritico') is distinct from 'boolean'
               )
            then
                v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id',v_wire_id,'motivo','FICHA_REFERENCIA_INVALIDA'));
                continue;
            end if;
        end if;

        if v_entity = 'insumo' and (
               jsonb_typeof(v_result_body->'nome') is distinct from 'string'
               or length(btrim(coalesce(v_result_body->>'nome', ''))) not between 1 and 160
               or jsonb_typeof(v_result_body->'precoCentavos') is distinct from 'number'
               or app_private.try_bigint(v_result_body->>'precoCentavos') is null
               or app_private.try_bigint(v_result_body->>'precoCentavos') < 0
               or jsonb_typeof(v_result_body->'precoPorQuantidade') is distinct from 'number'
               or app_private.try_numeric(v_result_body->>'precoPorQuantidade') is null
               or app_private.try_numeric(v_result_body->>'precoPorQuantidade') <= 0
               or app_private.try_numeric(v_result_body->>'precoPorQuantidade') > 1000000000
               or jsonb_typeof(v_result_body->'precoPorUnidade') is distinct from 'string'
               or v_result_body->>'precoPorUnidade' not in ('GRAMA','QUILO','MILILITRO','LITRO','UNIDADE')
               or jsonb_typeof(v_result_body->'densidade') is distinct from 'number'
               or app_private.try_numeric(v_result_body->>'densidade') is null
               or app_private.try_numeric(v_result_body->>'densidade') <= 0
               or app_private.try_numeric(v_result_body->>'densidade') > 1000000
               or jsonb_typeof(v_result_body->'composicaoPor100') is distinct from 'object'
               or jsonb_typeof(v_result_body->'alergenicos') is distinct from 'array'
               or jsonb_typeof(v_result_body->'podeConter') is distinct from 'array'
               or jsonb_typeof(v_result_body->'origemDaComposicao') is distinct from 'string'
               or v_result_body->>'origemDaComposicao' not in ('TABELA_PUBLICA','ROTULO_DO_FORNECEDOR','LAUDO_PROPRIO','ESTIMADA')
               or (v_result_body ? 'referenciaDaComposicao' and jsonb_typeof(v_result_body->'referenciaDaComposicao') not in ('string','null'))
               or jsonb_typeof(v_result_body->'transgenico') is distinct from 'boolean'
               or exists (
                    select 1
                      from jsonb_array_elements(case when jsonb_typeof(v_result_body->'alergenicos') = 'array' then v_result_body->'alergenicos' else '[]'::jsonb end) valor
                     where jsonb_typeof(valor) is distinct from 'string'
                        or valor #>> '{}' not in ('TRIGO','CENTEIO','CEVADA','AVEIA','TRITICALE','CRUSTACEOS','OVOS','PEIXES','AMENDOIM','SOJA','LEITE','AMENDOA','AVELA','CASTANHA_DE_CAJU','CASTANHA_DO_BRASIL','MACADAMIA','NOZES','PECA','PISTACHE','PINOLI','CASTANHAS','LATEX_NATURAL')
               )
               or exists (
                    select 1
                      from jsonb_array_elements(case when jsonb_typeof(v_result_body->'podeConter') = 'array' then v_result_body->'podeConter' else '[]'::jsonb end) valor
                     where jsonb_typeof(valor) is distinct from 'string'
                        or valor #>> '{}' not in ('TRIGO','CENTEIO','CEVADA','AVEIA','TRITICALE','CRUSTACEOS','OVOS','PEIXES','AMENDOIM','SOJA','LEITE','AMENDOA','AVELA','CASTANHA_DE_CAJU','CASTANHA_DO_BRASIL','MACADAMIA','NOZES','PECA','PISTACHE','PINOLI','CASTANHAS','LATEX_NATURAL')
               )
               or exists (
                    select 1 from (values
                        ('kcal'), ('carboidratos'), ('acucaresTotais'), ('acucaresAdicionados'),
                        ('proteinas'), ('gordurasTotais'), ('gordurasSaturadas'), ('gordurasTrans'), ('fibra'), ('sodio')
                    ) campo(nome)
                    where jsonb_typeof(v_result_body->'composicaoPor100'->campo.nome) is distinct from 'number'
                       or app_private.try_numeric(v_result_body->'composicaoPor100'->>campo.nome) is null
                       or app_private.try_numeric(v_result_body->'composicaoPor100'->>campo.nome) < 0
                       or app_private.try_numeric(v_result_body->'composicaoPor100'->>campo.nome) > 1000000000
               )
               or app_private.try_numeric(v_result_body->'composicaoPor100'->>'acucaresAdicionados')
                    > app_private.try_numeric(v_result_body->'composicaoPor100'->>'acucaresTotais')
               or app_private.try_numeric(v_result_body->'composicaoPor100'->>'gordurasSaturadas')
                    + app_private.try_numeric(v_result_body->'composicaoPor100'->>'gordurasTrans')
                    > app_private.try_numeric(v_result_body->'composicaoPor100'->>'gordurasTotais')
           ) then
            v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('id', v_wire_id, 'motivo', 'INSUMO_INVALIDO'));
            continue;
        end if;

        insert into public.record_versions (
            organization_id, entity, record_id, version, base_version, unit_id,
            change_id, change_type, body, submitted_body, is_deleted, actor_id,
            client_created_at, request_hash
        ) values (
            v_organization_id, v_entity, v_record_id, v_next_version, v_base_version,
            v_unit_id, v_change_id, v_effective_type,
            v_result_body,
            v_body, v_effective_type = 'exclusao', v_actor,
            pg_catalog.to_timestamp(v_created_ms::double precision / 1000.0), v_expected_hash
        );

        if v_effective_type = 'criacao' then
            insert into public.synced_records (
                organization_id, unit_id, entity, record_id, version, body,
                is_deleted, last_change_id, updated_by
            ) values (
                v_organization_id, v_unit_id, v_entity, v_record_id, v_next_version,
                v_body, false, v_change_id, v_actor
            );
        else
            update public.synced_records
               set version = v_next_version,
                   body = v_result_body,
                   is_deleted = v_effective_type = 'exclusao',
                   last_change_id = v_change_id,
                   updated_by = v_actor,
                   updated_at = now()
             where organization_id = v_organization_id and entity = v_entity and record_id = v_record_id;
        end if;

        v_accepted := v_accepted || jsonb_build_array(v_wire_id);
    end loop;

    return pg_catalog.jsonb_build_object('aceitos', v_accepted, 'recusados', v_rejected);
end;
$$;
comment on function public.apply_sync_batch(jsonb) is
'Transactional per accepted item with partial conflict results. Organization, unit scope, and actor derive from auth.uid() and existing server records; callers cannot choose a tenant.';

create or replace function public.apply_portal_change(p_change jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
    v_actor uuid := auth.uid();
    v_change jsonb;
    v_result jsonb;
    v_change_id uuid;
    v_entity text;
    v_record_id uuid;
    v_parent_id uuid;
    v_body jsonb;
    v_requested_unit_id uuid;
    v_organization_id uuid;
    v_unit_id uuid;
    v_version bigint;
    v_change_type text;
    v_client_recorded_at timestamptz;
    v_version_hash text;
    v_audit_event_id uuid;
    v_audit_digest bytea;
    v_audit_hex text;
    v_audit_request_hash text;
    v_existing_request_hash text;
    v_actor_name text;
    v_actor_registration text;
    v_description text;
    v_match_count bigint;
    v_equipment jsonb;
begin
    if v_actor is null then
        raise exception using errcode = '28000', message = 'authentication required';
    end if;
    if p_change is null or jsonb_typeof(p_change) is distinct from 'object'
       or (p_change - array['id','entidade','registroId','tipo','corpo','criadaEmMillis','versaoBase']::text[]) <> '{}'::jsonb
       or jsonb_typeof(p_change->'id') is distinct from 'string'
       or jsonb_typeof(p_change->'entidade') is distinct from 'string'
       or jsonb_typeof(p_change->'registroId') is distinct from 'string'
       or jsonb_typeof(p_change->'tipo') is distinct from 'string'
       or jsonb_typeof(p_change->'corpo') is distinct from 'string'
       or jsonb_typeof(p_change->'criadaEmMillis') is distinct from 'number'
       or (p_change ? 'versaoBase' and jsonb_typeof(p_change->'versaoBase') not in ('number','null')) then
        raise exception using errcode = '22023', message = 'invalid portal change shape';
    end if;

    -- The browser never chooses the actor, even if a direct RPC caller includes one.
    v_change := p_change || pg_catalog.jsonb_build_object('autorId', v_actor::text);
    v_change_id := app_private.try_uuid(v_change->>'id');
    v_entity := app_private.normalize_entity(v_change->>'entidade');
    v_record_id := app_private.try_uuid(v_change->>'registroId');
    v_body := app_private.try_json_object(v_change->>'corpo');
    if v_entity = 'resposta_de_visita' and v_body is not null then
        v_record_id := app_private.response_record_id(
            app_private.json_uuid(v_body->'visitaId'),
            app_private.response_item_uuid(v_body->>'itemId')
        );
    end if;
    v_requested_unit_id := app_private.json_uuid(coalesce(v_body->'unidadeId', v_body->'unitId'));

    -- Online measurements use the current authorized equipment configuration.
    -- Mobile keeps its captured historical evaluation when syncing offline work.
    if v_entity = 'medicao' and not (v_body ? 'acaoCorretiva') then
        if jsonb_typeof(v_body->'leitura') is distinct from 'number'
           or app_private.json_uuid(v_body->'equipamentoId') is null
           or v_requested_unit_id is null then
            raise exception 'Medição inválida.' using errcode = '22023';
        end if;
        select organization_id into v_organization_id from public.units where id = v_requested_unit_id;
        if v_organization_id is null or not app_private.can_write_unit(v_requested_unit_id,'temperaturas') then
            raise exception 'Unidade indisponível para medição.' using errcode = '42501';
        end if;
        perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_organization_id::text,0));
        select body into v_equipment from public.synced_records
         where organization_id=v_organization_id and unit_id=v_requested_unit_id and entity='equipamento'
           and record_id=app_private.json_uuid(v_body->'equipamentoId') and not is_deleted;
        if v_equipment is null or coalesce((v_equipment->>'ativo')::boolean,true) is not true
           or (jsonb_typeof(v_equipment->'minimo') is distinct from 'number'
               and jsonb_typeof(v_equipment->'maximo') is distinct from 'number') then
            raise exception 'Equipamento inativo ou sem faixa configurada.' using errcode = '22023';
        end if;
        v_body := v_body || jsonb_build_object('minimo',v_equipment->'minimo','maximo',v_equipment->'maximo',
            'nomeDoEquipamento',v_equipment->>'nome',
            'dentroDaFaixa',((v_equipment->>'minimo' is null or (v_body->>'leitura')::numeric >= (v_equipment->>'minimo')::numeric)
                and (v_equipment->>'maximo' is null or (v_body->>'leitura')::numeric <= (v_equipment->>'maximo')::numeric)));
        v_change := v_change || jsonb_build_object('corpo',v_body::text);
    end if;

    -- Reuse the same entity, shape, version, membership, and module checks as mobile sync.
    v_result := public.apply_sync_batch(pg_catalog.jsonb_build_array(v_change));
    if not exists (
        select 1
          from pg_catalog.jsonb_array_elements_text(coalesce(v_result->'aceitos', '[]'::jsonb)) accepted(id)
         where accepted.id = v_change->>'id'
    ) then
        return v_result;
    end if;

    if v_change_id is null or v_entity is null or v_record_id is null then
        raise exception using errcode = '22023', message = 'accepted portal change has invalid identity';
    end if;

    -- Resolve the exact accepted version. An omitted unit is safe only when the
    -- accepted change identifies exactly one visible unit/organization.
    select count(*) into v_match_count
      from public.record_versions rv
     where rv.change_id = v_change_id
       and rv.actor_id = v_actor
       and rv.entity = v_entity
       and rv.record_id = v_record_id
       and (v_requested_unit_id is null or rv.unit_id = v_requested_unit_id);
    if v_match_count <> 1 then
        raise exception using errcode = '40001', message = 'accepted portal change is ambiguous';
    end if;

    select rv.organization_id, rv.unit_id, rv.version, rv.change_type,
           rv.client_created_at, rv.request_hash
      into v_organization_id, v_unit_id, v_version, v_change_type,
           v_client_recorded_at, v_version_hash
      from public.record_versions rv
     where rv.change_id = v_change_id
       and rv.actor_id = v_actor
       and rv.entity = v_entity
       and rv.record_id = v_record_id
       and (v_requested_unit_id is null or rv.unit_id = v_requested_unit_id)
     limit 1;

    v_audit_digest := extensions.digest(
        pg_catalog.decode('9a8fe86177ca5eedafdc39e6755593fd', 'hex')
        || pg_catalog.convert_to(v_organization_id::text || ':' || v_change_id::text, 'UTF8'),
        'sha1'
    );
    v_audit_hex := pg_catalog.encode(pg_catalog.substr(v_audit_digest, 1, 16), 'hex');
    v_audit_event_id := (
        pg_catalog.substr(v_audit_hex, 1, 8) || '-' || pg_catalog.substr(v_audit_hex, 9, 4) || '-'
        || '5' || pg_catalog.substr(v_audit_hex, 14, 3) || '-'
        || pg_catalog.substr('89ab', ((pg_catalog.get_byte(v_audit_digest, 8) >> 4) & 3) + 1, 1)
        || pg_catalog.substr(v_audit_hex, 18, 3) || '-' || pg_catalog.substr(v_audit_hex, 21, 12)
    )::uuid;
    v_audit_request_hash := pg_catalog.encode(
        extensions.digest(
            pg_catalog.convert_to(v_organization_id::text || ':' || v_change_id::text || ':' || v_version_hash, 'UTF8'),
            'sha256'
        ),
        'hex'
    );

    select e.request_hash into v_existing_request_hash
      from public.audit_events e
     where e.id = v_audit_event_id;
    if v_existing_request_hash is not null then
        if v_existing_request_hash <> v_audit_request_hash then
            raise exception using errcode = '23505', message = 'portal audit event id reused with different payload';
        end if;
        return v_result;
    end if;

    select coalesce(p.display_name, ''), p.professional_registration
      into v_actor_name, v_actor_registration
      from public.profiles p
     where p.id = v_actor;
    v_description := case
        when v_entity = 'nao_conformidade' and v_body->>'situacaoAcao' = 'EM_ANDAMENTO' then 'Ação corretiva iniciada ou retomada no portal'
        when v_entity = 'nao_conformidade' and v_body->>'situacaoAcao' = 'EM_VERIFICACAO' then 'Execução enviada para verificação de eficácia'
        when v_entity = 'nao_conformidade' and v_body->>'situacaoAcao' = 'CONCLUIDA' then 'Eficácia confirmada no portal'
        when v_change_type = 'criacao' then 'Registro criado no portal'
        when v_change_type = 'exclusao' then 'Registro removido no portal'
        else 'Registro atualizado no portal'
    end;

    insert into public.audit_events (
        id, organization_id, unit_id, entity, record_id, action, description,
        actor_id, actor_name_snapshot, actor_registration_snapshot,
        client_recorded_at, request_hash
    ) values (
        v_audit_event_id, v_organization_id, v_unit_id, v_entity, v_record_id,
        case when v_change_type = 'criacao' then 'CRIACAO' else 'ALTERACAO' end,
        v_description, v_actor, coalesce(v_actor_name, ''), v_actor_registration,
        v_client_recorded_at, v_audit_request_hash
    );

    return v_result;
end;
$$;
comment on function public.apply_portal_change(jsonb) is
'Applies one browser change through apply_sync_batch and appends one idempotent server-authored audit event in the same transaction.';

create or replace function public.append_audit_events(p_events jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
    v_actor uuid := auth.uid();
    v_item jsonb;
    v_event_id uuid;
    v_record_id uuid;
    v_unit_id uuid;
    v_organization_id uuid;
    v_correction_id uuid;
    v_entity text;
    v_action text;
    v_author_id uuid;
    v_client_ms bigint;
    v_name text;
    v_registration text;
    v_request_hash text;
    v_existing_hash text;
    v_role text;
    v_status text;
    v_latitude double precision;
    v_longitude double precision;
    v_accepted jsonb := '[]'::jsonb;
    v_org_lock uuid;
begin
    if v_actor is null then
        raise exception using errcode = '28000', message = 'authentication required';
    end if;
    if p_events is null or jsonb_typeof(p_events) is distinct from 'array' then
        raise exception using errcode = '22023', message = 'p_events must be an array';
    end if;
    if jsonb_array_length(p_events) > 100 then
        raise exception using errcode = '22023', message = 'p_events must be an array of at most 100 items';
    end if;

    for v_org_lock in
        select m.organization_id
          from public.organization_memberships m
         where m.user_id = v_actor and m.status = 'active'
         order by m.organization_id
    loop
        perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_org_lock::text, 0));
    end loop;

    for v_item in select value from jsonb_array_elements(p_events)
    loop
        if jsonb_typeof(v_item) is distinct from 'object' then
            raise exception using errcode = '22023', message = 'invalid audit event shape';
        end if;
        if (v_item - array[
               'id','unidadeId','entidade','registroId','acao','descricao','autorId','autorNome',
               'latitude','longitude','valorAnterior','valorNovo','corrigeEvento','registradoEmMillis'
           ]::text[]) <> '{}'::jsonb then
            raise exception using errcode = '22023', message = 'invalid audit event shape';
        end if;
        v_event_id := app_private.try_uuid(v_item->>'id');
        v_record_id := app_private.try_uuid(v_item->>'registroId');
        v_author_id := app_private.try_uuid(v_item->>'autorId');
        if v_item ? 'unidadeId'
           and jsonb_typeof(v_item->'unidadeId') not in ('string','object','null') then
            raise exception using errcode = '22023', message = 'invalid unit id';
        end if;
        if v_item ? 'unidadeId' and jsonb_typeof(v_item->'unidadeId') <> 'null'
           and app_private.json_uuid(v_item->'unidadeId') is null then
            raise exception using errcode = '22023', message = 'invalid unit id';
        end if;
        if v_item ? 'corrigeEvento' and jsonb_typeof(v_item->'corrigeEvento') not in ('string','null') then
            raise exception using errcode = '22023', message = 'invalid correction id';
        end if;
        if v_item ? 'valorAnterior' and jsonb_typeof(v_item->'valorAnterior') not in ('string','null') then
            raise exception using errcode = '22023', message = 'invalid previous value';
        end if;
        if v_item ? 'valorNovo' and jsonb_typeof(v_item->'valorNovo') not in ('string','null') then
            raise exception using errcode = '22023', message = 'invalid new value';
        end if;
        v_unit_id := app_private.json_uuid(v_item->'unidadeId');
        v_correction_id := app_private.try_uuid(v_item->>'corrigeEvento');
        v_entity := app_private.normalize_entity(v_item->>'entidade');
        v_action := regexp_replace(upper(coalesce(v_item->>'acao', '')), '[^A-Z0-9]', '', 'g');
        v_client_ms := app_private.try_bigint(v_item->>'registradoEmMillis');
        if v_entity = 'resposta_de_visita' then
            v_record_id := app_private.response_item_uuid(v_item->>'registroId');
        end if;
        if jsonb_typeof(v_item->'id') is distinct from 'string'
           or jsonb_typeof(v_item->'registroId') is distinct from 'string'
           or jsonb_typeof(v_item->'autorId') is distinct from 'string'
           or jsonb_typeof(v_item->'entidade') is distinct from 'string'
           or jsonb_typeof(v_item->'acao') is distinct from 'string'
           or jsonb_typeof(v_item->'descricao') is distinct from 'string'
           or jsonb_typeof(v_item->'autorNome') is distinct from 'string'
           or length(v_item->>'autorNome') > 160
           or jsonb_typeof(v_item->'registradoEmMillis') is distinct from 'number'
           or v_event_id is null or v_record_id is null or v_author_id is distinct from v_actor
           or v_entity is null or v_action not in (
               'CRIACAO','ALTERACAO','CORRECAO','BAIXA','ASSINATURA',
               'IMPRESSAO','REIMPRESSAO','EXPORTACAO','ACESSO'
           ) or v_client_ms is null or v_client_ms < 0 or v_client_ms > 4102444800000
           or coalesce(length(btrim(v_item->>'descricao')), 0) not between 1 and 2000
           or octet_length(coalesce(v_item->>'valorAnterior', '')) > 10000
           or octet_length(coalesce(v_item->>'valorNovo', '')) > 10000 then
            raise exception using errcode = '22023', message = 'invalid audit event values';
        end if;

        if v_item ? 'latitude' and jsonb_typeof(v_item->'latitude') not in ('number','null') then
            raise exception using errcode = '22023', message = 'invalid latitude';
        end if;
        if v_item ? 'longitude' and jsonb_typeof(v_item->'longitude') not in ('number','null') then
            raise exception using errcode = '22023', message = 'invalid longitude';
        end if;
        v_latitude := case when jsonb_typeof(v_item->'latitude') = 'number' then (v_item->>'latitude')::double precision else null end;
        v_longitude := case when jsonb_typeof(v_item->'longitude') = 'number' then (v_item->>'longitude')::double precision else null end;
        if (v_latitude is not null and (v_latitude < -90 or v_latitude > 90))
           or (v_longitude is not null and (v_longitude < -180 or v_longitude > 180)) then
            raise exception using errcode = '22023', message = 'coordinates out of range';
        end if;

        v_request_hash := pg_catalog.encode(
            extensions.digest(pg_catalog.convert_to((v_item - 'autorNome')::text, 'UTF8'), 'sha256'), 'hex'
        );
        select e.request_hash into v_existing_hash from public.audit_events e where e.id = v_event_id;
        if v_existing_hash is not null then
            if v_existing_hash <> v_request_hash then
                raise exception using errcode = '23505', message = 'audit event id reused with different payload';
            end if;
            v_accepted := v_accepted || pg_catalog.jsonb_build_array(v_item->>'id');
            continue;
        end if;

        if v_unit_id is not null then
            select u.organization_id into v_organization_id from public.units u where u.id = v_unit_id and u.active;
            if v_organization_id is null or not app_private.can_read_record(v_unit_id, v_entity) then
                raise exception using errcode = '42501', message = 'unit access denied';
            end if;
        else
            select min(m.organization_id::text)::uuid into v_organization_id
              from public.organization_memberships m join public.organizations o on o.id = m.organization_id
             where m.user_id = v_actor and m.status = 'active' and o.status = 'active';
            if v_organization_id is null or (
                select count(*) from public.organization_memberships m
                 join public.organizations o on o.id = m.organization_id
                where m.user_id = v_actor and m.status = 'active' and o.status = 'active'
            ) <> 1 then
                raise exception using errcode = '22023', message = 'unitless audit event requires exactly one active organization';
            end if;
        end if;

        select m.role, m.status into v_role, v_status
          from public.organization_memberships m
         where m.organization_id = v_organization_id and m.user_id = v_actor;
        if v_status is distinct from 'active' then
            raise exception using errcode = '42501', message = 'organization access denied';
        end if;
        if v_role = 'cliente' and v_action not in ('ACESSO','EXPORTACAO') then
            raise exception using errcode = '42501', message = 'read-only role cannot assert this audit action';
        end if;

        if v_correction_id is not null and not exists (
            select 1 from public.audit_events e where e.organization_id = v_organization_id and e.id = v_correction_id
        ) then
            raise exception using errcode = '22023', message = 'correction target does not exist in organization';
        end if;
        if v_action = 'CORRECAO' and v_correction_id is null then
            raise exception using errcode = '22023', message = 'correction event requires a target';
        end if;

        select coalesce(p.display_name, '') , p.professional_registration
          into v_name, v_registration from public.profiles p where p.id = v_actor;
        if v_name is null then v_name := ''; end if;

        insert into public.audit_events (
            id, organization_id, unit_id, entity, record_id, action, description,
            actor_id, actor_name_snapshot, actor_registration_snapshot,
            latitude, longitude, previous_value, new_value, corrects_event_id,
            client_recorded_at, request_hash
        ) values (
            v_event_id, v_organization_id, v_unit_id, v_entity, v_record_id, v_action,
            v_item->>'descricao', v_actor, v_name, v_registration,
            v_latitude, v_longitude, v_item->>'valorAnterior', v_item->>'valorNovo',
            v_correction_id,
            pg_catalog.to_timestamp(v_client_ms::double precision / 1000.0), v_request_hash
        );
        v_accepted := v_accepted || pg_catalog.jsonb_build_array(v_item->>'id');
    end loop;

    return pg_catalog.jsonb_build_object('aceitos', v_accepted, 'recusados', '[]'::jsonb);
end;
$$;
comment on function public.append_audit_events(jsonb) is
'Atomic, idempotent append to the organization hash chain. Actor and organization are derived server-side; client actor name is ignored.';

create or replace function public.portal_snapshot()
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
    select pg_catalog.jsonb_build_object(
        'geradoEm', pg_catalog.statement_timestamp(),
        'registros', coalesce(
            (
                select pg_catalog.jsonb_object_agg(g.entity, g.items)
                  from (
                      select r.entity,
                             pg_catalog.jsonb_agg(
                                 pg_catalog.jsonb_build_object(
                                     'id', r.record_id,
                                     'unidadeId', r.unit_id,
                                     'versao', r.version,
                                     'corpo', r.body,
                                     'atualizadoEm', r.updated_at
                                 ) order by r.updated_at desc, r.record_id
                             ) as items
                        from public.synced_records r
                       where not r.is_deleted
                       group by r.entity
                  ) g
            ),
            '{}'::jsonb
        )
    );
$$;
comment on function public.portal_snapshot() is
'SECURITY INVOKER portal projection. Its contents are limited by synced_records SELECT grant and RLS for auth.uid().';

revoke all on function public.apply_sync_batch(jsonb) from public, anon, service_role;
revoke all on function public.apply_portal_change(jsonb) from public, anon, service_role;
revoke all on function public.append_audit_events(jsonb) from public, anon, service_role;
revoke all on function public.portal_snapshot() from public, anon, service_role;
grant execute on function public.apply_sync_batch(jsonb) to authenticated;
grant execute on function public.apply_portal_change(jsonb) to authenticated;
grant execute on function public.append_audit_events(jsonb) to authenticated;
grant execute on function public.portal_snapshot() to authenticated;
