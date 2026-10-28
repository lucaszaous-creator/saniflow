-- Notificações por e-mail: alerta de temperatura fora da faixa (na hora) e
-- resumo diário de validades. As funções escolhem os destinatários
-- (responsáveis técnicas e nutricionistas ativas da organização) e registram
-- o envio no mesmo commit, para um alerta nunca sair duas vezes. Quem chama é
-- a role bopra_auth, a mesma que alimenta a fila de e-mails.
create table if not exists app_private.notification_log(
  kind text not null check (kind in ('temperatura','validades')),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  ref text not null,
  sent_at timestamptz not null default now(),
  primary key (kind, organization_id, ref)
);
revoke all on app_private.notification_log from public;
create index if not exists notification_log_sent_idx on app_private.notification_log(sent_at);

create or replace function app_private.notification_recipients(p_organization uuid)
returns text[] language sql stable security definer set search_path='' as $$
  select coalesce(array_agg(distinct p.email order by p.email),'{}')
    from public.organization_memberships m
    join public.profiles p on p.id=m.user_id
   where m.organization_id=p_organization and m.status='active'
     and m.role in ('responsavelTecnica','nutricionista') and p.email is not null and p.email<>'';
$$;
revoke all on function app_private.notification_recipients(uuid) from public;

create or replace function app_private.claim_temperature_alerts(p_limit integer default 50)
returns table(organization_id uuid, record_id uuid, unidade text, equipamento text, leitura numeric,
  minimo numeric, maximo numeric, em timestamptz, autor text, destinatarios text[])
language plpgsql volatile security definer set search_path='' as $$
#variable_conflict use_column
begin
  return query
  with novos as (
    select r.organization_id, r.record_id, r.unit_id, r.body, r.updated_at
      from public.synced_records r
     where r.entity='medicao' and not r.is_deleted
       and r.updated_at > now()-interval '6 hours'
       and jsonb_typeof(r.body->'leitura')='number'
       and not (r.body ? 'acaoCorretiva')
       and ((jsonb_typeof(r.body->'minimo')='number' and (r.body->>'leitura')::numeric < (r.body->>'minimo')::numeric)
         or (jsonb_typeof(r.body->'maximo')='number' and (r.body->>'leitura')::numeric > (r.body->>'maximo')::numeric))
       and not exists (select 1 from app_private.notification_log l
                        where l.kind='temperatura' and l.organization_id=r.organization_id and l.ref=r.record_id::text)
     order by r.updated_at
     limit greatest(1,least(p_limit,200))
  ), marcados as (
    insert into app_private.notification_log(kind,organization_id,ref)
    select 'temperatura', n.organization_id, n.record_id::text from novos n
    on conflict do nothing
    returning organization_id, ref
  )
  select n.organization_id, n.record_id, u.name, coalesce(nullif(n.body->>'nomeDoEquipamento',''),'Equipamento'),
         (n.body->>'leitura')::numeric, (n.body->>'minimo')::numeric, (n.body->>'maximo')::numeric,
         case when jsonb_typeof(n.body->'emMillis')='number' then to_timestamp((n.body->>'emMillis')::numeric/1000) else n.updated_at end,
         nullif(n.body->>'autorNome',''),
         app_private.notification_recipients(n.organization_id)
    from novos n
    join marcados k on k.organization_id=n.organization_id and k.ref=n.record_id::text
    join public.units u on u.id=n.unit_id;
end $$;
revoke all on function app_private.claim_temperature_alerts(integer) from public;

-- Um resumo por organização e por dia: lotes ativos (sem baixa) que vencem até
-- amanhã ou já venceram nos últimos 7 dias.
create or replace function app_private.claim_daily_expiry_digest(p_day date)
returns table(organization_id uuid, lotes jsonb, destinatarios text[])
language plpgsql volatile security definer set search_path='' as $$
#variable_conflict use_column
begin
  return query
  with candidatos as (
    select r.organization_id,
           jsonb_agg(jsonb_build_object('produto',coalesce(r.body->>'nomeDoProduto','Produto'),'codigo',coalesce(r.body->>'codigo',''),
             'unidade',u.name,'vence',r.body->>'venceEmIso') order by r.body->>'venceEmIso', r.body->>'nomeDoProduto') as lotes
      from public.synced_records r
      join public.units u on u.id=r.unit_id and u.active
     where r.entity='lote' and not r.is_deleted
       and r.body->>'venceEmIso' ~ '^\d{4}-\d{2}-\d{2}'
       and left(r.body->>'venceEmIso',10)::date between p_day-7 and p_day+1
       and not (r.body ? 'baixaEmMillis') and coalesce(r.body->>'baixaMotivo','')=''
       and not exists (select 1 from app_private.notification_log l
                        where l.kind='validades' and l.organization_id=r.organization_id and l.ref=p_day::text)
     group by r.organization_id
  ), marcados as (
    insert into app_private.notification_log(kind,organization_id,ref)
    select 'validades', c.organization_id, p_day::text from candidatos c
    on conflict do nothing
    returning organization_id
  )
  select c.organization_id, c.lotes, app_private.notification_recipients(c.organization_id)
    from candidatos c join marcados k on k.organization_id=c.organization_id;
end $$;
revoke all on function app_private.claim_daily_expiry_digest(date) from public;

grant usage on schema app_private to bopra_auth;
grant execute on function app_private.claim_temperature_alerts(integer), app_private.claim_daily_expiry_digest(date) to bopra_auth;
