import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import Stripe from 'stripe';
import { registerStripe,stripeConfiguration,STRIPE_API_VERSION,STRIPE_LOCAL_WEBHOOK_API_VERSION } from '../src/stripe-billing.js';

const organization='00000000-0000-0000-0000-000000000010';
const env={NODE_ENV:'test',STRIPE_SECRET_KEY:'rk_test_fixture',STRIPE_WEBHOOK_SECRET:'whsec_fixture',
  STRIPE_DATABASE_URL:'postgres://saniflow_billing_worker:fixture@127.0.0.1/test',
  STRIPE_PRICE_MAP:JSON.stringify({basico:'price_fixture'}),WEB_ORIGINS:'http://localhost:4173',
  STRIPE_PORTAL_RETURN_URL:'http://localhost:4173/portal/'};
const realStripe=new Stripe(env.STRIPE_SECRET_KEY);
async function setup(t,options={}){
  const app=Fastify({logger:false,ajv:{customOptions:{removeAdditional:false}}}),calls=[],states={
    customer_id:'cus_tenantA',checkout_intent:'00000000-0000-0000-0000-000000000040',
    checkout_expires_at:Math.floor(Date.now()/1000)+3600,status:'none',checkout_plan:'basico',...options.state};
  const stripe={
    prices:{retrieve:async id=>({id,active:true,type:'recurring',currency:'brl',livemode:false,...options.price})},
    customers:{create:async()=>({id:'cus_tenantA'})},
    checkout:{sessions:{create:async(params,key)=>{calls.push({kind:'checkout',params,key});return {id:'cs_test_fixture',status:'open',url:'https://checkout.stripe.com/c/pay/fixture',
        customer:params.customer,client_reference_id:params.client_reference_id,mode:'subscription',livemode:false};},
      retrieve:async id=>({id,status:'open',url:'https://checkout.stripe.com/c/pay/reused',customer:states.customer_id,
        client_reference_id:organization,mode:'subscription',livemode:false,...options.retrieveSession}),
      list:async params=>{calls.push({kind:'sessions-list',params});return typeof options.sessions==='function'?options.sessions(params):
        {data:options.sessions||[],has_more:false};}}},
    billingPortal:{sessions:{create:async params=>{calls.push({kind:'portal',params});return {url:'https://billing.stripe.com/p/session/fixture'};}}},
    invoices:{list:async params=>{calls.push({kind:'invoices',params});return {data:[{id:'in_fixture',status:'paid',total:100,currency:'brl',created:1,customer:'cus_tenantA',hosted_invoice_url:'https://invoice.stripe.com/fixture',invoice_pdf:null,secret:'must-not-leak'}]};}},
    subscriptions:{retrieve:async id=>{calls.push({kind:'subscription',id});return {id,customer:'cus_tenantA',status:'active',cancel_at_period_end:false,items:{data:[{price:{id:'price_fixture'},current_period_end:1000}]},...options.subscription};}},
    charges:{retrieve:async()=>({customer:'cus_tenantA'})},webhooks:realStripe.webhooks
  };
  const billingStore={call:async(action,data)=>{calls.push({kind:'store',action,data});
    if(options.storeError)throw options.storeError;
    if(options.actionErrors?.[action])throw options.actionErrors[action];
    if(action==='renew_checkout')Object.assign(states,{checkout_id:null,checkout_intent:'00000000-0000-0000-0000-000000000041',
      checkout_plan:data.plan,checkout_expires_at:Math.floor(Date.now()/1000)+3600,...options.renewedState});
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
  return {app,calls,headers,states};
}
test('Stripe stays disabled without billing configuration and rejects partial/live unsafe config',()=>{
  assert.equal(stripeConfiguration({}),null);
  for(const change of [{STRIPE_SECRET_KEY:''},{STRIPE_SECRET_KEY:'rk_live_fixture'},
    {STRIPE_DATABASE_URL:'postgres://postgres:fixture@localhost/db'},
    {STRIPE_DATABASE_URL:'postgres://saniflow_billing_worker:fixture@localhost/db?sslmode=disable'},
    {STRIPE_DATABASE_URL:'postgres://saniflow_billing_worker:fixture@remote.invalid/db'},
    {STRIPE_PORTAL_RETURN_URL:'https://evil.invalid/'},{STRIPE_PRICE_MAP:'{"plan":"price_bad!"}'},
    {STRIPE_AUTOMATIC_TAX:'true'},{STRIPE_AUTOMATIC_TAX:'yes'},
    {STRIPE_PORTAL_CONFIGURATION_ID:'bpc_bad!'},
    {STRIPE_PORTAL_CONFIGURATION_ID:'other_fixture'}])assert.throws(()=>stripeConfiguration({...env,...change}));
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
test('short remaining TTL reconciles before atomically renewing an uncreated intent',async t=>{
  const oldIntent='00000000-0000-0000-0000-000000000040';
  const {app,calls,headers}=await setup(t,{state:{checkout_expires_at:Math.floor(Date.now()/1000)+1700}});
  const response=await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers,payload:{plano:'basico'}});
  assert.equal(response.statusCode,200);
  const renewal=calls.find(call=>call.action==='renew_checkout'),created=calls.find(call=>call.kind==='checkout');
  assert.equal(renewal.data.intent,oldIntent);assert.equal(renewal.data.reason,'uncreated');
  assert.ok(calls.findIndex(call=>call.kind==='sessions-list')<calls.indexOf(renewal));
  assert.ok(created.params.expires_at>=Math.floor(Date.now()/1000)+1800);
  assert.notEqual(created.key.idempotencyKey,`saniflow-checkout-${oldIntent}`);
});
test('lost Checkout persistence recovers its original session across Stripe pagination',async t=>{
  const sessions=[];
  const {app,calls,headers,states}=await setup(t,{sessions:params=>params.starting_after?
    {data:sessions,has_more:false}:{data:[{id:'cs_test_unrelated',customer:'cus_tenantA'}],has_more:true}});
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers,payload:{plano:'basico'}})).statusCode,200);
  const original=calls.find(call=>call.kind==='checkout');
  sessions.push({id:'cs_test_recovered',customer:'cus_tenantA',client_reference_id:organization,mode:'subscription',livemode:false,
    integration_identifier:original.params.integration_identifier,metadata:original.params.metadata,status:'open',url:'https://checkout.stripe.com/c/pay/recovered'});
  states.checkout_expires_at=Math.floor(Date.now()/1000)-1;
  const response=await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers,payload:{plano:'basico'}});
  assert.equal(response.statusCode,200);assert.match(response.json().url,/recovered$/);
  assert.equal(calls.filter(call=>call.kind==='checkout').length,1);
  assert.equal(calls.some(call=>call.action==='renew_checkout'),false);
  assert.equal(calls.filter(call=>call.kind==='sessions-list')[1].params.starting_after,'cs_test_unrelated');
  assert.equal(calls.filter(call=>call.action==='checkout').at(-1).data.intent,states.checkout_intent);
});
test('completed Checkout waits for webhook and terminal subscription allows a new intent',async t=>{
  for(const status of ['none','canceled']){
    const {app,calls,headers}=await setup(t,{state:{status,subscription_id:'sub_original',checkout_id:'cs_test_existing'},
      retrieveSession:{status:'complete',url:null,subscription:'sub_original'}});
    const response=await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers,payload:{plano:'basico'}});
    assert.equal(response.statusCode,status==='none'?409:200);
    if(status==='none')assert.equal(calls.some(call=>call.kind==='checkout'||call.action==='renew_checkout'),false);
    else{
      const renewal=calls.find(call=>call.action==='renew_checkout');
      assert.equal(renewal.data.reason,'terminal');assert.equal(renewal.data.subscription,'sub_original');
      assert.equal(renewal.data.checkout,'cs_test_existing');assert.equal(calls.filter(call=>call.kind==='checkout').length,1);
    }
  }
});
test('expired Stripe session permits recovery and wrong subscription cannot authorize completed recovery',async t=>{
  const expired=await setup(t,{state:{checkout_id:'cs_test_existing'},retrieveSession:{status:'expired',url:null}});
  assert.equal((await expired.app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers:expired.headers,payload:{plano:'basico'}})).statusCode,200);
  assert.equal(expired.calls.find(call=>call.action==='renew_checkout').data.reason,'expired');
  const mismatched=await setup(t,{state:{status:'canceled',subscription_id:'sub_original',checkout_id:'cs_test_existing'},
    retrieveSession:{status:'complete',subscription:'sub_other',url:null}});
  assert.equal((await mismatched.app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers:mismatched.headers,payload:{plano:'basico'}})).statusCode,409);
  assert.equal(mismatched.calls.some(call=>call.action==='renew_checkout'||call.kind==='checkout'),false);
});
test('partial, failed or foreign-customer reconciliation never rotates an uncertain intent',async t=>{
  for(const sessions of [()=>({data:[{id:'cs_test_page',customer:'cus_tenantA'}],has_more:true}),
    ()=>{throw new Error('Stripe unavailable');},[{id:'cs_test_foreign',customer:'cus_tenantB'}]]){
    const {app,calls,headers}=await setup(t,{state:{checkout_expires_at:1},sessions});
    const response=await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers,payload:{plano:'basico'}});
    assert.ok(response.statusCode>=500);
    assert.equal(calls.some(call=>call.action==='renew_checkout'||call.kind==='checkout'),false);
    assert.ok(calls.filter(call=>call.kind==='sessions-list').length<=10);
  }
});
test('expired old plan can recover into an allowed new plan even after removal from the catalog',async t=>{
  const {app,calls,headers}=await setup(t,{env:{STRIPE_PRICE_MAP:'{"novo":"price_new"}'},
    state:{checkout_plan:'removido',checkout_expires_at:1}});
  const response=await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers,payload:{plano:'novo'}});
  assert.equal(response.statusCode,200);
  assert.equal(calls.find(call=>call.action==='renew_checkout').data.plan,'novo');
  assert.equal(calls.find(call=>call.kind==='checkout').params.line_items[0].price,'price_new');
});
test('different plan never returns the old open session and only renews expired or terminal sessions',async t=>{
  for(const [sessionStatus,subscriptionStatus,expected] of [['open','none',409],['complete','none',409],
    ['expired','none',200],['complete','canceled',200]]){
    const {app,calls,headers}=await setup(t,{env:{STRIPE_PRICE_MAP:'{"novo":"price_new"}'},
      state:{checkout_plan:'removido',checkout_id:'cs_test_old',status:subscriptionStatus,subscription_id:'sub_old'},
      retrieveSession:{status:sessionStatus,subscription:'sub_old'}});
    const response=await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers,payload:{plano:'novo'}});
    assert.equal(response.statusCode,expected);
    if(expected===409){assert.equal(response.json().url,undefined);assert.equal(calls.some(call=>call.action==='renew_checkout'||call.kind==='checkout'),false);}
    else assert.equal(calls.find(call=>call.kind==='checkout').params.line_items[0].price,'price_new');
  }
});
test('active creation lease conflict preserves the old intent when another plan requests recovery',async t=>{
  const {app,calls,headers}=await setup(t,{env:{STRIPE_PRICE_MAP:'{"novo":"price_new"}'},
    state:{checkout_plan:'removido',checkout_expires_at:1},actionErrors:{renew_checkout:{code:'40001'}}});
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers,payload:{plano:'novo'}})).statusCode,409);
  assert.equal(calls.some(call=>call.kind==='checkout'),false);
});
test('colliding eight-letter hashes cannot identify another Checkout intent',async t=>{
  const intents=['00000000-0000-4000-8000-000000000394','00000000-0000-4000-8000-00000000226b'];
  const identifiers=[];
  for(const intent of intents){
    const sessions=[];
    const {app,calls,headers,states}=await setup(t,{state:{checkout_intent:intent},sessions});
    assert.equal((await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers,payload:{plano:'basico'}})).statusCode,200);
    const original=calls.find(call=>call.kind==='checkout').params;
    identifiers.push(original.integration_identifier);
    assert.ok(original.integration_identifier.includes(intent));assert.ok(original.integration_identifier.length<=200);
    assert.match(original.integration_identifier,/_fcdbffhe$/);
    assert.equal(original.metadata.saniflowCheckoutIntent,intent);
    sessions.push({id:'cs_test_wrong_intent',customer:'cus_tenantA',client_reference_id:organization,mode:'subscription',livemode:false,
      integration_identifier:original.integration_identifier,metadata:{saniflowCheckoutIntent:intents.find(value=>value!==intent)},
      status:'open',url:'https://checkout.stripe.com/c/pay/wrong'});
    states.checkout_expires_at=1;
    assert.equal((await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers,payload:{plano:'basico'}})).statusCode,503);
    assert.equal(calls.filter(call=>call.kind==='checkout').length,1);
    assert.equal(calls.some(call=>call.action==='renew_checkout'),false);
  }
  assert.notEqual(identifiers[0],identifiers[1]);
});
test('legacy lost ACK with fresh or expired TTL blocks open and completed sessions without changed idempotency replay',async t=>{
  for(const checkout_expires_at of [Math.floor(Date.now()/1000)+3600,1]){
    for(const status of ['open','complete','expired']){
      const intent='00000000-0000-4000-8000-000000000394';
      const legacy={id:'cs_test_pre210',customer:'cus_tenantA',client_reference_id:organization,mode:'subscription',livemode:false,
        integration_identifier:'saniflow_subscription_fcdbffhe',status,url:status==='open'?'https://checkout.stripe.com/c/pay/legacy':null,
        subscription:status==='complete'?'sub_pre210':null,metadata:{}};
      const {app,calls,headers,states}=await setup(t,{state:{checkout_intent:intent,checkout_expires_at},sessions:[legacy]});
      const before=JSON.stringify(states);
      const response=await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers,payload:{plano:'basico'}});
      assert.equal(response.statusCode,503);assert.match(response.json().message,/legado/);
      assert.equal(response.json().url,undefined);assert.equal(JSON.stringify(states),before);
      assert.equal(calls.some(call=>call.kind==='checkout'||['checkout_begin','checkout','renew_checkout'].includes(call.action)),false);
      assert.equal(calls.filter(call=>call.kind==='sessions-list').length,1);
    }
  }
});
test('legacy collision, multiple candidates and mixed modern pages fail closed without choosing a session',async t=>{
  const legacyBase={customer:'cus_tenantA',client_reference_id:organization,mode:'subscription',livemode:false,
    integration_identifier:'saniflow_subscription_fcdbffhe',metadata:{},status:'open',url:'https://checkout.stripe.com/c/pay/ambiguous'};
  const collisionIntent='00000000-0000-4000-8000-00000000226b';
  for(const sessions of [[{...legacyBase,id:'cs_test_collision'}],
    [{...legacyBase,id:'cs_test_a'},{...legacyBase,id:'cs_test_b'}],
    params=>params.starting_after?{data:[{...legacyBase,id:'cs_test_legacy_page2'}],has_more:false}:
      {data:[{...legacyBase,id:'cs_test_modern_page1',integration_identifier:`saniflow_subscription_${collisionIntent}_fcdbffhe`,
        metadata:{saniflowCheckoutIntent:collisionIntent}}],has_more:true}]){
    const {app,calls,headers,states}=await setup(t,{state:{checkout_intent:collisionIntent,checkout_expires_at:1},sessions});
    const before=JSON.stringify(states);
    const response=await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers,payload:{plano:'basico'}});
    assert.equal(response.statusCode,503);assert.equal(response.json().url,undefined);assert.equal(JSON.stringify(states),before);
    assert.equal(calls.some(call=>call.kind==='checkout'||['checkout','checkout_begin','renew_checkout'].includes(call.action)),false);
  }
});
test('legacy markers with different hashes or foreign scope cannot authorize an uncreated renewal',async t=>{
  for(const extra of [{integration_identifier:'saniflow_subscription_abcdefgh'},
    {customer:'cus_tenantB'},{client_reference_id:'00000000-0000-0000-0000-000000000020'},{mode:'payment'},{livemode:true}]){
    const legacy={id:'cs_test_legacy_other',customer:'cus_tenantA',client_reference_id:organization,mode:'subscription',livemode:false,
      integration_identifier:'saniflow_subscription_fcdbffhe',status:'complete',subscription:'sub_legacy',metadata:{},...extra};
    const {app,calls,headers}=await setup(t,{state:{checkout_expires_at:1},sessions:[legacy]});
    assert.equal((await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers,payload:{plano:'basico'}})).statusCode,503);
    assert.equal(calls.some(call=>call.kind==='checkout'||['checkout','checkout_begin','renew_checkout'].includes(call.action)),false);
  }
});
test('persisted legacy session ID remains authoritative and is reused without relying on its short hash',async t=>{
  const {app,calls,headers}=await setup(t,{state:{checkout_id:'cs_test_proven_pre210'},
    retrieveSession:{integration_identifier:'saniflow_subscription_fcdbffhe',metadata:{}}});
  const response=await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers,payload:{plano:'basico'}});
  assert.equal(response.statusCode,200);assert.match(response.json().url,/reused$/);
  assert.equal(calls.some(call=>call.kind==='sessions-list'||call.kind==='checkout'||call.action==='renew_checkout'),false);
});
test('expired creation lease without a visible session cannot prove uncreated or rotate a short-TTL intent',async t=>{
  for(const plan of ['basico','novo']){
    for(const active of [false,true]){
    const {app,calls,headers,states}=await setup(t,{env:{STRIPE_PRICE_MAP:'{"basico":"price_fixture","novo":"price_new"}'},
      state:{checkout_expires_at:1,checkout_creation_intent:'00000000-0000-0000-0000-000000000040',
        checkout_creation_until:new Date(Date.now()+(active?60000:-1000)).toISOString()}});
    const before=JSON.stringify(states);
    const response=await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers,payload:{plano:plan}});
    assert.equal(response.statusCode,active?409:503);assert.equal(response.json().url,undefined);
    assert.equal(JSON.stringify(states),before);
    assert.equal(calls.some(call=>call.kind==='checkout'||['checkout','checkout_begin','renew_checkout'].includes(call.action)),false);
    }
  }
});
test('started creation with valid TTL replays the same intent rather than rotating it',async t=>{
  const intent='00000000-0000-0000-0000-000000000040';
  const {app,calls,headers}=await setup(t,{state:{checkout_creation_intent:intent,
    checkout_creation_until:new Date(Date.now()-1000).toISOString()}});
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers,payload:{plano:'basico'}})).statusCode,200);
  assert.equal(calls.find(call=>call.kind==='checkout').key.idempotencyKey,`saniflow-checkout-${intent}`);
  assert.equal(calls.some(call=>call.action==='renew_checkout'),false);
});
test('a proven expired session permits recovery even after its creation acknowledgement was lost',async t=>{
  const intent='00000000-0000-4000-8000-000000000394';
  const {app,calls,headers}=await setup(t,{state:{checkout_intent:intent,checkout_expires_at:1,checkout_creation_intent:intent},
    renewedState:{checkout_creation_intent:null},sessions:[{id:'cs_test_proven_expired',customer:'cus_tenantA',client_reference_id:organization,
      mode:'subscription',livemode:false,integration_identifier:`saniflow_subscription_${intent}_fcdbffhe`,
      metadata:{saniflowCheckoutIntent:intent},status:'expired',url:null}]});
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers,payload:{plano:'basico'}})).statusCode,200);
  const renewal=calls.find(call=>call.action==='renew_checkout');
  assert.equal(renewal.data.reason,'expired');assert.equal(renewal.data.checkout,'cs_test_proven_expired');
  assert.equal(calls.filter(call=>call.kind==='checkout').length,1);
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
test('Customer Portal configuration is optional and comes only from server configuration',async t=>{
  for(const configuration of [undefined,'bpc_SandboxFixture']){
    const {app,calls,headers}=await setup(t,{env:{STRIPE_PORTAL_CONFIGURATION_ID:configuration}});
    assert.equal((await app.inject({method:'POST',url:'/v1/portal/assinatura/portal',headers,payload:{}})).statusCode,200);
    assert.equal(calls.find(call=>call.kind==='portal').params.configuration,configuration);
    const before=calls.filter(call=>call.kind==='portal').length;
    assert.equal((await app.inject({method:'POST',url:'/v1/portal/assinatura/portal',headers,payload:{configuration:'bpc_AttackerFixture'}})).statusCode,400);
    assert.equal(calls.filter(call=>call.kind==='portal').length,before);
  }
  assert.throws(()=>stripeConfiguration({...env,STRIPE_PORTAL_CONFIGURATION_ID:'sensitive-invalid-value'}),
    error=>!error.message.includes('sensitive-invalid-value'));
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
test('local CLI webhook version is explicit and cannot be enabled in production or live',()=>{
  assert.equal(stripeConfiguration(env).webhookApiVersion,STRIPE_API_VERSION);
  assert.equal(stripeConfiguration({...env,STRIPE_WEBHOOK_API_VERSION:STRIPE_LOCAL_WEBHOOK_API_VERSION}).webhookApiVersion,
    STRIPE_LOCAL_WEBHOOK_API_VERSION);
  for(const invalid of [{STRIPE_WEBHOOK_API_VERSION:'2020-01-01'},
    {STRIPE_WEBHOOK_API_VERSION:'sensitive-unsupported-version'},
    {STRIPE_WEBHOOK_API_VERSION:STRIPE_LOCAL_WEBHOOK_API_VERSION,NODE_ENV:'production'},
    {STRIPE_WEBHOOK_API_VERSION:STRIPE_LOCAL_WEBHOOK_API_VERSION,NODE_ENV:'production',STRIPE_SECRET_KEY:'rk_live_fixture'},
    {STRIPE_WEBHOOK_API_VERSION:STRIPE_LOCAL_WEBHOOK_API_VERSION,STRIPE_SECRET_KEY:'rk_live_fixture'}]){
    assert.throws(()=>stripeConfiguration({...env,...invalid}),error=>!error.message.includes('sensitive-unsupported-version'));
  }
});

test('Portal cancel_at at the canonical period boundary persists effective end-of-period cancellation',async t=>{
  const {app,calls}=await setup(t,{subscription:{cancel_at:1000,cancel_at_period_end:false,status:'active'}});
  const incoming=event(undefined,{data:{object:{id:'sub_fixture',customer:'cus_tenantA',
    cancel_at_period_end:false,cancel_at:null,status:'past_due'}}});
  assert.equal((await deliver(app,incoming)).statusCode,200);
  const stored=calls.find(call=>call.kind==='store'&&call.action==='event').data;
  assert.equal(stored.cancelAtPeriodEnd,true);
  assert.equal(stored.periodEnd,1000);
  assert.equal(stored.status,'active');
});

test('custom cancellation before or after the period and absent or malformed timestamps do not imply its boundary',async t=>{
  for(const cancel_at of [999,1001,null,undefined,0,-1,1000.5,'1000',true]){
    const {app,calls}=await setup(t,{subscription:{cancel_at,cancel_at_period_end:false}});
    assert.equal((await deliver(app,event())).statusCode,200);
    assert.equal(calls.find(call=>call.kind==='store'&&call.action==='event').data.cancelAtPeriodEnd,false,
      'custom cancel_at='+String(cancel_at));
  }
  const {app,calls}=await setup(t,{subscription:{cancel_at:1000,cancel_at_period_end:false,
    items:{data:[{price:{id:'price_fixture'},current_period_end:'1000'}]}}});
  assert.equal((await deliver(app,event())).statusCode,200);
  assert.equal(calls.find(call=>call.kind==='store'&&call.action==='event').data.cancelAtPeriodEnd,false);
});

test('explicit end-of-period flag remains supported and removing scheduled cancellation clears the effective flag',async t=>{
  const subscription={cancel_at_period_end:true,cancel_at:null};
  const {app,calls}=await setup(t,{subscription});
  assert.equal((await deliver(app,event(undefined,{id:'evt_CancelAtEnd'}))).statusCode,200);
  assert.equal(calls.find(call=>call.kind==='store'&&call.action==='event').data.cancelAtPeriodEnd,true);
  subscription.cancel_at_period_end=false;subscription.cancel_at=null;
  assert.equal((await deliver(app,event(undefined,{id:'evt_CancelRemoved'}))).statusCode,200);
  const stored=calls.filter(call=>call.kind==='store'&&call.action==='event').at(-1).data;
  assert.equal(stored.cancelAtPeriodEnd,false);
  assert.equal(stored.periodEnd,1000);assert.equal(stored.status,'active');
});
test('signed dahlia local events retrieve canonical subscription using the unchanged endive SDK contract',async t=>{
  const {app,calls}=await setup(t,{env:{STRIPE_WEBHOOK_API_VERSION:STRIPE_LOCAL_WEBHOOK_API_VERSION}});
  assert.equal(STRIPE_API_VERSION,'2026-09-30.endive');
  const oldEvent=event(undefined,{api_version:STRIPE_LOCAL_WEBHOOK_API_VERSION,
    data:{object:{id:'sub_fixture',customer:'cus_tenantA',status:'past_due'}}});
  assert.equal((await deliver(app,oldEvent)).statusCode,200);
  const stored=calls.find(call=>call.kind==='store'&&call.action==='event').data;
  assert.equal(stored.status,'active');assert.equal(stored.price,'price_fixture');
  assert.equal(calls.find(call=>call.kind==='subscription').id,'sub_fixture');
  const before=calls.length;
  for(const version of [STRIPE_API_VERSION,'2020-01-01',null]){
    assert.equal((await deliver(app,event(undefined,{api_version:version}))).statusCode,400);
  }
  assert.equal(calls.length,before);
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
