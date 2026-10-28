import pg from 'pg';
import { readFile,readdir } from 'node:fs/promises';
import { fileURLToPath,pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
const root=new URL('../../',import.meta.url);
export async function migrate(connectionString){
  if(!connectionString)throw new Error('MIGRATION_DATABASE_URL obrigatório (somente operações).');
  const c=new pg.Client({connectionString,ssl:process.env.DATABASE_TLS==='false'?false:{rejectUnauthorized:true}});
  await c.connect();
  try{
    await c.query("select pg_advisory_lock(hashtextextended('bopra-migrations',0))");
    await c.query('create schema if not exists deployment');
    await c.query('revoke all on schema deployment from public');
    await c.query('create table if not exists deployment.migrations(name text primary key,sha256 text not null,applied_at timestamptz not null default now())');
    const historical=(await readdir(new URL('infra/supabase/migrations/',root))).filter(p=>p.endsWith('.sql')).sort();
    // Migrações novas do PostgreSQL próprio vêm depois da plataforma (auth, fila de e-mail).
    const native=(await readdir(new URL('infra/postgres/migrations/',root)).catch(()=>[])).filter(p=>p.endsWith('.sql')).sort();
    const paths=['infra/postgres/bootstrap.sql',...historical.map(p=>'infra/supabase/migrations/'+p),'infra/postgres/platform.sql',...native.map(p=>'infra/postgres/migrations/'+p)];
    for(const name of paths){
      const source=await readFile(new URL(name,root),'utf8'),hash=createHash('sha256').update(source).digest('hex');
      const previous=await c.query('select sha256 from deployment.migrations where name=$1',[name]);
      if(previous.rowCount){if(previous.rows[0].sha256!==hash)throw new Error('Migração aplicada foi alterada: '+name);continue;}
      // Historical migrations use one outer transaction. Remove ONLY the
      // standalone top-level delimiters, retaining procedural BEGIN blocks.
      const sql=source.replace(/^begin;\s*$/gmi,'').replace(/^commit;\s*$/gmi,'');
      await c.query('begin');
      try{await c.query(sql);await c.query('insert into deployment.migrations(name,sha256)values($1,$2)',[name,hash]);await c.query('commit');}
      catch(error){await c.query('rollback');throw Object.assign(new Error('Falha na migração '+name+': '+error.message),{cause:error});}
    }
  }finally{await c.end();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 await migrate(process.env.MIGRATION_DATABASE_URL);console.log('Migrações verificadas e aplicadas.');
}
