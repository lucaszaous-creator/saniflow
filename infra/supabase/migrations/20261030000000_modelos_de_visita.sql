-- Modelos de visita (docs/contrato-modelos-de-visita.md).
--
--   * public.visit_templates guarda a versão atual de cada modelo da organização
--     e public.visit_template_versions o histórico, no molde de synced_records e
--     record_versions, mas sem unidade: um modelo vale para todas as unidades.
--   * A entidade `roteiro` entra por apply_sync_batch (app) e apply_portal_change
--     (portal). Só RT e nutricionista gravam (PERFIL_SEM_PERMISSAO); qualquer
--     membro ativo lê, por public.visit_templates_json.
--   * Regras de versão e situação: criação como rascunho ou publicado; versao 1
--     sem substituiVersao, versao N apontando para a versão N-1 da mesma
--     organização; rascunho muda à vontade; publicado e arquivado só trocam a
--     situação entre si; doSistema nunca é gravado (o modelo do sistema, RDC 216,
--     é gerado pela API e não existe nesta tabela). Exclusão só de rascunho.
--   * resposta_de_visita aceita REGISTRADO e `valor`, com coerência conferida
--     pelo tipo do item quando o servidor conhece o item (RESPOSTA_INCOERENTE).
--   * visita aceita roteiroVersao e itensExtras; insumo e ficha aceitam
--     `arquivado`. A ficha é imutável no núcleo; arquivar é a única atualização
--     aceita, com o mesmo controle de versão, permissão e histórico.
--
-- Mesmo estilo das migrations anteriores: renomeia e embrulha as entradas atuais;
-- validação, permissões e gravação das outras entidades continuam no núcleo.
-- As mesmas regras estão em api/src/roteiros.js (servidor local e testes).
begin;

create table public.visit_templates (
    organization_id uuid not null references public.organizations(id) on delete restrict,
    record_id uuid not null,
    version bigint not null check (version > 0),
    body jsonb not null check (jsonb_typeof(body) = 'object'),
    is_deleted boolean not null default false,
    last_change_id uuid not null,
    updated_by uuid not null references public.profiles(id) on delete restrict,
    updated_at timestamptz not null default now(),
    primary key (organization_id, record_id)
);
comment on table public.visit_templates is 'Modelos de visita da organização (entidade roteiro). Exclusão vira tombstone; nada é apagado.';

create table public.visit_template_versions (
    organization_id uuid not null references public.organizations(id) on delete restrict,
    record_id uuid not null,
    version bigint not null check (version > 0),
    base_version bigint check (base_version is null or base_version >= 0),
    change_id uuid not null,
    change_type text not null check (change_type in ('criacao','atualizacao','exclusao')),
    body jsonb not null check (jsonb_typeof(body) = 'object'),
    submitted_body jsonb not null check (jsonb_typeof(submitted_body) = 'object'),
    is_deleted boolean not null,
    actor_id uuid not null references public.profiles(id) on delete restrict,
    client_created_at timestamptz not null,
    server_created_at timestamptz not null default now(),
    request_hash text not null check (request_hash ~ '^[0-9a-f]{64}$'),
    primary key (organization_id, record_id, version),
    unique (organization_id, change_id)
);
create index visit_template_versions_actor_idx on public.visit_template_versions (actor_id, server_created_at desc);
comment on table public.visit_template_versions is 'Histórico append-only dos modelos de visita, com autor do servidor e hash do pedido.';

alter table public.visit_templates enable row level security;
alter table public.visit_templates force row level security;
alter table public.visit_template_versions enable row level security;
alter table public.visit_template_versions force row level security;
revoke all on public.visit_templates, public.visit_template_versions
  from public, anon, authenticated, service_role, saniflow_billing_worker,
    saniflow_document_validator, saniflow_evidence_validator;
grant select on public.visit_templates, public.visit_template_versions to authenticated;
-- Leitura: qualquer membro ativo. Histórico: só gestores. Escrita: só pelas RPCs.
create policy visit_templates_member_read on public.visit_templates for select to authenticated
  using (app_private.has_active_session() and app_private.is_organization_member(organization_id));
create policy visit_template_versions_manager_read on public.visit_template_versions for select to authenticated
  using (app_private.has_active_session() and app_private.is_organization_manager(organization_id));

-- ---------------------------------------------------------------------------
-- Contrato do modelo e dos itens
-- ---------------------------------------------------------------------------
create function app_private.roteiro_is_entity(p_value text) returns boolean
language sql immutable set search_path = '' as $$
  select regexp_replace(lower(coalesce(p_value,'')),'[^a-z0-9]','','g') = 'roteiro';
$$;

