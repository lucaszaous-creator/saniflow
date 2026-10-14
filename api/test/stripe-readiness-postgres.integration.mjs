// Run only through the disposable PostgreSQL runner. No Stripe HTTP requests.
import pg from 'pg';
import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { buildApp } from './support/legacy-server.js';

export async function runStripeReadinessPostgresChecks({databaseUrl}){
  const cases=[];
  const check=(teste,passou)=>{cases.push({teste,passou});if(!passou)throw new Error('Readiness check failed');};
  const owner=new pg.Pool({connectionString:databaseUrl,max:1,connectionTimeoutMillis:5000});
  let app,enabled=false;
  try{
    const url=new URL(databaseUrl);
    if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname))throw new Error('Local disposable database required');
    const password=randomBytes(24).toString('hex');
    const sql=(await owner.query("select format('alter role saniflow_billing_worker login password %L',$1::text) as sql",[password])).rows[0].sql;
    await owner.query(sql);enabled=true;
    url.username='saniflow_billing_worker';url.password=password;
    const origin='https://app.bopra.example';
    const fetchImplementation=async input=>{
      const path=new URL(input instanceof Request?input.url:input).pathname;
      if(path==='/auth/v1/settings')return Response.json({});
      if(path==='/rest/v1/rpc/api_readiness_v2'){
        const client=await owner.connect();
        try{
          await client.query('begin');await client.query('set local role anon');
          const result=await client.query('select public.api_readiness_v2() as ready');
          await client.query('commit');return Response.json(result.rows[0].ready);
        }catch(error){await client.query('rollback');throw error;}
        finally{client.release();}
      }
      throw new Error('Unexpected network in readiness fixture');
    };
    app=await buildApp({env:{NODE_ENV:'development',SUPABASE_URL:'https://fixture.supabase.co',
      SUPABASE_PUBLIC_KEY:'sb_publishable_fixture',WEB_ORIGINS:origin,STRIPE_SECRET_KEY:'rk_test_fixture',
      STRIPE_WEBHOOK_SECRET:'whsec_fixture',STRIPE_PRICE_MAP:'{"basico":"price_fixture"}',
      STRIPE_PORTAL_RETURN_URL:origin+'/portal/',STRIPE_DATABASE_URL:url.href},logger:false,fetchImplementation});
    const before=(await owner.query("select md5(row_to_json(s)::text) as digest from(select (select jsonb_agg(a) from app_private.billing_accounts a) as accounts,(select jsonb_agg(e) from app_private.billing_events e) as events)s")).rows[0].digest;
    const ready=await app.inject('/ready');
    check('Stripe readiness PG usa login worker real e aprova implantação correta',ready.statusCode===200&&ready.json().status==='ready');
    for(const [name,apply,restore] of [
      ['core210 liberado ao worker','grant execute on function app_private.billing_worker_core(text,jsonb) to saniflow_billing_worker','revoke execute on function app_private.billing_worker_core(text,jsonb) from saniflow_billing_worker'],
      ['tabela financeira liberada ao worker','grant select on app_private.billing_accounts to saniflow_billing_worker','revoke select on app_private.billing_accounts from saniflow_billing_worker'],
      ['função de deployment ausente','alter function app_private.billing_readiness() rename to readiness_fixture_hidden','alter function app_private.readiness_fixture_hidden() rename to billing_readiness']
    ]){
      await owner.query(apply);
      try{
        const failed=await app.inject('/ready');
        check('Stripe readiness PG recusa '+name,failed.statusCode===503&&JSON.stringify(failed.json())==='{"status":"unavailable"}');
      }finally{await owner.query(restore);}
      check('Stripe readiness PG recupera após restaurar '+name,(await app.inject('/ready')).statusCode===200);
    }
    const after=(await owner.query("select md5(row_to_json(s)::text) as digest from(select (select jsonb_agg(a) from app_private.billing_accounts a) as accounts,(select jsonb_agg(e) from app_private.billing_events e) as events)s")).rows[0].digest;
    check('Stripe readiness PG não cria ou altera contas e eventos',before===after);
  }catch(error){
    if(!cases.some(x=>!x.passou))cases.push({teste:'Stripe readiness PostgreSQL real',passou:false,codigo:error.code||error.name});
  }finally{
    await app?.close();
    if(enabled)await owner.query('alter role saniflow_billing_worker nologin password null');
    await owner.end();
  }
  return cases;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const cases=await runStripeReadinessPostgresChecks({databaseUrl:process.env.SANIFLOW_TEST_DATABASE_URL});
  const result={geradoEm:new Date().toISOString(),escopo:'Readiness HTTP com conexão PostgreSQL worker real; sem carga',
    limites:'Auth settings simuladas; Stripe HTTP não é chamado; cluster é exclusivo do runner localhost.',casos:cases,passou:cases.every(x=>x.passou)};
  if(process.env.SANIFLOW_TEST_OUTPUT)await writeFile(process.env.SANIFLOW_TEST_OUTPUT,JSON.stringify(result,null,2)+'\n');
  for(const row of cases)process.stdout.write(`${row.teste}: ${row.passou?'PASSOU':'FALHOU'}\n`);
  process.exitCode=result.passou?0:1;
}
