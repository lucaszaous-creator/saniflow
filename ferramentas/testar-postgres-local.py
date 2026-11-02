"""Testa migrations e RLS em cluster PostgreSQL descartável no loopback.

Não usa o serviço PostgreSQL existente nem Supabase remoto. Reproduz somente
as interfaces SQL mínimas de auth/storage; não testa GoTrue, PostgREST ou Storage
HTTP. A pasta fica em tmp/ para inspeção e o cluster é parado ao final.
"""
import argparse
import datetime
from concurrent.futures import ThreadPoolExecutor
import json
import math
import os
import platform
import re
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import tempfile
import threading
import time
import uuid

ROOT=Path(__file__).resolve().parents[1]
SHARED_BUFFERS='256MB'
LOAD_P95_LIMIT_MS=2000
# Régua relativa: o p95 do snapshot atual dividido pelo p95 da versão de
# referência (a de 03/10/2026), medida com as mesmas 50 sessões, na mesma
# máquina e na mesma rodada. A CPU do runner compartilhado do GitHub varia de
# uma rodada para outra e mexe nas duas medidas juntas; a razão não muda com
# ela, e uma regressão do snapshot atual continua aparecendo.
LOAD_RELATIVE_LIMIT=float(os.environ.get('BOPRA_CARGA_RAZAO_MAXIMA','1.25'))
REFERENCE_MIGRATION='infra/supabase/migrations/20261003020000_lot_registration_metadata.sql'


def claimed_actor(user_id,session_id):
    claims=json.dumps({'sub':user_id,'session_id':session_id})
    return f"set role authenticated; set request.jwt.claim.sub='{user_id}'; set request.jwt.claims='{claims}'; "


def json_text(value):
    """Mesmo resultado do operador ->> do PostgreSQL para um valor JSON."""
    if value is None:return None
    if value is True:return 'true'
    if value is False:return 'false'
    if isinstance(value,(dict,list)):return json.dumps(value,ensure_ascii=False)
    return str(value)


def json_field(value,key):
    return value.get(key) if isinstance(value,dict) else None


def verify_client_snapshot(stdout,role,allowed):
    """Decodifica o snapshot uma vez e confere todos os registros de insumo."""
    # psql -At imprime as respostas de SET antes da linha de metadados.
    marker=stdout.find('{"sql_ms"')
    if marker<0:return {}
    meta,_,data_text=stdout[marker:].partition('\n')
    finished=time.perf_counter()
    try:
        value=json.loads(meta);data=json.loads(data_text)
    except (ValueError,json.JSONDecodeError):
        return {}
    records=json_field(json_field(data,'registros'),'insumo')
    if not isinstance(records,list):records=[]
    def financial(body):
        if role=='nutricionista':return json_text(json_field(body,'precoCentavos'))=='4999'
        return (json_text(json_field(body,'precoCentavos')) is None and json_text(json_field(body,'precoPorQuantidade')) is None
            and json_text(json_field(body,'precoPorUnidade')) is None and json_text(json_field(body,'custoOculto'))=='true')
    value.update({'records':len(records),
        'isolated':all(json_text(json_field(r,'unidadeId')) in allowed for r in records),
        'data_integrity':all(financial(json_field(r,'corpo')) and json_text(json_field(json_field(json_field(r,'corpo'),'composicaoPor100'),'proteina'))=='10' for r in records),
        'bytes':len(data_text.rstrip('\n').encode('utf-8')),
        'validation_ms':round((time.perf_counter()-finished)*1000,3)})
    return value


def run_load(run,psql,workspace,execute,uid,actor,postgres_version,profile=False,mixed=False,compare_validation=False):
    """Mede snapshots SQL reais; não estima throughput de VPS/HTTP/Supabase."""
    role_expression="case (n-1)%3 when 0 then 'nutricionista' when 1 then 'cliente' else 'equipeCozinha' end" if mixed else "'nutricionista'"
    sql=f"""
insert into auth.users(id,email)
select (lpad(to_hex(20000+n),32,'0'))::uuid,'load'||n||'@example.invalid' from generate_series(1,50) n;
insert into auth.sessions(id,user_id,not_after)
select (lpad(to_hex(520000+n),32,'0'))::uuid,(lpad(to_hex(20000+n),32,'0'))::uuid,now()+interval '1 day' from generate_series(1,50) n;
insert into public.organizations(id,name,slug)
select (lpad(to_hex(10000+n),32,'0'))::uuid,'Empresa de carga '||n,'carga-'||n from generate_series(1,20) n;
insert into public.organization_memberships(organization_id,user_id,role)
select (lpad(to_hex(10000+((n-1)%20)+1),32,'0'))::uuid,(lpad(to_hex(20000+n),32,'0'))::uuid,
{role_expression}
from generate_series(1,50) n;
insert into app_private.billing_accounts(organization_id,status,price_id,period_end)
select (lpad(to_hex(10000+n),32,'0'))::uuid,'trialing','price_DomainFixtureRede',extract(epoch from now()+interval '14 days')::bigint from generate_series(1,20) n;
insert into public.units(id,organization_id,name,segment)
select (lpad(to_hex(30000+o*10+u),32,'0'))::uuid,(lpad(to_hex(10000+o),32,'0'))::uuid,'Cozinha de carga '||u,'restaurante'
from generate_series(1,20) o cross join generate_series(1,10) u;
insert into public.unit_memberships(organization_id,unit_id,user_id,modules)
select u.organization_id,u.id,m.user_id,array['fichas'] from public.units u
join public.organization_memberships m on m.organization_id=u.organization_id
where m.user_id between (lpad(to_hex(20001),32,'0'))::uuid and (lpad(to_hex(20050),32,'0'))::uuid
  and m.role in('cliente','equipeCozinha');
create temporary table load_seed as
select (lpad(to_hex(10000+o),32,'0'))::uuid as organization_id,
(lpad(to_hex(30000+o*10+((n-1)%10)+1),32,'0'))::uuid as unit_id,
md5('load-record:'||o||':'||n)::uuid as record_id,md5('load-change:'||o||':'||n)::uuid as change_id,
(lpad(to_hex(20000+o),32,'0'))::uuid as actor_id,
jsonb_build_object('nome','Insumo de carga '||n,'unidadeId',(lpad(to_hex(30000+o*10+((n-1)%10)+1),32,'0'))::uuid,
'precoCentavos',4999,'precoPorQuantidade',1000,'precoPorUnidade','GRAMA','densidade',1,
'composicaoPor100',jsonb_build_object('energiaKcal',120,'proteina',10,'sodio',4,'carboidratos',25),
'alergenicos',jsonb_build_array('LEITE'),'podeConter','[]'::jsonb,'origemDaComposicao','ESTIMADA','transgenico',false) as body
from generate_series(1,20) o cross join generate_series(1,5000) n;
insert into public.record_versions(organization_id,unit_id,entity,record_id,version,change_id,change_type,body,submitted_body,is_deleted,actor_id,client_created_at,request_hash)
select organization_id,unit_id,'insumo',record_id,1,change_id,'criacao',body,body,false,actor_id,now(),repeat('a',64) from load_seed;
insert into public.synced_records(organization_id,unit_id,entity,record_id,version,body,last_change_id,updated_by)
select organization_id,unit_id,'insumo',record_id,1,body,change_id,actor_id from load_seed;
drop table load_seed;
analyze public.synced_records; analyze public.units; analyze public.organization_memberships;
analyze public.record_versions;
select true;
"""
    seed_started=time.perf_counter()
    if not execute('Carga: 20 tenants, 200 unidades, 100 mil registros e 50 usuários fictícios',sql=sql,expected='t',timeout=180):
        print('Carga SQL: FALHOU\n  condição não atendida: falha ao criar dataset de carga',flush=True)
        return {'passou':False,'motivo':'Falha ao criar dataset de carga','falhas':['falha ao criar dataset de carga']}
    seed_seconds=round(time.perf_counter()-seed_started,3)
    reference=(Path(__file__).resolve().parents[1]/REFERENCE_MIGRATION).read_text(encoding='utf-8')
    reference=reference[reference.index('create or replace function app_private.portal_snapshot_json_inner'):]
    reference_body=reference.split('as $$',1)[1].split('$$;',1)[0].strip().rstrip(';')
    if not execute('Carga: snapshot de referência (versão de 03/10/2026) criado só no banco de teste',
            sql="create function public.snapshot_referencia_carga() returns json language sql stable security definer "
            "set search_path='' set jit=off as $ref$ "+reference_body+" $ref$;\n"
            "revoke all on function public.snapshot_referencia_carga() from public;\n"
            "grant execute on function public.snapshot_referencia_carga() to authenticated;\nselect true;",expected='t',timeout=60):
        print('Carga SQL: FALHOU\n  condição não atendida: falha ao criar o snapshot de referência',flush=True)
        return {'passou':False,'motivo':'Falha ao criar o snapshot de referência','falhas':['falha ao criar o snapshot de referência']}
    size_path=workspace/'load-storage.sql'
    size_path.write_text("select jsonb_build_object('shared_buffers',current_setting('shared_buffers'),'rows',count(*),'heap_bytes',pg_table_size('public.synced_records'),'total_bytes',pg_total_relation_size('public.synced_records'),'mean_body_bytes',round(avg(pg_column_size(body))),'mean_generated_bytes',round(avg(pg_column_size(body_without_costs)))) from public.synced_records;",encoding='utf-8')
    size_result=run([*psql,'-f',size_path],timeout=40)
    storage=json.loads(size_result.stdout.strip()) if size_result.returncode==0 else {'error':size_result.stderr[:1000]}
    profiles=[]
    if profile:
        source_path=workspace/'profile-source.sql'
        source_path.write_text("select p.prosrc from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='app_private' and p.proname in('portal_snapshot_before_session','portal_snapshot_json_inner') order by p.proname='portal_snapshot_json_inner' desc limit 1;",encoding='utf-8')
        source_result=run([*psql,'-f',source_path],timeout=40)
        source=source_result.stdout.strip().rstrip(';')
        implementation_source=source
        # Diagnostics use the previous wire shape as a stable baseline. The
        # actual function remains measured as agregacao_json_wire and by both
        # unchanged 50-session latency gates below.
        if 'r.wire_' in source or 'app_private.snapshot_payloads' in source:
            baseline=(Path(__file__).resolve().parents[1]/'infra/supabase/migrations/20261003020000_lot_registration_metadata.sql').read_text(encoding='utf-8')
            baseline=baseline[baseline.index('create or replace function app_private.portal_snapshot_json_inner'):]
            source=baseline.split('as $$',1)[1].split('$$;',1)[0].strip().rstrip(';')
        # Diagnostic aggregation variants omit the lot-only outer metadata;
        # full wire compatibility is verified separately by functional cases.
        source=re.sub(r"case when r\.entity='lote' then json_build_object\(.*?else (json_build_object\('id',r\.record_id,.*?'atualizadoEm',r\.updated_at\)) end",r"\1",source,flags=re.S)
        if '), visible_records as materialized(' in source:
            auth=source.split('), visible_records as materialized(')[0]+')'
            projected_body=source.split('r.version,',1)[1].split(' as body,r.updated_at',1)[0].strip()
            joined=source[source.index('from public.synced_records r join authorized_units'):source.index('), grouped as(')].strip()
            final=source[source.index(') select json_build_object('):]
            source=auth+", grouped as(select r.entity,json_agg(json_build_object('id',r.record_id,'unidadeId',r.unit_id,'versao',r.version,'corpo',"+projected_body+",'atualizadoEm',r.updated_at) order by r.updated_at desc,r.record_id) as items "+joined+' group by r.entity'+final
        if 'json_agg(' in source:
            source=source.replace('json_agg(','jsonb_agg(').replace('json_build_object(','jsonb_build_object(').replace('json_object_agg(','jsonb_object_agg(').replace("from grouped),'{}'::json)","from grouped),'{}'::jsonb)")
        json_source=source.replace('jsonb_agg(','json_agg(').replace('jsonb_build_object(','json_build_object(').replace('jsonb_object_agg(','json_object_agg(').replace("from grouped),'{}'::jsonb)","from grouped),'{}'::json)")
        record_start=json_source.index('json_agg(json_build_object(')
        record_end=json_source.index(') order by r.updated_at desc,r.record_id) as items',record_start)
        record_body=json_source.split("'corpo',",1)[1].split("'atualizadoEm'",1)[0].strip().rstrip(',')
        row_source=json_source[:record_start]+'json_agg(row_to_json(dto'+json_source[record_end:]
        join='from public.synced_records r join authorized_units scope on scope.id=r.unit_id'
        row_source=row_source.replace(join,join+' cross join lateral(select r.record_id as id,r.unit_id as "unidadeId",r.version as versao,'+record_body+' as corpo,r.updated_at as "atualizadoEm") dto')
        authorized_prefix=json_source.split('), grouped as(')[0]+')'
        filter_start=json_source.index(join)
        filter_end=json_source.index('group by r.entity',filter_start)
        final_start=json_source.index(') select json_build_object(')
        single_body_source=authorized_prefix+", visible_records as materialized(select r.entity,r.record_id,r.unit_id,r.version,"+record_body+" as body,r.updated_at "+json_source[filter_start:filter_end]+"), grouped as(select r.entity,json_agg(json_build_object('id',r.record_id,'unidadeId',r.unit_id,'versao',r.version,'corpo',r.body,'atualizadoEm',r.updated_at) order by r.updated_at desc,r.record_id) as items from visible_records r group by r.entity"+json_source[final_start:]
        module_path=workspace/'profile-module.sql'
        module_path.write_text("select case when prosqlbody is null then prosrc else substring(pg_get_functiondef(oid) from '(?s)RETURN[[:space:]]+(.*)') end from pg_proc where oid='app_private.module_for_entity(text)'::regprocedure;",encoding='utf-8')
        module_result=run([*psql,'-f',module_path],timeout=40)
        module_case=module_result.stdout.strip().rstrip(';').removeprefix('select ').replace('p_entity','r.entity')
        inline_source=json_source.replace('app_private.module_for_entity(r.entity)','('+module_case+')')
        single_body_inline_source=single_body_source.replace('app_private.module_for_entity(r.entity)','('+module_case+')')
        variants=[('snapshot_jsonb_atual',source),
            ('agregacao_json_com_cast_final_jsonb','select data::jsonb from ('+json_source+') final(data)'),
            ('agregacao_json_wire',implementation_source),('json_wire_row_to_json',row_source)]
        if implementation_source!=json_source:variants.append(('json_wire_sem_corpo_unico',json_source))
        scope=source.split('), grouped as(')[0]+')'
        variants.insert(0,('escopo_e_leitura_sem_json',scope+" select count(*) from public.synced_records r join authorized_units scope on scope.id=r.unit_id where not r.is_deleted and(scope.manager or app_private.module_for_entity(r.entity)=any(scope.modules))"))
        variants=[(name,query,20001) for name,query in variants]
        if mixed:
            variants.extend([('json_wire_cliente_com_mascara',json_source,20002),('json_wire_cozinha_com_mascara',json_source,20003)])
            variants.extend([('corpo_unico_materializado_tecnico',single_body_source,20001),
                ('corpo_unico_materializado_cliente',single_body_source,20002),
                ('modulo_case_sem_definer_cliente',inline_source,20002),
                ('corpo_unico_modulo_case_cliente',single_body_inline_source,20002)])
            if 'r.body_without_costs' in json_source:
                legacy_mask="app_private.without_financial_fields(r.body)||case when r.entity='insumo' then '{\"custoOculto\":true}'::jsonb else '{}'::jsonb end"
                masked=json_source.replace('r.body_without_costs_wire','('+legacy_mask+')::json') if 'r.body_without_costs_wire' in json_source else json_source.replace('r.body_without_costs','('+legacy_mask+')')
                variants.append(('cliente_mascara_em_leitura_para_comparacao',masked,20002))
        for name,query,number in variants:
            path=workspace/('profile-'+name+'.sql')
            # The real function is SECURITY DEFINER: execute its inner statement
            # as the same fixture owner, retaining caller identity claims.
            path.write_text(actor(number).replace('set role authenticated;','')+"set search_path=''; set jit=off; explain(analyze,buffers,settings,format json) "+query+';',encoding='utf-8')
            result=run([*psql,'-f',path],timeout=120)
            output=result.stdout
            try:plan=json.loads(output[output.index('['):]) if result.returncode==0 else None
            except (ValueError,json.JSONDecodeError):plan=None
            profiles.append({'variante':name,'passou':result.returncode==0 and plan is not None,
                'plano':plan,'erro':result.stderr[:1000] if result.returncode else None})
            print('Perfil SQL: '+name+' '+str(plan[0]['Execution Time'] if plan else 'FALHOU')+' ms',flush=True)
        for number in [20001,1,2,3,4]:
            compare=actor(number).replace('set role authenticated;','')+"set search_path=''; set jit=off; "
            compare+='select old.data->\'registros\'=new.data::jsonb->\'registros\' from ('+source+') old(data),('+json_source+') new(data);'
            execute('Perfil JSON preserva dados e autorização do ator '+str(number),sql=compare,expected='t')
        if mixed:
            for number in [20001,20002,20003,1,2,3,4,5]:
                compare=actor(number).replace('set role authenticated;','')+"set search_path=''; set jit=off; "
                compare+="select old.data::jsonb->'registros'=new.data::jsonb->'registros' from ("+json_source+") old(data),("+single_body_inline_source+") new(data);"
                execute('Materialização e módulo CASE preservam registros e autorização do ator '+str(number),sql=compare,expected='t')
    def phase(name,repetitions,validation="decoded_once",funcao='public.portal_snapshot_json()'):
        barrier=threading.Barrier(50)
        def worker(number):
            organization=(number-1)%20+1
            role=['nutricionista','cliente','equipeCozinha'][(number-1)%3] if mixed else 'nutricionista'
            financial_check="r->'corpo'->>'precoCentavos'='4999'" if role=='nutricionista' else "r->'corpo'->>'precoCentavos' is null and r->'corpo'->>'precoPorQuantidade' is null and r->'corpo'->>'precoPorUnidade' is null and r->'corpo'->>'custoOculto'='true'"
            allowed=[uid(30000+organization*10+u) for u in range(1,11)]
            unit_list=','.join("'"+value+"'" for value in allowed)
            query=actor(20000+number)+f"""
with beginning as materialized(select clock_timestamp() as started),
snapshot as materialized(select public.portal_snapshot_json() as data from beginning)
select jsonb_build_object('sql_ms',extract(epoch from (clock_timestamp()-beginning.started))*1000,
'records',json_array_length(snapshot.data->'registros'->'insumo'),
'isolated',not exists(select 1 from json_array_elements(snapshot.data->'registros'->'insumo') r
where r->>'unidadeId' not in ({unit_list})),
'data_integrity',not exists(select 1 from json_array_elements(snapshot.data->'registros'->'insumo') r
where not({financial_check}) or r->'corpo'->'composicaoPor100'->>'proteina' is distinct from '10'),
'bytes',octet_length(snapshot.data::text)) from beginning,snapshot;
"""
            if validation=='decoded_once':
                # Capture the end of the RPC before decoding/verification. Decode
                # each full result once, then inspect all 5000 records in one scan.
                # Validation still runs in each of the same 50 concurrent sessions.
                query=actor(20000+number)+f"""
with beginning as materialized(select clock_timestamp() as started),
snapshot as materialized(select public.portal_snapshot_json() as data from beginning),
timed as materialized(select beginning.started,clock_timestamp() as finished,snapshot.data from beginning,snapshot),
decoded as materialized(select extract(epoch from(finished-started))*1000 as sql_ms,finished,
  data::jsonb as data,octet_length(data::text) as bytes from timed),
verified as materialized(select count(*) as records,
  bool_and((r->>'unidadeId' in ({unit_list})) is true) as isolated,
  bool_and(({financial_check}) is true and r->'corpo'->'composicaoPor100'->>'proteina' is not distinct from '10') as data_integrity
  from decoded cross join lateral jsonb_array_elements(decoded.data->'registros'->'insumo') r)
select jsonb_build_object('sql_ms',decoded.sql_ms,'records',verified.records,
  'isolated',verified.isolated,'data_integrity',verified.data_integrity,'bytes',decoded.bytes,
  'validation_ms',extract(epoch from(clock_timestamp()-decoded.finished))*1000)
from decoded,verified;
"""
            if validation=='client_decoded':
                # Mesmo relógio do RPC; o banco só devolve o snapshot. A verificação
                # de todos os 5000 registros (isolamento, máscara financeira e
                # composição) roda no cliente, como faria a API, sem disputar CPU
                # do PostgreSQL com as sessões ainda medidas.
                query=actor(20000+number)+"""
with beginning as materialized(select clock_timestamp() as started),
snapshot as materialized(select public.portal_snapshot_json() as data from beginning),
timed as materialized(select beginning.started,clock_timestamp() as finished,snapshot.data from beginning,snapshot)
select json_build_object('sql_ms',extract(epoch from(finished-started))*1000)::text||chr(10)||data::text from timed;
""".replace('public.portal_snapshot_json()',funcao)
            path=workspace/f'load-{name}-{number:02}.sql';path.write_text(query,encoding='utf-8')
            barrier.wait(timeout=30)
            measurements=[]
            for iteration in range(repetitions):
                started=time.perf_counter()
                try:
                    result=run([*psql,'-f',path],timeout=60)
                    elapsed=(time.perf_counter()-started)*1000
                    if validation=='client_decoded':
                        # A conferência dos 5000 registros fica para depois da fase:
                        # feita aqui, ela disputa CPU com as sessões que ainda estão
                        # sendo medidas (num runner de 2 núcleos o p95 dobrava).
                        value={'_pendente':(result.stdout,role,tuple(allowed))} if result.returncode==0 else {}
                    else:
                        lines=[line for line in result.stdout.splitlines() if line.startswith('{')]
                        value=json.loads(lines[-1]) if lines and result.returncode==0 else {}
                    measurements.append({'user':number,'tenant':organization,'role':role,'iteration':iteration,
                        'wall_ms':round(elapsed,3),**value,
                        'ok':result.returncode==0 and value.get('isolated') is True and value.get('data_integrity') is True and value.get('records')==5000,
                        **({'error':result.stderr[:300]} if result.returncode else {})})
                except subprocess.TimeoutExpired:
                    measurements.append({'user':number,'tenant':organization,'iteration':iteration,'ok':False,'error':'timeout60s'})
            return measurements
        started=time.perf_counter()
        with ThreadPoolExecutor(max_workers=50) as pool:
            measurements=[value for group in pool.map(worker,range(1,51)) for value in group]
        duration=time.perf_counter()-started
        # Todas as sessões já foram medidas: agora a conferência roda sem afetar o relógio.
        for item in measurements:
            pendente=item.pop('_pendente',None)
            if pendente is None:continue
            stdout,role,allowed=pendente
            value=verify_client_snapshot(stdout,role,set(allowed))
            item.update(value)
            # Só há conferência pendente quando o psql saiu com 0.
            item['ok']=value.get('isolated') is True and value.get('data_integrity') is True and value.get('records')==5000
        def percentile(values,p):
            ordered=sorted(values)
            return round(ordered[max(0,math.ceil(len(ordered)*p)-1)],3) if ordered else None
        sql_values=[float(value['sql_ms']) for value in measurements if 'sql_ms' in value]
        wall_values=[float(value['wall_ms']) for value in measurements if 'wall_ms' in value]
        role_stats=[]
        for role in ['nutricionista','cliente','equipeCozinha']:
            samples=[value for value in measurements if value.get('role')==role]
            if samples:
                role_stats.append({'papel':role,'leituras':len(samples),'erros':sum(not value['ok'] for value in samples),
                    'p95_sql_ms':percentile([float(value['sql_ms']) for value in samples if 'sql_ms' in value],.95)})
        return {'fase':name,'verificacao':validation,'leituras':len(measurements),'erros':sum(not value['ok'] for value in measurements),
            'duracao_segundos':round(duration,3),'leituras_por_segundo':round(len(measurements)/duration,3),
            'sql_ms':{'p50':percentile(sql_values,.50),'p95':percentile(sql_values,.95),'p99':percentile(sql_values,.99),'max':max(sql_values,default=None)},
            'psql_com_conexao_ms':{'p50':percentile(wall_values,.50),'p95':percentile(wall_values,.95),'p99':percentile(wall_values,.99)},
            'por_perfil':role_stats,'amostras':measurements}
    legacy_phases=[]
    if compare_validation:
        for name,repetitions in [('legado_primeira_rodada',1),('legado_dados_aquecidos',3)]:
            print('Comparativo do harness SQL: '+name+' com 50 sessões concorrentes',flush=True)
            legacy_phases.append(phase(name,repetitions,'legacy_repeated_json'))
    print('Carga SQL: referencia (snapshot de 03/10/2026) com 50 sessões concorrentes',flush=True)
    reference_phase=phase('referencia',3,'client_decoded',funcao='public.snapshot_referencia_carga()')
    reference_p95=reference_phase['sql_ms']['p95']
    phases=[]
    for name,repetitions in [('primeira_rodada',1),('dados_aquecidos',3)]:
        print('Carga SQL: '+name+' com 50 sessões concorrentes',flush=True)
        phases.append(phase(name,repetitions,'client_decoded'))
    failures=[]
    if reference_phase['erros']:failures.append(f"fase referencia: {reference_phase['erros']} erro(s) ou vazamento(s), alvo 0")
    if reference_p95 is None:failures.append('fase referencia: nenhuma medição de sql_ms')
    for item in legacy_phases:
        if item['erros']:failures.append(f"fase {item['fase']}: {item['erros']} erro(s) funcionais, alvo 0")
    for item in phases:
        p95=item['sql_ms']['p95']
        if item['erros']:failures.append(f"fase {item['fase']}: {item['erros']} erro(s) ou vazamento(s), alvo 0")
        if p95 is None:failures.append(f"fase {item['fase']}: nenhuma medição de sql_ms")
        elif reference_p95:
            item['razao_referencia']=round(p95/reference_p95,3)
            if item['razao_referencia']>LOAD_RELATIVE_LIMIT:
                failures.append(f"fase {item['fase']}: p95 SQL {p95} ms é {item['razao_referencia']}× a referência ({reference_p95} ms), alvo <= {LOAD_RELATIVE_LIMIT}×")
    for item in legacy_phases+[reference_phase]+phases:
        print(f"  {item['fase']}: {item['leituras']} leituras, {item['erros']} erros, sql p50 {item['sql_ms']['p50']} ms, p95 {item['sql_ms']['p95']} ms"
            +(f", {item['razao_referencia']}× a referência, alvo <= {LOAD_RELATIVE_LIMIT}× (p95 absoluto de {LOAD_P95_LIMIT_MS} ms só informativo)" if 'razao_referencia' in item else ''),flush=True)
    print(f'Carga SQL (isolamento, zero erros e p95 <= {LOAD_RELATIVE_LIMIT}× a referência na mesma máquina): '+('FALHOU' if failures else 'PASSOU'),flush=True)
    for failure in failures:print('  condição não atendida: '+failure,flush=True)
    return {'passou':not failures,'falhas':failures,'configuracao':f'shared_buffers={SHARED_BUFFERS} (padrão initdb de 128MB é menor que o heap de synced_records da carga); concorrência e SLA inalterados.',
        'dataset':{'organizacoes':20,'unidades_por_organizacao':10,'registros_por_organizacao':5000,'registros':100000,'usuarios_concorrentes':50,
            'perfis':{'nutricionista':17,'cliente':17,'equipeCozinha':16} if mixed else {'nutricionista':50}},
        'criterio':f'Zero erros e vazamentos de tenant; p95 SQL do snapshot completo <= {LOAD_RELATIVE_LIMIT}× o p95 do snapshot de referência ({REFERENCE_MIGRATION}) medido com as mesmas 50 sessões, na mesma máquina e na mesma rodada. O p95 absoluto ({LOAD_P95_LIMIT_MS} ms) fica só como informação.','referencia':reference_phase,
        'limites':f'SQL localhost {postgres_version}, fixtures fictícias. Primeira rodada não equivale a cache frio de disco: a criação das fixtures aquece blocos. Tempo SQL inclui construir snapshot; tempo psql inclui conexão/processo. Não testa HTTP, celulares, Supabase completo nem capacidade de VPS.',
        'configuracao':f'shared_buffers={SHARED_BUFFERS}, igual ao template Compose; ANALYZE após carga em massa; concorrência e SLA inalterados.','preparacao_dataset_segundos':seed_seconds,'armazenamento':storage,'perfil':profiles,'fases':phases,
        'comparativo_verificacao':{'alteracao':'Harness: o relógio do RPC continua no banco; o snapshot é decodificado uma vez no cliente, que confere isolamento, máscara financeira e composição de todos os 5000 registros de cada uma das 50 sessões. A verificação deixa de consumir CPU do PostgreSQL enquanto outras sessões ainda são medidas. Não altera dados, permissões, concorrência ou SLA.',
            'ordem':'Legado primeiro, depois novo; ambas rodadas usam a mesma base, processo e hardware. Dataset previamente preparado; primeira rodada não significa cache frio.',
            'fases_legadas':legacy_phases,'gate':'Somente fases client_decoded; falhas funcionais nas fases legadas também impedem aprovação.'}}



