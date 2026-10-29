-- Identidade da consultoria nos relatórios (onda 1, item 1 de docs/plano-ondas-1-4.md).
--
-- Nome de exibição, registro, contato, rodapé e logo que aparecem no cabeçalho
-- de todo PDF (visita, dossiê e relatórios do portal). Fica numa tabela
-- privada: quem é membro lê pelas funções abaixo; só gestor grava. O logo é
-- validado aqui (PNG ou JPEG de verdade, até 300 KB), e não só na API.

create table app_private.organization_identity (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  display_name text not null check (length(btrim(display_name)) between 2 and 120),
  registration text not null default '' check (length(registration) <= 80),
  contact text not null default '' check (length(contact) <= 160),
  footer text not null default '' check (length(footer) <= 200),
  logo bytea check (logo is null or octet_length(logo) <= 307200),
  logo_mime text check (logo_mime is null or logo_mime in ('image/png','image/jpeg')),
  logo_sha256 text check (logo_sha256 is null or logo_sha256 ~ '^[0-9a-f]{64}$'),
  version bigint not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id),
  check ((logo is null) = (logo_mime is null) and (logo is null) = (logo_sha256 is null))
);
alter table app_private.organization_identity enable row level security;
alter table app_private.organization_identity force row level security;
revoke all on table app_private.organization_identity from public, anon, authenticated, service_role;

-- Texto de uma linha, sem caracteres de controle: vai direto para o PDF.
create function app_private.identity_text(p_value text, p_max integer) returns text
language plpgsql immutable set search_path = '' as $$
declare v text := btrim(coalesce(p_value, ''));
begin
  if v ~ '[[:cntrl:]]' then raise exception using errcode = '22023', message = 'IDENTIDADE_TEXTO_INVALIDO'; end if;
  if length(v) > p_max then raise exception using errcode = '22023', message = 'IDENTIDADE_TEXTO_LONGO'; end if;
  return v;
end $$;
revoke all on function app_private.identity_text(text, integer) from public, anon, authenticated, service_role;

