import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { mkdtemp,mkdir,writeFile,readFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes,randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const run=promisify(execFile);
test('backup cifrado restaura esquema atual, contas, permissões e bytes no mesmo snapshot',async()=>{
 const source=new URL(process.env.MIGRATION_DATABASE_URL),target='bopra_restore_'+randomUUID().replaceAll('-','');
 assert.ok(['127.0.0.1','localhost'].includes(source.hostname),'Somente banco descartável local.');
 const workspace=await mkdtemp(join(tmpdir(),'bopra-native-backup-'));
 const blobs=join(workspace,'empty-blobs'),key=join(workspace,'key'),archive=join(workspace,'backup.enc');
 await mkdir(blobs);await writeFile(key,randomBytes(32),{mode:0o600});
 const pgEnv={...process.env,PGHOST:source.hostname,PGPORT:source.port||'5432',PGUSER:decodeURIComponent(source.username),PGPASSWORD:decodeURIComponent(source.password)};
 const script=new URL('../../ferramentas/backup-local.py',import.meta.url).pathname;
 const bin=process.env.PG_BIN||'/usr/lib/postgresql/16/bin';
 const args=['--bin',bin,'--workspace',workspace,'--key-file',key,'--archive',archive];
 const sourceDb=source.pathname.slice(1),admin=new pg.Pool({connectionString:source.href,ssl:false});
 try{
  const created=await run('python3',[script,'create',...args,'--database',sourceDb,'--blobs',blobs,'--writes-paused'],{env:pgEnv,timeout:120000});
  assert.equal(JSON.parse(created.stdout).blob_files,0);
  assert.equal((await readFile(archive)).subarray(0,7).toString(),'SANIBK1');
  await run('python3',[script,'restore',...args,'--database',target,'--blobs',join(workspace,'restored')],{env:pgEnv,timeout:120000});
  const restoredUrl=new URL(source);restoredUrl.pathname='/'+target;
  const restored=new pg.Pool({connectionString:restoredUrl.href,ssl:false});
  try{
   const tables=await admin.query("select schemaname,tablename from pg_tables where schemaname in('public','auth','storage','app_private','deployment') order by 1,2");
   const quote=s=>'"'+s.replaceAll('"','""')+'"';
   for(const row of tables.rows){
    const name=quote(row.schemaname)+'.'+quote(row.tablename);
    const query="select count(*)::int as n,md5(coalesce(string_agg(row_to_json(t)::text,E'\\n' order by row_to_json(t)::text),'')) as digest from "+name+" t";
    assert.deepEqual((await restored.query(query)).rows,(await admin.query(query)).rows,name);
   }
   assert.equal((await restored.query('select public.api_readiness_v2() as ready')).rows[0].ready,true);
   assert.ok((await restored.query('select count(*)::int as n from storage.object_data')).rows[0].n>0,'Backup precisa conter bytes de um documento real.');
  }finally{await restored.end();}
 }finally{
  await admin.query('drop database if exists "'+target+'"');await admin.end();
  await rm(workspace,{recursive:true,force:true});
 }
});
