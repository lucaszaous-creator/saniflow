-- Authenticated uploads are quarantine objects until validated by the server.
do $$ begin
  if not exists(select 1 from pg_roles where rolname='saniflow_document_validator') then
    create role saniflow_document_validator nologin nosuperuser nocreatedb nocreaterole noinherit nobypassrls;
  end if;
end $$;
grant usage on schema app_private to saniflow_document_validator;
alter default privileges in schema app_private revoke execute on functions from public;

create table app_private.document_approvals (
  path text primary key,
  organization_id uuid not null references public.organizations(id),
  unit_id uuid not null,
  record_id uuid not null,
  actor_id uuid not null references public.profiles(id),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  approved_at timestamptz not null default now(),
  foreign key (organization_id,unit_id) references public.units(organization_id,id)
);
alter table app_private.document_approvals enable row level security;
revoke all on app_private.document_approvals from public,anon,authenticated,service_role,saniflow_document_validator;
create index document_approvals_org_idx on app_private.document_approvals(organization_id);

create function app_private.document_object_size(p_metadata jsonb) returns bigint
language sql immutable set search_path='' as $$
  select case when p_metadata->>'size' ~ '^[0-9]{1,10}$'
    then greatest(1,(p_metadata->>'size')::bigint) else 10485760 end;
$$;
revoke all on function app_private.document_object_size(jsonb) from public,anon,authenticated,service_role,saniflow_document_validator;

create function app_private.enforce_document_storage_quota() returns trigger
language plpgsql security definer set search_path='' as $$
declare org text; objects bigint; bytes bigint;
begin
  if new.bucket_id<>'saniflow-documentos' then return new; end if;
  org:=split_part(new.name,'/',1);
  perform pg_advisory_xact_lock(hashtextextended('saniflow-document-quota:'||org,0));
  select count(*),coalesce(sum(app_private.document_object_size(metadata)),0) into objects,bytes
    from storage.objects where bucket_id='saniflow-documentos' and split_part(name,'/',1)=org;
  if objects>=100 or bytes+app_private.document_object_size(new.metadata)>1073741824 then
    raise exception using errcode='54000',message='document storage quota exceeded';
  end if;
  return new;
end $$;
revoke all on function app_private.enforce_document_storage_quota() from public,anon,authenticated,service_role,saniflow_document_validator;
create trigger saniflow_document_quota before insert on storage.objects
for each row execute function app_private.enforce_document_storage_quota();

create or replace function app_private.can_access_document_file(p_path text,p_write boolean default false)
returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null
    and p_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f]{32}\.pdf$'
    and exists(select 1 from public.synced_records r
      where r.organization_id::text=split_part(p_path,'/',1)
        and r.unit_id::text=split_part(p_path,'/',2)
        and r.record_id::text=split_part(p_path,'/',3)
        and r.entity='documento' and not r.is_deleted
        and case when p_write then app_private.can_write_unit(r.unit_id,'documentos')
          else app_private.can_read_record(r.unit_id,'documento')
            and r.body->>'arquivoCaminho'=p_path
            and exists(select 1 from app_private.document_approvals a
              where a.path=p_path and a.organization_id=r.organization_id
                and a.unit_id=r.unit_id and a.record_id=r.record_id) end);
$$;

create function app_private.approve_document_upload(p_actor uuid,p_organization uuid,p_unit uuid,p_record uuid,p_path text,p_sha256 text,p_session uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare existing_hash text;
begin
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$'
    or p_path is null or p_path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f]{32}\.pdf$'
    or split_part(p_path,'/',1)<>p_organization::text
    or split_part(p_path,'/',2)<>p_unit::text
    or split_part(p_path,'/',3)<>p_record::text then
    raise exception using errcode='22023',message='invalid document approval';
  end if;
  perform set_config('request.jwt.claim.sub',p_actor::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',p_actor,'session_id',p_session)::text,true);
  if p_actor is null or p_session is null
    or not exists(select 1 from auth.sessions where id=p_session and user_id=p_actor
      and (not_after is null or not_after>statement_timestamp()))
    or not app_private.can_write_unit(p_unit,'documentos')
    or not exists(select 1 from public.synced_records where organization_id=p_organization
      and unit_id=p_unit and record_id=p_record and entity='documento' and not is_deleted)
    or not exists(select 1 from storage.objects where bucket_id='saniflow-documentos' and name=p_path) then
    raise exception using errcode='42501',message='document approval denied';
  end if;
  insert into app_private.document_approvals(path,organization_id,unit_id,record_id,actor_id,sha256)
    values(p_path,p_organization,p_unit,p_record,p_actor,p_sha256) on conflict do nothing;
  select sha256 into existing_hash from app_private.document_approvals where path=p_path;
  if existing_hash<>p_sha256 then raise exception using errcode='22023',message='document hash mismatch'; end if;
  return true;
end $$;
revoke all on function app_private.approve_document_upload(uuid,uuid,uuid,uuid,text,text,uuid) from public,anon,authenticated,service_role;
grant execute on function app_private.approve_document_upload(uuid,uuid,uuid,uuid,text,text,uuid) to saniflow_document_validator;
