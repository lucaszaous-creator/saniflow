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
  let app,hold;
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
    const stripe={webhooks:signer.webhooks,
      prices:{retrieve:async id=>({id,active:true,type:'recurring',currency:'brl',livemode:false})},
      customers:{create:async params=>{calls.push({kind:'customer',params});return {id:params.metadata.saniflowOrganization===uid(10)?'cus_LocalA':'cus_LocalB'};}},
      checkout:{sessions:{create:async(params,options)=>{calls.push({kind:'checkout',params,options});return {id:params.customer==='cus_LocalA'?'cs_test_LocalA':'cs_test_LocalB',status:'open',url:'https://checkout.stripe.com/c/pay/fixture'};},
        retrieve:async()=>({status:'open',url:'https://checkout.stripe.com/c/pay/fixture'})}},
      subscriptions:{retrieve:async id=>{
        calls.push({kind:'subscription',id});
        if(hold){const gate=hold;hold=null;gate.entered.resolve();await gate.release.promise;}
        const state=states.get(id);if(!state)throw new Error('Unknown fixture');
        return {...state,cancel_at_period_end:false,items:{data:[{price:{id:'price_fixture'},current_period_end:periodEnd}]}};
      }},
      invoices:{list:async params=>{calls.push({kind:'invoices',params});return {data:[{id:params.customer==='cus_LocalA'?'in_LocalA':'in_LocalB',status:'paid',total:100,currency:'brl',created:1,hosted_invoice_url:null,invoice_pdf:null,customer:params.customer,privateMarker:'must-not-leak'}]};}},
      billingPortal:{sessions:{create:async params=>{calls.push({kind:'portal',params});return {url:'https://billing.stripe.com/p/session/fixture'};}}},
      charges:{retrieve:async()=>({customer:'cus_LocalA'})}
    };
    const env={NODE_ENV:'test',STRIPE_SECRET_KEY:'rk_test_fixture',STRIPE_WEBHOOK_SECRET:webhookSecret,
      STRIPE_DATABASE_URL:workerUrl.href,STRIPE_PRICE_MAP:'{"basico":"price_fixture"}',WEB_ORIGINS:origin,STRIPE_PORTAL_RETURN_URL:origin+'/portal/'};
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
    const checkout=actor=>app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers:headers(actor),payload:{plano:'basico'}});
    for(const actor of ['localClient','localKitchen']){
      const before=calls.length,response=await checkout(actor);
      check('Stripe/PG recusa cobrança para '+actor,response.statusCode===403&&calls.length===before);
    }
    const untrusted=await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers:{...headers('localA'),origin:'https://foreign.invalid'},payload:{plano:'basico'}});
    check('Stripe/PG recusa Origin estrangeira antes de alterar banco',untrusted.statusCode===403&&(await pool.query('select count(*)::int as n from app_private.billing_accounts')).rows[0].n===0);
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
      check('Stripe/PG lease impede webhooks simultâneos do mesmo customer',second.statusCode===500&&calls.filter(call=>call.kind==='subscription').length===1);
    }finally{clearTimeout(timeout);gate.release.resolve();}
    check('Stripe/PG primeiro webhook confirma estado canônico',(await first).statusCode===200);
    check('Stripe/PG assinatura ativa libera entitlement do membro correto',await asActor(2,async client=>(await client.query('select public.billing_entitled($1) as value',[uid(10)])).rows[0].value));
    const replayCount=calls.filter(call=>call.kind==='subscription').length;
    check('Stripe/PG replay é reconhecido sem nova leitura Stripe',(await deliver(event('evt_ConcurrentA'))).statusCode===200&&calls.filter(call=>call.kind==='subscription').length===replayCount);
    check('Stripe/PG webhook concorrente pode ser repetido após lease liberar',(await deliver(event('evt_ConcurrentB'))).statusCode===200);
    states.set('sub_LocalA',{id:'sub_LocalA',customer:'cus_LocalA',status:'past_due'});
    check('Stripe/PG evento atrasado aplica estado atual e revoga entitlement',(await deliver(event('evt_LateA','cus_LocalA','sub_LocalA',90))).statusCode===200
      &&!(await asActor(2,async client=>(await client.query('select public.billing_entitled($1) as value',[uid(10)])).rows[0].value)));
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
  }catch(error){
    if(!cases.some(row=>!row.passou))cases.push({teste:'Stripe HTTP com PostgreSQL real',passou:false,codigo:error.code||error.name});
  }finally{
    hold?.release.resolve();await app?.close();await pool.end();
  }
  return cases;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const cases=await runStripePostgresChecks({databaseUrl:process.env.SANIFLOW_TEST_DATABASE_URL});
  if(process.env.SANIFLOW_TEST_OUTPUT)await writeFile(process.env.SANIFLOW_TEST_OUTPUT,JSON.stringify({escopo:'Fastify, assinatura webhook e PostgreSQL reais; Auth e Stripe HTTP são fixtures',casos:cases,passou:cases.every(row=>row.passou)},null,2));
  console.log(JSON.stringify({casos:cases.length,falhas:cases.filter(row=>!row.passou)}));
  if(cases.some(row=>!row.passou))process.exitCode=1;
}
