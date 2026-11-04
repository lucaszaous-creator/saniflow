-- Rastreio do lote pelo QR da etiqueta (etapa 1 da impressão de etiquetas).
--
-- O QR leva a /l/<id do lote>. Quem lê sem login (a fiscalização, um cliente)
-- vê só o que a etiqueta já imprime: produto, lote, unidade, conservação e as
-- datas. Quem etiquetou, o histórico de emissões e os descongelamentos ficam
-- para quem é da equipe e lê lotes na unidade (can_read_record).
--
-- O id do lote é um uuid gerado no aparelho: não se adivinha, e só quem tem a
-- etiqueta na mão chega ao endereço. O resumo público não traz nome de pessoa.
begin;

create function public.public_lot_summary(p_lot_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'produto', left(coalesce(r.body->>'nomeDoProduto', 'Produto'), 160),
    'codigo', left(coalesce(r.body->>'codigo', ''), 100),
    'unidade', u.name,
    'conservacao', case when r.body->>'conservacao' in ('CONGELADO', 'RESFRIADO', 'AMBIENTE', 'DESCONGELAMENTO') then r.body->>'conservacao' end,
    'manipuladoEmIso', case when jsonb_typeof(r.body->'manipuladoEmIso') = 'string' then left(r.body->>'manipuladoEmIso', 40) end,
    'venceEmIso', case when jsonb_typeof(r.body->'venceEmIso') = 'string' then left(r.body->>'venceEmIso', 40) end,
    'congeladoEmIso', case when jsonb_typeof(r.body->'congeladoEmIso') = 'string' then left(r.body->>'congeladoEmIso', 40) end,
    'baixado', coalesce(jsonb_typeof(r.body->'baixaMotivo') = 'string', false),
    'timeZone', u.time_zone)
  from public.synced_records r
  join public.units u on u.id = r.unit_id and u.organization_id = r.organization_id and u.active
  join public.organizations o on o.id = r.organization_id and o.status = 'active'
  where p_lot_id is not null and r.entity = 'lote' and r.record_id = p_lot_id and not r.is_deleted
  limit 1;
$$;

create function public.portal_lot_history(p_lot_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare l public.synced_records%rowtype;
begin
  if p_lot_id is null or not app_private.has_active_session() then return null; end if;
  select * into l from public.synced_records r
   where r.entity = 'lote' and r.record_id = p_lot_id and not r.is_deleted
     and app_private.can_read_record(r.unit_id, 'lote')
   limit 1;
  if l.record_id is null then return null; end if;
  return jsonb_build_object(
    'loteId', l.record_id,
    'unidadeId', l.unit_id,
    'autorNome', left(l.body->>'autorNome', 200),
    'criadoEmMillis', case when jsonb_typeof(l.body->'criadoEmMillis') = 'number' then l.body->'criadoEmMillis' end,
    'quantidade', case when jsonb_typeof(l.body->'quantidade') = 'number' then l.body->'quantidade' end,
    'unidadeDeMedida', l.body->>'unidadeDeMedida',
    'etiquetasImpressas', case when jsonb_typeof(l.body->'etiquetasImpressas') = 'number' then l.body->'etiquetasImpressas' else '0'::jsonb end,
    'baixaMotivo', l.body->>'baixaMotivo',
    'baixaEmMillis', case when jsonb_typeof(l.body->'baixaEmMillis') = 'number' then l.body->'baixaEmMillis' end,
    'movimentos', coalesce((select jsonb_agg(jsonb_build_object(
        'tipo', left(m.body->>'tipo', 40),
        'detalhe', left(m.body->>'detalhe', 500),
        'autorNome', left(m.body->>'autorNome', 200),
        'emMillis', case when jsonb_typeof(m.body->'emMillis') = 'number' then m.body->'emMillis' end)
        order by case when jsonb_typeof(m.body->'emMillis') = 'number' then (m.body->>'emMillis')::numeric end nulls last, m.record_id)
      from public.synced_records m
     where m.organization_id = l.organization_id and m.unit_id = l.unit_id and m.entity = 'movimento_de_lote'
       and not m.is_deleted and m.body->>'loteId' = l.record_id::text), '[]'::jsonb),
    -- Descongelamento: o lote congelado aponta para os lotes que nasceram dele, e o lote novo para a origem.
    'derivados', coalesce((select jsonb_agg(jsonb_build_object(
        'loteId', d.record_id, 'codigo', d.body->>'codigo', 'conservacao', d.body->>'conservacao',
        'manipuladoEmIso', d.body->>'manipuladoEmIso', 'venceEmIso', d.body->>'venceEmIso', 'autorNome', left(d.body->>'autorNome', 200))
        order by d.body->>'manipuladoEmIso', d.record_id)
      from public.synced_records d
     where d.organization_id = l.organization_id and d.unit_id = l.unit_id and d.entity = 'lote'
       and not d.is_deleted and d.body->>'loteDeOrigemId' = l.record_id::text), '[]'::jsonb),
    'origem', (select jsonb_build_object('loteId', o.record_id, 'codigo', o.body->>'codigo', 'manipuladoEmIso', o.body->>'manipuladoEmIso')
      from public.synced_records o
     where o.organization_id = l.organization_id and o.unit_id = l.unit_id and o.entity = 'lote'
       and not o.is_deleted and o.record_id::text = l.body->>'loteDeOrigemId'));
end $$;

revoke all on function public.public_lot_summary(uuid), public.portal_lot_history(uuid) from public, anon, authenticated, service_role;
grant execute on function public.public_lot_summary(uuid) to anon;
grant execute on function public.portal_lot_history(uuid) to authenticated;

commit;
