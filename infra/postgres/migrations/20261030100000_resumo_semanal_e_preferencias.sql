-- Resumo semanal por e-mail e preferências de aviso por pessoa.
--
-- O resumo semanal sai às segundas, a partir das 7h de Brasília, com a semana
-- anterior (segunda a domingo): visitas encerradas e nota média, não
-- conformidades, leituras fora da faixa, descartes e as unidades que pedem
-- atenção. Como os outros avisos, a função marca o envio em notification_log no
-- mesmo commit, para o resumo nunca sair duas vezes.
--
-- Cada responsável técnica ou nutricionista escolhe o que recebe. Sem linha de
-- preferência vale tudo ligado: quem nunca abriu a tela continua recebendo o
-- que já recebia.
create table if not exists app_private.notification_preferences(
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null,
  temperatura boolean not null default true,
  validades boolean not null default true,
  semanal boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);
alter table app_private.notification_preferences enable row level security;
alter table app_private.notification_preferences force row level security;
revoke all on app_private.notification_preferences from public;

alter table app_private.notification_log drop constraint if exists notification_log_kind_check;
alter table app_private.notification_log add constraint notification_log_kind_check
  check (kind in ('temperatura','validades','semanal'));

create or replace function app_private.notification_recipients(p_organization uuid, p_kind text)
returns text[] language sql stable security definer set search_path='' as $$
  select coalesce(array_agg(distinct p.email order by p.email),'{}')
    from public.organization_memberships m
    join public.profiles p on p.id=m.user_id
    left join app_private.notification_preferences f on f.organization_id=m.organization_id and f.user_id=m.user_id
   where m.organization_id=p_organization and m.status='active'
     and m.role in ('responsavelTecnica','nutricionista') and p.email is not null and p.email<>''
     and case p_kind when 'temperatura' then coalesce(f.temperatura,true)
                     when 'validades' then coalesce(f.validades,true)
                     when 'semanal' then coalesce(f.semanal,true)
                     else false end;
$$;
revoke all on function app_private.notification_recipients(uuid,text) from public;

-- Os dois avisos que já existiam passam a respeitar a preferência. O corpo é o
-- mesmo de 20261028010000; só a lista de destinatários mudou.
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
         app_private.notification_recipients(n.organization_id,'temperatura')
    from novos n
    join marcados k on k.organization_id=n.organization_id and k.ref=n.record_id::text
    join public.units u on u.id=n.unit_id;
end $$;
revoke all on function app_private.claim_temperature_alerts(integer) from public;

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
  select c.organization_id, c.lotes, app_private.notification_recipients(c.organization_id,'validades')
    from candidatos c join marcados k on k.organization_id=c.organization_id;
end $$;
revoke all on function app_private.claim_daily_expiry_digest(date) from public;

-- Data local (Brasília) de um instante em milissegundos guardado no corpo.
create or replace function app_private.local_day_of_millis(p_body jsonb, p_key text)
returns date language sql immutable set search_path='' as $$
  select case when jsonb_typeof(p_body->p_key)='number'
              then (to_timestamp((p_body->>p_key)::numeric/1000) at time zone 'America/Sao_Paulo')::date end;
$$;
revoke all on function app_private.local_day_of_millis(jsonb,text) from public;

