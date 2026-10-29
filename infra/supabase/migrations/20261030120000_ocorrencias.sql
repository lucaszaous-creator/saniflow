-- G8 · Ocorrências e reclamações (docs/varredura-concorrentes-2026-10-28.md).
--
-- Tipo sincronizado novo, `ocorrencia`: a equipe da cozinha registra sem sinal
-- no app (o id nasce quando o formulário abre) e a gestão investiga no portal.
-- Não reaproveita `nao_conformidade` porque a NC exige uma visita
-- (REGISTRO_PAI_NAO_ENCONTRADO sem `visitaId`): uma reclamação de cliente ou uma
-- falta de energia acontece fora de visita.
--
-- Acesso: toda pessoa com acesso à unidade lê (equipe, cliente e gestão); a
-- equipe da cozinha e a gestão registram. Não pede módulo novo na liberação de
-- acesso: `ocorrencias` é um módulo implícito de quem tem a unidade.
--
-- Regras no servidor (o portal e o app só repetem para avisar antes):
--   * categoria fixa; descrição de 10 a 2000 caracteres; datas em milissegundos;
--   * nasce ABERTA, sem notas, sem conclusão e sem ação;
--   * grafo: ABERTA -> EM_INVESTIGACAO -> ENCERRADA, com volta
--     EM_INVESTIGACAO -> ABERTA; toda mudança de situação é da gestão
--     (responsável técnica ou nutricionista); encerrar exige conclusão
--     (10 a 2000 caracteres); encerrada não muda mais (OCORRENCIA_ENCERRADA);
--   * categoria, descrição, quando aconteceu, quando foi registrada, unidade e
--     autoria não mudam depois de criadas (OCORRENCIA_IMUTAVEL);
--   * lotes envolvidos: até 20, da mesma unidade e não excluídos; depois de
--     criada, só a gestão liga ou desliga lotes e define a ação corretiva;
--   * `notas`, `encerradaPor*` e `encerradaEmMillis` são do servidor: o cliente
--     manda `novaNota` (texto) e o gatilho acrescenta a nota com quem está na
--     sessão e a hora do banco. Mudança de situação, de lotes e de ação também
--     entra na linha do tempo, sempre com a autoria da sessão (T4);
--   * excluir é só da gestão, como na T3; o histórico fica.
--
-- Fotos ficam para a fase 2: as evidências de hoje são presas a uma visita
-- (app_private.evidence_uploads.visit_id, caminho e leitura pela visita).
--
-- Mostrar ao proprietário antes de rodar em banco real.
begin;

-- ---------------------------------------------------------------------------
-- Tipo novo nas listas de entidades
-- ---------------------------------------------------------------------------
alter table public.synced_records drop constraint synced_records_entity_check;
alter table public.synced_records add constraint synced_records_entity_check check(entity in(
  'produto','equipamento','local','insumo','ficha_tecnica','lote','movimento_de_lote',
  'medicao','resfriamento','visita','resposta_de_visita','nao_conformidade','documento','compromisso','anexo',
  'ocorrencia'));
alter table public.record_versions drop constraint record_versions_entity_check;
alter table public.record_versions add constraint record_versions_entity_check check(entity in(
  'produto','equipamento','local','insumo','ficha_tecnica','lote','movimento_de_lote',
  'medicao','resfriamento','visita','resposta_de_visita','nao_conformidade','documento','compromisso','anexo',
  'ocorrencia'));
-- A trilha do app (append_audit_events) e a do portal (apply_portal_change)
-- gravam eventos da ocorrência.
alter table public.audit_events drop constraint audit_events_entity_check;
alter table public.audit_events add constraint audit_events_entity_check check(entity in(
  'produto','equipamento','local','unidade','profissional','insumo','ficha_tecnica',
  'lote','movimento_de_lote','medicao','resfriamento','visita',
  'resposta_de_visita','nao_conformidade','documento','anexo','compromisso',
  'ocorrencia'));

create or replace function app_private.normalize_entity(p_value text)
returns text language sql immutable security definer set search_path = '' as $$
    select case regexp_replace(lower(coalesce(p_value, '')), '[^a-z0-9]', '', 'g')
        when 'produto' then 'produto'
        when 'equipamento' then 'equipamento'
        when 'local' then 'local'
        when 'insumo' then 'insumo'
        when 'unidade' then 'unidade'
        when 'profissional' then 'profissional'
        when 'fichatecnica' then 'ficha_tecnica'
        when 'lote' then 'lote'
        when 'movimentodelote' then 'movimento_de_lote'
        when 'medicao' then 'medicao'
        when 'resfriamento' then 'resfriamento'
        when 'visita' then 'visita'
        when 'respostadevisita' then 'resposta_de_visita'
        when 'naoconformidade' then 'nao_conformidade'
        when 'documento' then 'documento'
        when 'anexo' then 'anexo'
        when 'compromisso' then 'compromisso'
        when 'ocorrencia' then 'ocorrencia'
        else null
    end;