-- Dados da identidade, sem os bytes do logo. Sem linha gravada, devolve o nome
-- da organização: o relatório nunca sai sem identificação.
create function public.organization_identity(p_organization_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare o record; i record;
begin
  if not app_private.has_active_session() or not app_private.is_organization_member(p_organization_id) then
    raise exception using errcode = '42501', message = 'Identidade indisponível';
  end if;
  select name into o from public.organizations where id = p_organization_id;
  select * into i from app_private.organization_identity where organization_id = p_organization_id;
  return jsonb_build_object(
    'nomeDeExibicao', coalesce(i.display_name, o.name),
    'registro', coalesce(i.registration, ''),
    'contato', coalesce(i.contact, ''),
    'rodape', coalesce(i.footer, ''),
    'logoSha256', i.logo_sha256,
    'logoMime', i.logo_mime,
    'versao', coalesce(i.version, 0)
  );
end $$;

create function public.organization_identity_logo(p_organization_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare i record;
begin
  if not app_private.has_active_session() or not app_private.is_organization_member(p_organization_id) then
    raise exception using errcode = '42501', message = 'Identidade indisponível';
  end if;
  select logo, logo_mime, logo_sha256 into i from app_private.organization_identity where organization_id = p_organization_id;
  if i.logo is null then return null; end if;
  return jsonb_build_object('mime', i.logo_mime, 'sha256', i.logo_sha256, 'base64', encode(i.logo, 'base64'));
end $$;

-- Grava os textos. Versão otimista: quem salvou por cima de outra pessoa recebe
-- 40001 e recarrega, em vez de apagar a alteração alheia.
create function public.save_organization_identity(p_organization_id uuid, p_base_version bigint, p_body jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare atual bigint; nome text;
begin
  if not app_private.has_active_session() or not app_private.is_organization_manager(p_organization_id) then
    raise exception using errcode = '42501', message = 'Gestão indisponível';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('identity:' || p_organization_id::text, 0));
  select version into atual from app_private.organization_identity where organization_id = p_organization_id;
  if coalesce(atual, 0) <> p_base_version then raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE'; end if;
  nome := app_private.identity_text(p_body->>'nomeDeExibicao', 120);
  if length(nome) < 2 then raise exception using errcode = '22023', message = 'IDENTIDADE_NOME_OBRIGATORIO'; end if;
  insert into app_private.organization_identity as t (organization_id, display_name, registration, contact, footer, version, updated_at, updated_by)
  values (p_organization_id, nome,
          app_private.identity_text(p_body->>'registro', 80),
          app_private.identity_text(p_body->>'contato', 160),
          app_private.identity_text(p_body->>'rodape', 200),
          1, now(), auth.uid())
  on conflict (organization_id) do update set
    display_name = excluded.display_name, registration = excluded.registration,
    contact = excluded.contact, footer = excluded.footer,
    version = t.version + 1, updated_at = now(), updated_by = auth.uid();
  return public.organization_identity(p_organization_id);
end $$;

-- Troca ou remove o logo (p_logo_base64 nulo remove). Confere a assinatura do
-- arquivo: PNG começa com 89 50 4E 47 0D 0A 1A 0A; JPEG com FF D8 FF.
create function public.save_organization_logo(p_organization_id uuid, p_base_version bigint, p_mime text, p_logo_base64 text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare atual bigint; bytes bytea; org_name text;
begin
  if not app_private.has_active_session() or not app_private.is_organization_manager(p_organization_id) then
    raise exception using errcode = '42501', message = 'Gestão indisponível';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('identity:' || p_organization_id::text, 0));
  select version into atual from app_private.organization_identity where organization_id = p_organization_id;
  if coalesce(atual, 0) <> p_base_version then raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE'; end if;
  if p_logo_base64 is not null then
    if p_mime not in ('image/png', 'image/jpeg') then raise exception using errcode = '22023', message = 'LOGO_FORMATO'; end if;
    begin bytes := decode(p_logo_base64, 'base64');
    exception when others then raise exception using errcode = '22023', message = 'LOGO_FORMATO'; end;
    if octet_length(bytes) = 0 or octet_length(bytes) > 307200 then raise exception using errcode = '22023', message = 'LOGO_TAMANHO'; end if;
    if (p_mime = 'image/png' and substring(bytes from 1 for 8) <> '\x89504e470d0a1a0a'::bytea)
       or (p_mime = 'image/jpeg' and substring(bytes from 1 for 3) <> '\xffd8ff'::bytea) then
      raise exception using errcode = '22023', message = 'LOGO_FORMATO';
    end if;
  end if;
  select name into org_name from public.organizations where id = p_organization_id;
  insert into app_private.organization_identity as t (organization_id, display_name, logo, logo_mime, logo_sha256, version, updated_at, updated_by)
  values (p_organization_id, left(org_name, 120), bytes, case when bytes is null then null else p_mime end,
          case when bytes is null then null else encode(sha256(bytes), 'hex') end, 1, now(), auth.uid())
  on conflict (organization_id) do update set
    logo = excluded.logo, logo_mime = excluded.logo_mime, logo_sha256 = excluded.logo_sha256,
    version = t.version + 1, updated_at = now(), updated_by = auth.uid();
  return public.organization_identity(p_organization_id);
end $$;

-- Volta ao cabeçalho padrão (nome da organização, sem logo), com a mesma
-- versão otimista: apaga a linha; a próxima gravação recomeça da versão 1.
create function public.reset_organization_identity(p_organization_id uuid, p_base_version bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare atual bigint;
begin
  if not app_private.has_active_session() or not app_private.is_organization_manager(p_organization_id) then
    raise exception using errcode = '42501', message = 'Gestão indisponível';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('identity:' || p_organization_id::text, 0));
  select version into atual from app_private.organization_identity where organization_id = p_organization_id;
  if coalesce(atual, 0) <> p_base_version then raise exception using errcode = '40001', message = 'VERSAO_CONFLITANTE'; end if;
  delete from app_private.organization_identity where organization_id = p_organization_id;
  return public.organization_identity(p_organization_id);
end $$;

revoke all on function public.organization_identity(uuid) from public, anon, service_role;
revoke all on function public.organization_identity_logo(uuid) from public, anon, service_role;
revoke all on function public.save_organization_identity(uuid, bigint, jsonb) from public, anon, service_role;
revoke all on function public.save_organization_logo(uuid, bigint, text, text) from public, anon, service_role;
revoke all on function public.reset_organization_identity(uuid, bigint) from public, anon, service_role;
grant execute on function public.organization_identity(uuid) to authenticated;
grant execute on function public.organization_identity_logo(uuid) to authenticated;
grant execute on function public.save_organization_identity(uuid, bigint, jsonb) to authenticated;
grant execute on function public.save_organization_logo(uuid, bigint, text, text) to authenticated;
grant execute on function public.reset_organization_identity(uuid, bigint) to authenticated;
