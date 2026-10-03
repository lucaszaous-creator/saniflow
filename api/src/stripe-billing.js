import Stripe from 'stripe';
import pg from 'pg';
import { createHash } from 'node:crypto';

export const STRIPE_API_VERSION='2026-09-30.endive';
export const STRIPE_EVENTS=new Set(['checkout.session.completed','checkout.session.async_payment_succeeded',
  'customer.subscription.created','customer.subscription.updated','customer.subscription.deleted',
  'invoice.paid','invoice.payment_failed','charge.dispute.created','charge.refunded','radar.early_fraud_warning.created']);
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const resourceId=value=>typeof value==='string'?value:value?.id;
const manager=account=>['responsavelTecnica','nutricionista','RESPONSAVEL_TECNICA','NUTRICIONISTA'].includes(account?.perfil);

export function stripeConfiguration(env){
  if(!env.STRIPE_SECRET_KEY){
    if(['STRIPE_WEBHOOK_SECRET','STRIPE_DATABASE_URL','STRIPE_PRICE_MAP'].some(key=>env[key]))throw new Error('Configuração Stripe incompleta.');
    return null;
  }
  if(!/^[sr]k_(test|live)_[A-Za-z0-9]+$/.test(env.STRIPE_SECRET_KEY))throw new Error('STRIPE_SECRET_KEY inválida.');
  const live=env.STRIPE_SECRET_KEY.includes('_live_');
  if(live&&env.NODE_ENV!=='production')throw new Error('Chave Stripe live exige produção.');
  if(!/^whsec_[A-Za-z0-9]+$/.test(env.STRIPE_WEBHOOK_SECRET||''))throw new Error('Configure STRIPE_WEBHOOK_SECRET.');
  let prices;try{prices=JSON.parse(env.STRIPE_PRICE_MAP||'');}catch{throw new Error('Configure STRIPE_PRICE_MAP como JSON.');}
  if(!prices||typeof prices!=='object'||Array.isArray(prices)||!Object.keys(prices).length||Object.keys(prices).length>30||
    Object.entries(prices).some(([plan,id])=>!/^[a-z0-9][a-z0-9_-]{0,49}$/.test(plan)||typeof id!=='string'||!/^price_[A-Za-z0-9]+$/.test(id)))throw new Error('STRIPE_PRICE_MAP inválido.');
  if(env.STRIPE_AUTOMATIC_TAX&&!['true','false'].includes(env.STRIPE_AUTOMATIC_TAX))throw new Error('STRIPE_AUTOMATIC_TAX inválido.');
  const tax=env.STRIPE_AUTOMATIC_TAX==='true';
  if(tax&&env.STRIPE_TAX_REGISTRATION_CONFIRMED!=='true')throw new Error('Tax exige registro tributário confirmado.');
  let base;try{base=new URL(env.STRIPE_PORTAL_RETURN_URL||'');}catch{throw new Error('STRIPE_PORTAL_RETURN_URL inválida.');}
  const origins=(env.WEB_ORIGINS||'').split(',').map(value=>value.trim());
  if(!origins.includes(base.origin)||base.username||base.password||base.hash||base.search||
    (env.NODE_ENV==='production'&&base.protocol!=='https:'))throw new Error('STRIPE_PORTAL_RETURN_URL deve pertencer ao portal.');
  let database,username;
  try{database=new URL(env.STRIPE_DATABASE_URL||'');username=decodeURIComponent(database.username);}catch{throw new Error('STRIPE_DATABASE_URL inválida.');}
  if(!['postgres:','postgresql:'].includes(database.protocol)||username!=='saniflow_billing_worker'||!database.password||
     database.search||database.hash)throw new Error('STRIPE_DATABASE_URL exige role dedicado, sem parâmetros de conexão.');
  if(env.NODE_ENV!=='production'&&!['localhost','127.0.0.1','[::1]'].includes(database.hostname))throw new Error('Testes Stripe devem usar Postgres localhost.');
  return {prices,tax,live,returnUrl:base.href,databaseUrl:database.href,production:env.NODE_ENV==='production'};
}

