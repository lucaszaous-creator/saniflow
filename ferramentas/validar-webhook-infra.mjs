#!/usr/bin/env node
// Valida, na instalação Docker local, a idempotência do webhook da Stripe
// (rodada de testes 2026-10-28: Teste 4 item 2c e Teste 5 C3).
// Uso: node ferramentas/validar-webhook-infra.mjs
// O segredo do webhook é lido de tmp/teste-local/etc/api.env e nunca é impresso.
import {createHmac,randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {request} from 'node:https';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const raiz=join(dirname(fileURLToPath(import.meta.url)),'..');
const URL_WEBHOOK=new URL('https://app.bopra.localhost/v1/stripe/webhook');
const SAIDA=join(raiz,'.e2e/validacao-webhook-infra.json');
const CA=join(raiz,'tmp/caddy-root.crt');

const env=Object.fromEntries(readFileSync(join(raiz,'tmp/teste-local/etc/api.env'),'utf8').split('\n')
  .map(l=>l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map(([,k,v])=>[k,v.replace(/^(['"])(.*)\1$/,'$2')]));
const segredo=env.STRIPE_WEBHOOK_SECRET,versao=env.STRIPE_WEBHOOK_API_VERSION;
if(!segredo||!versao)throw new Error('STRIPE_WEBHOOK_SECRET ou STRIPE_WEBHOOK_API_VERSION ausente no api.env.');
const livemode=(env.STRIPE_SECRET_KEY||'').includes('_live_');

// CA local do Caddy, exportada como em infra/deploy/README.md ("Teste local").
if(!existsSync(CA)){mkdirSync(dirname(CA),{recursive:true});
  execFileSync('docker',['cp','saniflow-proxy-1:/data/caddy/pki/authorities/local/root.crt',CA]);}
const ca=readFileSync(CA);

const sql=q=>execFileSync('docker',['exec','saniflow-postgres-1','psql','-U','postgres','-d','bopra','-Atc',q],{encoding:'utf8'}).trim();
const linhas=id=>{if(!/^evt_[A-Za-z0-9]+$/.test(id))throw new Error('id inválido');
  return Number(sql(`select count(*) from app_private.billing_events where event_id='${id}'`));};

function enviar(corpo){
  const ts=Math.floor(Date.now()/1000),v1=createHmac('sha256',segredo).update(`${ts}.${corpo}`).digest('hex');
  return new Promise((ok,erro)=>{
    const req=request(URL_WEBHOOK,{method:'POST',ca,headers:{'content-type':'application/json',
      'content-length':Buffer.byteLength(corpo),'stripe-signature':`t=${ts},v1=${v1}`}},res=>{
      let b='';res.setEncoding('utf8');res.on('data',c=>b+=c);
      res.on('end',()=>{let j;try{j=JSON.parse(b);}catch{j=b;}ok({status:res.statusCode,corpo:j});});});
    req.on('error',erro);req.end(corpo);});
}

const evento=customer=>{const id='evt_val'+randomBytes(9).toString('hex');
  return {id,corpo:JSON.stringify({id,object:'event',type:'charge.refunded',api_version:versao,livemode,
    created:Math.floor(Date.now()/1000),pending_webhooks:1,request:{id:null,idempotency_key:null},
    data:{object:{id:'ch_val'+randomBytes(6).toString('hex'),object:'charge',customer,refunded:true}}})};};

const contas=sql('select organization_id, customer_id from app_private.billing_accounts').split('\n').filter(Boolean)
  .map(l=>{const [organizacao,customer]=l.split('|');return {organizacao,customer};});
const conta=contas.find(c=>/^cus_[A-Za-z0-9]+$/.test(c.customer||''));
if(!conta){
  console.error('Não validável: nenhuma linha de app_private.billing_accounts tem customer_id.',
    `Contas: ${JSON.stringify(contas.map(c=>({organizacao:c.organizacao,customer:c.customer||null})))}.`,
    'O webhook ignoraria o evento (event_begin devolve ignored). Nada foi enviado nem gravado.');
  process.exit(2);
}

// Rodada a: mesmo evento 2 vezes em sequência.
const a=evento(conta.customer);
const a1=await enviar(a.corpo),a2=await enviar(a.corpo);
const ra={event_id:a.id,customer:conta.customer,respostas:[a1,a2],linhas:linhas(a.id)};

// Rodada b: outro evento 2 vezes ao mesmo tempo.
const b=evento(conta.customer);
const rb_resp=await Promise.all([enviar(b.corpo),enviar(b.corpo)]);
const rb={event_id:b.id,customer:conta.customer,respostas:rb_resp,linhas:linhas(b.id)};

const st=r=>r.respostas.map(x=>x.status);
const resultado={
  't4-webhook-repetido':{teste:'Teste 4 (2c): mesmo evento entregue 2 vezes em sequência',
    achado:'Um só efeito (1 linha em billing_events) e a segunda entrega responde 200.',
    situacao:ra.linhas===1&&st(ra).every(s=>s===200)?'confirmado':'não reproduzido',evidencia:ra},
  't5-c3-webhook-simultaneo':{teste:'Teste 5 (C3): mesmo evento entregue 2 vezes ao mesmo tempo',
    achado:'Um só efeito (1 linha em billing_events); a entrega concorrente recebe 500 pelo lease por cliente.',
    situacao:rb.linhas===1&&st(rb).filter(s=>s===200).length===1&&st(rb).includes(500)?'confirmado':'não reproduzido',evidencia:rb},
};
mkdirSync(dirname(SAIDA),{recursive:true});
writeFileSync(SAIDA,JSON.stringify(resultado,null,2)+'\n');
for(const [id,r] of Object.entries(resultado))console.log(id,r.situacao,'status',st(r.evidencia).join(','),'linhas',r.evidencia.linhas);
