// Offline configuration gate. No network requests, deployment or purchases.
import { validateEnvironment } from '../src/environment.js';
import { databaseConfiguration } from '../src/postgres/database.js';
import { lstat } from 'node:fs/promises';
import { resolve, relative, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';

export function deploymentChecks(env) {
  const checks=[];
  const check=(id,ok)=>checks.push({id,ok:Boolean(ok)});
  let environment=false;try {validateEnvironment(env);environment=true;}catch{}
  check('api_origins_postgres_tls',environment&&env.NODE_ENV==='production');
  check('secure_cookies',env.COOKIE_SECURE!=='false');
  check('encrypted_recovery_mail',Boolean(env.SMTP_HOST&&env.SMTP_FROM)&&Buffer.from(env.MAIL_ENCRYPTION_KEY||'','base64').length===32);
  try {const recovery=new URL(env.PASSWORD_RECOVERY_URL);check('recovery_url',recovery.protocol==='https:'&&!recovery.search&&!recovery.hash&&!recovery.username&&!recovery.password&&(env.WEB_ORIGINS||'').split(',').map(x=>x.trim()).includes(recovery.origin));}catch{check('recovery_url',false);}
  check('restricted_stripe_live_key',/^rk_live_[A-Za-z0-9]{20,}$/.test(env.STRIPE_SECRET_KEY||''));
  check('stripe_webhook_secret',/^whsec_[A-Za-z0-9]{20,}$/.test(env.STRIPE_WEBHOOK_SECRET||''));
  check('stripe_webhook_version',env.STRIPE_WEBHOOK_API_VERSION==='2026-09-30.endive');
  let prices=false;try {const map=JSON.parse(env.STRIPE_PRICE_MAP);prices=['essencial','profissional','rede'].every(id=>/^price_[A-Za-z0-9]+$/.test(map[id]))&&new Set(Object.values(map)).size===3&&Object.keys(map).length===3;}catch{}
  check('commercial_price_catalog',prices);
  check('stripe_portal_configuration',/^bpc_[A-Za-z0-9]+$/.test(env.STRIPE_PORTAL_CONFIGURATION_ID||''));
  for(const [key,role] of Object.entries({DATABASE_URL:'bopra_api',AUTH_DATABASE_URL:'bopra_auth',DOCUMENT_DATABASE_URL:'saniflow_document_validator',EVIDENCE_DATABASE_URL:'saniflow_evidence_validator',STRIPE_DATABASE_URL:'saniflow_billing_worker'})){
    let valid=false;try{databaseConfiguration(env[key],env,{role});valid=true;}catch{}
    check('dedicated_'+key.toLowerCase(),valid);
  }
  check('private_metrics_token',/^[A-Za-z0-9_-]{32,256}$/.test(env.METRICS_TOKEN||''));
  // Human operational proofs belong to the release manifest; configuration alone
  // cannot prove SMTP, DNS, backup restoration, store approval or VPS capacity.
  return {ok:checks.every(x=>x.ok),scope:'offline configuration only; not deployment approval',checks};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{
    const index=process.argv.indexOf('--env'),input=process.argv[index+1];
    if(index<0||!input||!isAbsolute(input))throw new Error();
    const path=resolve(input),root=resolve(new URL('../../',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1'));
    const inside=relative(root,path);
    if(!inside.startsWith('..')&&!isAbsolute(inside))throw new Error();
    const info=await lstat(path);if(!info.isFile()||info.isSymbolicLink()||info.size>65536)throw new Error();
    process.loadEnvFile(path);
    const result=deploymentChecks(process.env);
    process.stdout.write(JSON.stringify(result,null,2)+'\n');process.exitCode=result.ok?0:1;
  }catch{process.stderr.write('Informe --env com arquivo regular absoluto fora do checkout. Nenhum segredo foi exibido.\n');process.exitCode=2;}
}
