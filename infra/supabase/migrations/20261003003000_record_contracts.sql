-- Validation also applies to direct Supabase RPC calls, without trusting the UI.
begin;
create function app_private.valid_record_time(p_value text)
returns boolean language plpgsql immutable security invoker set search_path = '' as $$
begin
    if p_value is null or p_value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}(T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]{1,9})?)?)?$' then return false; end if;
    return p_value::timestamp between '1970-01-01'::timestamp and '2100-12-31 23:59:59'::timestamp;
exception when invalid_datetime_format or datetime_field_overflow then return false;
end;
$$;

create function app_private.has_financial_assertion(p_value jsonb)
returns boolean language plpgsql immutable security invoker set search_path = '' as $$
declare k text; v jsonb;
begin
    if jsonb_typeof(p_value)='object' then
        for k,v in select key,value from jsonb_each(p_value) loop
            if (lower(k) ~ '(pre[cç]o|price|custo|cost|margem|margin|cmv)' and v<>'null'::jsonb)
                or app_private.has_financial_assertion(v) then return true; end if;
        end loop;
    elsif jsonb_typeof(p_value)='array' then
        for v in select value from jsonb_array_elements(p_value) loop
            if app_private.has_financial_assertion(v) then return true; end if;
        end loop;
    end if;
    return false;
end;
$$;

create function app_private.record_contract_error(p_entity text,p_body jsonb,p_old jsonb,
    p_organization uuid,p_unit uuid,p_record uuid,p_type text,p_actor uuid)
