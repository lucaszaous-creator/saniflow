-- T4 (rodada de testes de 28/10/2026): a autoria gravada no corpo vem de
-- auth.uid() e do perfil, como já acontece no update da ação corretiva e na
-- baixa do lote. Vale para a rota de sincronização e para o portal.
--   * registro novo: autorId, autorNome e autorRegistro enviados com valor são
--     trocados pelos da pessoa autenticada (null continua null); na medição nova com acaoCorretiva,
--     acaoAutorId/acaoAutorNome/acaoAutorRegistro também; sem acaoCorretiva,
--     esses três campos são descartados;
--   * registro existente: autorId, autorNome e autorRegistro enviados são
--     descartados, e quem registrou continua o mesmo.
-- O corpo só é reescrito quando algum valor muda, para que o reenvio idêntico
-- de um app que já mandava a autoria certa continue reconhecido.
begin;
alter function public.apply_sync_batch(jsonb) rename to _t4_apply_sync_batch_before_server_authorship;
alter function public._t4_apply_sync_batch_before_server_authorship(jsonb) set schema app_private;
revoke all on function app_private._t4_apply_sync_batch_before_server_authorship(jsonb) from public,anon,authenticated,service_role,
  saniflow_billing_worker,saniflow_document_validator,saniflow_evidence_validator;
create function public.apply_sync_batch(p_changes jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare item jsonb; prepared jsonb:='[]'; body jsonb; rewritten jsonb; v_entity text; v_type text;
  v_name text; v_registration text; existing boolean;
begin
  if not app_private.has_active_session() then raise exception using errcode='28000',message='active session required'; end if;
  if p_changes is null or jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes)>50 then
    return app_private._t4_apply_sync_batch_before_server_authorship(p_changes);
  end if;
  select nullif(btrim(p.display_name),''),p.professional_registration into v_name,v_registration
    from public.profiles p where p.id=auth.uid();
  for item in select value from jsonb_array_elements(p_changes) loop
    body:=case when jsonb_typeof(item)='object' then app_private.try_json_object(item->>'corpo') end;
    if body is not null then
      v_entity:=app_private.normalize_entity(item->>'entidade');
      v_type:=regexp_replace(upper(coalesce(item->>'tipo','')),'[^A-Z0-9]','','g');
      existing:=v_type<>'CRIACAO' and exists(select 1 from public.synced_records r
        where r.entity=v_entity and r.record_id=app_private.try_uuid(item->>'registroId')
          and app_private.can_read_record(r.unit_id,r.entity));
      rewritten:=body;
      if v_entity='lote' and not app_private.valid_lot_optional_metadata(body) then
        -- Metadado malformado segue intacto para a recusa LOTE_METADATA_INVALIDA.
        null;
      elsif existing then
        rewritten:=rewritten-array['autorId','autorNome','autorRegistro'];
      else
        -- null continua null: atribuição indisponível não é inventada (20261003020000).
        if coalesce(jsonb_typeof(rewritten->'autorId'),'null')<>'null' then
          rewritten:=rewritten||jsonb_build_object('autorId',auth.uid()::text); end if;
        if coalesce(jsonb_typeof(rewritten->'autorNome'),'null')<>'null' then
          rewritten:=rewritten||jsonb_build_object('autorNome',v_name); end if;
        if coalesce(jsonb_typeof(rewritten->'autorRegistro'),'null')<>'null' then
          rewritten:=rewritten||jsonb_build_object('autorRegistro',v_registration); end if;
        if v_entity='medicao' then
          if coalesce(jsonb_typeof(rewritten->'acaoCorretiva'),'null')<>'null' then
            rewritten:=rewritten||jsonb_build_object('acaoAutorId',auth.uid()::text,
              'acaoAutorNome',v_name,'acaoAutorRegistro',v_registration);
          else
            rewritten:=rewritten-array['acaoAutorId','acaoAutorNome','acaoAutorRegistro'];
          end if;
        end if;
      end if;
      if rewritten is distinct from body then item:=item||jsonb_build_object('corpo',rewritten::text); end if;
    end if;
    prepared:=prepared||jsonb_build_array(item);
  end loop;
  return app_private._t4_apply_sync_batch_before_server_authorship(prepared);
end $$;
revoke all on function public.apply_sync_batch(jsonb) from public,anon,service_role,
  saniflow_billing_worker,saniflow_document_validator,saniflow_evidence_validator;
grant execute on function public.apply_sync_batch(jsonb) to authenticated;
commit;