$$;

-- Mesmo corpo de 20261003015000, mais a ocorrência. CREATE OR REPLACE mantém o
-- OID: o snapshot e o C1, que chamam esta função, continuam ligados a ela.
create or replace function app_private.module_for_entity(p_entity text)
returns text language sql immutable security invoker
return case p_entity
    when 'produto' then 'validades'
    when 'equipamento' then 'temperaturas'
    when 'local' then 'etiquetagem'
    when 'insumo' then 'fichas'
    when 'unidade' then 'equipe'
    when 'profissional' then 'equipe'
    when 'ficha_tecnica' then 'fichas'
    when 'lote' then 'validades'
    when 'movimento_de_lote' then 'validades'
    when 'medicao' then 'temperaturas'
    when 'resfriamento' then 'temperaturas'
    when 'visita' then 'visitas'
    when 'resposta_de_visita' then 'visitas'
    when 'nao_conformidade' then 'visitas'
    when 'documento' then 'documentos'
    when 'anexo' then 'documentos'
    when 'compromisso' then 'agenda'
    when 'ocorrencia' then 'ocorrencias'
    else null
end;

-- Leitura: `ocorrencias` vale para todo vínculo ativo com a unidade (equipe e
-- cliente). Mesmo corpo de 20261003011000, mais o módulo implícito.
create or replace function app_private.effective_read_modules(p_modules text[]) returns text[]
language sql immutable set search_path='' as $$
  select coalesce(array_agg(distinct module order by module),array[]::text[]) from unnest(
    coalesce(p_modules,array[]::text[])
    ||case when 'etiquetagem'=any(p_modules) then array['validades'] else array[]::text[] end
    ||case when 'rotulagem'=any(p_modules) then array['fichas'] else array[]::text[] end
    ||array['ocorrencias']) module;
$$;

