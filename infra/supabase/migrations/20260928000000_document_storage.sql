-- Arquivos imutáveis vinculados a registros de documento já existentes.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('saniflow-documentos','saniflow-documentos',false,10485760,array['application/pdf'])
on conflict (id) do update set public=false,file_size_limit=10485760,allowed_mime_types=array['application/pdf'];

create or replace function app_private.can_access_document_file(p_path text,p_write boolean default false)
returns boolean language sql stable security definer set search_path = '' as $$
    select auth.uid() is not null
       and p_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f]{32}\.pdf$'
       and exists (
           select 1 from public.synced_records r
            where r.organization_id::text=split_part(p_path,'/',1)
              and r.unit_id::text=split_part(p_path,'/',2)
              and r.record_id::text=split_part(p_path,'/',3)
              and r.entity='documento' and not r.is_deleted
              and case when p_write then app_private.can_write_unit(r.unit_id,'documentos')
                       else app_private.can_read_record(r.unit_id,'documento')
                            and r.body->>'arquivoCaminho'=p_path end
       );
$$;
revoke all on function app_private.can_access_document_file(text,boolean) from public,anon;
grant execute on function app_private.can_access_document_file(text,boolean) to authenticated;

create policy saniflow_document_read on storage.objects for select to authenticated
using (bucket_id='saniflow-documentos' and app_private.can_access_document_file(name,false));
create policy saniflow_document_insert on storage.objects for insert to authenticated
with check (bucket_id='saniflow-documentos' and app_private.can_access_document_file(name,true));
-- Sem UPDATE/DELETE: uma nova versão de arquivo ganha outro caminho.
