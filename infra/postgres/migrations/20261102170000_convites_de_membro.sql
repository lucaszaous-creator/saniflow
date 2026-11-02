-- Cadastro só por convite (decisão do produto, 02/11/2026).
--
-- A gestão (responsável técnica ou nutricionista) convida pelo nome, e-mail,
-- perfil e unidades, sem senha. O banco guarda só o hash SHA-256 do token do
-- link (o token sai uma vez, no e-mail); o convite vale 7 dias, é de uso único
-- e pode ser cancelado ou reenviado (o reenvio cancela o anterior e gera outro
-- token). A pessoa abre o link, escolhe a própria senha e a conta nasce com a
-- senha dela, sem a marca de senha provisória.
--
-- Aceitar é em duas fases, como a criação de membro de 20261003023000: o
-- claim reserva o UUID da conta (uma tentativa por vez por convite), o Auth
-- cria a conta com esse UUID e metadados que só o servidor grava, e o finalize
-- confere tudo, cria o vínculo e marca o convite como usado sob o lock da
-- organização. Dois aceites ao mesmo tempo: só um passa.
--
-- Vagas do plano: membros ativos + convites pendentes e no prazo + reservas
-- antigas de member_requests não passam do limite (organization_capacity).
--
-- Fica em infra/postgres/migrations porque usa auth.users, app_private e
-- funções de 20261003023000 e de platform.sql (provision_organization).

create table app_private.member_invites(
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  operation_id uuid not null unique,
  actor_id uuid references public.profiles(id),
  request_hash text not null check(request_hash ~ '^[0-9a-f]{64}$'),
  email text not null check(email=lower(btrim(email)) and length(email) between 3 and 254),
  display_name text not null check(length(btrim(display_name)) between 2 and 160),
  role text not null check(role in('responsavelTecnica','nutricionista','equipeCozinha','cliente')),
  units jsonb not null default '[]' check(jsonb_typeof(units)='array'),
  token_hash text not null unique check(token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  replaces_id uuid references app_private.member_invites(id),
  claimed_user_id uuid,
  claim_nonce uuid,
  claimed_at timestamptz,
  accepted_at timestamptz,
  accepted_user_id uuid,
  revoked_at timestamptz,
  revoked_by uuid,
  revoked_reason text check(revoked_reason in('cancelado','reenviado','substituido')),
  check(accepted_at is null or revoked_at is null),
  check((revoked_at is null)=(revoked_reason is null))
);
-- Um convite pendente por e-mail e organização.
create unique index member_invites_um_pendente on app_private.member_invites(organization_id,email)
  where accepted_at is null and revoked_at is null;
create index member_invites_organizacao on app_private.member_invites(organization_id,created_at desc);
alter table app_private.member_invites enable row level security;
revoke all on app_private.member_invites from public,anon,authenticated,service_role,saniflow_billing_worker;

create function app_private.invite_state(i app_private.member_invites) returns text
language sql stable security definer set search_path='' as $$
  select case when i.accepted_at is not null then 'usado'
    when i.revoked_at is not null and i.revoked_reason='cancelado' then 'cancelado'
    when i.revoked_at is not null then 'substituido'
    when not exists(select 1 from public.organizations o where o.id=i.organization_id and o.status='active') then 'cancelado'
    when i.expires_at<=statement_timestamp() then 'expirado'
    else 'valido' end;
$$;

create function app_private.invite_json(i app_private.member_invites) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('id',i.id,'nome',i.display_name,'email',i.email,'perfil',i.role,'unidades',i.units,
    'criadoEm',i.created_at,'expiraEm',i.expires_at,'estado',app_private.invite_state(i),
    'convidadoPor',coalesce((select nullif(btrim(p.display_name),'') from public.profiles p where p.id=i.actor_id),'Equipe Bopra'));
$$;

-- Vagas ocupadas: membros ativos, convites pendentes no prazo e reservas
-- antigas de criação direta (member_requests) que ainda seguram vaga.
create function app_private.member_seats_in_use(p_org uuid) returns bigint
language sql stable security definer set search_path='' as $$
  select (select count(*) from public.organization_memberships where organization_id=p_org and status='active')
    +(select count(*) from app_private.member_invites where organization_id=p_org and accepted_at is null
      and revoked_at is null and expires_at>statement_timestamp())
    +(select count(*) from app_private.member_requests r where r.organization_id=p_org and r.kind='create' and r.result is null
      and(r.reserved_until>now() or exists(select 1 from auth.users where id=r.user_id)));
$$;

create function app_private.organization_entitled(p_org uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from app_private.billing_accounts where organization_id=p_org
    and status in('active','trialing') and period_end>extract(epoch from statement_timestamp()));
$$;

-- Unidades do convite que continuam ativas na organização (uma unidade
-- desativada depois do convite sai do acesso, sem barrar o aceite).
create function app_private.invite_active_units(p_org uuid,p_units jsonb) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(u),'[]'::jsonb) from jsonb_array_elements(p_units) u
  where exists(select 1 from public.units x where x.id=(u->>'unidadeId')::uuid and x.organization_id=p_org and x.active);
