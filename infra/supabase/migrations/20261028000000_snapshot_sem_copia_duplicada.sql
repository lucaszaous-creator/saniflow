-- Um caminho só para o snapshot.
-- O PostgreSQL próprio (20261014000000) trouxe uma cópia serializada de cada
-- registro em app_private.snapshot_payloads, mantida por gatilho. A main já
-- tinha resolvido o mesmo custo com as colunas geradas body_wire e
-- body_without_costs_wire (20261027000000), e é essa versão de
-- portal_snapshot_json_inner que vale. A cópia ficou sem leitor: dobrava o
-- trabalho de cada gravação e ocupava o cache do banco (shared_buffers), o que
-- deixava o snapshot sob carga até 5 vezes mais lento no CI.
begin;
drop trigger if exists refresh_snapshot_payload on public.synced_records;
drop function if exists app_private.refresh_snapshot_payload();
drop table if exists app_private.snapshot_payloads cascade;
drop function if exists app_private.snapshot_record_wire_v1(uuid,uuid,bigint,jsonb,timestamptz);
commit;
