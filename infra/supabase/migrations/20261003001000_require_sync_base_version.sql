-- Preserve the established validation and mutation core, behind a strict public
-- entry point. The internal function is outside PostgREST's public schema.
begin;
alter function public.apply_sync_batch(jsonb) rename to apply_sync_batch_internal;
alter function public.apply_sync_batch_internal(jsonb) set schema app_private;
revoke all on function app_private.apply_sync_batch_internal(jsonb)
    from public,anon,authenticated,service_role;

create function public.apply_sync_batch(p_changes jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_item jsonb; v_changes jsonb := '[]'::jsonb;
    v_rejected jsonb := '[]'::jsonb; v_result jsonb;
    v_entity text; v_body jsonb; v_unit_id uuid; v_organization uuid;
    v_record uuid; v_type text; v_current jsonb; v_result_body jsonb;
    v_manager boolean; v_error text; v_org_lock uuid;
begin
    if auth.uid() is null then
        raise exception using errcode='28000',message='authentication required';
    end if;
    if p_changes is null or pg_catalog.jsonb_typeof(p_changes) is distinct from 'array'
        or pg_catalog.jsonb_array_length(p_changes)>50 then
        raise exception using errcode='22023',message='p_changes must be an array of at most 50 items';
    end if;
    -- Use the same lock order as the mutation core so semantic validation cannot
    -- observe a parent or visit that another transaction changes before writing.
    for v_org_lock in select m.organization_id from public.organization_memberships m
        where m.user_id=auth.uid() and m.status='active' order by m.organization_id loop
        perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_org_lock::text,0));
    end loop;
    for v_item in select value from pg_catalog.jsonb_array_elements(p_changes) loop
        v_entity := app_private.normalize_entity(v_item->>'entidade');
        v_body := app_private.try_json_object(v_item->>'corpo');
        v_record := app_private.try_uuid(v_item->>'registroId');
        if v_entity='resposta_de_visita' then
            v_record := app_private.response_record_id(app_private.json_uuid(v_body->'visitaId'),
                app_private.response_item_uuid(v_body->>'itemId'));
        end if;
        v_type := pg_catalog.regexp_replace(pg_catalog.upper(coalesce(v_item->>'tipo','')),'[^A-Z0-9]','','g');
        v_unit_id := app_private.json_uuid(coalesce(v_body->'unidadeId',v_body->'unitId'));
        if v_unit_id is null then
            select r.unit_id into v_unit_id from public.synced_records r
            where r.entity=v_entity and r.record_id=v_record and app_private.can_read_record(r.unit_id,r.entity)
            order by r.organization_id limit 1;
        end if;
        if v_unit_id is null and v_entity in ('movimento_de_lote','resposta_de_visita','nao_conformidade') then
            select r.unit_id into v_unit_id from public.synced_records r
            where r.entity=case when v_entity='movimento_de_lote' then 'lote' else 'visita' end
                and r.record_id=app_private.json_uuid(case when v_entity='movimento_de_lote' then v_body->'loteId' else v_body->'visitaId' end)
                and app_private.can_read_record(r.unit_id,r.entity)
            order by r.organization_id limit 1;
        end if;
        select u.organization_id into v_organization from public.units u where u.id=v_unit_id and u.active;
        v_manager := coalesce(app_private.is_organization_manager(v_organization),false);
        if v_entity in ('produto','equipamento','local','insumo','ficha_tecnica','visita') then
            -- Module access permits operational use, not changes to technical
            -- rules, purchase prices, recipes or signed technical visit records.
            if not v_manager then
                v_rejected := v_rejected || pg_catalog.jsonb_build_array(
                    pg_catalog.jsonb_build_object('id',coalesce(v_item->>'id',''),'motivo','SEM_PERMISSAO'));
                continue;
            end if;
        end if;
        if v_type='ATUALIZACAO'
            and (not (v_item ? 'versaoBase') or v_item->'versaoBase'='null'::jsonb) then
            v_rejected := v_rejected || pg_catalog.jsonb_build_array(
                pg_catalog.jsonb_build_object('id',coalesce(v_item->>'id',''),
                    'motivo','VERSAO_BASE_AUSENTE'));
            continue;
        end if;
        if not v_manager and v_body is not null then
            if app_private.has_financial_assertion(v_body) then
                v_rejected := v_rejected || pg_catalog.jsonb_build_array(
                    pg_catalog.jsonb_build_object('id',coalesce(v_item->>'id',''),'motivo','CAMPO_FINANCEIRO_NAO_PERMITIDO'));
                continue;
            end if;
            -- A hidden/null price in a client snapshot must not overwrite the
            -- actual value during a sparse operational update.
            v_body := app_private.without_financial_fields(v_body);
            v_item := v_item || pg_catalog.jsonb_build_object('corpo',v_body::text);
        end if;
        if v_type in ('CRIACAO','ATUALIZACAO') and v_body is not null and v_organization is not null
            and app_private.can_write_unit(v_unit_id,app_private.module_for_entity(v_entity)) then
            select r.body into v_current from public.synced_records r where r.organization_id=v_organization
                and r.entity=v_entity and r.record_id=v_record;
            v_result_body := case when v_type='ATUALIZACAO' then coalesce(v_current,'{}'::jsonb)||v_body else v_body end;
            v_error := app_private.record_contract_error(v_entity,v_result_body,v_current,v_organization,
                v_unit_id,v_record,v_type,auth.uid());
            if v_error is not null then
                v_rejected := v_rejected || pg_catalog.jsonb_build_array(
                    pg_catalog.jsonb_build_object('id',coalesce(v_item->>'id',''),'motivo',v_error));
                continue;
            end if;
        end if;
        v_changes := v_changes || pg_catalog.jsonb_build_array(v_item);
    end loop;
    v_result := app_private.apply_sync_batch_internal(v_changes);
    return pg_catalog.jsonb_build_object('aceitos',v_result->'aceitos',
        'recusados',v_rejected || coalesce(v_result->'recusados','[]'::jsonb));
end;
$$;
revoke all on function public.apply_sync_batch(jsonb) from public,anon,service_role;
grant execute on function public.apply_sync_batch(jsonb) to authenticated;
comment on function public.apply_sync_batch(jsonb) is
'Authenticated sync entry point. Technical catalogs and visits require an active organization manager. Updates require versaoBase; stale versions are rejected by the serialized core. No silent last-write-wins fallback.';
commit;
