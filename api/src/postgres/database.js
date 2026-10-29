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
export const result=async action=>{try{return {data:await action(),error:null};}catch(e){return {data:null,error:{code:e.code||'BACKEND_UNAVAILABLE',status:e.statusCode||503,message:codigoSeguro(e.message)?e.message:'Operação indisponível.'}};}};
