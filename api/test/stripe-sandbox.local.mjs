// Real Stripe sandbox + Fastify + disposable PostgreSQL. Auth remains a fixture.
// Run only through ferramentas/testar-postgres-local.py --api-hook-sem-carga.
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import pg from 'pg';
import Stripe from 'stripe';
import {registerStripe,STRIPE_API_VERSION,STRIPE_EVENTS} from '../src/stripe-billing.js';
import {postgresStripeReadiness} from '../src/stripe-readiness.js';

const root=path.resolve(import.meta.dirname,'../..');
const secretPath=path.join(homedir(),'.codex/secrets/saniflow-stripe-sandbox.env');
const runtimePath=path.join(homedir(),'.codex/secrets/saniflow-stripe-runtime.json');
const orgA=randomUUID(),orgB=randomUUID();
const account='acct_1UMSkLIzACTVaOFb',price='price_1UMbDLIzACTVaOFbvI2eCuPN';
const portalConfiguration='bpc_1UMbDRIzACTVaOFbvTgvVnB3';
const localWebhookVersion='2026-08-26.dahlia'; // Exact version emitted by CLI 1.53.0 in this sandbox.
const origin='http://localhost:4173',port=8082,control=randomBytes(32).toString('hex');
const uid=n=>{const h=BigInt(n).toString(16).padStart(32,'0');return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;};
const denied=statusCode=>Object.assign(new Error('Acesso de teste recusado'),{statusCode});
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const cases=[],received=[],providerErrors=[],customers=new Set(),redeliveries=[];
const deliveryAttempts=new Map();
const check=(teste,condition)=>{cases.push({teste,passou:Boolean(condition)});assert.ok(condition,teste);};
let app,pool,listener,timer,finish,validationStarted=false,phase='inicializacao';
const done=new Promise(resolve=>{finish=resolve;});
let portalReviewed;
const portalReview=new Promise(resolve=>{portalReviewed=resolve;});
let stripe,env,cli,urls={};

