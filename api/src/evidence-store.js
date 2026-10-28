import { databaseConfiguration } from './postgres/database.js';
import pg from 'pg';

export function evidenceStoreConfiguration(env){
  if(!env.EVIDENCE_DATABASE_URL)return null;
  let url,username;
  try{url=new URL(env.EVIDENCE_DATABASE_URL);username=decodeURIComponent(url.username);}catch{throw new Error('EVIDENCE_DATABASE_URL inválida.');}
  if(!['postgres:','postgresql:'].includes(url.protocol)||username!=='saniflow_evidence_validator'||!url.password||url.search||url.hash)throw new Error('EVIDENCE_DATABASE_URL exige a role dedicada, sem parâmetros.');
  const production=env.NODE_ENV==='production';
  if(!production&&!['localhost','127.0.0.1','[::1]'].includes(url.hostname))throw new Error('Testes de evidências exigem Postgres localhost.');
  return {connectionString:url.href,production};
}

export function postgresEvidenceStore(env,{Pool=pg.Pool}={}){
  const config=evidenceStoreConfiguration(env);
  if(!config)return null;
  const pool=new Pool({connectionString:config.connectionString,max:3,connectionTimeoutMillis:5000,idleTimeoutMillis:10000,query_timeout:10000,statement_timeout:8000,
    ssl:databaseConfiguration(config.connectionString,{...env,DATABASE_TLS:env.DATABASE_TLS??(config.production?'true':'false'),DATABASE_CA_PEM:env.EVIDENCE_DATABASE_CA_PEM||env.DATABASE_CA_PEM},{role:'saniflow_evidence_validator'}).ssl});
  pool.on('error',()=>{});
  return {
    async reserve({actorId,sessionId,unitId,visitId,id,sha256,size,capturedMillis}){
      const result=await pool.query('select app_private.reserve_evidence_upload($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::text,$7::bigint,$8::bigint) as reservation',[actorId,sessionId,unitId,visitId,id,sha256,size,capturedMillis]);
      if(!result.rows[0]?.reservation)throw new Error('A reserva do arquivo não foi confirmada.');
      return result.rows[0].reservation;
    },
    async approve({actorId,sessionId,id,sha256,size,path}){
      const result=await pool.query('select app_private.approve_evidence_upload($1::uuid,$2::uuid,$3::uuid,$4::text,$5::bigint,$6::text) as approved',[id,actorId,sessionId,sha256,size,path]);
      if(result.rows[0]?.approved?.approved!==true)throw new Error('A aprovação do arquivo não foi confirmada.');
    },
    close:()=>pool.end()
  };
}
