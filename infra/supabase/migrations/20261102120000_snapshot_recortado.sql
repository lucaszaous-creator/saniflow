-- Snapshot do portal recortado (relatório de desempenho de 02/11, tarefa 2).
--
-- portal_snapshot_json continua igual: o app (Android e iOS) e as rotas antigas
-- leem tudo, como sempre. O portal passa a pedir:
-- * janela (?dias=N): medição, movimento de lote, resposta de visita e lote
--   baixado só com updated_at dentro da janela; o lote aberto, os cadastros, as
--   visitas, as NCs, os compromissos e o resto vêm sempre. A resposta também vem
--   quando a visita dela está na janela ou aberta (o roteiro fica inteiro);
-- * delta (?desde=ISO): só o que mudou depois do instante, inclusive as
--   exclusões (lápides), mais os cadastros inteiros (produto, ficha, insumo,
--   equipamento e local) e a visita inteira de qualquer resposta alterada;
-- * histórico paginado (GET /v1/portal/registros): uma entidade por vez, por
--   período da data do fato (record_event_at), em ordem decrescente com cursor.
-- As regras de leitura são as do snapshot: sessão ativa, escopo por unidade e
-- módulo (o mesmo CTE de portal_snapshot_json_inner), corpo sem custo para quem não é
-- gestor e resposta e NC só com a visita viva na mesma unidade (semi-join).
-- Nada fica em cache entre pedidos.
begin;

-- Data do fato de um registro: emMillis para medição e movimento (quando é um
-- número de até 15 dígitos; nunca quebra por corpo estranho) e updated_at para
-- o resto. IMMUTABLE para servir de índice.
create function app_private.record_event_at(p_entity text,p_body jsonb,p_updated_at timestamptz)
returns timestamptz language sql immutable parallel safe set search_path='' as $$
  select case when p_entity in('medicao','movimento_de_lote') and p_body->>'emMillis' ~ '^[0-9]{1,15}$'
    then pg_catalog.to_timestamp((p_body->>'emMillis')::bigint/1000.0) else p_updated_at end;
$$;
-- Função pura, sem dado: fica executável por todos (a expressão do índice roda
-- para qualquer papel que grave em synced_records).

create index synced_records_org_entity_event_idx on public.synced_records
  (organization_id,entity,app_private.record_event_at(entity,body,updated_at) desc,record_id desc) where not is_deleted;