-- Números da semana que começa em p_week_start (segunda) e termina no domingo.
-- Serve ao envio e à prévia do portal, que mostram exatamente a mesma coisa.
create or replace function app_private.weekly_digest_data(p_organization uuid, p_week_start date)
returns jsonb language sql stable security definer set search_path='' as $$
  with semana as (select p_week_start as de, p_week_start+6 as ate),
  unidades as (
    select u.id, u.name from public.units u where u.organization_id=p_organization and u.active
  ),
  registros as (
    select r.entity, r.unit_id, r.body from public.synced_records r
     where r.organization_id=p_organization and not r.is_deleted
       and r.entity in ('visita','nao_conformidade','medicao','lote','equipamento')
       and r.unit_id in (select id from unidades)
  ),
  visitas as (
    select unit_id, (body->>'score')::numeric as nota from registros, semana
     where entity='visita' and app_private.local_day_of_millis(body,'encerradaEmMillis') between semana.de and semana.ate
  ),
  ncs as (
    select unit_id,
           app_private.local_day_of_millis(body,'abertaEmMillis') between semana.de and semana.ate as aberta_na_semana,
           coalesce((body->>'fechada')::boolean,false)
             and app_private.local_day_of_millis(body,'fechadaEmMillis') between semana.de and semana.ate as concluida_na_semana,
           not coalesce((body->>'fechada')::boolean,false)
             and body->>'prazoIso' ~ '^\d{4}-\d{2}-\d{2}' and left(body->>'prazoIso',10)::date <= semana.ate as atrasada
      from registros, semana where entity='nao_conformidade'
  ),
  leituras as (
    select unit_id,
           (jsonb_typeof(body->'minimo')='number' and (body->>'leitura')::numeric < (body->>'minimo')::numeric)
        or (jsonb_typeof(body->'maximo')='number' and (body->>'leitura')::numeric > (body->>'maximo')::numeric) as fora,
           body ? 'acaoCorretiva' as com_acao
      from registros, semana
     where entity='medicao' and jsonb_typeof(body->'leitura')='number'
       and app_private.local_day_of_millis(body,'emMillis') between semana.de and semana.ate
  ),
  descartes as (
    select unit_id from registros, semana
     where entity='lote' and coalesce(body->>'baixaMotivo','') like 'DESCARTE%'
       and app_private.local_day_of_millis(body,'baixaEmMillis') between semana.de and semana.ate
  ),
  por_unidade as (
    select u.name as nome,
           (select count(*) from visitas v where v.unit_id=u.id) as visitas,
           (select round(avg(v.nota)) from visitas v where v.unit_id=u.id and v.nota is not null) as media,
           (select count(*) from ncs n where n.unit_id=u.id and n.atrasada) as atrasadas,
           (select count(*) from leituras l where l.unit_id=u.id and l.fora and not l.com_acao) as sem_acao,
           (select count(*) from leituras l where l.unit_id=u.id) as leituras,
           exists (select 1 from registros e where e.entity='equipamento' and e.unit_id=u.id) as tem_equipamento,
           (select count(*) from descartes d where d.unit_id=u.id) as descartes
      from unidades u
  )
  select jsonb_build_object(
    'de', (select de from semana), 'ate', (select ate from semana),
    'visitas', jsonb_build_object('encerradas', (select count(*) from visitas),
                                  'media', (select round(avg(nota)) from visitas where nota is not null)),
    'naoConformidades', jsonb_build_object('abertas', (select count(*) from ncs where aberta_na_semana),
                                           'concluidas', (select count(*) from ncs where concluida_na_semana),
                                           'atrasadas', (select count(*) from ncs where atrasada)),
    'temperaturas', jsonb_build_object('leituras', (select count(*) from leituras),
                                       'foraDaFaixa', (select count(*) from leituras where fora),
                                       'semAcao', (select count(*) from leituras where fora and not com_acao)),
    'descartes', (select count(*) from descartes),
    -- Só entram as unidades com algo a resolver, da mais urgente para a menos.
    'atencao', coalesce((
      select jsonb_agg(jsonb_build_object('unidade', nome, 'motivos', motivos) order by peso desc, nome)
        from (
          select nome,
                 array_remove(array[
                   case when atrasadas>0 then atrasadas||case when atrasadas=1 then ' não conformidade atrasada' else ' não conformidades atrasadas' end end,
                   case when sem_acao>0 then sem_acao||case when sem_acao=1 then ' leitura fora da faixa sem ação' else ' leituras fora da faixa sem ação' end end,
                   case when tem_equipamento and leituras=0 then 'nenhuma leitura de temperatura na semana' end,
                   case when media is not null and media<70 then 'nota média de '||media||'%' end
                 ], null) as motivos,
                 atrasadas*3 + sem_acao*2 + case when tem_equipamento and leituras=0 then 2 else 0 end
                   + case when media is not null and media<70 then 1 else 0 end as peso
            from por_unidade
        ) a where cardinality(motivos)>0), '[]'::jsonb)
  );
$$;
revoke all on function app_private.weekly_digest_data(uuid,date) from public;

