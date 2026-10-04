-- Revoke access immediately when Auth removes the JWT session.
begin;
create function app_private.has_active_session() returns boolean
language plpgsql stable security definer set search_path='' as $$
declare session uuid; actor uuid:=auth.uid();
begin
  if actor is null then return false; end if;
  begin session:=(auth.jwt()->>'session_id')::uuid;
  exception when invalid_text_representation then return false; end;
  if session is null then return false; end if;
  return exists(select 1 from auth.sessions where id=session and user_id=actor
    and (not_after is null or not_after>statement_timestamp()));
end $$;
revoke all on function app_private.has_active_session() from public,anon,service_role,saniflow_document_validator;
grant execute on function app_private.has_active_session() to authenticated;

create or replace function app_private.is_organization_member(p_organization_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
    select app_private.has_active_session() and (auth.uid() is not null and exists (
        select 1 from public.organization_memberships m
        join public.organizations o on o.id = m.organization_id
        where m.organization_id = p_organization_id
          and m.user_id = auth.uid()
          and m.status = 'active'
          and o.status = 'active'
    ));
$$;

create or replace function app_private.is_organization_manager(p_organization_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
    select app_private.has_active_session() and (auth.uid() is not null and exists (
        select 1 from public.organization_memberships m
        join public.organizations o on o.id = m.organization_id
        where m.organization_id = p_organization_id
          and m.user_id = auth.uid()
          and m.status = 'active'
          and o.status = 'active'
          and m.role in ('responsavelTecnica', 'nutricionista')
    ));
$$;

create or replace function app_private.can_read_unit(p_unit_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
    select app_private.has_active_session() and (auth.uid() is not null and exists (
        select 1
        from public.units u
        join public.organizations o on o.id = u.organization_id
        join public.organization_memberships om
          on om.organization_id = u.organization_id and om.user_id = auth.uid()
        where u.id = p_unit_id and u.active and o.status = 'active' and om.status = 'active'
          and (
              om.role in ('responsavelTecnica', 'nutricionista')
              or exists (
                  select 1 from public.unit_memberships um
                  where um.organization_id = u.organization_id and um.unit_id = u.id
                    and um.user_id = auth.uid() and um.active
              )
          )
    ));
$$;

create or replace function app_private.can_read_record(p_unit_id uuid, p_entity text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
    select app_private.has_active_session() and (auth.uid() is not null and exists (
        select 1
        from public.units u
        join public.organizations o on o.id = u.organization_id
        join public.organization_memberships om
          on om.organization_id = u.organization_id and om.user_id = auth.uid()
        where u.id = p_unit_id and u.active and o.status = 'active' and om.status = 'active'
          and (
              om.role in ('responsavelTecnica', 'nutricionista')
              or (
                  om.role in ('equipeCozinha', 'cliente')
                  and exists (
                      select 1 from public.unit_memberships um
                      where um.organization_id = u.organization_id and um.unit_id = u.id
                        and um.user_id = auth.uid() and um.active
                        and (case p_entity
                            when 'produto' then 'validades'
                            when 'equipamento' then 'temperaturas'
                            when 'local' then 'etiquetagem'
                            when 'insumo' then 'fichas'
                            when 'unidade' then 'equipe'
                            when 'profissional' then 'equipe'
                            when 'ficha_tecnica' then 'fichas'
                            when 'lote' then 'validades'
                            when 'movimento_de_lote' then 'validades'
                            when 'medicao' then 'temperaturas'
                            when 'resfriamento' then 'temperaturas'
                            when 'visita' then 'visitas'
                            when 'resposta_de_visita' then 'visitas'
                            when 'nao_conformidade' then 'visitas'
                            when 'documento' then 'documentos'
                            when 'anexo' then 'documentos'
                            when 'compromisso' then 'agenda'
                            else null
                        end) = any(um.modules)
                  )
              )
          )
    ));
$$;

create or replace function app_private.can_write_unit(p_unit_id uuid, p_module text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
    select app_private.has_active_session() and (auth.uid() is not null and exists (
        select 1
        from public.units u
        join public.organizations o on o.id = u.organization_id
        join public.organization_memberships om
          on om.organization_id = u.organization_id and om.user_id = auth.uid()
        where u.id = p_unit_id and u.active and o.status = 'active' and om.status = 'active'
          and (
              om.role in ('responsavelTecnica', 'nutricionista')
              or (
                  om.role = 'equipeCozinha'
                  and exists (
                      select 1 from public.unit_memberships um
                      where um.organization_id = u.organization_id and um.unit_id = u.id
                        and um.user_id = auth.uid() and um.active and p_module = any(um.modules)
                  )
              )
          )
    ));
$$;

create or replace function app_private.can_read_profile(p_user_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
    select app_private.has_active_session() and (auth.uid() = p_user_id or exists (
        select 1
        from public.organization_memberships target
        join public.organization_memberships viewer
          on viewer.organization_id = target.organization_id
         and viewer.user_id = auth.uid()
        join public.organizations o on o.id = target.organization_id
        where target.user_id = p_user_id and target.status = 'active'
          and viewer.status = 'active' and o.status = 'active'
          and viewer.role in ('responsavelTecnica', 'nutricionista')
    ));
$$;


-- Restrictive policies complement existing tenant policies, including own-profile
-- and own-membership branches that otherwise do not call permission helpers.
do $$ declare t record;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relkind='r' and c.relrowsecurity loop
    execute format('create policy saniflow_active_session on public.%I as restrictive for all to authenticated using ((select app_private.has_active_session())) with check ((select app_private.has_active_session()))',t.relname);
  end loop;
end $$;
create policy saniflow_active_session on storage.objects as restrictive for all to authenticated
using ((select app_private.has_active_session())) with check ((select app_private.has_active_session()));


alter function public.account_context() rename to account_context_before_session;
alter function public.account_context_before_session() set schema app_private;
revoke all on function app_private.account_context_before_session() from public,anon,authenticated,service_role,saniflow_document_validator;
create function public.account_context() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not app_private.has_active_session() then
    raise exception using errcode='28000',message='active session required';
  end if;
  return app_private.account_context_before_session();
end $$;
revoke all on function public.account_context() from public,anon,service_role,saniflow_document_validator;
grant execute on function public.account_context() to authenticated;


alter function public.portal_snapshot() rename to portal_snapshot_before_session;
alter function public.portal_snapshot_before_session() set schema app_private;
revoke all on function app_private.portal_snapshot_before_session() from public,anon,authenticated,service_role,saniflow_document_validator;
create function public.portal_snapshot() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not app_private.has_active_session() then
    raise exception using errcode='28000',message='active session required';
  end if;
  return app_private.portal_snapshot_before_session();
end $$;
revoke all on function public.portal_snapshot() from public,anon,service_role,saniflow_document_validator;
grant execute on function public.portal_snapshot() to authenticated;


alter function public.apply_sync_batch(jsonb) rename to apply_sync_batch_before_session;
alter function public.apply_sync_batch_before_session(jsonb) set schema app_private;
revoke all on function app_private.apply_sync_batch_before_session(jsonb) from public,anon,authenticated,service_role,saniflow_document_validator;
create function public.apply_sync_batch(p_changes jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  if not app_private.has_active_session() then
    raise exception using errcode='28000',message='active session required';
  end if;
  return app_private.apply_sync_batch_before_session(p_changes);
end $$;
revoke all on function public.apply_sync_batch(jsonb) from public,anon,service_role,saniflow_document_validator;
grant execute on function public.apply_sync_batch(jsonb) to authenticated;


alter function public.apply_portal_change(jsonb) rename to apply_portal_change_before_session;
alter function public.apply_portal_change_before_session(jsonb) set schema app_private;
revoke all on function app_private.apply_portal_change_before_session(jsonb) from public,anon,authenticated,service_role,saniflow_document_validator;
create function public.apply_portal_change(p_change jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  if not app_private.has_active_session() then
    raise exception using errcode='28000',message='active session required';
  end if;
  return app_private.apply_portal_change_before_session(p_change);
end $$;
revoke all on function public.apply_portal_change(jsonb) from public,anon,service_role,saniflow_document_validator;
grant execute on function public.apply_portal_change(jsonb) to authenticated;


alter function public.append_audit_events(jsonb) rename to append_audit_events_before_session;
alter function public.append_audit_events_before_session(jsonb) set schema app_private;
revoke all on function app_private.append_audit_events_before_session(jsonb) from public,anon,authenticated,service_role,saniflow_document_validator;
create function public.append_audit_events(p_events jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  if not app_private.has_active_session() then
    raise exception using errcode='28000',message='active session required';
  end if;
  return app_private.append_audit_events_before_session(p_events);
end $$;
revoke all on function public.append_audit_events(jsonb) from public,anon,service_role,saniflow_document_validator;
grant execute on function public.append_audit_events(jsonb) to authenticated;

commit;