create function app_private.portal_snapshot_window_json_inner(p_janela timestamptz,p_desde timestamptz) returns json
language sql stable security definer set search_path='' set jit=off as $$
  with scope as materialized (
    select u.organization_id,u.id as unit_id,om.role in('responsavelTecnica','nutricionista') as manager,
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
  ), readable as materialized (
    select r.organization_id,r.unit_id,r.entity,r.record_id,r.is_deleted,r.updated_at,s.manager
    from public.synced_records r join scope s on s.unit_id=r.unit_id and s.organization_id=r.organization_id
    where (s.manager or(case when r.entity='anexo' then 'visitas' else app_private.module_for_entity(r.entity) end)=any(s.modules))
  ), changed_answer_visits as materialized (
    -- Delta: visitas com resposta alterada vêm inteiras.
    select distinct a.organization_id,a.unit_id,app_private.json_uuid(r.body->'visitaId') as record_id
    from readable a join public.synced_records r using(organization_id,entity,record_id)
    where p_desde is not null and a.entity='resposta_de_visita' and a.updated_at>p_desde and not a.is_deleted
  ), focus_visits as materialized (
    -- Visitas cujas respostas vêm todas: na janela ou abertas; no delta, as alteradas.
    select v.organization_id,v.unit_id,v.record_id
    from readable v join public.synced_records r using(organization_id,entity,record_id)
    where v.entity='visita' and not v.is_deleted and(
      (p_desde is null and p_janela is not null and(v.updated_at>=p_janela or r.body->>'encerradaEmMillis' is null))
      or(p_desde is not null and(v.updated_at>p_desde or exists(select 1 from changed_answer_visits c
        where c.organization_id=v.organization_id and c.unit_id=v.unit_id and c.record_id=v.record_id))))
  ), picked as materialized (
    select a.organization_id,a.entity,a.record_id,a.manager,a.is_deleted from readable a
    where case when p_desde is not null then a.updated_at>p_desde
        or(not a.is_deleted and a.entity in('produto','ficha_tecnica','insumo','equipamento','local'))
        or(not a.is_deleted and a.entity='visita' and exists(select 1 from changed_answer_visits c
          where c.organization_id=a.organization_id and c.unit_id=a.unit_id and c.record_id=a.record_id))
      else not a.is_deleted and(p_janela is null
        or a.entity not in('medicao','movimento_de_lote','resposta_de_visita','lote')
        or a.updated_at>=p_janela) end
    union
    select a.organization_id,a.entity,a.record_id,a.manager,a.is_deleted
    from readable a join public.synced_records r using(organization_id,entity,record_id)
    where p_desde is null and p_janela is not null and not a.is_deleted and a.updated_at<p_janela and(
      (a.entity='lote' and r.body->>'baixaEmMillis' is null)
      or(a.entity='resposta_de_visita' and exists(select 1 from focus_visits f where f.organization_id=a.organization_id
        and f.unit_id=a.unit_id and f.record_id=app_private.json_uuid(r.body->'visitaId'))))
    union
    select a.organization_id,a.entity,a.record_id,a.manager,a.is_deleted
    from readable a join public.synced_records r using(organization_id,entity,record_id)
    where p_desde is not null and not a.is_deleted and a.entity='resposta_de_visita' and exists(select 1 from changed_answer_visits c
      where c.organization_id=a.organization_id and c.unit_id=a.unit_id and c.record_id=app_private.json_uuid(r.body->'visitaId'))
  ), visible_records as materialized (
    select r.entity,r.record_id,r.organization_id,r.unit_id,r.version,
      case when p.manager then r.body_wire else r.body_without_costs_wire end as body,r.updated_at,
      case when r.entity='lote' then case when p.manager then r.body else r.body_without_costs end end as lot_body
    from picked p join public.synced_records r using(organization_id,entity,record_id)
    where not p.is_deleted
      and case when r.entity='anexo' then app_private.can_read_evidence(r.record_id)
        when r.entity in('resposta_de_visita','nao_conformidade') then exists(
          select 1 from public.synced_records v
          where v.organization_id=r.organization_id and v.unit_id=r.unit_id and v.entity='visita'
            and v.record_id=app_private.json_uuid(r.body->'visitaId') and not v.is_deleted)
        else true end
  ), grouped as (
    select r.entity,json_agg(case when r.entity='lote' then json_build_object('id',r.record_id,'unidadeId',r.unit_id,'versao',r.version,
      'corpo',r.body,'atualizadoEm',r.updated_at,'timeZone',app_private.lot_snapshot_zone(r.organization_id,r.unit_id,r.lot_body),
      'registradoEmMillis',case when r.lot_body->>'criadoEmMillis' is null then
        app_private.lot_record_registered_at(r.organization_id,r.unit_id,r.record_id) else null end)
      else json_build_object('id',r.record_id,'unidadeId',r.unit_id,'versao',r.version,
      'corpo',r.body,'atualizadoEm',r.updated_at) end order by r.updated_at desc,r.record_id) as items
    from visible_records r group by r.entity
  ) select json_build_object('geradoEm',statement_timestamp(),
      'registros',coalesce((select json_object_agg(entity,items) from grouped),'{}'::json),
      'excluidos',coalesce((select json_agg(json_build_object('entidade',r.entity,'id',r.record_id,'unidadeId',r.unit_id,
          'versao',r.version,'atualizadoEm',r.updated_at,'excluido',true) order by r.updated_at,r.record_id)
        from picked p join public.synced_records r using(organization_id,entity,record_id) where p.is_deleted),'[]'::json));
$$;
revoke all on function app_private.portal_snapshot_window_json_inner(timestamptz,timestamptz) from public,anon,authenticated,service_role,
  saniflow_document_validator,saniflow_evidence_validator,saniflow_billing_worker;

create function public.portal_snapshot_window_json(p_janela timestamptz,p_desde timestamptz) returns json
language plpgsql stable security definer set search_path='' set jit=off as $$
begin
  if not app_private.has_active_session() then
    raise exception using errcode='28000',message='active session required';
  end if;
  if (p_janela is null)=(p_desde is null) or p_janela<statement_timestamp()-interval '401 days' or p_desde>statement_timestamp() then
    raise exception using errcode='22023',message='PARAMETROS_INVALIDOS';
  end if;
  return app_private.portal_snapshot_window_json_inner(p_janela,p_desde);
end $$;
revoke all on function public.portal_snapshot_window_json(timestamptz,timestamptz) from public,anon,authenticated,service_role,
  saniflow_document_validator,saniflow_evidence_validator,saniflow_billing_worker;
grant execute on function public.portal_snapshot_window_json(timestamptz,timestamptz) to authenticated;
comment on function public.portal_snapshot_window_json(timestamptz,timestamptz) is
'Snapshot do portal recortado: janela (p_janela) ou delta com lápides (p_desde). Mesmo formato e mesma autorização de portal_snapshot_json.';

-- Uma página do histórico: até p_limit linhas (e uma a mais para saber se há
-- próxima) de uma entidade da janela, por período da data do fato.
create function public.portal_records_page_json(p_organization_id uuid,p_entity text,p_de timestamptz,p_ate timestamptz,
  p_unit_id uuid,p_visit_id uuid,p_limit integer,p_cursor_em timestamptz,p_cursor_id uuid) returns json
