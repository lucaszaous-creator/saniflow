-- Member provisioning is two-phase: an authenticated manager reserves capacity,
-- Auth Admin creates the exact reserved UUID with server-only app metadata, and
-- the authenticated manager finalizes only that provisioned account.
alter table public.organization_memberships add column version bigint not null default 1 check(version>0);

create table app_private.plan_capacity (
  plan text primary key check(plan in('essencial','profissional','rede')),
  price_id text unique check(price_id is null or price_id ~ '^price_[A-Za-z0-9]+$'),
  units integer not null check(units>0), members integer not null check(members>0)
);
insert into app_private.plan_capacity(plan,units,members) values('essencial',1,3),('profissional',5,15),('rede',20,50);
create table app_private.member_requests (
  id uuid primary key, organization_id uuid not null references public.organizations(id),
  actor_id uuid not null references public.profiles(id), kind text not null check(kind in('create','edit')),
  user_id uuid not null, nonce uuid not null default gen_random_uuid(),
  body jsonb not null, request_hash text not null, reserved_until timestamptz not null default now()+interval '15 minutes',
  result jsonb, created_at timestamptz not null default now()
);
alter table app_private.plan_capacity enable row level security;
alter table app_private.member_requests enable row level security;
revoke all on app_private.plan_capacity,app_private.member_requests from public,anon,authenticated,service_role,saniflow_billing_worker;

