// Compatibility regression fixture only. Never imported by the production entrypoint.
import { createClient } from '@supabase/supabase-js';
import { buildApp as buildProduction } from '../../src/server.js';
import { validateEnvironment } from './legacy-environment.js';
import { scopedFetch } from '../../src/network.js';
import { authAdminConfiguration,isolatedAuthAdmin } from './legacy-admin.js';
export async function buildApp(options={}){
 const env=options.env||process.env,url=env.SUPABASE_URL?.replace(/\/+$/,''),key=env.SUPABASE_PUBLIC_KEY,fetch=options.fetchImplementation||globalThis.fetch;
 const config=authAdminConfiguration(env);
 const client=(headers={},signal)=>createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false,detectSessionInUrl:false},global:{headers,fetch:scopedFetch(url,fetch,{signal})}});
 return buildProduction({...options,environmentValidator:validateEnvironment,backendImplementation:{
   createClient:client,authAdmin:config?signal=>isolatedAuthAdmin(config,fetch,signal):null,
   ready:async signal=>{const [db,auth]=await Promise.all([client({},signal).rpc('api_readiness_v2'),scopedFetch(url,fetch,{signal})(url+'/auth/v1/settings',{headers:{apikey:key}})]);await auth.body?.cancel();return !db.error&&db.data===true&&auth.ok;}
 }});
}
