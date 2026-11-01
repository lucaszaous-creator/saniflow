import { databaseConfiguration } from './postgres/database.js';
import pg from 'pg';

export function documentStoreConfiguration(env){
  if(!env.DOCUMENT_DATABASE_URL)return null;
  let url,username;
  try{url=new URL(env.DOCUMENT_DATABASE_URL);username=decodeURIComponent(url.username);}catch{throw new Error('DOCUMENT_DATABASE_URL inválida.');}
  if(!['postgres:','postgresql:'].includes(url.protocol)||username!=='saniflow_document_validator'||!url.password||url.search||url.hash)throw new Error('DOCUMENT_DATABASE_URL exige a role dedicada, sem parâmetros.');
  const production=env.NODE_ENV==='production';
  if(!production&&!['localhost','127.0.0.1','[::1]'].includes(url.hostname))throw new Error('Testes de documentos exigem Postgres localhost.');
  return {connectionString:url.href,production};
}

export function postgresDocumentStore(env,{Pool=pg.Pool}={}){
  const config=documentStoreConfiguration(env);
  if(!config)return null;
  const pool=new Pool({connectionString:config.connectionString,max:3,connectionTimeoutMillis:5000,
    idleTimeoutMillis:10000,query_timeout:10000,statement_timeout:8000,
    ssl:databaseConfiguration(config.connectionString,{...env,DATABASE_TLS:env.DATABASE_TLS??(config.production?'true':'false'),DATABASE_CA_PEM:env.DOCUMENT_DATABASE_CA_PEM||env.DATABASE_CA_PEM},{role:'saniflow_document_validator'}).ssl});
  pool.on('error',()=>{});
  return {async approve({actorId,organizationId,unitId,recordId,path,sha256,sessionId}){
    if(!/^[0-9a-f]{64}$/.test(sha256||''))throw new Error('Hash do documento inválido.');
    if(!sessionId)throw new Error('Sessão do documento inválida.');
    const result=await pool.query('select app_private.approve_document_upload($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::text,$6::text,$7::uuid) as approved',
      [actorId,organizationId,unitId,recordId,path,sha256,sessionId]);
    if(result.rows[0]?.approved!==true)throw new Error('A aprovação do arquivo não foi confirmada.');
  },
  // PDF repetido: caminho já aprovado com o mesmo hash para o mesmo documento,
  // conferindo sessão e permissão como a aprovação. Banco sem a migration
  // 20261101100000 responde como antes (grava outro objeto).
  async existing({actorId,organizationId,unitId,recordId,sha256,sessionId}){
    if(!/^[0-9a-f]{64}$/.test(sha256||'')||!sessionId)return null;
    try{
      const result=await pool.query('select app_private.existing_document_upload($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::text,$6::uuid) as path',
        [actorId,organizationId,unitId,recordId,sha256,sessionId]);
      const path=result.rows[0]?.path;
      return typeof path==='string'&&path.startsWith(`${organizationId}/${unitId}/${recordId}/`)?path:null;
    }catch(error){if(error.code==='42883')return null;throw error;}
  },close:()=>pool.end()};
}
