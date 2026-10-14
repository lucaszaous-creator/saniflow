import test from 'node:test';
import assert from 'node:assert/strict';
import { postgresStripeReadiness } from '../src/stripe-readiness.js';
import { buildApp } from './support/legacy-server.js';

const origin='https://app.bopra.example';
const base={NODE_ENV:'development',SUPABASE_URL:'https://fixture.supabase.co',
  SUPABASE_PUBLIC_KEY:'sb_publishable_fixture',WEB_ORIGINS:origin};
const env={...base,STRIPE_SECRET_KEY:'rk_test_fixture',STRIPE_WEBHOOK_SECRET:'whsec_fixture',
  STRIPE_DATABASE_URL:'postgres://saniflow_billing_worker:fixture@127.0.0.1/test',
  STRIPE_PRICE_MAP:'{"basico":"price_fixture"}',STRIPE_PORTAL_RETURN_URL:origin+'/portal/'};

test('Stripe disabled does not create a readiness connection',()=>{
  assert.equal(postgresStripeReadiness(base,{poolFactory:()=>{throw new Error('Unexpected connection');}}),null);
});

test('worker readiness uses bounded readonly query, actual login and production TLS',async()=>{
  let options,query,closed=0,event;
  const probe=postgresStripeReadiness({...env,NODE_ENV:'production',STRIPE_DATABASE_CA_PEM:'fixture-ca'},
    {poolFactory:value=>{options=value;return {
      on:name=>{event=name;},query:async text=>{query=text;return {rows:[{ready:true}]};},end:async()=>{closed++;}
    };}});
  assert.equal(await probe.check(),true);
  assert.equal(options.max,1);
  assert.equal(options.connectionTimeoutMillis,2500);
  assert.equal(options.statement_timeout,2500);
  assert.equal(options.query_timeout,3000);
  assert.deepEqual(options.ssl,{rejectUnauthorized:true,ca:'fixture-ca'});
  assert.equal(event,'error');
  assert.match(query,/^select /);
  assert.match(query,/session_user='saniflow_billing_worker'/);
  assert.match(query,/current_user='saniflow_billing_worker'/);
  assert.match(query,/app_private\.billing_readiness\(\)/);
  assert.ok(!query.includes('postgres://'));
  await probe.close();assert.equal(closed,1);
});

test('missing schema, wrong ACL, connection failures and nonboolean results fail closed',async()=>{
  for(const rows of [[],[{ready:false}],[{ready:null}],[{ready:'true'}],[{ready:true},{ready:true}]]){
    const probe=postgresStripeReadiness(env,{poolFactory:()=>({on:()=>{},query:async()=>({rows}),end:async()=>{}})});
    assert.equal(await probe.check(),false);
  }
  for(const code of ['42883','42501','ECONNREFUSED','57014']){
    const probe=postgresStripeReadiness(env,{poolFactory:()=>({on:()=>{},
      query:async()=>{throw Object.assign(new Error(env.STRIPE_DATABASE_URL+' '+env.STRIPE_SECRET_KEY),{code});},end:async()=>{}})});
    assert.equal(await probe.check(),false);
  }
});

const fetchReady=async input=>{
  const path=new URL(input instanceof Request?input.url:input).pathname;
  if(path==='/rest/v1/rpc/api_readiness_v2')return Response.json(true);
  if(path==='/auth/v1/settings')return Response.json({});
  throw new Error('Unexpected network');
};

test('ready requires configured Stripe deployment and rechecks after recovery',async t=>{
  let ready=false,checks=0,closed=0;
  const app=await buildApp({env,logger:false,fetchImplementation:fetchReady,
    stripeReadinessImplementation:{check:async()=>{checks++;return ready;},close:async()=>{closed++;}},
    billingStoreImplementation:{call:async()=>{throw new Error('Readiness must not mutate billing');},close:async()=>{}}});
  t.after(()=>app.close());
  assert.equal((await app.inject('/health')).statusCode,200);
  const failed=await app.inject('/ready');
  assert.equal(failed.statusCode,503);assert.deepEqual(failed.json(),{status:'unavailable'});
  ready=true;
  const recovered=await app.inject('/ready');
  assert.equal(recovered.statusCode,200);assert.deepEqual(recovered.json(),{status:'ready'});
  assert.equal(checks,2);
  await app.close();assert.equal(closed,1);
});

test('readiness failure does not publish worker DSN, secrets or exception details',async t=>{
  const app=await buildApp({env,logger:false,fetchImplementation:fetchReady,
    stripeReadinessImplementation:{check:async()=>{throw new Error(env.STRIPE_DATABASE_URL+' '+env.STRIPE_SECRET_KEY);}},
    billingStoreImplementation:{call:async()=>{},close:async()=>{}}});
  t.after(()=>app.close());
  const response=await app.inject('/ready');
  assert.equal(response.statusCode,503);assert.deepEqual(response.json(),{status:'unavailable'});
  assert.equal(response.headers['cache-control'],'no-store');
});

test('ready has no Stripe dependency when billing is disabled',async t=>{
  const app=await buildApp({env:base,logger:false,fetchImplementation:fetchReady,
    stripeReadinessImplementation:{check:async()=>{throw new Error('Disabled Stripe must not be checked');}}});
  t.after(()=>app.close());
  const response=await app.inject('/ready');
  assert.equal(response.statusCode,200);assert.deepEqual(response.json(),{status:'ready'});
});
