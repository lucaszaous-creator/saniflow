-- Raw history may contain purchase prices, client assertions and coordinates.
-- Nontechnical users receive an explicit, read-only projection of current data.
begin;

create or replace function app_private.without_financial_fields(p_value jsonb)
returns jsonb language plpgsql immutable security invoker set search_path = '' as $$
declare v_result jsonb; v_key text; v_value jsonb;
begin
    if pg_catalog.jsonb_typeof(p_value) = 'object' then
        v_result := '{}'::jsonb;
        for v_key,v_value in select key,value from pg_catalog.jsonb_each(p_value) loop
            -- Apply to arbitrary nested objects and arrays, including future entities.
            -- Units, quantities and composition remain available to food production.
            if pg_catalog.lower(v_key) !~ '(pre[cç]o|price|custo|cost|margem|margin|cmv)' then
                v_result := v_result || pg_catalog.jsonb_build_object(
                    v_key,app_private.without_financial_fields(v_value));
            end if;
        end loop;
        return v_result;
    elsif pg_catalog.jsonb_typeof(p_value) = 'array' then
        select coalesce(pg_catalog.jsonb_agg(app_private.without_financial_fields(value)
            order by position),'[]'::jsonb) into v_result
        from pg_catalog.jsonb_array_elements(p_value) with ordinality as items(value,position);
        return v_result;
    end if;
    return p_value;
end;
$$;
revoke all on function app_private.without_financial_fields(jsonb) from public,anon,service_role;
grant execute on function app_private.without_financial_fields(jsonb) to authenticated;

drop policy synced_records_unit_read on public.synced_records;
create policy synced_records_unit_read on public.synced_records for select to authenticated
using (app_private.is_organization_manager(organization_id)
    and app_private.can_read_record(unit_id,entity));
drop policy record_versions_unit_read on public.record_versions;
create policy record_versions_unit_read on public.record_versions for select to authenticated
using (app_private.is_organization_manager(organization_id)
    and app_private.can_read_record(unit_id,entity));
drop policy audit_events_scope_read on public.audit_events;
create policy audit_events_scope_read on public.audit_events for select to authenticated
using (app_private.is_organization_manager(organization_id)
    and (unit_id is null or app_private.can_read_record(unit_id,entity)));

-- View owner sees raw rows, so explicit caller checks are mandatory. The barrier
-- prevents caller predicates from being pushed before the tenant check/masking.
create view public.accessible_synced_records with (security_barrier = true) as
select r.organization_id,r.unit_id,r.entity,r.record_id,r.version,
    case when app_private.is_organization_manager(r.organization_id) then r.body
         else app_private.without_financial_fields(r.body)
            || case when r.entity='insumo' then '{"custoOculto":true}'::jsonb else '{}'::jsonb end end as body,
    r.is_deleted,r.last_change_id,r.updated_by,r.updated_at
from public.synced_records r
where auth.uid() is not null and app_private.can_read_record(r.unit_id,r.entity);
revoke all on public.accessible_synced_records from public,anon,authenticated,service_role;
grant select on public.accessible_synced_records to authenticated;
comment on view public.accessible_synced_records is
'Caller-scoped, read-only projection. Technical managers receive full data; other assigned users receive no financial fields. Owner privileges require explicit auth.uid() filters.';

create or replace function public.portal_snapshot()
returns jsonb language sql stable security definer set search_path = '' as $$
    -- Evaluate membership once per unit, rather than for every record in a full
    -- snapshot. The table owner bypasses RLS; every row is joined to caller scope.
    with authorized_units as materialized (
        select u.id,om.role in ('responsavelTecnica','nutricionista') as manager,
            coalesce(um.modules,array[]::text[]) as modules
        from public.units u
        join public.organizations o on o.id=u.organization_id and o.status='active'
        join public.organization_memberships om on om.organization_id=u.organization_id
            and om.user_id=auth.uid() and om.status='active'
        left join public.unit_memberships um on um.organization_id=u.organization_id
            and um.unit_id=u.id and um.user_id=auth.uid() and um.active
        where auth.uid() is not null and u.active
            and (om.role in ('responsavelTecnica','nutricionista')
                 or (om.role in ('equipeCozinha','cliente') and um.user_id is not null))
    ), grouped as (
        select r.entity,pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'id',r.record_id,'unidadeId',r.unit_id,'versao',r.version,
            'corpo',case when scope.manager then r.body
                         else app_private.without_financial_fields(r.body)
                            || case when r.entity='insumo' then '{"custoOculto":true}'::jsonb else '{}'::jsonb end end,
            'atualizadoEm',r.updated_at
        ) order by r.updated_at desc,r.record_id) as items
        from public.synced_records r join authorized_units scope on scope.id=r.unit_id
        where not r.is_deleted and (scope.manager
            or app_private.module_for_entity(r.entity)=any(scope.modules))
        group by r.entity
    )
    select pg_catalog.jsonb_build_object('geradoEm',pg_catalog.statement_timestamp(),
        'registros',coalesce((select pg_catalog.jsonb_object_agg(entity,items) from grouped),'{}'::jsonb));
$$;
comment on function public.portal_snapshot() is
'Caller-scoped SECURITY DEFINER snapshot with explicit active tenant/unit/module filters and recursive financial-field masking outside technical management. Does not expose history or audit assertions.';
revoke all on function public.portal_snapshot() from public,anon,service_role;
grant execute on function public.portal_snapshot() to authenticated;

commit;
