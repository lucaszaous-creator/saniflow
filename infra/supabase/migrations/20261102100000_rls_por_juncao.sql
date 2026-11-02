-- Leitura de registros por junção com o escopo da sessão.
--
-- Antes, a view accessible_synced_records e as policies de synced_records e
-- record_versions chamavam, linha a linha, funções SECURITY DEFINER
-- (has_active_session, is_organization_manager, can_read_record e
-- record_parent_visible). No volume 1× (427 mil registros), a view levava 9,4 s
-- para os lotes da cozinha, com 330 mil chamadas.
--
-- Agora o conjunto de unidades que a sessão pode ler sai de UMA chamada por
-- consulta (session_read_scope), e o pai da resposta e da NC vem de um
-- semi-join (session_visible_children, também uma vez por consulta). As regras
-- não mudam:
-- * a sessão ativa continua obrigatória (session_read_scope e as funções de
--   filhos devolvem vazio sem ela; a policy saniflow_active_session continua);
-- * gestor (responsavelTecnica ou nutricionista) lê todas as unidades ativas
--   da organização ativa; equipe e cliente leem só as unidades atribuídas e
--   as entidades dos módulos efetivos;
-- * o corpo com custo só vai para gestor; os demais recebem body_without_costs;
-- * resposta e NC só aparecem com a visita viva e legível na mesma unidade;
-- * anexo continua exigindo can_read_evidence (poucos registros). O registro de
--   anexo nasce só em approve_evidence_upload, na unidade e com o id do
--   upload, e o sync recusa a entidade; a junção com a unidade só restringe;
-- * nenhum grant novo a anon nem às funções que já existiam: authenticated
--   executa só as funções novas de escopo e continua sem executar
--   module_for_entity e json_uuid.
begin;

-- Entidades que synced_records aceita, lidas do CHECK da própria tabela: uma
-- entidade nova entra aqui sozinha quando a migration dela amplia o CHECK.
create function app_private.record_entities() returns text[]
language sql stable set search_path='' as $$
  select coalesce(array_agg(distinct m[1] order by m[1]),array[]::text[])
  from pg_catalog.pg_constraint c
  cross join lateral pg_catalog.regexp_matches(pg_catalog.pg_get_constraintdef(c.oid),'''([a-z_]+)''','g') m
  where c.conrelid='public.synced_records'::regclass and c.conname='synced_records_entity_check';
$$;
revoke all on function app_private.record_entities() from public,anon,authenticated,service_role,saniflow_evidence_validator;

-- entities: as entidades que a sessão lê na unidade. É o
-- module_for_entity(entidade)=any(módulos efetivos) de can_read_record,
-- calculado aqui porque authenticated não executa module_for_entity. Gestor
-- lê todas. Em plpgsql para o plano ficar em cache na conexão (a função SQL
-- replanejava o corpo a cada consulta); a sessão é conferida uma vez.
create function app_private.session_read_scope()
returns table(organization_id uuid, unit_id uuid, manager boolean, entities text[])
language plpgsql stable security definer set search_path='' rows 30 as $$
#variable_conflict use_column
begin
  if not app_private.has_active_session() then return; end if;
  return query
  with scope as(
    select u.organization_id,u.id,om.role in('responsavelTecnica','nutricionista') as manager,
      app_private.effective_read_modules(um.modules) as modules
    from public.units u
    join public.organizations o on o.id=u.organization_id and o.status='active'
    join public.organization_memberships om on om.organization_id=u.organization_id
      and om.user_id=auth.uid() and om.status='active'
    left join public.unit_memberships um on um.organization_id=u.organization_id
      and um.unit_id=u.id and um.user_id=auth.uid() and um.active
    where u.active
      and(om.role in('responsavelTecnica','nutricionista')
        or(om.role in('equipeCozinha','cliente') and um.user_id is not null))
  ), entity as materialized(
    select e.name,app_private.module_for_entity(e.name) as module
    from unnest(app_private.record_entities()) e(name)
  )
  select s.organization_id,s.id,s.manager,
    coalesce((select array_agg(e.name order by e.name) from entity e
      where s.manager or e.module=any(s.modules)),array[]::text[])
  from scope s;
