-- PDF repetido (auditoria de 01/11/2026): o mesmo arquivo, pelo hash, enviado
-- de novo para o mesmo documento reaproveita o objeto já aprovado, em vez de
-- gravar outro. Mesmas conferências de approve_document_upload: sessão viva
-- da pessoa, escrita no módulo documentos da unidade e documento existente.
create index if not exists document_approvals_record_hash_idx
  on app_private.document_approvals(organization_id,unit_id,record_id,sha256);

create or replace function app_private.existing_document_upload(p_actor uuid,p_organization uuid,p_unit uuid,p_record uuid,p_sha256 text,p_session uuid)
returns text language plpgsql security definer set search_path='' as $$
declare found_path text;
begin
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception using errcode='22023',message='invalid document hash';
  end if;
  perform set_config('request.jwt.claim.sub',p_actor::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',p_actor,'session_id',p_session)::text,true);
  if p_actor is null or p_session is null
    or not exists(select 1 from auth.sessions where id=p_session and user_id=p_actor
      and (not_after is null or not_after>statement_timestamp()))
    or not app_private.can_write_unit(p_unit,'documentos')
    or not exists(select 1 from public.synced_records where organization_id=p_organization
      and unit_id=p_unit and record_id=p_record and entity='documento' and not is_deleted) then
    raise exception using errcode='42501',message='document approval denied';
  end if;
  select a.path into found_path from app_private.document_approvals a
    where a.organization_id=p_organization and a.unit_id=p_unit and a.record_id=p_record and a.sha256=p_sha256
      and exists(select 1 from storage.objects o where o.bucket_id='saniflow-documentos' and o.name=a.path)
    order by a.approved_at desc limit 1;
  return found_path;
end $$;
revoke all on function app_private.existing_document_upload(uuid,uuid,uuid,uuid,text,uuid) from public,anon,authenticated,service_role;
grant execute on function app_private.existing_document_upload(uuid,uuid,uuid,uuid,text,uuid) to saniflow_document_validator;
