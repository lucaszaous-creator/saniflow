// REAL sandbox Billing lifecycle through Test Clock; never a Checkout UI proof.
// Auth/CSRF/session claims and tenant bootstrap are disposable local fixtures.
// Execute through ferramentas/testar-postgres-local.py --api-hook-sem-carga.
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import pg from 'pg';
import Stripe from 'stripe';
import {registerStripe,STRIPE_API_VERSION,STRIPE_LOCAL_WEBHOOK_API_VERSION,STRIPE_EVENTS,
  stripeConfiguration,postgresBillingStore} from '../src/stripe-billing.js';
import {postgresStripeReadiness} from '../src/stripe-readiness.js';

const root=path.resolve(import.meta.dirname,'../..');
const sandbox='acct_1UMSkLIzACTVaOFb',priceId='price_1UMbDLIzACTVaOFbvI2eCuPN';
const runId=randomUUID(),orgA=randomUUID(),orgB=randomUUID(),origin='http://localhost:4173';
const uid=n=>{const h=BigInt(n).toString(16).padStart(32,'0');return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;};
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const cases=[],received=[],observations=[],cleanup=[],retryQueue=[],redeliveries=[];
const ownCustomers=new Set();
let phase='inicializacao',cli,app,pool,bootstrapStore,listener,stripe,env,clockId,customerA,customerB,subscriptionId,lastAcceptedOriginal;
const check=(teste,condition)=>{cases.push({teste,passou:Boolean(condition)});assert.ok(condition,teste);};
const safeCode=error=>/^[a-zA-Z0-9_]{1,60}$/.test(error?.code||'')?error.code:'falha_'+phase;
const safeError=code=>Object.assign(new Error('Operação de homologação não concluída'),{code});
const cliEnv={...process.env};delete cliEnv.STRIPE_API_KEY;delete cliEnv.STRIPE_SECRET_KEY;