language plpgsql stable security definer set search_path='' set jit=off as $$
declare out json;
begin
  if not app_private.has_active_session() then
    raise exception using errcode='28000',message='active session required';
  end if;
  if p_organization_id is null or p_entity is null or p_entity not in('medicao','resposta_de_visita','lote','movimento_de_lote')
    or p_limit is null or p_limit not between 1 and 500 or p_de is null or p_ate is null or p_ate<=p_de or p_ate-p_de>interval '401 days'
    or (p_cursor_em is null)<>(p_cursor_id is null) or (p_visit_id is not null and p_entity<>'resposta_de_visita') then
    raise exception using errcode='22023',message='PARAMETROS_INVALIDOS';
  end if;
  with all_scope as materialized (
    select u.organization_id,u.id as unit_id,om.role in('responsavelTecnica','nutricionista') as manager,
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
  ), scope as materialized (
    select s.unit_id,s.manager,s.modules from all_scope s
    where s.organization_id=p_organization_id and(p_unit_id is null or s.unit_id=p_unit_id)
      and(s.manager or app_private.module_for_entity(p_entity)=any(s.modules))
  ), page as (
    select r.record_id,r.unit_id,r.version,r.updated_at,r.organization_id,
      case when s.manager then r.body_wire else r.body_without_costs_wire end as body,
      case when r.entity='lote' then case when s.manager then r.body else r.body_without_costs end end as lot_body,
      app_private.record_event_at(r.entity,r.body,r.updated_at) as em
    from public.synced_records r join scope s on s.unit_id=r.unit_id
    where r.organization_id=p_organization_id and r.entity=p_entity and not r.is_deleted
      and app_private.record_event_at(r.entity,r.body,r.updated_at)>=p_de
      and app_private.record_event_at(r.entity,r.body,r.updated_at)<p_ate
      and(p_cursor_em is null or(app_private.record_event_at(r.entity,r.body,r.updated_at),r.record_id)<(p_cursor_em,p_cursor_id))
      and(p_visit_id is null or app_private.json_uuid(r.body->'visitaId')=p_visit_id)
      and(r.entity<>'resposta_de_visita' or exists(select 1 from public.synced_records v
        where v.organization_id=r.organization_id and v.unit_id=r.unit_id and v.entity='visita'
          and v.record_id=app_private.json_uuid(r.body->'visitaId') and not v.is_deleted))
    order by app_private.record_event_at(r.entity,r.body,r.updated_at) desc,r.record_id desc
    limit p_limit+1
  ) select json_build_object(
      'registros',coalesce(json_agg(case when p_entity='lote' then json_build_object('id',p.record_id,'unidadeId',p.unit_id,'versao',p.version,
          'corpo',p.body,'atualizadoEm',p.updated_at,'em',p.em,'timeZone',app_private.lot_snapshot_zone(p.organization_id,p.unit_id,p.lot_body),
          'registradoEmMillis',case when p.lot_body->>'criadoEmMillis' is null then
            app_private.lot_record_registered_at(p.organization_id,p.unit_id,p.record_id) else null end)
        else json_build_object('id',p.record_id,'unidadeId',p.unit_id,'versao',p.version,'corpo',p.body,'atualizadoEm',p.updated_at,'em',p.em) end
        order by p.em desc,p.record_id desc),'[]'::json),
      'visita',(select json_build_object('id',v.record_id,'unidadeId',v.unit_id,'versao',v.version,'atualizadoEm',v.updated_at,
          'corpo',case when s.manager then v.body_wire else v.body_without_costs_wire end)
        from public.synced_records v join all_scope s on s.unit_id=v.unit_id and s.organization_id=v.organization_id
        where p_visit_id is not null and v.organization_id=p_organization_id and v.entity='visita' and v.record_id=p_visit_id
          and not v.is_deleted and(s.manager or 'visitas'=any(s.modules))))
    into out from page p;
  return out;
end $$;
revoke all on function public.portal_records_page_json(uuid,text,timestamptz,timestamptz,uuid,uuid,integer,timestamptz,uuid) from public,anon,authenticated,service_role,
  saniflow_document_validator,saniflow_evidence_validator,saniflow_billing_worker;
grant execute on function public.portal_records_page_json(uuid,text,timestamptz,timestamptz,uuid,uuid,integer,timestamptz,uuid) to authenticated;
comment on function public.portal_records_page_json(uuid,text,timestamptz,timestamptz,uuid,uuid,integer,timestamptz,uuid) is
'Histórico paginado do portal (medicao, resposta_de_visita, lote, movimento_de_lote) por período da data do fato, com cursor (em, id).';
commit;