def main():
    parser=argparse.ArgumentParser(description=__doc__)
    default_bin=Path('C:/Program Files/PostgreSQL/18/bin') if os.name=='nt' else Path('/usr/lib/postgresql/16/bin')
    if os.name!='nt' and shutil.which('pg_config'):
        default_bin=Path(subprocess.check_output(['pg_config','--bindir'],text=True).strip())
    parser.add_argument('--bin',type=Path,default=default_bin)
    parser.add_argument('--output',type=Path,default=ROOT/'docs/auditoria-producao-2026-10-03/rodada-2/postgres-local.json')
    parser.add_argument('--load',action='store_true',help='100 mil registros, 20 organizações e 50 sessões SQL simultâneas')
    parser.add_argument('--profile',action='store_true',help='Com --load, EXPLAIN ANALYZE de escopo e agregações JSON; somente dados fictícios')
    parser.add_argument('--load-mixed',action='store_true',help='Carga com 17 nutricionistas, 17 clientes e 16 pessoas da cozinha, cada um com 5 mil registros')
    parser.add_argument('--compare-load-validation',action='store_true',help='Com --load, mede também a verificação JSON antiga no mesmo dataset/hardware; comparação de harness, sem alterar SLA')
    parser.add_argument('--api-hook',type=Path,help='Script Node de testes HTTP/SQL após fixtures e carga; recebe DSN temporária somente por env')
    parser.add_argument('--api-hook-sem-carga',type=Path,help='Hook isolado de integração sobre fixtures, sem benchmark; não permite o hook HTTP de carga')
    parser.add_argument('--api-hook-timeout',type=int,default=180,help='Prazo do hook em segundos; acima de 180 somente em integração isolada sem carga (máximo 1800)')
    args=parser.parse_args()
    args.load=args.load or args.load_mixed
    if not 30<=args.api_hook_timeout<=1800 or (args.api_hook_timeout>180 and not args.api_hook_sem_carga):
        parser.error('--api-hook-timeout deve ficar entre 30 e 1800; acima de 180 exige --api-hook-sem-carga.')
    if args.api_hook and not args.load:
        parser.error('--api-hook exige --load ou --load-mixed: o hook HTTP verifica 50 usuários e dataset de 100 mil registros.')
    if args.api_hook_sem_carga:
        if args.api_hook or args.load or args.profile or args.compare_load_validation:
            parser.error('--api-hook-sem-carga não aceita outro hook nem opções de benchmark.')
        if args.api_hook_sem_carga.resolve() == (ROOT/'api/scripts/test-api-postgres.mjs').resolve():
            parser.error('O hook HTTP de carga exige --api-hook com --load ou --load-mixed.')
        args.api_hook=args.api_hook_sem_carga
    if (args.profile or args.compare_load_validation) and not args.load:
        parser.error('--profile e --compare-load-validation exigem --load ou --load-mixed.')
    args.output=args.output.resolve()
    args.output.parent.mkdir(exist_ok=True,parents=True)
    (ROOT/'tmp').mkdir(exist_ok=True)
    workspace=Path(tempfile.mkdtemp(prefix='postgres-audit-',dir=ROOT/'tmp'))
    data=workspace/'data'
    password=secrets.token_urlsafe(32)
    pwfile=workspace/'password'
    pwfile.write_text(password,encoding='ascii')
    env={**os.environ,'PGPASSWORD':password,'PGCLIENTENCODING':'UTF8','LC_MESSAGES':'C'}
    flags=subprocess.CREATE_NO_WINDOW if os.name=='nt' else 0
    executable=lambda name:args.bin/(name+('.exe' if os.name=='nt' else ''))
    def run(command,**kwargs):
        return subprocess.run([str(x) for x in command],capture_output=True,text=True,
            encoding='utf-8',errors='replace',env=env,creationflags=flags,**kwargs)
    postgres_version=run([executable('postgres'),'--version']).stdout.strip()
    def control(*command):
        # No Windows o servidor pode herdar pipes do pg_ctl e impedir communicate
        # de terminar mesmo depois de pg_ctl sair. Arquivo mantém o log inspecionável.
        log=workspace/'control.log'
        with log.open('a',encoding='utf-8') as output:
            return subprocess.run([str(executable('pg_ctl')),'-D',str(data),*map(str,command)],
                stdout=output,stderr=subprocess.STDOUT,env=env,creationflags=flags,timeout=40)
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
    result=run([executable('initdb'),'-D',data,'-U','saniflow_test','--pwfile',pwfile,
        '--auth-host=scram-sha-256','--auth-local=scram-sha-256','--encoding=UTF8','--locale=C'])
    pwfile.unlink()
    if result.returncode:
        raise RuntimeError('initdb falhou: '+result.stderr.replace(password,'[REDACTED]'))
    # PGDG on Linux defaults sockets to /var/run/postgresql, which an ordinary
    # runner cannot write. This disposable server uses loopback TCP exclusively.
    # shared_buffers: o padrão do initdb (128MB) é menor que synced_records da
    # carga (~205MB de heap desde as colunas *_wire de 20261027000000). Com 50
    # sessões em 20 tenants cada rajada relia ~35 mil páginas do cache do SO e
    # o p95 passava a medir troca de buffers, não o snapshot. 256MB comporta o
    # conjunto de trabalho; o valor fica registrado na evidência (armazenamento).
    with (data/'postgresql.conf').open('a',encoding='utf-8') as config:
        config.write(f"\nunix_socket_directories = ''\nshared_buffers = '{SHARED_BUFFERS}'\n")
    results=[]; started=False; load_result=None
    psql=[executable('psql'),'-X','-w','-h','127.0.0.1','-p',str(port),'-U','saniflow_test','-d','postgres','-v','ON_ERROR_STOP=1','-At']
    def execute(label,sql=None,path=None,expected=None,timeout=40):
        if path is None:
            path=workspace/f'case-{len(results):02}.sql';path.write_text(sql,encoding='utf-8')
        r=run([*psql,'-f',path],timeout=timeout)
        passed=r.returncode==0 and (expected is None or expected in r.stdout.splitlines())
        results.append({'teste':label,'passou':passed,'exit_code':r.returncode,'saida':r.stdout+r.stderr})
        print(label+': '+('PASSOU' if passed else 'FALHOU'),flush=True)
        return passed
    uid=lambda n:str(uuid.UUID(int=n))
    actor=lambda n:claimed_actor(uid(n),uid(n+500000))
    try:
        r=control('-l',workspace/'postgres.log','-o',f'-h 127.0.0.1 -p {port}','-w','start')
        started=r.returncode==0
        if r.returncode:
            diagnostic='\n'.join(path.read_text(encoding='utf-8',errors='replace')
                for path in [workspace/'control.log',workspace/'postgres.log'] if path.exists())
            diagnostic=diagnostic.replace(password,'[REDACTED]')
            diagnostic=re.sub(r'postgres(?:ql)?://[^\s]+','[REDACTED_DSN]',diagnostic)
            safe_lines=[line for line in diagnostic.splitlines()
                if re.search(r'error|fatal|failed|permission|could not|cannot',line,re.I)
                and not re.search(r'password|token|secret|credential',line,re.I)]
            safe_diagnostic='\n'.join(safe_lines[-15:]) or 'Sem diagnóstico publicável; consulte logs locais do cluster.'
            results.append({'teste':'Inicialização do cluster isolado','passou':False,
                'exit_code':r.returncode,'saida':safe_diagnostic})
            raise RuntimeError('pg_ctl falhou: '+safe_diagnostic)
        bootstrap='''
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb not null default '{}');
create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id),not_after timestamptz);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb)$$;
grant usage on schema auth to authenticated,anon,service_role;
grant execute on function auth.uid() to authenticated,anon,service_role;
grant execute on function auth.jwt() to authenticated,anon,service_role;
create schema storage;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,metadata jsonb default '{}',unique(bucket_id,name));
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated;
grant select,insert on storage.objects to authenticated;
'''
        if not execute('Interfaces SQL locais de Auth e Storage',sql=bootstrap):return 1
        for migration in sorted((ROOT/'infra/supabase/migrations').glob('*.sql')):
            if not execute('Migration '+migration.name,path=migration):return 1
        seed=f"""
insert into auth.users(id,email) values {','.join(f"('{uid(i)}','test{i}@example.invalid')" for i in range(1,6))};
insert into auth.sessions(id,user_id,not_after) values {','.join(f"('{uid(i+500000)}','{uid(i)}',now()+interval '1 day')" for i in range(1,6))};
insert into public.organizations(id,name,slug) values ('{uid(10)}','Empresa A fictícia','empresa-a'),('{uid(20)}','Empresa B fictícia','empresa-b');
insert into public.organization_memberships(organization_id,user_id,role) values
('{uid(10)}','{uid(1)}','responsavelTecnica'),('{uid(10)}','{uid(2)}','cliente'),('{uid(10)}','{uid(3)}','equipeCozinha'),('{uid(20)}','{uid(4)}','responsavelTecnica'),
('{uid(10)}','{uid(5)}','cliente'),('{uid(20)}','{uid(5)}','nutricionista');
insert into public.units(id,organization_id,name,segment) values
('{uid(11)}','{uid(10)}','Unidade A','restaurante'),('{uid(12)}','{uid(10)}','Unidade A restrita','restaurante'),('{uid(21)}','{uid(20)}','Unidade B','restaurante');
insert into public.unit_memberships(organization_id,unit_id,user_id,modules) values
('{uid(10)}','{uid(11)}','{uid(2)}',array['fichas','documentos']),('{uid(10)}','{uid(11)}','{uid(3)}',array['fichas','documentos']),
('{uid(10)}','{uid(11)}','{uid(5)}',array['fichas']);
"""
        for org,unit,owner,record in [(10,11,1,101),(10,12,1,102),(20,21,4,103)]:
            body=json.dumps({'nome':'Insumo fictício','precoCentavos':4999,'precoPorQuantidade':1000,
                'precoPorUnidade':'GRAMA','composicaoPor100':{'proteina':10,'energiaKcal':120},
                'extras':[{'detalhes':{'custoTotal':6000,'quantidade':2}}]})
            seed+=f"""
insert into public.record_versions(organization_id,unit_id,entity,record_id,version,change_id,change_type,body,submitted_body,is_deleted,actor_id,client_created_at,request_hash)
values ('{uid(org)}','{uid(unit)}','insumo','{uid(record)}',1,'{uid(record+1000)}','criacao','{body}','{body}',false,'{uid(owner)}',now(),repeat('a',64));
insert into public.synced_records(organization_id,unit_id,entity,record_id,version,body,last_change_id,updated_by)
values ('{uid(org)}','{uid(unit)}','insumo','{uid(record)}',1,'{body}','{uid(record+1000)}','{uid(owner)}');
"""
        if not execute('Fixtures de duas organizações e cinco usuários, inclusive perfis diferentes por tenant',sql=seed):return 1
        execute('Readiness v2 responde booleano verdadeiro ao anon com schema completo',sql='set role anon; select public.api_readiness_v2();',expected='t')
        execute('Readiness v2 detecta helper de fuso ausente',sql='begin; alter function app_private.lot_snapshot_zone(uuid,uuid,jsonb) rename to readiness_hidden_zone; set role anon; select not public.api_readiness_v2(); rollback;',expected='t')
        execute('Readiness v2 detecta trigger de código desativado',sql='begin; alter table public.synced_records disable trigger claim_issued_lot_code; set role anon; select not public.api_readiness_v2(); rollback;',expected='t')
        execute('Readiness v2 detecta grant indevido de reserva ao anon',sql='begin; grant execute on function public.reserve_lot_range(uuid,uuid,date,uuid) to anon; set role anon; select not public.api_readiness_v2(); rollback;',expected='t')
        execute('Readiness v2 detecta validator de regra ausente',sql='begin; alter function app_private.valid_validity_rule(jsonb) rename to readiness_hidden_rule; set role anon; select not public.api_readiness_v2(); rollback;',expected='t')
        execute('Readiness v2 detecta base de metadata de lote ausente',sql='begin; alter function app_private.record_contract_before_lot_metadata(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid) rename to readiness_hidden_metadata; set role anon; select not public.api_readiness_v2(); rollback;',expected='t')
        execute('Readiness v2 detecta execução indevida do validator de regra',sql='begin; grant execute on function app_private.valid_validity_rule(jsonb) to authenticated; set role anon; select not public.api_readiness_v2(); rollback;',expected='t')
        execute('Readiness v2 detecta execução indevida da base de metadata de lote',sql='begin; grant execute on function app_private.record_contract_before_lot_metadata(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid) to authenticated; set role anon; select not public.api_readiness_v2(); rollback;',expected='t')
        execute('Readiness v2 detecta helper de tempo do registro ausente',sql='begin; alter function app_private.lot_record_registered_at(uuid,uuid,uuid) rename to readiness_hidden_registration; set role anon; select not public.api_readiness_v2(); rollback;',expected='t')
        execute('Readiness v2 detecta execução indevida do helper de tempo do registro',sql='begin; grant execute on function app_private.lot_record_registered_at(uuid,uuid,uuid) to authenticated; set role anon; select not public.api_readiness_v2(); rollback;',expected='t')
        execute('Readiness v2 detecta validator de metadata opcional ausente',sql='begin; alter function app_private.valid_lot_optional_metadata(jsonb) rename to readiness_hidden_optional_metadata; set role anon; select not public.api_readiness_v2(); rollback;',expected='t')
        execute('Readiness v2 detecta execução indevida do validator de metadata opcional',sql='begin; grant execute on function app_private.valid_lot_optional_metadata(jsonb) to authenticated; set role anon; select not public.api_readiness_v2(); rollback;',expected='t')
        execute('Stripe readiness worker responde true somente com recuperação instalada',sql='set role saniflow_billing_worker; select app_private.billing_readiness();',expected='t')
        execute('Stripe readiness não altera contas ou eventos de cobrança',sql='select (select count(*) from app_private.billing_accounts)=0 and (select count(*) from app_private.billing_events)=0;',expected='t')
        execute('Stripe readiness é privado e não eleva privilégios do worker',sql="select not prosecdef and not has_function_privilege('authenticated',oid,'EXECUTE') and not has_function_privilege('anon',oid,'EXECUTE') and not has_function_privilege('service_role',oid,'EXECUTE') and not has_function_privilege('saniflow_document_validator',oid,'EXECUTE') from pg_proc where oid='app_private.billing_readiness()'::regprocedure;",expected='t')
        execute('Stripe readiness detecta core210 ausente',sql='begin; alter function app_private.billing_worker_core(text,jsonb) rename to readiness_hidden_billing_core; set role saniflow_billing_worker; select not app_private.billing_readiness(); rollback;',expected='t')
        execute('Stripe readiness detecta schema sem lease de criação',sql='begin; alter table app_private.billing_accounts rename column checkout_creation_until to readiness_hidden_creation_until; set role saniflow_billing_worker; select not app_private.billing_readiness(); rollback;',expected='t')
        execute('Stripe readiness detecta worker sem execução do wrapper',sql='begin; revoke execute on function app_private.billing_worker(text,jsonb) from saniflow_billing_worker; set role saniflow_billing_worker; select not app_private.billing_readiness(); rollback;',expected='t')
        execute('Stripe readiness detecta bypass do core por worker',sql='begin; grant execute on function app_private.billing_worker_core(text,jsonb) to saniflow_billing_worker; set role saniflow_billing_worker; select not app_private.billing_readiness(); rollback;',expected='t')
        execute('Stripe readiness detecta wrapper exposto ao JWT',sql='begin; grant execute on function app_private.billing_worker(text,jsonb) to authenticated; set role saniflow_billing_worker; select not app_private.billing_readiness(); rollback;',expected='t')
        execute('Stripe readiness detecta tabela financeira legível pelo worker',sql='begin; grant select on app_private.billing_accounts to saniflow_billing_worker; set role saniflow_billing_worker; select not app_private.billing_readiness(); rollback;',expected='t')
        execute('Stripe readiness detecta RLS financeira desativada',sql='begin; alter table app_private.billing_accounts disable row level security; set role saniflow_billing_worker; select not app_private.billing_readiness(); rollback;',expected='t')
        execute('Stripe readiness detecta role com criação de privilégios',sql='begin; alter role saniflow_billing_worker createrole; set role saniflow_billing_worker; select not app_private.billing_readiness(); rollback;',expected='t')
        execute('Stripe readiness detecta associação de worker a outra role',sql='begin; grant saniflow_evidence_validator to saniflow_billing_worker; set role saniflow_billing_worker; select not app_private.billing_readiness(); rollback;',expected='t')
        execute('Stripe readiness detecta permissão de criar função privada',sql='begin; grant create on schema app_private to saniflow_billing_worker; set role saniflow_billing_worker; select not app_private.billing_readiness(); rollback;',expected='t')
        # Explicit domain fixture: the commercial gate is real, never disabled.
        # Keep readiness's empty-account assertion and the separate billing cycle
        # tests independent of this fictional, current 14-day trial.
        execute('Fixtures de domínio recebem trial vigente explícito no plano Rede',sql=f"""
update app_private.plan_capacity set price_id='price_DomainFixtureRede' where plan='rede';
insert into app_private.billing_accounts(organization_id,status,price_id,period_end)
values('{uid(10)}','trialing','price_DomainFixtureRede',extract(epoch from now()+interval '14 days')::bigint),
('{uid(20)}','trialing','price_DomainFixtureRede',extract(epoch from now()+interval '14 days')::bigint);
select true;""",expected='t')
        execute('Mapeamento de módulos usa corpo SQL pré-analisado sem elevação nem configuração de sessão',sql="""
select not prosecdef and prosqlbody is not null and proconfig is null
and not has_function_privilege('authenticated','app_private.module_for_entity(text)','EXECUTE')
from pg_proc where oid='app_private.module_for_entity(text)'::regprocedure;
""",expected='t')
        execute('Mapeamento de módulos não usa operador forjado no search_path do chamador',sql="""
create schema module_shadow;
create function module_shadow.text_eq(text,text) returns boolean language sql immutable return false;
create operator module_shadow.= (leftarg=text,rightarg=text,function=module_shadow.text_eq);
set search_path=module_shadow,pg_catalog;
select app_private.module_for_entity('insumo');
reset search_path;
drop schema module_shadow cascade;
""",expected='fichas')
        execute('Projeção calculada é STORED e reproduz a remoção financeira original',sql="""
select (select attgenerated='s' from pg_attribute where attrelid='public.synced_records'::regclass and attname='body_without_costs')
and bool_and(body_without_costs=app_private.without_financial_fields(body)||case when entity='insumo' then '{"custoOculto":true}'::jsonb else '{}'::jsonb end)
from public.synced_records;
""",expected='t')
        execute('Corpo serializado do snapshot é STORED e repete o corpo e a projeção',sql="""
select (select bool_and(attgenerated='s') from pg_attribute where attrelid='public.synced_records'::regclass and attname in('body_wire','body_without_costs_wire'))
and bool_and(body_wire::jsonb=body and body_without_costs_wire::jsonb=body_without_costs)
from public.synced_records;
""",expected='t')
        execute('Projeção preserva null legítimo e remove null financeiro recursivo',sql=f"""
begin;
update public.synced_records set body=body||'{{"nota":null,"price":null,"extras":[{{"valorNutricional":null,"custo":null,"detalhes":{{"margem":null,"quantidade":2}}}}]}}'::jsonb where record_id='{uid(101)}';
select body_without_costs=app_private.without_financial_fields(body)||'{{"custoOculto":true}}'::jsonb
and body_without_costs->'nota'='null'::jsonb and body_without_costs->'extras'->0->'valorNutricional'='null'::jsonb
and not(body_without_costs ? 'price') and not(body_without_costs->'extras'->0 ? 'custo')
and not(body_without_costs->'extras'->0->'detalhes' ? 'margem')
from public.synced_records where record_id='{uid(101)}';
rollback;
""",expected='t')
        execute('Projeção não aceita payload fornecido mesmo pelo dono do banco',sql=f"""
do $$ begin begin
update public.synced_records set body_without_costs='{{"precoCentavos":999}}'::jsonb where record_id='{uid(101)}';
raise exception 'Projeção adulterada'; exception when sqlstate '428C9' then null; end; end $$;
select true;
""",expected='t')
        execute('Preço e composição alterados recalculam a mesma versão antes da leitura da cozinha',sql=f"""
begin;
update public.synced_records set body=jsonb_set(jsonb_set(body,'{{precoCentavos}}','8888'::jsonb),'{{composicaoPor100,proteina}}','15'::jsonb),version=2 where record_id='{uid(101)}';
"""+actor(3)+f"""
select version=2 and body->'composicaoPor100'->>'proteina'='15' and body->>'custoOculto'='true'
and not(body ? 'precoCentavos') and not(body->'extras'->0->'detalhes' ? 'custoTotal')
and exists(select 1 from json_array_elements(public.portal_snapshot_json()->'registros'->'insumo') item
  where item->>'id'='{uid(101)}' and item->>'versao'='2' and item->'corpo'->'composicaoPor100'->>'proteina'='15'
  and item->'corpo'->>'precoCentavos' is null)
from public.accessible_synced_records where record_id='{uid(101)}';
rollback;
""",expected='t')
        execute('Coluna calculada não libera dados brutos ao cliente',sql=actor(2)+"select count(*)=0 from public.synced_records where body_without_costs is not null;",expected='t')
        checks=[
            ('Cliente vê somente unidade atribuída na projeção',actor(2)+"select count(*)=1 from public.accessible_synced_records;",'t'),
            ('Técnica A não lê organização B',actor(1)+"select count(*)=2 from public.synced_records;",'t'),
            ('Técnica B não lê organização A',actor(4)+"select count(*)=1 from public.synced_records;",'t'),
            ('Snapshot respeita filtro de unidades',actor(2)+"select jsonb_array_length(public.portal_snapshot()->'registros'->'insumo')=1;",'t'),
            ('Cliente não escreve diretamente na tabela',actor(2)+"select not has_table_privilege(current_user,'public.synced_records','INSERT');",'t'),
            ('Anon não executa sync',"set role anon; select not has_function_privilege(current_user,'public.apply_sync_batch(jsonb)','EXECUTE');",'t'),
            ('Trilha não concede UPDATE ou DELETE',actor(1)+"select not has_table_privilege(current_user,'public.audit_events','UPDATE') and not has_table_privilege(current_user,'public.audit_events','DELETE');",'t'),
            ('Custos ocultos na leitura direta do cliente',actor(2)+"select not exists(select 1 from public.synced_records where body ? 'precoCentavos');",'t'),
            ('Custos ocultos no histórico do cliente',actor(2)+"select not exists(select 1 from public.record_versions where body ? 'precoCentavos' or submitted_body ? 'precoCentavos');",'t'),
            ('Custos ocultos no RPC direto do cliente',actor(2)+"select not ((public.portal_snapshot()->'registros'->'insumo'->0->'corpo') ? 'precoCentavos');",'t'),
            ('Cliente não tem leitura das tabelas brutas ou histórico',actor(2)+"select (select count(*) from public.synced_records)=0 and (select count(*) from public.record_versions)=0 and (select count(*) from public.audit_events)=0;",'t'),
            ('Cozinha recebe dados nutricionais e custo aninhado é removido',actor(3)+"select count(*)=1 and bool_and(body->'composicaoPor100'->>'proteina'='10') and bool_and(not ((body->'extras'->0->'detalhes') ? 'custoTotal')) from public.accessible_synced_records;",'t'),
            ('Manager mantém preço e histórico da própria organização',actor(1)+"select count(*)=2 and bool_and(body->>'precoCentavos'='4999') from public.record_versions;",'t'),
            ('Projeção preserva ID, unidade e versão',actor(3)+f"select version=1 and record_id='{uid(101)}' and unit_id='{uid(11)}' from public.accessible_synced_records;",'t'),
            ('Anon não lê projeção',"set role anon; select not has_table_privilege(current_user,'public.accessible_synced_records','SELECT');",'t'),
            ('Função interna de sync não é executável pelo cliente',actor(1)+"select not has_function_privilege(current_user,'app_private.apply_sync_batch_internal(jsonb)','EXECUTE');",'t'),
            ('Papéis distintos por organização não promovem acesso financeiro',actor(5)+f"select bool_and(case when organization_id='{uid(10)}' then not (body ? 'precoCentavos') else body->>'precoCentavos'='4999' end) and count(*)=2 from public.accessible_synced_records;",'t'),
            ('Sem JWT snapshot é recusado',"set role authenticated; do $$ begin begin perform public.portal_snapshot(); raise exception 'Snapshot sem sessão'; exception when sqlstate '28000' then null; end; end $$; select true;",'t'),
            ('Account context contém apenas perfil próprio e organização autorizada',actor(3)+f"select public.account_context()->>'id'='{uid(3)}' and public.account_context()->>'perfil'='equipeCozinha' and public.account_context()->'organizacao'->>'id'='{uid(10)}';",'t'),
            ('Account context seleciona deterministicamente primeiro tenant',actor(5)+f"select public.account_context()->>'perfil'='cliente' and public.account_context()->'organizacao'->>'id'='{uid(10)}';",'t'),
            ('Account context sem JWT não revela perfil',"set role authenticated; do $$ begin begin perform public.account_context(); raise exception 'Perfil sem sessão'; exception when sqlstate '28000' then null; end; end $$; select true;",'t'),
            ('Anon não executa account context',"set role anon; select not has_function_privilege(current_user,'public.account_context()','EXECUTE');",'t'),
            ('Snapshot JSON preserva o contrato JSONB e custos por perfil',actor(2)+"select public.portal_snapshot_json()::jsonb->'registros'=public.portal_snapshot()->'registros' and not(public.portal_snapshot_json()::jsonb->'registros'->'insumo'->0->'corpo' ? 'precoCentavos');",'t'),
            ('Snapshot JSON mantém dados completos somente do tenant técnico',actor(1)+"select public.portal_snapshot_json()::jsonb->'registros'=public.portal_snapshot()->'registros' and json_array_length(public.portal_snapshot_json()->'registros'->'insumo')=2;",'t'),
            ('Snapshot JSON não concede função interna ou acesso anon',"select not has_function_privilege('anon','public.portal_snapshot_json()','EXECUTE') and not has_function_privilege('authenticated','app_private.portal_snapshot_json_inner()','EXECUTE');",'t'),
            ('Snapshot JSON sem JWT exige sessão ativa',"set role authenticated; do $$ begin begin perform public.portal_snapshot_json(); raise exception 'Snapshot JSON sem sessão'; exception when sqlstate '28000' then null; end; end $$; select true;",'t'),
            ('Cliente não administra unidade',actor(2)+f"""do $$ begin
begin perform public.save_portal_unit('{uid(10)}','{uid(11)}','{uid(900)}',1,'{{"nome":"Unidade alterada","segmento":"restaurante","fuso":"America/Sao_Paulo"}}');
raise exception 'Autorização indevida'; exception when insufficient_privilege then null; end; end $$;
select true;""",'t'),
            ('Usuário suspenso perde leitura',f"update public.organization_memberships set status='suspended' where user_id='{uid(2)}';"+actor(2)+"select count(*)=0 from public.synced_records;",'t'),
            ('Account context suspenso não libera organização',actor(2)+"select public.account_context() is null;",'t'),
        ]
        for label,sql,expected in checks:execute(label,sql=sql,expected=expected)
        execute('Remoção de módulo bloqueia dados sem remover vínculo',sql=f"update public.unit_memberships set modules=array['documentos'] where user_id='{uid(3)}';"+actor(3)+"select count(*)=0 from public.accessible_synced_records;",expected='t')
        execute('Módulo restaurado restaura projeção',sql=f"update public.unit_memberships set modules=array['fichas','documentos'] where user_id='{uid(3)}';"+actor(3)+"select count(*)=1 from public.accessible_synced_records;",expected='t')
        execute('Organização suspensa some de snapshot e projeção',sql=f"update public.organizations set status='suspended' where id='{uid(20)}';"+actor(4)+"select public.portal_snapshot()->'registros'='{}'::jsonb and (select count(*) from public.accessible_synced_records)=0;",expected='t')
        execute('Organização reativada volta ao snapshot',sql=f"update public.organizations set status='active' where id='{uid(20)}';"+actor(4)+"select jsonb_array_length(public.portal_snapshot()->'registros'->'insumo')=1;",expected='t')
        def change(change_id,record_id,kind='CRIACAO',unit=11,base=0,author=1,name='Produto seguro'):
            item={'id':uid(change_id),'registroId':uid(record_id),'entidade':'produto','tipo':kind,
                'corpo':json.dumps({'unidadeId':uid(unit),'nome':name,'ativo':True,'regras':{}}),
                'criadaEmMillis':1791000000000,'autorId':uid(author)}
            if base is not None:item['versaoBase']=base
            return item
        def rpc(items):
            return "public.apply_sync_batch('"+json.dumps(items).replace("'","''")+"'::jsonb)"
        created=change(2001,201)
        execute('Sync cria registro e replay idempotente não duplica versão',sql=actor(1)+f"""
do $$ declare result jsonb; begin
result:={rpc([created])}; if jsonb_array_length(result->'aceitos')<>1 then raise exception 'Criação recusada: %',result; end if;
result:={rpc([created])}; if jsonb_array_length(result->'aceitos')<>1 then raise exception 'Replay recusado: %',result; end if;
if (select count(*) from public.record_versions where record_id='{uid(201)}')<>1 then raise exception 'Replay duplicado'; end if;
end $$; select true;""",expected='t')
        execute('Sync rejeita update sem versão, conflito e autoria forjada',sql=actor(1)+f"""
select {rpc([change(2002,201,'ATUALIZACAO',base=None)])}->'recusados'->0->>'motivo'='VERSAO_BASE_AUSENTE'
and {rpc([change(2003,201,'ATUALIZACAO',base=99)])}->'recusados'->0->>'motivo'='VERSAO_CONFLITANTE'
and {rpc([change(2004,201,'ATUALIZACAO',base=1,author=4)])}->'recusados'->0->>'motivo'='AUTORIA_INVALIDA';""",expected='t')
        execute('IDOR de escrita não altera organização alheia',sql=actor(4)+f"select jsonb_array_length({rpc([change(2005,201,'ATUALIZACAO',base=1,author=4)])}->'aceitos')=0;",expected='t')
        execute('Reuso de ID com payload diferente é recusado',sql=actor(1)+f"select {rpc([change(2001,201,name='Payload modificado')])}->'recusados'->0->>'motivo'='ID_REUTILIZADO';",expected='t')
        execute('Cliente não cria dados nem escolhe tenant',sql=actor(2)+f"select jsonb_array_length({rpc([change(2006,202,author=2)])}->'aceitos')=0;",expected='t')
        protected=[]
        for number,entity in enumerate(['produto','equipamento','local','insumo','ficha_tecnica','visita']):
            item=change(2200+number,2300+number,author=3)
            item['entidade']=entity
            protected.append(item)
        execute('Cozinha com módulos não modifica catálogos, custos, fichas ou visita técnica',sql=f"update public.unit_memberships set modules=array['fichas','documentos','validades','etiquetagem','visitas','temperaturas'] where user_id='{uid(3)}';"+actor(3)+f"""
with result as (select {rpc(protected)} as data)
select jsonb_array_length(data->'aceitos')=0 and jsonb_array_length(data->'recusados')=6
and not exists(select 1 from jsonb_array_elements(data->'recusados') rejection where rejection->>'motivo'<>'SEM_PERMISSAO') from result;
""",expected='t')
        def specific(change_id,record_id,entity,body,kind='CRIACAO',base=0,author=1):
            item=change(change_id,record_id,kind=kind,base=base,author=author)
            item['entidade']=entity;item['corpo']=json.dumps(body)
            return item
        if not execute('Faixa para fixture de lote usa data local da unidade',sql=actor(1)+f"select public.reserve_lot_range('{uid(11)}','{uid(800001)}',(statement_timestamp() at time zone u.time_zone)::date,'{uid(800002)}') from public.units u where id='{uid(11)}';"):
            return 1
        allocated=json.loads(next(line for line in results[-1]['saida'].splitlines() if line.startswith('{')))
        lot_date=datetime.date.fromisoformat(allocated['data'])
        code=lambda n:'L-'+lot_date.strftime('%d%m')+'-'+str(n).zfill(2)
        lote={'unidadeId':uid(11),'produtoId':uid(201),'nomeDoProduto':'Produto seguro',
            'codigo':code(allocated['inicio']),'reservaId':allocated['reservaId'],
            'manipuladoEmIso':lot_date.isoformat()+'T09:00:00','venceEmIso':(lot_date+datetime.timedelta(days=1)).isoformat()+'T23:59:00',
            'conservacao':'RESFRIADO','quantidade':2,'unidadeDeMedida':'QUILO','regraSugerida':False,
            'autorId':uid(1),'baixaCustoEstimado':1777}
        documento={'unidadeId':uid(11),'titulo':'POP de teste','tipo':'POP','versao':1,'emitidoEmIso':'2026-10-03','venceEmIso':None}
        visita={'unidadeId':uid(11),'roteiroId':'roteiro-rdc216','donoId':uid(1),'iniciadaEmMillis':1791000000000,
            'encerradaEmMillis':None,'situacao':'EM_ANDAMENTO','score':None}
        compromisso={'unidadeId':uid(11),'profissionalId':uid(1),'quando':'2026-10-03T10:00:00',
            'duracaoEmMinutos':90,'tipo':'VISITA_TECNICA','situacao':'AGENDADA','observacao':'Visita planejada'}
        examples=[specific(3001,301,'lote',lote),specific(3002,302,'documento',documento),
            specific(3003,303,'visita',visita),specific(3004,304,'compromisso',compromisso)]
        execute('Contratos reais permitem lote, documento, visita e compromisso válidos',sql=actor(1)+f"select jsonb_array_length({rpc(examples)}->'aceitos')=4;",expected='t')
        invalid_examples=[
            ('Produto não aceita regra de validade negativa','PRODUTO_INVALIDO',specific(3101,311,'produto',{'unidadeId':uid(11),'nome':'Produto teste','ativo':True,'regras':{'RESFRIADO':{'quantidade':-1,'unidade':'DIAS','base':'MANIPULACAO'}}})),
            ('Lote não aceita quantidade negativa','LOTE_INVALIDO',specific(3102,312,'lote',{**lote,'quantidade':-3})),
            ('Lote não referencia produto de outra unidade','LOTE_INVALIDO',specific(3103,313,'lote',{**lote,'unidadeId':uid(12)})),
            ('Validade de lote não antecede manipulação','LOTE_INVALIDO',specific(3104,314,'lote',{**lote,'venceEmIso':'2026-10-01'})),
            ('Documento não aceita número de versão como texto','DOCUMENTO_INVALIDO',specific(3105,315,'documento',{**documento,'versao':'1'})),
            ('Documento não aceita data inexistente','DOCUMENTO_INVALIDO',specific(3106,316,'documento',{**documento,'emitidoEmIso':'2026-02-30'})),
            ('Agenda não referencia profissional de outro tenant','COMPROMISSO_INVALIDO',specific(3107,317,'compromisso',{**compromisso,'profissionalId':uid(4)})),
            ('Agenda não aceita duração como texto','COMPROMISSO_INVALIDO',specific(3108,318,'compromisso',{**compromisso,'duracaoEmMinutos':'90'})),
            ('Visita não aceita score maior que 100','VISITA_INVALIDA',specific(3109,319,'visita',{**visita,'score':101})),
            ('Visita não permite trocar autoria do dono','SEM_PERMISSAO',specific(3110,320,'visita',{**visita,'donoId':uid(4)})),
        ]
        for label,reason,item in invalid_examples:
            execute(label,sql=actor(1)+f"select {rpc([item])}->'recusados'->0->>'motivo'='{reason}';",expected='t')
        # T1 a T5 da rodada de testes de 28/10/2026 (docs/rodada-de-testes-2026-10-28.md):
        # regras que só o cliente garantia. Cada caso roda numa transação desfeita no
        # fim, com a equipe (uid 3, equipeCozinha) e a RT (uid 1) da Empresa A, e
        # mostra a recusa do caminho forjado e a aceitação do caminho legítimo.
        def portal_rpc(item):
            change={key:value for key,value in item.items() if key!='autorId'}
            return "public.apply_portal_change('"+json.dumps(change).replace("'","''")+"'::jsonb)"
        def aceita(call,label):
            return f"do $$ declare r jsonb; begin r:={call}; if jsonb_array_length(coalesce(r->'aceitos','[]'))<>1 or jsonb_array_length(coalesce(r->'recusados','[]'))<>0 then raise exception '{label}: %',r; end if; end $$;\n"
        def recusa(call,motivo,label):
            return f"do $$ declare r jsonb; begin r:={call}; if jsonb_array_length(coalesce(r->'aceitos','[]'))<>0 or r->'recusados'->0->>'motivo' is distinct from '{motivo}' then raise exception '{label}: %',r; end if; end $$;\n"
        def confere(condition,label):
            return f"reset role; do $$ begin if not coalesce(({condition}),false) then raise exception '{label}'; end if; end $$;\n"
        def regra(label,steps):
            sql=(f"begin; update public.unit_memberships set modules=array['fichas','documentos','validades','etiquetagem','visitas','temperaturas','agenda'] where user_id='{uid(3)}';"
                f"update public.profiles set display_name='Rita Equipe' where id='{uid(3)}';\n"+steps+"select true; rollback;")
            execute(label,sql=sql,expected='t')
        def corpo_de(record,entity):
            return f"(select body from public.synced_records where entity='{entity}' and record_id='{uid(record)}')"
        equipamento={'unidadeId':uid(11),'nome':'Câmara T1','ativo':True,'turnos':['MANHA'],'minimo':0,'maximo':5}
        def medicao(leitura,minimo,maximo,dentro,**extra):
            return {'unidadeId':uid(11),'equipamentoId':uid(7001),'nomeDoEquipamento':'Câmara T1','leitura':leitura,
                'minimo':minimo,'maximo':maximo,'dentroDaFaixa':dentro,'turno':'MANHA','emMillis':1791000000000,**extra}
        com_equipamento=actor(1)+aceita(rpc([specific(7101,7001,'equipamento',equipamento)]),'RT cadastra equipamento 0 a 5 °C')
        regra('T1: medição com faixa inventada pelo cliente é recusada e a faixa do equipamento é aceita',com_equipamento+actor(3)
            +recusa(rpc([specific(7102,7002,'medicao',medicao(20,-100,300,True),author=3)]),'MEDICAO_FAIXA_DIVERGENTE','faixa -100 a 300 inventada')
            +recusa(rpc([specific(7103,7003,'medicao',medicao(20,0,5,True),author=3)]),'MEDICAO_AVALIACAO_DIVERGENTE','20 °C marcado dentro de 0 a 5')
            +recusa(rpc([specific(7104,7004,'medicao',medicao(4,None,None,True),author=3)]),'MEDICAO_FAIXA_DIVERGENTE','medição sem faixa')
            +recusa(rpc([specific(7105,7005,'medicao',{**medicao(20,0,5,True),'equipamentoId':uid(7999)},author=3)]),'MEDICAO_FAIXA_DIVERGENTE','equipamento inexistente')
            +aceita(rpc([specific(7106,7006,'medicao',medicao(20,0,5,False),author=3)]),'20 °C fora de 0 a 5')
            +aceita(rpc([specific(7107,7007,'medicao',medicao(3.5,0.0,5.0,True),author=3)]),'3,5 °C dentro de 0,0 a 5,0')
            +confere(f"{corpo_de(7006,'medicao')}->>'dentroDaFaixa'='false' and {corpo_de(7007,'medicao')}->>'dentroDaFaixa'='true'",'avaliação gravada é a calculada'))
        regra('T1: leitura offline com a faixa de uma versão anterior do equipamento continua aceita',com_equipamento
            +aceita(rpc([specific(7111,7001,'equipamento',{**equipamento,'minimo':2,'maximo':8},kind='ATUALIZACAO',base=1)]),'RT muda a faixa para 2 a 8 °C')
            +actor(3)
            +aceita(rpc([specific(7112,7012,'medicao',medicao(1,0,5,True),author=3)]),'leitura offline de 1 °C com a faixa antiga 0 a 5')
            +aceita(rpc([specific(7113,7013,'medicao',medicao(1,2,8,False),author=3)]),'leitura de 1 °C com a faixa atual 2 a 8')
            +recusa(rpc([specific(7114,7014,'medicao',medicao(1,1,9,True),author=3)]),'MEDICAO_FAIXA_DIVERGENTE','faixa 1 a 9 que o equipamento nunca teve')
            +recusa(rpc([specific(7115,7015,'medicao',medicao(1,0,5,False),author=3)]),'MEDICAO_AVALIACAO_DIVERGENTE','faixa antiga com avaliação invertida')
            +aceita(rpc([specific(7116,7012,'medicao',{'unidadeId':uid(11),'acaoCorretiva':'Porta fechada e nova leitura','acaoCorretivaEmMillis':1791000100000},kind='ATUALIZACAO',base=1,author=3)]),'ação corretiva depois da leitura offline'))
        regra('T1: no portal, a medição com acaoCorretiva também passa pela faixa do servidor',com_equipamento+actor(3)
            +recusa(portal_rpc(specific(7121,7021,'medicao',medicao(20,-100,300,True,acaoCorretiva='Ajuste da porta',acaoCorretivaEmMillis=1791000100000),author=3)),'MEDICAO_FAIXA_DIVERGENTE','portal: faixa inventada com acaoCorretiva')
            +aceita(portal_rpc(specific(7122,7022,'medicao',medicao(20,0,5,False,acaoCorretiva='Ajuste da porta',acaoCorretivaEmMillis=1791000100000),author=3)),'portal: faixa real com acaoCorretiva')
            +aceita(portal_rpc(specific(7123,7023,'medicao',medicao(20,-100,300,True),author=3)),'portal sem acaoCorretiva: o servidor troca a faixa pela do equipamento')
            +confere(f"{corpo_de(7023,'medicao')}->>'minimo'='0' and {corpo_de(7023,'medicao')}->>'maximo'='5' and {corpo_de(7023,'medicao')}->>'dentroDaFaixa'='false'",'portal grava a faixa e a avaliação do servidor'))
        def nc(**extra):
            return {'unidadeId':uid(11),'visitaId':uid(303),'descricao':'Porta da câmara sem vedação','fechada':False,'fechadaEmMillis':None,**extra}
        regra('T2: fechar NC sem situacaoAcao, por fechada ou fechadaEmMillis, só a gestora',actor(3)
            +aceita(rpc([specific(7201,7301,'nao_conformidade',nc(),author=3)]),'equipe registra a NC')
            +recusa(rpc([specific(7202,7301,'nao_conformidade',{'unidadeId':uid(11),'fechada':True},kind='ATUALIZACAO',base=1,author=3)]),'SEM_PERMISSAO','equipe fecha por fechada')
            +recusa(rpc([specific(7203,7301,'nao_conformidade',{'unidadeId':uid(11),'fechadaEmMillis':1791000200000},kind='ATUALIZACAO',base=1,author=3)]),'SEM_PERMISSAO','equipe fecha por fechadaEmMillis')
            +recusa(rpc([specific(7204,7302,'nao_conformidade',nc(fechada=True,fechadaEmMillis=1791000200000),author=3)]),'SEM_PERMISSAO','equipe registra NC já fechada')
            +recusa(portal_rpc(specific(7205,7301,'nao_conformidade',{'unidadeId':uid(11),'fechada':True},kind='ATUALIZACAO',base=1,author=3)),'SEM_PERMISSAO','equipe fecha pelo portal')
            +actor(1)
            +aceita(rpc([specific(7206,7301,'nao_conformidade',{'unidadeId':uid(11),'fechada':True,'fechadaEmMillis':1791000200000},kind='ATUALIZACAO',base=1)]),'RT fecha a NC')
            +actor(3)
            +recusa(rpc([specific(7207,7301,'nao_conformidade',{'unidadeId':uid(11),'fechada':False,'fechadaEmMillis':None},kind='ATUALIZACAO',base=2,author=3)]),'SEM_PERMISSAO','equipe reabre a NC')
            +confere(f"{corpo_de(7301,'nao_conformidade')}->>'fechada'='true' and (select version from public.synced_records where entity='nao_conformidade' and record_id='{uid(7301)}')=2",'só o fechamento da RT foi gravado'))
        em_andamento={'unidadeId':uid(11),'acaoCorretiva':'Trocar a vedação da porta','responsavel':'Rita Equipe','prazoIso':'2026-11-05','situacaoAcao':'EM_ANDAMENTO'}
        em_verificacao={'unidadeId':uid(11),'execucaoDescricao':'Vedação trocada','execucaoEmMillis':1791000300000,'situacaoAcao':'EM_VERIFICACAO'}
        concluida={'unidadeId':uid(11),'resultadoEficacia':'EFICAZ','verificacaoDescricao':'Porta conferida','verificacaoEmMillis':1791000400000,'situacaoAcao':'CONCLUIDA','fechada':True,'fechadaEmMillis':1791000400000}
        regra('T2: a situacaoAcao segue o grafo de transições e só a gestora tira a NC de EM_VERIFICACAO',actor(3)
            +aceita(rpc([specific(7211,7311,'nao_conformidade',nc(),author=3)]),'equipe registra a NC')
            +recusa(rpc([specific(7212,7311,'nao_conformidade',{**em_andamento,**em_verificacao},kind='ATUALIZACAO',base=1,author=3)]),'ACAO_TRANSICAO_INVALIDA','PENDENTE direto para EM_VERIFICACAO')
            +aceita(rpc([specific(7213,7311,'nao_conformidade',em_andamento,kind='ATUALIZACAO',base=1,author=3)]),'PENDENTE para EM_ANDAMENTO')
            +aceita(rpc([specific(7214,7311,'nao_conformidade',em_verificacao,kind='ATUALIZACAO',base=2,author=3)]),'EM_ANDAMENTO para EM_VERIFICACAO')
            +recusa(rpc([specific(7215,7311,'nao_conformidade',{'unidadeId':uid(11),'situacaoAcao':'EM_ANDAMENTO'},kind='ATUALIZACAO',base=3,author=3)]),'SEM_PERMISSAO','equipe devolve EM_VERIFICACAO para EM_ANDAMENTO')
            +recusa(rpc([specific(7216,7311,'nao_conformidade',{'unidadeId':uid(11),'situacaoAcao':'PENDENTE'},kind='ATUALIZACAO',base=3,author=3)]),'SEM_PERMISSAO','equipe devolve EM_VERIFICACAO para PENDENTE')
            +actor(1)
            +recusa(rpc([specific(7217,7311,'nao_conformidade',{'unidadeId':uid(11),'situacaoAcao':'PENDENTE'},kind='ATUALIZACAO',base=3)]),'ACAO_TRANSICAO_INVALIDA','RT volta EM_VERIFICACAO para PENDENTE')
            +aceita(rpc([specific(7218,7311,'nao_conformidade',concluida,kind='ATUALIZACAO',base=3)]),'RT conclui com eficácia')
            +recusa(rpc([specific(7219,7311,'nao_conformidade',{'unidadeId':uid(11),'situacaoAcao':'EM_ANDAMENTO','resultadoEficacia':'NAO_EFICAZ','fechada':False,'fechadaEmMillis':None},kind='ATUALIZACAO',base=4)]),'ACAO_TRANSICAO_INVALIDA','CONCLUIDA é o fim')
            +recusa(rpc([specific(7220,7312,'nao_conformidade',{**nc(),**em_andamento,**em_verificacao})]),'ACAO_TRANSICAO_INVALIDA','NC nova já em EM_VERIFICACAO')
            +actor(3)
            +aceita(rpc([specific(7221,7313,'nao_conformidade',nc(),author=3)]),'equipe registra outra NC')
            +aceita(rpc([specific(7222,7313,'nao_conformidade',em_andamento,kind='ATUALIZACAO',base=1,author=3)]),'outra NC em andamento')
            +aceita(rpc([specific(7223,7313,'nao_conformidade',em_verificacao,kind='ATUALIZACAO',base=2,author=3)]),'outra NC em verificação')
            +actor(1)
            +aceita(rpc([specific(7224,7313,'nao_conformidade',{'unidadeId':uid(11),'resultadoEficacia':'NAO_EFICAZ','verificacaoDescricao':'Vedação ainda solta','verificacaoEmMillis':1791000400000,'situacaoAcao':'EM_ANDAMENTO','fechada':False,'fechadaEmMillis':None},kind='ATUALIZACAO',base=3)]),'RT devolve com NAO_EFICAZ')
            +confere(f"{corpo_de(7311,'nao_conformidade')}->>'situacaoAcao'='CONCLUIDA' and {corpo_de(7313,'nao_conformidade')}->>'situacaoAcao'='EM_ANDAMENTO'",'estados finais'))
        regra('T3: equipe não exclui medição, lote, NC nem compromisso; a gestora exclui e o histórico continua',com_equipamento+actor(3)
            +aceita(rpc([specific(7301,7401,'medicao',medicao(3,0,5,True),author=3)]),'equipe registra medição')
            +aceita(rpc([specific(7302,7402,'nao_conformidade',nc(),author=3)]),'equipe registra NC')
            +recusa(rpc([specific(7303,7401,'medicao',{'unidadeId':uid(11)},kind='EXCLUSAO',base=1,author=3)]),'SEM_PERMISSAO','equipe exclui medição')
            +recusa(rpc([specific(7304,301,'lote',{'unidadeId':uid(11)},kind='EXCLUSAO',base=1,author=3)]),'SEM_PERMISSAO','equipe exclui lote')
            +recusa(rpc([specific(7305,7402,'nao_conformidade',{'unidadeId':uid(11)},kind='EXCLUSAO',base=1,author=3)]),'SEM_PERMISSAO','equipe exclui NC')
            +recusa(rpc([specific(7306,304,'compromisso',{'unidadeId':uid(11)},kind='EXCLUSAO',base=1,author=3)]),'SEM_PERMISSAO','equipe exclui compromisso')
            +recusa(portal_rpc(specific(7307,7402,'nao_conformidade',{'unidadeId':uid(11)},kind='EXCLUSAO',base=1,author=3)),'SEM_PERMISSAO','equipe exclui NC pelo portal')
            +confere(f"not exists(select 1 from public.synced_records where record_id in('{uid(7401)}','{uid(301)}','{uid(7402)}','{uid(304)}') and is_deleted)",'nada foi excluído pela equipe')
            +actor(1)
            +aceita(rpc([specific(7308,7401,'medicao',{'unidadeId':uid(11)},kind='EXCLUSAO',base=1)]),'RT exclui medição')
            +aceita(rpc([specific(7309,301,'lote',{'unidadeId':uid(11)},kind='EXCLUSAO',base=1)]),'RT exclui lote')
            +aceita(rpc([specific(7310,7402,'nao_conformidade',{'unidadeId':uid(11)},kind='EXCLUSAO',base=1)]),'RT exclui NC')
            +aceita(rpc([specific(7311,304,'compromisso',{'unidadeId':uid(11)},kind='EXCLUSAO',base=1)]),'RT exclui compromisso')
            +confere(f"(select count(*) from public.synced_records where record_id in('{uid(7401)}','{uid(301)}','{uid(7402)}','{uid(304)}') and is_deleted)=4"
                f" and (select count(*) from public.record_versions where record_id in('{uid(7401)}','{uid(301)}','{uid(7402)}','{uid(304)}'))=8"
                f" and (select count(*) from public.record_versions where record_id in('{uid(7401)}','{uid(301)}','{uid(7402)}','{uid(304)}') and version=1 and not is_deleted)=4",
                'exclusão lógica com as versões anteriores no histórico'))
        regra('T4: autoria da medição e da NC vem da sessão, não do corpo',com_equipamento+actor(3)
            +aceita(rpc([specific(7401,7501,'medicao',medicao(20,0,5,False,autorId=uid(4),autorNome='Fiscal da Vigilância Sanitária',
                acaoCorretiva='Câmara regulada',acaoCorretivaEmMillis=1791000100000,acaoAutorId=uid(4),acaoAutorNome='Fiscal da Vigilância Sanitária',acaoAutorRegistro='CRN-0'),author=3)]),'medição com autoria forjada')
            +aceita(rpc([specific(7401,7501,'medicao',medicao(20,0,5,False,autorId=uid(4),autorNome='Fiscal da Vigilância Sanitária',
                acaoCorretiva='Câmara regulada',acaoCorretivaEmMillis=1791000100000,acaoAutorId=uid(4),acaoAutorNome='Fiscal da Vigilância Sanitária',acaoAutorRegistro='CRN-0'),author=3)]),'reenvio idêntico continua reconhecido')
            +aceita(rpc([specific(7402,7502,'medicao',medicao(3,0,5,True,acaoAutorId=uid(4),acaoAutorNome='Fiscal da Vigilância Sanitária'),author=3)]),'medição sem ação com autor de ação forjado')
            +aceita(rpc([specific(7403,7503,'nao_conformidade',nc(autorId=uid(4),autorNome='Fiscal da Vigilância Sanitária'),author=3)]),'NC com autoria forjada')
            +aceita(rpc([specific(7404,7504,'medicao',medicao(3,0,5,True,autorId=uid(3),autorNome='Rita Equipe'),author=3)]),'medição com a autoria certa')
            +aceita(rpc([specific(7404,7504,'medicao',medicao(3,0,5,True,autorId=uid(3),autorNome='Rita Equipe'),author=3)]),'reenvio da autoria certa')
            +actor(1)
            +aceita(rpc([specific(7405,301,'lote',{'unidadeId':uid(11),'autorId':uid(4),'autorNome':'Fiscal da Vigilância Sanitária','observacao':'Conferido'},kind='ATUALIZACAO',base=1)]),'update do lote com outro autor')
            +confere(f"{corpo_de(7501,'medicao')}->>'autorId'='{uid(3)}' and {corpo_de(7501,'medicao')}->>'autorNome'='Rita Equipe'"
                f" and {corpo_de(7501,'medicao')}->>'acaoAutorId'='{uid(3)}' and {corpo_de(7501,'medicao')}->>'acaoAutorNome'='Rita Equipe'"
                f" and {corpo_de(7501,'medicao')}->'acaoAutorRegistro'='null'::jsonb"
                f" and (select count(*) from public.record_versions where record_id='{uid(7501)}')=1"
                f" and not({corpo_de(7502,'medicao')} ?| array['acaoAutorId','acaoAutorNome','acaoAutorRegistro'])"
                f" and {corpo_de(7503,'nao_conformidade')}->>'autorId'='{uid(3)}' and {corpo_de(7503,'nao_conformidade')}->>'autorNome'='Rita Equipe'"
                f" and (select submitted_body->>'autorNome'='Rita Equipe' from public.record_versions where record_id='{uid(7504)}')"
                f" and (select count(*) from public.record_versions where record_id='{uid(7504)}')=1"
                f" and {corpo_de(301,'lote')}->>'autorId'='{uid(1)}' and not({corpo_de(301,'lote')} ? 'autorNome') and {corpo_de(301,'lote')}->>'observacao'='Conferido'",
                'autoria gravada é a da sessão e o autor do lote não muda'))
        vence_z=(lot_date+datetime.timedelta(days=2)).isoformat()+'T02:59:00Z'
        regra('T5: validade do lote não muda depois de criada; o mesmo instante em ISO Z continua aceito',actor(1)
            +recusa(rpc([specific(7501,301,'lote',{'unidadeId':uid(11),'venceEmIso':(lot_date+datetime.timedelta(days=60)).isoformat()+'T23:59:00'},kind='ATUALIZACAO',base=1)]),'LOTE_VALIDADE_IMUTAVEL','RT estende a validade')
            +recusa(rpc([specific(7502,301,'lote',{'unidadeId':uid(11),'venceEmIso':lot_date.isoformat()+'T23:59:00'},kind='ATUALIZACAO',base=1)]),'LOTE_VALIDADE_IMUTAVEL','RT encurta a validade')
            +actor(3)
            +recusa(rpc([specific(7503,301,'lote',{'unidadeId':uid(11),'venceEmIso':(lot_date+datetime.timedelta(days=60)).isoformat()+'T23:59:00'},kind='ATUALIZACAO',base=1,author=3)]),'LOTE_VALIDADE_IMUTAVEL','equipe estende a validade')
            +aceita(rpc([specific(7504,301,'lote',{'unidadeId':uid(11),'venceEmIso':vence_z,'observacao':'Baixa de outra plataforma'},kind='ATUALIZACAO',base=1,author=3)]),'mesmo instante em ISO Z')
            +confere(f"app_private.lot_instant({corpo_de(301,'lote')}->>'venceEmIso','America/Sao_Paulo')=app_private.lot_instant('{lote['venceEmIso']}','America/Sao_Paulo')",'validade gravada é a original'))
        # Modelos de visita (docs/contrato-modelos-de-visita.md, migration 20261030000000).
        def item_de_modelo(n,**extra):
            return {'id':uid(9000+n),'ordem':n,'bloco':'Câmaras','titulo':f'Item {n}','texto':f'Critério do item {n}.',
                'exigeFotoQuandoNaoConforme':False,'gravidadePadrao':'MEDIA','normaReferencia':None,'permiteNaoSeAplica':True,**extra}
        itens_modelo=[item_de_modelo(1),item_de_modelo(2,tipo='numero',faixa={'minimo':0,'maximo':5,'unidade':'°C'}),
            item_de_modelo(3,tipo='texto'),item_de_modelo(4,tipo='sim_nao',naoConformeQuando='sim'),
            item_de_modelo(5,tipo='multipla_escolha',opcoes=[{'rotulo':'Funcionando','conforme':True},{'rotulo':'Parado','conforme':False}])]
        def modelo(**extra):
            return {'nome':'Câmaras frias','segmento':'RESTAURANTE','versao':1,'substituiVersao':None,'origemId':None,
                'situacao':'rascunho','doSistema':False,'itens':itens_modelo,**extra}
        def roteiro(change_id,record_id,body,kind='CRIACAO',base=0,author=1):
            return specific(change_id,record_id,'roteiro',body,kind=kind,base=base,author=author)
        def roteiro_de(record):
            return f"(select body from public.visit_templates where record_id='{uid(record)}')"
        regra('Modelos: só RT e nutricionista gravam, com contrato, versões e situação conferidos no servidor',actor(3)
            +recusa(rpc([roteiro(9101,9201,modelo(),author=3)]),'PERFIL_SEM_PERMISSAO','equipe cria modelo')
            +actor(1)
            +recusa(rpc([roteiro(9102,9202,modelo(itens=[item_de_modelo(1,tipo='numero')]))]),'ROTEIRO_INVALIDO','número sem faixa')
            +recusa(rpc([roteiro(9103,9203,modelo(itens=[item_de_modelo(1),item_de_modelo(3)]))]),'ROTEIRO_INVALIDO','ordem com buraco')
            +recusa(rpc([roteiro(9104,9204,modelo(doSistema=True))]),'ROTEIRO_INVALIDO','doSistema enviado pelo cliente')
            +recusa(rpc([roteiro(9105,9205,modelo(itens=[item_de_modelo(1,tipo='multipla_escolha',opcoes=[{'rotulo':'A','conforme':True},{'rotulo':'A','conforme':False}])]))]),'ROTEIRO_INVALIDO','opções repetidas')
            +recusa(rpc([{**roteiro(9106,9206,modelo()),'registroId':'roteiro-rdc216'}]),'ROTEIRO_PUBLICADO_IMUTAVEL','gravar o modelo do sistema')
            +recusa(rpc([roteiro(9107,9207,modelo(substituiVersao=uid(9201)))]),'ROTEIRO_VERSAO_INVALIDA','versão 1 substituindo outra')
            +recusa(rpc([roteiro(9108,9208,modelo(versao=2,substituiVersao=uid(9999)))]),'ROTEIRO_VERSAO_INVALIDA','versão 2 sem a anterior')
            +recusa(rpc([roteiro(9109,9209,modelo(situacao='arquivado'))]),'ROTEIRO_INVALIDO','criação já arquivada')
            +aceita(rpc([roteiro(9110,9210,modelo(unidadeId=uid(11)))]),'RT cria rascunho; a unidade enviada pelo app é ignorada')
            +aceita(rpc([roteiro(9110,9210,modelo(unidadeId=uid(11)))]),'replay idêntico')
            +aceita(rpc([roteiro(9111,9210,{'nome':'Câmaras frias e freezers','itens':itens_modelo[:3]},kind='ATUALIZACAO',base=1)]),'rascunho muda nome e itens')
            +recusa(rpc([roteiro(9112,9210,{'versao':2},kind='ATUALIZACAO',base=2)]),'ROTEIRO_VERSAO_INVALIDA','rascunho troca a versão')
            +aceita(rpc([roteiro(9113,9210,{'situacao':'publicado'},kind='ATUALIZACAO',base=2)]),'publicar')
            +recusa(rpc([roteiro(9114,9210,{'nome':'Outro nome'},kind='ATUALIZACAO',base=3)]),'ROTEIRO_PUBLICADO_IMUTAVEL','publicado muda nome')
            +recusa(rpc([roteiro(9115,9210,{'situacao':'rascunho'},kind='ATUALIZACAO',base=3)]),'ROTEIRO_PUBLICADO_IMUTAVEL','publicado volta a rascunho')
            +recusa(rpc([roteiro(9116,9210,{},kind='EXCLUSAO',base=3)]),'ROTEIRO_PUBLICADO_IMUTAVEL','excluir publicado')
            +aceita(rpc([roteiro(9117,9211,modelo(versao=2,substituiVersao=uid(9210),situacao='publicado',itens=itens_modelo))]),'nova versão publicada')
            +aceita(rpc([roteiro(9118,9210,{'situacao':'arquivado'},kind='ATUALIZACAO',base=3)]),'arquivar a versão 1')
            +aceita(rpc([roteiro(9119,9210,{'situacao':'publicado'},kind='ATUALIZACAO',base=4)]),'desarquivar')
            +aceita(portal_rpc(roteiro(9120,9212,modelo(nome='Rascunho do portal'))),'portal cria rascunho')
            +aceita(portal_rpc(roteiro(9121,9212,{},kind='EXCLUSAO',base=1)),'portal exclui rascunho')
            +confere(f"{roteiro_de(9210)}->>'situacao'='publicado' and jsonb_array_length({roteiro_de(9210)}->'itens')=3"
                f" and (select count(*) from public.visit_template_versions where record_id='{uid(9210)}')=5"
                f" and (select is_deleted from public.visit_templates where record_id='{uid(9212)}') and not ({roteiro_de(9210)} ? 'unidadeId')",'estado e histórico dos modelos')
            +actor(3)
            +f"do $$ declare j jsonb:=public.visit_templates_json('{uid(10)}'); begin if jsonb_array_length(j)<>2 or j->0->'corpo'->>'id' is distinct from j->0->>'id' or jsonb_typeof(j->0->'versao')<>'number' then raise exception 'Equipe não leu os modelos: %',j; end if; end $$;\n"
            +actor(4)
            +f"do $$ begin perform public.visit_templates_json('{uid(10)}'); raise exception 'Outra organização leu os modelos'; exception when insufficient_privilege then null; end $$;\n"
            +f"do $$ begin if exists(select 1 from public.visit_templates where record_id='{uid(9210)}') then raise exception 'Outra organização leu a tabela'; end if; end $$;\n")
        def resposta(change_id,visita,item_id,valor,resposta_,author=1,anexos=None,kind='CRIACAO',base=0):
            return {'id':uid(change_id),'registroId':item_id,'entidade':'resposta_de_visita','tipo':kind,
                'corpo':json.dumps({'unidadeId':uid(11),'visitaId':uid(visita),'itemId':item_id,'resposta':resposta_,'valor':valor,
                    'comentario':None,'anexos':anexos or [],'respondidoEmMillis':1791000000500}),
                'criadaEmMillis':1791000000000,'autorId':uid(author),'versaoBase':base}
        extra={'id':uid(9400),'ordem':1,'bloco':'Itens extras','titulo':'Ralo entupido','texto':'Ralo da área de lavagem entupido.','tipo':'texto'}
        regra('Modelos: visita guarda versão e itens extras; respostas seguem o tipo do item',actor(1)
            +aceita(rpc([roteiro(9301,9210,modelo(situacao='publicado'))]),'modelo publicado')
            +recusa(rpc([specific(9302,9311,'visita',{**visita,'roteiroId':uid(9210),'roteiroVersao':1,'itensExtras':[{**extra,'bloco':'Outro bloco'}]})]),'VISITA_INVALIDA','item extra fora do bloco')
            +recusa(rpc([specific(9303,9312,'visita',{**visita,'roteiroId':uid(9210),'roteiroVersao':'1'})]),'VISITA_INVALIDA','roteiroVersao como texto')
            +aceita(rpc([specific(9304,9310,'visita',{**visita,'roteiroId':uid(9210),'roteiroVersao':1,'itensExtras':[extra]})]),'visita com o modelo e um item extra')
            +aceita(rpc([resposta(9305,9310,uid(9002),'4.5','CONFORME')]),'4,5 °C dentro de 0 a 5')
            +recusa(rpc([resposta(9306,9310,uid(9002),'9','CONFORME')]),'RESPOSTA_INCOERENTE','9 °C marcado conforme')
            +aceita(rpc([resposta(9307,9310,uid(9002),'9','NAO_CONFORME',kind='ATUALIZACAO',base=1)]),'9 °C fora da faixa, corrigindo a leitura')
            +recusa(rpc([resposta(9308,9310,uid(9001),'texto','CONFORME')]),'RESPOSTA_INCOERENTE','conformidade com valor')
            +aceita(rpc([resposta(9309,9310,uid(9003),'Câmara limpa','REGISTRADO')]),'texto registrado')
            +recusa(rpc([resposta(9320,9310,uid(9004),'sim','CONFORME')]),'RESPOSTA_INCOERENTE','sim é não conforme neste item')
            +aceita(rpc([resposta(9321,9310,uid(9005),'Parado','NAO_CONFORME')]),'opção não conforme')
            +aceita(rpc([resposta(9322,9310,uid(9400),'Chamado aberto','REGISTRADO')]),'item extra registrado')
            +recusa(rpc([resposta(9323,303,'rdc216-01','x','REGISTRADO')]),'RESPOSTA_INCOERENTE','RDC 216 não registra texto')
            +aceita(rpc([resposta(9324,303,'rdc216-02',None,'NAO_SE_APLICA')]),'RDC 216 não se aplica')
            +confere(f"(select count(*) from public.synced_records where entity='resposta_de_visita' and body->>'visitaId'='{uid(9310)}')=4",'respostas gravadas'))
        regra('Arquivar: insumo e ficha aceitam só arquivado booleano',actor(1)
            +recusa(rpc([specific(9501,101,'insumo',{'unidadeId':uid(11),'arquivado':'sim'},kind='ATUALIZACAO',base=1)]),'INSUMO_INVALIDO','arquivado como texto')
            +aceita(rpc([specific(9502,9601,'insumo',{'unidadeId':uid(11),'nome':'Farinha','precoCentavos':500,'precoPorQuantidade':1,'precoPorUnidade':'QUILO',
                'densidade':1,'composicaoPor100':{k:(2 if k=='gordurasTotais' else 1) for k in ['kcal','carboidratos','acucaresTotais','acucaresAdicionados','proteinas','gordurasTotais','gordurasSaturadas','gordurasTrans','fibra','sodio']},
                'alergenicos':[],'podeConter':[],'origemDaComposicao':'ESTIMADA','transgenico':False})]),'insumo novo')
            +aceita(rpc([specific(9503,9601,'insumo',{'unidadeId':uid(11),'arquivado':True},kind='ATUALIZACAO',base=1)]),'arquiva o insumo')
            +aceita(rpc([specific(9504,9602,'ficha_tecnica',{'unidadeId':uid(11),'nome':'Pão','versao':1,'porcoes':10,'rendimento':{'valor':1,'unidade':'QUILO'},
                'conservacao':'AMBIENTE','ingredientes':[{'insumoId':uid(9601),'quantidade':1,'unidade':'QUILO','fatorDeCorrecao':1}],'modoDePreparo':[],'utensilios':[]})]),'ficha nova')
            +recusa(rpc([specific(9505,9602,'ficha_tecnica',{'unidadeId':uid(11),'nome':'Outro pão'},kind='ATUALIZACAO',base=1)]),'FICHA_INVALIDA','ficha continua imutável')
            +recusa(rpc([specific(9506,9602,'ficha_tecnica',{'unidadeId':uid(11),'arquivado':True},kind='ATUALIZACAO',base=7)]),'VERSAO_CONFLITANTE','arquivar com versão velha')
            +actor(3)
            +recusa(rpc([specific(9507,9602,'ficha_tecnica',{'unidadeId':uid(11),'arquivado':True},kind='ATUALIZACAO',base=1,author=3)]),'SEM_PERMISSAO','equipe arquiva ficha')
            +actor(1)
            +aceita(portal_rpc(specific(9508,9602,'ficha_tecnica',{'unidadeId':uid(11),'arquivado':True},kind='ATUALIZACAO',base=1)),'portal arquiva a ficha')
            +confere(f"{corpo_de(9601,'insumo')}->'arquivado'='true'::jsonb and {corpo_de(9602,'ficha_tecnica')}->'arquivado'='true'::jsonb"
                f" and {corpo_de(9602,'ficha_tecnica')}->>'nome'='Pão'"
                f" and exists(select 1 from public.audit_events where record_id='{uid(9602)}')",'arquivados, ficha intacta e trilha do portal'))
        execute('Faixas privadas não podem ser lidas ou modificadas por JWT ou workers',sql="select not has_table_privilege('authenticated','app_private.lot_ranges','SELECT') and not has_table_privilege('authenticated','app_private.lot_sequence_counters','UPDATE') and not has_table_privilege('saniflow_billing_worker','app_private.lot_ranges','SELECT') and not has_function_privilege('anon','public.reserve_lot_range(uuid,uuid,date,uuid)','EXECUTE');",expected='t')
        execute('Calendário de lote usa ano e converte Z/offset para timezone da unidade',sql="""
select app_private.lot_local_time('2026-10-03T01:30:00Z','America/Sao_Paulo')='2026-10-02T22:30:00'::timestamp
and app_private.lot_local_time('2026-10-03T01:30:00-03:00','America/Sao_Paulo')='2026-10-03T01:30:00'::timestamp
and app_private.lot_local_time('2026-10-03','Pacific/Kiritimati')='2026-10-03'::timestamp
and app_private.lot_local_time('2026-02-30','America/Sao_Paulo') is null;
""",expected='t')
        concurrent_sql=[]
        for number,who in [(810001,1),(810002,3)]:
            path=workspace/f'lot-reserve-{who}.sql'
            path.write_text(actor(who)+f"select public.reserve_lot_range('{uid(11)}','{uid(number)}','{(lot_date+datetime.timedelta(days=1)).isoformat()}','{uid(number+100)}');",encoding='utf-8')
            concurrent_sql.append(path)
        with ThreadPoolExecutor(max_workers=2) as pool:
            reserved_results=list(pool.map(lambda path:run([*psql,'-f',path],timeout=30),concurrent_sql))
        ranges=[json.loads(next((line for line in result.stdout.splitlines() if line.startswith('{')),'{}')) for result in reserved_results]
        nonoverlap=all(result.returncode==0 for result in reserved_results) and all('inicio' in value for value in ranges)
        nonoverlap=nonoverlap and (ranges[0]['fim']<ranges[1]['inicio'] or ranges[1]['fim']<ranges[0]['inicio'])
        results.append({'teste':'Dois owners e dispositivos concorrentes recebem blocos disjuntos persistidos','passou':nonoverlap,'saida':json.dumps(ranges)})
        execute('Retry reaproveita exatamente a reserva persistida e não incrementa contador',sql=actor(1)+f"select public.reserve_lot_range('{uid(11)}','{uid(810001)}','{(lot_date+datetime.timedelta(days=1)).isoformat()}','{uid(810101)}')='{json.dumps(ranges[0])}'::jsonb;",expected='t')
        execute('Perda do contador não reutiliza intervalos já persistidos',sql=f"begin; delete from app_private.lot_sequence_counters where unit_id='{uid(11)}' and local_date='{lot_date+datetime.timedelta(days=1)}';"+actor(1)+f"select public.reserve_lot_range('{uid(11)}','{uid(810009)}','{lot_date+datetime.timedelta(days=1)}','{uid(810109)}')->>'inicio'='{max(r['fim'] for r in ranges)+1}'; rollback;",expected='t')
        execute('Request ID não promove outro owner nem aceita payload diferente',sql=actor(3)+f"""
do $$ begin begin perform public.reserve_lot_range('{uid(11)}','{uid(810001)}','{(lot_date+datetime.timedelta(days=1)).isoformat()}','{uid(810101)}'); raise exception 'Owner alheio'; exception when insufficient_privilege then null; end; end $$;
"""+actor(1)+f"""
do $$ begin begin perform public.reserve_lot_range('{uid(11)}','{uid(810003)}','{(lot_date+datetime.timedelta(days=1)).isoformat()}','{uid(810101)}'); raise exception 'Request reutilizado'; exception when invalid_parameter_value then null; end; end $$; select true;
""",expected='t')
        execute('Faixa nega cliente, tenant alheio e unidade não atribuída',sql=actor(2)+f"do $$ begin begin perform public.reserve_lot_range('{uid(11)}','{uid(811001)}','{lot_date}','{uid(811002)}'); raise exception 'Cliente reservado'; exception when insufficient_privilege then null; end; end $$;"+actor(4)+f"do $$ begin begin perform public.reserve_lot_range('{uid(11)}','{uid(811003)}','{lot_date}','{uid(811004)}'); raise exception 'Tenant alheio'; exception when insufficient_privilege then null; end; end $$;"+actor(3)+f"do $$ begin begin perform public.reserve_lot_range('{uid(12)}','{uid(811005)}','{lot_date}','{uid(811006)}'); raise exception 'Unidade alheia'; exception when insufficient_privilege then null; end; end $$; select true;",expected='t')
        execute('Faixa sem sessão e após revogação é recusada',sql=f"begin; delete from auth.sessions where id='{uid(500001)}';"+actor(1)+f"do $$ begin begin perform public.reserve_lot_range('{uid(11)}','{uid(812001)}','{lot_date}','{uid(812002)}'); raise exception 'Sessão revogada'; exception when sqlstate '28000' then null; end; end $$; select true; rollback;",expected='t')
        execute('Faixa não amplia módulo etiquetagem para escrita de validades',sql=f"begin; update public.unit_memberships set modules=array['etiquetagem'] where user_id='{uid(3)}';"+actor(3)+f"do $$ begin begin perform public.reserve_lot_range('{uid(11)}','{uid(812003)}','{lot_date}','{uid(812004)}'); raise exception 'Grant ampliado'; exception when insufficient_privilege then null; end; end $$; select true; rollback;",expected='t')
        execute('Faixa usa calendário da unidade e recusa datas fora de hoje até mais sete',sql=f"begin; update public.units set time_zone='Pacific/Kiritimati' where id='{uid(21)}';"+actor(4)+f"""
do $$ declare today date:=(statement_timestamp() at time zone 'Pacific/Kiritimati')::date; r jsonb; begin
r:=public.reserve_lot_range('{uid(21)}','{uid(813001)}',today,'{uid(813002)}'); if r->>'data'<>today::text then raise exception 'Data do timezone errada'; end if;
begin perform public.reserve_lot_range('{uid(21)}','{uid(813003)}',today-1,'{uid(813004)}'); raise exception 'Passado aceito'; exception when invalid_parameter_value then null; end;
begin perform public.reserve_lot_range('{uid(21)}','{uid(813005)}',today+8,'{uid(813006)}'); raise exception 'Futuro aceito'; exception when invalid_parameter_value then null; end;
end $$; select true; rollback;
""",expected='t')
        missing_range={key:value for key,value in lote.items() if key!='reservaId'}
        execute('Lote novo sem faixa é rejeitado sem recodificar o payload',sql=actor(1)+f"select {rpc([specific(820001,820002,'lote',{**missing_range,'codigo':code(allocated['inicio']+1)})])}->'recusados'->0->>'motivo'='FAIXA_DE_LOTE_OBRIGATORIA';",expected='t')
        execute('Update base zero não cria lote novo sem prova de reserva',sql=actor(1)+f"select {rpc([specific(822001,822002,'lote',{**missing_range,'codigo':code(allocated['inicio']+1)},kind='ATUALIZACAO',base=0)])}->'recusados'->0->>'motivo'='FAIXA_DE_LOTE_OBRIGATORIA';",expected='t')
        execute('Faixa de outro owner não autoriza lote mesmo na mesma unidade',sql=actor(3)+f"select {rpc([specific(820003,820004,'lote',{**lote,'codigo':code(allocated['inicio']+1),'baixaCustoEstimado':None,'autorId':uid(3)},author=3)])}->'recusados'->0->>'motivo'='FAIXA_DE_LOTE_INVALIDA';",expected='t')
        execute('Sequência fora da faixa e prefixo de outra data são rejeitados',sql=actor(1)+f"select {rpc([specific(820005,820006,'lote',{**lote,'codigo':code(allocated['fim']+1)})])}->'recusados'->0->>'motivo'='FAIXA_DE_LOTE_INVALIDA' and {rpc([specific(820007,820008,'lote',{**lote,'codigo':'L-0101-02'})])}->'recusados'->0->>'motivo'='FAIXA_DE_LOTE_INVALIDA';",expected='t')
        execute('Código já emitido não pode identificar outro UUID de lote',sql=actor(1)+f"select {rpc([specific(820009,820010,'lote',lote)])}->'recusados'->0->>'motivo'='LOTE_CODIGO_DUPLICADO';",expected='t')
        execute('Faixas emitidas não mudam nem pelo owner e não aparecem no snapshot',sql=f"do $$ begin begin update app_private.lot_ranges set end_sequence=1 where id='{allocated['reservaId']}'; raise exception 'Reserva alterada'; exception when insufficient_privilege then null; end; end $$;"+actor(1)+"select not (public.portal_snapshot()->'registros' ? 'lot_ranges') and not (public.portal_snapshot()->'registros' ? 'faixas');",expected='t')
        batch=[specific(820011,820012,'lote',{**lote,'codigo':code(allocated['inicio']+1)}),specific(820013,820014,'lote',{**lote,'codigo':code(allocated['inicio']+1)})]
        execute('Dois lotes de UUID distintos no mesmo batch aceitam somente um código',sql=actor(1)+f"with result as(select {rpc(batch)} data) select jsonb_array_length(data->'aceitos')=1 and data->'recusados'->0->>'motivo'='LOTE_CODIGO_DUPLICADO' from result;",expected='t')
        execute('Reserva pode emitir outro lote com sequência diferente sem alterar o wire Z',sql=actor(1)+f"select jsonb_array_length({rpc([specific(820015,820016,'lote',{**lote,'codigo':code(allocated['inicio']+2),'manipuladoEmIso':lot_date.isoformat()+'T12:00:00Z','venceEmIso':(lot_date+datetime.timedelta(days=1)).isoformat()+'T12:00:00Z'})])}->'aceitos')=1;",expected='t')
        execute('Lote guarda ISO original sem normalização e bloqueia troca de código ou reserva',sql=actor(1)+f"select (select body->>'manipuladoEmIso'='{lot_date.isoformat()}T12:00:00Z' from public.synced_records where entity='lote' and record_id='{uid(820016)}') and {rpc([specific(820017,820016,'lote',{'unidadeId':uid(11),'codigo':code(allocated['inicio']+3)},kind='ATUALIZACAO',base=1)])}->'recusados'->0->>'motivo'='LOTE_IDENTIDADE_IMUTAVEL' and {rpc([specific(820018,820016,'lote',{'unidadeId':uid(11),'reservaId':uid(999991)},kind='ATUALIZACAO',base=1)])}->'recusados'->0->>'motivo'='LOTE_IDENTIDADE_IMUTAVEL';",expected='t')
        execute('Mudança de timezone não invalida faixa antiga nem reinterpreta etiqueta ISO Z já emitida',sql=f"begin; update public.units set time_zone='Pacific/Kiritimati' where id='{uid(11)}';"+actor(1)+f"""
select public.reserve_lot_range('{uid(11)}','{uid(800001)}','{lot_date}','{uid(800002)}')->>'timeZone'='America/Sao_Paulo'
and jsonb_array_length({rpc([specific(825101,825102,'lote',{**lote,'codigo':code(allocated['inicio']+8),'manipuladoEmIso':lot_date.isoformat()+'T23:00:00Z','venceEmIso':(lot_date+datetime.timedelta(days=1)).isoformat()+'T23:00:00Z'})])}->'aceitos')=1
and public.reserve_lot_range('{uid(11)}','{uid(825103)}',(statement_timestamp() at time zone 'Pacific/Kiritimati')::date,'{uid(825104)}')->>'timeZone'='Pacific/Kiritimati'
and exists(select 1 from jsonb_array_elements(public.portal_snapshot()->'registros'->'lote') row
  where row->>'id'='{uid(301)}' and row->>'timeZone'='America/Sao_Paulo'
    and row->'corpo'->>'manipuladoEmIso'='{lote['manipuladoEmIso']}' and not(row->'corpo' ? 'timeZone'))
and not has_function_privilege(current_user,'app_private.lot_snapshot_zone(uuid,uuid,jsonb)','EXECUTE');
rollback;
""",expected='t')
        semantic_lot={**lote,'codigo':code(allocated['inicio']+10),'manipuladoEmIso':lot_date.isoformat()+'T01:30:00'}
        execute('Lote aceita horário local como o mesmo instante ISO Z sem recodificar',sql=actor(1)+f"select jsonb_array_length({rpc([specific(826001,826002,'lote',semantic_lot)])}->'aceitos')=1;",expected='t')
        execute('Baixa de outra plataforma mantém instante da etiqueta e grava wire enviado',sql=actor(1)+f"select jsonb_array_length({rpc([specific(826003,826002,'lote',{'unidadeId':uid(11),'manipuladoEmIso':lot_date.isoformat()+'T04:30:00Z','observacao':'Mesmo instante em ISO Z'},kind='ATUALIZACAO',base=1)])}->'aceitos')=1;",expected='t')
        execute('Instante de manipulação um minuto diferente é recusado',sql=actor(1)+f"select {rpc([specific(826004,826002,'lote',{'unidadeId':uid(11),'manipuladoEmIso':lot_date.isoformat()+'T04:31:00Z'},kind='ATUALIZACAO',base=2)])}->'recusados'->0->>'motivo'='LOTE_IDENTIDADE_IMUTAVEL' and (select body->>'manipuladoEmIso'='{lot_date.isoformat()}T04:30:00Z' from public.synced_records where entity='lote' and record_id='{uid(826002)}');",expected='t')
        execute('Data do portal equivale à meia-noite local sem mudar etiqueta',sql=actor(1)+f"select jsonb_array_length({rpc([specific(826005,826006,'lote',{**lote,'codigo':code(allocated['inicio']+11),'manipuladoEmIso':lot_date.isoformat()})])}->'aceitos')=1;",expected='t')
        execute('Update aceita date-only como timestamp local equivalente',sql=actor(1)+f"select jsonb_array_length({rpc([specific(826007,826006,'lote',{'unidadeId':uid(11),'manipuladoEmIso':lot_date.isoformat()+'T00:00:00'},kind='ATUALIZACAO',base=1)])}->'aceitos')=1;",expected='t')
        execute('Fuso de reserva também mantém instante em update após mudança da unidade',sql=f"begin; update public.units set time_zone='UTC' where id='{uid(11)}';"+actor(1)+f"select jsonb_array_length({rpc([specific(826008,826002,'lote',{'unidadeId':uid(11),'manipuladoEmIso':lot_date.isoformat()+'T01:30:00'},kind='ATUALIZACAO',base=2)])}->'aceitos')=1; rollback;",expected='t')
        execute('Histórico conserva representações originais antes e depois de update equivalente',sql=actor(1)+f"select exists(select 1 from public.record_versions where entity='lote' and record_id='{uid(826002)}' and version=1 and body->>'manipuladoEmIso'='{lot_date.isoformat()}T01:30:00') and exists(select 1 from public.record_versions where entity='lote' and record_id='{uid(826002)}' and version=2 and body->>'manipuladoEmIso'='{lot_date.isoformat()}T04:30:00Z');",expected='t')
        execute('Trigger bloqueia instante distinto tanto UPDATE direto quanto INSERT upsert',sql=f"""
do $$ begin
begin update public.synced_records set body=body||jsonb_build_object('manipuladoEmIso','{lot_date.isoformat()}T04:31:00Z')
where entity='lote' and record_id='{uid(826002)}'; raise exception 'Trigger permitiu mudar instante';
exception when sqlstate '22023' then null; end;
begin insert into public.synced_records(organization_id,unit_id,entity,record_id,version,body,last_change_id,updated_by)
select organization_id,unit_id,entity,record_id,version,body||jsonb_build_object('manipuladoEmIso','{lot_date.isoformat()}T04:31:00Z'),last_change_id,updated_by
from public.synced_records where entity='lote' and record_id='{uid(826002)}'
on conflict(organization_id,entity,record_id) do update set body=excluded.body;
raise exception 'Upsert permitiu mudar instante'; exception when sqlstate '22023' then null; end;
end $$; select true;
""",expected='t')
        validity_rule={'quantidade':3,'unidade':'DIAS','base':'MANIPULACAO','venceNoFimDoDia':True,'normaReferencia':None,'observacao':'Regra cadastrada pela profissional'}
        metadata_native={**lote,'codigo':code(allocated['inicio']+20),'regra':validity_rule}
        execute('Regra nativa válida persiste sem recalcular vencimento nem mudar origem',sql=actor(1)+f"select jsonb_array_length({rpc([specific(827001,827002,'lote',metadata_native)])}->'aceitos')=1;",expected='t')
        execute('Snapshot de regra nativa preserva metadados e vencimento enviados',sql=actor(1)+f"select exists(select 1 from public.synced_records where entity='lote' and record_id='{uid(827002)}' and body->'regra'='{json.dumps(validity_rule)}'::jsonb and body->>'venceEmIso'='{lote['venceEmIso']}' and body->>'regraSugerida'='{str(lote['regraSugerida']).lower()}');",expected='t')
        execute('Regra vazia do portal permanece desconhecida sem gerar sugestão',sql=actor(1)+f"select jsonb_array_length({rpc([specific(827003,827004,'lote',{**lote,'codigo':code(allocated['inicio']+21),'regra':{}})])}->'aceitos')=1;",expected='t')
        execute('Legado manual sem regra continua aceito sem preencher metadados',sql=actor(1)+f"select jsonb_array_length({rpc([specific(827005,827006,'lote',{**lote,'codigo':code(allocated['inicio']+22)})])}->'aceitos')=1;",expected='t')
        execute('Regra omitida ou vazia permanece assim no corpo e no histórico',sql=actor(1)+f"select (select body->'regra'='{{}}'::jsonb from public.synced_records where entity='lote' and record_id='{uid(827004)}') and not(select body ? 'regra' from public.synced_records where entity='lote' and record_id='{uid(827006)}') and not(select body ? 'regra' from public.record_versions where entity='lote' and record_id='{uid(827006)}' and version=1);",expected='t')
        malformed_rules=[('regra string','3 dias'),('regra array',[]),('regra null',None),('objeto parcial',{'quantidade':3}),('quantidade negativa',{**validity_rule,'quantidade':-1}),('quantidade fracionária',{**validity_rule,'quantidade':1.5}),('quantidade texto',{**validity_rule,'quantidade':'3'}),('quantidade enorme',{**validity_rule,'quantidade':36501}),('unidade inválida',{**validity_rule,'unidade':'MESES'}),('base inválida',{**validity_rule,'base':'CLIENTE'}),('boolean texto',{**validity_rule,'venceNoFimDoDia':'true'}),('norma objeto',{**validity_rule,'normaReferencia':{}}),('observação enorme',{**validity_rule,'observacao':'x'*2001})]
        for number,(reason,rule) in enumerate(malformed_rules):
            execute('Lote rejeita metadados de validade malformados: '+reason,sql=actor(1)+f"select {rpc([specific(827101+number*2,827102+number*2,'lote',{**lote,'codigo':code(allocated['inicio']+23+number),'regra':rule})])}->'recusados'->0->>'motivo'='LOTE_REGRA_INVALIDA';",expected='t')
        execute('Update não injeta regra inválida em lote já persistido',sql=actor(1)+f"select {rpc([specific(827301,827002,'lote',{'unidadeId':uid(11),'regra':{**validity_rule,'quantidade':0}},kind='ATUALIZACAO',base=1)])}->'recusados'->0->>'motivo'='LOTE_REGRA_INVALIDA' and (select body->'regra'='{json.dumps(validity_rule)}'::jsonb from public.synced_records where entity='lote' and record_id='{uid(827002)}');",expected='t')
        execute('Metadata válida não contorna prova de faixa do lote',sql=actor(1)+f"select {rpc([specific(827302,827303,'lote',{**missing_range,'codigo':code(allocated['inicio']+40),'regra':validity_rule})])}->'recusados'->0->>'motivo'='FAIXA_DE_LOTE_OBRIGATORIA';",expected='t')
        execute('Validator de metadados de lote não concede execução aos clientes',sql=actor(3)+"select not has_function_privilege(current_user,'app_private.valid_validity_rule(jsonb)','EXECUTE') and not has_function_privilege(current_user,'app_private.record_contract_before_lot_metadata(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid)','EXECUTE');",expected='t')
        registration_body={**lote,'codigo':code(allocated['inicio']+45)}
        registration_body.pop('autorId',None)
        execute('Lote mínimo sem captura ou autoria persiste sem inventar campos do corpo',sql=actor(1)+f"select jsonb_array_length({rpc([specific(828001,828002,'lote',registration_body)])}->'aceitos')=1;",expected='t')
        execute('Snapshot fornece registro servidor versão1 separado de captura e autoria indisponíveis',sql=actor(1)+f"""
select exists(select 1 from jsonb_array_elements(public.portal_snapshot()->'registros'->'lote') row
  join public.record_versions v on v.record_id='{uid(828002)}' and v.entity='lote' and v.version=1
    and v.organization_id='{uid(10)}' and v.unit_id='{uid(11)}'
  where row->>'id'='{uid(828002)}' and (row->>'registradoEmMillis')::bigint=floor(extract(epoch from v.server_created_at)*1000)::bigint
    and (row->>'registradoEmMillis')::bigint between 1 and 4102444800000
    and row->'corpo'=v.body and not(row->'corpo' ? 'criadoEmMillis') and not(row->'corpo' ? 'autorId') and not(row->'corpo' ? 'autorNome'));
""",expected='t')
        execute('Registro de lote fica estável após update e snapshot não muda corpos hashes ou versões',sql=actor(1)+f"""
do $$ declare before_rows jsonb; after_rows jsonb; registered bigint; result jsonb; begin
select jsonb_agg(to_jsonb(v) order by v.version) into before_rows from public.record_versions v
where v.organization_id='{uid(10)}' and v.entity='lote' and v.record_id='{uid(828002)}';
select (row->>'registradoEmMillis')::bigint into registered from jsonb_array_elements(public.portal_snapshot()->'registros'->'lote') row where row->>'id'='{uid(828002)}';
perform public.portal_snapshot_json(); perform public.portal_snapshot();
select jsonb_agg(to_jsonb(v) order by v.version) into after_rows from public.record_versions v
where v.organization_id='{uid(10)}' and v.entity='lote' and v.record_id='{uid(828002)}';
if before_rows is distinct from after_rows then raise exception 'Snapshot mudou histórico'; end if;
result:={rpc([specific(828003,828002,'lote',{'unidadeId':uid(11),'observacao':'Operação posterior ao registro'},kind='ATUALIZACAO',base=1)])};
if jsonb_array_length(result->'aceitos')<>1 then raise exception 'Update falhou'; end if;
if not exists(select 1 from jsonb_array_elements(public.portal_snapshot()->'registros'->'lote') row where row->>'id'='{uid(828002)}' and (row->>'registradoEmMillis')::bigint=registered and row->>'versao'='2') then raise exception 'Tempo do registro mudou'; end if;
if before_rows->0 is distinct from(select to_jsonb(v) from public.record_versions v where v.organization_id='{uid(10)}' and v.entity='lote' and v.record_id='{uid(828002)}' and v.version=1) then raise exception 'Original mudou após update'; end if;
end $$; select true;
""",expected='t')
        execute('Helper de registro é privado e não retorna tempo de outro escopo ou entidade',sql=f"select app_private.lot_record_registered_at('{uid(20)}','{uid(11)}','{uid(828002)}') is null and app_private.lot_record_registered_at('{uid(10)}','{uid(12)}','{uid(828002)}') is null and app_private.lot_record_registered_at('{uid(10)}','{uid(11)}','{uid(201)}') is null and not has_function_privilege('authenticated','app_private.lot_record_registered_at(uuid,uuid,uuid)','EXECUTE') and not has_function_privilege('anon','app_private.lot_record_registered_at(uuid,uuid,uuid)','EXECUTE');",expected='t')
        captured_lot={**lote,'codigo':code(allocated['inicio']+46),'criadoEmMillis':1791000000000}
        execute('Tempo de captura explícito permanece no corpo e não é substituído por registro servidor',sql=actor(1)+f"select jsonb_array_length({rpc([specific(828004,828005,'lote',captured_lot)])}->'aceitos')=1;",expected='t')
        execute('Snapshot distingue captura enviada do registro servidor sem mudar outro DTO',sql=actor(1)+f"select exists(select 1 from jsonb_array_elements(public.portal_snapshot()->'registros'->'lote') row where row->>'id'='{uid(828005)}' and row->'corpo'->>'criadoEmMillis'='1791000000000' and row->>'registradoEmMillis' is null) and not exists(select 1 from jsonb_array_elements(public.portal_snapshot()->'registros'->'produto') row where row ? 'registradoEmMillis');",expected='t')
        execute('Cliente autorizado lê somente registro do lote scoped mantendo custo oculto',sql=actor(3)+f"select exists(select 1 from jsonb_array_elements(public.portal_snapshot()->'registros'->'lote') row where row->>'id'='{uid(828002)}' and row->>'registradoEmMillis' is not null and row->>'unidadeId'='{uid(11)}' and not(row->'corpo' ? 'baixaCustoEstimado')) and public.portal_snapshot_json()::jsonb->'registros'=public.portal_snapshot()->'registros';",expected='t')
        malformed_optionals=[('captura objeto','criadoEmMillis',{}),('captura array','criadoEmMillis',[]),('captura boolean','criadoEmMillis',True),('captura string','criadoEmMillis','1791000000000'),('captura negativa','criadoEmMillis',-1),('captura fracionária','criadoEmMillis',1.5),('captura após limite','criadoEmMillis',4102444800001),('autor UUID inválido','autorId','sem-atribuicao'),('autor UUID sem formato canônico','autorId',uid(1).replace('-','')),('autor objeto','autorId',{'valor':uid(1)}),('nome boolean','autorNome',True),('nome vazio','autorNome',' '),('nome longo','autorNome','x'*201),('registro array','autorRegistro',[]),('registro longo','autorRegistro','x'*129)]
        for number,(reason,key,value) in enumerate(malformed_optionals):
            execute('Lote rejeita metadata opcional malformada: '+reason,sql=actor(1)+f"select {rpc([specific(829001+number*2,829002+number*2,'lote',{**lote,'codigo':code(allocated['inicio']+50+number),key:value})])}->'recusados'->0->>'motivo'='LOTE_METADATA_INVALIDA';",expected='t')
        nullable={**lote,'codigo':code(allocated['inicio']+70),'criadoEmMillis':None,'autorId':None,'autorNome':None,'autorRegistro':None}
        execute('Metadata opcional null segue indisponível e não é preenchida pelo backend',sql=actor(1)+f"select jsonb_array_length({rpc([specific(829101,829102,'lote',nullable)])}->'aceitos')=1;",expected='t')
        execute('Registro servidor cobre captura null mantendo ausência de autoria original',sql=actor(1)+f"select exists(select 1 from jsonb_array_elements(public.portal_snapshot()->'registros'->'lote') row where row->>'id'='{uid(829102)}' and row->>'registradoEmMillis' is not null and row->'corpo'->'criadoEmMillis'='null'::jsonb and row->'corpo'->'autorId'='null'::jsonb and row->'corpo'->'autorNome'='null'::jsonb and row->'corpo'->'autorRegistro'='null'::jsonb);",expected='t')
        execute('Metadata opcional válida aceita limites sem alterar valores do corpo',sql=actor(1)+f"select jsonb_array_length({rpc([specific(829103,829104,'lote',{**lote,'codigo':code(allocated['inicio']+71),'criadoEmMillis':0,'autorNome':'x'*200,'autorRegistro':'x'*128})])}->'aceitos')=1;",expected='t')
        execute('Update com metadata malformada preserva corpo e versão anterior',sql=actor(1)+f"select {rpc([specific(829105,828002,'lote',{'unidadeId':uid(11),'criadoEmMillis':{}},kind='ATUALIZACAO',base=2)])}->'recusados'->0->>'motivo'='LOTE_METADATA_INVALIDA' and (select version=2 and not(body ? 'criadoEmMillis') and body->>'observacao'='Operação posterior ao registro' from public.synced_records where entity='lote' and record_id='{uid(828002)}');",expected='t')
        execute('Validação privada de metadata não concede execução ao JWT',sql=actor(3)+"select not has_function_privilege(current_user,'app_private.valid_lot_optional_metadata(jsonb)','EXECUTE') and not has_function_privilege(current_user,'app_private.record_contract_before_lot_optionals(text,jsonb,jsonb,uuid,uuid,uuid,text,uuid)','EXECUTE');",expected='t')
        execute('Excluir lote mantém código reservado permanentemente',sql=actor(1)+f"select jsonb_array_length({rpc([specific(820019,820012,'lote',{'unidadeId':uid(11)},kind='EXCLUSAO',base=1)])}->'aceitos')=1 and {rpc([specific(820020,820021,'lote',{**lote,'codigo':code(allocated['inicio']+1)})])}->'recusados'->0->>'motivo'='LOTE_CODIGO_DUPLICADO';",expected='t')
        simultaneous=[]
        for number in [823001,823003]:
            path=workspace/f'lot-code-race-{number}.sql'
            path.write_text(actor(1)+f"select {rpc([specific(number,number+1,'lote',{**lote,'codigo':code(allocated['inicio']+3)})])};",encoding='utf-8')
            simultaneous.append(path)
        with ThreadPoolExecutor(max_workers=2) as pool:
            race_results=list(pool.map(lambda path:run([*psql,'-f',path],timeout=30),simultaneous))
        race_values=[json.loads(next((line for line in value.stdout.splitlines() if line.startswith('{')),'{}')) for value in race_results]
        passed=all(value.returncode==0 for value in race_results) and sum(len(value.get('aceitos',[])) for value in race_values)==1
        passed=passed and sum(any(item.get('motivo')=='LOTE_CODIGO_DUPLICADO' for item in value.get('recusados',[])) for value in race_values)==1
        results.append({'teste':'Duas conexões criando lotes distintos com o mesmo código aceitam exatamente um','passou':passed,'saida':json.dumps(race_values)})
        legacy_date=lot_date+datetime.timedelta(days=3)
        legacy_body={key:value for key,value in lote.items() if key!='reservaId'}
        legacy_body.update({'codigo':'L-'+legacy_date.strftime('%d%m')+'-75','manipuladoEmIso':legacy_date.isoformat(),'venceEmIso':(legacy_date+datetime.timedelta(days=1)).isoformat()})
        legacy_sql='begin; alter table public.synced_records disable trigger claim_issued_lot_code;'
        for n in [824001,824002]:
            legacy_sql+=f"insert into public.record_versions(organization_id,unit_id,entity,record_id,version,change_id,change_type,body,submitted_body,is_deleted,actor_id,client_created_at,request_hash) values('{uid(10)}','{uid(11)}','lote','{uid(n)}',1,'{uid(n+100)}','criacao','{json.dumps(legacy_body)}','{json.dumps(legacy_body)}',false,'{uid(1)}',now(),repeat('a',64));"
            legacy_sql+=f"insert into public.synced_records(organization_id,unit_id,entity,record_id,version,body,last_change_id,updated_by) values('{uid(10)}','{uid(11)}','lote','{uid(n)}',1,'{json.dumps(legacy_body)}','{uid(n+100)}','{uid(1)}');"
        older={**legacy_body,'codigo':'L-'+legacy_date.strftime('%d%m')+'-900','manipuladoEmIso':legacy_date.replace(year=legacy_date.year-1).isoformat(),'venceEmIso':legacy_date.isoformat()}
        legacy_sql+=f"insert into public.record_versions(organization_id,unit_id,entity,record_id,version,change_id,change_type,body,submitted_body,is_deleted,actor_id,client_created_at,request_hash) values('{uid(10)}','{uid(11)}','lote','{uid(824003)}',1,'{uid(824103)}','criacao','{json.dumps(older)}','{json.dumps(older)}',false,'{uid(1)}',now(),repeat('a',64));"
        legacy_sql+=f"insert into public.synced_records(organization_id,unit_id,entity,record_id,version,body,last_change_id,updated_by) values('{uid(10)}','{uid(11)}','lote','{uid(824003)}',1,'{json.dumps(older)}','{uid(824103)}','{uid(1)}');"
        legacy_sql+=f"insert into app_private.lot_code_claims(organization_id,unit_id,local_date,code,record_id) values('{uid(10)}','{uid(11)}','{legacy_date}','{legacy_body['codigo']}','{uid(824001)}'); alter table public.synced_records enable trigger claim_issued_lot_code; commit; select true;"
        execute('Fixture histórica mantém duplicatas impressas anteriores sem recodificar',sql=legacy_sql,expected='t')
        execute('Reserva começa após legado do mesmo dia e ignora DDMM de outro ano',sql=actor(1)+f"select public.reserve_lot_range('{uid(11)}','{uid(824201)}','{legacy_date}','{uid(824202)}')->>'inicio'='76';",expected='t')
        legacy_updates=[specific(824301,824001,'lote',{'unidadeId':uid(11),'observacao':'Histórico revisado'},kind='ATUALIZACAO',base=1),specific(824302,824002,'lote',{'unidadeId':uid(11),'observacao':'Histórico revisado'},kind='ATUALIZACAO',base=1)]
        execute('Legados duplicados permitem revisão operacional sem trocar identidade impressa',sql=actor(1)+f"select jsonb_array_length({rpc(legacy_updates)}->'aceitos')=2 and (select count(*)=2 from public.synced_records where record_id in('{uid(824001)}','{uid(824002)}') and body->>'codigo'='{legacy_body['codigo']}' and not(body ? 'reservaId'));",expected='t')
        execute('Snapshot lote entrega fuso autoritativo externo e mantém corpo, custos e compatibilidade JSON',sql=f"begin; update public.units set time_zone='UTC' where id='{uid(11)}';"+actor(3)+f"""
select exists(select 1 from jsonb_array_elements(public.portal_snapshot()->'registros'->'lote') row
  where row->>'id'='{uid(301)}' and row->>'timeZone'='America/Sao_Paulo'
    and not(row->'corpo' ? 'timeZone') and not(row->'corpo' ? 'baixaCustoEstimado'))
and exists(select 1 from jsonb_array_elements(public.portal_snapshot()->'registros'->'lote') row
  where row->>'id'='{uid(824002)}' and row->>'timeZone'='UTC')
and (public.portal_snapshot_json()::jsonb->'registros')=(public.portal_snapshot()->'registros')
and not exists(select 1 from jsonb_array_elements(public.portal_snapshot()->'registros'->'produto') row where row ? 'timeZone');
rollback;
""",expected='t')
        execute('Helper de fuso não usa reserva de outra unidade ou organização',sql=f"begin; update public.units set time_zone='UTC' where id='{uid(21)}'; select app_private.lot_snapshot_zone('{uid(20)}','{uid(21)}','{{\"reservaId\":\"{allocated['reservaId']}\"}}')='UTC' and app_private.lot_snapshot_zone('{uid(20)}','{uid(11)}','{{}}') is null; rollback;",expected='t')
        execute('Faixas encerram em 999 sem sobrepor ou reiniciar sequência',sql=actor(1)+f"""
do $$ declare r jsonb; last integer:=0; begin
for n in 1..11 loop r:=public.reserve_lot_range('{uid(11)}',md5('device-exhaust:'||n)::uuid,'{lot_date+datetime.timedelta(days=2)}',md5('request-exhaust:'||n)::uuid);
if (r->>'inicio')::integer<>last+1 or (r->>'fim')::integer>(r->>'inicio')::integer+98 then raise exception 'Sobreposição'; end if; last:=(r->>'fim')::integer; end loop;
if last<>999 then raise exception 'Fim incorreto'; end if;
begin perform public.reserve_lot_range('{uid(11)}','{uid(821001)}','{lot_date+datetime.timedelta(days=2)}','{uid(821002)}'); raise exception 'Exaustão contornada'; exception when sqlstate '54000' then null; end;
end $$; select true;
""",expected='t')
        execute('Cozinha não injeta custo e null não apaga custo existente',sql=actor(3)+f"""
select {rpc([specific(3201,301,'lote',{'unidadeId':uid(11),'baixaCustoEstimado':50},kind='ATUALIZACAO',base=1,author=3)])}->'recusados'->0->>'motivo'='CAMPO_FINANCEIRO_NAO_PERMITIDO'
and jsonb_array_length({rpc([specific(3202,301,'lote',{'unidadeId':uid(11),'baixaCustoEstimado':None,'observacao':'Registro operacional'},kind='ATUALIZACAO',base=1,author=3)])}->'aceitos')=1;""",expected='t')
        execute('Custo autorizado permanece preservado após update operacional',sql=actor(1)+f"select body->>'baixaCustoEstimado'='1777' and version=2 from public.synced_records where entity='lote' and record_id='{uid(301)}';",expected='t')
        response={'visitaId':uid(303),'itemId':'rdc216-01','resposta':'CONFORME','comentario':None,'anexos':[],'respondidoEmMillis':1791000001000}
        response_item=specific(3301,333,'resposta_de_visita',response,kind='ATUALIZACAO',base=0)
        response_item['registroId']='rdc216-01'
        execute('Resposta de checklist válida deriva unidade e ID composto',sql=actor(1)+f"select jsonb_array_length({rpc([response_item])}->'aceitos')=1;",expected='t')
        bad_response={**response_item,'id':uid(3302),'registroId':'rdc216-02','corpo':json.dumps({**response,'itemId':'rdc216-02','resposta':'VALOR_INVENTADO'})}
        execute('Resposta de checklist rejeita valor fora do enum',sql=actor(1)+f"select {rpc([bad_response])}->'recusados'->0->>'motivo'='RESPOSTA_INVALIDA';",expected='t')
        execute('Gestora altera unidade, audita e replay não duplica',sql=actor(1)+f"""
do $$ declare r jsonb; begin
  perform public.save_portal_unit('{uid(10)}','{uid(11)}','{uid(901)}',1,'{{"nome":"Unidade A atualizada","segmento":"restaurante","fuso":"America/Sao_Paulo"}}');
  perform public.save_portal_unit('{uid(10)}','{uid(11)}','{uid(901)}',1,'{{"nome":"Unidade A atualizada","segmento":"restaurante","fuso":"America/Sao_Paulo"}}');
  if (select version from public.units where id='{uid(11)}')<>2 then raise exception 'Versão incorreta'; end if;
  if (select count(*) from public.audit_events where id='{uid(901)}')<>1 then raise exception 'Auditoria ausente ou duplicada'; end if;
end $$; select true;
""",expected='t')
        execute('Gestora de outra organização não altera unidade',sql=actor(4)+f"""
do $$ begin
begin perform public.save_portal_unit('{uid(10)}','{uid(11)}','{uid(902)}',2,'{{"nome":"Tentativa indevida","segmento":"restaurante","fuso":"America/Sao_Paulo"}}');
raise exception 'Alteração indevida'; exception when insufficient_privilege then null; end; end $$; select true;
""",expected='t')
        execute('Versão concorrente é recusada',sql=actor(1)+f"""
do $$ begin
begin perform public.save_portal_unit('{uid(10)}','{uid(11)}','{uid(903)}',1,'{{"nome":"Versão antiga","segmento":"restaurante","fuso":"America/Sao_Paulo"}}');
raise exception 'Conflito não detectado'; exception when serialization_failure then null; end; end $$; select true;
""",expected='t')
        path=f'{uid(10)}/{uid(11)}/{uid(104)}/'+('a'*32)+'.pdf'
        orphan=f'{uid(10)}/{uid(11)}/{uid(104)}/'+('b'*32)+'.pdf'
        execute('Fixture de arquivos vinculados e órfãos',sql=f"""
insert into public.record_versions(organization_id,unit_id,entity,record_id,version,change_id,change_type,body,submitted_body,is_deleted,actor_id,client_created_at,request_hash)
values ('{uid(10)}','{uid(11)}','documento','{uid(104)}',1,'{uid(1104)}','criacao','{{"arquivoCaminho":"{path}"}}','{{}}',false,'{uid(1)}',now(),repeat('a',64));
insert into public.synced_records(organization_id,unit_id,entity,record_id,version,body,last_change_id,updated_by)
values ('{uid(10)}','{uid(11)}','documento','{uid(104)}',1,'{{"arquivoCaminho":"{path}"}}','{uid(1104)}','{uid(1)}');
insert into storage.objects(bucket_id,name) values ('saniflow-documentos','{path}'),('saniflow-documentos','{orphan}');
""")
        if (ROOT/'infra/supabase/migrations/20261003004000_document_approval.sql').exists():
            execute('Arquivo vinculado sem aprovação permanece em quarentena',sql=actor(3)+"select count(*)=0 from storage.objects;",expected='t')
            execute('JWT não aprova arquivo e validator não tem acesso bruto',sql=actor(3)+"""
select not has_function_privilege(current_user,'app_private.approve_document_upload(uuid,uuid,uuid,uuid,text,text,uuid)','EXECUTE')
and not has_table_privilege('saniflow_document_validator','storage.objects','SELECT')
and not has_table_privilege('saniflow_document_validator','app_private.document_approvals','SELECT');""",expected='t')
            execute('Validator recusa actor de outro tenant e aprova somente arquivo autorizado',sql=f"""
set role saniflow_document_validator;
do $$ begin
begin perform app_private.approve_document_upload('{uid(4)}','{uid(10)}','{uid(11)}','{uid(104)}','{path}',repeat('a',64),'{uid(500004)}');
raise exception 'Actor de outro tenant aprovado'; exception when insufficient_privilege then null; end;
begin perform app_private.approve_document_upload('{uid(1)}','{uid(10)}','{uid(11)}','{uid(104)}','{path}',repeat('a',64),'{uid(500004)}');
raise exception 'Sessão de outro actor aprovada'; exception when insufficient_privilege then null; end;
perform app_private.approve_document_upload('{uid(1)}','{uid(10)}','{uid(11)}','{uid(104)}','{path}',repeat('a',64),'{uid(500001)}');
perform app_private.approve_document_upload('{uid(1)}','{uid(10)}','{uid(11)}','{uid(104)}','{path}',repeat('a',64),'{uid(500001)}');
begin perform app_private.approve_document_upload('{uid(1)}','{uid(10)}','{uid(11)}','{uid(104)}','{path}',repeat('b',64),'{uid(500001)}');
raise exception 'Hash de arquivo alterado'; exception when invalid_parameter_value then null; end;
end $$; select true;""",expected='t')
        execute('Storage SQL permite apenas arquivo atualmente vinculado',sql=actor(3)+"select count(*)=1 from storage.objects;",expected='t')
        execute('Storage SQL não expõe arquivo de outra organização',sql=actor(4)+"select count(*)=0 from storage.objects;",expected='t')
        execute('Storage SQL recusa upload em organização alheia',sql=actor(4)+f"""
do $$ begin
begin insert into storage.objects(bucket_id,name) values ('saniflow-documentos','{path}');
raise exception 'Upload indevido'; exception when insufficient_privilege then null; end; end $$; select true;
""",expected='t')
        if (ROOT/'infra/supabase/migrations/20261003004000_document_approval.sql').exists():
            execute('Cota de 100 objetos por tenant bloqueia upload adicional',sql=f"""
insert into storage.objects(bucket_id,name)
select 'saniflow-documentos','{uid(10)}/{uid(11)}/{uid(104)}/'||lpad(to_hex(n),32,'0')||'.pdf' from generate_series(1,98) n;
{actor(3)}
do $$ begin begin insert into storage.objects(bucket_id,name)
values('saniflow-documentos','{uid(10)}/{uid(11)}/{uid(104)}/'||lpad(to_hex(99),32,'0')||'.pdf');
raise exception 'Cota excedida'; exception when sqlstate '54000' then null; end; end $$; select true;""",expected='t')
        execute('Histórico e trilha recusam UPDATE/DELETE até pelo owner',sql=f"""
do $$ begin
begin update public.record_versions set body='{{}}' where record_id='{uid(101)}';
raise exception 'Histórico mutável'; exception when sqlstate '55000' then null; end;
begin delete from public.audit_events where id='{uid(901)}';
raise exception 'Trilha mutável'; exception when sqlstate '55000' then null; end;
begin truncate public.audit_events;
raise exception 'Trilha truncável'; exception when sqlstate '55000' then null; end;
end $$; select true;""",expected='t')
        execute('Hash chain tem sequência contínua e predecessor correto',sql=actor(1)+"""
select bool_and(organization_sequence=expected_sequence and previous_hash is not distinct from expected_hash
    and event_hash ~ '^[0-9a-f]{64}$') from (
select organization_sequence,previous_hash,event_hash,
row_number() over(partition by organization_id order by organization_sequence) as expected_sequence,
lag(event_hash) over(partition by organization_id order by organization_sequence) as expected_hash
from public.audit_events) chain;""",expected='t')
        barrier=threading.Barrier(2)
        def competing_update(number):
            sql=actor(1)+f"select {rpc([change(2100+number,201,'ATUALIZACAO',base=1,name='Concorrente '+str(number))])};"
            path=workspace/f'concurrent-update-{number}.sql';path.write_text(sql,encoding='utf-8')
            barrier.wait(timeout=10)
            r=run([*psql,'-f',path],timeout=40)
            lines=[line for line in r.stdout.splitlines() if line.startswith('{')]
            return json.loads(lines[-1]) if lines and r.returncode==0 else {'erro':r.stderr}
        with ThreadPoolExecutor(max_workers=2) as pool:
            responses=list(pool.map(competing_update,[1,2]))
        results.append({'teste':'Duas atualizações simultâneas aceitam somente uma versão',
            'passou':sum(len(response.get('aceitos',[])) for response in responses)==1
                and sum(any(value.get('motivo')=='VERSAO_CONFLITANTE' for value in response.get('recusados',[])) for response in responses)==1,
            'respostas':responses})
        execute('Concorrência gravou versão 2 exatamente uma vez',sql=actor(1)+f"select (select version from public.synced_records where record_id='{uid(201)}')=2 and (select count(*) from public.record_versions where record_id='{uid(201)}')=2;",expected='t')
        if (ROOT/'infra/supabase/migrations/20261003011000_evidence_access.sql').exists():
            reserve=f"app_private.reserve_evidence_upload('{uid(1)}','{uid(500001)}','{uid(11)}','{uid(303)}','{uid(501)}',repeat('a',64),100,1791000002000)"
            approve=f"app_private.approve_evidence_upload('{uid(501)}','{uid(1)}','{uid(500001)}',repeat('a',64),100,current_path)"
            execute('Worker de evidências tem somente os dois RPCs e não acessa tabelas',sql="""
select not has_table_privilege('saniflow_evidence_validator','app_private.evidence_uploads','SELECT')
and not has_table_privilege('saniflow_evidence_validator','storage.objects','SELECT')
and not has_table_privilege('saniflow_evidence_validator','public.synced_records','INSERT')
and not has_function_privilege('authenticated','app_private.reserve_evidence_upload(uuid,uuid,uuid,uuid,uuid,text,bigint,bigint)','EXECUTE')
and not has_function_privilege('authenticated','app_private.approve_evidence_upload(uuid,uuid,uuid,text,bigint,text)','EXECUTE')
and not has_function_privilege('saniflow_evidence_validator','app_private.evidence_actor(uuid,uuid)','EXECUTE')
and not rolsuper and not rolbypassrls and not rolcreaterole from pg_roles where rolname='saniflow_evidence_validator';""",expected='t')
            execute('Reserva é idempotente e rejeita ator, sessão, tamanho e hash incompatíveis',sql=f"""
set role saniflow_evidence_validator;
do $$ declare first_result jsonb; second_result jsonb; begin
first_result:={reserve}; second_result:={reserve};
if first_result<>second_result or first_result->>'approved'<>'false' then raise exception 'Reserva não idempotente'; end if;
begin perform app_private.reserve_evidence_upload('{uid(4)}','{uid(500004)}','{uid(11)}','{uid(303)}','{uid(502)}',repeat('a',64),100,1791000002000);
raise exception 'Outro tenant autorizado'; exception when insufficient_privilege then null; end;
begin perform app_private.reserve_evidence_upload('{uid(1)}','{uid(500004)}','{uid(11)}','{uid(303)}','{uid(502)}',repeat('a',64),100,1791000002000);
raise exception 'Sessão falsa autorizada'; exception when insufficient_privilege then null; end;
begin perform app_private.reserve_evidence_upload('{uid(1)}','{uid(500001)}','{uid(11)}','{uid(303)}','{uid(502)}',repeat('a',64),5242881,1791000002000);
raise exception 'Tamanho excessivo autorizado'; exception when invalid_parameter_value then null; end;
begin perform app_private.reserve_evidence_upload('{uid(1)}','{uid(500001)}','{uid(11)}','{uid(303)}','{uid(501)}',repeat('b',64),100,1791000002000);
raise exception 'Hash substituído'; exception when invalid_parameter_value then null; end;
end $$; select true;""",expected='t')
            execute('Upload JPEG sem reserva é recusado por RLS',sql=actor(1)+f"""
do $$ begin begin insert into storage.objects(bucket_id,name,metadata) values('saniflow-evidencias','{uid(10)}/{uid(11)}/{uid(303)}/'||repeat('a',32)||'.jpg','{{"size":100}}');
raise exception 'Upload sem reserva permitido'; exception when insufficient_privilege then null; end; end $$; select true;""",expected='t')
            execute('Objeto reservado fica em quarentena inclusive para seu ator',sql=f"""
insert into storage.objects(bucket_id,name,metadata) select 'saniflow-evidencias',path,'{{"size":100}}' from app_private.evidence_uploads where id='{uid(501)}';
{actor(1)}
select (select count(*) from storage.objects where bucket_id='saniflow-evidencias')=0 and not app_private.can_read_evidence('{uid(501)}');""",expected='t')
            execute('Retry troca caminho de quarentena sem aprovar bytes antigos',sql=f"""
set role saniflow_evidence_validator; select ({reserve})->>'approved'='false'; reset role;
select not exists(select 1 from storage.objects o join app_private.evidence_uploads a on a.path=o.name where a.id='{uid(501)}')
and (select count(*) from storage.objects where bucket_id='saniflow-evidencias')=1;""",expected='t')
            execute('Worker recusa aprovação com caminho anterior e aprova somente bytes atuais',sql=f"""
insert into storage.objects(bucket_id,name,metadata) select 'saniflow-evidencias',path,'{{"size":100}}' from app_private.evidence_uploads where id='{uid(501)}';
do $$ declare current_path text; previous_path text; begin
select path into current_path from app_private.evidence_uploads where id='{uid(501)}';
select name into previous_path from storage.objects where bucket_id='saniflow-evidencias' and name<>current_path limit 1;
set local role saniflow_evidence_validator;
begin perform app_private.approve_evidence_upload('{uid(501)}','{uid(1)}','{uid(500001)}',repeat('a',64),100,previous_path);
raise exception 'Bytes de caminho rotacionado aprovados'; exception when serialization_failure then null; end;
if ({approve})->>'approved'<>'true' or ({approve})->>'approved'<>'true' then raise exception 'Aprovação falhou'; end if;
begin perform app_private.approve_evidence_upload('{uid(501)}','{uid(1)}','{uid(500001)}',repeat('b',64),100,current_path);
raise exception 'Hash alterado aprovado'; exception when insufficient_privilege then null; end;
end $$; reset role;
select (select count(*) from public.record_versions where entity='anexo' and record_id='{uid(501)}')=1
and (select count(*) from public.audit_events where entity='anexo' and record_id='{uid(501)}')=1;""",expected='t')
            execute('Ator baixa evidência aprovada antes do vínculo',sql=actor(1)+f"select public.evidence_metadata('{uid(501)}')->>'approved'='true' and (select count(*) from storage.objects where bucket_id='saniflow-evidencias')=1;",expected='t')
            execute('Equipe não baixa pré-vínculo e outro tenant não acessa evidência',sql=actor(3)+f"""
select not app_private.can_read_evidence('{uid(501)}') and (select count(*) from public.accessible_synced_records where entity='anexo')=0;
reset role; {actor(4)}
do $$ begin begin perform public.evidence_metadata('{uid(501)}'); raise exception 'IDOR de evidência'; exception when insufficient_privilege then null; end; end $$;
select (select count(*) from storage.objects where bucket_id='saniflow-evidencias')=0;""",expected='t')
            nc_with_evidence=specific(5601,561,'nao_conformidade',{'unidadeId':uid(11),'visitaId':uid(303),
                'descricao':'Não conformidade com foto aprovada','fechada':False,'anexos':[uid(501)]})
            execute('NC válida conserva vínculo da evidência à visita',sql=actor(1)+f"select jsonb_array_length({rpc([nc_with_evidence])}->'aceitos')=1;",expected='t')
            execute('Vínculo à resposta permite leitura autorizada por visita',sql=f"""
update public.synced_records set body=body||jsonb_build_object('anexos',jsonb_build_array('{uid(501)}')) where entity='resposta_de_visita' and unit_id='{uid(11)}';
update public.organization_memberships set status='active' where user_id='{uid(2)}';
update public.unit_memberships set modules=array['visitas'] where user_id='{uid(2)}';
{actor(2)}
select public.evidence_metadata('{uid(501)}')->>'id'='{uid(501)}'
and (select count(*) from public.accessible_synced_records where entity='anexo')=1
and jsonb_array_length(public.portal_snapshot()->'registros'->'anexo')=1
and (select count(*) from storage.objects where bucket_id='saniflow-evidencias')=1;""",expected='t')
            execute('Pai excluído oculta evidência e resposta em RLS, view e snapshot',sql=f"""
update public.synced_records set is_deleted=true where entity='visita' and record_id='{uid(303)}';
{actor(1)}
select (select count(*) from public.synced_records where entity in('anexo','resposta_de_visita','nao_conformidade') and unit_id='{uid(11)}')=0
and (select count(*) from public.record_versions where entity in('anexo','resposta_de_visita','nao_conformidade') and unit_id='{uid(11)}')=0
and (select count(*) from public.accessible_synced_records where entity in('anexo','resposta_de_visita','nao_conformidade') and unit_id='{uid(11)}')=0
and not(public.portal_snapshot()->'registros' ? 'anexo') and not(public.portal_snapshot()->'registros' ? 'resposta_de_visita')
and not(public.portal_snapshot()->'registros' ? 'nao_conformidade')
and (select count(*) from storage.objects where bucket_id='saniflow-evidencias')=0;""",expected='t')
            execute('Pai restaurado recupera evidência aprovada',sql=f"update public.synced_records set is_deleted=false where entity='visita' and record_id='{uid(303)}';"+actor(2)+f"select app_private.can_read_evidence('{uid(501)}');",expected='t')
            execute('NC legada com pai em outra unidade é ocultada mesmo para gestor',sql=f"""
insert into public.record_versions(organization_id,unit_id,entity,record_id,version,change_id,change_type,body,submitted_body,is_deleted,actor_id,client_created_at,request_hash)
values('{uid(10)}','{uid(12)}','nao_conformidade','{uid(562)}',1,'{uid(5602)}','criacao','{{"visitaId":"{uid(303)}"}}','{{}}',false,'{uid(1)}',now(),repeat('a',64));
insert into public.synced_records(organization_id,unit_id,entity,record_id,version,body,last_change_id,updated_by)
values('{uid(10)}','{uid(12)}','nao_conformidade','{uid(562)}',1,'{{"visitaId":"{uid(303)}"}}','{uid(5602)}','{uid(1)}');
{actor(1)}
select not exists(select 1 from public.synced_records where record_id='{uid(562)}')
and not exists(select 1 from public.accessible_synced_records where record_id='{uid(562)}')
and not exists(select 1 from jsonb_array_elements(public.portal_snapshot()->'registros'->'nao_conformidade') row where row->>'id'='{uid(562)}');""",expected='t')
            execute('Grant etiquetagem lê produto/lote somente na unidade sem liberar escrita validades',sql=f"update public.unit_memberships set modules=array['etiquetagem'] where user_id='{uid(3)}';"+actor(3)+f"""
select app_private.can_read_record('{uid(11)}','produto') and app_private.can_read_record('{uid(11)}','lote')
and not app_private.can_read_record('{uid(12)}','produto') and not app_private.can_read_record('{uid(11)}','insumo')
and exists(select 1 from public.accessible_synced_records where entity='lote' and record_id='{uid(301)}')
and not exists(select 1 from public.accessible_synced_records where entity='lote' and unit_id<>'{uid(11)}')
and {rpc([specific(825001,301,'lote',{'unidadeId':uid(11),'quantidade':3},kind='ATUALIZACAO',base=2,author=3)])}->'recusados'->0->>'motivo'='SEM_PERMISSAO'
and not exists(select 1 from jsonb_array_elements(public.portal_snapshot()->'registros'->'lote') item
  where item->>'unidadeId'<>'{uid(11)}' or item->'corpo' ? 'baixaCustoEstimado');""",expected='t')
            execute('Grant rotulagem lê nutrição e fichas sem preços nem escrita fichas',sql=f"update public.unit_memberships set modules=array['rotulagem'] where user_id='{uid(3)}';"+actor(3)+f"""
select app_private.can_read_record('{uid(11)}','insumo') and app_private.can_read_record('{uid(11)}','ficha_tecnica')
and not app_private.can_read_record('{uid(12)}','insumo') and not app_private.can_read_record('{uid(11)}','lote')
and (public.portal_snapshot()->'registros'->'insumo'->0->'corpo'->'composicaoPor100'->>'proteina')='10'
and not((public.portal_snapshot()->'registros'->'insumo'->0->'corpo') ? 'precoCentavos');""",expected='t')
            execute('Dependência de leitura não amplia permissão de update operacional',sql=f"update public.unit_memberships set modules=array['etiquetagem'] where user_id='{uid(3)}';"+actor(3)+f"select {rpc([specific(5701,301,'lote',{'unidadeId':uid(11),'observacao':'Tentativa sem validades'},kind='ATUALIZACAO',base=2,author=3)])}->'recusados'->0->>'motivo'='SEM_PERMISSAO';",expected='t')
            execute('Metadados aprovados não mudam nem pelo owner',sql=f"""
do $$ begin
begin update app_private.evidence_uploads set sha256=repeat('c',64) where id='{uid(501)}';
raise exception 'Metadados mutáveis'; exception when sqlstate '55000' then null; end;
begin delete from app_private.evidence_uploads where id='{uid(501)}';
raise exception 'Metadados removidos'; exception when sqlstate '55000' then null; end;
end $$; select true;""",expected='t')
            linked_response={**response_item,'id':uid(5801),'versaoBase':1,'corpo':json.dumps({**response,'anexos':[uid(501)]})}
            invalid_attachment={**linked_response,'id':uid(5802),'corpo':json.dumps({**response,'anexos':[uid(599)]})}
            execute('Sync não vincula anexo inexistente e aceita evidência aprovada da visita',sql=actor(1)+f"""
select {rpc([invalid_attachment])}->'recusados'->0->>'motivo'='ANEXO_NAO_APROVADO'
and jsonb_array_length({rpc([linked_response])}->'aceitos')=1;""",expected='t')
            execute('Cota de reservas bloqueia milésima primeira evidência',sql=f"""
begin;
insert into app_private.evidence_uploads(id,organization_id,unit_id,visit_id,actor_id,path,sha256,size,captured_ms)
select md5('quota-reserve:'||n)::uuid,'{uid(10)}','{uid(11)}','{uid(303)}','{uid(1)}','quota-reserve/'||n,repeat('a',64),1,1791000002000 from generate_series(1,999) n;
set local role saniflow_evidence_validator;
do $$ begin begin perform app_private.reserve_evidence_upload('{uid(1)}','{uid(500001)}','{uid(11)}','{uid(303)}','{uid(598)}',repeat('a',64),100,1791000002000);
raise exception 'Cota de reservas excedida'; exception when sqlstate '54000' then null; end; end $$;
select true; rollback;""",expected='t')
            execute('Cota de objetos conta também quarentena e bloqueia após 1000',sql=f"""
begin;
insert into storage.objects(bucket_id,name,metadata) select 'saniflow-evidencias','{uid(10)}/{uid(11)}/{uid(303)}/'||lpad(to_hex(n),32,'0')||'.jpg','{{"size":100}}' from generate_series(1,998) n;
do $$ begin begin insert into storage.objects(bucket_id,name,metadata) values('saniflow-evidencias','{uid(10)}/{uid(11)}/{uid(303)}/'||lpad(to_hex(999),32,'0')||'.jpg','{{"size":100}}');
raise exception 'Cota de objetos excedida'; exception when sqlstate '54000' then null; end; end $$;
select true; rollback;""",expected='t')
            execute('Cota de bytes de evidências bloqueia acima de 1 GiB',sql=f"""
begin;
insert into storage.objects(bucket_id,name,metadata) values('saniflow-evidencias','{uid(10)}/{uid(11)}/{uid(303)}/quota-bytes.jpg','{{"size":1073741624}}');
do $$ begin begin insert into storage.objects(bucket_id,name,metadata) values('saniflow-evidencias','{uid(10)}/{uid(11)}/{uid(303)}/quota-extra.jpg','{{"size":1}}');
raise exception 'Cota de bytes excedida'; exception when sqlstate '54000' then null; end; end $$;
select true; rollback;""",expected='t')
            execute('Fim das fixtures de evidências restaura módulos de documentos',sql=f"update public.unit_memberships set modules=array['fichas','documentos'] where user_id in('{uid(2)}','{uid(3)}'); select true;",expected='t')
        if (ROOT/'infra/supabase/migrations/20261003010000_stripe_billing.sql').exists():
            execute('Ciclo Stripe começa sem trial das fixtures de domínio',sql=f"delete from app_private.billing_accounts where organization_id in('{uid(10)}','{uid(20)}'); select true;",expected='t')
            execute('Stripe worker não acessa tabelas e JWT não executa worker',sql=actor(1)+"""
select not has_function_privilege('authenticated','app_private.billing_worker(text,jsonb)','EXECUTE')
and not has_table_privilege('saniflow_billing_worker','app_private.billing_accounts','SELECT')
and not has_table_privilege('saniflow_billing_worker','public.synced_records','SELECT')
and has_function_privilege('saniflow_billing_worker','app_private.billing_worker(text,jsonb)','EXECUTE');""",expected='t')
            execute('Stripe worker não tem superuser ou bypass RLS',sql="select not rolsuper and not rolbypassrls and not rolcreaterole and not rolcreatedb from pg_roles where rolname='saniflow_billing_worker';",expected='t')
            execute('Stripe status é exclusivo gestor da organização',sql=actor(4)+f"""
do $$ begin begin perform public.billing_status('{uid(10)}');
raise exception 'Billing de outro tenant acessível'; exception when insufficient_privilege then null; end; end $$;
select public.billing_status('{uid(20)}')->>'status'='none';""",expected='t')
            execute('Cozinha não lê status financeiro',sql=actor(3)+f"""
do $$ begin begin perform public.billing_status('{uid(10)}');
raise exception 'Billing acessível à cozinha'; exception when insufficient_privilege then null; end; end $$; select true;""",expected='t')
        if (ROOT/'infra/supabase/migrations/20261030020000_identidade_da_organizacao.sql').exists():
            # Identidade da consultoria nos relatórios (docs/plano-ondas-1-4.md, item 1).
            execute('Identidade: tabela privada fechada para authenticated',sql="""
select not has_table_privilege('authenticated','app_private.organization_identity','SELECT')
and not has_table_privilege('authenticated','app_private.organization_identity','UPDATE');""",expected='t')
            execute('Identidade: gestor grava com versão e cozinha lê sem gravar',sql=actor(1)+f"""
select public.save_organization_identity('{uid(10)}',0,'{{"nomeDeExibicao":"Nutri A","registro":"CRN-3 1"}}')->>'versao'='1';""",expected='t')
            execute('Identidade: cozinha lê o nome e não altera',sql=actor(3)+f"""
do $$ begin begin perform public.save_organization_identity('{uid(10)}',1,'{{"nomeDeExibicao":"Invasao"}}');
raise exception 'Cozinha alterou a identidade'; exception when insufficient_privilege then null; end; end $$;
select public.organization_identity('{uid(10)}')->>'nomeDeExibicao'='Nutri A';""",expected='t')
            execute('Identidade: outra organização não lê nem grava',sql=actor(4)+f"""
do $$ begin
begin perform public.organization_identity('{uid(10)}'); raise exception 'Identidade de outro tenant lida'; exception when insufficient_privilege then null; end;
begin perform public.save_organization_identity('{uid(10)}',1,'{{"nomeDeExibicao":"Outra"}}'); raise exception 'Identidade de outro tenant gravada'; exception when insufficient_privilege then null; end;
end $$; select true;""",expected='t')
            execute('Identidade: versão antiga e logo falso são recusados; PNG verdadeiro entra',sql=actor(1)+f"""
do $$ begin
begin perform public.save_organization_identity('{uid(10)}',0,'{{"nomeDeExibicao":"Atrasada"}}'); raise exception 'Versão antiga aceita'; exception when serialization_failure then null; end;
begin perform public.save_organization_logo('{uid(10)}',1,'image/png',encode(convert_to('<svg onload=x>','UTF8'),'base64')); raise exception 'SVG aceito como PNG'; exception when invalid_parameter_value then null; end;
begin perform public.save_organization_logo('{uid(10)}',1,'image/png',encode('\\xffd8ffe0'::bytea,'base64')); raise exception 'JPEG aceito como PNG'; exception when invalid_parameter_value then null; end;
perform public.save_organization_logo('{uid(10)}',1,'image/png',encode('\\x89504e470d0a1a0a0000000d49484452'::bytea,'base64'));
end $$;
select public.organization_identity('{uid(10)}')->>'logoSha256' ~ '^[0-9a-f]{{64}}$'
and public.organization_identity_logo('{uid(10)}')->>'mime'='image/png'
and public.organization_identity('{uid(10)}')->>'versao'='2';""",expected='t')
            execute('Identidade: cozinha não restaura; gestor volta ao padrão sem logo',sql=actor(3)+f"""
do $$ begin begin perform public.reset_organization_identity('{uid(10)}',2);
raise exception 'Cozinha restaurou a identidade'; exception when insufficient_privilege then null; end; end $$;
"""+actor(1)+f"""
do $$ begin perform public.reset_organization_identity('{uid(10)}',2); end $$;
select public.organization_identity('{uid(10)}')->>'versao'='0' and public.organization_identity_logo('{uid(10)}') is null
and public.organization_identity('{uid(10)}')->>'nomeDeExibicao'<>'Nutri A';""",expected='t')
            execute('Stripe worker reserva intenção idempotente e vincula customer',sql=f"""
set role saniflow_billing_worker;
do $$ declare first_result jsonb; second_result jsonb; begin
first_result:=app_private.billing_worker('reserve','{{"organization":"{uid(10)}","plan":"basico"}}');
second_result:=app_private.billing_worker('reserve','{{"organization":"{uid(10)}","plan":"basico"}}');
if first_result->>'checkout_intent' is distinct from second_result->>'checkout_intent' then raise exception 'Intenção duplicada'; end if;
perform app_private.billing_worker('customer','{{"organization":"{uid(10)}","customer":"cus_LocalA"}}');
begin perform app_private.billing_worker('customer','{{"organization":"{uid(10)}","customer":"cus_Outro"}}');
raise exception 'Customer remapeado'; exception when invalid_parameter_value then null; end;
end $$; select true;""",expected='t')
            execute('Stripe eventos exigem lease, rejeitam replay e recebem estado canônico',sql=f"""
set role saniflow_billing_worker;
do $$ declare result jsonb; event jsonb; begin
event:='{{"id":"evt_Local1","type":"customer.subscription.updated","customer":"cus_LocalA","created":100,"subscription":"sub_LocalA","status":"active","price":"price_LocalA","periodEnd":4102444800}}';
begin perform app_private.billing_worker('event',event);
raise exception 'Evento sem lease aceito'; exception when lock_not_available then null; end;
result:=app_private.billing_worker('event_begin',event);
event:=event||jsonb_build_object('lease',result->>'lease');
begin perform app_private.billing_worker('event_begin','{{"id":"evt_LocalConcurrent","type":"customer.subscription.updated","customer":"cus_LocalA","created":200}}');
raise exception 'Concorrência sem serialização'; exception when lock_not_available then null; end;
perform app_private.billing_worker('event',event);
result:=app_private.billing_worker('event',event);
if result->>'duplicate' is distinct from 'true' then raise exception 'Evento duplicado'; end if;
-- The server retrieves canonical current state under the lease, even when the
-- event was delivered out of chronological order. Do not replay its old payload.
event:='{{"id":"evt_Local2","type":"customer.subscription.updated","customer":"cus_LocalA","created":90,"subscription":"sub_LocalA","status":"active","price":"price_LocalA","periodEnd":4102444800}}';
result:=app_private.billing_worker('event_begin',event);
perform app_private.billing_worker('event',event||jsonb_build_object('lease',result->>'lease'));
result:=app_private.billing_worker('get','{{"organization":"{uid(10)}"}}');
if result->>'status' is distinct from 'active' then raise exception 'Estado canônico incorreto'; end if;
end $$; select true;""",expected='t')
            execute('Stripe manager recebe estado da própria conta',sql=actor(1)+f"select public.billing_status('{uid(10)}')->>'status'='active';",expected='t')
            execute('Stripe cliente não lê tabelas financeiras nem histórico de eventos',sql=actor(3)+"select not has_table_privilege(current_user,'app_private.billing_accounts','SELECT') and not has_table_privilege(current_user,'app_private.billing_events','SELECT');",expected='t')
            execute('Stripe entitlement verifica pertença e vigência da assinatura',sql=actor(3)+f"""
do $$ begin begin perform public.billing_entitled('{uid(20)}');
raise exception 'Entitlement de outro tenant acessível'; exception when insufficient_privilege then null; end; end $$;
select public.billing_entitled('{uid(10)}');""",expected='t')
            execute('Stripe assinatura vencida não autoriza operação',sql=f"update app_private.billing_accounts set period_end=1 where organization_id='{uid(10)}';"+actor(3)+f"select not public.billing_entitled('{uid(10)}');",expected='t')
        execute('Sessão revogada bloqueia imediatamente tabelas, perfil próprio e permissões',sql=f"delete from auth.sessions where id='{uid(500001)}';"+actor(1)+f"""
select (select count(*) from public.synced_records)=0 and (select count(*) from public.accessible_synced_records)=0
and (select count(*) from public.profiles)=0 and (select count(*) from public.organization_memberships)=0
and not app_private.has_active_session()
and not has_function_privilege(current_user,'app_private.can_write_unit(uuid,text)','EXECUTE');""",expected='t')
        execute('Sessão revogada bloqueia todos os RPCs de conta, sync e trilha',sql=actor(1)+"""
do $$ begin
begin perform public.account_context(); raise exception 'Contexto revogado acessível'; exception when sqlstate '28000' then null; end;
begin perform public.portal_snapshot(); raise exception 'Snapshot revogado acessível'; exception when sqlstate '28000' then null; end;
begin perform public.portal_snapshot_json(); raise exception 'Snapshot JSON revogado acessível'; exception when sqlstate '28000' then null; end;
begin perform public.apply_sync_batch('[]'); raise exception 'Sync revogado acessível'; exception when sqlstate '28000' then null; end;
begin perform public.apply_portal_change('{}'); raise exception 'Portal revogado acessível'; exception when sqlstate '28000' then null; end;
begin perform public.append_audit_events('[]'); raise exception 'Trilha revogada acessível'; exception when sqlstate '28000' then null; end;
end $$; select true;""",expected='t')
        if (ROOT/'infra/supabase/migrations/20261003011000_evidence_access.sql').exists():
            execute('Sessão revogada bloqueia metadata, bytes e nova reserva de evidência',sql=actor(1)+f"""
select not app_private.can_read_evidence('{uid(501)}') and (select count(*) from storage.objects where bucket_id='saniflow-evidencias')=0;
reset role; set role saniflow_evidence_validator;
do $$ begin begin perform app_private.reserve_evidence_upload('{uid(1)}','{uid(500001)}','{uid(11)}','{uid(303)}','{uid(590)}',repeat('a',64),100,1791000002000);
raise exception 'Sessão revogada reservou'; exception when insufficient_privilege then null; end; end $$; select true;""",expected='t')
        execute('Sessão revogada não altera display_name do próprio perfil',sql=actor(1)+f"with changed as (update public.profiles set display_name='Alteração proibida' where id='{uid(1)}' returning id) select count(*)=0 from changed;",expected='t')
        execute('Nova sessão válida restaura acesso autorizado',sql=f"insert into auth.sessions(id,user_id,not_after) values('{uid(500001)}','{uid(1)}',now()+interval '1 day');"+actor(1)+f"select public.account_context()->>'id'='{uid(1)}';",expected='t')
        execute('Sessão vencida não permite leitura mesmo com JWT existente',sql=f"update auth.sessions set not_after=now()-interval '1 hour' where id='{uid(500001)}';"+actor(1)+"select (select count(*) from public.units)=0 and not app_private.has_active_session();",expected='t')
        execute('Sessão revalidada encerra fixture de revogação',sql=f"update auth.sessions set not_after=now()+interval '1 day' where id='{uid(500001)}';"+actor(1)+"select app_private.has_active_session();",expected='t')
        if args.load:
            load_result=run_load(run,psql,workspace,execute,uid,actor,postgres_version,args.profile,args.load_mixed,args.compare_load_validation)
            results.append({'teste':'Carga SQL: isolamento, zero erros e p95 relativo à referência',
                'passou':load_result['passou'],'resumo':load_result})
        if args.api_hook:
            hook_path=args.api_hook.resolve()
            if not hook_path.is_file():
                raise RuntimeError('Script --api-hook não encontrado.')
            hook_output=args.output.parent/'api-postgres-local.json'
            hook_env={**env,'SANIFLOW_TEST_DATABASE_URL':f'postgresql://saniflow_test:{password}@127.0.0.1:{port}/postgres',
                'SANIFLOW_TEST_OUTPUT':str(hook_output)}
            # A carga HTTP compara o próprio p95 com o da referência SQL desta
            # máquina e desta rodada, como a carga SQL já faz.
            referencia_p95=((load_result or {}).get('referencia') or {}).get('sql_ms',{}).get('p95')
            if referencia_p95:hook_env['BOPRA_REFERENCIA_SQL_P95_MS']=str(referencia_p95)
            hook=subprocess.run(['node',str(hook_path)],cwd=ROOT,capture_output=True,text=True,
                encoding='utf-8',errors='replace',env=hook_env,creationflags=flags,timeout=args.api_hook_timeout)
            print('Integração HTTP com PostgreSQL local: '+('PASSOU' if hook.returncode==0 else 'FALHOU'),flush=True)
            # Só nomes de casos e tempos: o log do CI precisa dizer o que falhou
            # sem expor o corpo das respostas nem a DSN.
            try:
                hook_report=json.loads(hook_output.read_text(encoding='utf-8'))
                for case in hook_report.get('casos',[]):
                    if not case.get('passou'):print('  caso HTTP falhou: '+str(case.get('teste'))[:200],flush=True)
                carga=hook_report.get('carga') or {}
                if carga and carga.get('razao_referencia') is not None:
                    print(f"  carga HTTP: p50 {carga.get('p50_ms')} ms, p95 {carga.get('p95_ms')} ms, {carga.get('razao_referencia')}× a referência ({carga.get('referencia_ms')} ms = SQL {carga.get('referencia_sql_p95_ms')} + Node {carga.get('calibracao_node_ms')}), alvo <= {carga.get('razao_maxima')}× (p95 absoluto de {carga.get('alvo_p95_ms')} ms só informativo)",flush=True)
                elif carga:print(f"  carga HTTP: p50 {carga.get('p50_ms')} ms, p95 {carga.get('p95_ms')} ms, alvo {carga.get('alvo_p95_ms')} ms",flush=True)
            except (OSError,ValueError):
                print('  relatório do hook HTTP indisponível',flush=True)
            # Never include DSN/password in persisted diagnostic output.
            safe_output=(hook.stdout+hook.stderr).replace(password,'[REDACTED]')
            results.append({'teste':'Integração HTTP com PostgreSQL local','passou':hook.returncode==0,
                'exit_code':hook.returncode,'saida':safe_output,'evidencia':str(hook_output.relative_to(ROOT))})
        failed=[r['teste'] for r in results if not r['passou']]
        # Nenhuma saída 1 sem nome: lista toda verificação reprovada no fim do log.
        if failed:
            print(f'Resultado: {len(failed)} verificação(ões) reprovada(s)',flush=True)
            for name in failed:print('  reprovado: '+name,flush=True)
        else:print(f'Resultado: {len(results)} verificações aprovadas',flush=True)
        return 1 if failed else 0
    finally:
        if started:
            r=control('-m','fast','-w','stop')
            results.append({'teste':'Cluster isolado encerrado','passou':r.returncode==0,'exit_code':r.returncode})
        output=args.output
        output.parent.mkdir(exist_ok=True,parents=True)
        output.write_text(json.dumps({'postgres_bin':str(args.bin),'versao':postgres_version,
            'maquina':{'sistema':platform.system(),'arquitetura':platform.machine(),'cpus_logicos':os.cpu_count()},
            'host':'127.0.0.1','porta':port,'ambiente':'Cluster descartável próprio; Auth/Storage SQL mínimos; nenhum Supabase remoto',
            'limite':f'{postgres_version} local; config Supabase alvo declara PostgreSQL 15. As interfaces Auth/Storage deste runner são SQL mínimas; não testa equivalência completa do provedor.',
            'resultados':results,'carga':load_result},ensure_ascii=False,indent=2),encoding='utf-8')


if __name__=='__main__':
    raise SystemExit(main())