export function postgresBillingStore(config,env){
  const pool=new pg.Pool({connectionString:config.databaseUrl,max:5,connectionTimeoutMillis:5000,
    idleTimeoutMillis:10000,query_timeout:10000,statement_timeout:8000,
    ssl:config.production?{rejectUnauthorized:true,...(env.STRIPE_DATABASE_CA_PEM?{ca:env.STRIPE_DATABASE_CA_PEM}:{})}:false});
  // Idle client errors must not terminate the process or leak the DSN.
  pool.on('error',()=>{});
  return {async call(action,data){
    const result=await pool.query('select app_private.billing_worker($1::text,$2::jsonb) as result',[action,JSON.stringify(data)]);
    return result.rows[0].result;
  },close:()=>pool.end()};
}

export async function registerStripe(app,{env,requireWebSession,requireWebOrigin,requireCsrf,stripeClient,billingStore}){
  const config=stripeConfiguration(env);
  if(!config)return;
  const stripe=stripeClient||new Stripe(env.STRIPE_SECRET_KEY,{apiVersion:STRIPE_API_VERSION,timeout:10000,maxNetworkRetries:1});
  const store=billingStore||postgresBillingStore(config,env);
  app.addHook('onClose',async()=>store.close?.());
  async function contextFor(request,reply,mutating=false){
    requireWebOrigin(request);if(mutating)requireCsrf(request);
    const context=await requireWebSession(request,reply);
    if(!manager(context.account)||!context.account.organizacao?.id)throw fail(403,'Somente responsáveis podem gerenciar a assinatura.');
    return context;
  }
  const body={type:'object',additionalProperties:false};
  app.get('/v1/portal/assinatura',async(request,reply)=>{
    const context=await contextFor(request,reply);
    const {data,error}=await context.supabase.rpc('billing_status',{p_organization_id:context.account.organizacao.id});
    if(error)throw fail(503,'Não foi possível consultar a assinatura.');
    return {assinatura:data,planos:Object.keys(config.prices),tax:config.tax,modo:config.live?'live':'test'};
  });
  app.post('/v1/portal/assinatura/checkout',{schema:{body:{...body,required:['plano'],properties:{plano:{type:'string',pattern:'^[a-z0-9][a-z0-9_-]{0,49}$'}}}},config:{rateLimit:{max:10,timeWindow:'1 minute'}}},async(request,reply)=>{
    const context=await contextFor(request,reply,true),organization=context.account.organizacao.id,plan=request.body.plano;
    if(!Object.hasOwn(config.prices,plan))throw fail(400,'Plano indisponível.');
    let state;try{state=await store.call('reserve',{organization,plan});}catch(error){
      if(error.code==='22023')throw fail(409,'Já existe uma assinatura ou checkout em andamento. Use o portal de cobrança.');
      throw error;
    }
    if(!state.customer_id){
      const customer=await stripe.customers.create({metadata:{saniflowOrganization:organization}},{idempotencyKey:`saniflow-customer-${organization}`});
      state=await store.call('customer',{organization,customer:customer.id});
    }
    let session;
    if(state.checkout_id)session=await stripe.checkout.sessions.retrieve(state.checkout_id);
    else{
      const price=await stripe.prices.retrieve(config.prices[plan]);
      if(!price.active||price.type!=='recurring'||price.currency!=='brl'||price.livemode!==config.live)throw fail(409,'O preço precisa estar ativo, recorrente, em BRL e no ambiente correto.');
      const suffix=createHash('sha256').update(state.checkout_intent).digest().subarray(0,8).toString('hex').replace(/[0-9]/g,letter=>String.fromCharCode(97+Number(letter))).slice(0,8);
      session=await stripe.checkout.sessions.create({mode:'subscription',customer:state.customer_id,
        line_items:[{price:price.id,quantity:1}],client_reference_id:organization,
        subscription_data:{metadata:{saniflowOrganization:organization}},
        automatic_tax:{enabled:config.tax},customer_update:{address:'auto'},
        expires_at:state.checkout_expires_at,integration_identifier:`saniflow_subscription_${suffix}`,
        success_url:config.returnUrl,cancel_url:config.returnUrl},
      {idempotencyKey:`saniflow-checkout-${state.checkout_intent}`});
      await store.call('checkout',{organization,intent:state.checkout_intent,checkout:session.id});
    }
    if(session.status!=='open'||!session.url)throw fail(409,'Este checkout já foi concluído ou expirou. Atualize a assinatura.');
    return {url:session.url};
  });
  app.post('/v1/portal/assinatura/portal',{schema:{body},config:{rateLimit:{max:10,timeWindow:'1 minute'}}},async(request,reply)=>{
    const context=await contextFor(request,reply,true);
    const state=await store.call('get',{organization:context.account.organizacao.id});
    if(!state.customer_id)throw fail(409,'Esta empresa ainda não possui cadastro de cobrança.');
    const portal=await stripe.billingPortal.sessions.create({customer:state.customer_id,return_url:config.returnUrl});
    return {url:portal.url};
  });
  app.get('/v1/portal/assinatura/faturas',async(request,reply)=>{
    const context=await contextFor(request,reply),state=await store.call('get',{organization:context.account.organizacao.id});
    if(!state.customer_id)return {faturas:[]};
    const invoices=await stripe.invoices.list({customer:state.customer_id,limit:20});
    return {faturas:invoices.data.map(invoice=>({id:invoice.id,status:invoice.status,total:invoice.total,
      moeda:invoice.currency,criadaEm:invoice.created,url:invoice.hosted_invoice_url,pdf:invoice.invoice_pdf}))};
  });
  // Scope preserves the exact signed bytes only for this webhook.
  await app.register(async webhook=>{
    webhook.removeContentTypeParser('application/json');
    webhook.addContentTypeParser('application/json',{parseAs:'buffer'},(_request,buffer,done)=>done(null,buffer));
    webhook.post('/v1/stripe/webhook',{bodyLimit:256*1024,config:{rateLimit:{max:300,timeWindow:'1 minute'}}},async(request,reply)=>{
      let event;try{event=stripe.webhooks.constructEvent(request.body,request.headers['stripe-signature'],env.STRIPE_WEBHOOK_SECRET,300);}catch{throw fail(400,'Assinatura do webhook inválida.');}
      if(event.livemode!==config.live||event.account||event.api_version!==STRIPE_API_VERSION)throw fail(400,'Ambiente ou versão do webhook incompatível.');
      if(!STRIPE_EVENTS.has(event.type))return {ignorado:true};
      const object=event.data.object;
      let customer=resourceId(object.customer),subscription,subscriptionId;
      if(event.type.startsWith('customer.subscription.'))subscriptionId=object.id;
      else if(event.type.startsWith('checkout.session.')){
        if(object.mode!=='subscription'||object.payment_status!=='paid')return {ignorado:true};
        subscriptionId=resourceId(object.subscription);
      }else if(event.type.startsWith('invoice.')){
        subscriptionId=resourceId(object.parent?.subscription_details?.subscription);
      }else if(event.type==='charge.dispute.created'||event.type==='radar.early_fraud_warning.created'){
        const charge=await stripe.charges.retrieve(resourceId(object.charge));customer=resourceId(charge.customer);
      }
      if(!customer)return {ignorado:true};
      const payload={id:event.id,type:event.type,created:event.created,customer,
        risk:['charge.dispute.created','charge.refunded','radar.early_fraud_warning.created'].includes(event.type)};
      const reserved=await store.call('event_begin',payload);
      if(reserved.ignored||reserved.duplicate)return {recebido:true};
      payload.lease=reserved.lease;
      if(subscriptionId){
        subscription=await stripe.subscriptions.retrieve(subscriptionId);
        if(resourceId(subscription.customer)!==customer)throw fail(400,'Vínculo de cobrança incompatível.');
      }
      if(subscription){
        const item=subscription.items?.data?.[0];
        Object.assign(payload,{subscription:subscription.id,status:subscription.status,price:resourceId(item?.price),
          periodEnd:item?.current_period_end??null,cancelAtPeriodEnd:subscription.cancel_at_period_end});
      }
      await store.call('event',payload);
      return {recebido:true};
    });
  });
}
