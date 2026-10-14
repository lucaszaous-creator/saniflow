import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { randomUUID,randomBytes } from 'node:crypto';
import { buildApp } from '../src/server.js';
import { postgresBackend } from '../src/postgres/backend.js';
import { migrate } from '../scripts/migrate-postgres.mjs';
import { hashPassword,digest } from '../src/postgres/passwords.js';
import { createMailer } from '../src/postgres/mail.js';
const adminUrl=process.env.MIGRATION_DATABASE_URL;
if(!adminUrl)throw new Error('Execute somente em PostgreSQL descartável com MIGRATION_DATABASE_URL.');
const origin='http://localhost:4173',password='Native-Test!Pass123',nextPassword='New-Native!Pass456';
test('PostgreSQL próprio: migração, autenticação, RLS, revogação e recuperação',async t=>{
 await migrate(adminUrl);await migrate(adminUrl);
 const admin=new pg.Pool({connectionString:adminUrl,ssl:false});t.after(()=>admin.end());
 const secret=randomBytes(32).toString('hex');
 for(const role of ['bopra_api','bopra_auth','saniflow_document_validator','saniflow_evidence_validator']){
  const q=await admin.query("select format('alter role %I login password %L',$1::text,$2::text) as sql",[role,secret]);await admin.query(q.rows[0].sql);
 }
 const dsn=role=>{const u=new URL(adminUrl);u.username=role;u.password=secret;return u.href;};
 const env={NODE_ENV:'test',DATABASE_TLS:'false',DATABASE_URL:dsn('bopra_api'),AUTH_DATABASE_URL:dsn('bopra_auth'),
  DOCUMENT_DATABASE_URL:dsn('saniflow_document_validator'),EVIDENCE_DATABASE_URL:dsn('saniflow_evidence_validator'),
  WEB_ORIGINS:origin,PASSWORD_RECOVERY_URL:origin+'/portal/',API_PUBLIC_URL:origin,COOKIE_SECURE:'false'};
 const letters=[],backend=await postgresBackend(env,{sendRecovery:async mail=>letters.push(mail)});
 const app=await buildApp({env,logger:false,backendImplementation:backend});t.after(()=>app.close());
 const ids=[randomUUID(),randomUUID()],orgs=[randomUUID(),randomUUID()];
 for(let i=0;i<2;i++){
  const result=await backend.authAdmin.createUser({id:ids[i],email:'native'+i+'@example.invalid',password});assert.equal(result.error,null);
  await admin.query('select auth.provision_organization($1,$2,$3,$4,$5)',[ids[i],orgs[i],'Empresa '+i,'native-'+orgs[i],'Pessoa '+i]);
 }
 await t.test('migrações idempotentes, senha derivada, roles sem superuser/bypass e API pronta',async()=>{
  const roles=await admin.query("select rolname,rolsuper,rolbypassrls from pg_roles where rolname in('bopra_api','bopra_auth')");
  assert.equal(roles.rowCount,2);assert.ok(roles.rows.every(r=>!r.rolsuper&&!r.rolbypassrls));
  assert.match((await admin.query('select password_hash from auth.users where id=$1',[ids[0]])).rows[0].password_hash,/^scrypt\$/);
  const response=await app.inject('/ready');assert.equal(response.statusCode,200,response.body);
 });
 const login=async i=>{const c=backend.createClient();const r=await c.auth.signInWithPassword({email:'native'+i+'@example.invalid',password});assert.equal(r.error,null);return {c,session:r.data.session};};
 let first=await login(0),other=await login(1);
 await t.test('HTTP aceita token opaco e retorna somente a organização autorizada',async()=>{
  const response=await app.inject({method:'POST',url:'/v1/acesso/entrar',payload:{email:'native0@example.invalid',senha:password}});
  assert.equal(response.statusCode,200,response.body);assert.equal(response.json().token.length,43);
  const account=await first.c.rpc('account_context');assert.equal(account.data.organizacao.id,orgs[0]);
  assert.equal((await first.c.rpc('subscription_access',{p_organization_id:orgs[1]})).error.code,'42501');
  assert.equal((await first.c.rpc('subscription_access',{p_organization_id:orgs[0]})).data.permiteOperacoes,true);
 });
 await t.test('RLS isola registros; role da API não lê senhas nem assume manutenção',async()=>{
  const api=new pg.Client({connectionString:env.DATABASE_URL,ssl:false});await api.connect();
  try{await assert.rejects(api.query('select password_hash from auth.users'),{code:'42501'});await assert.rejects(api.query('set role postgres'),{code:'42501'});}finally{await api.end();}
  const units=await first.c.from('units').select('id,name').eq('organization_id',orgs[1]);assert.deepEqual(units.data,[]);
 });
 await t.test('sessão/refresh são armazenados somente como hash; rotação e replay revogam família',async()=>{
  const row=(await admin.query('select * from auth.sessions where id=$1',[first.session.session_id])).rows[0];
  assert.equal(row.access_hash,digest(first.session.access_token));assert.ok(!JSON.stringify(row).includes(first.session.refresh_token));
  const rotated=await first.c.auth.refreshSession({refresh_token:first.session.refresh_token});assert.equal(rotated.error,null);
  assert.ok((await first.c.auth.getUser(first.session.access_token)).error);
  assert.ok((await first.c.auth.refreshSession({refresh_token:first.session.refresh_token})).error);
  assert.ok((await first.c.auth.getUser(rotated.data.session.access_token)).error);
  first=await login(0);
 });
 await t.test('recuperação não enumera, token é único e sessão temporária não lê dados',async()=>{
  const unknown=await backend.createClient().auth.resetPasswordForEmail('unknown@example.invalid');
  const known=await backend.createClient().auth.resetPasswordForEmail('native0@example.invalid');
  assert.deepEqual(unknown,known);assert.equal(letters.length,1);
  const secret=new URL(letters[0].url).hash.split('=')[1],reset=backend.createClient();
  const verification=await reset.auth.verifyOtp({type:'recovery',token_hash:secret});assert.equal(verification.error,null);
  assert.ok((await reset.rpc('account_context')).error);
  assert.ok((await backend.createClient().auth.verifyOtp({type:'recovery',token_hash:secret})).error);
  assert.equal((await reset.auth.updateUser({password:nextPassword})).error,null);
  assert.ok((await first.c.auth.getUser(first.session.access_token)).error);
  assert.equal((await other.c.auth.getUser(other.session.access_token)).error,null);
  const fresh=await backend.createClient().auth.signInWithPassword({email:'native0@example.invalid',password:nextPassword});assert.equal(fresh.error,null);
 });
 await t.test('suspensão revoga acesso e renovação imediatamente',async()=>{
  await admin.query("update public.organization_memberships set status='suspended' where user_id=$1",[ids[1]]);
  assert.ok((await other.c.auth.getUser(other.session.access_token)).error);
  assert.ok((await other.c.auth.refreshSession({refresh_token:other.session.refresh_token})).error);
 });
 await t.test('fila SMTP cifra o link e entrega por transporte configurado',async()=>{
  const authPool=new pg.Pool({connectionString:env.AUTH_DATABASE_URL,ssl:false}),sent=[];
  const mailer=await createMailer({...env,MAIL_ENCRYPTION_KEY:randomBytes(32).toString('base64'),SMTP_FROM:'Bopra <test@example.invalid>'},authPool,{transport:{sendMail:async message=>sent.push(message),close(){}}});
  try{await mailer.enqueue({email:'native@example.invalid',url:origin+'/#recovery_token=secret-value'});
   const row=(await admin.query('select payload from auth.mail_outbox order by created_at desc limit 1')).rows[0];assert.ok(!row.payload.includes('secret-value'));await mailer.drain();assert.equal(sent.length,1);assert.match(sent[0].text,/secret-value/);
  }finally{await mailer.close();await authPool.end();}
 });
});
