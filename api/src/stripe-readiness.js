import { databaseConfiguration } from './postgres/database.js';
import pg from 'pg';
import { stripeConfiguration } from './stripe-billing.js';

export function postgresStripeReadiness(env,{poolFactory=options=>new pg.Pool(options)}={}){
  const config=stripeConfiguration(env);
  if(!config)return null;
  const pool=poolFactory({connectionString:config.databaseUrl,max:1,
    connectionTimeoutMillis:2500,idleTimeoutMillis:10000,query_timeout:3000,statement_timeout:2500,
    ssl:databaseConfiguration(config.databaseUrl,{...env,DATABASE_TLS:env.DATABASE_TLS??(config.production?'true':'false'),DATABASE_CA_PEM:env.STRIPE_DATABASE_CA_PEM||env.DATABASE_CA_PEM},{role:'saniflow_billing_worker'}).ssl});
  pool.on('error',()=>{});
  return {
    async check(){
      try{
        const result=await pool.query("select current_user='saniflow_billing_worker' and session_user='saniflow_billing_worker' and app_private.billing_readiness() as ready");
        return result.rows.length===1&&result.rows[0].ready===true;
      }catch{return false;}
    },
    close:()=>pool.end()
  };
}
