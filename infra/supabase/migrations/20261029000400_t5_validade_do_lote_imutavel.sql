-- T5 (rodada de testes de 28/10/2026): a validade do lote (venceEmIso) fica
-- imutável depois de criada, como o código e o instante de manipulação. O
-- mesmo instante escrito de outro jeito (ISO Z ou horário local da unidade)
-- continua aceito, para a baixa enviada por outra plataforma.
begin;
alter function app_private.record_contract_error(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid)
  rename to _t5_record_contract_before_lot_expiry_lock;
create function app_private.record_contract_error(p_entity text,p_body jsonb,p_old jsonb,
  p_organization uuid,p_unit uuid,p_record uuid,p_type text,p_actor uuid) returns text
language plpgsql stable security invoker set search_path='' as $$
declare zone text;
begin
  if p_entity='lote' and p_old is not null and jsonb_typeof(p_body)='object'
    and p_body->'venceEmIso' is distinct from p_old->'venceEmIso' then
    zone:=app_private.lot_snapshot_zone(p_organization,p_unit,p_old);
    if app_private.lot_instant(p_body->>'venceEmIso',zone) is null
      or app_private.lot_instant(p_body->>'venceEmIso',zone)
         is distinct from app_private.lot_instant(p_old->>'venceEmIso',zone) then
      return 'LOTE_VALIDADE_IMUTAVEL';
    end if;
  end if;
  return app_private._t5_record_contract_before_lot_expiry_lock(p_entity,p_body,p_old,p_organization,p_unit,p_record,p_type,p_actor);
end $$;
revoke all on function app_private._t5_record_contract_before_lot_expiry_lock(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid),
  app_private.record_contract_error(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid)
  from public,anon,authenticated,service_role,
    saniflow_document_validator,saniflow_evidence_validator,saniflow_billing_worker;
commit;
