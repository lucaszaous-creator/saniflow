-- Native PostgreSQL foundation. No GoTrue, PostgREST or Supabase service.
-- Run only on a NEW database, as the migration owner; runtime roles are NOINHERIT.
do $$ begin
  if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
  if not exists(select 1 from pg_roles where rolname='bopra_api') then create role bopra_api login noinherit; end if;
  if not exists(select 1 from pg_roles where rolname='bopra_auth') then create role bopra_auth login noinherit; end if;
end $$;
grant authenticated,anon to bopra_api;
create schema auth;
revoke all on schema auth from public;
create table auth.users(
  id uuid primary key default gen_random_uuid(),
  email text not null unique check(email=lower(btrim(email))),
  raw_user_meta_data jsonb not null default '{}',
  raw_app_meta_data jsonb not null default '{}',
  password_hash text,
  disabled boolean not null default false,
  created_at timestamptz not null default now()
);
create table auth.sessions(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  not_after timestamptz not null,
  access_hash text not null unique,
  access_expires_at timestamptz not null,
  refresh_hash text not null unique,
  purpose text not null default 'access' check(purpose in('access','recovery')),
  created_at timestamptz not null default now()
);
create index sessions_user_idx on auth.sessions(user_id);
create table auth.used_refresh(
  hash text primary key,session_id uuid not null references auth.sessions(id) on delete cascade,
  expires_at timestamptz not null
);
create table auth.recovery(
  user_id uuid primary key references auth.users(id) on delete cascade,
  token_hash text not null unique,expires_at timestamptz not null
);
create function auth.uid() returns uuid language sql stable
as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function auth.jwt() returns jsonb language sql stable
as $$select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb)$$;
grant usage on schema auth to authenticated,anon,bopra_auth;
grant execute on function auth.uid(),auth.jwt() to authenticated,anon;
grant select,insert,update,delete on all tables in schema auth to bopra_auth;
create schema storage;
revoke all on schema storage from public;
create table storage.buckets(id text primary key,name text,public boolean not null default false,
  file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),
  bucket_id text not null references storage.buckets(id),name text not null,
  metadata jsonb not null default '{}',unique(bucket_id,name));
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated;
grant select,insert on storage.objects to authenticated;
create function storage.foldername(name text) returns text[] language sql immutable
as $$select (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1]$$;