-- Texto obrigatório: tamanho sem espaços das pontas >= p_min e tamanho total <= p_max.
create function app_private.roteiro_text_ok(p_value jsonb, p_min integer, p_max integer) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(p_value) = 'string'
    and char_length(regexp_replace(p_value #>> '{}','^\s+|\s+$','','g')) >= p_min
    and char_length(p_value #>> '{}') <= p_max, false);
$$;

create function app_private.roteiro_absent(p_value jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(p_value),'null') = 'null';
$$;

create function app_private.valid_roteiro_item(p_item jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare v_tipo text; v_faixa jsonb; v_opcoes jsonb; v_min numeric; v_max numeric;
begin
  if p_item is null or jsonb_typeof(p_item) <> 'object' then return false; end if;
  if jsonb_typeof(p_item->'id') is distinct from 'string'
     or (p_item->>'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  if jsonb_typeof(p_item->'ordem') is distinct from 'number'
     or coalesce(app_private.try_bigint(p_item->>'ordem'),0) not between 1 and 100000 then return false; end if;
  if not app_private.roteiro_text_ok(p_item->'bloco',1,120)
     or not app_private.roteiro_text_ok(p_item->'titulo',1,160)
     or not app_private.roteiro_text_ok(p_item->'texto',1,2000) then return false; end if;
  if not app_private.roteiro_absent(p_item->'tipo') and jsonb_typeof(p_item->'tipo') <> 'string' then return false; end if;
  v_tipo := coalesce(p_item->>'tipo','conformidade');
  if v_tipo not in ('conformidade','sim_nao','numero','texto','multipla_escolha','foto') then return false; end if;
  if coalesce(jsonb_typeof(p_item->'exigeFotoQuandoNaoConforme'),'null') not in ('boolean','null')
     or coalesce(jsonb_typeof(p_item->'permiteNaoSeAplica'),'null') not in ('boolean','null') then return false; end if;
  if not app_private.roteiro_absent(p_item->'gravidadePadrao')
     and (jsonb_typeof(p_item->'gravidadePadrao') <> 'string' or p_item->>'gravidadePadrao' not in ('BAIXA','MEDIA','ALTA')) then return false; end if;
  if not app_private.roteiro_absent(p_item->'normaReferencia')
     and (jsonb_typeof(p_item->'normaReferencia') <> 'string' or char_length(p_item->>'normaReferencia') > 200) then return false; end if;
  if v_tipo = 'sim_nao' then
    if not app_private.roteiro_absent(p_item->'naoConformeQuando')
       and (jsonb_typeof(p_item->'naoConformeQuando') <> 'string' or p_item->>'naoConformeQuando' not in ('sim','nao')) then return false; end if;
  elsif not app_private.roteiro_absent(p_item->'naoConformeQuando') then return false;
  end if;
  if v_tipo = 'numero' then
    v_faixa := p_item->'faixa';
    if jsonb_typeof(v_faixa) is distinct from 'object' then return false; end if;
    if not app_private.roteiro_absent(v_faixa->'minimo') and jsonb_typeof(v_faixa->'minimo') <> 'number' then return false; end if;
    if not app_private.roteiro_absent(v_faixa->'maximo') and jsonb_typeof(v_faixa->'maximo') <> 'number' then return false; end if;
    if app_private.roteiro_absent(v_faixa->'minimo') and app_private.roteiro_absent(v_faixa->'maximo') then return false; end if;
    v_min := case when jsonb_typeof(v_faixa->'minimo') = 'number' then (v_faixa->>'minimo')::numeric end;
    v_max := case when jsonb_typeof(v_faixa->'maximo') = 'number' then (v_faixa->>'maximo')::numeric end;
    if v_min is not null and v_max is not null and v_min > v_max then return false; end if;
    if not app_private.roteiro_absent(v_faixa->'unidade')
       and (jsonb_typeof(v_faixa->'unidade') <> 'string' or char_length(v_faixa->>'unidade') > 20) then return false; end if;
  elsif not app_private.roteiro_absent(p_item->'faixa') then return false;
  end if;
  if v_tipo = 'multipla_escolha' then
    v_opcoes := p_item->'opcoes';
    if jsonb_typeof(v_opcoes) is distinct from 'array' or jsonb_array_length(v_opcoes) not between 2 and 20 then return false; end if;
    if exists (select 1 from jsonb_array_elements(v_opcoes) o
                where jsonb_typeof(o) <> 'object' or not app_private.roteiro_text_ok(o->'rotulo',1,120)
                   or jsonb_typeof(o->'conforme') is distinct from 'boolean') then return false; end if;
    if (select count(distinct regexp_replace(o->>'rotulo','^\s+|\s+$','','g')) from jsonb_array_elements(v_opcoes) o)
       <> jsonb_array_length(v_opcoes) then return false; end if;
  elsif not app_private.roteiro_absent(p_item->'opcoes') then return false;
  end if;
  return true;
end $$;

-- Ids únicos (sem diferenciar maiúsculas) e ordem contínua a partir de 1.
create function app_private.roteiro_items_consistent(p_items jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select (select count(distinct lower(i->>'id')) from jsonb_array_elements(p_items) i) = jsonb_array_length(p_items)
     and (select array_agg((i->>'ordem')::bigint order by (i->>'ordem')::bigint) from jsonb_array_elements(p_items) i)
       = (select array_agg(g::bigint order by g) from generate_series(1, jsonb_array_length(p_items)) g);
$$;

create function app_private.roteiro_contract_error(p_body jsonb, p_record uuid) returns text
language plpgsql immutable set search_path = '' as $$
begin
  if p_body is null or jsonb_typeof(p_body) <> 'object' then return 'ROTEIRO_INVALIDO'; end if;
  if p_body ? 'doSistema' and p_body->'doSistema' <> 'false'::jsonb then return 'ROTEIRO_INVALIDO'; end if;
  if p_body ? 'id' and lower(p_body->>'id') is distinct from p_record::text then return 'ROTEIRO_INVALIDO'; end if;
  if not app_private.roteiro_text_ok(p_body->'nome',3,160)
     or (not app_private.roteiro_absent(p_body->'segmento') and (jsonb_typeof(p_body->'segmento') <> 'string'
         or p_body->>'segmento' not in ('COZINHA_INDUSTRIAL','RESTAURANTE','ALIMENTACAO_ESCOLAR','HOSPITAL','PADARIA','HOTELARIA','REDE','CATERING')))
     or jsonb_typeof(p_body->'versao') is distinct from 'number'
     or coalesce(app_private.try_bigint(p_body->>'versao'),0) not between 1 and 2147483647
     or (not app_private.roteiro_absent(p_body->'substituiVersao') and (jsonb_typeof(p_body->'substituiVersao') <> 'string' or char_length(p_body->>'substituiVersao') > 128))
     or (not app_private.roteiro_absent(p_body->'origemId') and (jsonb_typeof(p_body->'origemId') <> 'string' or char_length(p_body->>'origemId') > 128))
     or jsonb_typeof(p_body->'situacao') is distinct from 'string'
     or p_body->>'situacao' not in ('rascunho','publicado','arquivado')
     or jsonb_typeof(p_body->'itens') is distinct from 'array'
     or jsonb_array_length(case when jsonb_typeof(p_body->'itens') = 'array' then p_body->'itens' else '[]'::jsonb end) not between 1 and 300 then
    return 'ROTEIRO_INVALIDO';
  end if;
  if exists (select 1 from jsonb_array_elements(p_body->'itens') i where not app_private.valid_roteiro_item(i))
     or not app_private.roteiro_items_consistent(p_body->'itens') then
    return 'ROTEIRO_INVALIDO';
  end if;
  return null;
end $$;

-- Itens extras da visita: item válido, bloco "Itens extras", tipo conformidade ou texto.
create function app_private.valid_itens_extras(p_items jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case when app_private.roteiro_absent(p_items) then true
    when jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 100 then false
    when jsonb_array_length(p_items) = 0 then true
    else not exists (select 1 from jsonb_array_elements(p_items) i
                      where not app_private.valid_roteiro_item(i) or i->>'bloco' is distinct from 'Itens extras'
                         or coalesce(i->>'tipo','conformidade') not in ('conformidade','texto'))
         and app_private.roteiro_items_consistent(p_items) end;
$$;

-- Coerência de valor e resposta pelo tipo do item (tabela do contrato).
create function app_private.resposta_coerente(p_item jsonb, p_body jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  v_tipo text := coalesce(p_item->>'tipo','conformidade');
  v_resposta text := p_body->>'resposta';
  v_tem_valor boolean := not app_private.roteiro_absent(p_body->'valor');
  v_valor text := case when jsonb_typeof(p_body->'valor') = 'string' then p_body->>'valor' end;
  v_numero numeric; v_min numeric; v_max numeric; v_opcao jsonb; v_esperada text;
begin
  if v_resposta = 'NAO_SE_APLICA' then
    return not v_tem_valor and p_item->'permiteNaoSeAplica' is distinct from 'false'::jsonb;
  end if;
  if v_tipo = 'conformidade' then
    v_esperada := case when not v_tem_valor and v_resposta in ('CONFORME','NAO_CONFORME') then v_resposta end;
  elsif v_tipo = 'sim_nao' then
    v_esperada := case when v_valor in ('sim','nao') then
      case when v_valor = coalesce(p_item->>'naoConformeQuando','nao') then 'NAO_CONFORME' else 'CONFORME' end end;
  elsif v_tipo = 'numero' then
    if v_valor ~ '^-?[0-9]+(\.[0-9]+)?$' and char_length(v_valor) <= 64 then
      v_numero := v_valor::numeric;
      v_min := case when jsonb_typeof(p_item->'faixa'->'minimo') = 'number' then (p_item->'faixa'->>'minimo')::numeric end;
      v_max := case when jsonb_typeof(p_item->'faixa'->'maximo') = 'number' then (p_item->'faixa'->>'maximo')::numeric end;
      v_esperada := case when (v_min is null or v_numero >= v_min) and (v_max is null or v_numero <= v_max)
        then 'CONFORME' else 'NAO_CONFORME' end;
    end if;
  elsif v_tipo = 'multipla_escolha' then
    select o into v_opcao from jsonb_array_elements(case when jsonb_typeof(p_item->'opcoes') = 'array' then p_item->'opcoes' else '[]'::jsonb end) o
     where o->>'rotulo' = v_valor limit 1;
    if v_opcao is not null then
      v_esperada := case when v_opcao->'conforme' = 'true'::jsonb then 'CONFORME' else 'NAO_CONFORME' end;
    end if;
  elsif v_tipo = 'texto' then
    v_esperada := case when char_length(regexp_replace(coalesce(v_valor,''),'^\s+|\s+$','','g')) >= 1 then 'REGISTRADO' end;
  elsif v_tipo = 'foto' then
    v_esperada := case when not v_tem_valor and jsonb_typeof(p_body->'anexos') = 'array'
      and jsonb_array_length(p_body->'anexos') >= 1 then 'REGISTRADO' end;
  end if;
  return v_esperada is not null and v_esperada = v_resposta;
end $$;

-- Item da visita pelo id da resposta: itens extras, RDC 216 (sempre conformidade)
-- ou o modelo da organização gravado em roteiroId. Null quando desconhecido.
create function app_private.visit_item_for_response(p_organization uuid, p_visit jsonb, p_item_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_key uuid := app_private.response_item_uuid(p_item_id); v_item jsonb; v_template uuid;
begin
  if v_key is null or p_visit is null then return null; end if;
  if jsonb_typeof(p_visit->'itensExtras') = 'array' then
    select i into v_item from jsonb_array_elements(p_visit->'itensExtras') i
     where app_private.response_item_uuid(i->>'id') = v_key limit 1;
    if v_item is not null then return v_item; end if;
  end if;
  if p_visit->>'roteiroId' = 'roteiro-rdc216' then
    if p_item_id ~ '^rdc216-(0[1-9]|[1-3][0-9]|4[0-8])$' or exists (
        select 1 from generate_series(1,48) n
         where app_private.response_item_uuid('rdc216-' || lpad(n::text,2,'0')) = v_key) then
      return '{"tipo":"conformidade"}'::jsonb;
    end if;
    return null;
  end if;
  v_template := app_private.try_uuid(p_visit->>'roteiroId');
  if v_template is null then return null; end if;
  select i into v_item from public.visit_templates t, jsonb_array_elements(t.body->'itens') i
   where t.organization_id = p_organization and t.record_id = v_template
     and app_private.response_item_uuid(i->>'id') = v_key limit 1;
  return v_item;
end $$;

-- ---------------------------------------------------------------------------
-- Contratos de visita, resposta, insumo e ficha
-- ---------------------------------------------------------------------------
alter function app_private.record_contract_error(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid)
  rename to _mv_record_contract_before_visit_templates;
create function app_private.record_contract_error(p_entity text,p_body jsonb,p_old jsonb,
  p_organization uuid,p_unit uuid,p_record uuid,p_type text,p_actor uuid) returns text
language plpgsql stable security definer set search_path='' as $$
declare problem text; parent jsonb; item jsonb;
begin
  if jsonb_typeof(p_body) is distinct from 'object' then
    return app_private._mv_record_contract_before_visit_templates(p_entity,p_body,p_old,p_organization,p_unit,p_record,p_type,p_actor);
  end if;
  if p_entity in ('insumo','ficha_tecnica') and p_body ? 'arquivado'
     and jsonb_typeof(p_body->'arquivado') is distinct from 'boolean' then
    return case when p_entity = 'insumo' then 'INSUMO_INVALIDO' else 'FICHA_INVALIDA' end;
  end if;
  if p_entity = 'visita' then
    if (not app_private.roteiro_absent(p_body->'roteiroVersao')
          and (jsonb_typeof(p_body->'roteiroVersao') <> 'number'
               or coalesce(app_private.try_bigint(p_body->>'roteiroVersao'),0) not between 1 and 2147483647))
       or not app_private.valid_itens_extras(p_body->'itensExtras') then
      return 'VISITA_INVALIDA';
    end if;
    -- Só o dono acrescenta itens extras; visita encerrada já é imutável no núcleo.
    if p_old is not null and p_old->'itensExtras' is distinct from p_body->'itensExtras'
       and app_private.json_uuid(p_body->'donoId') is distinct from p_actor then
      return 'SEM_PERMISSAO';
    end if;
  end if;
  if p_entity = 'resposta_de_visita' then
    -- O contrato anterior conhece só três respostas; REGISTRADO passa por ele
    -- como CONFORME para manter as demais verificações (anexos, datas, item).
    problem := app_private._mv_record_contract_before_visit_templates(p_entity,
      case when p_body->>'resposta' = 'REGISTRADO' then p_body || '{"resposta":"CONFORME"}'::jsonb else p_body end,
      p_old,p_organization,p_unit,p_record,p_type,p_actor);
    if problem is not null then return problem; end if;
    if not app_private.roteiro_absent(p_body->'valor')
       and (jsonb_typeof(p_body->'valor') <> 'string' or char_length(p_body->>'valor') > 2000) then
      return 'RESPOSTA_INVALIDA';
    end if;
    select r.body into parent from public.synced_records r where r.organization_id=p_organization
      and r.unit_id=p_unit and r.entity='visita' and r.record_id=app_private.json_uuid(p_body->'visitaId') and not r.is_deleted;
    item := app_private.visit_item_for_response(p_organization, parent, p_body->>'itemId');
    if item is not null and not app_private.resposta_coerente(item, p_body) then return 'RESPOSTA_INCOERENTE'; end if;
    return null;
  end if;
  return app_private._mv_record_contract_before_visit_templates(p_entity,p_body,p_old,p_organization,p_unit,p_record,p_type,p_actor);
end $$;

-- ---------------------------------------------------------------------------
-- Gravação do modelo
-- ---------------------------------------------------------------------------
create function app_private.roteiro_rejection(p_id text, p_reason text, p_server_version bigint default null) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('aceitos','[]'::jsonb,'recusados',jsonb_build_array(
    jsonb_build_object('id',coalesce(p_id,''),'motivo',p_reason)
    || case when p_server_version is null then '{}'::jsonb else jsonb_build_object('versaoNoServidor',p_server_version) end));
$$;

create function app_private.apply_roteiro_change(p_item jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_wire_id text := case when jsonb_typeof(p_item) = 'object' then coalesce(p_item->>'id','') else '' end;
  v_change uuid; v_record uuid; v_body jsonb; v_created bigint; v_base bigint; v_type text;
  v_org uuid; v_hash text; v_existing_hash text; v_merged jsonb; v_error text; v_next bigint;
  v_current public.visit_templates; v_original jsonb;
begin
  if v_actor is null then raise exception using errcode='28000', message='authentication required'; end if;
  if jsonb_typeof(p_item) is distinct from 'object'
     or (p_item - array['id','entidade','registroId','tipo','corpo','criadaEmMillis','autorId','versaoBase']::text[]) <> '{}'::jsonb
     or jsonb_typeof(p_item->'id') is distinct from 'string' or jsonb_typeof(p_item->'registroId') is distinct from 'string'
     or jsonb_typeof(p_item->'tipo') is distinct from 'string' or jsonb_typeof(p_item->'corpo') is distinct from 'string'
     or jsonb_typeof(p_item->'criadaEmMillis') is distinct from 'number'
     or (p_item ? 'autorId' and jsonb_typeof(p_item->'autorId') is distinct from 'string')
     or (p_item ? 'versaoBase' and jsonb_typeof(p_item->'versaoBase') not in ('number','null')) then
    return app_private.roteiro_rejection(v_wire_id,'DADOS_INVALIDOS');
  end if;
  -- O modelo do sistema é gerado pela API e nunca é gravado.
  if p_item->>'registroId' = 'roteiro-rdc216' then
    return app_private.roteiro_rejection(v_wire_id,'ROTEIRO_PUBLICADO_IMUTAVEL');
  end if;
  v_change := app_private.try_uuid(p_item->>'id');
  v_record := app_private.try_uuid(p_item->>'registroId');
  v_body := app_private.try_json_object(p_item->>'corpo');
  v_created := app_private.try_bigint(p_item->>'criadaEmMillis');
  v_base := app_private.try_bigint(p_item->>'versaoBase');
  v_type := case regexp_replace(upper(p_item->>'tipo'),'[^A-Z0-9]','','g')
    when 'CRIACAO' then 'criacao' when 'ATUALIZACAO' then 'atualizacao' when 'EXCLUSAO' then 'exclusao' end;
  if v_change is null or v_record is null or v_body is null or v_type is null
     or v_created is null or v_created not between 0 and 4102444800000
     or (jsonb_typeof(p_item->'versaoBase') = 'number' and v_base is null) then
    return app_private.roteiro_rejection(v_wire_id,'DADOS_INVALIDOS');
  end if;
  if p_item ? 'autorId' and app_private.try_uuid(p_item->>'autorId') is distinct from v_actor then
    return app_private.roteiro_rejection(v_wire_id,'AUTORIA_INVALIDA');
  end if;
  if v_body ?| array['organizationId','organization_id','orgId','org_id','organizacaoId','organizacao_id','tenantId','tenant_id','unit_id'] then
    return app_private.roteiro_rejection(v_wire_id,'CAMPO_TENANT_NAO_PERMITIDO');
  end if;
  -- O modelo é da organização: a unidade que o app envia junto é ignorada.
  v_body := v_body - array['unidadeId','unitId']::text[];

  -- Mesma organização escolhida por account_context (e pela API).
  v_org := app_private.try_uuid(public.account_context()->'organizacao'->>'id');
  if v_org is null then return app_private.roteiro_rejection(v_wire_id,'SEM_PERMISSAO'); end if;
  if not app_private.is_organization_manager(v_org) then
    return app_private.roteiro_rejection(v_wire_id,'PERFIL_SEM_PERMISSAO');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_org::text,0));

  v_hash := encode(extensions.digest(convert_to(p_item::text,'UTF8'),'sha256'),'hex');
  select request_hash into v_existing_hash from public.visit_template_versions
   where organization_id = v_org and change_id = v_change;
  if v_existing_hash is not null then
    if v_existing_hash = v_hash then
      return jsonb_build_object('aceitos',jsonb_build_array(v_wire_id),'recusados','[]'::jsonb);
    end if;
    return app_private.roteiro_rejection(v_wire_id,'ID_REUTILIZADO');
  end if;

  begin
    perform app_private.assert_operational_subscription(v_org);
  exception when sqlstate 'P4020' then
    return app_private.roteiro_rejection(v_wire_id,'ASSINATURA_NECESSARIA');
  end;

  select * into v_current from public.visit_templates where organization_id = v_org and record_id = v_record;
  if v_type = 'criacao' then
    if v_current.record_id is not null then
      -- C1: a repetição idêntica da criação, com outro id de mudança, já foi aplicada.
      select submitted_body into v_original from public.visit_template_versions
       where organization_id = v_org and record_id = v_record and version = 1
         and change_type = 'criacao' and actor_id = v_actor;
      if v_original is not null and v_original = v_body and not v_current.is_deleted then
        return jsonb_build_object('aceitos',jsonb_build_array(v_wire_id),'recusados','[]'::jsonb);
      end if;
      return app_private.roteiro_rejection(v_wire_id,'REGISTRO_JA_EXISTE');
    end if;
    if v_base is not null and v_base <> 0 then
      return app_private.roteiro_rejection(v_wire_id,'VERSAO_BASE_INVALIDA',0);
    end if;
    v_merged := v_body;
    v_next := 1;
  else
    if v_current.record_id is null then return app_private.roteiro_rejection(v_wire_id,'REGISTRO_NAO_ENCONTRADO'); end if;
    if v_current.is_deleted then return app_private.roteiro_rejection(v_wire_id,'REGISTRO_EXCLUIDO',v_current.version); end if;
    if v_base is null then return app_private.roteiro_rejection(v_wire_id,'VERSAO_BASE_AUSENTE',v_current.version); end if;
    if v_base <> v_current.version then return app_private.roteiro_rejection(v_wire_id,'VERSAO_CONFLITANTE',v_current.version); end if;
    v_merged := case when v_type = 'atualizacao' then v_current.body || v_body else v_current.body end;
    v_next := v_current.version + 1;
  end if;

  if v_type = 'exclusao' then
    if v_current.body->>'situacao' <> 'rascunho' then
      return app_private.roteiro_rejection(v_wire_id,'ROTEIRO_PUBLICADO_IMUTAVEL');
    end if;
  else
    v_error := app_private.roteiro_contract_error(v_merged, v_record);
    if v_error is not null then return app_private.roteiro_rejection(v_wire_id,v_error); end if;
    if v_type = 'criacao' then
      if v_merged->>'situacao' not in ('rascunho','publicado') then
        return app_private.roteiro_rejection(v_wire_id,'ROTEIRO_INVALIDO');
      end if;
      if (v_merged->>'versao')::bigint = 1 then
        if not app_private.roteiro_absent(v_merged->'substituiVersao') then
          return app_private.roteiro_rejection(v_wire_id,'ROTEIRO_VERSAO_INVALIDA');
        end if;
      elsif not exists (select 1 from public.visit_templates anterior
                         where anterior.organization_id = v_org and not anterior.is_deleted
                           and anterior.record_id::text = lower(v_merged->>'substituiVersao')
                           and app_private.try_bigint(anterior.body->>'versao') + 1 = (v_merged->>'versao')::bigint) then
        return app_private.roteiro_rejection(v_wire_id,'ROTEIRO_VERSAO_INVALIDA');
      end if;
    else
      if (v_merged->>'versao')::bigint is distinct from app_private.try_bigint(v_current.body->>'versao')
         or (v_merged->>'substituiVersao') is distinct from (v_current.body->>'substituiVersao') then
        return app_private.roteiro_rejection(v_wire_id,'ROTEIRO_VERSAO_INVALIDA');
      end if;
      if v_current.body->>'situacao' = 'rascunho' then
        if v_merged->>'situacao' not in ('rascunho','publicado') then
          return app_private.roteiro_rejection(v_wire_id,'ROTEIRO_INVALIDO');
        end if;
      elsif (v_merged - 'situacao') is distinct from (v_current.body - 'situacao')
         or v_merged->>'situacao' not in ('publicado','arquivado') then
        -- Publicado não muda nome nem itens; só vai para arquivado e volta.
        return app_private.roteiro_rejection(v_wire_id,'ROTEIRO_PUBLICADO_IMUTAVEL');
      end if;
    end if;
  end if;

  insert into public.visit_template_versions (organization_id, record_id, version, base_version, change_id, change_type,
    body, submitted_body, is_deleted, actor_id, client_created_at, request_hash)
  values (v_org, v_record, v_next, v_base, v_change, v_type, v_merged, v_body, v_type = 'exclusao', v_actor,
    to_timestamp(v_created::double precision / 1000.0), v_hash);
  if v_type = 'criacao' then
    insert into public.visit_templates (organization_id, record_id, version, body, is_deleted, last_change_id, updated_by)
    values (v_org, v_record, 1, v_merged, false, v_change, v_actor);
  else
    update public.visit_templates set version = v_next, body = v_merged, is_deleted = v_type = 'exclusao',
      last_change_id = v_change, updated_by = v_actor, updated_at = now()
     where organization_id = v_org and record_id = v_record;
  end if;
  return jsonb_build_object('aceitos',jsonb_build_array(v_wire_id),'recusados','[]'::jsonb);
end $$;

-- Arquivar ficha técnica: a única atualização de ficha aceita, com o mesmo
-- controle do núcleo (gestor, módulo fichas, versão base, replay, histórico).
create function app_private.apply_ficha_archive(p_item jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid(); v_wire_id text := coalesce(p_item->>'id','');
  v_change uuid := app_private.try_uuid(p_item->>'id'); v_record uuid := app_private.try_uuid(p_item->>'registroId');
  v_body jsonb := app_private.try_json_object(p_item->>'corpo'); v_created bigint := app_private.try_bigint(p_item->>'criadaEmMillis');
  v_base bigint := app_private.try_bigint(p_item->>'versaoBase'); v_unit uuid; v_count bigint;
  v_row public.synced_records; v_hash text; v_existing_hash text; v_merged jsonb;
begin
  if v_change is null or v_record is null or v_body is null or v_created is null or v_created not between 0 and 4102444800000
     or jsonb_typeof(p_item->'criadaEmMillis') is distinct from 'number' then
    return app_private.roteiro_rejection(v_wire_id,'DADOS_INVALIDOS');
  end if;
  if app_private.try_uuid(p_item->>'autorId') is distinct from v_actor then
    return app_private.roteiro_rejection(v_wire_id,'AUTORIA_INVALIDA');
  end if;
  if jsonb_typeof(v_body->'arquivado') is distinct from 'boolean'
     or (v_body ? 'id' and app_private.json_uuid(v_body->'id') is distinct from v_record) then
    return app_private.roteiro_rejection(v_wire_id,'FICHA_INVALIDA');
  end if;
  select count(*) into v_count from public.synced_records r
   where r.entity = 'ficha_tecnica' and r.record_id = v_record and app_private.can_read_record(r.unit_id, r.entity);
  if v_count > 1 then return app_private.roteiro_rejection(v_wire_id,'REGISTRO_AMBIGUO'); end if;
  select * into v_row from public.synced_records r
   where r.entity = 'ficha_tecnica' and r.record_id = v_record and app_private.can_read_record(r.unit_id, r.entity) limit 1;
  if v_row.record_id is null then return app_private.roteiro_rejection(v_wire_id,'REGISTRO_NAO_ENCONTRADO'); end if;
  v_unit := app_private.json_uuid(coalesce(v_body->'unidadeId', v_body->'unitId'));
  if v_unit is not null and v_unit <> v_row.unit_id then
    return app_private.roteiro_rejection(v_wire_id,'UNIDADE_NAO_PODE_MUDAR',v_row.version);
  end if;
  if not coalesce(app_private.is_organization_manager(v_row.organization_id),false)
     or not app_private.can_write_unit(v_row.unit_id,'fichas') then
    return app_private.roteiro_rejection(v_wire_id,'SEM_PERMISSAO');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_row.organization_id::text,0));
  v_hash := encode(extensions.digest(convert_to(p_item::text,'UTF8'),'sha256'),'hex');
  select rv.request_hash into v_existing_hash from public.record_versions rv
   where rv.organization_id = v_row.organization_id and rv.change_id = v_change;
  if v_existing_hash is not null then
    if v_existing_hash = v_hash then
      return jsonb_build_object('aceitos',jsonb_build_array(v_wire_id),'recusados','[]'::jsonb);
    end if;
    return app_private.roteiro_rejection(v_wire_id,'ID_REUTILIZADO');
  end if;
  begin
    perform app_private.assert_operational_subscription(v_row.organization_id);
  exception when sqlstate 'P4020' then
    return app_private.roteiro_rejection(v_wire_id,'ASSINATURA_NECESSARIA');
  end;
  if v_row.is_deleted then return app_private.roteiro_rejection(v_wire_id,'REGISTRO_EXCLUIDO',v_row.version); end if;
  if v_base is null then return app_private.roteiro_rejection(v_wire_id,'VERSAO_BASE_AUSENTE',v_row.version); end if;
  if v_base <> v_row.version then return app_private.roteiro_rejection(v_wire_id,'VERSAO_CONFLITANTE',v_row.version); end if;
  v_merged := v_row.body || jsonb_build_object('arquivado', v_body->'arquivado');
  insert into public.record_versions (organization_id, entity, record_id, version, base_version, unit_id,
    change_id, change_type, body, submitted_body, is_deleted, actor_id, client_created_at, request_hash)
  values (v_row.organization_id, 'ficha_tecnica', v_record, v_row.version + 1, v_base, v_row.unit_id,
    v_change, 'atualizacao', v_merged, v_body, false, v_actor, to_timestamp(v_created::double precision / 1000.0), v_hash);
  update public.synced_records set version = v_row.version + 1, body = v_merged, last_change_id = v_change,
    updated_by = v_actor, updated_at = now()
   where organization_id = v_row.organization_id and entity = 'ficha_tecnica' and record_id = v_record;
  return jsonb_build_object('aceitos',jsonb_build_array(v_wire_id),'recusados','[]'::jsonb);
end $$;

create function app_private.is_ficha_archive(p_item jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(p_item) = 'object'
    and app_private.normalize_entity(p_item->>'entidade') = 'ficha_tecnica'
    and regexp_replace(upper(coalesce(p_item->>'tipo','')),'[^A-Z0-9]','','g') = 'ATUALIZACAO'
    and coalesce(app_private.try_json_object(p_item->>'corpo') ? 'arquivado', false)
    and (app_private.try_json_object(p_item->>'corpo') - array['id','unidadeId','arquivado']::text[]) = '{}'::jsonb;
$$;

-- ---------------------------------------------------------------------------
-- Entradas públicas
-- ---------------------------------------------------------------------------
alter function public.apply_sync_batch(jsonb) rename to _mv_apply_sync_batch_before_visit_templates;
alter function public._mv_apply_sync_batch_before_visit_templates(jsonb) set schema app_private;
revoke all on function app_private._mv_apply_sync_batch_before_visit_templates(jsonb) from public,anon,authenticated,service_role,
  saniflow_billing_worker,saniflow_document_validator,saniflow_evidence_validator;
create function public.apply_sync_batch(p_changes jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare item jsonb; kept jsonb := '[]'; accepted jsonb := '[]'; rejected jsonb := '[]'; result jsonb; org uuid;
begin
  if not app_private.has_active_session() then raise exception using errcode='28000',message='active session required'; end if;
  if p_changes is null or jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes)>50 then
    return app_private._mv_apply_sync_batch_before_visit_templates(p_changes);
  end if;
  for org in select organization_id from public.organization_memberships
    where user_id=auth.uid() and status='active' order by organization_id loop
    perform pg_advisory_xact_lock(hashtextextended(org::text,0));
  end loop;
  -- Modelos primeiro: uma visita e suas respostas do mesmo lote já encontram o modelo.
  for item in select value from jsonb_array_elements(p_changes) loop
    if jsonb_typeof(item) = 'object' and app_private.roteiro_is_entity(item->>'entidade') then
      result := app_private.apply_roteiro_change(item);
    elsif app_private.is_ficha_archive(item) then
      result := app_private.apply_ficha_archive(item);
    else
      kept := kept || jsonb_build_array(item);
      continue;
    end if;
    accepted := accepted || coalesce(result->'aceitos','[]'::jsonb);
    rejected := rejected || coalesce(result->'recusados','[]'::jsonb);
  end loop;
  if jsonb_array_length(kept) > 0 or jsonb_array_length(p_changes) = 0 then
    result := app_private._mv_apply_sync_batch_before_visit_templates(kept);
    accepted := accepted || coalesce(result->'aceitos','[]'::jsonb);
    rejected := rejected || coalesce(result->'recusados','[]'::jsonb);
  end if;
  return jsonb_build_object('aceitos',accepted,'recusados',rejected);
end $$;
revoke all on function public.apply_sync_batch(jsonb) from public,anon,service_role,
  saniflow_billing_worker,saniflow_document_validator,saniflow_evidence_validator;
grant execute on function public.apply_sync_batch(jsonb) to authenticated;

alter function public.apply_portal_change(jsonb) rename to _mv_apply_portal_change_before_visit_templates;
alter function public._mv_apply_portal_change_before_visit_templates(jsonb) set schema app_private;
revoke all on function app_private._mv_apply_portal_change_before_visit_templates(jsonb) from public,anon,authenticated,service_role,
  saniflow_billing_worker,saniflow_document_validator,saniflow_evidence_validator;
create function public.apply_portal_change(p_change jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  if jsonb_typeof(p_change) = 'object' and app_private.roteiro_is_entity(p_change->>'entidade') then
    if auth.uid() is null or not app_private.has_active_session() then
      raise exception using errcode='28000',message='active session required';
    end if;
    -- O navegador nunca escolhe o autor; o modelo não tem unidade nem trilha por unidade.
    if p_change ? 'autorId' then raise exception using errcode='22023',message='invalid portal change shape'; end if;
    return app_private.apply_roteiro_change(p_change);
  end if;
  return app_private._mv_apply_portal_change_before_visit_templates(p_change);
end $$;
revoke all on function public.apply_portal_change(jsonb) from public,anon,service_role,
  saniflow_billing_worker,saniflow_document_validator,saniflow_evidence_validator;
grant execute on function public.apply_portal_change(jsonb) to authenticated;

-- Modelos da organização para os snapshots do app e do portal. O modelo do
-- sistema (RDC 216) é acrescentado pela API.
create function public.visit_templates_json(p_organization_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not app_private.has_active_session() then raise exception using errcode='28000',message='active session required'; end if;
  if not app_private.is_organization_member(p_organization_id) then
    raise exception using errcode='42501',message='organization access denied';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',t.record_id::text,'versao',t.version,'atualizadoEm',t.updated_at,
      'corpo',t.body || jsonb_build_object('id',t.record_id::text)) order by t.updated_at, t.record_id)
    from public.visit_templates t where t.organization_id = p_organization_id and not t.is_deleted),'[]'::jsonb);
end $$;
revoke all on function public.visit_templates_json(uuid) from public,anon,service_role,
  saniflow_billing_worker,saniflow_document_validator,saniflow_evidence_validator;
grant execute on function public.visit_templates_json(uuid) to authenticated;

revoke all on function app_private.roteiro_is_entity(text), app_private.roteiro_text_ok(jsonb,integer,integer),
  app_private.roteiro_absent(jsonb), app_private.valid_roteiro_item(jsonb), app_private.roteiro_items_consistent(jsonb),
  app_private.roteiro_contract_error(jsonb,uuid), app_private.valid_itens_extras(jsonb), app_private.resposta_coerente(jsonb,jsonb),
  app_private.visit_item_for_response(uuid,jsonb,text),
  app_private._mv_record_contract_before_visit_templates(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid),
  app_private.record_contract_error(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid),
  app_private.roteiro_rejection(text,text,bigint), app_private.apply_roteiro_change(jsonb),
  app_private.apply_ficha_archive(jsonb), app_private.is_ficha_archive(jsonb)
  from public,anon,authenticated,service_role,saniflow_billing_worker,saniflow_document_validator,saniflow_evidence_validator;

comment on function public.apply_sync_batch(jsonb) is
'Modelos de visita (roteiro) e arquivamento de ficha antes do núcleo; demais entidades seguem a cadeia anterior sem mudança.';
comment on function public.visit_templates_json(uuid) is
'Modelos de visita da organização ({id, versao, atualizadoEm, corpo}), para qualquer membro ativo. Sem o modelo do sistema.';
commit;
