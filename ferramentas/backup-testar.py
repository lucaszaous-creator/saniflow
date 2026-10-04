"""Ensaio real sobre o cluster descartável de testar-postgres-local.py, via hook."""
import base64
import datetime
import importlib.util
import json
import os
from pathlib import Path
import secrets
import shutil
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('backup_local', ROOT/'ferramentas/backup-local.py')
backup = importlib.util.module_from_spec(spec)
sys.dont_write_bytecode = True
spec.loader.exec_module(backup)
BIN = Path(os.environ.get('SANIFLOW_BACKUP_PG_BIN', 'C:/Program Files/PostgreSQL/18/bin' if os.name == 'nt' else '/usr/lib/postgresql/15/bin'))
RESULT = ROOT/'docs/preparacao-local/backup-resultados.json'


def main():
    if os.environ.get('PGHOST') != '127.0.0.1' or os.environ.get('PGUSER') != 'saniflow_test':
        raise ValueError('Ensaio aceita somente o cluster descartável do harness.')
    workspace = Path(tempfile.mkdtemp(prefix='backup-drill-', dir=ROOT/'tmp'))
    blobs = workspace/'source-blobs'
    blobs.mkdir()
    key = workspace/'recovery-key.bin'
    key.write_bytes(secrets.token_bytes(32))
    wrong_key = workspace/'wrong-key.bin'
    wrong_key.write_bytes(secrets.token_bytes(32))
    tests = []
    def check(name, condition):
        tests.append({'teste': name, 'passou': bool(condition)})
        print(name + ': ' + ('PASSOU' if condition else 'FALHOU'), flush=True)
        if not condition:
            raise AssertionError(name)
    def refused(name, action):
        try:
            action()
        except (ValueError, RuntimeError, OSError, zipfile.BadZipFile):
            check(name, True)
        else:
            check(name, False)
    query = lambda db, value: backup.sql(BIN, db, value)
    def fingerprint(db):
        tables = json.loads(query(db, "select coalesce(json_agg(array[schemaname,tablename] order by schemaname,tablename),'[]'::json) from pg_tables where schemaname in('public','auth','storage','app_private','backup_proof')"))
        return {'.'.join(parts): query(db, 'select coalesce(jsonb_agg(data order by data::text),\'[]\'::jsonb) from(select to_jsonb(t) as data from "' + parts[0] + '"."' + parts[1] + '" t) s') for parts in tables}
    state = ROOT/'tmp/localhost/redesign-state.json'
    before = backup.sha(state) if state.exists() else None
    try:
        pairs = json.loads(query('postgres', "select json_agg(v) from(select distinct on(organization_id) organization_id::text, id::text as unit_id from public.units order by organization_id,id limit 2) v"))
        check('Fixtures incluem unidades de duas organizações', len(pairs) == 2)
        query('postgres', 'create schema backup_proof; create table backup_proof.objects(organization_id uuid not null, unit_id uuid not null, path text primary key, sha256 text not null, foreign key(organization_id,unit_id) references public.units(organization_id,id))')
        # A real JPEG fixture and a minimal complete PDF, stored privately under tenant prefixes.
        jpeg = base64.b64decode('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAgP/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCdAAB//9k=')
        objects = [b'<< /Type /Catalog /Pages 2 0 R >>', b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>', b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>']
        pdf = b'%PDF-1.4\n'; offsets = [0]
        for number, obj in enumerate(objects, 1):
            offsets.append(len(pdf)); pdf += f'{number} 0 obj\n'.encode() + obj + b'\nendobj\n'
        xref = len(pdf); pdf += b'xref\n0 4\n0000000000 65535 f \n'
        pdf += b''.join(f'{n:010d} 00000 n \n'.encode() for n in offsets[1:])
        pdf += f'trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n'.encode()
        for pair in pairs:
            for filename, content in [('evidencia.jpg', jpeg), ('relatorio.pdf', pdf)]:
                path = pair['organization_id']+'/'+filename
                local = blobs/path; local.parent.mkdir(exist_ok=True); local.write_bytes(content)
                query('postgres', f"insert into backup_proof.objects values('{pair['organization_id']}','{pair['unit_id']}','{path}','{backup.sha(local)}')")
        source = fingerprint('postgres')
        archive = workspace/'backup.sanibk'
        created = backup.create(BIN, 'postgres', blobs, archive, workspace, key, True)
        check('Backup cifrado inclui quatro arquivos de duas organizações', created['blob_files'] == 4 and archive.read_bytes()[:7] == b'SANIBK1')
        target = workspace/'restored-blobs'
        restored = backup.restore(BIN, 'saniflow_backup_restored', archive, target, workspace, key)
        check('Todas as tabelas/dados reais restaurados idênticos', fingerprint('saniflow_backup_restored') == source)
        catalog_query = """select jsonb_build_object(
          'policies',(select jsonb_agg(to_jsonb(p) order by schemaname,tablename,policyname) from pg_policies p),
          'rls',(select jsonb_agg(jsonb_build_array(n.nspname,c.relname,c.relrowsecurity,c.relforcerowsecurity) order by n.nspname,c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in('public','auth','storage','app_private','backup_proof') and c.relkind='r'),
          'constraints',(select jsonb_agg(jsonb_build_array(n.nspname,c.conname,pg_get_constraintdef(c.oid)) order by n.nspname,c.conname) from pg_constraint c join pg_namespace n on n.oid=c.connamespace where n.nspname in('public','auth','storage','app_private','backup_proof')),
          'functions',(select jsonb_agg(jsonb_build_array(n.nspname,p.proname,pg_get_functiondef(p.oid)) order by n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in('public','auth','storage','app_private','backup_proof') and p.prokind='f'))"""
        check('Políticas RLS e constraints preservadas', query('postgres', catalog_query) == query('saniflow_backup_restored', catalog_query))
        check('Leitura sem identidade continua isolada por RLS', query('saniflow_backup_restored', "set role authenticated; select count(*) from public.units") .splitlines()[-1] == '0')
        refs = json.loads(query('saniflow_backup_restored', 'select json_agg(o) from backup_proof.objects o'))
        check('PDF/JPEG conferidos contra hashes do banco restaurado', all(backup.sha(target/r['path']) == r['sha256'] for r in refs))
        query('saniflow_backup_restored', f"do $$begin insert into backup_proof.objects values('{pairs[0]['organization_id']}','{pairs[1]['unit_id']}','invalid','none'); raise exception 'foreign key bypass'; exception when foreign_key_violation then null; end$$")
        check('FK rejeita objeto ligado à unidade de outra organização', True)
        refused('Banco existente nunca sobrescrito', lambda: backup.restore(BIN, 'postgres', archive, workspace/'refuse-db', workspace, key))
        refused('Acervo existente nunca sobrescrito', lambda: backup.restore(BIN, 'new_ignored', archive, target, workspace, key))
        refused('Caminho fora do workspace recusado', lambda: backup.restore(BIN, 'new_ignored', archive, workspace.parent/'outside', workspace, key))
        refused('Chave errada rejeitada antes de criar banco', lambda: backup.restore(BIN, 'backup_wrong_key', archive, workspace/'wrong-key-blobs', workspace, wrong_key))
        damaged = workspace/'corrupt.sanibk'; data = bytearray(archive.read_bytes()); data[-20] ^= 0x10; damaged.write_bytes(data)
        refused('Corrupção cifrada rejeitada antes de criar banco', lambda: backup.restore(BIN, 'backup_corrupt', damaged, workspace/'corrupt-blobs', workspace, key))
        plain = workspace/'valid.zip'; backup.crypt('decrypt', archive, plain, key)
        for label, operation in [('incomplete', 'remove'), ('traversal', 'traversal'), ('modified_blob', 'modify')]:
            badzip = workspace/(label+'.zip')
            with zipfile.ZipFile(plain) as incoming, zipfile.ZipFile(badzip, 'x') as outgoing:
                removed = False
                for info in incoming.infolist():
                    content = incoming.read(info)
                    if info.filename.startswith('blobs/') and not removed:
                        removed = True
                        if operation == 'remove':
                            continue
                        if operation == 'modify':
                            content += b'tamper'
                    outgoing.writestr(info.filename, content)
                if operation == 'traversal':
                    outgoing.writestr('../outside.txt', b'bad')
            badarchive = workspace/(label+'.sanibk'); backup.crypt('encrypt', badzip, badarchive, key)
            refused('Manifesto rejeita '+label+' antes de qualquer criação', lambda a=badarchive, n=label: backup.restore(BIN, 'backup_'+n, a, workspace/(n+'-blobs'), workspace, key))
            badzip.unlink()
        plain.unlink()
        check('Restores inválidos não criaram bancos parciais', query('postgres', "select count(*) from pg_database where datname in('backup_wrong_key','backup_corrupt','backup_incomplete','backup_traversal','backup_modified_blob')") == '0')
        refused('Backup sem pausa declarada recusado', lambda: backup.create(BIN, 'postgres', blobs, workspace/'unsafe.sanibk', workspace, key))
        refused('Chave dentro do acervo recusada', lambda: backup.create(BIN, 'postgres', blobs, workspace/'unsafe.sanibk', workspace, blobs/'key', True))
        check('Banco fonte preservado após restauração e falhas', fingerprint('postgres') == source)
        after = backup.sha(state) if state.exists() else None
        check('Fixture HTTP ativa não foi tocada pelo ensaio', before == after)
        RESULT.parent.mkdir(parents=True, exist_ok=True)
        RESULT.write_text(json.dumps({'ambiente': 'PostgreSQL descartável com migrations reais; Auth/Storage SQL de teste, acervo privado de teste; não é restore Supabase remoto', 'data_utc': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'postgres': backup.run([backup.pg(BIN, 'postgres'), '--version']), 'tabelas_verificadas': len(source), 'arquivos': 4, 'cifra': 'AES-256-GCM; chave de 32 bytes fora do arquivo, não versionada', 'backup': created, 'restauracao': restored, 'estado_http_antes_sha256': before, 'estado_http_depois_sha256': after, 'testes': tests, 'passou': all(t['passou'] for t in tests), 'limites': ['Restauração de roles globais/extensões/Supabase gerenciado depende do alvo e do provedor.', 'Ensaio comprova roundtrip local; não mede RTO/RPO da VPS.', 'Pausa dos escritores deve ser garantida pelo operador antes de backup banco+acervo.']}, ensure_ascii=False, indent=2), encoding='utf-8')
        print('Evidência sanitizada: docs/preparacao-local/backup-resultados.json')
        return 0
    finally:
        # Key remains separate in ignored tmp for recovery review. No recursive deletion.
        pass


if __name__ == '__main__':
    raise SystemExit(main())
