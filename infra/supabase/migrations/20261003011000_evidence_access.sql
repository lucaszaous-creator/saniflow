-- Approved visit evidence, immutable server metadata and parent-scoped reads.
begin;
do $$ begin
  if not exists(select 1 from pg_roles where rolname='saniflow_evidence_validator') then
    create role saniflow_evidence_validator nologin nosuperuser nocreatedb nocreaterole noinherit nobypassrls;
  end if;
end $$;
grant usage on schema app_private to saniflow_evidence_validator;
alter default privileges in schema app_private revoke execute on functions from public;

create table app_private.evidence_uploads (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id),
  unit_id uuid not null,
  visit_id uuid not null,
  actor_id uuid not null references public.profiles(id),
  path text unique not null,
  sha256 text not null check(sha256 ~ '^[0-9a-f]{64}$'),
  size bigint not null check(size between 1 and 5242880),
  captured_ms bigint not null check(captured_ms between 0 and 4102444800000),
  change_id uuid unique not null default gen_random_uuid(),
  audit_id uuid unique not null default gen_random_uuid(),
  approved_at timestamptz,
  reserved_at timestamptz not null default now(),
  foreign key(organization_id,unit_id) references public.units(organization_id,id)
);
alter table app_private.evidence_uploads enable row level security;
revoke all on app_private.evidence_uploads from public,anon,authenticated,service_role,saniflow_evidence_validator;
create index evidence_uploads_org_idx on app_private.evidence_uploads(organization_id);
create index evidence_uploads_visit_idx on app_private.evidence_uploads(organization_id,unit_id,visit_id);
create function app_private.immutable_approved_evidence() returns trigger
language plpgsql set search_path='' as $$
begin
  if old.approved_at is not null then
    raise exception using errcode='55000',message='approved evidence metadata is immutable';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function app_private.immutable_approved_evidence() from public,anon,authenticated,service_role,saniflow_evidence_validator;
create trigger immutable_approved_evidence before update or delete on app_private.evidence_uploads
for each row execute function app_private.immutable_approved_evidence();

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('saniflow-evidencias','saniflow-evidencias',false,5242880,array['image/jpeg'])
on conflict(id) do update set public=false,file_size_limit=5242880,allowed_mime_types=array['image/jpeg'];

alter table public.synced_records drop constraint synced_records_entity_check;
alter table public.synced_records add constraint synced_records_entity_check check(entity in(
  'produto','equipamento','local','insumo','ficha_tecnica','lote','movimento_de_lote',
  'medicao','resfriamento','visita','resposta_de_visita','nao_conformidade','documento','compromisso','anexo'));
alter table public.record_versions drop constraint record_versions_entity_check;
alter table public.record_versions add constraint record_versions_entity_check check(entity in(
  'produto','equipamento','local','insumo','ficha_tecnica','lote','movimento_de_lote',
  'medicao','resfriamento','visita','resposta_de_visita','nao_conformidade','documento','compromisso','anexo'));

create function app_private.evidence_json(p_upload app_private.evidence_uploads) returns jsonb
language sql immutable set search_path='' as $$
  select jsonb_build_object('organizationId',p_upload.organization_id,'unitId',p_upload.unit_id,
    'visitId',p_upload.visit_id,'id',p_upload.id,'path',p_upload.path,'sha256',p_upload.sha256,
    'size',p_upload.size,'approved',p_upload.approved_at is not null,
    'tipo','image/jpeg','capturadoEmMillis',p_upload.captured_ms);
$$;
revoke all on function app_private.evidence_json(app_private.evidence_uploads) from public,anon,authenticated,service_role,saniflow_evidence_validator;

