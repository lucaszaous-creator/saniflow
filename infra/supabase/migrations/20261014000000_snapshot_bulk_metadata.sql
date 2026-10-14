-- Resolve lot metadata in bulk within the same MVCC snapshot; keep all live access checks.
begin;

-- This immutable formatter fixes every session setting affecting timestamp JSON.
-- It caches representation only; authorization is still evaluated on each read.
create function app_private.snapshot_record_wire_v1(p_id uuid,p_unit uuid,p_version bigint,p_body jsonb,p_updated timestamptz)
returns json language sql immutable strict security invoker
set search_path='' set timezone='UTC' set datestyle='ISO, YMD' as $$
 select json_build_object('id',p_id,'unidadeId',p_unit,'versao',p_version,'corpo',p_body,'atualizadoEm',p_updated);
$$;
revoke all on function app_private.snapshot_record_wire_v1(uuid,uuid,bigint,jsonb,timestamptz) from public,anon,authenticated,service_role;
-- Narrow physical projections avoid reading bodies and both financial views for
-- each snapshot. These are representations, never cached authorization decisions.
create table app_private.snapshot_payloads(
 organization_id uuid not null,unit_id uuid not null,entity text not null,
 record_id uuid not null,manager boolean not null,updated_at timestamptz not null,
 wire json not null,
 primary key(organization_id,entity,record_id,manager),
 foreign key(organization_id,entity,record_id)
   references public.synced_records(organization_id,entity,record_id) on delete cascade
) partition by list(manager);
create table app_private.snapshot_payloads_full partition of app_private.snapshot_payloads for values in(true);
create table app_private.snapshot_payloads_public partition of app_private.snapshot_payloads for values in(false);
create index snapshot_payloads_unit_idx on app_private.snapshot_payloads(unit_id,entity,updated_at desc,record_id);
revoke all on app_private.snapshot_payloads,app_private.snapshot_payloads_full,app_private.snapshot_payloads_public
 from public,anon,authenticated,service_role,saniflow_document_validator,saniflow_evidence_validator,saniflow_billing_worker;
create function app_private.refresh_snapshot_payload() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then
   delete from app_private.snapshot_payloads where organization_id=old.organization_id and entity=old.entity and record_id=old.record_id;
   return old;
 end if;
 if tg_op='UPDATE' then
   if (old.organization_id,old.entity,old.record_id) is distinct from (new.organization_id,new.entity,new.record_id) then
     delete from app_private.snapshot_payloads where organization_id=old.organization_id and entity=old.entity and record_id=old.record_id;
   end if;
 end if;
 if new.is_deleted then
   delete from app_private.snapshot_payloads where organization_id=new.organization_id and entity=new.entity and record_id=new.record_id;
 else
   insert into app_private.snapshot_payloads(organization_id,unit_id,entity,record_id,manager,updated_at,wire)
   select new.organization_id,new.unit_id,new.entity,new.record_id,v.manager,new.updated_at,
     app_private.snapshot_record_wire_v1(new.record_id,new.unit_id,new.version,
       case when v.manager then new.body else new.body_without_costs end,new.updated_at)
   from(values(true),(false))v(manager)
   on conflict(organization_id,entity,record_id,manager) do update
     set unit_id=excluded.unit_id,updated_at=excluded.updated_at,wire=excluded.wire;
 end if;
 return new;
end $$;
revoke all on function app_private.refresh_snapshot_payload() from public,anon,authenticated,service_role;
create trigger refresh_snapshot_payload after insert or update or delete on public.synced_records
 for each row execute function app_private.refresh_snapshot_payload();
insert into app_private.snapshot_payloads(organization_id,unit_id,entity,record_id,manager,updated_at,wire)
 select r.organization_id,r.unit_id,r.entity,r.record_id,v.manager,r.updated_at,
   app_private.snapshot_record_wire_v1(r.record_id,r.unit_id,r.version,
     case when v.manager then r.body else r.body_without_costs end,r.updated_at)
 from public.synced_records r cross join(values(true),(false))v(manager) where not r.is_deleted;