$$;

create function app_private.manager_organization() returns uuid
language plpgsql security definer set search_path='' as $$
declare org uuid;
begin
  org:=(public.account_context()->'organizacao'->>'id')::uuid;
  if org is null or not app_private.is_organization_manager(org) then raise exception using errcode='42501',message='GESTAO_INDISPONIVEL';end if;
  perform pg_advisory_xact_lock(hashtextextended(org::text,0));
  perform app_private.lock_member_manager(org);
  return org;
end $$;

create function public.organization_member_invites() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare org uuid;
begin
  org:=(public.account_context()->'organizacao'->>'id')::uuid;
  if org is null or not app_private.is_organization_manager(org) then raise exception using errcode='42501',message='GESTAO_INDISPONIVEL';end if;
  return coalesce((select jsonb_agg(app_private.invite_json(i) order by i.created_at desc,i.id)
    from app_private.member_invites i where i.organization_id=org and i.accepted_at is null and i.revoked_at is null),'[]'::jsonb);
end $$;

create function public.create_member_invite(p_operation_id uuid,p_token_hash text,p_body jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare org uuid; old app_private.member_invites; inv app_private.member_invites; digest text; mail text; cap jsonb;
begin
  org:=app_private.manager_organization();
  if p_operation_id is null or p_body is null or jsonb_typeof(p_body)<>'object'
    or (p_body-array['nome','email','perfil','unidades'])<>'{}'::jsonb
    or jsonb_typeof(p_body->'email') is distinct from 'string' or length(p_body->>'email')>254
    or coalesce(p_body->>'email','')!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or p_body->>'email'<>lower(btrim(p_body->>'email'))
    or coalesce(p_token_hash,'')!~'^[0-9a-f]{64}$' then
    raise exception using errcode='22023',message='CONVITE_INVALIDO';
  end if;
  perform app_private.validate_member_body(org,(p_body-'email')||'{"ativo":true}'::jsonb,false);
  digest:=encode(extensions.digest(p_body::text,'sha256'),'hex');
  select * into old from app_private.member_invites where operation_id=p_operation_id;
  if found then
    if old.organization_id<>org or old.actor_id is distinct from auth.uid() or old.request_hash<>digest or old.replaces_id is not null then
      raise exception using errcode='40001',message='OPERACAO_REUTILIZADA';end if;
    return jsonb_build_object('estado','existente','convite',app_private.invite_json(old));
  end if;
  perform app_private.assert_operational_subscription(org);
  mail:=p_body->>'email';
  if exists(select 1 from auth.users where lower(email)=mail) then raise exception using errcode='23505',message='EMAIL_CADASTRADO';end if;
  -- Convite vencido para o mesmo e-mail sai do caminho do novo.
  update app_private.member_invites set revoked_at=now(),revoked_by=auth.uid(),revoked_reason='substituido'
    where organization_id=org and email=mail and accepted_at is null and revoked_at is null and expires_at<=statement_timestamp();
  if exists(select 1 from app_private.member_invites where organization_id=org and email=mail and accepted_at is null and revoked_at is null) then
    raise exception using errcode='23505',message='CONVITE_PENDENTE';end if;
  cap:=app_private.organization_capacity(org);
  if app_private.member_seats_in_use(org)>=(cap->>'membros')::integer then raise exception using errcode='54000',message='LIMITE_DE_MEMBROS';end if;
  insert into app_private.member_invites(organization_id,operation_id,actor_id,request_hash,email,display_name,role,units,token_hash,expires_at)
    values(org,p_operation_id,auth.uid(),digest,mail,btrim(p_body->>'nome'),p_body->>'perfil',p_body->'unidades',p_token_hash,now()+interval '7 days')
    returning * into inv;
  return jsonb_build_object('estado','criado','convite',app_private.invite_json(inv));
end $$;

create function public.resend_member_invite(p_invite_id uuid,p_operation_id uuid,p_token_hash text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare org uuid; old app_private.member_invites; prev app_private.member_invites; inv app_private.member_invites; digest text; cap jsonb;
begin
  org:=app_private.manager_organization();
  if p_invite_id is null or p_operation_id is null or coalesce(p_token_hash,'')!~'^[0-9a-f]{64}$' then
    raise exception using errcode='22023',message='CONVITE_INVALIDO';end if;
  digest:=encode(extensions.digest(jsonb_build_object('reenvio',p_invite_id)::text,'sha256'),'hex');
  select * into old from app_private.member_invites where operation_id=p_operation_id;
  if found then
    if old.organization_id<>org or old.actor_id is distinct from auth.uid() or old.request_hash<>digest then
      raise exception using errcode='40001',message='OPERACAO_REUTILIZADA';end if;
    return jsonb_build_object('estado','existente','convite',app_private.invite_json(old));
  end if;
  select * into prev from app_private.member_invites where id=p_invite_id and organization_id=org for update;
  if not found then raise exception using errcode='42501',message='CONVITE_INDISPONIVEL';end if;
  if prev.accepted_at is not null then raise exception using errcode='22023',message='CONVITE_USADO';end if;
  if prev.revoked_at is not null then raise exception using errcode='22023',message='CONVITE_CANCELADO';end if;
  perform app_private.assert_operational_subscription(org);
  if exists(select 1 from auth.users where lower(email)=prev.email) then raise exception using errcode='23505',message='EMAIL_CADASTRADO';end if;
  -- O convite vencido não ocupava vaga; o novo passa a ocupar.
  cap:=app_private.organization_capacity(org);
  if prev.expires_at<=statement_timestamp() and app_private.member_seats_in_use(org)>=(cap->>'membros')::integer then
    raise exception using errcode='54000',message='LIMITE_DE_MEMBROS';end if;
  update app_private.member_invites set revoked_at=now(),revoked_by=auth.uid(),revoked_reason='reenviado' where id=prev.id;
  insert into app_private.member_invites(organization_id,operation_id,actor_id,request_hash,email,display_name,role,units,token_hash,expires_at,replaces_id)
    values(org,p_operation_id,auth.uid(),digest,prev.email,prev.display_name,prev.role,app_private.invite_active_units(org,prev.units),p_token_hash,now()+interval '7 days',prev.id)
    returning * into inv;
  return jsonb_build_object('estado','criado','convite',app_private.invite_json(inv));
end $$;

create function public.revoke_member_invite(p_invite_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare org uuid; prev app_private.member_invites;
begin
  org:=app_private.manager_organization();
  select * into prev from app_private.member_invites where id=p_invite_id and organization_id=org for update;
  if not found then raise exception using errcode='42501',message='CONVITE_INDISPONIVEL';end if;
  if prev.accepted_at is not null then raise exception using errcode='22023',message='CONVITE_USADO';end if;
  if prev.revoked_at is null then
    update app_private.member_invites set revoked_at=now(),revoked_by=auth.uid(),revoked_reason='cancelado' where id=prev.id returning * into prev;
  end if;
  return jsonb_build_object('convite',app_private.invite_json(prev));
end $$;

-- Rotas públicas (sem sessão, role anon): quem tem o token tem o hash dele.
-- Fora do estado válido, a consulta não devolve nome, perfil nem organização.
create function public.member_invite_preview(p_token_hash text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare inv app_private.member_invites; state text;
begin
  if coalesce(p_token_hash,'')!~'^[0-9a-f]{64}$' then return null;end if;
  select * into inv from app_private.member_invites where token_hash=p_token_hash;
  if not found then return null;end if;
  state:=app_private.invite_state(inv);
  if state='valido' then
    return jsonb_build_object('estado',state,'organizacao',(select name from public.organizations where id=inv.organization_id),
      'nome',inv.display_name,'email',inv.email,'perfil',inv.role,'expiraEm',inv.expires_at,
      'convidadoPor',coalesce((select nullif(btrim(p.display_name),'') from public.profiles p where p.id=inv.actor_id),'Equipe Bopra'));
  end if;
  -- Já usado: o e-mail volta para a tela de entrada vir preenchida.
  if state='usado' then return jsonb_build_object('estado',state,'email',inv.email);end if;
  return jsonb_build_object('estado',state);
end $$;

create function app_private.assert_invite_usable(inv app_private.member_invites) returns void
language plpgsql stable security definer set search_path='' as $$
declare state text:=app_private.invite_state(inv);
begin
  if state='usado' then raise exception using errcode='22023',message='CONVITE_USADO';end if;
  if state in('cancelado','substituido') then raise exception using errcode='22023',message='CONVITE_CANCELADO';end if;
  if state='expirado' then raise exception using errcode='22023',message='CONVITE_EXPIRADO';end if;
end $$;

create function app_private.assert_invite_capacity(p_org uuid) returns void
language plpgsql stable security definer set search_path='' as $$
begin
  if not app_private.organization_entitled(p_org) then raise exception using errcode='P4020',message='ASSINATURA_NECESSARIA';end if;
  if(select count(*) from public.organization_memberships where organization_id=p_org and status='active')
    >=(app_private.organization_capacity(p_org)->>'membros')::integer then
    raise exception using errcode='54000',message='LIMITE_DE_MEMBROS';end if;
end $$;

-- Fase 1: reserva o UUID da conta e um nonce por tentativa. Uma tentativa por
-- vez por convite: outra que chegue em menos de 2 minutos recebe CONVITE_EM_USO
-- (duplo clique). Uma tentativa que caiu no meio libera o convite depois disso.
create function public.claim_member_invite(p_token_hash text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare inv app_private.member_invites;
begin
  if coalesce(p_token_hash,'')!~'^[0-9a-f]{64}$' then raise exception using errcode='22023',message='CONVITE_INVALIDO';end if;
  select * into inv from app_private.member_invites where token_hash=p_token_hash for update;
  if not found then raise exception using errcode='22023',message='CONVITE_INVALIDO';end if;
  perform app_private.assert_invite_usable(inv);
  if inv.claimed_at>now()-interval '2 minutes' then raise exception using errcode='40001',message='CONVITE_EM_USO';end if;
  if exists(select 1 from auth.users where lower(email)=inv.email and id is distinct from inv.claimed_user_id) then
    raise exception using errcode='23505',message='EMAIL_CADASTRADO';end if;
  perform app_private.assert_invite_capacity(inv.organization_id);
  update app_private.member_invites set claimed_user_id=coalesce(claimed_user_id,gen_random_uuid()),claim_nonce=gen_random_uuid(),claimed_at=now()
    where id=inv.id returning * into inv;
  return jsonb_build_object('conviteId',inv.id,'usuarioId',inv.claimed_user_id,'nonce',inv.claim_nonce,'organizacaoId',inv.organization_id,
    'email',inv.email,'nome',inv.display_name,'contaExiste',exists(select 1 from auth.users where id=inv.claimed_user_id));
end $$;

-- Fase 2: a conta criada pelo Auth com o UUID e o nonce desta tentativa vira
-- membro, e o convite fica usado, na mesma transação, sob o lock da organização.
create function public.finalize_member_invite(p_token_hash text,p_user_id uuid,p_nonce uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare org uuid; inv app_private.member_invites; meta jsonb; mail text; v_result jsonb; digest text;
begin
  if coalesce(p_token_hash,'')!~'^[0-9a-f]{64}$' then raise exception using errcode='22023',message='CONVITE_INVALIDO';end if;
  select organization_id into org from app_private.member_invites where token_hash=p_token_hash;
  if org is null then raise exception using errcode='22023',message='CONVITE_INVALIDO';end if;
  perform pg_advisory_xact_lock(hashtextextended(org::text,0));
  select * into inv from app_private.member_invites where token_hash=p_token_hash for update;
  perform app_private.assert_invite_usable(inv);
  if inv.claimed_user_id is distinct from p_user_id or inv.claim_nonce is distinct from p_nonce then
    raise exception using errcode='40001',message='CONVITE_EM_USO';end if;
  select raw_app_meta_data->'saniflowInvite',lower(email) into meta,mail from auth.users where id=p_user_id;
  if meta is null or meta->>'inviteId' is distinct from inv.id::text or meta->>'nonce' is distinct from p_nonce::text
    or meta->>'organizationId' is distinct from org::text or mail is distinct from inv.email then
    raise exception using errcode='42501',message='CONTA_NAO_CORRESPONDE';end if;
  perform app_private.assert_invite_capacity(org);
  if exists(select 1 from public.organization_memberships where user_id=p_user_id) then
    raise exception using errcode='42501',message='CONTA_NAO_CORRESPONDE';end if;
  insert into public.profiles(id,email,display_name) values(p_user_id,mail,inv.display_name)
    on conflict(id) do update set email=excluded.email,display_name=excluded.display_name,updated_at=now();
  insert into public.organization_memberships(organization_id,user_id,role,status) values(org,p_user_id,inv.role,'active');
  perform app_private.write_member_units(org,p_user_id,app_private.invite_active_units(org,inv.units));
  v_result:=jsonb_build_object('membro',app_private.member_json(org,p_user_id),'email',mail,
    'organizacao',(select name from public.organizations where id=org));
  digest:=encode(extensions.digest(jsonb_build_object('convite',inv.id,'usuario',p_user_id)::text,'sha256'),'hex');
  insert into public.audit_events(id,organization_id,entity,record_id,action,description,actor_id,actor_name_snapshot,
    actor_registration_snapshot,new_value,client_recorded_at,request_hash)
    values(inv.id,org,'profissional',p_user_id,'CRIACAO','Membro entrou por convite',p_user_id,inv.display_name,null,(v_result->'membro')::text,now(),digest);
  update app_private.member_invites set accepted_at=now(),accepted_user_id=p_user_id where id=inv.id;
  return v_result;
end $$;

-- Organização nova (npm run account:create): cria a organização com a
-- avaliação de 14 dias e um convite para a primeira responsável técnica, em
-- vez de uma conta com senha. Rodar de novo para a mesma organização e e-mail
-- substitui o convite pendente (link novo).
create function auth.provision_organization_invite(p_org uuid,p_name text,p_slug text,p_email text,p_display text,p_token_hash text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare inv app_private.member_invites; mail text:=lower(btrim(p_email));
begin
  if coalesce(p_token_hash,'')!~'^[0-9a-f]{64}$' or mail!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or coalesce(length(btrim(p_display)),0) not between 2 and 160 then
    raise exception using errcode='22023',message='CONVITE_INVALIDO';end if;
  if exists(select 1 from auth.users where lower(email)=mail) then raise exception using errcode='23505',message='EMAIL_CADASTRADO';end if;
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
  if exists(select 1 from public.organizations where id=p_org) then
    if not exists(select 1 from public.organizations where id=p_org and name=p_name and slug=p_slug) then
      raise exception using errcode='23505',message='ORGANIZACAO_EXISTE';end if;
    if exists(select 1 from public.organization_memberships where organization_id=p_org and status='active') then
      raise exception using errcode='23505',message='ORGANIZACAO_COM_RESPONSAVEL';end if;
  else
    insert into public.organizations(id,name,slug)values(p_org,p_name,p_slug);
    insert into app_private.organization_trials(organization_id)values(p_org);
    insert into app_private.billing_accounts(organization_id,status,period_end)
      select p_org,'trialing',extract(epoch from ends_at)::bigint from app_private.organization_trials where organization_id=p_org;
  end if;
  update app_private.member_invites set revoked_at=now(),revoked_reason='substituido'
    where organization_id=p_org and accepted_at is null and revoked_at is null;
  insert into app_private.member_invites(organization_id,operation_id,actor_id,request_hash,email,display_name,role,units,token_hash,expires_at)
    values(p_org,gen_random_uuid(),null,encode(extensions.digest(jsonb_build_object('provisionamento',p_org,'email',mail)::text,'sha256'),'hex'),
      mail,btrim(p_display),'responsavelTecnica','[]'::jsonb,p_token_hash,now()+interval '7 days')
    returning * into inv;
  return jsonb_build_object('organizacaoId',p_org,'conviteId',inv.id,'expiraEm',inv.expires_at);
end $$;

revoke all on function app_private.invite_state(app_private.member_invites),app_private.invite_json(app_private.member_invites),
  app_private.member_seats_in_use(uuid),app_private.organization_entitled(uuid),app_private.invite_active_units(uuid,jsonb),
  app_private.manager_organization(),app_private.assert_invite_usable(app_private.member_invites),app_private.assert_invite_capacity(uuid)
  from public,anon,authenticated,service_role,saniflow_billing_worker;
revoke all on function public.organization_member_invites(),public.create_member_invite(uuid,text,jsonb),public.resend_member_invite(uuid,uuid,text),
  public.revoke_member_invite(uuid),public.member_invite_preview(text),public.claim_member_invite(text),public.finalize_member_invite(text,uuid,uuid)
  from public,anon,authenticated,service_role,saniflow_billing_worker;
grant execute on function public.organization_member_invites(),public.create_member_invite(uuid,text,jsonb),public.resend_member_invite(uuid,uuid,text),
  public.revoke_member_invite(uuid) to authenticated;
grant execute on function public.member_invite_preview(text),public.claim_member_invite(text),public.finalize_member_invite(text,uuid,uuid) to anon;
revoke all on function auth.provision_organization_invite(uuid,text,text,text,text,text) from public,anon,authenticated,service_role;
grant execute on function auth.provision_organization_invite(uuid,text,text,text,text,text) to bopra_auth;

-- A criação direta com senha definida pela gestão (20261003023000) sai de uso:
-- a API não chama mais as duas fases, e a sessão autenticada perde o acesso a
-- elas. Reservas antigas em member_requests continuam contando vaga até vencer.
revoke execute on function public.prepare_member_creation(uuid,jsonb),public.finalize_member_creation(uuid,uuid) from authenticated;
