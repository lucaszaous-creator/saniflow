// Fastify + signed Stripe webhooks + PostgreSQL permissions/persistence real.
// Stripe HTTP and the session verifier are fixtures; never calls the Stripe API.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import Fastify from 'fastify';
import Stripe from 'stripe';
import pg from 'pg';
import { registerStripe,STRIPE_API_VERSION } from '../src/stripe-billing.js';

const uid=n=>{const h=BigInt(n).toString(16).padStart(32,'0');return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;};
const failure=statusCode=>Object.assign(new Error('Fixture access denied'),{statusCode});
const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};};

export async function runStripePostgresChecks({databaseUrl}){
  let url;
  try{url=new URL(databaseUrl);}catch{throw new Error('Execute pelo runner PostgreSQL localhost.');}
  if(!['postgres:','postgresql:'].includes(url.protocol)||!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.username!=='saniflow_test'||url.search||url.hash)
    throw new Error('Execute pelo runner PostgreSQL localhost.');
  const pool=new pg.Pool({connectionString:url.href,max:5,connectionTimeoutMillis:5000,statement_timeout:10000});
  const cases=[],calls=[],origin='http://localhost:4173',webhookSecret='whsec_localfixture';
  let app,hold,holdCheckout,holdPortal;
  const check=(name,condition)=>{cases.push({teste:name,passou:Boolean(condition)});assert.ok(condition,name);};
  async function asActor(number,fn){
    const client=await pool.connect();
    try{
      await client.query('BEGIN; SET LOCAL ROLE authenticated');
      await client.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[uid(number),JSON.stringify({sub:uid(number),session_id:uid(number+500000)})]);
      const result=await fn(client);await client.query('COMMIT');return result;
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }
  const expectSqlError=async(number,sql,values,code)=>{
    try{await asActor(number,client=>client.query(sql,values));return false;}catch(error){return error.code===code;}
  };
  try{
    // Only disposable fixtures initialized by ferramentas/testar-postgres-local.py.
    await pool.query("update public.organization_memberships set status='active' where user_id=$1",[uid(2)]);
    await pool.query('delete from app_private.billing_events where organization_id in ($1,$2)',[uid(10),uid(20)]);
    await pool.query('delete from app_private.billing_accounts where organization_id in ($1,$2)',[uid(10),uid(20)]);
    const password=randomBytes(24).toString('hex');
    // PostgreSQL ALTER ROLE cannot bind a password parameter. This value contains only generated hex.
    await pool.query(`alter role saniflow_billing_worker login password '${password}'`);
    const workerUrl=new URL(url);workerUrl.username='saniflow_billing_worker';workerUrl.password=password;
    const states=new Map([['sub_LocalA',{id:'sub_LocalA',customer:'cus_LocalA',status:'active'}],['sub_LocalB',{id:'sub_LocalB',customer:'cus_LocalB',status:'active'}]]);
    const periodEnd=Math.floor(Date.now()/1000)+86400;
    const signer=new Stripe('rk_test_fixture');
    const checkoutSessions=new Map(),checkoutRequests=new Map();
    const stripe={webhooks:signer.webhooks,
      prices:{retrieve:async id=>({id,active:true,type:'recurring',currency:'brl',livemode:false})},
      customers:{create:async params=>{calls.push({kind:'customer',params});return {id:params.metadata.saniflowOrganization===uid(10)?'cus_LocalA':'cus_LocalB'};}},
      checkout:{sessions:{create:async(params,options)=>{
        if(checkoutRequests.has(options.idempotencyKey))return checkoutRequests.get(options.idempotencyKey);
        if(holdCheckout){const gate=holdCheckout;holdCheckout=null;gate.entered.resolve();await gate.release.promise;}
        if(checkoutRequests.has(options.idempotencyKey))return checkoutRequests.get(options.idempotencyKey);
        calls.push({kind:'checkout',params,options});
        const session={id:`cs_test_Local${checkoutSessions.size+1}`,status:'open',url:`https://checkout.stripe.com/c/pay/fixture${checkoutSessions.size+1}`,
          customer:params.customer,client_reference_id:params.client_reference_id,mode:params.mode,livemode:false,
          integration_identifier:params.integration_identifier,metadata:params.metadata,expires_at:params.expires_at};
        checkoutSessions.set(session.id,session);checkoutRequests.set(options.idempotencyKey,session);return session;
      },retrieve:async id=>checkoutSessions.get(id),
      list:async params=>({data:[...checkoutSessions.values()].filter(session=>session.customer===params.customer),has_more:false})}},
      subscriptions:{retrieve:async id=>{
        calls.push({kind:'subscription',id});
        if(hold){const gate=hold;hold=null;gate.entered.resolve();await gate.release.promise;}
        const state=states.get(id);if(!state)throw new Error('Unknown fixture');
        return {...state,cancel_at_period_end:false,items:{data:[{price:{id:'price_fixture'},current_period_end:periodEnd}]}};
      }},
      invoices:{list:async params=>{calls.push({kind:'invoices',params});return {data:[{id:params.customer==='cus_LocalA'?'in_LocalA':'in_LocalB',status:'paid',total:100,currency:'brl',created:1,hosted_invoice_url:null,invoice_pdf:null,customer:params.customer,privateMarker:'must-not-leak'}]};}},
      billingPortal:{sessions:{create:async(params,options)=>{calls.push({kind:'portal',params,options});
        if(holdPortal){const gate=holdPortal;holdPortal=null;gate.entered.resolve();await gate.release.promise;}
        return {url:`https://billing.stripe.com/p/session/fixture${calls.filter(call=>call.kind==='portal').length}`};}}},
      charges:{retrieve:async()=>({customer:'cus_LocalA'})}
    };
    const env={NODE_ENV:'test',STRIPE_SECRET_KEY:'rk_test_fixture',STRIPE_WEBHOOK_SECRET:webhookSecret,
      STRIPE_DATABASE_URL:workerUrl.href,STRIPE_PRICE_MAP:'{"basico":"price_fixture","novo":"price_new"}',WEB_ORIGINS:origin,STRIPE_PORTAL_RETURN_URL:origin+'/portal/'};
    app=Fastify({logger:false,ajv:{customOptions:{removeAdditional:false}}});
    await registerStripe(app,{env,stripeClient:stripe,
      requireWebOrigin:request=>{if(request.headers.origin!==origin)throw failure(403);},
      requireCsrf:request=>{if(request.headers['x-csrf-token']!=='local-fixture')throw failure(403);},
      requireWebSession:async request=>{
        const number={'Bearer localA':1,'Bearer localB':4,'Bearer localClient':2,'Bearer localKitchen':3}[request.headers.authorization];
        if(!number)throw failure(401);
        const account=await asActor(number,async client=>(await client.query('select public.account_context() as value')).rows[0].value);
        return {account,supabase:{rpc:async(name,args)=>{
          if(name!=='billing_status')throw new Error('RPC outside fixture');
          try{return {data:await asActor(number,async client=>(await client.query('select public.billing_status($1::uuid) as value',[args.p_organization_id])).rows[0].value),error:null};}
          catch(error){return {data:null,error:{code:error.code}};}
        }}};
      }});
    await app.ready();
    const headers=actor=>({origin,authorization:`Bearer ${actor}`,'x-csrf-token':'local-fixture'});
    const checkout=(actor,plan='basico')=>app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers:headers(actor),payload:{plano:plan}});
    for(const actor of ['localClient','localKitchen']){
      const before=calls.length,response=await checkout(actor);
      check('Stripe/PG recusa cobrança para '+actor,response.statusCode===403&&calls.length===before);
    }
    const beforeUntrusted=(await pool.query('select to_jsonb(a) as state from app_private.billing_accounts a order by organization_id')).rows;
    const untrusted=await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers:{...headers('localA'),origin:'https://foreign.invalid'},payload:{plano:'basico'}});
    const afterUntrusted=(await pool.query('select to_jsonb(a) as state from app_private.billing_accounts a order by organization_id')).rows;
    check('Stripe/PG recusa Origin estrangeira antes de alterar banco',untrusted.statusCode===403&&JSON.stringify(afterUntrusted)===JSON.stringify(beforeUntrusted));
    const wrongCsrf=await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers:{...headers('localA'),'x-csrf-token':''},payload:{plano:'basico'}});
    check('Stripe/PG recusa CSRF ausente',wrongCsrf.statusCode===403);
    const forged=await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers:headers('localA'),payload:{plano:'basico',organization:uid(20)}});
    check('Stripe/PG rejeita organização arbitrária no corpo',forged.statusCode===400);
    check('Stripe/PG cria checkout para empresa A',(await checkout('localA')).statusCode===200);
    check('Stripe/PG reutiliza checkout e customer',(await checkout('localA')).statusCode===200&&calls.filter(call=>call.kind==='customer').length===1&&calls.filter(call=>call.kind==='checkout').length===1);
    check('Stripe/PG cria checkout separado para empresa B',(await checkout('localB')).statusCode===200&&calls.filter(call=>call.kind==='checkout').map(call=>call.params.customer).join(',')==='cus_LocalA,cus_LocalB');
    check('Stripe/PG JWT não executa worker nem lê tabela financeira',await expectSqlError(1,'select app_private.billing_worker($1,$2::jsonb)',['get',JSON.stringify({organization:uid(20)})],'42501')
      &&await expectSqlError(1,'select * from app_private.billing_accounts',[],'42501'));
    check('Stripe/PG status de outra empresa é negado',await expectSqlError(1,'select public.billing_status($1)',[uid(20)],'42501'));
    const event=(id,customer='cus_LocalA',subscription='sub_LocalA',created=100)=>({id,object:'event',api_version:STRIPE_API_VERSION,livemode:false,type:'customer.subscription.updated',created,
      data:{object:{id:subscription,customer,status:'past_due',metadata:{saniflowOrganization:uid(20)}}}});
    const deliver=async(value,tamper=false)=>{
      const payload=JSON.stringify(value),signature=signer.webhooks.generateTestHeaderString({payload,secret:webhookSecret});
      return app.inject({method:'POST',url:'/v1/stripe/webhook',headers:{'content-type':'application/json','stripe-signature':signature},payload:payload+(tamper?' ':'')});
    };
    check('Stripe/PG assinatura adulterada não cria evento',(await deliver(event('evt_BadSignature'),true)).statusCode===400&&(await pool.query('select count(*)::int as n from app_private.billing_events')).rows[0].n===0);
    const gate={entered:deferred(),release:deferred()};hold=gate;
    const first=deliver(event('evt_ConcurrentA'));
    let timeout;
    try{
      await Promise.race([gate.entered.promise,new Promise((_,reject)=>{timeout=setTimeout(()=>reject(new Error('Fixture timeout')),10000);})]);
      clearTimeout(timeout);
      const second=await deliver(event('evt_ConcurrentB'));
      // C3: o lease ocupado responde 409 com Retry-After (antes, 500 genérico), sem efeito e sem 200.
      check('Stripe/PG lease impede webhooks simultâneos do mesmo customer',second.statusCode===409&&Number(second.headers['retry-after'])>0
        &&calls.filter(call=>call.kind==='subscription').length===1
        &&(await pool.query("select count(*)::int as n from app_private.billing_events where event_id='evt_ConcurrentB'")).rows[0].n===0);
    }finally{clearTimeout(timeout);gate.release.resolve();}
    check('Stripe/PG primeiro webhook confirma estado canônico',(await first).statusCode===200);
    check('Stripe/PG assinatura ativa libera entitlement do membro correto',await asActor(2,async client=>(await client.query('select public.billing_entitled($1) as value',[uid(10)])).rows[0].value));
    const replayCount=calls.filter(call=>call.kind==='subscription').length;
    check('Stripe/PG replay é reconhecido sem nova leitura Stripe',(await deliver(event('evt_ConcurrentA'))).statusCode===200&&calls.filter(call=>call.kind==='subscription').length===replayCount);
    check('Stripe/PG webhook concorrente pode ser repetido após lease liberar',(await deliver(event('evt_ConcurrentB'))).statusCode===200);
    states.set('sub_LocalA',{id:'sub_LocalA',customer:'cus_LocalA',status:'past_due'});
    // Tolerância de 7 dias (20261105100000): o past_due mantém o entitlement até
    // 7 dias depois da recusa; no fim dela o entitlement cai.
    const entitledA=()=>asActor(2,async client=>(await client.query('select public.billing_entitled($1) as value',[uid(10)])).rows[0].value);
    check('Stripe/PG evento atrasado aplica estado atual e abre a tolerância',(await deliver(event('evt_LateA','cus_LocalA','sub_LocalA',90))).statusCode===200
      &&(await pool.query('select status,past_due_since from app_private.billing_accounts where customer_id=$1',['cus_LocalA'])).rows.every(row=>row.status==='past_due'&&Number(row.past_due_since)>0)
      &&await entitledA());
    await pool.query("update app_private.billing_accounts set past_due_since=floor(extract(epoch from now()-interval '7 days'))::bigint where customer_id='cus_LocalA'");
    check('Stripe/PG fim da tolerância revoga entitlement',!(await entitledA()));
    check('Stripe/PG entitlement em outra empresa é negado',await expectSqlError(2,'select public.billing_entitled($1)',[uid(20)],'42501'));
    check('Stripe/PG empresa B recebe estado independente',(await deliver(event('evt_LocalB','cus_LocalB','sub_LocalB'))).statusCode===200);
    const statusA=(await app.inject({url:'/v1/portal/assinatura',headers:headers('localA')})).json();
    const statusB=(await app.inject({url:'/v1/portal/assinatura',headers:headers('localB')})).json();
    check('Stripe/PG managers recebem apenas estado da própria assinatura',statusA.assinatura.status==='past_due'&&statusB.assinatura.status==='active'&&!JSON.stringify([statusA,statusB]).includes('cus_Local'));
    const invoiceA=(await app.inject({url:'/v1/portal/assinatura/faturas',headers:headers('localA')})).json();
    const invoiceB=(await app.inject({url:'/v1/portal/assinatura/faturas',headers:headers('localB')})).json();
    check('Stripe/PG faturas seguem customer persistido e ocultam dados privados',invoiceA.faturas.length===1&&invoiceA.faturas[0].id==='in_LocalA'&&invoiceB.faturas.length===1&&invoiceB.faturas[0].id==='in_LocalB'
      &&!JSON.stringify([invoiceA,invoiceB]).includes('must-not-leak'));
    const beforeUnknown=calls.filter(call=>call.kind==='subscription').length;
    check('Stripe/PG metadata não cria vínculo de customer desconhecido',(await deliver(event('evt_Unknown','cus_Unknown','sub_Unknown'))).statusCode===200&&calls.filter(call=>call.kind==='subscription').length===beforeUnknown);
    check('Stripe/PG subscription de outro customer é recusada',(await deliver(event('evt_WrongOwner','cus_LocalA','sub_LocalB'))).statusCode===400);
    const ledger=await pool.query('select organization_id,event_id from app_private.billing_events order by event_id');
    check('Stripe/PG histórico tem um efeito por evento aceito e nenhum efeito inválido',ledger.rows.length===4&&ledger.rows.filter(row=>row.organization_id===uid(20)).length===1
      &&ledger.rows.every(row=>['evt_ConcurrentA','evt_ConcurrentB','evt_LateA','evt_LocalB'].includes(row.event_id)));
    const workerPrivileges=await pool.query("select has_table_privilege('saniflow_billing_worker','app_private.billing_accounts','SELECT') as read,has_table_privilege('saniflow_billing_worker','app_private.billing_events','INSERT') as write");
    check('Stripe/PG conexão de worker permanece sem permissões de tabela',!workerPrivileges.rows[0].read&&!workerPrivileges.rows[0].write);
    const corePrivileges=await pool.query("select not has_function_privilege('saniflow_billing_worker','app_private.billing_worker_core(text,jsonb)','EXECUTE') and not has_function_privilege('authenticated','app_private.billing_worker_core(text,jsonb)','EXECUTE') as denied");
    check('Stripe/PG worker e JWT não contornam recuperação pelo core antigo',corePrivileges.rows[0].denied);

    // C3 com Promise.all: duas entregas do mesmo evento ao mesmo tempo. Nenhuma
    // resposta 500 nem efeito duplicado; a que encontra o lease recebe 409.
    const readsBeforeParallel=calls.filter(call=>call.kind==='subscription').length;
    const parallel=await Promise.all([deliver(event('evt_ParallelB','cus_LocalB','sub_LocalB')),deliver(event('evt_ParallelB','cus_LocalB','sub_LocalB'))]);
    const parallelLedger=(await pool.query("select count(*)::int as n from app_private.billing_events where event_id='evt_ParallelB'")).rows[0].n;
    check('Stripe/PG C3 o mesmo evento 2 vezes ao mesmo tempo: um efeito, nenhuma 500, lease ocupado vira 409 com Retry-After',
      parallel.some(response=>response.statusCode===200)&&parallel.every(response=>response.statusCode===200||(response.statusCode===409&&Number(response.headers['retry-after'])>0))
      &&parallelLedger===1&&calls.filter(call=>call.kind==='subscription').length===readsBeforeParallel+1);
    const afterParallel=await deliver(event('evt_ParallelB','cus_LocalB','sub_LocalB'));
    check('Stripe/PG C3 reenvio da Stripe depois do 409 é reconhecido sem novo efeito',afterParallel.statusCode===200
      &&(await pool.query("select count(*)::int as n from app_private.billing_events where event_id='evt_ParallelB'")).rows[0].n===1
      &&calls.filter(call=>call.kind==='subscription').length===readsBeforeParallel+1);

    // The preceding wrong-owner fixture leaves its failed delivery lease for
    // retry. Advance only that fixture lease before the independent recovery cases.
    await pool.query("update app_private.billing_accounts set status='none',subscription_id=null,checkout_id=null,checkout_intent=gen_random_uuid(),checkout_expires_at=extract(epoch from now())::bigint+1700,event_lease_until=now()-interval '1 second' where organization_id=$1",[uid(10)]);
    const uncreated=(await pool.query('select checkout_intent from app_private.billing_accounts where organization_id=$1',[uid(10)])).rows[0].checkout_intent;
    const beforeRecovery=calls.filter(call=>call.kind==='checkout').length;
    const concurrentRecovery=await Promise.all([checkout('localA'),checkout('localA')]);
    const recovered=(await pool.query('select * from app_private.billing_accounts where organization_id=$1',[uid(10)])).rows[0];
    check('Stripe/PG TTL curto recupera concorrentemente uma intenção e uma sessão',concurrentRecovery.every(response=>response.statusCode===200)
      &&concurrentRecovery[0].json().url===concurrentRecovery[1].json().url&&recovered.checkout_intent!==uncreated
      &&calls.filter(call=>call.kind==='checkout').length===beforeRecovery+1
      &&checkoutSessions.get(recovered.checkout_id).expires_at>=Math.floor(Date.now()/1000)+1800);
    const staleRecovery=(await pool.query('select app_private.billing_worker($1,$2::jsonb) as result',
      ['renew_checkout',JSON.stringify({organization:uid(10),plan:'basico',intent:uncreated,reason:'uncreated'})])).rows[0].result;
    check('Stripe/PG CAS obsoleto preserva intenção criada pelo concorrente',staleRecovery.checkout_intent===recovered.checkout_intent&&staleRecovery.checkout_id===recovered.checkout_id);

    await pool.query('update app_private.billing_accounts set checkout_id=null,checkout_expires_at=1 where organization_id=$1',[uid(10)]);
    const persistedBefore=calls.filter(call=>call.kind==='checkout').length;
    const reconciled=await checkout('localA');
    const reconciledState=(await pool.query('select checkout_intent,checkout_id from app_private.billing_accounts where organization_id=$1',[uid(10)])).rows[0];
    check('Stripe/PG reserva expirada sem ACK recupera sessão original sem novo efeito',reconciled.statusCode===200
      &&reconciledState.checkout_intent===recovered.checkout_intent&&reconciledState.checkout_id===recovered.checkout_id
      &&calls.filter(call=>call.kind==='checkout').length===persistedBefore);
    const completed=checkoutSessions.get(recovered.checkout_id);completed.status='complete';completed.url=null;completed.subscription='sub_LocalA';
    check('Stripe/PG Checkout concluído aguarda webhook sem criar segunda assinatura',(await checkout('localA')).statusCode===409
      &&calls.filter(call=>call.kind==='checkout').length===persistedBefore);

    states.set('sub_LocalA',{id:'sub_LocalA',customer:'cus_LocalA',status:'active'});
    check('Stripe/PG lifecycle ativa assinatura do Checkout recuperado',(await deliver(event('evt_RecoveryActivated'))).statusCode===200);
    states.set('sub_LocalA',{id:'sub_LocalA',customer:'cus_LocalA',status:'canceled'});
    check('Stripe/PG cancelamento confirmado limpa somente Checkout anterior',(await deliver(event('evt_RecoveryCanceled'))).statusCode===200
      &&(await pool.query('select checkout_intent is null and checkout_id is null as cleared from app_private.billing_accounts where organization_id=$1',[uid(10)])).rows[0].cleared);
    const resubscribed=await checkout('localA');
    const newPending=(await pool.query('select checkout_intent,checkout_id from app_private.billing_accounts where organization_id=$1',[uid(10)])).rows[0];
    check('Stripe/PG assinatura cancelada pode abrir novo Checkout antes da hora antiga',resubscribed.statusCode===200
      &&newPending.checkout_intent!==recovered.checkout_intent&&newPending.checkout_id!==recovered.checkout_id);
    check('Stripe/PG replay e novo evento terminal não apagam Checkout pendente',(await deliver(event('evt_RecoveryCanceled'))).statusCode===200
      &&(await deliver(event('evt_RecoveryTerminalRepeat'))).statusCode===200
      &&(await pool.query('select checkout_intent=$2::uuid and checkout_id=$3 as preserved from app_private.billing_accounts where organization_id=$1',
        [uid(10),newPending.checkout_intent,newPending.checkout_id])).rows[0].preserved);

    const legacyB=(await pool.query('select * from app_private.billing_accounts where organization_id=$1',[uid(20)])).rows[0];
    const sessionB=checkoutSessions.get(legacyB.checkout_id);sessionB.status='complete';sessionB.url=null;sessionB.subscription='sub_LocalB';
    await pool.query("update app_private.billing_accounts set status='canceled' where organization_id=$1",[uid(20)]);
    const oldTerminal=await checkout('localB');
    check('Stripe/PG Checkout histórico completed com assinatura canceled é reconciliado explicitamente',oldTerminal.statusCode===200
      &&(await pool.query('select checkout_intent<>$2::uuid and checkout_id<>$3 as renewed from app_private.billing_accounts where organization_id=$1',
        [uid(20),legacyB.checkout_intent,legacyB.checkout_id])).rows[0].renewed);

    await pool.query("update app_private.billing_accounts set checkout_plan='removido' where organization_id=$1",[uid(10)]);
    const oldPlan=(await pool.query('select * from app_private.billing_accounts where organization_id=$1',[uid(10)])).rows[0];
    const beforePlanChange=calls.filter(call=>call.kind==='checkout').length;
    const wrongOpen=await checkout('localA','novo');
    check('Stripe/PG pedido de outro plano não recebe URL de Checkout aberto antigo',wrongOpen.statusCode===409&&!wrongOpen.json().url
      &&calls.filter(call=>call.kind==='checkout').length===beforePlanChange);
    checkoutSessions.get(oldPlan.checkout_id).status='expired';checkoutSessions.get(oldPlan.checkout_id).url=null;
    const changedPlan=await Promise.all([checkout('localA','novo'),checkout('localA','novo')]);
    const changedState=(await pool.query('select * from app_private.billing_accounts where organization_id=$1',[uid(10)])).rows[0];
    check('Stripe/PG plano removido com sessão expirada recupera novo plano uma vez',changedPlan.every(response=>response.statusCode===200)
      &&changedPlan[0].json().url===changedPlan[1].json().url&&changedState.checkout_plan==='novo'
      &&changedState.checkout_intent!==oldPlan.checkout_intent&&calls.filter(call=>call.kind==='checkout').length===beforePlanChange+1
      &&calls.filter(call=>call.kind==='checkout').at(-1).params.line_items[0].price==='price_new');
    await pool.query("update app_private.billing_accounts set checkout_plan='removido',checkout_id=null,checkout_intent=gen_random_uuid(),checkout_expires_at=1 where organization_id=$1",[uid(10)]);
    check('Stripe/PG intenção não criada do plano fora da allowlist recupera novo plano',(await checkout('localA','novo')).statusCode===200
      &&(await pool.query("select checkout_plan='novo' as recovered from app_private.billing_accounts where organization_id=$1",[uid(10)])).rows[0].recovered);

    await pool.query("update app_private.billing_accounts set checkout_plan='basico',checkout_id=null,checkout_intent=gen_random_uuid(),checkout_expires_at=extract(epoch from now())::bigint+1950 where organization_id=$1",[uid(10)]);
    const crossing=(await pool.query('select checkout_intent from app_private.billing_accounts where organization_id=$1',[uid(10)])).rows[0].checkout_intent;
    const creationGate={entered:deferred(),release:deferred()};holdCheckout=creationGate;
    const creating=checkout('localA');let creationTimeout;
    try{
      await Promise.race([creationGate.entered.promise,new Promise((_,reject)=>{creationTimeout=setTimeout(()=>reject(new Error('Fixture creation timeout')),10000);})]);
      clearTimeout(creationTimeout);
      await pool.query('update app_private.billing_accounts set checkout_expires_at=extract(epoch from now())::bigint+1899 where organization_id=$1',[uid(10)]);
      const crossingRequest=await checkout('localA','novo');
      check('Stripe/PG lease de criação impede rotação ao atravessar corte de TTL',crossingRequest.statusCode===409
        &&(await pool.query('select checkout_intent=$2::uuid and checkout_creation_intent=$2::uuid and checkout_creation_until>now() as preserved from app_private.billing_accounts where organization_id=$1',
          [uid(10),crossing])).rows[0].preserved);
    }finally{clearTimeout(creationTimeout);creationGate.release.resolve();}
    check('Stripe/PG criação anterior termina com identidade exata e limpa lease',(await creating).statusCode===200
      &&(await pool.query('select checkout_intent=$2::uuid and checkout_creation_until is null as persisted from app_private.billing_accounts where organization_id=$1',
        [uid(10),crossing])).rows[0].persisted
      &&calls.filter(call=>call.kind==='checkout').at(-1).params.metadata.saniflowCheckoutIntent===crossing);

    const collisionA='00000000-0000-4000-8000-000000000394',collisionB='00000000-0000-4000-8000-00000000226b';
    await pool.query("update app_private.billing_accounts set checkout_plan='basico',checkout_id=null,checkout_intent=$2,checkout_expires_at=extract(epoch from now())::bigint+3600 where organization_id=$1",[uid(10),collisionA]);
    check('Stripe/PG prepara sessão da primeira UUID com hash curto colidente',(await checkout('localA')).statusCode===200);
    const collisionState=(await pool.query('select checkout_id from app_private.billing_accounts where organization_id=$1',[uid(10)])).rows[0];
    const collisionSession=checkoutSessions.get(collisionState.checkout_id);
    check('Stripe/PG identifier remoto inclui UUID inteira além do sufixo curto',collisionSession.integration_identifier.includes(collisionA)
      &&collisionSession.integration_identifier.endsWith('_fcdbffhe')&&collisionSession.metadata.saniflowCheckoutIntent===collisionA);
    await pool.query('update app_private.billing_accounts set checkout_id=null,checkout_intent=$2,checkout_expires_at=1 where organization_id=$1',[uid(10),collisionB]);
    collisionSession.integration_identifier=collisionSession.integration_identifier.replace(collisionA,collisionB);
    const beforeCollision=calls.filter(call=>call.kind==='checkout').length;
    check('Stripe/PG metadata de outra intenção bloqueia recuperação mesmo com identifier correspondente',(await checkout('localA')).statusCode===503
      &&calls.filter(call=>call.kind==='checkout').length===beforeCollision
      &&(await pool.query('select checkout_intent=$2::uuid and checkout_id is null as preserved from app_private.billing_accounts where organization_id=$1',[uid(10),collisionB])).rows[0].preserved);

    // Real worker state must remain untouched when a pre210 session cannot
    // establish intent identity. Remove only this fixture's prior A sessions.
    for(const [id,session] of checkoutSessions)if(session.customer==='cus_LocalA')checkoutSessions.delete(id);
    const baseline={id:'cs_test_Pre210',customer:'cus_LocalA',client_reference_id:uid(10),mode:'subscription',livemode:false,
      integration_identifier:'saniflow_subscription_fcdbffhe',metadata:{}};
    for(const ttl of [1,Math.floor(Date.now()/1000)+3600]){
      for(const status of ['open','complete','expired']){
        checkoutSessions.set(baseline.id,{...baseline,status,url:status==='open'?'https://checkout.stripe.com/c/pay/pre210':null,
          subscription:status==='complete'?'sub_LocalA':null});
        await pool.query('update app_private.billing_accounts set checkout_intent=$2,checkout_id=null,checkout_expires_at=$3 where organization_id=$1',[uid(10),collisionB,ttl]);
        const beforeLegacy=JSON.stringify((await pool.query('select * from app_private.billing_accounts where organization_id=$1',[uid(10)])).rows[0]);
        const creationCount=calls.filter(call=>call.kind==='checkout').length;
        const response=await checkout('localA');
        check(`Stripe/PG legado ${status} TTL ${ttl===1?'curto':'fresco'} permanece bloqueado sem bind, rotação ou replay alterado`,response.statusCode===503&&!response.json().url
          &&calls.filter(call=>call.kind==='checkout').length===creationCount
          &&JSON.stringify((await pool.query('select * from app_private.billing_accounts where organization_id=$1',[uid(10)])).rows[0])===beforeLegacy);
      }
    }
    checkoutSessions.set('cs_test_Pre210Collision',{...baseline,id:'cs_test_Pre210Collision',status:'open',url:'https://checkout.stripe.com/c/pay/collision'});
    const ambiguousState=JSON.stringify((await pool.query('select * from app_private.billing_accounts where organization_id=$1',[uid(10)])).rows[0]);
    check('Stripe/PG duas sessões com hash legado colidente não permitem escolher intenção',(await checkout('localA')).statusCode===503
      &&JSON.stringify((await pool.query('select * from app_private.billing_accounts where organization_id=$1',[uid(10)])).rows[0])===ambiguousState);
    checkoutSessions.delete(baseline.id);checkoutSessions.delete('cs_test_Pre210Collision');

    // Simulate a process frozen past its 60s lease and provider outcome hidden
    // from list. These administrative time changes affect fixtures only.
    await pool.query("update app_private.billing_accounts set checkout_plan='basico',checkout_id=null,checkout_intent=gen_random_uuid(),checkout_expires_at=extract(epoch from now())::bigint+3600,checkout_creation_intent=null,checkout_creation_until=null where organization_id=$1",[uid(10)]);
    const delayedIntent=(await pool.query('select checkout_intent from app_private.billing_accounts where organization_id=$1',[uid(10)])).rows[0].checkout_intent;
    const delayedGate={entered:deferred(),release:deferred()};holdCheckout=delayedGate;
    const delayedCreation=checkout('localA');let delayedTimeout;
    let beforeDelayedAck;
    try{
      await Promise.race([delayedGate.entered.promise,new Promise((_,reject)=>{delayedTimeout=setTimeout(()=>reject(new Error('Fixture delayed ACK timeout')),10000);})]);
      clearTimeout(delayedTimeout);
      await pool.query("update app_private.billing_accounts set checkout_expires_at=extract(epoch from now())::bigint+1700,checkout_creation_until=now()-interval '1 second' where organization_id=$1",[uid(10)]);
      const beforeBlocked=JSON.stringify((await pool.query('select * from app_private.billing_accounts where organization_id=$1',[uid(10)])).rows[0]);
      check('Stripe/PG lease expirada e lookup vazio não autorizam nova intenção com create iniciado',(await checkout('localA','novo')).statusCode===503
        &&JSON.stringify((await pool.query('select * from app_private.billing_accounts where organization_id=$1',[uid(10)])).rows[0])===beforeBlocked);
      // A trusted operator can still rotate directly; its remote reconciliation
      // is outside this test. Verify stale ACK cannot overwrite that decision.
      const rotated=(await pool.query('select app_private.billing_worker($1,$2::jsonb) as result',
        ['renew_checkout',JSON.stringify({organization:uid(10),plan:'novo',intent:delayedIntent,reason:'uncreated'})])).rows[0].result;
      check('Stripe/PG rotação administrativa de fixture após lease usa nova UUID',rotated.checkout_intent!==delayedIntent);
      beforeDelayedAck=JSON.stringify((await pool.query('select * from app_private.billing_accounts where organization_id=$1',[uid(10)])).rows[0]);
    }finally{clearTimeout(delayedTimeout);delayedGate.release.resolve();}
    check('Stripe/PG ACK antigo após rotação administrativa falha CAS sem substituir a nova intenção',(await delayedCreation).statusCode===409
      &&JSON.stringify((await pool.query('select * from app_private.billing_accounts where organization_id=$1',[uid(10)])).rows[0])===beforeDelayedAck);

    // Teste 4: Idempotency-Key no checkout e no portal de cobrança.
    const keyed=(actor,key,path,payload)=>app.inject({method:'POST',url:path,headers:{...headers(actor),'idempotency-key':key},payload});
    const keyRows=async(org,route,key)=>(await pool.query('select request_hash,response from app_private.idempotency_keys where organization_id=$1 and route=$2 and idempotency_key=$3',[org,route,key])).rows;
    const checkoutKey='3f1c5b8e-9a2d-4c1e-8f3a-6b7d9e0a1c2b';
    const checkoutsBeforeKey=calls.filter(call=>call.kind==='checkout').length;
    const keyedPair=await Promise.all([0,1].map(()=>keyed('localB',checkoutKey,'/v1/portal/assinatura/checkout',{plano:'basico'})));
    const checkoutRows=await keyRows(uid(20),'checkout',checkoutKey);
    check('Stripe/PG Idempotency-Key: checkout 2 vezes ao mesmo tempo com a mesma chave dá uma sessão e a mesma resposta',
      keyedPair.every(response=>response.statusCode===200)&&keyedPair[0].json().url&&keyedPair[0].json().url===keyedPair[1].json().url
      &&calls.filter(call=>call.kind==='checkout').length<=checkoutsBeforeKey+1&&checkoutRows.length===1&&checkoutRows[0].response?.url===keyedPair[0].json().url);
    const sessionsBeforeReplay=calls.length;
    const keyedReplay=await keyed('localB',checkoutKey,'/v1/portal/assinatura/checkout',{plano:'basico'});
    check('Stripe/PG Idempotency-Key: repetição devolve a resposta guardada sem chamar a Stripe',keyedReplay.statusCode===200
      &&keyedReplay.json().url===keyedPair[0].json().url&&calls.length===sessionsBeforeReplay);
    const keyedOtherPlan=await keyed('localB',checkoutKey,'/v1/portal/assinatura/checkout',{plano:'novo'});
    check('Stripe/PG Idempotency-Key: mesma chave com outro plano dá 422 sem efeito',keyedOtherPlan.statusCode===422&&calls.length===sessionsBeforeReplay
      &&(await keyRows(uid(20),'checkout',checkoutKey)).length===1);
    const keyedForeign=await keyed('localA',checkoutKey,'/v1/portal/assinatura/checkout',{plano:'basico'});
    check('Stripe/PG Idempotency-Key: a chave de uma empresa não devolve a resposta de outra',keyedForeign.json().url!==keyedPair[0].json().url);
    const keyedInvalid=await keyed('localB','not-a-uuid','/v1/portal/assinatura/checkout',{plano:'basico'});
    const keyedV1=await keyed('localB','3f1c5b8e-9a2d-1c1e-8f3a-6b7d9e0a1c2b','/v1/portal/assinatura/checkout',{plano:'basico'});
    check('Stripe/PG Idempotency-Key fora do formato UUID v4 é recusada',keyedInvalid.statusCode===400&&keyedV1.statusCode===400);
    const portalKey='7a8b9c0d-1e2f-4a3b-9c4d-5e6f7a8b9c0d';
    const portalsBefore=calls.filter(call=>call.kind==='portal').length;
    const portalGate={entered:deferred(),release:deferred()};holdPortal=portalGate;
    const firstPortal=keyed('localA',portalKey,'/v1/portal/assinatura/portal',{});let portalTimeout;
    let secondPortal;
    try{
      await Promise.race([portalGate.entered.promise,new Promise((_,reject)=>{portalTimeout=setTimeout(()=>reject(new Error('Fixture portal timeout')),10000);})]);
      clearTimeout(portalTimeout);
      secondPortal=keyed('localA',portalKey,'/v1/portal/assinatura/portal',{});
      await new Promise(resolve=>setTimeout(resolve,400));
    }finally{clearTimeout(portalTimeout);portalGate.release.resolve();}
    const portalPair=await Promise.all([firstPortal,secondPortal]);
    const portalCalls=calls.filter(call=>call.kind==='portal');
    check('Stripe/PG Idempotency-Key: portal de cobrança 2 vezes ao mesmo tempo dá uma sessão Stripe e a mesma resposta',
      portalPair.every(response=>response.statusCode===200)&&portalPair[0].json().url===portalPair[1].json().url
      &&portalCalls.length===portalsBefore+1&&(await keyRows(uid(10),'portal',portalKey))[0]?.response?.url===portalPair[0].json().url);
    check('Stripe/PG Idempotency-Key vai à Stripe como idempotencyKey do portal de cobrança, presa à organização',
      portalCalls.at(-1).options?.idempotencyKey===`saniflow-portal-${uid(10)}-${portalKey}`);
    const portalReplay=await keyed('localA',portalKey,'/v1/portal/assinatura/portal',{});
    check('Stripe/PG Idempotency-Key: repetição do portal devolve a mesma resposta sem nova sessão',portalReplay.statusCode===200
      &&portalReplay.json().url===portalPair[0].json().url&&calls.filter(call=>call.kind==='portal').length===portalsBefore+1);
    const noKey=await app.inject({method:'POST',url:'/v1/portal/assinatura/portal',headers:headers('localA'),payload:{}});
    check('Stripe/PG sem Idempotency-Key o portal continua respondendo como antes',noKey.statusCode===200&&calls.filter(call=>call.kind==='portal').at(-1).options===undefined);
    await pool.query("update app_private.idempotency_keys set created_at=now()-interval '25 hours' where organization_id=$1 and route='portal' and idempotency_key=$2",[uid(10),portalKey]);
    const expiredKey=await keyed('localA',portalKey,'/v1/portal/assinatura/portal',{});
    const expiredRows=await keyRows(uid(10),'portal',portalKey);
    check('Stripe/PG Idempotency-Key vence depois de 24 h e é limpa',expiredKey.statusCode===200&&calls.filter(call=>call.kind==='portal').length===portalsBefore+3
      &&expiredRows.length===1&&expiredRows[0].response.url===expiredKey.json().url);
    const keyPrivileges=await pool.query("select not has_table_privilege('saniflow_billing_worker','app_private.idempotency_keys','SELECT') and not has_table_privilege('authenticated','app_private.idempotency_keys','SELECT') and not has_function_privilege('saniflow_billing_worker','app_private.billing_core_antes_idempotency_key(text,jsonb)','EXECUTE') as denied");
    check('Stripe/PG tabela de Idempotency-Key fica fora do alcance do worker e do JWT',keyPrivileges.rows[0].denied);
  }catch(error){
    if(!cases.some(row=>!row.passou))cases.push({teste:'Stripe HTTP com PostgreSQL real',passou:false,codigo:error.code||error.name});
  }finally{
    hold?.release.resolve();holdCheckout?.release.resolve();holdPortal?.release.resolve();await app?.close();await pool.end();
  }
  return cases;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const cases=await runStripePostgresChecks({databaseUrl:process.env.SANIFLOW_TEST_DATABASE_URL});
  if(process.env.SANIFLOW_TEST_OUTPUT)await writeFile(process.env.SANIFLOW_TEST_OUTPUT,JSON.stringify({escopo:'Fastify, assinatura webhook e PostgreSQL reais; Auth e Stripe HTTP são fixtures',casos:cases,passou:cases.every(row=>row.passou)},null,2));
  console.log(JSON.stringify({casos:cases.length,falhas:cases.filter(row=>!row.passou)}));
  if(cases.some(row=>!row.passou))process.exitCode=1;
}
