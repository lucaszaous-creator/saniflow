import { createClient } from '@supabase/supabase-js';

import { scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import { scopedFetch } from '../../src/network.js';


const derive=promisify(scrypt);
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function authAdminConfiguration(env){
  const key=env.SUPABASE_AUTH_ADMIN_KEY;
  if(!key)return null;
  let legacy;try{legacy=JSON.parse(Buffer.from(key.split('.')[1]||'','base64url'));}catch{}
  if(!/^sb_secret_[A-Za-z0-9_-]+$/.test(key)&&!(key.split('.').length===3&&['service_role','supabase_admin'].includes(legacy?.role)))throw new Error('SUPABASE_AUTH_ADMIN_KEY deve ser uma chave administrativa Auth dedicada.');
  return {url:env.SUPABASE_URL,key};
}
export function isolatedAuthAdmin(config,fetchImplementation,signal){
  const fetch=scopedFetch(config.url,fetchImplementation,{signal});
  // Even accidental SDK calls cannot send this key to PostgREST or Storage.
  const authFetch=async(input,options)=>{
    const url=new URL(input instanceof Request?input.url:input);
    if(!/^\/auth\/v1\/admin\/users(?:\/[0-9a-f-]{36})?$/.test(url.pathname))throw fail(503,'Operação administrativa fora do escopo Auth.');
    return fetch(input,options);
  };
  return createClient(config.url,config.key,{auth:{autoRefreshToken:false,persistSession:false,detectSessionInUrl:false},global:{fetch:authFetch}}).auth.admin;
}

import { registerMembers as registerProductionMembers } from '../../src/member-management.js';
export function registerMembers(app,options){const config=authAdminConfiguration(options.env);return registerProductionMembers(app,{...options,authAdmin:config?signal=>isolatedAuthAdmin(config,options.fetchImplementation,signal):null});}
