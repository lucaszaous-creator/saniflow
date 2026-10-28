-- O1 (Teste 3): app_private.plan_capacity.price_id nascia vazio e dependia de um
-- UPDATE manual; sem ele toda organização ficava com o limite do Essencial.
-- Esta função recebe o STRIPE_PRICE_MAP do deploy ({"essencial":"price_...",...})
-- e grava só a coluna price_id. Unidades, membros e preços não mudam: o preço
-- é o que a Stripe já tem; aqui só se diz qual price_id corresponde a cada plano.
-- Plano que não está no mapa fica como está. Quem chama é o operador do banco
-- (api/scripts/sincronizar-precos-planos.mjs, pelos scripts de infra/deploy).
create function app_private.apply_plan_price_map(p_map jsonb)
returns table(plano text, price_id_antes text, price_id_depois text)
language plpgsql volatile security invoker set search_path='' as $$
declare antes jsonb;
begin
  if p_map is null or jsonb_typeof(p_map)<>'object' or p_map='{}'::jsonb then
    raise exception using errcode='22023',message='STRIPE_PRICE_MAP vazio ou inválido';
  end if;
  if exists(select 1 from jsonb_each(p_map) m where jsonb_typeof(m.value)<>'string'
              or (m.value#>>'{}') !~ '^price_[A-Za-z0-9]+$') then
    raise exception using errcode='22023',message='STRIPE_PRICE_MAP com price_id inválido';
  end if;
  if exists(select 1 from jsonb_object_keys(p_map) k
             where not exists(select 1 from app_private.plan_capacity c where c.plan=k)) then
    raise exception using errcode='22023',message='STRIPE_PRICE_MAP com plano desconhecido';
  end if;
  if (select count(distinct v) from jsonb_each_text(p_map) e(k,v))<>(select count(*) from jsonb_object_keys(p_map)) then
    raise exception using errcode='22023',message='STRIPE_PRICE_MAP repete o mesmo price_id em dois planos';
  end if;
  lock table app_private.plan_capacity in share row exclusive mode;
  select jsonb_object_agg(c.plan,c.price_id) into antes from app_private.plan_capacity c;
  -- Um price_id que passa para outro plano sai do anterior primeiro (price_id é unique).
  update app_private.plan_capacity c set price_id=null
   where c.price_id is not null
     and exists(select 1 from jsonb_each_text(p_map) e(k,v) where e.v=c.price_id and e.k<>c.plan);
  update app_private.plan_capacity c set price_id=e.v
    from jsonb_each_text(p_map) e(k,v)
   where e.k=c.plan and c.price_id is distinct from e.v;
  return query select c.plan, antes->>c.plan, c.price_id from app_private.plan_capacity c order by c.units;
end $$;
revoke all on function app_private.apply_plan_price_map(jsonb) from public,anon,authenticated,service_role,saniflow_billing_worker;
