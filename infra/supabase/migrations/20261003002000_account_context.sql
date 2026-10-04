-- One statement obtains a consistent account/profile/membership context.
create function public.account_context()
returns jsonb language sql stable security definer set search_path = '' as $$
    select pg_catalog.jsonb_build_object('id',p.id,
        'nome',coalesce(nullif(pg_catalog.btrim(p.display_name),''),'Profissional'),
        'perfil',m.role,'registroProfissional',p.professional_registration,
        'organizacao',pg_catalog.jsonb_build_object('id',o.id,'nome',o.name))
    from public.profiles p
    join public.organization_memberships m on m.user_id=p.id and m.status='active'
    join public.organizations o on o.id=m.organization_id and o.status='active'
    where auth.uid() is not null and p.id=auth.uid()
    order by m.created_at,m.organization_id
    limit 1;
$$;
revoke all on function public.account_context() from public,anon,service_role;
grant execute on function public.account_context() to authenticated;
comment on function public.account_context() is
'Only the authenticated caller profile and first active organization. Deterministic order: membership creation time, organization UUID. Null when no active membership; email remains sourced from verified Auth by the API.';