function safeFailure(error){
  // Provider error messages/objects can contain request bodies or credentials.
  return /^[A-Za-z0-9_]{1,60}$/.test(error?.code||'')?error.code:'falha_na_etapa_'+phase;
}
async function cliJson(args){
  return new Promise((resolve,reject)=>{
    const child=spawn(cli,args,{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe']});
    let out='';const deadline=setTimeout(()=>{child.kill();reject(new Error('CLI timeout'));},40000);
    child.stdout.on('data',chunk=>{out+=chunk;if(out.length>1000000)child.kill();});
    child.stderr.on('data',()=>{});child.on('error',()=>{clearTimeout(deadline);reject(new Error('CLI indisponível'));});
    child.on('close',code=>{clearTimeout(deadline);try{const data=JSON.parse(out.replace(/\x1b\[[0-9;]*m/g,''));if(code||data.error)throw new Error('CLI falhou');resolve(data);}catch{reject(new Error('CLI não confirmou JSON'));}});
  });
}
async function guardCli(){
  const identity=await cliJson(['whoami','--format','json']);
  assert.equal(identity.account_id,account);assert.equal(identity.mode,'test');
}
async function startListener(){
  await guardCli();
  return new Promise((resolve,reject)=>{
    listener=spawn(cli,['listen','--latest','--events-from','@self','--events',[...STRIPE_EVENTS].join(','),
      '--forward-to',`http://127.0.0.1:${port}/v1/stripe/webhook`],{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe']});
    let buffer='',settled=false;
    const deadline=setTimeout(()=>{listener.kill();reject(new Error('Listener não confirmou início'));},45000);
    const consume=chunk=>{
      buffer=(buffer+chunk.toString()).slice(-20000);
      const match=buffer.match(/whsec_[A-Za-z0-9]+/);
      if(match&&!settled){settled=true;clearTimeout(deadline);resolve(match[0]);}
    };
    listener.stdout.on('data',consume);listener.stderr.on('data',consume);
    listener.on('error',()=>{clearTimeout(deadline);reject(new Error('Listener indisponível'));});
    listener.on('close',()=>{clearTimeout(deadline);if(!settled)reject(new Error('Listener encerrou antes de iniciar'));else if(app)finish('listener_encerrado');});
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
const headers=actor=>({origin,authorization:`Bearer ${actor}`,'x-csrf-token':'sandbox-local-fixture'});
const checkout=actor=>app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers:headers(actor),payload:{plano:'homologacao'}});
async function billingRows(){return (await pool.query('select * from app_private.billing_accounts where organization_id in ($1,$2) order by case when organization_id=$1 then 0 else 1 end',[orgA,orgB])).rows;}
async function redeliverFailed(){
  // CLI forwarding does not retry. Simulate redelivery with the original signed
  // bytes only in memory, within the handler's normal signature tolerance.
  const pending=[...new Map(received.filter(item=>!item.replay&&item.status>=500).map(item=>[item.event.id,item])).values()];
  for(const item of pending){
    if(received.some(row=>row.event.id===item.event.id&&row.status===200))continue;
    const attempts=deliveryAttempts.get(item.event.id)||0;
    if(attempts>=5)continue;
    deliveryAttempts.set(item.event.id,attempts+1);
    const retry=await app.inject({method:'POST',url:'/v1/stripe/webhook',headers:{...item.headers,'x-sandbox-replay':'true'},payload:item.payload});
    redeliveries.push({tipo:item.event.type,tentativa:attempts+1,status:retry.statusCode});
  }
}
async function waitStatus(wanted,seconds=90){
  for(let i=0;i<seconds;i++){
    await redeliverFailed();
    const rows=await billingRows();if(rows[0]?.status===wanted)return rows;
    await pause(1000);
  }
  throw new Error('Webhook não confirmou estado esperado');
}
async function validatePaid(){
  phase='pagamento_e_webhooks';
  const rows=await waitStatus('active');
  check('Webhook da Stripe confirma assinatura ativa somente no tenant A',rows[0].status==='active'&&rows[1].status==='none'&&rows[0].subscription_id);
  const canonical=await stripe.subscriptions.retrieve(rows[0].subscription_id);
  check('Assinatura canônica é mensal, R$ 10, sem trial ou Tax',canonical.livemode===false&&canonical.customer===rows[0].customer_id
    &&canonical.trial_end===null&&canonical.trial_start===null&&canonical.automatic_tax.enabled===false
    &&canonical.items.data.length===1&&canonical.items.data[0].price.id===price&&canonical.items.data[0].quantity===1);
  check('Entitlement concedido apenas para empresa paga',await asActor(2,async client=>(await client.query('select public.billing_entitled($1) as value',[orgA])).rows[0].value)
    &&!(await asActor(4,async client=>(await client.query('select public.billing_entitled($1) as value',[orgB])).rows[0].value)));
  const invoicesA=(await app.inject({url:'/v1/portal/assinatura/faturas',headers:headers('tenantA')})).json();
  const invoicesB=(await app.inject({url:'/v1/portal/assinatura/faturas',headers:headers('tenantB')})).json();
  check('Fatura real paga de R$ 10 pertence somente ao tenant A',invoicesA.faturas.some(row=>row.status==='paid'&&row.total===1000&&row.moeda==='brl')&&invoicesB.faturas.length===0);
  check('Resposta de faturas não inclui vínculo privado de Customer',!JSON.stringify(invoicesA).includes(rows[0].customer_id));
  const portal=await app.inject({method:'POST',url:'/v1/portal/assinatura/portal',headers:headers('tenantA'),payload:{}});
  check('Customer Portal real aceita a chave restrita e configuração própria',portal.statusCode===200&&new URL(portal.json().url).hostname==='billing.stripe.com');
  urls.portalA=portal.json().url;await writeRuntime('pagamento_confirmado');
  await redeliverFailed();
  const valid=received.find(item=>item.status===200&&item.event?.type.startsWith('customer.subscription.')&&item.event.data.object.customer===rows[0].customer_id);
  check('Listener entregou webhook real na versão local exata e assinado pela Stripe',Boolean(valid)&&valid.event.api_version===localWebhookVersion&&valid.event.livemode===false);
  const before=(await pool.query('select count(*)::int as n from app_private.billing_events')).rows[0].n;
  const replay=await app.inject({method:'POST',url:'/v1/stripe/webhook',headers:{...valid.headers,'x-sandbox-replay':'true'},payload:valid.payload});
  check('Replay dos bytes e assinatura reais não duplica evento',replay.statusCode===200&&(await pool.query('select count(*)::int as n from app_private.billing_events')).rows[0].n===before);
  const tamper=await app.inject({method:'POST',url:'/v1/stripe/webhook',headers:{...valid.headers,'x-sandbox-replay':'true'},payload:Buffer.concat([valid.payload,Buffer.from(' ')])});
  check('Adulteração do webhook real é rejeitada sem efeito',tamper.statusCode===400&&(await pool.query('select count(*)::int as n from app_private.billing_events')).rows[0].n===before);
  check('Nova assinatura é bloqueada após confirmação',(await checkout('tenantA')).statusCode===409);
  // The operator checks the real hosted Portal in the browser before cancellation.
  let portalDeadline;
  const reviewed=await Promise.race([portalReview,new Promise(resolve=>{portalDeadline=setTimeout(()=>resolve(false),900000);})]);
  clearTimeout(portalDeadline);
  check('Portal hospedado revisado visualmente na sessão local',reviewed===true);
  // Portal cancellation is performed in the UI before the review control is sent.
  let scheduled;
  for(let i=0;i<90;i++){
    await redeliverFailed();
    scheduled=(await app.inject({url:'/v1/portal/assinatura',headers:headers('tenantA')})).json();
    if(scheduled.assinatura?.cancelAtPeriodEnd===true)break;
    await pause(1000);
  }
  const canonicalScheduled=await stripe.subscriptions.retrieve(rows[0].subscription_id);
  check('Cancelamento pelo Portal é confirmado no estado canônico e na resposta do tenant',scheduled.assinatura?.cancelAtPeriodEnd===true&&canonicalScheduled.status==='active'
    &&(canonicalScheduled.cancel_at_period_end===true||canonicalScheduled.cancel_at===canonicalScheduled.items.data[0].current_period_end));
  check('Agendamento preserva entitlement até o fim do período e não altera tenant B',await asActor(2,async client=>(await client.query('select public.billing_entitled($1) as value',[orgA])).rows[0].value)
    &&(await billingRows())[1].status==='none');

  phase='cancelamento';
  await guardCli();
  // Administrative cancellation is test-only and limited to this harness's subscription.
  const subscription=await stripe.subscriptions.retrieve(rows[0].subscription_id);
  assert.equal(subscription.customer,rows[0].customer_id);assert.equal(subscription.livemode,false);
  let cancelCliConfirmed=true;
  try{await cliJson(['subscriptions','cancel',subscription.id,'--stripe-version',STRIPE_API_VERSION,'--confirm']);}
  catch{cancelCliConfirmed=false;}
  const canceled=await stripe.subscriptions.retrieve(subscription.id);
  check('Cancelamento administrativo é confirmado pela API canônica',canceled.id===subscription.id&&canceled.status==='canceled'&&canceled.livemode===false);
  if(!cancelCliConfirmed)providerErrors.push({etapa:'cancelamento',codigo:'CLI_JSON_nao_confirmado_estado_canonico_cancelado'});
  const terminal=await waitStatus('canceled');
  check('Webhook real de cancelamento limpa tentativa anterior',terminal[0].checkout_id===null&&terminal[0].checkout_intent===null&&terminal[1].status==='none');
  check('Cancelamento revoga entitlement',!(await asActor(2,async client=>(await client.query('select public.billing_entitled($1) as value',[orgA])).rows[0].value)));
  const after=await checkout('tenantA');
  check('Novo Checkout real fica disponível após cancelamento',after.statusCode===200&&after.json().url!==urls.checkoutA);
  const aSession=await stripe.checkout.sessions.retrieve((await billingRows())[0].checkout_id);
  const bSession=await stripe.checkout.sessions.retrieve((await billingRows())[1].checkout_id);
  check('Novas sessões continuam isoladas por Customer',aSession.customer!==bSession.customer&&aSession.client_reference_id===orgA&&bSession.client_reference_id===orgB);
  phase='concluido';return true;
}
async function writeRuntime(estado){
  await writeFile(runtimePath,JSON.stringify({estado,contaSandbox:account,port,urls,control},null,2),{encoding:'utf8',mode:0o600});
}

try{
  const database=new URL(process.env.SANIFLOW_TEST_DATABASE_URL||'');
  assert.ok(['postgres:','postgresql:'].includes(database.protocol)&&['127.0.0.1','localhost','[::1]'].includes(database.hostname)&&database.username==='saniflow_test'&&!database.search&&!database.hash);
  env=Object.fromEntries((await readFile(secretPath,'utf8')).replace(/^\uFEFF/,'').split(/\r?\n/).filter(line=>/^[A-Z_]+=/.test(line)).map(line=>{const at=line.indexOf('=');return [line.slice(0,at),line.slice(at+1).trim()];}));
  assert.ok(/^rk_test_[A-Za-z0-9]+$/.test(env.STRIPE_SECRET_KEY||''));
  assert.equal(env.STRIPE_SANDBOX_ACCOUNT_ID,account);
  assert.deepEqual(JSON.parse(env.STRIPE_PRICE_MAP),{homologacao:price});assert.equal(env.STRIPE_PORTAL_CONFIGURATION_ID,portalConfiguration);
  assert.equal(env.STRIPE_AUTOMATIC_TAX,'false');assert.equal(env.STRIPE_PORTAL_RETURN_URL,origin+'/portal/');
  if(process.platform==='win32'){
    const npmCli=path.join(homedir(),'AppData/Roaming/npm/node_modules/@stripe/cli');
    const require=createRequire(path.join(npmCli,'bin/shim.js'));
    const platform=require('../platforms.json')[`${process.platform}-${process.arch}`];
    cli=path.join(path.dirname(require.resolve(`${platform.pkg}/package.json`)),'bin',platform.bin);
  }else cli=process.env.SANIFLOW_STRIPE_CLI||'stripe';
  stripe=new Stripe(env.STRIPE_SECRET_KEY,{apiVersion:STRIPE_API_VERSION,timeout:10000,maxNetworkRetries:1});
  const realPrice=await stripe.prices.retrieve(price);
  check('Chave restrita lê o Price exclusivo do sandbox autorizado',realPrice.id===price&&realPrice.livemode===false&&realPrice.currency==='brl'&&realPrice.unit_amount===1000&&realPrice.recurring?.interval==='month');
  pool=new pg.Pool({connectionString:database.href,max:5,statement_timeout:10000});pool.on('error',()=>{});
  // Every run has distinct fictitious tenants/Customers, so it cannot reuse a
  // subscription left by an earlier run with a discarded local database.
  await pool.query('insert into public.organizations(id,name,slug) values ($1,$2,$3),($4,$5,$6)',
    [orgA,'Sandbox A fictício','sandbox-'+orgA.replaceAll('-',''),orgB,'Sandbox B fictício','sandbox-'+orgB.replaceAll('-','')]);
  await pool.query("update public.organization_memberships set status='suspended' where user_id=any($1::uuid[])",[[1,2,3,4].map(uid)]);
  await pool.query("insert into public.organization_memberships(organization_id,user_id,role) values ($1,$3,'responsavelTecnica'),($1,$4,'cliente'),($1,$5,'equipeCozinha'),($2,$6,'responsavelTecnica')",
    [orgA,orgB,uid(1),uid(2),uid(3),uid(4)]);
  const password=randomBytes(24).toString('hex');await pool.query(`alter role saniflow_billing_worker login password '${password}'`);
  const worker=new URL(database);worker.username='saniflow_billing_worker';worker.password=password;
  env={...env,NODE_ENV:'test',WEB_ORIGINS:origin,STRIPE_DATABASE_URL:worker.href,
    STRIPE_WEBHOOK_API_VERSION:localWebhookVersion,STRIPE_WEBHOOK_SECRET:await startListener()};
  const readiness=postgresStripeReadiness(env);
  try{check('Conexão dedicada confirma migrations e ACL necessárias ao Billing',await readiness.check());}
  finally{await readiness.close();}
  app=Fastify({logger:false,ajv:{customOptions:{removeAdditional:false}}});
  app.setErrorHandler((error,request,reply)=>{
    if((error.statusCode||500)>=500)providerErrors.push({etapa:phase,codigo:safeFailure(error)});
    reply.code(error.statusCode||500).send({erro:'Solicitação de homologação não concluída'});
  });
  app.addHook('preHandler',async request=>{
    if(request.url==='/v1/stripe/webhook'&&Buffer.isBuffer(request.body))request.sandboxCapture={payload:Buffer.from(request.body),headers:{'content-type':'application/json','stripe-signature':request.headers['stripe-signature']}};
  });
  app.addHook('onResponse',async(request,reply)=>{
    if(request.sandboxCapture){let event;try{event=JSON.parse(request.sandboxCapture.payload);}catch{}
      if(event&&customers.has(event.data?.object?.customer))received.push({...request.sandboxCapture,event,status:reply.statusCode,replay:request.headers['x-sandbox-replay']==='true'});}
  });
  await registerStripe(app,{env,
    requireWebOrigin:request=>{if(request.headers.origin!==origin)throw denied(403);},
    requireCsrf:request=>{if(request.headers['x-csrf-token']!=='sandbox-local-fixture')throw denied(403);},
    requireWebSession:async request=>{
      const number={'Bearer tenantA':1,'Bearer tenantB':4,'Bearer client':2,'Bearer kitchen':3}[request.headers.authorization];if(!number)throw denied(401);
      const context=await asActor(number,async client=>(await client.query('select public.account_context() as value')).rows[0].value);
      return {account:context,supabase:{rpc:async(name,args)=>{
        assert.equal(name,'billing_status');
        try{return {data:await asActor(number,async client=>(await client.query('select public.billing_status($1) as value',[args.p_organization_id])).rows[0].value),error:null};}
        catch{return {data:null,error:{code:'fixture_denied'}};}
      }}};
    }});
  app.post('/__test/validate',async request=>{
    if(request.headers['x-local-control']!==control||request.headers.origin)throw denied(403);
    if(validationStarted)return {estado:phase};validationStarted=true;
    validatePaid().then(()=>finish('concluido')).catch(error=>{cases.push({teste:'Sandbox: validação final',passou:false,codigo:safeFailure(error)});finish('falhou');});
    return {estado:'validacao_iniciada'};
  });
  app.post('/__test/portal-reviewed',async request=>{
    if(request.headers['x-local-control']!==control||request.headers.origin)throw denied(403);
    portalReviewed(true);return {estado:'revisao_recebida'};
  });
  await app.listen({host:'127.0.0.1',port});
  phase='checkout';
  check('Perfis cliente e cozinha não criam Customer', (await checkout('client')).statusCode===403&&(await checkout('kitchen')).statusCode===403&&(await billingRows()).length===0);
  const badOrigin=await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers:{...headers('tenantA'),origin:'https://invalid.example'},payload:{plano:'homologacao'}});
  const badCsrf=await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers:{...headers('tenantA'),'x-csrf-token':''},payload:{plano:'homologacao'}});
  const forged=await app.inject({method:'POST',url:'/v1/portal/assinatura/checkout',headers:headers('tenantA'),payload:{plano:'homologacao',organization:orgB}});
  check('Origin, CSRF e organização arbitrária são rejeitados antes de chamar Stripe',badOrigin.statusCode===403&&badCsrf.statusCode===403&&forged.statusCode===400&&(await billingRows()).length===0);
  const a=await checkout('tenantA');check('Backend cria Checkout real de assinatura A com chave restrita',a.statusCode===200);
  urls.checkoutA=a.json().url;const repeat=await checkout('tenantA');check('Retry retorna a mesma sessão real',repeat.statusCode===200&&repeat.json().url===urls.checkoutA);
  const b=await checkout('tenantB');check('Backend cria Checkout real distinto para empresa B',b.statusCode===200&&b.json().url!==urls.checkoutA);urls.checkoutB=b.json().url;
  const rows=await billingRows();rows.forEach(row=>customers.add(row.customer_id));
  const sessions=await Promise.all(rows.map(row=>stripe.checkout.sessions.retrieve(row.checkout_id)));
  check('Checkout tem modo test, Customers distintos, sem Tax/trial e referências corretas',sessions.every((session,i)=>session.livemode===false&&session.mode==='subscription'&&!session.automatic_tax.enabled&&session.client_reference_id===(i===0?orgA:orgB)&&session.customer===rows[i].customer_id)&&rows[0].customer_id!==rows[1].customer_id);
  phase='aguardando_checkout_hospedado';await writeRuntime(phase);
  console.log(JSON.stringify({estado:phase,contaSandbox:account,porta:port,limite:'Auth fixture; banco e Stripe reais; nenhuma operação live'}));
  timer=setTimeout(()=>finish('tempo_esgotado'),900000);
  const final=await done;if(final!=='concluido')cases.push({teste:'Checkout hospedado e webhook real concluídos dentro da sessão',passou:false,codigo:final});
}catch(error){cases.push({teste:'Sandbox: '+phase,passou:false,codigo:safeFailure(error)});}
finally{
  clearTimeout(timer);
  if(stripe&&pool){
    try{
      for(const row of await billingRows()){
        if(!row.subscription_id)continue;
        await guardCli();
        const subscription=await stripe.subscriptions.retrieve(row.subscription_id);
        assert.equal(subscription.customer,row.customer_id);assert.equal(subscription.livemode,false);
        if(subscription.status!=='canceled'){
          try{await cliJson(['subscriptions','cancel',subscription.id,'--stripe-version',STRIPE_API_VERSION,'--confirm']);}catch{}
        }
        const cleaned=await stripe.subscriptions.retrieve(subscription.id);
        check('Limpeza confirma assinatura fictícia cancelada',cleaned.status==='canceled'&&cleaned.livemode===false);
      }
    }catch(error){cases.push({teste:'Limpeza administrativa da assinatura fictícia',passou:false,codigo:safeFailure(error)});}
  }
  await app?.close();listener?.kill();await pool?.end();await rm(runtimePath,{force:true});
  if(process.env.SANIFLOW_TEST_OUTPUT){
    await mkdir(path.dirname(process.env.SANIFLOW_TEST_OUTPUT),{recursive:true});
    await writeFile(process.env.SANIFLOW_TEST_OUTPUT,JSON.stringify({escopo:'Stripe sandbox real, SDK/API/Customer/Checkout/Portal/faturas, listener assinado e PostgreSQL descartável reais; autenticação/origin/CSRF são fixtures locais',contaSandbox:account,apiVersion:STRIPE_API_VERSION,webhookApiVersion:localWebhookVersion,livemode:false,plano:{moeda:'brl',valorCentavos:1000,intervalo:'month',trialDias:0},casos:cases,passou:cases.length>0&&cases.every(row=>row.passou),reentregasLocaisAssinadas:redeliveries,webhooks:{recebidos:received.length,sucesso:received.filter(row=>row.status===200).length,doListener:received.filter(row=>!row.replay).length,versoes:[...new Set(received.map(row=>row.event.api_version))],statusDoListener:received.filter(row=>!row.replay).map(row=>({tipo:row.event.type,status:row.status}))},errosProvedor:providerErrors,limites:['Não executa Supabase GoTrue/PostgREST/Storage','Não prova renovação, cartão recusado, disputa, Tax ou Connect','Auth/CSRF fixtures; redelivery dos 5xx locais é explícita, não retry automático da CLI','Sem benchmark ou garantia de produção; novas sessões de teste abertas permanecem no sandbox']},null,2),'utf8');
  }
}
console.log(JSON.stringify({casos:cases.length,falhas:cases.filter(row=>!row.passou)}));
if(cases.some(row=>!row.passou))process.exitCode=1;
