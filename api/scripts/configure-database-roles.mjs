import pg from 'pg';
const roles={API_DATABASE_PASSWORD:'bopra_api',AUTH_DATABASE_PASSWORD:'bopra_auth',DOCUMENT_DATABASE_PASSWORD:'saniflow_document_validator',EVIDENCE_DATABASE_PASSWORD:'saniflow_evidence_validator',BILLING_DATABASE_PASSWORD:'saniflow_billing_worker'};
const c=new pg.Client({connectionString:process.env.MIGRATION_DATABASE_URL,ssl:process.env.DATABASE_TLS==='false'?false:{rejectUnauthorized:true}});await c.connect();
try{await c.query('begin');for(const [key,role]of Object.entries(roles)){
 const value=process.env[key];if(typeof value!=='string'||value.length<32)throw new Error('Configure '+key+' com ao menos 32 caracteres.');
 const {rows}=await c.query("select format('alter role %I login nosuperuser nocreatedb nocreaterole noinherit nobypassrls password %L',$1::text,$2::text) as sql",[role,value]);
 await c.query(rows[0].sql);
}await c.query('commit');console.log('Roles dedicadas configuradas.');}catch(e){await c.query('rollback');throw new Error('Não foi possível configurar roles dedicadas. Confira as variáveis e privilégios do operador.');}finally{await c.end();}