returns text language plpgsql stable security invoker set search_path = '' as $$
declare k text; v jsonb; parent jsonb; n numeric;
begin
    if p_body is null or jsonb_typeof(p_body)<>'object' then return 'DADOS_INVALIDOS'; end if;
    if p_body ? 'id' and p_entity<>'resposta_de_visita'
        and app_private.json_uuid(p_body->'id') is distinct from p_record then return 'IDENTIFICADOR_INVALIDO'; end if;
    if p_entity='produto' then
        if jsonb_typeof(p_body->'nome') is distinct from 'string'
            or length(btrim(p_body->>'nome')) not between 1 and 160
            or jsonb_typeof(p_body->'ativo') is distinct from 'boolean'
            or jsonb_typeof(p_body->'regras') is distinct from 'object'
            or (p_body->>'categoria' is not null and (jsonb_typeof(p_body->'categoria')<>'string' or length(p_body->>'categoria')>160)) then return 'PRODUTO_INVALIDO'; end if;
        for k,v in select key,value from jsonb_each(p_body->'regras') loop
            if k not in ('CONGELADO','RESFRIADO','AMBIENTE','DESCONGELAMENTO')
                or jsonb_typeof(v)<>'object' or jsonb_typeof(v->'quantidade') is distinct from 'number'
                or coalesce(app_private.try_bigint(v->>'quantidade'),0) not between 1 and 36500
                or coalesce(v->>'unidade','') not in ('HORAS','DIAS')
                or coalesce(v->>'base','') not in ('MANIPULACAO','PRODUCAO','ABERTURA','FIM_DO_DESCONGELAMENTO')
                or (v->>'observacao' is not null and (jsonb_typeof(v->'observacao')<>'string' or length(v->>'observacao')>2000)) then return 'PRODUTO_INVALIDO'; end if;
        end loop;
    elsif p_entity='lote' then
        if jsonb_typeof(p_body->'nomeDoProduto') is distinct from 'string' or length(btrim(p_body->>'nomeDoProduto')) not between 1 and 160
            or jsonb_typeof(p_body->'codigo') is distinct from 'string' or length(btrim(p_body->>'codigo')) not between 1 and 100
            or jsonb_typeof(p_body->'quantidade') is distinct from 'number'
            or coalesce(app_private.try_numeric(p_body->>'quantidade'),0)<=0 or app_private.try_numeric(p_body->>'quantidade')>1000000000
            or coalesce(p_body->>'unidadeDeMedida','') not in ('GRAMA','QUILO','MILILITRO','LITRO','UNIDADE')
            or coalesce(p_body->>'conservacao','') not in ('CONGELADO','RESFRIADO','AMBIENTE','DESCONGELAMENTO')
            or not app_private.valid_record_time(p_body->>'manipuladoEmIso') or not app_private.valid_record_time(p_body->>'venceEmIso')
            or jsonb_typeof(p_body->'regraSugerida') is distinct from 'boolean'
            or not exists(select 1 from public.synced_records r where r.organization_id=p_organization and r.unit_id=p_unit
                and r.entity='produto' and r.record_id=app_private.json_uuid(p_body->'produtoId') and not r.is_deleted)
            or (p_body->>'localId' is not null and not exists(select 1 from public.synced_records r
                where r.organization_id=p_organization and r.unit_id=p_unit and r.entity='local'
                    and r.record_id=app_private.json_uuid(p_body->'localId') and not r.is_deleted)) then return 'LOTE_INVALIDO'; end if;
        if (p_body->>'venceEmIso')::timestamp<(p_body->>'manipuladoEmIso')::timestamp then return 'LOTE_INVALIDO'; end if;
        if p_type='CRIACAO' and p_body->>'autorId' is not null
            and app_private.json_uuid(p_body->'autorId') is distinct from p_actor then return 'AUTORIA_INVALIDA'; end if;
    elsif p_entity='documento' then
        if jsonb_typeof(p_body->'titulo') is distinct from 'string' or jsonb_typeof(p_body->'tipo') is distinct from 'string'
            or jsonb_typeof(p_body->'versao') is distinct from 'number'
            or jsonb_typeof(p_body->'emitidoEmIso') is distinct from 'string'
            or (p_body->>'venceEmIso' is not null and jsonb_typeof(p_body->'venceEmIso')<>'string')
            or (p_body->>'arquivoCaminho' is not null and jsonb_typeof(p_body->'arquivoCaminho')<>'string')
            or (p_body->>'arquivoNome' is not null and jsonb_typeof(p_body->'arquivoNome')<>'string') then return 'DOCUMENTO_INVALIDO'; end if;
        -- Existing core also validates dates/order, versions and immutable metadata.
    elsif p_entity='compromisso' then
        if jsonb_typeof(p_body->'duracaoEmMinutos') is distinct from 'number'
            or jsonb_typeof(p_body->'quando') is distinct from 'string'
            or jsonb_typeof(p_body->'tipo') is distinct from 'string' or jsonb_typeof(p_body->'situacao') is distinct from 'string'
            or (p_body->>'observacao' is not null and jsonb_typeof(p_body->'observacao')<>'string')
            or not app_private.valid_record_time(p_body->>'quando') then return 'COMPROMISSO_INVALIDO'; end if;
        if not app_private.is_organization_manager(p_organization) then
            if app_private.json_uuid(p_body->'profissionalId') is distinct from p_actor
                or (p_old is not null and (p_old-array['situacao']::text[]) is distinct from (p_body-array['situacao']::text[])) then return 'SEM_PERMISSAO'; end if;
        end if;
    elsif p_entity='visita' then
        if jsonb_typeof(p_body->'roteiroId') is distinct from 'string' or length(btrim(p_body->>'roteiroId')) not between 1 and 120
            or app_private.json_uuid(p_body->'donoId') is null
            or jsonb_typeof(p_body->'iniciadaEmMillis') is distinct from 'number'
            or coalesce(app_private.try_bigint(p_body->>'iniciadaEmMillis'),-1) not between 0 and 4102444800000
            or coalesce(p_body->>'situacao','') not in ('RASCUNHO','EM_ANDAMENTO','ENCERRADA','SINCRONIZADA')
            or (p_body->>'score' is not null and (jsonb_typeof(p_body->'score')<>'number' or coalesce(app_private.try_bigint(p_body->>'score'),-1) not between 0 and 100))
            or (p_body->>'encerradaEmMillis' is not null and (jsonb_typeof(p_body->'encerradaEmMillis')<>'number'
                or coalesce(app_private.try_bigint(p_body->>'encerradaEmMillis'),-1) not between 0 and 4102444800000
                or app_private.try_bigint(p_body->>'encerradaEmMillis')<app_private.try_bigint(p_body->>'iniciadaEmMillis')))
            or (p_body->>'situacao' in ('ENCERRADA','SINCRONIZADA') and p_body->>'encerradaEmMillis' is null) then return 'VISITA_INVALIDA'; end if;
        if (p_type='CRIACAO' and app_private.json_uuid(p_body->'donoId') is distinct from p_actor)
            or (p_old is not null and p_old->'donoId' is distinct from p_body->'donoId')
            or (p_body->>'situacao' in ('ENCERRADA','SINCRONIZADA') and app_private.json_uuid(p_body->'donoId') is distinct from p_actor) then return 'SEM_PERMISSAO'; end if;
        if p_old->>'encerradaEmMillis' is not null and p_old is distinct from p_body then return 'VISITA_ENCERRADA'; end if;
    elsif p_entity='resposta_de_visita' then
        select r.body into parent from public.synced_records r where r.organization_id=p_organization
            and r.unit_id=p_unit and r.entity='visita' and r.record_id=app_private.json_uuid(p_body->'visitaId') and not r.is_deleted;
        if parent is null then return 'REGISTRO_PAI_NAO_ENCONTRADO'; end if;
        if jsonb_typeof(p_body->'anexos') is distinct from 'array' then return 'RESPOSTA_INVALIDA'; end if;
        if jsonb_typeof(p_body->'itemId') is distinct from 'string'
            or app_private.response_item_uuid(p_body->>'itemId') is null
            or coalesce(p_body->>'resposta','') not in ('CONFORME','NAO_CONFORME','NAO_SE_APLICA')
            or (p_body->>'comentario' is not null and (jsonb_typeof(p_body->'comentario')<>'string' or length(p_body->>'comentario')>2000))
            or jsonb_array_length(p_body->'anexos')>20
            or exists(select 1 from jsonb_array_elements(p_body->'anexos') attachment where app_private.json_uuid(attachment) is null)
            or jsonb_typeof(p_body->'respondidoEmMillis') is distinct from 'number'
            or coalesce(app_private.try_bigint(p_body->>'respondidoEmMillis'),-1) not between 0 and 4102444800000
            or app_private.try_bigint(p_body->>'respondidoEmMillis')<app_private.try_bigint(parent->>'iniciadaEmMillis')
            or (parent->>'encerradaEmMillis' is not null and app_private.try_bigint(p_body->>'respondidoEmMillis')>app_private.try_bigint(parent->>'encerradaEmMillis')) then return 'RESPOSTA_INVALIDA'; end if;
    end if;
    return null;
end;
$$;
revoke all on function app_private.valid_record_time(text),app_private.has_financial_assertion(jsonb),
    app_private.record_contract_error(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid) from public,anon,authenticated,service_role;
commit;
