import { isIP } from 'node:net';

// Valida apenas configuração; a assinatura de tokens de usuário pertence ao Auth.
export function validateEnvironment(env){
  const key=env.SUPABASE_PUBLIC_KEY||'';
  if(env.SUPABASE_SERVICE_ROLE_KEY||key.startsWith('sb_secret_'))throw new Error('Use somente uma chave pública Supabase.');
  if(!key.startsWith('sb_publishable_')){
    let payload;
    try{payload=JSON.parse(Buffer.from(key.split('.')[1]||'','base64url').toString('utf8'));}catch{}
    if(key.split('.').length!==3||payload?.role!=='anon')throw new Error('SUPABASE_PUBLIC_KEY precisa ser publishable ou JWT anon; service_role é proibida.');
  }
  const origins=(env.WEB_ORIGINS||'https://app.saniflow.com.br').split(',').map(value=>value.trim());
  for(const value of [env.SUPABASE_URL,...origins]){
    let url;
    try{url=new URL(value);}catch{throw new Error('URL de Supabase/origem inválida.');}
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||url.pathname!=='/')throw new Error('Configure URLs de origem sem credenciais, caminho ou parâmetros.');
    if(env.NODE_ENV==='production'&&url.protocol!=='https:')throw new Error('HTTPS obrigatório em produção.');
  }
  if(env.TRUSTED_PROXIES){
    for(const value of env.TRUSTED_PROXIES.split(',').map(value=>value.trim())){
      const [address,prefix,...extra]=value.split('/');
      const version=isIP(address);
      if(!version||extra.length||(prefix!==undefined&&(!/^\d+$/.test(prefix)||Number(prefix)<1||Number(prefix)>(version===4?32:128))))throw new Error('TRUSTED_PROXIES aceita apenas IPs/CIDRs explícitos, sem curinga ou /0.');
    }
  }
}