end $$;
comment on function app_private.session_read_scope() is
'Unidades que a sessão ativa pode ler, com o papel de gestor e as entidades legíveis. Use uma vez por consulta: em junção ou dentro de (select ...).';
revoke all on function app_private.session_read_scope() from public,anon,service_role,saniflow_evidence_validator;
grant execute on function app_private.session_read_scope() to authenticated;

-- Respostas e NCs (vivas ou excluídas) cuja visita está viva na mesma unidade e
-- é legível pela sessão: o record_parent_visible de cada linha, calculado uma
-- vez por consulta. A segunda função faz o mesmo para cada versão do
-- histórico, com o visitaId gravado naquela versão.
create function app_private.session_visible_children()
returns table(organization_id uuid, entity text, record_id uuid)
language plpgsql stable security definer set search_path='' rows 1000 as $$
#variable_conflict use_column
begin
  return query
  select c.organization_id,c.entity,c.record_id
  from app_private.session_read_scope() s
  join public.synced_records c on c.unit_id=s.unit_id and c.organization_id=s.organization_id
    and c.entity in('resposta_de_visita','nao_conformidade')
  where 'visita'=any(s.entities) and exists(select 1 from public.synced_records v
    where v.organization_id=c.organization_id and v.unit_id=c.unit_id and v.entity='visita'
      and v.record_id=app_private.json_uuid(c.body->'visitaId') and not v.is_deleted);
end $$;
revoke all on function app_private.session_visible_children() from public,anon,service_role,saniflow_evidence_validator;
grant execute on function app_private.session_visible_children() to authenticated;

create function app_private.session_visible_child_versions()
returns table(organization_id uuid, entity text, record_id uuid, version bigint)
language plpgsql stable security definer set search_path='' rows 1000 as $$
#variable_conflict use_column
begin
  return query
  select c.organization_id,c.entity,c.record_id,c.version
  from app_private.session_read_scope() s
  join public.record_versions c on c.unit_id=s.unit_id and c.organization_id=s.organization_id
    and c.entity in('resposta_de_visita','nao_conformidade')
  where 'visita'=any(s.entities) and exists(select 1 from public.synced_records v
    where v.organization_id=c.organization_id and v.unit_id=c.unit_id and v.entity='visita'
      and v.record_id=app_private.json_uuid(c.body->'visitaId') and not v.is_deleted);
end $$;
revoke all on function app_private.session_visible_child_versions() from public,anon,service_role,saniflow_evidence_validator;
grant execute on function app_private.session_visible_child_versions() to authenticated;

-- Policies. Só gestor lê as tabelas direto (os demais leem pela view): o
-- escopo de gestor na unidade equivale a is_organization_manager(org) and
-- can_read_record(unit, entity), porque (organization_id, unit_id) é chave
-- estrangeira para units.
drop policy synced_records_unit_read on public.synced_records;
create policy synced_records_unit_read on public.synced_records for select to authenticated
using((organization_id,unit_id) in(select s.organization_id,s.unit_id
  from app_private.session_read_scope() s where s.manager));
drop policy saniflow_record_parent_scope on public.synced_records;
create policy saniflow_record_parent_scope on public.synced_records as restrictive for select to authenticated
using(case when entity in('resposta_de_visita','nao_conformidade') then
    (organization_id,entity,record_id) in(select c.organization_id,c.entity,c.record_id
      from app_private.session_visible_children() c)
  when entity='anexo' then app_private.can_read_evidence(record_id)
  else true end);

drop policy record_versions_unit_read on public.record_versions;
create policy record_versions_unit_read on public.record_versions for select to authenticated
using((organization_id,unit_id) in(select s.organization_id,s.unit_id
  from app_private.session_read_scope() s where s.manager));
