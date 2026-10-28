import { isIP } from 'node:net';
import { databaseConfiguration } from './postgres/database.js';
export function validateEnvironment(env){
  if(Object.keys(env).some(k=>k.startsWith('SUPABASE_')&&env[k]))throw new Error('Remova a configuração Supabase; este servidor usa PostgreSQL próprio.');
  databaseConfiguration(env.DATABASE_URL,env,{role:'bopra_api'});
  databaseConfiguration(env.AUTH_DATABASE_URL,env,{role:'bopra_auth'});
  if(!env.WEB_ORIGINS||!env.PASSWORD_RECOVERY_URL)throw new Error('Configure WEB_ORIGINS e PASSWORD_RECOVERY_URL.');
  for(const value of [...env.WEB_ORIGINS.split(','),env.API_PUBLIC_URL].filter(Boolean)){
    let url;try{url=new URL(value.trim());}catch{throw new Error('Origem inválida.');}
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||url.pathname!=='/')throw new Error('Configure origens sem caminho ou credenciais.');
    if(env.NODE_ENV==='production'&&(url.protocol!=='https:'||url.hostname.endsWith('.example')))throw new Error('Produção exige HTTPS e domínio real.');
  }
  if(env.NODE_ENV==='production'){
    for(const key of ['DOCUMENT_DATABASE_URL','EVIDENCE_DATABASE_URL','SMTP_HOST','SMTP_FROM','MAIL_ENCRYPTION_KEY'])if(!env[key])throw new Error('Configure '+key+'.');
    if(env.COOKIE_SECURE==='false')throw new Error('Cookies seguros obrigatórios.');
  }
  if(env.TRUSTED_PROXIES)for(const value of env.TRUSTED_PROXIES.split(',').map(v=>v.trim())){
    const [address,prefix,...extra]=value.split('/'),version=isIP(address);
    if(!version||extra.length||(prefix!==undefined&&(!/^\d+$/.test(prefix)||Number(prefix)<1||Number(prefix)>(version===4?32:128))))throw new Error('TRUSTED_PROXIES exige IPs/CIDRs explícitos.');
  }
}
