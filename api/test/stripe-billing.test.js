import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import Stripe from 'stripe';
import { registerStripe,stripeConfiguration,STRIPE_API_VERSION } from '../src/stripe-billing.js';

const organization='00000000-0000-0000-0000-000000000010';
const env={NODE_ENV:'test',STRIPE_SECRET_KEY:'rk_test_fixture',STRIPE_WEBHOOK_SECRET:'whsec_fixture',
  STRIPE_DATABASE_URL:'postgres://saniflow_billing_worker:fixture@127.0.0.1/test',
  STRIPE_PRICE_MAP:JSON.stringify({basico:'price_fixture'}),WEB_ORIGINS:'http://localhost:4173',
  STRIPE_PORTAL_RETURN_URL:'http://localhost:4173/portal/'};
const realStripe=new Stripe(env.STRIPE_SECRET_KEY);
async function setup(t,options={}){
  const app=Fastify({logger:false}),calls=[],states={
    customer_id:'cus_tenantA',checkout_intent:'00000000-0000-0000-0000-000000000040',
    checkout_expires_at:Math.floor(Date.now()/1000)+3600,...options.state};
  const stripe={
    prices:{retrieve:async id=>({id,active:true,type:'recurring',currency:'brl',livemode:false,...options.price})},
    customers:{create:async()=>({id:'cus_tenantA'})},
    checkout:{sessions:{create:async(params,key)=>{calls.push({kind:'checkout',params,key});return {id:'cs_test_fixture',status:'open',url:'https://checkout.stripe.com/c/pay/fixture'};},
      retrieve:async()=>({status:'open',url:'https://checkout.stripe.com/c/pay/reused'})}},
    billingPortal:{sessions:{create:async params=>{calls.push({kind:'portal',params});return {url:'https://billing.stripe.com/p/session/fixture'};}}},
    invoices:{list:async params=>{calls.push({kind:'invoices',params});return {data:[{id:'in_fixture',status:'paid',total:100,currency:'brl',created:1,customer:'cus_tenantA',hosted_invoice_url:'https://invoice.stripe.com/fixture',invoice_pdf:null,secret:'must-not-leak'}]};}},
    subscriptions:{retrieve:async id=>{calls.push({kind:'subscription',id});return {id,customer:'cus_tenantA',status:'active',cancel_at_period_end:false,items:{data:[{price:{id:'price_fixture'},current_period_end:1000}]}};}},
    charges:{retrieve:async()=>({customer:'cus_tenantA'})},webhooks:realStripe.webhooks
  };
  const billingStore={call:async(action,data)=>{calls.push({kind:'store',action,data});
    if(options.storeError)throw options.storeError;
    return action==='event_begin'?{lease:'00000000-0000-0000-0000-000000000099',...options.reserved}:states;
  },close:async()=>{}};
  await registerStripe(app,{env:{...env,...options.env},stripeClient:stripe,billingStore,
    requireWebOrigin:request=>{if(request.headers.origin!==env.WEB_ORIGINS)throw Object.assign(new Error('Origin'),{statusCode:403});},
    requireCsrf:request=>{if(request.headers['x-csrf-token']!=='fixture')throw Object.assign(new Error('CSRF'),{statusCode:403});},
    requireWebSession:async request=>{
      if(request.headers.authorization!=='Bearer fixture')throw Object.assign(new Error('Session'),{statusCode:401});
      return {account:{perfil:options.role||'responsavelTecnica',organizacao:{id:organization}},
        supabase:{rpc:async(name,args)=>{calls.push({kind:'rpc',name,args});return {data:{status:'active'},error:null};}}};
    }});
  t.after(()=>app.close());
  const headers={origin:env.WEB_ORIGINS,authorization:'Bearer fixture','x-csrf-token':'fixture'};
  return {app,calls,headers};
}
test('Stripe stays disabled without billing configuration and rejects partial/live unsafe config',()=>{
  assert.equal(stripeConfiguration({}),null);
  for(const change of [{STRIPE_SECRET_KEY:''},{STRIPE_SECRET_KEY:'rk_live_fixture'},
    {STRIPE_DATABASE_URL:'postgres://postgres:fixture@localhost/db'},
    {STRIPE_DATABASE_URL:'postgres://saniflow_billing_worker:fixture@localhost/db?sslmode=disable'},
    {STRIPE_DATABASE_URL:'postgres://saniflow_billing_worker:fixture@remote.invalid/db'},
    {STRIPE_PORTAL_RETURN_URL:'https://evil.invalid/'},{STRIPE_PRICE_MAP:'{"plan":"price_bad!"}'},
    {STRIPE_AUTOMATIC_TAX:'true'},{STRIPE_AUTOMATIC_TAX:'yes'}])assert.throws(()=>stripeConfiguration({...env,...change}));
});
test('billing rejects missing session, CSRF and kitchen/client roles before Stripe calls',async t=>{
  for(const role of ['cliente','equipeCozinha']){
    const {app,calls,headers}=await setup(t,{role});
    assert.equal((await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers,payload:{plano:'basico'}})).statusCode,403);
    assert.equal(calls.length,0);
  }
  const {app,calls,headers}=await setup(t);
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers:{...headers,authorization:''},payload:{plano:'basico'}})).statusCode,401);
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers:{...headers,'x-csrf-token':''},payload:{plano:'basico'}})).statusCode,403);
  assert.equal(calls.length,0);
});
test('checkout uses tenant from verified session, server allowlist and persistent idempotency',async t=>{
  const {app,calls,headers}=await setup(t);
  const response=await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers,payload:{plano:'basico'}});
  assert.equal(response.statusCode,200);
  const checkout=calls.find(call=>call.kind==='checkout');
  assert.equal(checkout.params.customer,'cus_tenantA');
  assert.equal(checkout.params.client_reference_id,organization);
  assert.equal(checkout.params.mode,'subscription');
  assert.deepEqual(checkout.params.line_items,[{price:'price_fixture',quantity:1}]);
  assert.equal(checkout.params.payment_method_types,undefined);
  assert.deepEqual(checkout.params.automatic_tax,{enabled:false});
  assert.match(checkout.key.idempotencyKey,/saniflow-checkout-00000000/);
  assert.equal(checkout.params.success_url,env.STRIPE_PORTAL_RETURN_URL);
});
test('checkout rejects arbitrary plan, ownership and redirect inputs, invalid currencies',async t=>{
  const {app,calls,headers}=await setup(t,{price:{currency:'usd'}});
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers,payload:{plano:'unknown'}})).statusCode,400);
  assert.equal(calls.length,0);
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers,payload:{plano:'basico'}})).statusCode,409);
  assert.equal(calls.some(call=>call.kind==='checkout'),false);
});
test('pending checkout reused and active subscription conflict produces 409',async t=>{
  const {app,calls,headers}=await setup(t,{state:{checkout_id:'cs_test_existing'}});
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers,payload:{plano:'basico'}})).json().url,'https://checkout.stripe.com/c/pay/reused');
  assert.equal(calls.some(call=>call.kind==='checkout'),false);
  const busy=await setup(t,{storeError:{code:'22023'}});
  assert.equal((await busy.app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers:busy.headers,payload:{plano:'basico'}})).statusCode,409);
});
test('invoice and portal reads use stored customer and return only safe invoice fields',async t=>{
  const {app,calls,headers}=await setup(t);
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/assinatura/portal',headers,payload:{}})).statusCode,200);
  const result=await app.inject({url:'/v1/portal/assinatura/faturas',headers});
  assert.equal(result.statusCode,200);assert.equal(result.json().faturas[0].secret,undefined);
  for(const kind of ['portal','invoices'])assert.equal(calls.find(call=>call.kind===kind).params.customer,'cus_tenantA');
  const status=await app.inject({url:'/v1/portal/assinatura',headers});
  assert.equal(status.statusCode,200);
  assert.deepEqual(calls.find(call=>call.kind==='rpc').args,{p_organization_id:organization});
});
function event(type='customer.subscription.updated',overrides={}){
  return {id:'evt_fixture',object:'event',api_version:STRIPE_API_VERSION,livemode:false,created:Math.floor(Date.now()/1000),type,
    data:{object:{id:'sub_fixture',customer:'cus_tenantA',metadata:{organization:'other-tenant'}}},...overrides};
}
async function deliver(app,value,options={}){
  const payload=JSON.stringify(value,null,2),header=realStripe.webhooks.generateTestHeaderString({payload,secret:env.STRIPE_WEBHOOK_SECRET,...options});
  return app.inject({method:'POST',url:'/v1/stripe/webhook',headers:{'content-type':'application/json','stripe-signature':header},payload});
}
test('webhook verifies exact raw bytes, timestamp, environment and API version',async t=>{
  const {app,calls}=await setup(t);
  const payload=JSON.stringify(event());
  const signed=realStripe.webhooks.generateTestHeaderString({payload,secret:env.STRIPE_WEBHOOK_SECRET});
  assert.equal((await app.inject({method:'POST',url:'/v1/stripe/webhook',headers:{'content-type':'application/json','stripe-signature':signed},payload:payload+' '})).statusCode,400);
  assert.equal((await deliver(app,event(),{timestamp:1})).statusCode,400);
  assert.equal((await deliver(app,event(undefined,{livemode:true}))).statusCode,400);
  assert.equal((await deliver(app,event(undefined,{account:'acct_other'}))).statusCode,400);
  assert.equal((await deliver(app,event(undefined,{api_version:'2020-01-01'}))).statusCode,400);
  assert.equal(calls.length,0);
  assert.equal((await deliver(app,event())).statusCode,200);
  const stored=calls.find(call=>call.kind==='store'&&call.action==='event');
  assert.equal(stored.data.customer,'cus_tenantA');assert.equal(stored.data.organization,undefined);
  assert.equal(stored.data.status,'active');assert.equal(stored.data.price,'price_fixture');
});
test('unpaid checkout grants no state and invoice retrieves current subscription',async t=>{
  const {app,calls}=await setup(t);
  assert.equal((await deliver(app,event('checkout.session.completed',{data:{object:{mode:'subscription',payment_status:'unpaid',subscription:'sub_fixture',customer:'cus_tenantA'}}}))).statusCode,200);
  assert.equal(calls.length,0);
  assert.equal((await deliver(app,event('invoice.paid',{data:{object:{customer:'cus_tenantA',parent:{subscription_details:{subscription:'sub_fixture'}}}}}))).statusCode,200);
  assert.equal(calls.find(call=>call.kind==='subscription').id,'sub_fixture');
});
test('risk events resolve ownership via charge and preserve minimal event record',async t=>{
  const {app,calls}=await setup(t);
  assert.equal((await deliver(app,event('charge.dispute.created',{data:{object:{charge:'ch_fixture',metadata:{organization:'other'}}}}))).statusCode,200);
  const stored=calls.find(call=>call.kind==='store'&&call.action==='event').data;
  assert.equal(stored.customer,'cus_tenantA');assert.equal(stored.risk,true);assert.equal(stored.metadata,undefined);
});
test('persistence failure sends retryable webhook failure instead of acknowledging',async t=>{
  const {app}=await setup(t,{storeError:new Error('database unavailable')});
  assert.equal((await deliver(app,event())).statusCode,500);
});
test('unknown customer or replay does not fetch Stripe subscription or apply state again',async t=>{
  for(const reserved of [{ignored:true},{duplicate:true}]){
    const {app,calls}=await setup(t,{reserved});
    assert.equal((await deliver(app,event())).statusCode,200);
    assert.equal(calls.some(call=>call.kind==='subscription'),false);
    assert.equal(calls.some(call=>call.kind==='store'&&call.action==='event'),false);
  }
});
test('subscription must belong to the signed customer, and malformed DSN does not leak its value',async t=>{
  const {app,calls}=await setup(t);
  const response=await deliver(app,event(undefined,{data:{object:{id:'sub_fixture',customer:'cus_other'}}}));
  assert.equal(response.statusCode,400);
  assert.equal(calls.some(call=>call.kind==='store'&&call.action==='event'),false);
  assert.throws(()=>stripeConfiguration({...env,STRIPE_DATABASE_URL:'sensitive-value'}),error=>!error.message.includes('sensitive-value'));
  assert.throws(()=>stripeConfiguration({...env,STRIPE_PORTAL_RETURN_URL:'sensitive-return-value'}),error=>!error.message.includes('sensitive-return-value'));
});
test('billing reads require verified session and Origin, mutations reject CSRF before customer access',async t=>{
  const {app,calls,headers}=await setup(t);
  for(const url of ['/v1/portal/assinatura','/v1/portal/assinatura/faturas']){
    assert.equal((await app.inject({url,headers:{...headers,authorization:''}})).statusCode,401);
    assert.equal((await app.inject({url,headers:{...headers,origin:'https://foreign.invalid'}})).statusCode,403);
  }
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/assinatura/portal',headers:{...headers,'x-csrf-token':''},payload:{}})).statusCode,403);
  assert.equal(calls.length,0);
});
test('missing webhook signature and oversized signed body never reach persistence',async t=>{
  const {app,calls}=await setup(t);
  assert.equal((await app.inject({method:'POST',url:'/v1/stripe/webhook',headers:{'content-type':'application/json'},payload:JSON.stringify(event())})).statusCode,400);
  const huge=event(undefined,{data:{object:{id:'sub_fixture',customer:'cus_tenantA',fixture:'x'.repeat(256*1024)}}});
  assert.equal((await deliver(app,huge)).statusCode,413);
  assert.equal(calls.length,0);
});
test('worker lease must be reserved before retrieving canonical state',async t=>{
  const {app,calls}=await setup(t);
  assert.equal((await deliver(app,event())).statusCode,200);
  const begin=calls.findIndex(call=>call.kind==='store'&&call.action==='event_begin');
  const retrieve=calls.findIndex(call=>call.kind==='subscription');
  const commit=calls.findIndex(call=>call.kind==='store'&&call.action==='event');
  assert.ok(begin>=0&&begin<retrieve&&retrieve<commit);
  assert.equal(calls[commit].data.lease,'00000000-0000-0000-0000-000000000099');
});
