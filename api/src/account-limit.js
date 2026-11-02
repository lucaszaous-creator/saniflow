import { createHmac, randomBytes } from 'node:crypto';

// Complementa limite por IP. Memória limitada e identificadores não são logados.
// Com `store` (postgresLimitStore, tarefa 5 do relatório de 02/11), as janelas
// ficam na tabela UNLOGGED auth.rate_limits e valem para todas as instâncias da
// API; sem ele (simulador e testes), ficam na memória do processo, como antes.
// `field` escolhe o campo do corpo que identifica a janela (e-mail por padrão;
// o aparelho da cozinha usa `aparelhoId`).
export function accountLimiter({max=10, windowMs=15*60*1000, capacity=10000, now=Date.now, field='email', store=null, scope='conta_'+field.toLowerCase()}={}){
  if(store)return async function check(request,reply){
    const value=request.body?.[field];
    if(typeof value!=='string')return;
    const {count,remainingMs}=await store.hit(scope,value.trim().toLowerCase(),windowMs);
    if(count>max){
      reply.header('Retry-After',String(Math.max(1,Math.ceil(remainingMs/1000))));
      throw Object.assign(new Error('Muitas requisições. Aguarde e tente novamente.'),{statusCode:429});
    }
  };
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
export function failureLimiter({free=5,baseMs=1000,maxMs=60*1000,windowMs=15*60*1000,capacity=10000,now=Date.now,field='email',keyOf=request=>request.body?.[field],store=null,scope='falhas_'+field.toLowerCase()}={}){
  const tooMany=(reply,ms)=>{
    reply.header('Retry-After',String(Math.max(1,Math.ceil(ms/1000))));
    return Object.assign(new Error('Muitas tentativas. Aguarde alguns segundos e tente novamente.'),{statusCode:429,codigo:'AGUARDE'});
  };
  if(store)return postgresFailureLimiter({free,baseMs,maxMs,windowMs,keyOf,store,scope,tooMany});
  const entries=new Map(),secret=randomBytes(32);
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

// Mesmas regras de failureLimiter, com o estado em auth.rate_limits: cada passo
// trava a linha da conta (select ... for update) e usa o relógio do banco, para
// duas instâncias contarem juntas. Uma tentativa sem veredito (processo que
// caiu entre check e release) deixa de contar como pendente em 30 s.
function postgresFailureLimiter({free,baseMs,maxMs,windowMs,keyOf,store,scope,tooMany}){
  const settle=request=>{const pending=request[pendingKey];if(!pending)return null;request[pendingKey]=null;return pending.key;};
  const backoff=count=>{const extra=count-free;return extra>0?Math.min(maxMs,baseMs*2**Math.min(extra-1,30)):0;};
  return {
    async check(request,reply){
      const value=keyOf(request);
      if(typeof value!=='string')return;
      const key=value.trim().toLowerCase();
      await store.update(scope,key,(entry,nowMs)=>{
        if(entry.expires<=nowMs&&entry.pending===0){entry.count=0;entry.until=0;}
        if(entry.until>nowMs)throw tooMany(reply,entry.until-nowMs);
        if(entry.count+entry.pending>=free&&entry.pending>0)throw tooMany(reply,baseMs);
        entry.pending++;
        if(entry.expires<=nowMs)entry.expires=nowMs+windowMs;
      });
      request[pendingKey]={key};
    },
    async failure(request){
      const key=settle(request);if(key===null)return;
      await store.update(scope,key,(entry,nowMs)=>{
        if(entry.pending>0)entry.pending--;
        entry.count++;
        const wait=backoff(entry.count);
        entry.until=wait?nowMs+wait:0;
        entry.expires=nowMs+windowMs;
      });
    },
    async success(request){
      const key=settle(request);if(key===null)return;
      await store.update(scope,key,entry=>{if(entry.pending>0)entry.pending--;entry.count=0;entry.until=0;if(entry.pending===0)return 'delete';});
    },
    async release(request){
      const key=settle(request);if(key===null)return;
      await store.update(scope,key,entry=>{if(entry.pending>0)entry.pending--;});
    }
  };
}

// Janelas em auth.rate_limits (migration 20261102130000). A chave é HMAC do
// identificador com o segredo guardado no banco: nada pessoal na tabela, e a
// mesma chave em todas as instâncias. A limpeza apaga as janelas vencidas.
export function postgresLimitStore(pool){
  let secret=null;
  const keyFor=async value=>{
    secret??=pool.query('select secret from auth.rate_limit_secret').then(r=>{if(!r.rowCount)throw new Error('Segredo dos limitadores ausente.');return r.rows[0].secret;})
      .catch(error=>{secret=null;throw error;});
    return createHmac('sha256',await secret).update(value).digest('hex');
  };
  const ms=value=>value==null?0:Number(value);
  return {
    async hit(scope,value,windowMs){
      const r=await pool.query(`insert into auth.rate_limits(scope,key,count,expires_at) values($1,$2,1,now()+$3::int*interval '1 millisecond')
        on conflict(scope,key) do update set
          count=case when auth.rate_limits.expires_at<=now() then 1 else auth.rate_limits.count+1 end,
          expires_at=case when auth.rate_limits.expires_at<=now() then excluded.expires_at else auth.rate_limits.expires_at end
        returning count,greatest(0,extract(epoch from expires_at-now())*1000)::bigint as remaining_ms`,[scope,await keyFor(value),windowMs]);
      return {count:r.rows[0].count,remainingMs:Number(r.rows[0].remaining_ms)};
    },
    async update(scope,value,change){
      const key=await keyFor(value),c=await pool.connect();let broken;
      try{
        await c.query('begin');
        await c.query("insert into auth.rate_limits(scope,key,expires_at) values($1,$2,now()) on conflict do nothing",[scope,key]);
        const row=(await c.query(`select count,pending,(extract(epoch from blocked_until)*1000)::bigint as until,(extract(epoch from expires_at)*1000)::bigint as expires,
          (extract(epoch from now())*1000)::bigint as now_ms,pending_until<now() as stale from auth.rate_limits where scope=$1 and key=$2 for update`,[scope,key])).rows[0];
        const nowMs=Number(row.now_ms);
        const entry={count:row.count,pending:row.stale?0:row.pending,until:ms(row.until),expires:ms(row.expires)};
        const pendingBefore=entry.pending;
        let outcome;
        try{outcome=change(entry,nowMs);}catch(error){await c.query('commit');throw error;}
        if(outcome==='delete')await c.query('delete from auth.rate_limits where scope=$1 and key=$2',[scope,key]);
        else await c.query(`update auth.rate_limits set count=$3,pending=$4,blocked_until=case when $5::bigint>0 then to_timestamp($5::bigint/1000.0) end,
          expires_at=to_timestamp(greatest($6::bigint,$7::bigint)/1000.0),pending_until=case when $4::int>$8::int then now()+interval '30 seconds' else pending_until end
          where scope=$1 and key=$2`,[scope,key,entry.count,entry.pending,entry.until,entry.expires,nowMs,pendingBefore]);
        await c.query('commit');
      }catch(error){if(!error.statusCode)await c.query('rollback').catch(e=>{broken=e;});throw error;}
      finally{c.release(broken);}
    },
    // Limpeza periódica (WORKER=1): no máximo mil janelas vencidas por vez.
    prune:()=>pool.query(`delete from auth.rate_limits where ctid in(select ctid from auth.rate_limits
      where expires_at<now() and(pending=0 or pending_until<now()) and(blocked_until is null or blocked_until<now()) limit 1000)`)
  };
}