create function app_private.evidence_actor(p_actor uuid,p_session uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  if p_actor is null or p_session is null or not exists(select 1 from auth.sessions
    where id=p_session and user_id=p_actor and (not_after is null or not_after>statement_timestamp())) then
    raise exception using errcode='42501',message='evidence session denied';
  end if;
  perform set_config('request.jwt.claim.sub',p_actor::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',p_actor,'session_id',p_session)::text,true);
end $$;
revoke all on function app_private.evidence_actor(uuid,uuid) from public,anon,authenticated,service_role,saniflow_evidence_validator;

create function app_private.reserve_evidence_upload(p_actor uuid,p_session uuid,p_unit uuid,p_visit uuid,
  p_attachment uuid,p_sha256 text,p_size bigint,p_captured_ms bigint) returns jsonb
language plpgsql security definer set search_path='' as $$
declare org uuid; upload app_private.evidence_uploads; objects bigint; bytes bigint;
begin
  perform app_private.evidence_actor(p_actor,p_session);
  if p_attachment is null or p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$'
    or p_size is null or p_size not between 1 and 5242880
    or p_captured_ms is null or p_captured_ms not between 0 and 4102444800000 then
    raise exception using errcode='22023',message='invalid evidence metadata';
  end if;
  select organization_id into org from public.synced_records where unit_id=p_unit
    and entity='visita' and record_id=p_visit and not is_deleted;
  if org is null or not app_private.can_write_unit(p_unit,'visitas') then
    raise exception using errcode='42501',message='evidence visit denied';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(org::text,0));
  select * into upload from app_private.evidence_uploads where id=p_attachment;
  if found then
    if upload.organization_id<>org or upload.unit_id<>p_unit or upload.visit_id<>p_visit
      or upload.actor_id<>p_actor or upload.sha256<>p_sha256 or upload.size<>p_size
      or upload.captured_ms<>p_captured_ms then
      raise exception using errcode='22023',message='evidence id reused with different metadata';
    end if;
    -- A failed validation must never bless the previous quarantine bytes on a
    -- retry. Keep the old object quarantined and upload into a fresh path.
    if upload.approved_at is null and exists(select 1 from storage.objects
      where bucket_id='saniflow-evidencias' and name=upload.path) then
      update app_private.evidence_uploads set path=org::text||'/'||p_unit::text||'/'||p_visit::text||'/'||replace(gen_random_uuid()::text,'-','')||'.jpg'
        where id=p_attachment returning * into upload;
    end if;
    return app_private.evidence_json(upload);
  end if;
  select count(*),coalesce(sum(size),0) into objects,bytes from app_private.evidence_uploads where organization_id=org;
  if objects>=1000 or bytes+p_size>1073741824 then
    raise exception using errcode='54000',message='evidence reservation quota exceeded';
  end if;
  if not exists(select 1 from public.synced_records where organization_id=org and unit_id=p_unit
    and entity='visita' and record_id=p_visit and not is_deleted) then
    raise exception using errcode='42501',message='evidence visit unavailable';
  end if;
  insert into app_private.evidence_uploads(id,organization_id,unit_id,visit_id,actor_id,path,sha256,size,captured_ms)
    values(p_attachment,org,p_unit,p_visit,p_actor,org::text||'/'||p_unit::text||'/'||p_visit::text||'/'||replace(gen_random_uuid()::text,'-','')||'.jpg',p_sha256,p_size,p_captured_ms)
    returning * into upload;
  return app_private.evidence_json(upload);
end $$;
revoke all on function app_private.reserve_evidence_upload(uuid,uuid,uuid,uuid,uuid,text,bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function app_private.reserve_evidence_upload(uuid,uuid,uuid,uuid,uuid,text,bigint,bigint) to saniflow_evidence_validator;

create function app_private.can_read_evidence(p_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select app_private.has_active_session() and exists(select 1 from app_private.evidence_uploads a
    join public.synced_records v on v.organization_id=a.organization_id and v.unit_id=a.unit_id
      and v.entity='visita' and v.record_id=a.visit_id and not v.is_deleted
    where a.id=p_id and a.approved_at is not null and app_private.can_read_record(a.unit_id,'visita')
      and (a.actor_id=auth.uid() or exists(select 1 from public.synced_records linked
        where linked.organization_id=a.organization_id and linked.unit_id=a.unit_id
          and linked.entity in('resposta_de_visita','nao_conformidade') and not linked.is_deleted
          and app_private.json_uuid(linked.body->'visitaId')=a.visit_id
          and exists(select 1 from jsonb_array_elements(case when jsonb_typeof(linked.body->'anexos')='array'
            then linked.body->'anexos' else '[]'::jsonb end) item
            where app_private.json_uuid(item)=a.id))));
$$;
revoke all on function app_private.can_read_evidence(uuid) from public,anon,service_role,saniflow_evidence_validator;
grant execute on function app_private.can_read_evidence(uuid) to authenticated;

create function public.evidence_metadata(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare upload app_private.evidence_uploads;
begin
  if not app_private.can_read_evidence(p_id) then
    raise exception using errcode='42501',message='evidence unavailable';
  end if;
  select * into upload from app_private.evidence_uploads where id=p_id;
  return app_private.evidence_json(upload);
end $$;
revoke all on function public.evidence_metadata(uuid) from public,anon,service_role,saniflow_evidence_validator;
grant execute on function public.evidence_metadata(uuid) to authenticated;

create function app_private.can_access_evidence_file(p_path text,p_write boolean) returns boolean
language sql stable security definer set search_path='' as $$
  select app_private.has_active_session() and exists(select 1 from app_private.evidence_uploads a
    join public.synced_records v on v.organization_id=a.organization_id and v.unit_id=a.unit_id
      and v.entity='visita' and v.record_id=a.visit_id and not v.is_deleted
    where a.path=p_path and case when p_write then a.actor_id=auth.uid() and a.approved_at is null
        and app_private.can_write_unit(a.unit_id,'visitas')
      else app_private.can_read_evidence(a.id) end);
$$;
revoke all on function app_private.can_access_evidence_file(text,boolean) from public,anon,service_role,saniflow_evidence_validator;
grant execute on function app_private.can_access_evidence_file(text,boolean) to authenticated;
create policy saniflow_evidence_read on storage.objects for select to authenticated
using(bucket_id='saniflow-evidencias' and app_private.can_access_evidence_file(name,false));
create policy saniflow_evidence_insert on storage.objects for insert to authenticated
with check(bucket_id='saniflow-evidencias' and app_private.can_access_evidence_file(name,true));

create function app_private.enforce_evidence_quota() returns trigger
language plpgsql security definer set search_path='' as $$
declare org text; objects bigint; bytes bigint;
begin
  if new.bucket_id<>'saniflow-evidencias' then return new; end if;
  org:=split_part(new.name,'/',1);
  perform pg_advisory_xact_lock(hashtextextended('saniflow-evidence-quota:'||org,0));
  select count(*),coalesce(sum(app_private.document_object_size(metadata)),0) into objects,bytes
    from storage.objects where bucket_id='saniflow-evidencias' and split_part(name,'/',1)=org;
  if objects>=1000 or bytes+app_private.document_object_size(new.metadata)>1073741824 then
    raise exception using errcode='54000',message='evidence storage quota exceeded';
  end if;
  return new;
end $$;
revoke all on function app_private.enforce_evidence_quota() from public,anon,authenticated,service_role,saniflow_evidence_validator;
create trigger saniflow_evidence_quota before insert on storage.objects for each row execute function app_private.enforce_evidence_quota();

create function app_private.approve_evidence_upload(p_attachment uuid,p_actor uuid,p_session uuid,p_sha256 text,p_size bigint,p_path text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare upload app_private.evidence_uploads; body jsonb; digest text; actor_name text; actor_registration text;
begin
  perform app_private.evidence_actor(p_actor,p_session);
  select * into upload from app_private.evidence_uploads where id=p_attachment;
  if not found then raise exception using errcode='42501',message='evidence approval denied'; end if;
  perform pg_advisory_xact_lock(hashtextextended(upload.organization_id::text,0));
  select * into upload from app_private.evidence_uploads where id=p_attachment for update;
  perform app_private.evidence_actor(p_actor,p_session);
  if p_path is null or p_path is distinct from upload.path then
    raise exception using errcode='40001',message='evidence reservation path changed';
  end if;
  if upload.actor_id<>p_actor or p_sha256 is null or upload.sha256<>p_sha256
    or p_size is null or upload.size<>p_size or not app_private.can_write_unit(upload.unit_id,'visitas')
    or not exists(select 1 from public.synced_records where organization_id=upload.organization_id
      and unit_id=upload.unit_id and entity='visita' and record_id=upload.visit_id and not is_deleted)
    or not exists(select 1 from storage.objects where bucket_id='saniflow-evidencias' and name=upload.path
      and app_private.document_object_size(metadata)=upload.size) then
    raise exception using errcode='42501',message='evidence approval denied';
  end if;
  if upload.approved_at is not null then return app_private.evidence_json(upload); end if;
  body:=jsonb_build_object('id',upload.id,'unidadeId',upload.unit_id,'visitaId',upload.visit_id,
    'tipo','image/jpeg','capturadoEmMillis',upload.captured_ms,'sha256',upload.sha256,
    'tamanhoBytes',upload.size,'arquivoCaminho',upload.path,'autorId',upload.actor_id,'aprovado',true);
  digest:=encode(extensions.digest(convert_to(body::text,'UTF8'),'sha256'),'hex');
  insert into public.record_versions(organization_id,unit_id,entity,record_id,version,change_id,change_type,
    body,submitted_body,is_deleted,actor_id,client_created_at,request_hash)
    values(upload.organization_id,upload.unit_id,'anexo',upload.id,1,upload.change_id,'criacao',body,body,false,
      p_actor,to_timestamp(upload.captured_ms/1000.0),digest);
  insert into public.synced_records(organization_id,unit_id,entity,record_id,version,body,last_change_id,updated_by)
    values(upload.organization_id,upload.unit_id,'anexo',upload.id,1,body,upload.change_id,p_actor);
  select display_name,professional_registration into actor_name,actor_registration from public.profiles where id=p_actor;
  insert into public.audit_events(id,organization_id,unit_id,entity,record_id,action,description,actor_id,
    actor_name_snapshot,actor_registration_snapshot,client_recorded_at,request_hash)
    values(upload.audit_id,upload.organization_id,upload.unit_id,'anexo',upload.id,'CRIACAO','Evidência JPEG validada pelo servidor',
      p_actor,coalesce(actor_name,''),actor_registration,to_timestamp(upload.captured_ms/1000.0),digest);
  update app_private.evidence_uploads set approved_at=now() where id=p_attachment returning * into upload;
  return app_private.evidence_json(upload);
end $$;
revoke all on function app_private.approve_evidence_upload(uuid,uuid,uuid,text,bigint,text) from public,anon,authenticated,service_role;
grant execute on function app_private.approve_evidence_upload(uuid,uuid,uuid,text,bigint,text) to saniflow_evidence_validator;

create function app_private.record_parent_visible(p_org uuid,p_unit uuid,p_entity text,p_id uuid,p_body jsonb) returns boolean
language sql stable security definer set search_path='' as $$
  select case when p_entity='anexo' then app_private.can_read_evidence(p_id)
    when p_entity in('resposta_de_visita','nao_conformidade') then exists(select 1 from public.synced_records v
      where v.organization_id=p_org and v.unit_id=p_unit and v.entity='visita'
        and v.record_id=app_private.json_uuid(p_body->'visitaId') and not v.is_deleted
        and app_private.can_read_record(v.unit_id,'visita'))
    else true end;
$$;
revoke all on function app_private.record_parent_visible(uuid,uuid,text,uuid,jsonb) from public,anon,service_role,saniflow_evidence_validator;
grant execute on function app_private.record_parent_visible(uuid,uuid,text,uuid,jsonb) to authenticated;

alter function app_private.record_contract_error(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid) rename to record_contract_before_evidence;
revoke all on function app_private.record_contract_before_evidence(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid) from public,anon,authenticated,service_role,saniflow_evidence_validator;
create function app_private.record_contract_error(p_entity text,p_body jsonb,p_old jsonb,
  p_organization uuid,p_unit uuid,p_record uuid,p_type text,p_actor uuid) returns text
language plpgsql stable set search_path='' as $$
declare problem text; item jsonb; attachment uuid; visit uuid;
begin
  problem:=app_private.record_contract_before_evidence(p_entity,p_body,p_old,p_organization,p_unit,p_record,p_type,p_actor);
  if problem is not null then return problem; end if;
  if p_type<>'exclusao' and p_entity in('resposta_de_visita','nao_conformidade') and p_body ? 'anexos' then
    if jsonb_typeof(p_body->'anexos')<>'array' or jsonb_array_length(p_body->'anexos')>20 then return 'ANEXO_INVALIDO'; end if;
    visit:=app_private.json_uuid(p_body->'visitaId');
    for item in select value from jsonb_array_elements(p_body->'anexos') loop
      attachment:=app_private.json_uuid(item);
      if attachment is null or not exists(select 1 from app_private.evidence_uploads a
        where a.id=attachment and a.organization_id=p_organization and a.unit_id=p_unit
          and a.visit_id=visit and a.approved_at is not null) then return 'ANEXO_NAO_APROVADO'; end if;
    end loop;
  end if;
  return null;
end $$;
revoke all on function app_private.record_contract_error(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid) from public,anon,authenticated,service_role,saniflow_evidence_validator;

-- Existing label and nutrition flows read their source records in the same unit.
-- These dependencies change reads only; mutation checks retain explicit modules.
create function app_private.effective_read_modules(p_modules text[]) returns text[]
language sql immutable set search_path='' as $$
  select coalesce(array_agg(distinct module order by module),array[]::text[]) from unnest(
    coalesce(p_modules,array[]::text[])
    ||case when 'etiquetagem'=any(p_modules) then array['validades'] else array[]::text[] end
    ||case when 'rotulagem'=any(p_modules) then array['fichas'] else array[]::text[] end) module;
$$;
revoke all on function app_private.effective_read_modules(text[]) from public,anon,service_role,saniflow_evidence_validator;
grant execute on function app_private.effective_read_modules(text[]) to authenticated;
create or replace function app_private.can_read_record(p_unit_id uuid,p_entity text) returns boolean
language sql stable security definer set search_path='' as $$
  select app_private.has_active_session() and exists(select 1 from public.units u
    join public.organizations o on o.id=u.organization_id and o.status='active'
    join public.organization_memberships om on om.organization_id=u.organization_id and om.user_id=auth.uid() and om.status='active'
    where u.id=p_unit_id and u.active and(om.role in('responsavelTecnica','nutricionista')
      or(om.role in('equipeCozinha','cliente') and exists(select 1 from public.unit_memberships um
        where um.organization_id=u.organization_id and um.unit_id=u.id and um.user_id=auth.uid() and um.active
          and(case when p_entity='anexo' then 'visitas' else app_private.module_for_entity(p_entity) end)
            =any(app_private.effective_read_modules(um.modules))))));
$$;
create policy saniflow_record_parent_scope on public.synced_records as restrictive for select to authenticated
using(case when entity in('resposta_de_visita','nao_conformidade','anexo') then
  app_private.record_parent_visible(organization_id,unit_id,entity,record_id,body) else true end);
create policy saniflow_version_parent_scope on public.record_versions as restrictive for select to authenticated
using(case when entity in('resposta_de_visita','nao_conformidade','anexo') then
  app_private.record_parent_visible(organization_id,unit_id,entity,record_id,body) else true end);

create or replace view public.accessible_synced_records with(security_barrier=true) as
select r.organization_id,r.unit_id,r.entity,r.record_id,r.version,
  case when app_private.is_organization_manager(r.organization_id) then r.body
    else app_private.without_financial_fields(r.body)
      || case when r.entity='insumo' then '{"custoOculto":true}'::jsonb else '{}'::jsonb end end as body,
  r.is_deleted,r.last_change_id,r.updated_by,r.updated_at
from public.synced_records r
where app_private.has_active_session()
  and case when r.entity='anexo' then app_private.can_read_evidence(r.record_id)
    else app_private.can_read_record(r.unit_id,r.entity) end
  and app_private.record_parent_visible(r.organization_id,r.unit_id,r.entity,r.record_id,r.body);

create or replace function app_private.portal_snapshot_before_session() returns jsonb
language sql stable security definer set search_path='' set jit=off as $$
  with authorized_units as materialized (
    select u.id,om.role in('responsavelTecnica','nutricionista') as manager,app_private.effective_read_modules(um.modules) as modules
    from public.units u join public.organizations o on o.id=u.organization_id and o.status='active'
    join public.organization_memberships om on om.organization_id=u.organization_id and om.user_id=auth.uid() and om.status='active'
    left join public.unit_memberships um on um.organization_id=u.organization_id and um.unit_id=u.id and um.user_id=auth.uid() and um.active
    where app_private.has_active_session() and u.active and(om.role in('responsavelTecnica','nutricionista')
      or(om.role in('equipeCozinha','cliente') and um.user_id is not null))
  ), grouped as(
    select r.entity,jsonb_agg(jsonb_build_object('id',r.record_id,'unidadeId',r.unit_id,'versao',r.version,
      'corpo',case when scope.manager then r.body else app_private.without_financial_fields(r.body)
        ||case when r.entity='insumo' then '{"custoOculto":true}'::jsonb else '{}'::jsonb end end,
      'atualizadoEm',r.updated_at) order by r.updated_at desc,r.record_id) as items
    from public.synced_records r join authorized_units scope on scope.id=r.unit_id
    where not r.is_deleted and(scope.manager or(case when r.entity='anexo' then 'visitas'
      else app_private.module_for_entity(r.entity) end)=any(scope.modules))
      and case when r.entity in('resposta_de_visita','nao_conformidade','anexo') then
        app_private.record_parent_visible(r.organization_id,r.unit_id,r.entity,r.record_id,r.body) else true end
    group by r.entity
  ) select jsonb_build_object('geradoEm',statement_timestamp(),'registros',coalesce((select jsonb_object_agg(entity,items) from grouped),'{}'::jsonb));
$$;
revoke all on function app_private.portal_snapshot_before_session() from public,anon,authenticated,service_role,saniflow_evidence_validator;
commit;
