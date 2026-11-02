import pg from 'pg';
export function databaseConfiguration(url,env,{role,max=12}={}){
  const u=new URL(url);
  if(!['postgres:','postgresql:'].includes(u.protocol)||u.search||u.hash||!u.password
    ||(role&&decodeURIComponent(u.username)!==role))throw new Error('Conexão PostgreSQL inválida ou role incorreta.');
  const local=['127.0.0.1','localhost','[::1]','postgres'].includes(u.hostname);
  const ssl=env.DATABASE_TLS==='false'?false:{rejectUnauthorized:true,...(env.DATABASE_CA_PEM?{ca:env.DATABASE_CA_PEM}:{})};
  if(!ssl&&!local)throw new Error('TLS PostgreSQL é obrigatório fora do host/rede Compose local.');
  return {connectionString:url,max,connectionTimeoutMillis:5000,idleTimeoutMillis:10000,statement_timeout:10000,query_timeout:12000,ssl};
}
export function databasePool(url,env,options={}){
  const pool=new pg.Pool(databaseConfiguration(url,env,options));
  pool.on('error',()=>{});
  return pool;
}
export async function transaction(pool,action){
  const c=await pool.connect();
  try{await c.query('begin');const r=await action(c);await c.query('commit');return r;}
  catch(e){await c.query('rollback').catch(()=>{});throw e;}
  finally{c.release();}
}
// A mensagem do banco não sai: pode carregar dado. Só passam os códigos que as
// próprias funções levantam (identificadores fixos em maiúsculas, como
// FIM_ANTES_DO_INICIO), que a API traduz para a pessoa.
const codigoSeguro=message=>/^[A-Z][A-Z0-9_]{2,63}$/.test(String(message||''));
// Banco fora do ar, pool esgotado, conexão caída ou prazo estourado: é
// indisponibilidade (503, tente de novo), não defeito da API (500).
const UNAVAILABLE_SQLSTATE=/^(08|53|57P0[1-4]|57014|58)/;
export function databaseUnavailable(e){
  if(!e||typeof e!=='object')return false;
  if(e.bancoIndisponivel===true)return true;
  if(typeof e.code==='string'&&UNAVAILABLE_SQLSTATE.test(e.code))return true;
  if(['ECONNREFUSED','ECONNRESET','ETIMEDOUT','EPIPE','ENOTFOUND','EAI_AGAIN','EHOSTUNREACH'].includes(e.code))return true;
  return /timeout exceeded when trying to connect|Connection terminated|Query read timeout|connection timeout|Client has encountered a connection error|Cannot use a pool after calling end/i.test(String(e.message||''));
}
// A requisição cujo banco falhou fica marcada pelo seu AbortSignal: a rota pode
// ter trocado o erro por uma mensagem própria, e o tratador de erros ainda
// responde 503 BANCO_INDISPONIVEL.
const unavailableSignals=new WeakSet();
export const markUnavailable=signal=>{if(signal&&typeof signal==='object')unavailableSignals.add(signal);};
export const wasUnavailable=signal=>Boolean(signal&&unavailableSignals.has(signal));
export const result=async(action,signal)=>{try{return {data:await action(),error:null};}catch(e){
  const unavailable=databaseUnavailable(e);if(unavailable)markUnavailable(signal);
  return {data:null,error:{code:unavailable?'BANCO_INDISPONIVEL':e.code||'BACKEND_UNAVAILABLE',status:unavailable?503:e.statusCode||503,message:codigoSeguro(e.message)?e.message:'Operação indisponível.'}};}};
