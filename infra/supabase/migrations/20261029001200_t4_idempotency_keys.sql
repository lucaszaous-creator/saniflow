-- Teste 4 (rodada de testes de 28/10/2026): `Idempotency-Key` em
-- POST /v1/portal/assinatura/checkout e POST /v1/portal/assinatura/portal.
--
-- A API grava a chave (UUID v4 do cliente) antes de chamar a Stripe e, na
-- repetição, devolve a mesma resposta; a mesma chave com outro corpo é
-- recusada (422). Chave única por (organização, rota, chave); a organização vem
-- da sessão verificada, nunca do corpo, e nenhuma coluna guarda dado pessoal.
-- Linhas com mais de 24 h são apagadas e a chave volta a valer como nova.
-- Por baixo, a intenção de checkout por organização continua valendo.
--
-- O acesso é só pelo RPC dedicado de cobrança. O núcleo `billing_worker_core`
-- é renomeado e embrulhado (as duas versões de `billing_worker`, a desta pasta
-- e a de infra/postgres/platform.sql, delegam a ele as ações que não tratam),
-- então o worker continua sem permissão de tabela e sem outra função.
begin;
create table app_private.idempotency_keys(
  organization_id uuid not null references public.organizations(id) on delete cascade,
  route text not null check (route in ('checkout','portal')),
  idempotency_key uuid not null,
  request_hash text not null check (request_hash ~ '^[0-9a-f]{64}$'),
  response jsonb check (response is null or jsonb_typeof(response)='object'),
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  primary key (organization_id, route, idempotency_key)
);
create index idempotency_keys_created_idx on app_private.idempotency_keys(created_at);
alter table app_private.idempotency_keys enable row level security;
revoke all on app_private.idempotency_keys
  from public,anon,authenticated,service_role,saniflow_billing_worker,
    saniflow_document_validator,saniflow_evidence_validator;

alter function app_private.billing_worker_core(text,jsonb) rename to billing_core_antes_idempotency_key;
revoke all on function app_private.billing_core_antes_idempotency_key(text,jsonb)
  from public,anon,authenticated,service_role,saniflow_billing_worker,
    saniflow_document_validator,saniflow_evidence_validator;

create function app_private.billing_worker_core(p_action text,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  v_org uuid; v_route text; v_key uuid; v_hash text; v_row app_private.idempotency_keys;
begin
  if p_action not in ('idempotency_begin','idempotency_finish','idempotency_release') then
    return app_private.billing_core_antes_idempotency_key(p_action,p_data);
  end if;
  if p_data is null or jsonb_typeof(p_data)<>'object' or pg_column_size(p_data)>16384
     or coalesce(p_data->>'route','') not in ('checkout','portal')
     or coalesce(p_data->>'key','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
     or coalesce(p_data->>'hash','') !~ '^[0-9a-f]{64}$'
     or coalesce(p_data->>'organization','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception using errcode='22023',message='invalid idempotency input';
  end if;
  v_org:=(p_data->>'organization')::uuid; v_route:=p_data->>'route';
  v_key:=(p_data->>'key')::uuid; v_hash:=p_data->>'hash';

  if p_action='idempotency_begin' then
    if not exists(select 1 from public.organizations where id=v_org and status='active') then
      raise exception using errcode='42501',message='organization inactive';
    end if;
    -- Limpeza depois de 24 h: a chave antiga deixa de existir.
    delete from app_private.idempotency_keys where created_at<now()-interval '24 hours';
    insert into app_private.idempotency_keys(organization_id,route,idempotency_key,request_hash,locked_until)
      values(v_org,v_route,v_key,v_hash,now()+interval '60 seconds')
      on conflict do nothing returning * into v_row;
    if found then return jsonb_build_object('estado','novo'); end if;
    select * into v_row from app_private.idempotency_keys
      where organization_id=v_org and route=v_route and idempotency_key=v_key for update;
    if not found then
      -- Liberada entre o insert e a leitura: o chamador tenta de novo.
      return jsonb_build_object('estado','em_andamento');
    end if;
    if v_row.request_hash<>v_hash then return jsonb_build_object('estado','divergente'); end if;
    if v_row.response is not null then return jsonb_build_object('estado','concluido','resposta',v_row.response); end if;
    if v_row.locked_until>now() then return jsonb_build_object('estado','em_andamento'); end if;
    -- Processo anterior parou sem concluir nem liberar: retoma a mesma chave.
    update app_private.idempotency_keys set locked_until=now()+interval '60 seconds'
      where organization_id=v_org and route=v_route and idempotency_key=v_key;
    return jsonb_build_object('estado','novo');
  end if;

  if p_action='idempotency_finish' then
    if jsonb_typeof(p_data->'response') is distinct from 'object' then
      raise exception using errcode='22023',message='invalid idempotency response';
    end if;
    update app_private.idempotency_keys
      set response=p_data->'response',completed_at=now(),locked_until=null
      where organization_id=v_org and route=v_route and idempotency_key=v_key
        and request_hash=v_hash and response is null;
    return jsonb_build_object('gravado',found);
  end if;

  -- idempotency_release: a tentativa falhou antes de ter resposta; a próxima
  -- repetição com a mesma chave executa de novo (por baixo, a intenção de
  -- checkout e as chaves da Stripe evitam efeito duplicado).
  delete from app_private.idempotency_keys
    where organization_id=v_org and route=v_route and idempotency_key=v_key
      and request_hash=v_hash and response is null;
  return jsonb_build_object('liberado',found);
end $$;
revoke all on function app_private.billing_worker_core(text,jsonb)
  from public,anon,authenticated,service_role,saniflow_billing_worker,
    saniflow_document_validator,saniflow_evidence_validator;
comment on table app_private.idempotency_keys is
  'Idempotency-Key do checkout e do portal de cobrança: (organização, rota, chave) única, resposta guardada, limpeza depois de 24 h. Sem dado pessoal.';
commit;