create index synced_records_snapshot_parent_idx on public.synced_records(organization_id,entity,record_id)
 where entity in('lote','resposta_de_visita','nao_conformidade','anexo');
create index record_versions_lot_first_idx on public.record_versions(organization_id,unit_id,record_id)
 where entity='lote' and version=1;
create or replace function app_private.portal_snapshot_json_inner() returns json
language sql stable security definer set search_path='' set jit=off set work_mem='8MB' as $$
  with authorized_units as materialized (
    select u.id,u.time_zone,om.role in('responsavelTecnica','nutricionista') as manager,
      app_private.effective_read_modules(um.modules) as modules
    from public.units u
    join public.organizations o on o.id=u.organization_id and o.status='active'
    join public.organization_memberships om on om.organization_id=u.organization_id
      and om.user_id=auth.uid() and om.status='active'
    left join public.unit_memberships um on um.organization_id=u.organization_id
      and um.unit_id=u.id and um.user_id=auth.uid() and um.active
    where (select app_private.has_active_session()) and u.active
      and(om.role in('responsavelTecnica','nutricionista')
        or(om.role in('equipeCozinha','cliente') and um.user_id is not null))
  ), visible_records as not materialized(
    select p.*,scope.time_zone,scope.manager as is_manager
    from app_private.snapshot_payloads p join authorized_units scope on scope.id=p.unit_id and p.manager=scope.manager
    where scope.manager or(case when p.entity='anexo' then 'visitas'
      else app_private.module_for_entity(p.entity) end)=any(scope.modules)
  ), rendered_records as not materialized(
    select p.entity,p.updated_at,p.record_id,p.wire
    from visible_records p where p.entity not in('lote','resposta_de_visita','nao_conformidade','anexo')
    union all
    select p.entity,p.updated_at,p.record_id,
      case when p.entity='lote' then json_build_object('id',p.record_id,'unidadeId',p.unit_id,'versao',r.version,
        'corpo',case when p.is_manager then r.body else r.body_without_costs end,
        'atualizadoEm',p.updated_at,'timeZone',coalesce(l.unit_zone,p.time_zone),
        'registradoEmMillis',case when r.body->>'criadoEmMillis' is null then floor(extract(epoch from v.server_created_at)*1000)::bigint else null end)
      else p.wire end as wire
    from visible_records p
    join public.synced_records r on r.organization_id=p.organization_id and r.entity=p.entity and r.record_id=p.record_id
      and r.entity in('lote','resposta_de_visita','nao_conformidade','anexo')
    left join app_private.lot_ranges l on l.id=case when p.entity='lote' then app_private.json_uuid(r.body->'reservaId') else null end
      and l.organization_id=p.organization_id and l.unit_id=p.unit_id
    left join public.record_versions v on v.record_id=case when p.entity='lote' and r.body->>'criadoEmMillis' is null then p.record_id else null end
      and v.organization_id=p.organization_id and v.unit_id=p.unit_id and v.entity='lote' and v.version=1
    where p.entity in('lote','resposta_de_visita','nao_conformidade','anexo')
      and case when p.entity in('resposta_de_visita','nao_conformidade','anexo') then
        app_private.record_parent_visible(p.organization_id,p.unit_id,p.entity,p.record_id,r.body) else true end
    -- Project the authorized wire value before sorting, without a tuplestore.
    offset 0
  ), grouped as(
    select entity collate "C" as entity,json_agg(wire) as items
    from (select entity,wire from rendered_records
      order by entity collate "C",updated_at desc,record_id) ordered_records
    group by entity collate "C"
  ) select json_build_object('geradoEm',statement_timestamp(),'registros',
      coalesce((select json_object_agg(entity,items) from grouped),'{}'::json));
$$;
revoke all on function app_private.portal_snapshot_json_inner() from public,anon,authenticated,service_role,
  saniflow_document_validator,saniflow_evidence_validator,saniflow_billing_worker;


commit;
