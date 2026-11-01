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

// A1 (auditoria de 01/11/2026): o login conta só as falhas da conta, zera a
// contagem no sucesso e responde com atraso progressivo, nunca com bloqueio
// longo. Até `free` falhas seguidas não há espera; depois cada falha dobra a
// espera, de `baseMs` até `maxMs`. Senha errada vinda de muitos IPs não tranca
// a dona por 15 minutos: ela espera no máximo `maxMs` e, ao acertar, a
// contagem volta a zero. A força bruta continua contida: passadas as falhas
// livres, uma tentativa por vez e no máximo uma por `maxMs` por conta, além do
// limite por IP. As falhas expiram `windowMs` depois da última.
// Uso: check() antes de conferir a senha; depois, failure() ou success();
// release() (no onResponse) devolve a vaga de uma tentativa sem veredito.
const pendingKey=Symbol('failureLimiter');
export function failureLimiter({free=5,baseMs=1000,maxMs=60*1000,windowMs=15*60*1000,capacity=10000,now=Date.now,field='email',keyOf=request=>request.body?.[field]}={}){
  const entries=new Map(),secret=randomBytes(32);
  const tooMany=(reply,ms)=>{
    reply.header('Retry-After',String(Math.max(1,Math.ceil(ms/1000))));
    return Object.assign(new Error('Muitas tentativas. Aguarde alguns segundos e tente novamente.'),{statusCode:429,codigo:'AGUARDE'});
  };
  const fresh=()=>({count:0,pending:0,until:0,expires:0});
  function entryFor(key,timestamp){
    let entry=entries.get(key);
    if(entry&&entry.expires<=timestamp&&entry.pending===0){entries.delete(key);entry=null;}
    if(!entry){
      if(entries.size>=capacity)for(const [id,value] of entries)if(value.expires<=timestamp&&value.pending===0)entries.delete(id);
      // Memória cheia de contas atacadas: sai a mais antiga, nunca a atual.
      if(entries.size>=capacity)entries.delete(entries.keys().next().value);
      entry=fresh();entries.set(key,entry);
    }
    return entry;
  }
  function settle(request){
    const pending=request[pendingKey];if(!pending)return null;
    request[pendingKey]=null;
    const entry=entries.get(pending.key);
    if(entry&&entry.pending>0)entry.pending--;
    return {entry,key:pending.key};
  }
  return {
    check(request,reply){
      const value=keyOf(request);
      if(typeof value!=='string')return;
      const key=createHmac('sha256',secret).update(value.trim().toLowerCase()).digest('hex'),timestamp=now();
      const entry=entryFor(key,timestamp);
      if(entry.until>timestamp)throw tooMany(reply,entry.until-timestamp);
      // Sem rajada paralela: passadas as falhas livres, uma tentativa por vez.
      if(entry.count+entry.pending>=free&&entry.pending>0)throw tooMany(reply,baseMs);
      entry.pending++;request[pendingKey]={key};
    },
    failure(request){
      const settled=settle(request);if(!settled)return;
      const timestamp=now(),entry=settled.entry||entryFor(settled.key,timestamp);
      entry.count++;
      const extra=entry.count-free;
      entry.until=extra>0?timestamp+Math.min(maxMs,baseMs*2**Math.min(extra-1,30)):0;
      entry.expires=timestamp+windowMs;
    },
    success(request){
      const settled=settle(request);if(!settled)return;
      const entry=entries.get(settled.key);
      if(entry){entry.count=0;entry.until=0;if(entry.pending===0)entries.delete(settled.key);}
    },
    release(request){settle(request);},
    size:()=>entries.size
  };
}
