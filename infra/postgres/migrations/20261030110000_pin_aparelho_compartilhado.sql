-- Item 9 · Assinatura por PIN em aparelho compartilhado (docs/plano-ondas-1-4.md).
--
-- Fica em infra/postgres/migrations porque depende de auth.users e
-- auth.sessions (bootstrap.sql) e das tabelas públicas de organização, unidade
-- e acessos; o runner aplica esta pasta depois de platform.sql.
--
-- Modelo:
-- * auth.shared_devices: o aparelho da cozinha que a gestão habilitou para uma
--   unidade. O segredo do aparelho (32 bytes aleatórios) é entregue uma vez ao
--   aplicativo; aqui fica só o SHA-256 dele, como os tokens de sessão.
-- * auth.user_pins: o PIN de 6 dígitos de cada pessoa da equipe da cozinha, só
--   o hash scrypt (o mesmo da senha), com o contador de erros e o bloqueio.
-- * auth.sessions.shared_device_id: a sessão aberta por PIN lembra o aparelho;
--   revogar o aparelho, ou abrir outra sessão por PIN nele, derruba a anterior.
--
-- Quem lê e grava é só o bopra_auth (serviço de login), como as outras tabelas
-- de auth: RLS ligado, com policies só para ele (S4 da rodada de 28/10/2026). O
-- vínculo da pessoa com a unidade é conferido por funções SECURITY DEFINER,
-- com execução só para o bopra_auth; nenhuma tabela nova é exposta a anon ou
-- authenticated. A autoria dos registros continua vindo da sessão (T4): o PIN
-- só abre uma sessão comum, mais curta, em nome da própria pessoa.

create table auth.shared_devices(
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  unit_id uuid not null references public.units(id) on delete cascade,
  name text not null check(char_length(btrim(name)) between 1 and 60),
  secret_hash text not null unique check(secret_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index shared_devices_organization_idx on auth.shared_devices(organization_id);

create table auth.user_pins(
  user_id uuid primary key references auth.users(id) on delete cascade,
  pin_hash text not null check(pin_hash ~ '^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$'),
  failed_count integer not null default 0 check(failed_count between 0 and 5),
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table auth.sessions add column shared_device_id uuid references auth.shared_devices(id) on delete cascade;
create index sessions_shared_device_idx on auth.sessions(shared_device_id) where shared_device_id is not null;

grant select,insert,update on auth.shared_devices to bopra_auth;
grant select,insert,update,delete on auth.user_pins to bopra_auth;

alter table auth.shared_devices enable row level security;
alter table auth.user_pins enable row level security;
create policy bopra_auth_select on auth.shared_devices as permissive for select to bopra_auth using (true);
create policy bopra_auth_insert on auth.shared_devices as permissive for insert to bopra_auth with check (true);
create policy bopra_auth_update on auth.shared_devices as permissive for update to bopra_auth using (true) with check (true);
create policy bopra_auth_select on auth.user_pins as permissive for select to bopra_auth using (true);
create policy bopra_auth_insert on auth.user_pins as permissive for insert to bopra_auth with check (true);
create policy bopra_auth_update on auth.user_pins as permissive for update to bopra_auth using (true) with check (true);
create policy bopra_auth_delete on auth.user_pins as permissive for delete to bopra_auth using (true);

-- Gestão ativa (RT ou nutricionista) da organização; com unidade, a unidade
-- precisa ser ativa e da mesma organização.
create function auth.shared_device_manager(p_actor uuid,p_org uuid,p_unit uuid default null) returns boolean
language sql stable security definer set search_path='' as $$
  select auth.account_enabled(p_actor)
    and exists(select 1 from public.organization_memberships m join public.organizations o on o.id=m.organization_id
      where m.user_id=p_actor and m.organization_id=p_org and m.status='active' and o.status='active'
        and m.role in('responsavelTecnica','nutricionista'))
    and (p_unit is null or exists(select 1 from public.units u where u.id=p_unit and u.organization_id=p_org and u.active));
$$;

-- Quem pode assinar por PIN no aparelho: equipe da cozinha ativa, conta não
-- desativada, organização ativa e acesso ativo à unidade do aparelho, que não
-- pode estar revogado.
create function auth.pin_signer(p_user uuid,p_device uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select auth.account_enabled(p_user) and exists(
    select 1 from auth.shared_devices d
      join public.organizations o on o.id=d.organization_id and o.status='active'
      join public.units u on u.id=d.unit_id and u.organization_id=d.organization_id and u.active
      join public.organization_memberships m on m.organization_id=d.organization_id and m.user_id=p_user
        and m.status='active' and m.role='equipeCozinha'
      join public.unit_memberships g on g.organization_id=d.organization_id and g.unit_id=d.unit_id
        and g.user_id=p_user and g.active
      join auth.users au on au.id=p_user and not au.disabled
     where d.id=p_device and d.revoked_at is null);
$$;

-- A lista do "Trocar pessoa": só nome, de quem já tem PIN e pode assinar.
create function auth.pin_signers(p_device uuid) returns table(id uuid,name text)
language sql stable security definer set search_path='' as $$
  select pin.user_id,coalesce(nullif(btrim(p.display_name),''),'Pessoa da equipe')
    from auth.user_pins pin left join public.profiles p on p.id=pin.user_id
   where auth.pin_signer(pin.user_id,p_device)
   order by 2,1;
$$;

-- Lista da gestão: aparelhos da organização, ativos primeiro.
create function auth.shared_devices_of(p_actor uuid,p_org uuid)
returns table(id uuid,unit_id uuid,unit_name text,name text,created_at timestamptz,created_by_name text,revoked_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
  if not auth.shared_device_manager(p_actor,p_org) then
    raise exception using errcode='42501',message='SEM_PERMISSAO';
  end if;
  return query select d.id,d.unit_id,u.name,d.name,d.created_at,p.display_name,d.revoked_at
    from auth.shared_devices d join public.units u on u.id=d.unit_id
    left join public.profiles p on p.id=d.created_by
   where d.organization_id=p_org
   order by d.revoked_at is not null,d.created_at desc;
end $$;

revoke all on function auth.shared_device_manager(uuid,uuid,uuid),auth.pin_signer(uuid,uuid),auth.pin_signers(uuid),
  auth.shared_devices_of(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function auth.shared_device_manager(uuid,uuid,uuid),auth.pin_signer(uuid,uuid),auth.pin_signers(uuid),
  auth.shared_devices_of(uuid,uuid) to bopra_auth;

-- Senha trocada ou conta desativada: o PIN deixa de valer e precisa ser criado
-- de novo pela pessoa (as sessões já caem no fluxo de redefinição).
create function auth.revoke_user_pin() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  delete from auth.user_pins where user_id=new.id;
  return new;
end $$;
revoke all on function auth.revoke_user_pin() from public,anon,authenticated,service_role;
create trigger user_pin_revoked after update of password_hash,disabled on auth.users
  for each row when (old.password_hash is distinct from new.password_hash or (new.disabled and not old.disabled))
  execute function auth.revoke_user_pin();