create function app_private.organization_capacity(p_org uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('plano',c.plan,'unidades',c.units,'membros',c.members)
  from app_private.plan_capacity c where c.plan=coalesce((
    select p.plan from app_private.billing_accounts b join app_private.plan_capacity p on p.price_id=b.price_id
    where b.organization_id=p_org and b.status in('active','trialing') and b.period_end>=extract(epoch from now())
  ),'essencial');
$$;

create function app_private.lock_member_manager(p_org uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  -- Recheck the actor after waiting for the tenant lock. A suspended manager
  -- must not commit a request that was authorized before another transaction.
  perform 1 from public.organization_memberships m join public.organizations o on o.id=m.organization_id
    where m.organization_id=p_org and m.user_id=auth.uid() and m.status='active'
    and m.role in('responsavelTecnica','nutricionista') and o.status='active' for share of m;
  if not found then raise exception using errcode='42501',message='Gestão encerrada';end if;
end $$;

create function app_private.validate_member_body(p_org uuid,p_body jsonb,p_create bool) returns void
language plpgsql security definer set search_path='' as $$
declare item jsonb; uid uuid; mods text[];
begin
  if p_body is null or jsonb_typeof(p_body)<>'object' or pg_column_size(p_body)>20000
    or jsonb_typeof(p_body->'nome') is distinct from 'string' or jsonb_typeof(p_body->'perfil') is distinct from 'string'
    or coalesce(length(btrim(p_body->>'nome')),0) not between 2 and 160
    or coalesce(p_body->>'perfil','') not in('responsavelTecnica','nutricionista','equipeCozinha','cliente')
    or jsonb_typeof(p_body->'unidades') is distinct from 'array' then
    raise exception using errcode='22023',message='Dados de membro inválidos';
  end if;
  if p_create then
    if (p_body-array['nome','email','perfil','unidades','passwordProof'])<>'{}'::jsonb
      or jsonb_typeof(p_body->'email') is distinct from 'string' or jsonb_typeof(p_body->'passwordProof') is distinct from 'string'
      or coalesce(p_body->>'email','')!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
      or length(p_body->>'email')>254 or coalesce(p_body->>'passwordProof','')!~'^[0-9a-f]{128}$' then
      raise exception using errcode='22023',message='Cadastro inválido';
    end if;
  elsif (p_body-array['nome','perfil','ativo','unidades'])<>'{}'::jsonb or jsonb_typeof(p_body->'ativo') is distinct from 'boolean' then
    raise exception using errcode='22023',message='Edição inválida';
  end if;
  if jsonb_array_length(p_body->'unidades')>20 or (select count(*) from jsonb_array_elements(p_body->'unidades'))<>
    (select count(distinct value->>'unidadeId') from jsonb_array_elements(p_body->'unidades')) then
    raise exception using errcode='22023',message='Unidades duplicadas';
  end if;
  for item in select value from jsonb_array_elements(p_body->'unidades') loop
    if jsonb_typeof(item)<>'object' or(item-array['unidadeId','modulos'])<>'{}'::jsonb
      or jsonb_typeof(item->'modulos') is distinct from 'array' then
      raise exception using errcode='22023',message='Acesso inválido';
    end if;
    begin uid:=(item->>'unidadeId')::uuid; exception when invalid_text_representation then raise exception using errcode='22023',message='Unidade inválida';end;
    if not exists(select 1 from public.units where id=uid and organization_id=p_org and active) then
      raise exception using errcode='42501',message='Unidade de outra organização';
    end if;
    if exists(select 1 from jsonb_array_elements(item->'modulos') where jsonb_typeof(value)<>'string') then
      raise exception using errcode='22023',message='Módulo inválido';
    end if;
    select coalesce(array_agg(value),'{}') into mods from jsonb_array_elements_text(item->'modulos');
    if array_length(mods,1)>9 or not mods<@array['etiquetagem','validades','visitas','temperaturas','documentos','equipe','fichas','rotulagem','agenda']::text[]
      or cardinality(mods)<>(select count(distinct value) from unnest(mods) value) then
      raise exception using errcode='22023',message='Módulos inválidos';
    end if;
  end loop;
end $$;

create function app_private.member_json(p_org uuid,p_user uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('id',p.id,'nome',p.display_name,'email',p.email,'perfil',m.role,'ativo',m.status='active','versao',m.version,
    'unidades',coalesce((select jsonb_agg(jsonb_build_object('unidadeId',u.unit_id,'modulos',u.modules) order by u.unit_id)
      from public.unit_memberships u where u.organization_id=p_org and u.user_id=p_user and u.active),'[]'::jsonb))
  from public.organization_memberships m join public.profiles p on p.id=m.user_id where m.organization_id=p_org and m.user_id=p_user;
$$;
create function app_private.write_member_units(p_org uuid,p_user uuid,p_units jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare item jsonb; mods text[];
begin
  update public.unit_memberships set active=false,version=version+1 where organization_id=p_org and user_id=p_user and active;
  for item in select value from jsonb_array_elements(p_units) loop
    select coalesce(array_agg(value),'{}') into mods from jsonb_array_elements_text(item->'modulos');
    insert into public.unit_memberships(organization_id,unit_id,user_id,modules,active) values(p_org,(item->>'unidadeId')::uuid,p_user,mods,true)
    on conflict(unit_id,user_id) do update set modules=excluded.modules,active=true,version=public.unit_memberships.version+1;
  end loop;
end $$;

create function public.organization_members_context() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare org uuid; cap jsonb;
begin
  org:=(public.account_context()->'organizacao'->>'id')::uuid;
  if org is null or not app_private.is_organization_manager(org) then raise exception using errcode='42501',message='Gestão indisponível';end if;
  cap:=app_private.organization_capacity(org);
  return jsonb_build_object('membros',coalesce((select jsonb_agg(app_private.member_json(org,m.user_id) order by m.created_at,m.user_id)
    from public.organization_memberships m where m.organization_id=org),'[]'::jsonb),
    'uso',jsonb_build_object('membros',(select count(*) from public.organization_memberships where organization_id=org and status='active'),
      'unidades',(select count(*) from public.units where organization_id=org and active)),
    'limites',cap-'plano','plano',cap->>'plano');
end $$;

create function public.prepare_member_creation(p_operation_id uuid,p_body jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare org uuid; old app_private.member_requests; digest text; cap jsonb; used bigint; pending bigint;
begin
  org:=(public.account_context()->'organizacao'->>'id')::uuid;
  if org is null or not app_private.is_organization_manager(org) then raise exception using errcode='42501',message='Gestão indisponível';end if;
  perform pg_advisory_xact_lock(hashtextextended(org::text,0));
  perform app_private.lock_member_manager(org);
  perform pg_advisory_xact_lock(hashtextextended('member-request:'||p_operation_id::text,0));
  perform app_private.validate_member_body(org,p_body,true);
  digest:=encode(extensions.digest(p_body::text,'sha256'),'hex');
  select * into old from app_private.member_requests where id=p_operation_id for update;
  if found then
    if old.organization_id<>org or old.actor_id<>auth.uid() or old.kind<>'create' or old.request_hash<>digest then
      raise exception using errcode='40001',message='Operação reutilizada';end if;
    if old.result is not null then return jsonb_build_object('estado','concluido','membro',old.result->'membro');end if;
    if old.reserved_until>now() or exists(select 1 from auth.users where id=old.user_id) then
      return jsonb_build_object('estado','reservado','usuarioId',old.user_id,'nonce',old.nonce,'organizacaoId',org);
    end if;
  end if;
  if exists(select 1 from auth.users where lower(email)=lower(p_body->>'email') and id is distinct from old.user_id) then
    raise exception using errcode='23505',message='E-mail já cadastrado';end if;
  cap:=app_private.organization_capacity(org);
  select count(*) into used from public.organization_memberships where organization_id=org and status='active';
  select count(*) into pending from app_private.member_requests r where r.organization_id=org and r.kind='create' and r.result is null
    and r.id<>p_operation_id and(r.reserved_until>now() or exists(select 1 from auth.users where id=r.user_id));
  if used+pending>=(cap->>'membros')::integer then raise exception using errcode='54000',message='Limite de membros atingido';end if;
  if old.id is null then
    insert into app_private.member_requests(id,organization_id,actor_id,kind,user_id,body,request_hash)
      values(p_operation_id,org,auth.uid(),'create',gen_random_uuid(),p_body,digest) returning * into old;
  else
    update app_private.member_requests set reserved_until=now()+interval '15 minutes' where id=old.id returning * into old;
  end if;
  return jsonb_build_object('estado','reservado','usuarioId',old.user_id,'nonce',old.nonce,'organizacaoId',org);
end $$;

create function public.finalize_member_creation(p_operation_id uuid,p_user_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare org uuid; req app_private.member_requests; meta jsonb; mail text; v_result jsonb; actor public.profiles; cap jsonb;
begin
  org:=(public.account_context()->'organizacao'->>'id')::uuid;
  if org is null or not app_private.is_organization_manager(org) then raise exception using errcode='42501',message='Gestão indisponível';end if;
  perform pg_advisory_xact_lock(hashtextextended(org::text,0));
  perform app_private.lock_member_manager(org);
  select * into req from app_private.member_requests where id=p_operation_id for update;
  if not found or req.organization_id<>org or req.actor_id<>auth.uid() or req.kind<>'create' or req.user_id<>p_user_id then
    raise exception using errcode='42501',message='Reserva indisponível';end if;
  if req.result is not null then return req.result;end if;
  select raw_app_meta_data->'saniflowProvision',lower(email) into meta,mail from auth.users where id=p_user_id;
  if meta is null or meta->>'organizationId' is distinct from org::text or meta->>'operationId' is distinct from req.id::text or meta->>'nonce' is distinct from req.nonce::text
    or mail is distinct from lower(req.body->>'email') then raise exception using errcode='42501',message='Conta não provisionada para esta reserva';end if;
  perform app_private.validate_member_body(org,req.body,true);
  cap:=app_private.organization_capacity(org);
  if(select count(*) from public.organization_memberships where organization_id=org and status='active')>=(cap->>'membros')::integer then
    raise exception using errcode='54000',message='Limite de membros atingido';end if;
  if exists(select 1 from public.organization_memberships where user_id=p_user_id) then raise exception using errcode='42501',message='Conta já vinculada';end if;
  insert into public.profiles(id,email,display_name) values(p_user_id,mail,btrim(req.body->>'nome'))
    on conflict(id) do update set email=excluded.email,display_name=excluded.display_name,updated_at=now();
  insert into public.organization_memberships(organization_id,user_id,role,status) values(org,p_user_id,req.body->>'perfil','active');
  perform app_private.write_member_units(org,p_user_id,req.body->'unidades');
  select * into actor from public.profiles where id=auth.uid();
  v_result:=jsonb_build_object('membro',app_private.member_json(org,p_user_id));
  insert into public.audit_events(id,organization_id,entity,record_id,action,description,actor_id,actor_name_snapshot,
    actor_registration_snapshot,new_value,client_recorded_at,request_hash)
    values(req.id,org,'profissional',p_user_id,'CRIACAO','Membro cadastrado pelo administrador',auth.uid(),actor.display_name,actor.professional_registration,(v_result->'membro')::text,now(),req.request_hash);
  update app_private.member_requests set result=v_result where id=req.id;
  return v_result;
end $$;

create function public.save_organization_member(p_user_id uuid,p_operation_id uuid,p_base_version bigint,p_body jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare org uuid; old public.organization_memberships; req app_private.member_requests; result jsonb; digest text; actor public.profiles; cap jsonb; before jsonb;
begin
  org:=(public.account_context()->'organizacao'->>'id')::uuid;
  if org is null or not app_private.is_organization_manager(org) then raise exception using errcode='42501',message='Gestão indisponível';end if;
  perform pg_advisory_xact_lock(hashtextextended(org::text,0));
  perform app_private.lock_member_manager(org);
  perform pg_advisory_xact_lock(hashtextextended('member-request:'||p_operation_id::text,0));
  perform app_private.validate_member_body(org,p_body,false);
  digest:=encode(extensions.digest(jsonb_build_object('id',p_user_id,'base',p_base_version,'body',p_body)::text,'sha256'),'hex');
  select * into req from app_private.member_requests where id=p_operation_id;
  if found then
    if req.organization_id<>org or req.actor_id<>auth.uid() or req.kind<>'edit' or req.request_hash<>digest then raise exception using errcode='40001',message='Operação reutilizada';end if;
    return req.result;
  end if;
  select * into old from public.organization_memberships where organization_id=org and user_id=p_user_id for update;
  if not found then raise exception using errcode='42501',message='Membro indisponível';end if;
  if p_base_version is null or p_base_version<>old.version then raise exception using errcode='40001',message='Membro alterado';end if;
  if old.status='active' and old.role in('responsavelTecnica','nutricionista') and(not(p_body->>'ativo')::boolean or p_body->>'perfil' not in('responsavelTecnica','nutricionista'))
    and(select count(*) from public.organization_memberships where organization_id=org and status='active' and role in('responsavelTecnica','nutricionista'))=1 then
    raise exception using errcode='22023',message='Mantenha ao menos um administrador ativo';end if;
  cap:=app_private.organization_capacity(org);
  if old.status<>'active' and(p_body->>'ativo')::boolean and
    (select count(*) from public.organization_memberships where organization_id=org and status='active')+
    (select count(*) from app_private.member_requests r where r.organization_id=org and r.kind='create' and r.result is null
      and(r.reserved_until>now() or exists(select 1 from auth.users where id=r.user_id)))>=(cap->>'membros')::integer then
    raise exception using errcode='54000',message='Limite de membros atingido';end if;
  before:=app_private.member_json(org,p_user_id);
  select * into actor from public.profiles where id=auth.uid();
  if btrim(p_body->>'nome') is distinct from before->>'nome' and exists(select 1 from public.organization_memberships where user_id=p_user_id and organization_id<>org) then
    raise exception using errcode='42501',message='Nome de conta compartilhada deve ser atualizado pelo titular';end if;
  update public.profiles set display_name=btrim(p_body->>'nome'),updated_at=now() where id=p_user_id;
  update public.organization_memberships set role=p_body->>'perfil',status=case when(p_body->>'ativo')::boolean then 'active' else 'suspended' end,version=version+1 where organization_id=org and user_id=p_user_id;
  perform app_private.write_member_units(org,p_user_id,p_body->'unidades');
  if not(p_body->>'ativo')::boolean and not exists(select 1 from public.organization_memberships where user_id=p_user_id and organization_id<>org and status='active') then
    delete from auth.sessions where user_id=p_user_id;
  end if;
  result:=jsonb_build_object('membro',app_private.member_json(org,p_user_id));
  insert into public.audit_events(id,organization_id,entity,record_id,action,description,actor_id,actor_name_snapshot,
    actor_registration_snapshot,previous_value,new_value,client_recorded_at,request_hash)
    values(p_operation_id,org,'profissional',p_user_id,'ALTERACAO','Membro atualizado pelo administrador',auth.uid(),actor.display_name,actor.professional_registration,before::text,(result->'membro')::text,now(),digest);
  insert into app_private.member_requests(id,organization_id,actor_id,kind,user_id,body,request_hash,result) values(p_operation_id,org,auth.uid(),'edit',p_user_id,p_body,digest,result);
  return result;
end $$;

-- Enforce the same canonical plan capacity for unit creation under the existing
-- organization lock; preserve the original validation, versions and audit.
alter function public.save_portal_unit(uuid,uuid,uuid,bigint,jsonb) rename to save_portal_unit_before_capacity;
revoke all on function public.save_portal_unit_before_capacity(uuid,uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
create function public.save_portal_unit(p_organization_id uuid,p_id uuid,p_request_id uuid,p_base_version bigint,p_body jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare cap jsonb;
begin
  if not app_private.is_organization_manager(p_organization_id) then raise exception using errcode='42501',message='Gestão indisponível';end if;
  perform pg_advisory_xact_lock(hashtextextended(p_organization_id::text,0));
  perform app_private.lock_member_manager(p_organization_id);
  cap:=app_private.organization_capacity(p_organization_id);
  if not exists(select 1 from public.units where id=p_id) and(select count(*) from public.units where organization_id=p_organization_id and active)>=(cap->>'unidades')::integer then
    raise exception using errcode='54000',message='Limite de unidades atingido';end if;
  return public.save_portal_unit_before_capacity(p_organization_id,p_id,p_request_id,p_base_version,p_body);
end $$;

revoke all on function app_private.organization_capacity(uuid),app_private.lock_member_manager(uuid),app_private.validate_member_body(uuid,jsonb,boolean),app_private.member_json(uuid,uuid),app_private.write_member_units(uuid,uuid,jsonb) from public,anon,authenticated,service_role,saniflow_billing_worker;
revoke all on function public.organization_members_context(),public.prepare_member_creation(uuid,jsonb),public.finalize_member_creation(uuid,uuid),public.save_organization_member(uuid,uuid,bigint,jsonb),public.save_portal_unit(uuid,uuid,uuid,bigint,jsonb) from public,anon,service_role;
grant execute on function public.organization_members_context(),public.prepare_member_creation(uuid,jsonb),public.finalize_member_creation(uuid,uuid),public.save_organization_member(uuid,uuid,bigint,jsonb),public.save_portal_unit(uuid,uuid,uuid,bigint,jsonb) to authenticated;