-- Um resumo por organização e por semana. Semana sem nada registrado e sem
-- pendência não vira e-mail: resumo vazio ensina a ignorar o próximo.
create or replace function app_private.claim_weekly_digest(p_week_start date)
returns table(organization_id uuid, organizacao text, resumo jsonb, destinatarios text[])
language plpgsql volatile security definer set search_path='' as $$
#variable_conflict use_column
begin
  return query
  with candidatos as (
    select o.id as organization_id, o.name as organizacao, app_private.weekly_digest_data(o.id, p_week_start) as resumo
      from public.organizations o
     where exists (select 1 from public.units u where u.organization_id=o.id and u.active)
       and not exists (select 1 from app_private.notification_log l
                        where l.kind='semanal' and l.organization_id=o.id and l.ref=p_week_start::text)
  ), relevantes as (
    select * from candidatos c
     where (c.resumo->'visitas'->>'encerradas')::int > 0 or (c.resumo->'temperaturas'->>'leituras')::int > 0
        or (c.resumo->'naoConformidades'->>'abertas')::int > 0 or (c.resumo->'naoConformidades'->>'atrasadas')::int > 0
        or (c.resumo->>'descartes')::int > 0
  ), marcados as (
    insert into app_private.notification_log(kind,organization_id,ref)
    select 'semanal', r.organization_id, p_week_start::text from relevantes r
    on conflict do nothing
    returning organization_id
  )
  select r.organization_id, r.organizacao, r.resumo, app_private.notification_recipients(r.organization_id,'semanal')
    from relevantes r join marcados k on k.organization_id=r.organization_id;
end $$;
revoke all on function app_private.claim_weekly_digest(date) from public;

grant execute on function app_private.claim_weekly_digest(date) to bopra_auth;

-- Preferências da própria pessoa, lidas e gravadas pelo portal.
create or replace function public.my_notification_preferences(p_organization_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v record;
begin
  if not app_private.has_active_session() or not app_private.is_organization_member(p_organization_id) then
    raise exception 'forbidden' using errcode='42501';
  end if;
  select f.temperatura, f.validades, f.semanal into v
    from app_private.notification_preferences f where f.organization_id=p_organization_id and f.user_id=auth.uid();
  return jsonb_build_object('temperatura', coalesce(v.temperatura,true), 'validades', coalesce(v.validades,true),
    'semanal', coalesce(v.semanal,true),
    'recebe', exists (select 1 from public.organization_memberships m where m.organization_id=p_organization_id
      and m.user_id=auth.uid() and m.status='active' and m.role in ('responsavelTecnica','nutricionista')));
end $$;

create or replace function public.save_my_notification_preferences(p_organization_id uuid, p_body jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
  if not app_private.has_active_session() or not app_private.is_organization_member(p_organization_id) then
    raise exception 'forbidden' using errcode='42501';
  end if;
  if jsonb_typeof(p_body)<>'object'
     or jsonb_typeof(p_body->'temperatura')<>'boolean' or jsonb_typeof(p_body->'validades')<>'boolean'
     or jsonb_typeof(p_body->'semanal')<>'boolean' then
    raise exception 'invalid' using errcode='22023';
  end if;
  insert into app_private.notification_preferences(organization_id,user_id,temperatura,validades,semanal)
  values (p_organization_id, auth.uid(), (p_body->>'temperatura')::boolean, (p_body->>'validades')::boolean, (p_body->>'semanal')::boolean)
  on conflict (organization_id,user_id) do update set temperatura=excluded.temperatura, validades=excluded.validades,
    semanal=excluded.semanal, updated_at=now();
  return public.my_notification_preferences(p_organization_id);
end $$;

-- Prévia do próximo resumo (a semana passada), para quem gerencia a organização.
create or replace function public.weekly_digest_preview(p_organization_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_semana date := (date_trunc('week', (now() at time zone 'America/Sao_Paulo'))::date) - 7;
begin
  if not app_private.has_active_session() or not app_private.is_organization_manager(p_organization_id) then
    raise exception 'forbidden' using errcode='42501';
  end if;
  return app_private.weekly_digest_data(p_organization_id, v_semana);
end $$;

revoke all on function public.my_notification_preferences(uuid), public.save_my_notification_preferences(uuid,jsonb),
  public.weekly_digest_preview(uuid) from public, anon;
grant execute on function public.my_notification_preferences(uuid), public.save_my_notification_preferences(uuid,jsonb),
  public.weekly_digest_preview(uuid) to authenticated;