drop policy saniflow_version_parent_scope on public.record_versions;
create policy saniflow_version_parent_scope on public.record_versions as restrictive for select to authenticated
using(case when entity in('resposta_de_visita','nao_conformidade') then
    (organization_id,entity,record_id,version) in(select c.organization_id,c.entity,c.record_id,c.version
      from app_private.session_visible_child_versions() c)
  when entity='anexo' then app_private.can_read_evidence(record_id)
  else true end);

-- A view pertence ao dono das tabelas e não passa pela RLS: a regra está aqui.
create or replace view public.accessible_synced_records with(security_barrier=true) as
select r.organization_id,r.unit_id,r.entity,r.record_id,r.version,
  case when s.manager then r.body else r.body_without_costs end as body,
  r.is_deleted,r.last_change_id,r.updated_by,r.updated_at
from public.synced_records r
join app_private.session_read_scope() s on s.unit_id=r.unit_id and s.organization_id=r.organization_id
where case when r.entity='anexo' then app_private.can_read_evidence(r.record_id)
    else r.entity=any(s.entities) end
  and(r.entity not in('resposta_de_visita','nao_conformidade') or(r.organization_id,r.entity,r.record_id)
    in(select c.organization_id,c.entity,c.record_id from app_private.session_visible_children() c));

-- O snapshot já junta as unidades autorizadas uma vez; falta trocar o
-- record_parent_visible por linha pelo semi-join (a resposta e a NC já passaram
-- pelo módulo visitas na mesma unidade, que é o can_read_record da visita).
create or replace function app_private.portal_snapshot_json_inner() returns json
language sql stable security definer set search_path='' set jit=off as $$
  with authorized_units as materialized (
    select u.id,om.role in('responsavelTecnica','nutricionista') as manager,
      app_private.effective_read_modules(um.modules) as modules
    from public.units u
    join public.organizations o on o.id=u.organization_id and o.status='active'
    join public.organization_memberships om on om.organization_id=u.organization_id
      and om.user_id=auth.uid() and om.status='active'
    left join public.unit_memberships um on um.organization_id=u.organization_id
      and um.unit_id=u.id and um.user_id=auth.uid() and um.active
    where app_private.has_active_session() and u.active
      and(om.role in('responsavelTecnica','nutricionista')
        or(om.role in('equipeCozinha','cliente') and um.user_id is not null))
  ), visible_records as materialized(
    select r.entity,r.record_id,r.organization_id,r.unit_id,r.version,
      case when scope.manager then r.body_wire else r.body_without_costs_wire end as body,r.updated_at,
      case when r.entity='lote' then case when scope.manager then r.body else r.body_without_costs end end as lot_body
    from public.synced_records r join authorized_units scope on scope.id=r.unit_id
    where not r.is_deleted and(scope.manager or(case when r.entity='anexo' then 'visitas'
      else app_private.module_for_entity(r.entity) end)=any(scope.modules))
      and case when r.entity='anexo' then app_private.can_read_evidence(r.record_id)
        when r.entity in('resposta_de_visita','nao_conformidade') then exists(
          select 1 from public.synced_records v
          where v.organization_id=r.organization_id and v.unit_id=r.unit_id and v.entity='visita'
            and v.record_id=app_private.json_uuid(r.body->'visitaId') and not v.is_deleted)
        else true end
  ), grouped as(
    select r.entity,json_agg(case when r.entity='lote' then json_build_object('id',r.record_id,'unidadeId',r.unit_id,'versao',r.version,
      'corpo',r.body,'atualizadoEm',r.updated_at,'timeZone',app_private.lot_snapshot_zone(r.organization_id,r.unit_id,r.lot_body),
      'registradoEmMillis',case when r.lot_body->>'criadoEmMillis' is null then
        app_private.lot_record_registered_at(r.organization_id,r.unit_id,r.record_id) else null end)
      else json_build_object('id',r.record_id,'unidadeId',r.unit_id,'versao',r.version,
      'corpo',r.body,'atualizadoEm',r.updated_at) end order by r.updated_at desc,r.record_id) as items
    from visible_records r group by r.entity
  ) select json_build_object('geradoEm',statement_timestamp(),'registros',
      coalesce((select json_object_agg(entity,items) from grouped),'{}'::json));
$$;

commit;
