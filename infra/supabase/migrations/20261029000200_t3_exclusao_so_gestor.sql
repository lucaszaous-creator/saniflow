-- T3 (rodada de testes de 28/10/2026): excluir medição, lote, não conformidade
-- ou compromisso exige gestor da organização do registro (responsável técnica
-- ou nutricionista). A exclusão continua lógica: o histórico em
-- public.record_versions e a trilha de auditoria ficam como estão. O portal
-- (apply_portal_change) passa por esta mesma entrada.
begin;
alter function public.apply_sync_batch(jsonb) rename to _t3_apply_sync_batch_before_manager_delete;
alter function public._t3_apply_sync_batch_before_manager_delete(jsonb) set schema app_private;
revoke all on function app_private._t3_apply_sync_batch_before_manager_delete(jsonb) from public,anon,authenticated,service_role,
  saniflow_billing_worker,saniflow_document_validator,saniflow_evidence_validator;
create function public.apply_sync_batch(p_changes jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare item jsonb; kept jsonb:='[]'; rejected jsonb:='[]'; result jsonb; org uuid; v_entity text; v_record uuid;
begin
  if not app_private.has_active_session() then raise exception using errcode='28000',message='active session required'; end if;
  if p_changes is null or jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes)>50 then
    return app_private._t3_apply_sync_batch_before_manager_delete(p_changes);
  end if;
  -- Mesma ordem de travas do núcleo: o papel lido aqui não muda antes da gravação.
  for org in select organization_id from public.organization_memberships
    where user_id=auth.uid() and status='active' order by organization_id loop
    perform pg_advisory_xact_lock(hashtextextended(org::text,0));
  end loop;
  for item in select value from jsonb_array_elements(p_changes) loop
    if jsonb_typeof(item)='object'
      and regexp_replace(upper(coalesce(item->>'tipo','')),'[^A-Z0-9]','','g')='EXCLUSAO' then
      v_entity:=app_private.normalize_entity(item->>'entidade');
      v_record:=app_private.try_uuid(item->>'registroId');
      if v_entity in('medicao','lote','nao_conformidade','compromisso') and exists(
        select 1 from public.synced_records r
         where r.entity=v_entity and r.record_id=v_record
           and app_private.can_read_record(r.unit_id,r.entity)
           and not coalesce(app_private.is_organization_manager(r.organization_id),false)) then
        rejected:=rejected||jsonb_build_array(jsonb_build_object('id',coalesce(item->>'id',''),'motivo','SEM_PERMISSAO'));
        continue;
      end if;
    end if;
    kept:=kept||jsonb_build_array(item);
  end loop;
  result:=app_private._t3_apply_sync_batch_before_manager_delete(kept);
  return jsonb_build_object('aceitos',coalesce(result->'aceitos','[]'::jsonb),
    'recusados',rejected||coalesce(result->'recusados','[]'::jsonb));
end $$;
revoke all on function public.apply_sync_batch(jsonb) from public,anon,service_role,
  saniflow_billing_worker,saniflow_document_validator,saniflow_evidence_validator;
grant execute on function public.apply_sync_batch(jsonb) to authenticated;
commit;
