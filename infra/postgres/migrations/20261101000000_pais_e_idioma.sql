-- País e idioma da conta (fase 1 do espanhol).
--
-- O país fica na empresa e só a operação o define (auth.set_organization_region,
-- chamado por api/scripts/provision-postgres.mjs): ele decide os serviços
-- liberados, a moeda, os fusos e o documento fiscal (api/src/paises.js). Quem
-- usa o portal não altera o país: authenticated só lê public.organizations.
--
-- O idioma tem dois níveis: o padrão da empresa, também definido pela operação,
-- e o da pessoa, opcional, que ela mesma escolhe no portal
-- (public.set_my_locale). Trocar o idioma não muda o que está liberado.
--
-- A lista de países é a de api/src/paises.js: o Brasil e os países hispânicos
-- da América Latina.
alter table public.organizations
  add column if not exists country_code text not null default 'BR',
  add column if not exists default_locale text not null default 'pt-BR';
alter table public.organizations drop constraint if exists organizations_country_code_check;
alter table public.organizations add constraint organizations_country_code_check check (country_code in (
  'BR','AR','BO','CL','CO','CR','CU','DO','EC','SV','GT','HN','MX','NI','PA','PY','PE','UY','VE'));
alter table public.organizations drop constraint if exists organizations_default_locale_check;
alter table public.organizations add constraint organizations_default_locale_check check (default_locale in ('pt-BR','es'));

alter table public.profiles add column if not exists locale text;
alter table public.profiles drop constraint if exists profiles_locale_check;
alter table public.profiles add constraint profiles_locale_check check (locale is null or locale in ('pt-BR','es'));

-- Mesmo corpo de 20261003002000_account_context.sql, mais o idioma da pessoa
-- e o país e o idioma da empresa. A função pública (20261003006000) continua
-- exigindo sessão ativa e chama esta.
create or replace function app_private.account_context_before_session()
returns jsonb language sql stable security definer set search_path = '' as $$
    select pg_catalog.jsonb_build_object('id',p.id,
        'nome',coalesce(nullif(pg_catalog.btrim(p.display_name),''),'Profissional'),
        'perfil',m.role,'registroProfissional',p.professional_registration,
        'idioma',p.locale,
        'organizacao',pg_catalog.jsonb_build_object('id',o.id,'nome',o.name,'pais',o.country_code,'idioma',o.default_locale))
    from public.profiles p
    join public.organization_memberships m on m.user_id=p.id and m.status='active'
    join public.organizations o on o.id=m.organization_id and o.status='active'
    where auth.uid() is not null and p.id=auth.uid()
    order by m.created_at,m.organization_id
    limit 1;
$$;
revoke all on function app_private.account_context_before_session() from public,anon,authenticated,service_role;

-- A própria pessoa escolhe o idioma; nulo volta ao padrão da empresa.
create or replace function public.set_my_locale(p_locale text) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
begin
  if not app_private.has_active_session() or auth.uid() is null then
    raise exception 'forbidden' using errcode='42501';
  end if;
  if p_locale is not null and p_locale not in ('pt-BR','es') then
    raise exception 'IDIOMA_INVALIDO' using errcode='22023';
  end if;
  update public.profiles set locale=p_locale, updated_at=now() where id=auth.uid();
  return public.account_context();
end $$;
revoke all on function public.set_my_locale(text) from public,anon,service_role;
grant execute on function public.set_my_locale(text) to authenticated;

-- Só a operação define o país e o idioma padrão da empresa.
create or replace function auth.set_organization_region(p_org uuid,p_country text,p_locale text) returns void
language plpgsql security definer set search_path='' as $$
begin
  update public.organizations set country_code=p_country, default_locale=p_locale, updated_at=now() where id=p_org;
  if not found then raise exception using errcode='22023',message='unknown organization'; end if;
end $$;
revoke all on function auth.set_organization_region(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function auth.set_organization_region(uuid,text,text) to bopra_auth;
