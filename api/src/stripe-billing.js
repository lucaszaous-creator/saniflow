import { databaseConfiguration } from './postgres/database.js';
import Stripe from 'stripe';
import pg from 'pg';
import { createHash } from 'node:crypto';

export const STRIPE_API_VERSION='2026-09-30.endive';
export const STRIPE_LOCAL_WEBHOOK_API_VERSION='2026-08-26.dahlia';
export const STRIPE_EVENTS=new Set(['checkout.session.completed','checkout.session.async_payment_succeeded',
  'customer.subscription.created','customer.subscription.updated','customer.subscription.deleted',
  'invoice.paid','invoice.payment_failed','charge.dispute.created','charge.refunded','radar.early_fraud_warning.created']);
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const resourceId=value=>typeof value==='string'?value:value?.id;
// The Portal can schedule cancel_at without setting cancel_at_period_end.
// Compare the canonical item's effective boundary; an earlier/later custom date
// does not mean cancellation at that boundary. Do not infer the original term.
const effectiveCancelAtPeriodEnd=subscription=>{
  const cancelAt=subscription.cancel_at,periodEnd=subscription.items?.data?.[0]?.current_period_end;
  return subscription.cancel_at_period_end===true||
    (Number.isSafeInteger(cancelAt)&&cancelAt>0&&Number.isSafeInteger(periodEnd)&&cancelAt===periodEnd);
};
const manager=account=>['responsavelTecnica','nutricionista','RESPONSAVEL_TECNICA','NUTRICIONISTA'].includes(account?.perfil);
const checkoutIdentifier=intent=>{
  const suffix=createHash('sha256').update(intent).digest().subarray(0,8).toString('hex')
    .replace(/[0-9]/g,letter=>String.fromCharCode(97+Number(letter))).slice(0,8);
  return `saniflow_subscription_${intent}_${suffix}`;
};
const checkoutRecoveryWindow=1900; // Stripe requires 30 min; leave time for API retries.
// Idempotency-Key do portal: UUID v4 gerado pelo navegador uma vez por clique.
const idempotencyKeyPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const idempotencyWait=15000,idempotencyPoll=150;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const canonical=value=>Array.isArray(value)?value.map(canonical)
  :value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;

export function stripeConfiguration(env){
  if(!env.STRIPE_SECRET_KEY){
    if(['STRIPE_WEBHOOK_SECRET','STRIPE_DATABASE_URL','STRIPE_PRICE_MAP'].some(key=>env[key]))throw new Error('Configuração Stripe incompleta.');
    return null;
  }
  if(!/^[sr]k_(test|live)_[A-Za-z0-9]+$/.test(env.STRIPE_SECRET_KEY))throw new Error('STRIPE_SECRET_KEY inválida.');
  const live=env.STRIPE_SECRET_KEY.includes('_live_');
  if(live&&env.NODE_ENV!=='production')throw new Error('Chave Stripe live exige produção.');
  const webhookApiVersion=env.STRIPE_WEBHOOK_API_VERSION||STRIPE_API_VERSION;
  if(webhookApiVersion!==STRIPE_API_VERSION&&!(webhookApiVersion===STRIPE_LOCAL_WEBHOOK_API_VERSION
    &&!live&&env.NODE_ENV!=='production'))throw new Error('STRIPE_WEBHOOK_API_VERSION incompatível com este ambiente.');
  if(!/^whsec_[A-Za-z0-9]+$/.test(env.STRIPE_WEBHOOK_SECRET||''))throw new Error('Configure STRIPE_WEBHOOK_SECRET.');
  let prices;try{prices=JSON.parse(env.STRIPE_PRICE_MAP||'');}catch{throw new Error('Configure STRIPE_PRICE_MAP como JSON.');}
  if(!prices||typeof prices!=='object'||Array.isArray(prices)||!Object.keys(prices).length||Object.keys(prices).length>30||
    Object.entries(prices).some(([plan,id])=>!/^[a-z0-9][a-z0-9_-]{0,49}$/.test(plan)||typeof id!=='string'||!/^price_[A-Za-z0-9]+$/.test(id)))throw new Error('STRIPE_PRICE_MAP inválido.');
  if(env.STRIPE_AUTOMATIC_TAX&&!['true','false'].includes(env.STRIPE_AUTOMATIC_TAX))throw new Error('STRIPE_AUTOMATIC_TAX inválido.');
  const tax=env.STRIPE_AUTOMATIC_TAX==='true';
  if(tax&&env.STRIPE_TAX_REGISTRATION_CONFIRMED!=='true')throw new Error('Tax exige registro tributário confirmado.');
  const portalConfiguration=env.STRIPE_PORTAL_CONFIGURATION_ID||undefined;
  if(portalConfiguration&&!/^bpc_[A-Za-z0-9]+$/.test(portalConfiguration))throw new Error('STRIPE_PORTAL_CONFIGURATION_ID inválido.');
  let base;try{base=new URL(env.STRIPE_PORTAL_RETURN_URL||'');}catch{throw new Error('STRIPE_PORTAL_RETURN_URL inválida.');}
  const origins=(env.WEB_ORIGINS||'').split(',').map(value=>value.trim());
  if(!origins.includes(base.origin)||base.username||base.password||base.hash||base.search||
    (env.NODE_ENV==='production'&&base.protocol!=='https:'))throw new Error('STRIPE_PORTAL_RETURN_URL deve pertencer ao portal.');
  let database,username;
  try{database=new URL(env.STRIPE_DATABASE_URL||'');username=decodeURIComponent(database.username);}catch{throw new Error('STRIPE_DATABASE_URL inválida.');}
  if(!['postgres:','postgresql:'].includes(database.protocol)||username!=='saniflow_billing_worker'||!database.password||
     database.search||database.hash)throw new Error('STRIPE_DATABASE_URL exige role dedicado, sem parâmetros de conexão.');
  if(env.NODE_ENV!=='production'&&!['localhost','127.0.0.1','[::1]'].includes(database.hostname))throw new Error('Testes Stripe devem usar Postgres localhost.');
  return {prices,tax,live,webhookApiVersion,portalConfiguration,returnUrl:base.href,databaseUrl:database.href,production:env.NODE_ENV==='production'};
}

