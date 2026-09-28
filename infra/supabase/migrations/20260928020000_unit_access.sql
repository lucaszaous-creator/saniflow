alter table public.unit_memberships add column version bigint not null default 1 check(version > 0);

create or replace function public.save_unit_access(p_organization_id uuid,p_user_id uuid,p_unit_id uuid,p_request_id uuid,p_base_version bigint,p_modules text[],p_active boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
    v_old public.unit_memberships%rowtype;
    v_new public.unit_memberships%rowtype;
    v_event public.audit_events%rowtype;
    v_actor public.profiles%rowtype;
    v_hash text;
    v_exists boolean;
begin
    if not app_private.is_organization_manager(p_organization_id) then
        raise exception 'Acesso administrativo necessário.' using errcode='42501';
    end if;
    if p_user_id is null or p_unit_id is null or p_request_id is null or p_active is null or p_base_version is null or p_base_version<0
       or p_modules is null or cardinality(p_modules)>9 or array_position(p_modules,null) is not null
       or not (p_modules <@ array['etiquetagem','validades','visitas','temperaturas','documentos','equipe','fichas','rotulagem','agenda']::text[])
       or (p_active and cardinality(p_modules)=0) then
        raise exception 'Escolha módulos válidos.' using errcode='22023';
    end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_organization_id::text,0));
    if not exists(select 1 from public.organization_memberships where organization_id=p_organization_id and user_id=p_user_id
                  and status='active' and role in ('equipeCozinha','cliente'))
       or not exists(select 1 from public.units where organization_id=p_organization_id and id=p_unit_id and active) then
        raise exception 'Membro ou unidade indisponível para esta alteração.' using errcode='42501';
    end if;
    v_hash := encode(extensions.digest(jsonb_build_object('org',p_organization_id,'user',p_user_id,'unit',p_unit_id,'base',p_base_version,'modules',p_modules,'active',p_active)::text,'sha256'),'hex');
    select * into v_event from public.audit_events where id=p_request_id;
    if found then
        if v_event.organization_id<>p_organization_id or v_event.actor_id<>auth.uid() or v_event.request_hash<>v_hash then
            raise exception 'Operação já utilizada.' using errcode='40001';
        end if;
        return jsonb_build_object('salvo',true);
    end if;
    select * into v_old from public.unit_memberships where unit_id=p_unit_id and user_id=p_user_id for update;
    v_exists := found;
    if (v_exists and v_old.version<>p_base_version) or (not v_exists and p_base_version<>0) then
        raise exception 'Os acessos mudaram. Atualize a lista.' using errcode='40001';
    end if;
    insert into public.unit_memberships(organization_id,unit_id,user_id,modules,active,version)
    values(p_organization_id,p_unit_id,p_user_id,p_modules,p_active,1)
    on conflict(unit_id,user_id) do update set modules=excluded.modules,active=excluded.active,version=unit_memberships.version+1
    returning * into v_new;
    select * into strict v_actor from public.profiles where id=auth.uid();
    insert into public.audit_events(id,organization_id,unit_id,entity,record_id,action,description,actor_id,actor_name_snapshot,
        actor_registration_snapshot,previous_value,new_value,client_recorded_at,request_hash)
    values(p_request_id,p_organization_id,p_unit_id,'profissional',p_user_id,'ALTERACAO','Acesso por unidade atualizado no portal',
        auth.uid(),v_actor.display_name,v_actor.professional_registration,
        case when v_exists then to_jsonb(v_old)::text else null end,to_jsonb(v_new)::text,now(),v_hash);
    return jsonb_build_object('salvo',true,'versao',v_new.version);
end;
$$;
revoke all on function public.save_unit_access(uuid,uuid,uuid,uuid,bigint,text[],boolean) from public,anon,service_role;
grant execute on function public.save_unit_access(uuid,uuid,uuid,uuid,bigint,text[],boolean) to authenticated;
