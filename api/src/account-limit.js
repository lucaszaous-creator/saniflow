import { createHmac, randomBytes } from 'node:crypto';

// Complementa limite por IP. Memória limitada e identificadores não são logados.
// Uma única instância da API mantém estas janelas; réplicas exigem store compartilhado.
// `field` escolhe o campo do corpo que identifica a janela (e-mail por padrão;
// o aparelho da cozinha usa `aparelhoId`).
export function accountLimiter({max=10, windowMs=15*60*1000, capacity=10000, now=Date.now, field='email'}={}){
  const entries=new Map(),secret=randomBytes(32);
  return function check(request,reply){
    const email=request.body?.[field];
    if(typeof email!=='string')return;
    const key=createHmac('sha256',secret).update(email.trim().toLowerCase()).digest('hex');
    const timestamp=now();
    let entry=entries.get(key);
    if(!entry||entry.until<=timestamp){
      if(entries.size>=capacity){
        for(const [id,value] of entries)if(value.until<=timestamp)entries.delete(id);
        if(entries.size>=capacity){
          reply.header('Retry-After','60');
          throw Object.assign(new Error('Muitas requisições. Aguarde e tente novamente.'),{statusCode:429});
        }
      }
      entry={count:0,until:timestamp+windowMs};entries.set(key,entry);
    }
    entry.count++;
    if(entry.count>max){
      reply.header('Retry-After',String(Math.max(1,Math.ceil((entry.until-timestamp)/1000))));
      throw Object.assign(new Error('Muitas requisições. Aguarde e tente novamente.'),{statusCode:429});
    }
  };
}