export function postgresBillingStore(config,env){
  const pool=new pg.Pool({connectionString:config.databaseUrl,max:5,connectionTimeoutMillis:5000,
    idleTimeoutMillis:10000,query_timeout:10000,statement_timeout:8000,
    ssl:databaseConfiguration(config.databaseUrl,{...env,DATABASE_TLS:env.DATABASE_TLS??(config.production?'true':'false'),DATABASE_CA_PEM:env.STRIPE_DATABASE_CA_PEM||env.DATABASE_CA_PEM},{role:'saniflow_billing_worker'}).ssl});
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
  // Lê o header Idempotency-Key (opcional). Grava a chave antes de chamar a
  // Stripe; a repetição recebe a resposta guardada, a mesma chave com outro
  // corpo recebe 422 e uma repetição simultânea espera a primeira terminar.
  // A chave fica presa à organização da sessão e à rota, nunca a dado pessoal.
  async function idempotent(request,reply,organization,route,run){
    const header=request.headers['idempotency-key'];
    if(header===undefined)return run(null);
    if(typeof header!=='string'||!idempotencyKeyPattern.test(header))throw fail(400,'Idempotency-Key precisa ser um UUID v4.');
    const key=header.toLowerCase();
    const reference={organization,route,key,hash:createHash('sha256').update(JSON.stringify(canonical(request.body??{}))).digest('hex')};
    const deadline=Date.now()+idempotencyWait;
    for(;;){
      const begun=await store.call('idempotency_begin',reference);
      if(begun?.estado==='divergente')throw fail(422,'Esta Idempotency-Key já foi usada com outro pedido.');
      if(begun?.estado==='concluido')return begun.resposta;
      if(begun?.estado==='novo')break;
      if(begun?.estado!=='em_andamento')throw fail(503,'Não foi possível registrar a Idempotency-Key.');
      if(Date.now()>=deadline)return reply.code(409).header('Retry-After','2')
        .send({erro:'Um pedido com esta Idempotency-Key ainda está em andamento. Tente novamente em instantes.'});
      await sleep(idempotencyPoll);
    }
    let result;
    try{result=await run(key);}
    catch(error){await store.call('idempotency_release',reference).catch(()=>{});throw error;}
    await store.call('idempotency_finish',{...reference,response:result});
    return result;
  }
  app.get('/v1/portal/assinatura',async(request,reply)=>{
    const context=await contextFor(request,reply);
    const {data,error}=await context.supabase.rpc('billing_status',{p_organization_id:context.account.organizacao.id});
    if(error)throw fail(503,'Não foi possível consultar a assinatura.');
    // billing_status traz a tolerância de 7 dias (tolerancia, toleranciaAte) e,
    // para o aviso do plano menor, o uso e o limite do plano em vigor, no mesmo
    // formato do servidor local (api/scripts/localhost-app.mjs).
    return {assinatura:data,uso:data?.uso??null,limite:data?.limite??null,planos:Object.keys(config.prices),tax:config.tax,modo:config.live?'live':'test',
      assinaturaOnline:!context.account.regiao||context.account.regiao.servicos.includes('assinaturaOnline')};
  });
  app.post('/v1/portal/assinatura/checkout',{schema:{body:{...body,required:['plano'],properties:{plano:{type:'string',pattern:'^[a-z0-9][a-z0-9_-]{0,49}$'}}}},config:{rateLimit:{max:10,timeWindow:'1 minute'}}},async(request,reply)=>{
    const context=await contextFor(request,reply,true),organization=context.account.organizacao.id,plan=request.body.plano;
    // O checkout cobra em reais: fora do Brasil a contratação é por proposta (api/src/paises.js).
    if(context.account.regiao&&!context.account.regiao.servicos.includes('assinaturaOnline'))throw fail(403,'A assinatura online vale para empresas do Brasil. Fale com a gente para contratar.');
    if(!Object.hasOwn(config.prices,plan))throw fail(400,'Plano indisponível.');
    return idempotent(request,reply,organization,'checkout',()=>startCheckout(organization,plan));
  });
  async function startCheckout(organization,plan){
    const billingCall=async(action,data)=>{
      try{return await store.call(action,data);}catch(error){
        if(['22023','40001'].includes(error.code))throw fail(409,'Já existe uma assinatura ou checkout em andamento. Atualize a assinatura.');
        throw error;
      }
    };
    let state=await billingCall('reserve',{organization,plan});
    const nativeTrial=state.status==='trialing'&&!state.subscription_id?Number(state.period_end):null;
    if(nativeTrial>Date.now()/1000&&nativeTrial<Date.now()/1000+49*3600)throw fail(409,'Sua avaliação continua ativa. A contratação estará disponível ao fim desse período; nenhuma cobrança foi antecipada.');
    if(!state.customer_id){
      const customer=await stripe.customers.create({metadata:{saniflowOrganization:organization}},{idempotencyKey:`saniflow-customer-${organization}`});
      state=await store.call('customer',{organization,customer:customer.id});
    }
    const validateSession=session=>{
      if(resourceId(session.customer)!==state.customer_id||session.client_reference_id!==organization
        ||session.mode!=='subscription'||session.livemode!==config.live)throw fail(503,'Vínculo de checkout incompatível.');
    };
    const reconcile=async()=>{
      let cursor,found;
      for(let page=0;page<10;page++){
        const sessions=await stripe.checkout.sessions.list({customer:state.customer_id,limit:100,
          ...(cursor?{starting_after:cursor}:{})});
        for(const candidate of sessions.data){
          if(resourceId(candidate.customer)!==state.customer_id)throw fail(503,'Vínculo de checkout incompatível.');
          // Baseline sessions have only an eight-letter hash, without UUID
          // metadata. Even one such session cannot prove which intent owns it:
          // a collision or a lost/replaced local intent is indistinguishable.
          // Never infer "uncreated", rotate, bind, or replay changed create
          // parameters while an ambiguous legacy session exists for Customer.
          if(/^saniflow_subscription_[a-z]{8}$/.test(candidate.integration_identifier||'')){
            validateSession(candidate);
            throw fail(503,'Checkout legado requer reconciliação administrativa antes de iniciar nova cobrança.');
          }
          if(candidate.integration_identifier!==checkoutIdentifier(state.checkout_intent))continue;
          validateSession(candidate);
          if(candidate.metadata?.saniflowCheckoutIntent!==state.checkout_intent)throw fail(503,'Identidade da intenção de checkout incompatível.');
          if(found)throw fail(503,'Não foi possível reconciliar o checkout.');
          found=candidate;
        }
        if(!sessions.has_more)return found;
        cursor=sessions.data.at(-1)?.id;
        if(!cursor)break;
      }
      // Never rotate an uncertain intent after a partial or failed lookup.
      throw fail(503,'Não foi possível reconciliar o checkout.');
    };
    let session;
    for(let attempt=0;attempt<3;attempt++){
      const needsReconciliation=!state.checkout_id&&(state.checkout_plan!==plan
        ||state.checkout_expires_at<=Math.floor(Date.now()/1000)+checkoutRecoveryWindow);
      if(state.checkout_id){
        session=await stripe.checkout.sessions.retrieve(state.checkout_id);
        if(session.id!==state.checkout_id)throw fail(503,'Vínculo de checkout incompatível.');
        validateSession(session);
      }else{
        // A fresh TTL can also belong to a pre210 lost ACK. Look up before
        // create, since its old idempotency key used different parameters.
        session=await reconcile();
        if(session)await billingCall('checkout',{organization,intent:state.checkout_intent,checkout:session.id});
      }
      if(session?.status==='open'&&session.url){
        if(state.checkout_plan!==plan)throw fail(409,'Já existe um checkout aberto para outro plano. Aguarde sua expiração antes de trocar.');
        return {url:session.url};
      }
      if(session?.status==='complete'&&(!['canceled','incomplete_expired'].includes(state.status)
        ||resourceId(session.subscription)!==state.subscription_id)){
        throw fail(409,'Checkout concluído. Aguarde a confirmação da assinatura e atualize a página.');
      }
      if(session&& !['complete','expired'].includes(session.status))throw fail(503,'Estado de checkout indisponível.');
      if(session||needsReconciliation){
        if(!session&&state.checkout_creation_intent){
          // An expired lease proves only that the worker stopped responding,
          // not that Stripe never created its session. A paused process or a
          // late provider outcome may outlive the local timeout/lease.
          const leaseActive=Date.parse(state.checkout_creation_until)>Date.now();
          throw fail(leaseActive?409:503,leaseActive?'Um checkout está sendo criado. Aguarde a confirmação da tentativa.':
            'Criação de checkout sem confirmação. Reconcilie a tentativa antes de iniciar nova cobrança.');
        }
        state=await billingCall('renew_checkout',{organization,plan,intent:state.checkout_intent,
          reason:session?(session.status==='complete'?'terminal':'expired'):'uncreated',
          ...(session?{checkout:session.id,subscription:resourceId(session.subscription)}:{})});
        session=undefined;
        continue;
      }
      const price=await stripe.prices.retrieve(config.prices[plan]);
      if(!price.active||price.type!=='recurring'||price.currency!=='brl'||price.livemode!==config.live)throw fail(409,'O preço precisa estar ativo, recorrente, em BRL e no ambiente correto.');
      state=await billingCall('checkout_begin',{organization,plan,intent:state.checkout_intent});
      if(state.checkout_id)continue;
      session=await stripe.checkout.sessions.create({mode:'subscription',customer:state.customer_id,
        line_items:[{price:price.id,quantity:1}],client_reference_id:organization,
        metadata:{saniflowCheckoutIntent:state.checkout_intent},
        subscription_data:{metadata:{saniflowOrganization:organization},...(nativeTrial>Date.now()/1000?{trial_end:nativeTrial}:{})},
        automatic_tax:{enabled:config.tax},customer_update:{address:'auto'},
        expires_at:state.checkout_expires_at,integration_identifier:checkoutIdentifier(state.checkout_intent),
        success_url:config.returnUrl,cancel_url:config.returnUrl},
      {idempotencyKey:`saniflow-checkout-${state.checkout_intent}`});
      validateSession(session);
      await billingCall('checkout',{organization,intent:state.checkout_intent,checkout:session.id});
      if(session.status==='open'&&session.url)return {url:session.url};
      throw fail(409,'Este checkout já foi concluído ou expirou. Atualize a assinatura.');
    }
    throw fail(409,'O checkout está sendo atualizado. Tente novamente.');
  }
  app.post('/v1/portal/assinatura/portal',{schema:{body},config:{rateLimit:{max:10,timeWindow:'1 minute'}}},async(request,reply)=>{
    const context=await contextFor(request,reply,true),organization=context.account.organizacao.id;
    return idempotent(request,reply,organization,'portal',async key=>{
      const state=await store.call('get',{organization});
      if(!state.customer_id)throw fail(409,'Esta empresa ainda não possui cadastro de cobrança.');
      // A mesma chave vai à Stripe, presa à organização (as chaves da Stripe valem para a conta inteira).
      const portal=await stripe.billingPortal.sessions.create({customer:state.customer_id,return_url:config.returnUrl,
        ...(config.portalConfiguration?{configuration:config.portalConfiguration}:{})},
        ...(key?[{idempotencyKey:`saniflow-portal-${organization}-${key}`}]:[]));
      return {url:portal.url};
    });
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
      if(event.livemode!==config.live||event.account||event.api_version!==config.webhookApiVersion)throw fail(400,'Ambiente ou versão do webhook incompatível.');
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
      let reserved;
      try{reserved=await store.call('event_begin',payload);}
      catch(error){
        // C3: outra entrega do mesmo cliente segura o lease. Não é falha nem
        // sucesso: 409 com Retry-After para a Stripe reenviar. Nunca 200 aqui,
        // porque se a primeira entrega falhar depois o efeito se perderia.
        if(error?.code==='55P03')return reply.code(409).header('Retry-After','5')
          .send({erro:'Outro evento deste cliente está em processamento. Reenvie em instantes.'});
        throw error;
      }
      if(reserved.ignored||reserved.duplicate)return {recebido:true};
      payload.lease=reserved.lease;
      if(subscriptionId){
        subscription=await stripe.subscriptions.retrieve(subscriptionId);
        if(resourceId(subscription.customer)!==customer)throw fail(400,'Vínculo de cobrança incompatível.');
      }
      if(subscription){
        const item=subscription.items?.data?.[0];
        Object.assign(payload,{subscription:subscription.id,status:subscription.status,price:resourceId(item?.price),
          periodEnd:item?.current_period_end??null,cancelAtPeriodEnd:effectiveCancelAtPeriodEnd(subscription)});
      }
      await store.call('event',payload);
      return {recebido:true};
    });
  });
}