-- Gravação: a equipe da cozinha com acesso ativo à unidade registra
-- ocorrência sem módulo específico. Mesmo corpo de 20261003006000, mais isso.
create or replace function app_private.can_write_unit(p_unit_id uuid, p_module text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
    select app_private.has_active_session() and (auth.uid() is not null and exists (
        select 1
        from public.units u
        join public.organizations o on o.id = u.organization_id
        join public.organization_memberships om
          on om.organization_id = u.organization_id and om.user_id = auth.uid()
        where u.id = p_unit_id and u.active and o.status = 'active' and om.status = 'active'
          and (
              om.role in ('responsavelTecnica', 'nutricionista')
              or (
                  om.role = 'equipeCozinha'
                  and exists (
                      select 1 from public.unit_memberships um
                      where um.organization_id = u.organization_id and um.unit_id = u.id
                        and um.user_id = auth.uid() and um.active
                        and (p_module = any(um.modules) or p_module = 'ocorrencias')
                  )
              )
          )
    ));
$$;

-- ---------------------------------------------------------------------------
-- Contrato da ocorrência
-- ---------------------------------------------------------------------------
create function app_private.ocorrencia_texto_opcional(p_value jsonb) returns boolean
language sql immutable set search_path='' as $$
  select coalesce(jsonb_typeof(p_value),'null')='null'
    or (jsonb_typeof(p_value)='string' and char_length(btrim(p_value #>> '{}')) between 1 and 2000);
$$;

create function app_private.ocorrencia_lotes(p_value jsonb) returns jsonb
language sql immutable set search_path='' as $$
  select case when jsonb_typeof(p_value)='array' then p_value else '[]'::jsonb end;
$$;

create function app_private.ocorrencia_contract_error(p_body jsonb,p_old jsonb,
  p_organization uuid,p_unit uuid) returns text
language plpgsql stable security invoker set search_path='' as $$
declare manager boolean; antes text; depois text; k text;
begin
  if coalesce(p_body->>'categoria','') not in('RECLAMACAO_CLIENTE','SUSPEITA_DTA','CORPO_ESTRANHO','FALTA_ENERGIA_AGUA','OUTRO')
     or jsonb_typeof(p_body->'categoria') is distinct from 'string'
     or jsonb_typeof(p_body->'descricao') is distinct from 'string'
     or char_length(btrim(p_body->>'descricao')) not between 10 and 2000
     or jsonb_typeof(p_body->'ocorridoEmMillis') is distinct from 'number'
     or coalesce(app_private.try_bigint(p_body->>'ocorridoEmMillis'),-1) not between 0 and 4102444800000
     or jsonb_typeof(p_body->'registradoEmMillis') is distinct from 'number'
     or coalesce(app_private.try_bigint(p_body->>'registradoEmMillis'),-1) not between 0 and 4102444800000
     or jsonb_typeof(p_body->'situacao') is distinct from 'string'
     or p_body->>'situacao' not in('ABERTA','EM_INVESTIGACAO','ENCERRADA')
     or not app_private.ocorrencia_texto_opcional(p_body->'conclusao')
     or not app_private.ocorrencia_texto_opcional(p_body->'acaoCorretiva')
     or not app_private.ocorrencia_texto_opcional(p_body->'novaNota')
     or (coalesce(jsonb_typeof(p_body->'acaoPrazoIso'),'null')<>'null'
         and (jsonb_typeof(p_body->'acaoPrazoIso')<>'string' or p_body->>'acaoPrazoIso' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
              or not app_private.valid_record_time(p_body->>'acaoPrazoIso')))
     or (coalesce(jsonb_typeof(p_body->'lotesIds'),'null')<>'null'
         and (jsonb_typeof(p_body->'lotesIds')<>'array' or jsonb_array_length(p_body->'lotesIds')>20
              or exists(select 1 from jsonb_array_elements(p_body->'lotesIds') e where app_private.json_uuid(e) is null)
              or (select count(distinct app_private.json_uuid(e)) from jsonb_array_elements(p_body->'lotesIds') e)
                 <>jsonb_array_length(p_body->'lotesIds')))
     or (coalesce(jsonb_typeof(p_body->'notas'),'null')<>'null' and jsonb_typeof(p_body->'notas')<>'array') then
    return 'OCORRENCIA_INVALIDA';
  end if;

  -- Lotes novos precisam existir na mesma unidade.
  if exists(select 1 from jsonb_array_elements(app_private.ocorrencia_lotes(p_body->'lotesIds')) e
      where not app_private.ocorrencia_lotes(p_old->'lotesIds') @> jsonb_build_array(e)
        and not exists(select 1 from public.synced_records r where r.organization_id=p_organization
          and r.unit_id=p_unit and r.entity='lote' and r.record_id=app_private.json_uuid(e) and not r.is_deleted)) then
    return 'OCORRENCIA_LOTE_INVALIDO';
  end if;

  if p_old is null then
    if p_body->>'situacao'<>'ABERTA'
       or app_private.ocorrencia_lotes(p_body->'notas')<>'[]'::jsonb
       or coalesce(jsonb_typeof(p_body->'novaNota'),'null')<>'null'
       or coalesce(jsonb_typeof(p_body->'conclusao'),'null')<>'null'
       or coalesce(jsonb_typeof(p_body->'acaoCorretiva'),'null')<>'null'
       or coalesce(jsonb_typeof(p_body->'acaoPrazoIso'),'null')<>'null'
       or coalesce(jsonb_typeof(p_body->'encerradaPorId'),'null')<>'null'
       or coalesce(jsonb_typeof(p_body->'encerradaPorNome'),'null')<>'null'
       or coalesce(jsonb_typeof(p_body->'encerradaEmMillis'),'null')<>'null' then
      return 'OCORRENCIA_INVALIDA';
    end if;
    return null;
  end if;

  antes:=p_old->>'situacao';depois:=p_body->>'situacao';
  if antes='ENCERRADA' then
    if p_body is distinct from p_old then return 'OCORRENCIA_ENCERRADA'; end if;
    return null;
  end if;
  foreach k in array array['categoria','descricao','ocorridoEmMillis','registradoEmMillis','unidadeId',
    'autorId','autorNome','autorRegistro'] loop
    if p_body->k is distinct from p_old->k then return 'OCORRENCIA_IMUTAVEL'; end if;
  end loop;
  foreach k in array array['notas','encerradaPorId','encerradaPorNome','encerradaEmMillis'] loop
    if p_body->k is distinct from p_old->k then return 'OCORRENCIA_INVALIDA'; end if;
  end loop;
  manager:=coalesce(app_private.is_organization_manager(p_organization),false);
  if not manager and (depois is distinct from antes
      or app_private.ocorrencia_lotes(p_body->'lotesIds') is distinct from app_private.ocorrencia_lotes(p_old->'lotesIds')
      or p_body->'acaoCorretiva' is distinct from p_old->'acaoCorretiva'
      or p_body->'acaoPrazoIso' is distinct from p_old->'acaoPrazoIso') then
    return 'SEM_PERMISSAO';
  end if;
  if depois is distinct from antes and (antes,depois) not in(('ABERTA','EM_INVESTIGACAO'),
      ('EM_INVESTIGACAO','ABERTA'),('EM_INVESTIGACAO','ENCERRADA')) then
    return 'OCORRENCIA_TRANSICAO_INVALIDA';
  end if;
  if depois='ENCERRADA' then
    if char_length(btrim(coalesce(p_body->>'conclusao','')))<10 then return 'OCORRENCIA_CONCLUSAO_OBRIGATORIA'; end if;
  elsif coalesce(jsonb_typeof(p_body->'conclusao'),'null')<>'null' then
    return 'OCORRENCIA_INVALIDA';
  end if;
  return null;
end $$;

alter function app_private.record_contract_error(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid)
  rename to _oc_record_contract_before_ocorrencias;
create function app_private.record_contract_error(p_entity text,p_body jsonb,p_old jsonb,
  p_organization uuid,p_unit uuid,p_record uuid,p_type text,p_actor uuid) returns text
language plpgsql stable security invoker set search_path='' as $$
declare problem text;
begin
  problem:=app_private._oc_record_contract_before_ocorrencias(p_entity,p_body,p_old,p_organization,p_unit,p_record,p_type,p_actor);
  if problem is not null or p_entity<>'ocorrencia' then return problem; end if;
  -- Criação repetida (C1) chega com o registro já gravado em p_old: vale como
  -- criação, e o núcleo decide entre "já aplicado" e REGISTRO_JA_EXISTE.
  return app_private.ocorrencia_contract_error(p_body,case when p_type='CRIACAO' then null else p_old end,p_organization,p_unit);
end $$;

-- ---------------------------------------------------------------------------
-- Linha do tempo do servidor
-- ---------------------------------------------------------------------------
-- Roda na gravação do registro (criação e atualização aceitas pelo núcleo). A
-- repetição do mesmo envio é reconhecida pelo núcleo antes de chegar aqui, então
-- uma nota nunca entra duas vezes. A versão em record_versions guarda o pedido
-- como chegou; a nota com autoria e hora do banco fica no registro.
create function app_private.ocorrencia_linha_do_tempo() returns trigger
language plpgsql security definer set search_path='' as $$
declare anterior jsonb; notas jsonb; nota jsonb; texto text; antes text; depois text; nome text; agora bigint;
begin
  if new.entity<>'ocorrencia' or new.is_deleted then return new; end if;
  anterior:=case when tg_op='UPDATE' then old.body end;
  notas:=case when jsonb_typeof(anterior->'notas')='array' then anterior->'notas' else '[]'::jsonb end;
  texto:=nullif(btrim(new.body->>'novaNota'),'');
  antes:=anterior->>'situacao';depois:=new.body->>'situacao';
  agora:=floor(extract(epoch from statement_timestamp())*1000)::bigint;
  select nullif(btrim(p.display_name),'') into nome from public.profiles p where p.id=auth.uid();
  if anterior is not null then
    nota:=jsonb_build_object('id',new.last_change_id,'emMillis',agora,'autorId',auth.uid(),'autorNome',coalesce(nome,'Equipe'));
    if texto is not null then nota:=nota||jsonb_build_object('texto',texto); end if;
    if antes is distinct from depois then nota:=nota||jsonb_build_object('situacao',depois,'situacaoAnterior',antes); end if;
    if app_private.ocorrencia_lotes(new.body->'lotesIds') is distinct from app_private.ocorrencia_lotes(anterior->'lotesIds') then
      nota:=nota||jsonb_build_object('lotesIds',app_private.ocorrencia_lotes(new.body->'lotesIds')); end if;
    if new.body->'acaoCorretiva' is distinct from anterior->'acaoCorretiva'
       or new.body->'acaoPrazoIso' is distinct from anterior->'acaoPrazoIso' then
      nota:=nota||jsonb_build_object('acaoCorretiva',new.body->'acaoCorretiva','acaoPrazoIso',new.body->'acaoPrazoIso'); end if;
    if nota ?| array['texto','situacao','lotesIds','acaoCorretiva'] then notas:=notas||jsonb_build_array(nota); end if;
  end if;
  new.body:=(new.body-'novaNota')||jsonb_build_object('notas',notas);
  if depois='ENCERRADA' and antes is distinct from 'ENCERRADA' then
    new.body:=new.body||jsonb_build_object('encerradaPorId',auth.uid(),'encerradaPorNome',coalesce(nome,'Equipe'),'encerradaEmMillis',agora);
  end if;
  return new;
end $$;
create trigger ocorrencia_linha_do_tempo before insert or update on public.synced_records
for each row when (new.entity='ocorrencia') execute function app_private.ocorrencia_linha_do_tempo();

-- ---------------------------------------------------------------------------
-- Exclusão só pela gestão (como a T3)
-- ---------------------------------------------------------------------------
alter function public.apply_sync_batch(jsonb) rename to _oc_apply_sync_batch_before_ocorrencias;
alter function public._oc_apply_sync_batch_before_ocorrencias(jsonb) set schema app_private;
revoke all on function app_private._oc_apply_sync_batch_before_ocorrencias(jsonb) from public,anon,authenticated,service_role,
  saniflow_billing_worker,saniflow_document_validator,saniflow_evidence_validator;
create function public.apply_sync_batch(p_changes jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare item jsonb; kept jsonb:='[]'; rejected jsonb:='[]'; result jsonb; org uuid;
begin
  if not app_private.has_active_session() then raise exception using errcode='28000',message='active session required'; end if;
  if p_changes is null or jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes)>50 then
    return app_private._oc_apply_sync_batch_before_ocorrencias(p_changes);
  end if;
  for org in select organization_id from public.organization_memberships
    where user_id=auth.uid() and status='active' order by organization_id loop
    perform pg_advisory_xact_lock(hashtextextended(org::text,0));
  end loop;
  for item in select value from jsonb_array_elements(p_changes) loop
    if jsonb_typeof(item)='object'
      and regexp_replace(upper(coalesce(item->>'tipo','')),'[^A-Z0-9]','','g')='EXCLUSAO'
      and app_private.normalize_entity(item->>'entidade')='ocorrencia'
      and exists(select 1 from public.synced_records r
        where r.entity='ocorrencia' and r.record_id=app_private.try_uuid(item->>'registroId')
          and app_private.can_read_record(r.unit_id,r.entity)
          and not coalesce(app_private.is_organization_manager(r.organization_id),false)) then
      rejected:=rejected||jsonb_build_array(jsonb_build_object('id',coalesce(item->>'id',''),'motivo','SEM_PERMISSAO'));
      continue;
    end if;
    kept:=kept||jsonb_build_array(item);
  end loop;
  if jsonb_array_length(kept)=0 and jsonb_array_length(p_changes)>0 then
    return jsonb_build_object('aceitos','[]'::jsonb,'recusados',rejected);
  end if;
  result:=app_private._oc_apply_sync_batch_before_ocorrencias(kept);
  return jsonb_build_object('aceitos',coalesce(result->'aceitos','[]'::jsonb),
    'recusados',rejected||coalesce(result->'recusados','[]'::jsonb));
end $$;
revoke all on function public.apply_sync_batch(jsonb) from public,anon,service_role,
  saniflow_billing_worker,saniflow_document_validator,saniflow_evidence_validator;
grant execute on function public.apply_sync_batch(jsonb) to authenticated;

revoke all on function app_private.ocorrencia_texto_opcional(jsonb), app_private.ocorrencia_lotes(jsonb),
  app_private.ocorrencia_contract_error(jsonb,jsonb,uuid,uuid),
  app_private._oc_record_contract_before_ocorrencias(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid),
  app_private.record_contract_error(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid),
  app_private.ocorrencia_linha_do_tempo()
  from public,anon,authenticated,service_role,saniflow_billing_worker,saniflow_document_validator,saniflow_evidence_validator;

comment on function public.apply_sync_batch(jsonb) is
'Ocorrências (20261030120000): exclusão só pela gestão; as demais entidades seguem a cadeia anterior sem mudança.';
comment on function app_private.ocorrencia_linha_do_tempo() is
'Linha do tempo da ocorrência: novaNota, mudança de situação, de lotes e de ação viram nota com a autoria da sessão e a hora do banco; encerradaPor* também.';
commit;