async function cliJson(args){
  return new Promise((resolve,reject)=>{
    const child=spawn(cli,args,{cwd:root,env:cliEnv,windowsHide:true,stdio:['ignore','pipe','pipe']});
    let out='',done=false;
    const finish=(error,result)=>{if(done)return;done=true;clearTimeout(deadline);error?reject(error):resolve(result);};
    const deadline=setTimeout(()=>{child.kill();finish(safeError('cli_timeout'));},45000);
    child.stdout.on('data',chunk=>{out+=chunk;if(out.length>2000000){child.kill();finish(safeError('cli_output_limit'));}});
    child.stderr.on('data',()=>{});
    child.on('error',()=>finish(safeError('cli_unavailable')));
    child.on('close',code=>{
      try{
        const result=JSON.parse(out.replace(/\x1b\[[0-9;]*m/g,''));
        if(code||result.error){
          const failure=safeError('cli_provider_error');
          if(/^[a-zA-Z0-9_]{1,60}$/.test(result.error?.code||''))failure.code=result.error.code;
          finish(failure);
        }else finish(null,result);
      }catch{finish(safeError('cli_invalid_json'));}
    });
  });
}
async function guardCli(){
  const identity=await cliJson(['whoami','--format','json']);
  assert.equal(identity.account_id,sandbox);assert.equal(identity.mode,'test');
}
async function adminPost(endpoint,params={},label=phase){
  await guardCli();
  const args=['post',endpoint,'--stripe-version',STRIPE_API_VERSION,'--confirm',
    '--idempotency',`saniflow-clock-${runId}-${label}`];
  for(const [key,value] of Object.entries(params))args.push('-d',`${key}=${value}`);
  const result=await cliJson(args);
  assert.notEqual(result.livemode,true);return result;
}
async function adminDelete(endpoint){
  await guardCli();return cliJson(['delete',endpoint,'--stripe-version',STRIPE_API_VERSION,'--confirm']);
}
async function startListener(port){
  await guardCli();
  return new Promise((resolve,reject)=>{
    listener=spawn(cli,['listen','--latest','--events-from','@self','--events',[...STRIPE_EVENTS].join(','),
      '--forward-to',`http://127.0.0.1:${port}/v1/stripe/webhook`],{cwd:root,env:cliEnv,windowsHide:true,stdio:['ignore','pipe','pipe']});
    let buffer='',settled=false;
    const deadline=setTimeout(()=>{listener.kill();reject(safeError('listener_timeout'));},45000);
    const consume=chunk=>{
      buffer=(buffer+chunk.toString()).slice(-20000);
      const match=buffer.match(/whsec_[A-Za-z0-9]+/);
      if(match&&!settled){settled=true;clearTimeout(deadline);resolve(match[0]);buffer='';}
    };
    listener.stdout.on('data',consume);listener.stderr.on('data',consume);
    listener.on('error',()=>{clearTimeout(deadline);reject(safeError('listener_unavailable'));});
    listener.on('close',()=>{clearTimeout(deadline);if(!settled)reject(safeError('listener_closed'));});
  });
}
async function asActor(number,fn){
  const client=await pool.connect();
  try{
    await client.query('BEGIN; SET LOCAL ROLE authenticated');
    await client.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",
      [uid(number),JSON.stringify({sub:uid(number),session_id:uid(number+500000)})]);
    const result=await fn(client);await client.query('COMMIT');return result;
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
async function row(organization=orgA){return (await pool.query('select * from app_private.billing_accounts where organization_id=$1',[organization])).rows[0];}
async function entitled(organization=orgA,actor=2){
  return asActor(actor,async client=>(await client.query('select public.billing_entitled($1) as value',[organization])).rows[0].value);
}
async function waitUntil(label,fn,seconds=180){
  for(let n=0;n<seconds;n++){
    await redeliverPending();
    const result=await fn();if(result)return result;
    await pause(1000);
  }
  throw safeError('timeout_'+label);
}
async function redeliverPending(){
  // CLI listen does NOT retry. This test operator redelivers original signed
  // bytes locally; never generate a new signature or fetch an unsigned Event.
  const count=retryQueue.length;
  for(let n=0;n<count;n++){
    const original=retryQueue.shift();
    if(original.nextAt>Date.now()){retryQueue.push(original);continue;}
    const timestamp=Number(/(?:^|,)t=(\d+)/.exec(original.signature||'')?.[1]);
    const age=Math.abs(Math.floor(Date.now()/1000)-timestamp);
    if(!Number.isFinite(timestamp)||age>295){
      redeliveries.push({tipo:original.type,status:0,idadeAssinaturaSegundos:age,codigo:'assinatura_fora_prazo'});continue;
    }
    const response=await app.inject({method:'POST',url:'/v1/stripe/webhook',payload:original.bytes,
      headers:{'content-type':'application/json','stripe-signature':original.signature,'x-clock-redelivery':'local-real-signed'}});
    original.attempts++;
    redeliveries.push({tipo:original.type,status:response.statusCode,idadeAssinaturaSegundos:age});
    if(response.statusCode>=500&&original.attempts<120){original.nextAt=Date.now()+1000;retryQueue.push(original);}
  }
}
async function state(wanted,afterIndex=0){
  return waitUntil('webhook_'+wanted,async()=>{
    const stored=await row();
    const accepted=received.slice(afterIndex).some(receipt=>receipt.status===200&&
      receipt.customer===customerA&&receipt.subscription===subscriptionId);
    return stored?.status===wanted&&accepted?stored:false;
  });
}
async function advance(target,label){
  const current=await cliJson(['get',`/v1/test_helpers/test_clocks/${clockId}`,'--stripe-version',STRIPE_API_VERSION]);
  assert.equal(current.livemode,false);assert.equal(current.status,'ready');assert.ok(target>current.frozen_time);
  await adminPost(`/v1/test_helpers/test_clocks/${clockId}/advance`,{frozen_time:target},label);
  await waitUntil('clock_ready',async()=>{
    const result=await cliJson(['get',`/v1/test_helpers/test_clocks/${clockId}`,'--stripe-version',STRIPE_API_VERSION]);
    assert.equal(result.livemode,false);return result.status==='ready'&&result.frozen_time===target;
  });
}
const headers=actor=>({origin,authorization:`Bearer ${actor}`,'x-csrf-token':'clock-local-fixture'});
const invoices=actor=>app.inject({url:'/v1/portal/assinatura/faturas',headers:headers(actor)});
function invoiceSubscription(invoice){const value=invoice.parent?.subscription_details?.subscription;return typeof value==='string'?value:value?.id;}

try{
  const database=new URL(process.env.SANIFLOW_TEST_DATABASE_URL||'');
  assert.ok(['postgres:','postgresql:'].includes(database.protocol)&&['localhost','127.0.0.1','[::1]'].includes(database.hostname)
    &&database.username==='saniflow_test'&&!database.search&&!database.hash);
  env=Object.fromEntries((await readFile(path.join(homedir(),'.codex/secrets/saniflow-stripe-sandbox.env'),'utf8'))
    .replace(/^\uFEFF/,'').split(/\r?\n/).filter(line=>/^[A-Z_]+=/.test(line)).map(line=>{const at=line.indexOf('=');return [line.slice(0,at),line.slice(at+1).trim()];}));
  assert.ok(/^rk_test_[A-Za-z0-9]+$/.test(env.STRIPE_SECRET_KEY||''));assert.equal(env.STRIPE_SANDBOX_ACCOUNT_ID,sandbox);
  assert.deepEqual(JSON.parse(env.STRIPE_PRICE_MAP),{homologacao:priceId});assert.equal(env.STRIPE_AUTOMATIC_TAX,'false');
  if(process.platform==='win32'){
    const packageRoot=path.join(homedir(),'AppData/Roaming/npm/node_modules/@stripe/cli');
    const require=createRequire(path.join(packageRoot,'bin/shim.js'));
    const platform=require('../platforms.json')[`${process.platform}-${process.arch}`];
    cli=path.join(path.dirname(require.resolve(`${platform.pkg}/package.json`)),'bin',platform.bin);
  }else cli=process.env.SANIFLOW_STRIPE_CLI||'stripe';
  await guardCli();
  stripe=new Stripe(env.STRIPE_SECRET_KEY,{apiVersion:STRIPE_API_VERSION,timeout:10000,maxNetworkRetries:1});
  const price=await stripe.prices.retrieve(priceId);
  check('Sandbox e catálogo autorizados: mensal BRL 1000, chave restrita test',price.id===priceId&&!price.livemode&&price.unit_amount===1000
    &&price.currency==='brl'&&price.recurring?.interval==='month'&&price.recurring.interval_count===1);
  pool=new pg.Pool({connectionString:database.href,max:5,connectionTimeoutMillis:5000,statement_timeout:10000});pool.on('error',()=>{});
  // Bootstrap ADMIN only inside the isolated cluster initialized by Python.
  await pool.query('insert into public.organizations(id,name,slug) values ($1,$2,$3),($4,$5,$6)',
    [orgA,'Clock A fictício','clock-'+orgA.replaceAll('-',''),orgB,'Clock B fictício','clock-'+orgB.replaceAll('-','')]);
  await pool.query("update public.organization_memberships set status='suspended' where user_id=any($1::uuid[])",[[1,2,4].map(uid)]);
  await pool.query("insert into public.organization_memberships(organization_id,user_id,role) values ($1,$3,'responsavelTecnica'),($1,$4,'cliente'),($2,$5,'responsavelTecnica')",
    [orgA,orgB,uid(1),uid(2),uid(4)]);
  const password=randomBytes(24).toString('hex');await pool.query(`alter role saniflow_billing_worker login password '${password}'`);
  const worker=new URL(database);worker.username='saniflow_billing_worker';worker.password=password;
  app=Fastify({logger:false,ajv:{customOptions:{removeAdditional:false}}});
  app.setErrorHandler((error,request,reply)=>{
    if(request.clockReceipt)request.clockReceipt.codigo=safeCode(error);
    reply.code(error.statusCode||500).send({erro:'Homologação não concluída'});
  });
  app.addHook('preHandler',async request=>{
    if(request.url==='/v1/stripe/webhook'&&Buffer.isBuffer(request.body)){
      let event;try{event=JSON.parse(request.body);}catch{return;}
      if(ownCustomers.has(event.data?.object?.customer)){
        const object=event.data.object;
        request.clockReceipt={eventId:event.id,type:event.type,customer:object.customer,
          subscription:event.type.startsWith('customer.subscription.')?object.id:invoiceSubscription(object),
          version:event.api_version,livemode:event.livemode,redelivery:request.headers['x-clock-redelivery']==='local-real-signed'};
        if(!request.clockReceipt.redelivery)request.clockOriginal={bytes:Buffer.from(request.body),signature:request.headers['stripe-signature'],type:event.type,attempts:0,nextAt:Date.now()+1000};
      }
    }
  });
  app.addHook('onResponse',async(request,reply)=>{
    if(request.clockReceipt){
      received.push({...request.clockReceipt,status:reply.statusCode});
      if(reply.statusCode>=500&&request.clockOriginal)retryQueue.push(request.clockOriginal);
      if(reply.statusCode===200&&request.clockOriginal)lastAcceptedOriginal=request.clockOriginal;
    }
  });
  // Bind an ephemeral loopback socket before starting the listener. Routes are
  // registered in the initial Fastify plugin, before ready/listen executes it.
  let listenerReady;
  const listenerPromise=new Promise(resolve=>{listenerReady=resolve;});
  let envReady;
  app.register(async scoped=>{
    const port=await listenerPromise;
    envReady={...env,NODE_ENV:'test',WEB_ORIGINS:origin,STRIPE_DATABASE_URL:worker.href,
      STRIPE_WEBHOOK_API_VERSION:STRIPE_LOCAL_WEBHOOK_API_VERSION,STRIPE_WEBHOOK_SECRET:await startListener(port)};
    await registerStripe(scoped,{env:envReady,
      requireWebOrigin:request=>{if(request.headers.origin!==origin)throw Object.assign(safeError('origin_denied'),{statusCode:403});},
      requireCsrf:request=>{if(request.headers['x-csrf-token']!=='clock-local-fixture')throw Object.assign(safeError('csrf_denied'),{statusCode:403});},
      requireWebSession:async request=>{
        const number={'Bearer clockA':1,'Bearer clockB':4}[request.headers.authorization];
        if(!number)throw Object.assign(safeError('auth_denied'),{statusCode:401});
        const account=await asActor(number,async client=>(await client.query('select public.account_context() as value')).rows[0].value);
        return {account,supabase:{rpc:async(name,args)=>{
          assert.equal(name,'billing_status');
          return {data:await asActor(number,async client=>(await client.query('select public.billing_status($1) as value',[args.p_organization_id])).rows[0].value),error:null};
        }}};
      }});
  });
  // Fastify.ready waits on the plugin, so reserve the dynamic port with a
  // separate net server then release it immediately before Fastify listen.
  const {createServer}=await import('node:net');const socket=createServer();
  await new Promise((resolve,reject)=>{socket.once('error',reject);socket.listen(0,'127.0.0.1',resolve);});
  const port=socket.address().port;await new Promise(resolve=>socket.close(resolve));listenerReady(port);
  await app.listen({host:'127.0.0.1',port});
  const readiness=postgresStripeReadiness(envReady);
  try{check('Worker PostgreSQL tem schema/ACL necessários para Billing',await readiness.check());}finally{await readiness.close();}
  bootstrapStore=postgresBillingStore(stripeConfiguration(envReady),envReady);
  phase='clock_customer_bootstrap';
  const clock=await adminPost('/v1/test_helpers/test_clocks',{frozen_time:Math.floor(Date.now()/1000),name:'Saniflow clock fictício '+runId},'clock_create');
  assert.equal(clock.livemode,false);assert.equal(clock.status,'ready');clockId=clock.id;
  const a=await adminPost('/v1/customers',{test_clock:clockId,payment_method:'pm_card_visa',
    'invoice_settings[default_payment_method]':'pm_card_visa','metadata[saniflowOrganization]':orgA},'customer_a');
  customerA=a.id;ownCustomers.add(customerA);assert.equal(a.test_clock,clockId);
  const b=await adminPost('/v1/customers',{'metadata[saniflowOrganization]':orgB},'customer_b');
  customerB=b.id;ownCustomers.add(customerB);assert.equal(b.livemode,false);
  for(const [organization,customer] of [[orgA,customerA],[orgB,customerB]]){
    await bootstrapStore.call('reserve',{organization,plan:'homologacao'});
    await bootstrapStore.call('customer',{organization,customer});
  }
  check('Bootstrap explícito vincula Customers distintos antes dos webhooks; B inicia sem assinatura',
    (await row()).customer_id===customerA&&(await row(orgB)).customer_id===customerB&&(await row(orgB)).status==='none');
  const bBefore=JSON.stringify(await row(orgB));
  phase='primeira_cobranca';
  const subscription=await adminPost('/v1/subscriptions',{customer:customerA,'items[0][price]':priceId,
    collection_method:'charge_automatically',payment_behavior:'error_if_incomplete','automatic_tax[enabled]':false},'subscription_create');
  subscriptionId=subscription.id;
  assert.equal(subscription.customer,customerA);assert.equal(subscription.livemode,false);
  const initial=await state('active');
  const canonical=await stripe.subscriptions.retrieve(subscriptionId);
  const firstInvoice=await stripe.invoices.retrieve(typeof canonical.latest_invoice==='string'?canonical.latest_invoice:canonical.latest_invoice.id);
  check('Primeira fatura real paga BRL 1000, sem trial/Tax',firstInvoice.status==='paid'&&firstInvoice.total===1000&&firstInvoice.currency==='brl'
    &&canonical.trial_end===null&&canonical.trial_start===null&&canonical.automatic_tax.enabled===false);
  check('Webhook real assinado concede active e entitlement somente A',initial.subscription_id===subscriptionId&&await entitled()&&!(await entitled(orgB,4)));
  check('Eventos recebidos da Stripe usam somente dahlia test',received.length>0&&received.every(event=>event.version===STRIPE_LOCAL_WEBHOOK_API_VERSION&&!event.livemode));
  observations.push({etapa:'primeira_cobranca',statusLocal:initial.status,statusStripe:canonical.status,fatura:firstInvoice.status,total:1000,periodoFim:Number(initial.period_end)});

  phase='renovacao_mensal';const beforeRenewal=received.length;
  const firstEnd=canonical.items.data[0].current_period_end;
  // Renewal invoices finalize after approximately one hour. Advance two hours
  // beyond the monthly boundary, still within the official two-interval limit.
  await advance(firstEnd+7200,'advance_renewal');
  const renewed=await waitUntil('renewal_invoice_paid',async()=>{
    const current=await stripe.subscriptions.retrieve(subscriptionId);
    const id=typeof current.latest_invoice==='string'?current.latest_invoice:current.latest_invoice?.id;
    if(!id||id===firstInvoice.id)return false;
    const invoice=await stripe.invoices.retrieve(id);
    return invoice.status==='paid'&&current.items.data[0].current_period_end>firstEnd?{current,invoice}:false;
  });
  const renewalRow=await state('active',beforeRenewal);
  await waitUntil('renewal_webhook_invoice_paid',async()=>received.slice(beforeRenewal).some(event=>event.type==='invoice.paid'&&event.status===200&&event.customer===customerA));
  check('Um ciclo mensal gera nova fatura paga com período canônico avançado',renewed.invoice.id!==firstInvoice.id&&renewed.invoice.total===1000
    &&renewed.invoice.currency==='brl'&&renewed.invoice.billing_reason==='subscription_cycle'&&renewed.current.items.data[0].current_period_start===firstEnd);
  check('Renovação recebida por webhook atualiza período no PG e mantém entitlement',Number(renewalRow.period_end)===renewed.current.items.data[0].current_period_end
    &&await entitled()&&received.slice(beforeRenewal).some(event=>event.type==='invoice.paid'&&event.status===200&&event.customer===customerA));
  observations.push({etapa:'renovacao_mensal',statusLocal:renewalRow.status,statusStripe:renewed.current.status,fatura:renewed.invoice.status,total:1000,periodoFim:Number(renewalRow.period_end)});

  phase='falha_cobranca';
  const failing=await adminPost('/v1/payment_methods/pm_card_chargeCustomerFail/attach',{customer:customerA},'attach_failure_pm');
  assert.equal(failing.customer,customerA);
  await adminPost(`/v1/customers/${customerA}`,{'invoice_settings[default_payment_method]':failing.id},'customer_failure_pm');
  await adminPost(`/v1/subscriptions/${subscriptionId}`,{default_payment_method:failing.id},'subscription_failure_pm');
  const beforeFailure=received.length;
  await advance(renewed.current.items.data[0].current_period_end+7200,'advance_failure');
  const failed=await waitUntil('invoice_payment_failed',async()=>{
    const current=await stripe.subscriptions.retrieve(subscriptionId);
    const id=typeof current.latest_invoice==='string'?current.latest_invoice:current.latest_invoice?.id;
    if(!id||id===renewed.invoice.id)return false;
    const invoice=await stripe.invoices.retrieve(id);
    return current.status==='past_due'&&invoice.status==='open'&&invoice.attempt_count>=1?{current,invoice}:false;
  });
  const failureRow=await state('past_due',beforeFailure);
  await waitUntil('failure_webhook_invoice_failed',async()=>received.slice(beforeFailure).some(event=>event.type==='invoice.payment_failed'&&event.status===200&&event.customer===customerA));
  check('PM oficial de recusa gera invoice.payment_failed real e assinatura past_due',failed.invoice.total===1000&&failed.invoice.amount_remaining===1000
    &&received.slice(beforeFailure).some(event=>event.type==='invoice.payment_failed'&&event.status===200&&event.customer===customerA));
  check('Cobrança recusada revoga entitlement sem alterar tenant B',failureRow.status==='past_due'&&!(await entitled())&&JSON.stringify(await row(orgB))===bBefore&&!(await entitled(orgB,4)));
  observations.push({etapa:'falha_cobranca',statusLocal:failureRow.status,statusStripe:failed.current.status,fatura:failed.invoice.status,total:1000,tentativas:failed.invoice.attempt_count,entitlement:false});

  phase='recuperacao';
  const success=await adminPost('/v1/payment_methods/pm_card_visa/attach',{customer:customerA},'attach_recovery_pm');
  assert.equal(success.customer,customerA);
  await adminPost(`/v1/customers/${customerA}`,{'invoice_settings[default_payment_method]':success.id},'customer_recovery_pm');
  await adminPost(`/v1/subscriptions/${subscriptionId}`,{default_payment_method:success.id},'subscription_recovery_pm');
  const beforeRecovery=received.length;
  const paid=await adminPost(`/v1/invoices/${failed.invoice.id}/pay`,{payment_method:success.id,off_session:true},'retry_invoice');
  assert.equal(paid.customer,customerA);assert.equal(paid.livemode,false);
  const recoveryRow=await state('active',beforeRecovery);
  await waitUntil('recovery_webhook_invoice_paid',async()=>received.slice(beforeRecovery).some(event=>event.type==='invoice.paid'&&event.status===200&&event.customer===customerA));
  check('Retry real da mesma fatura confirma paid e recupera active/entitlement',paid.id===failed.invoice.id&&paid.status==='paid'&&paid.amount_paid===1000
    &&recoveryRow.status==='active'&&await entitled()
    &&received.slice(beforeRecovery).some(event=>event.type==='invoice.paid'&&event.status===200&&event.customer===customerA));
  check('B permanece intacto durante renovação, recusa e recuperação',JSON.stringify(await row(orgB))===bBefore&&(await invoices('clockB')).json().faturas.length===0);
  const invoiceResponse=await invoices('clockA');
  check('API de faturas mostra somente faturas reais de A e oculta vínculo Customer',invoiceResponse.statusCode===200&&invoiceResponse.json().faturas.length>=3
    &&invoiceResponse.json().faturas.every(invoice=>invoice.status==='paid'&&invoice.total===1000&&invoice.moeda==='brl')&&!invoiceResponse.body.includes(customerA)&&!invoiceResponse.body.includes(customerB));
  check('Redelivery local preserva assinatura original dentro de 300s',redeliveries.every(item=>item.idadeAssinaturaSegundos<=295&&item.status!==400));
  assert.ok(lastAcceptedOriginal);
  const beforeReplay=JSON.stringify(await row()),beforeLedger=(await pool.query('select count(*)::int as total from app_private.billing_events where organization_id=$1',[orgA])).rows[0].total;
  const replayAge=Math.abs(Math.floor(Date.now()/1000)-Number(/(?:^|,)t=(\d+)/.exec(lastAcceptedOriginal.signature)?.[1]));
  assert.ok(replayAge<=295);
  const replay=await app.inject({method:'POST',url:'/v1/stripe/webhook',payload:lastAcceptedOriginal.bytes,
    headers:{'content-type':'application/json','stripe-signature':lastAcceptedOriginal.signature,'x-clock-redelivery':'local-real-signed'}});
  check('Replay explícito do evento Stripe genuíno retorna200 sem alterar conta ou ledger',replay.statusCode===200&&JSON.stringify(await row())===beforeReplay
    &&(await pool.query('select count(*)::int as total from app_private.billing_events where organization_id=$1',[orgA])).rows[0].total===beforeLedger);
  observations.push({etapa:'replay_genuino',statusHTTP:replay.statusCode,idadeAssinaturaSegundos:replayAge,ledgerInalterado:true,contaInalterada:true});
  observations.push({etapa:'recuperacao',statusLocal:recoveryRow.status,fatura:paid.status,total:1000,entitlement:true});
  phase='concluido';
}catch(error){cases.push({teste:'Clock: '+phase,passou:false,codigo:safeCode(error)});}
finally{
  const previousPhase=phase;phase='limpeza';
  if(subscriptionId){
    try{
      const current=await stripe.subscriptions.retrieve(subscriptionId);
      assert.equal(current.customer,customerA);assert.equal(current.livemode,false);
      if(current.status!=='canceled')await adminDelete(`/v1/subscriptions/${subscriptionId}`);
      const canceled=await stripe.subscriptions.retrieve(subscriptionId);
      check('Limpeza cancela somente a assinatura fictícia deste roteiro',canceled.status==='canceled'&&!canceled.livemode&&canceled.customer===customerA);
      if(app){await state('canceled');check('Webhook real de limpeza revoga entitlement A',!(await entitled()));}
      cleanup.push({recurso:'assinatura_ficticia',concluido:true});
    }catch(error){cleanup.push({recurso:'assinatura_ficticia',concluido:false,codigo:safeCode(error)});cases.push({teste:'Limpeza da assinatura fictícia',passou:false,codigo:safeCode(error)});}
  }
  if(clockId){try{await adminDelete(`/v1/test_helpers/test_clocks/${clockId}`);cleanup.push({recurso:'clock_ficticio',concluido:true});}catch(error){cleanup.push({recurso:'clock_ficticio',concluido:false,codigo:safeCode(error)});}}
  for(const customer of [customerA,customerB].filter(Boolean)){
    try{await adminDelete(`/v1/customers/${customer}`);cleanup.push({recurso:'customer_ficticio',concluido:true});}
    catch(error){cleanup.push({recurso:'customer_ficticio',concluido:error.code==='resource_missing',...(error.code!=='resource_missing'?{codigo:safeCode(error)}:{})});}
  }
  await app?.close();listener?.kill();await bootstrapStore?.close();await pool?.end();
  for(const item of cleanup)if(!item.concluido)cases.push({teste:'Limpeza '+item.recurso,passou:false,codigo:item.codigo});
  if(process.env.SANIFLOW_TEST_OUTPUT){
    await mkdir(path.dirname(process.env.SANIFLOW_TEST_OUTPUT),{recursive:true});
    await writeFile(process.env.SANIFLOW_TEST_OUTPUT,JSON.stringify({escopo:'Stripe Test Clock real + CLI OAuth administrativo + chave restrita SDK + listener assinado + Fastify/PG dedicados localhost',
      contaSandbox:sandbox,livemode:false,apiVersion:STRIPE_API_VERSION,webhookApiVersion:STRIPE_LOCAL_WEBHOOK_API_VERSION,etapaFinal:previousPhase,
      catalogo:{moeda:'brl',valorCentavos:1000,intervalo:'month',trialDias:0,tax:false},casos:cases,observacoes:observations,
      passou:cases.length>0&&cases.every(item=>item.passou),webhooks:{recebidos:received.length,aceitos:received.filter(item=>item.status===200).length,
        originaisDoListener:received.filter(item=>!item.redelivery).length,versoes:[...new Set(received.map(item=>item.version))],
        eventos:received.map(item=>({tipo:item.type,status:item.status,redeliveryLocal:item.redelivery,...(item.codigo?{codigo:item.codigo}:{})})),
        redelivery:{origem:'Reenvio explícito LOCAL de bytes/assinatura genuínos recebidos; a CLI não retenta automaticamente',prazoMaximoSegundos:295,tentativas:redeliveries}},limpeza:cleanup,
      fontes:['https://docs.stripe.com/billing/testing/test-clocks/api-advanced-usage','https://docs.stripe.com/testing#declined-payments','https://docs.stripe.com/api/invoices/pay'],
      limites:['Auth/account claims/CSRF são fixtures locais do runner PostgreSQL; não testa GoTrue ou cookies reais',
        'Bootstrap administrativo cria dois tenants e associa Customers pela função worker; não corresponde a signup/Checkout do produto',
        'Assinatura criada administrativamente para Test Clock; não prova Checkout hospedado, que possui roteiro independente',
        'Avanço de tempo e PMs são fixtures oficiais Stripe; nenhum pagamento live ou email enviado',
        'Redelivery de eventos 500 é local, explícita, com bytes/assinatura originais e prazo inferior a 300s; não prova retry da CLI ou de endpoint HTTPS em produção',
        'Não prova política comercial de suspensão/dunning, disputas, Tax ou Connect','Sem benchmark de carga ou garantia de produção']},null,2),'utf8');
  }
}
console.log(JSON.stringify({roteiro:'stripe-clock',casos:cases.length,falhas:cases.filter(item=>!item.passou)}));
if(cases.some(item=>!item.passou))process.exitCode=1;
