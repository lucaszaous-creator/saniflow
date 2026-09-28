-- Managed unit metadata; does not change memberships or remove operational records.
alter table public.units add column version bigint not null default 1 check (version > 0);

create or replace function public.save_portal_unit(
    p_organization_id uuid, p_id uuid, p_request_id uuid, p_base_version bigint, p_body jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
    v_old public.units%rowtype;
    v_new public.units%rowtype;
    v_event public.audit_events%rowtype;
    v_profile public.profiles%rowtype;
    v_hash text;
    v_exists boolean;
begin
    if not app_private.is_organization_manager(p_organization_id) then
        raise exception 'Somente perfis técnicos da organização podem administrar unidades.' using errcode = '42501';
    end if;
    if p_id is null or p_request_id is null or p_base_version is null or p_base_version < 0
       or p_body is null or jsonb_typeof(p_body) <> 'object'
       or (p_body - array['nome','segmento','cnpj','municipio','uf','responsavel','fuso']) <> '{}'::jsonb
       or exists (select 1 from jsonb_each(p_body) e where jsonb_typeof(e.value) not in ('string','null'))
       or coalesce(length(btrim(p_body->>'nome')),0) not between 2 and 160
       or coalesce(p_body->>'segmento','') not in ('cozinha_industrial','restaurante','alimentacao_escolar','hospital','padaria','hotelaria','rede','catering')
       or coalesce(length(p_body->>'municipio'),0) > 120
       or coalesce(length(p_body->>'responsavel'),0) > 160
       or (nullif(p_body->>'cnpj','') is not null and p_body->>'cnpj' !~ '^[0-9]{14}$')
       or (nullif(p_body->>'uf','') is not null and p_body->>'uf' not in ('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'))
       or not exists (select 1 from pg_catalog.pg_timezone_names where name = p_body->>'fuso') then
        raise exception 'Revise os dados da unidade.' using errcode = '22023';
    end if;
    -- Match sync/audit lock order before taking unit row locks.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_organization_id::text,0));
    -- Serialize retries before checking the immutable audit receipt.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('unit-request:' || p_request_id::text,0));
    v_hash := encode(extensions.digest(jsonb_build_object('org',p_organization_id,'id',p_id,'base',p_base_version,'body',p_body)::text,'sha256'),'hex');
    select * into v_event from public.audit_events where id = p_request_id;
    if found then
        if v_event.organization_id <> p_organization_id or v_event.actor_id <> auth.uid() or v_event.request_hash <> v_hash then
            raise exception 'Identificador de operação já utilizado.' using errcode = '40001';
        end if;
        return jsonb_build_object('id',p_id,'repetida',true);
    end if;
    select * into v_old from public.units where id = p_id for update;
    v_exists := found;
    if v_exists and v_old.organization_id <> p_organization_id then
        raise exception 'Unidade indisponível.' using errcode = '42501';
    end if;
    if (v_exists and (not v_old.active or p_base_version <> v_old.version)) or (not v_exists and p_base_version <> 0) then
        raise exception 'A unidade mudou. Atualize os dados antes de salvar.' using errcode = '40001';
    end if;
    if v_exists then
        update public.units set name = btrim(p_body->>'nome'), segment = p_body->>'segmento',
            cnpj = nullif(p_body->>'cnpj',''), municipality = nullif(btrim(p_body->>'municipio'),''),
            state_code = nullif(p_body->>'uf',''), local_responsible = nullif(btrim(p_body->>'responsavel'),''),
            time_zone = p_body->>'fuso', version = version + 1, updated_at = now()
        where id = p_id returning * into v_new;
    else
        insert into public.units(id,organization_id,name,segment,cnpj,municipality,state_code,local_responsible,time_zone)
        values(p_id,p_organization_id,btrim(p_body->>'nome'),p_body->>'segmento',nullif(p_body->>'cnpj',''),
            nullif(btrim(p_body->>'municipio'),''),nullif(p_body->>'uf',''),nullif(btrim(p_body->>'responsavel'),''),p_body->>'fuso')
        returning * into v_new;
    end if;
    select * into strict v_profile from public.profiles where id = auth.uid();
    insert into public.audit_events(id,organization_id,unit_id,entity,record_id,action,description,
        actor_id,actor_name_snapshot,actor_registration_snapshot,previous_value,new_value,client_recorded_at,request_hash)
    values(p_request_id,p_organization_id,p_id,'unidade',p_id,case when v_exists then 'ALTERACAO' else 'CRIACAO' end,
        case when v_exists then 'Cadastro da unidade atualizado no portal' else 'Unidade cadastrada no portal' end,
        auth.uid(),v_profile.display_name,v_profile.professional_registration,
        case when v_exists then to_jsonb(v_old)::text else null end,to_jsonb(v_new)::text,now(),v_hash);
    return jsonb_build_object('id',v_new.id,'versao',v_new.version);
end;
$$;
revoke all on function public.save_portal_unit(uuid,uuid,uuid,bigint,jsonb) from public, anon, service_role;
grant execute on function public.save_portal_unit(uuid,uuid,uuid,bigint,jsonb) to authenticated;
