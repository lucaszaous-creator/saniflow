import { pruneExpiredAuth } from '../src/postgres/maintenance.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { PDFDocument } from 'pdf-lib';
import { randomUUID,randomBytes } from 'node:crypto';
import { buildApp } from '../src/server.js';
import { postgresBackend } from '../src/postgres/backend.js';
import { migrate } from '../scripts/migrate-postgres.mjs';
import { sincronizarPrecosPlanos } from '../scripts/sincronizar-precos-planos.mjs';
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
  // Sem as colunas serializadas do snapshot a API não se declara pronta.
  await admin.query('alter table public.synced_records rename column body_wire to body_wire_teste');
  try{assert.equal((await app.inject('/ready')).statusCode,503);}finally{await admin.query('alter table public.synced_records rename column body_wire_teste to body_wire');}
  assert.equal((await app.inject('/ready')).statusCode,200);
 });
 await t.test('S3/S4: FORCE RLS nas tabelas expostas e RLS nas internas, policies só para bopra_auth',async()=>{
  const exposed=await admin.query(`select c.oid::regclass::text as t,c.relforcerowsecurity as force from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where c.relkind in('r','p') and n.nspname not in('pg_catalog','information_schema')
   and (has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE'))`);
  assert.ok(exposed.rowCount>=10);assert.deepEqual(exposed.rows.filter(r=>!r.force),[]);
  const internal=['app_private.lot_code_claims','app_private.lot_ranges','app_private.lot_sequence_counters','app_private.notification_log',
   'app_private.organization_trials','auth.download_tickets','auth.mail_outbox','auth.recovery','auth.sessions','auth.used_refresh','auth.users','storage.buckets'];
  const rls=await admin.query('select c.oid::regclass::text as t from pg_class c where c.oid::regclass::text=any($1) and c.relrowsecurity',[internal]);
  assert.equal(rls.rowCount,12);
  const off=await admin.query("select c.oid::regclass::text as t from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind in('r','p') and not c.relrowsecurity and n.nspname in('public','auth','storage','app_private')");
  assert.deepEqual(off.rows,[]);
  const policies=await admin.query("select distinct unnest(roles)::text as r from pg_policies where schemaname='auth' or (schemaname='app_private' and tablename=any($1)) or (schemaname='storage' and tablename='buckets')",[['lot_code_claims','lot_ranges','lot_sequence_counters','notification_log','organization_trials']]);
  assert.deepEqual(policies.rows.map(r=>r.r),['bopra_auth']);
 });
 await t.test('O1: o deploy liga os planos aos preços do STRIPE_PRICE_MAP sem mudar limites',async()=>{
  const capacity=async()=>(await admin.query('select plan,price_id,units,members from app_private.plan_capacity order by units')).rows;
  const before=await capacity();
  const map={essencial:'price_NativeEssencial',profissional:'price_NativeProfissional',rede:'price_NativeRede'};
  await sincronizarPrecosPlanos(adminUrl,JSON.stringify(map),{ssl:false});
  await sincronizarPrecosPlanos(adminUrl,JSON.stringify(map),{ssl:false});
  const after=await capacity();
  assert.deepEqual(after.map(r=>[r.plan,r.price_id]),Object.entries(map));
  assert.deepEqual(after.map(r=>[r.plan,r.units,r.members]),before.map(r=>[r.plan,r.units,r.members]));
  await assert.rejects(sincronizarPrecosPlanos(adminUrl,'{"premium":"price_X"}',{ssl:false}),/plano desconhecido/);
  await assert.rejects(sincronizarPrecosPlanos(adminUrl,'{"rede":"preco"}',{ssl:false}),/inválido/);
  assert.deepEqual(await capacity(),after);
  await admin.query('update app_private.plan_capacity set price_id=null');
 });
 const login=async i=>{const c=backend.createClient();const r=await c.auth.signInWithPassword({email:'native'+i+'@example.invalid',password});assert.equal(r.error,null);return {c,session:r.data.session};};
 let first=await login(0),other=await login(1),downloadTicket;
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

 await t.test('PDF: upload HTTP validado, bytes privados, ticket e revogação',async()=>{
  const unit=randomUUID(),doc=randomUUID(),change=randomUUID();
  await admin.query("insert into public.units(id,organization_id,name,segment) values($1,$2,'Cozinha','restaurante')",[unit,orgs[0]]);
  const body={id:doc,unidadeId:unit,titulo:'Manual',tipo:'manual',versao:1,emitidoEmIso:'2026-01-01'};
  await admin.query("insert into public.record_versions(organization_id,entity,record_id,version,base_version,unit_id,change_id,change_type,body,submitted_body,actor_id,client_created_at,request_hash,is_deleted)values($1,'documento',$2,1,0,$3,$4,'criacao',$5,$5,$6,now(),$7,false)",[orgs[0],doc,unit,change,body,ids[0],'1'.repeat(64)]);
  await admin.query("insert into public.synced_records(organization_id,unit_id,entity,record_id,version,body,last_change_id,updated_by)values($1,$2,'documento',$3,1,$4,$5,$6)",[orgs[0],unit,doc,body,change,ids[0]]);
  const web=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:{email:'native0@example.invalid',senha:password}});
  assert.equal(web.statusCode,200,web.body);
  const headers={origin,cookie:web.cookies.map(c=>c.name+'='+c.value).join('; '),'x-csrf-token':web.cookies.find(c=>c.name==='__Host-sf_csrf').value};
  const pdf=await PDFDocument.create();pdf.addPage();const bytes=Buffer.from(await pdf.save());
  const uploaded=await app.inject({method:'POST',url:'/v1/portal/documentos/'+doc+'/arquivo',headers,payload:{nome:'manual.pdf',conteudo:bytes.toString('base64')}});
  assert.equal(uploaded.statusCode,201,uploaded.body);
  const path=uploaded.json().caminho;
  assert.ok((await first.c.storage.from('saniflow-documentos').download(path)).error);
  await admin.query("update public.synced_records set body=body||jsonb_build_object('arquivoCaminho',$2::text) where record_id=$1",[doc,path]);
  const own=await first.c.storage.from('saniflow-documentos').download(path);assert.equal(own.error,null);assert.deepEqual(Buffer.from(await own.data.arrayBuffer()),bytes);
  assert.ok((await other.c.storage.from('saniflow-documentos').download(path)).error);
  assert.ok((await other.c.storage.from('saniflow-documentos').upload(path,bytes,{contentType:'application/pdf'})).error);
  assert.ok((await first.c.storage.from('saniflow-documentos').upload(path,bytes,{contentType:'application/pdf'})).error);
  const link=await app.inject({method:'POST',url:'/v1/portal/documentos/'+doc+'/download',headers,payload:{}});
  assert.equal(link.statusCode,200,link.body);downloadTicket=new URL(link.json().url).pathname;
  const response=await app.inject(downloadTicket);assert.equal(response.statusCode,200);assert.deepEqual(response.rawPayload,bytes);
  assert.equal(response.headers['cache-control'],'no-store');
  // F10 (d): o ticket é de uso único; a segunda vez é recusada e não entrega bytes.
  const reuse=await app.inject(downloadTicket);assert.equal(reuse.statusCode,403);assert.ok(!reuse.rawPayload.includes(bytes));
  const newTicket=async()=>{const r=await app.inject({method:'POST',url:'/v1/portal/documentos/'+doc+'/download',headers,payload:{}});assert.equal(r.statusCode,200,r.body);return new URL(r.json().url).pathname;};
  // Dois pedidos ao mesmo tempo com o mesmo ticket: só um recebe o arquivo.
  const race=await newTicket();
  const statuses=(await Promise.all([app.inject(race),app.inject(race)])).map(r=>r.statusCode).sort();
  assert.deepEqual(statuses,[200,403]);
  // Ticket vencido é recusado (a limpeza periódica o apaga depois).
  const expired=await newTicket();
  await admin.query("update auth.download_tickets set expires_at=now()-interval '1 second' where token_hash=$1",[digest(expired.split('/').pop())]);
  assert.equal((await app.inject(expired)).statusCode,403);
  // Este fica sem uso: a troca de senha mais abaixo precisa revogá-lo.
  downloadTicket=await newTicket();
 });

 await t.test('snapshot preserva ordem por atualização e desempate UUID em entidades diferentes',async()=>{
  const unit=(await admin.query('select id from public.units where organization_id=$1 limit 1',[orgs[0]])).rows[0].id;
  const expected={produto:[],insumo:[]};
  for(let i=0;i<24;i++){
   const id=randomUUID(),change=randomUUID(),entity=i%2?'produto':'insumo',updated='2026-01-0'+(1+i%3)+'T00:00:00.000Z';
   expected[entity].push({id,updated});
   const body={id,unidadeId:unit,nome:'Item '+i};
   await admin.query("insert into public.record_versions(organization_id,entity,record_id,version,base_version,unit_id,change_id,change_type,body,submitted_body,actor_id,client_created_at,request_hash,is_deleted)values($1,$2,$3,1,0,$4,$5,'criacao',$6,$6,$7,$8,$9,false)",[orgs[0],entity,id,unit,change,body,ids[0],updated,'1'.repeat(64)]);
   await admin.query('insert into public.synced_records(organization_id,unit_id,entity,record_id,version,body,last_change_id,updated_by,updated_at)values($1,$2,$3,$4,1,$5,$6,$7,$8)',[orgs[0],unit,entity,id,body,change,ids[0],updated]);
  }
  const snapshot=await first.c.rpc('portal_snapshot_json');assert.equal(snapshot.error,null);
  for(const [entity,items] of Object.entries(expected)){
   items.sort((a,b)=>b.updated.localeCompare(a.updated)||a.id.localeCompare(b.id));
   assert.deepEqual(snapshot.data.registros[entity].map(r=>r.id),items.map(r=>r.id));
  }
 });
 await t.test('membro próprio: provisionamento real, replay e limite do tenant',async()=>{
  const web=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:{email:'native0@example.invalid',senha:password}});
  assert.equal(web.statusCode,200,web.body);
  const headers={origin,cookie:web.cookies.map(c=>c.name+'='+c.value).join('; '),'x-csrf-token':web.cookies.find(c=>c.name==='__Host-sf_csrf').value};
  const payload={operacaoId:randomUUID(),nome:'Pessoa da equipe',email:'member-native@example.invalid',senha:password,perfil:'equipeCozinha',unidades:[]};
  const response=await app.inject({method:'POST',url:'/v1/portal/membros',headers,payload});
  assert.equal(response.statusCode,200,response.body);
  const replay=await app.inject({method:'POST',url:'/v1/portal/membros',headers,payload});
  assert.deepEqual(replay.json(),response.json());
  assert.equal((await backend.createClient().auth.signInWithPassword({email:payload.email,password})).error,null);
  assert.equal((await admin.query('select count(*)::int as n from public.organization_memberships where organization_id=$1',[orgs[0]])).rows[0].n,2);
 });
 await t.test('sessão/refresh são armazenados somente como hash; rotação e replay revogam família',async()=>{
  const row=(await admin.query('select * from auth.sessions where id=$1',[first.session.session_id])).rows[0];
  assert.equal(row.access_hash,digest(first.session.access_token));assert.ok(!JSON.stringify(row).includes(first.session.refresh_token));
  const rotated=await first.c.auth.refreshSession({refresh_token:first.session.refresh_token});assert.equal(rotated.error,null);
  assert.ok((await first.c.auth.getUser(first.session.access_token)).error);
  const concurrent=await backend.createClient().auth.refreshSession({refresh_token:first.session.refresh_token});assert.deepEqual(concurrent.data.session,rotated.data.session);
  await new Promise(resolve=>setTimeout(resolve,5100));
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
  assert.equal((await app.inject(downloadTicket)).statusCode,403);
  assert.equal((await other.c.auth.getUser(other.session.access_token)).error,null);
  const fresh=await backend.createClient().auth.signInWithPassword({email:'native0@example.invalid',password:nextPassword});assert.equal(fresh.error,null);
 });
 await t.test('suspensão revoga acesso e renovação imediatamente',async()=>{
  await admin.query("update public.organization_memberships set status='suspended' where user_id=$1",[ids[1]]);
  assert.ok((await other.c.auth.getUser(other.session.access_token)).error);
  assert.ok((await other.c.auth.refreshSession({refresh_token:other.session.refresh_token})).error);
 });

 await t.test('limpeza remove credenciais vencidas e preserva sessão ativa',async()=>{
  const expired=randomUUID();
  await admin.query("insert into auth.sessions(id,user_id,not_after,access_hash,refresh_hash,access_expires_at) values($1,$2,now()-interval '1 day',$3,$4,now()-interval '1 day')",[expired,ids[0],digest(randomUUID()),digest(randomUUID())]);
  await admin.query("insert into auth.used_refresh(hash,session_id,expires_at) values($1,$2,now()-interval '1 day')",[digest(randomUUID()),expired]);
  await admin.query("insert into auth.mail_outbox(payload,created_at)values('expired',now()-interval '2 days')");
  const live=backend.createClient();const signed=await live.auth.signInWithPassword({email:'native0@example.invalid',password:nextPassword});assert.equal(signed.error,null);
  const authPool=new pg.Pool({connectionString:env.AUTH_DATABASE_URL,ssl:false});
  try{await pruneExpiredAuth(authPool);}finally{await authPool.end();}
  assert.equal((await admin.query('select 1 from auth.sessions where id=$1',[expired])).rowCount,0);
  assert.equal((await admin.query('select 1 from auth.used_refresh where session_id=$1',[expired])).rowCount,0);
  assert.equal((await admin.query("select 1 from auth.mail_outbox where payload='expired'")).rowCount,0);
  assert.equal((await live.auth.getUser(signed.data.session.access_token)).error,null);
 });
 await t.test('avaliação expirada mantém leitura e bloqueia escrita sem reiniciar prazo',async()=>{
  const client=backend.createClient();assert.equal((await client.auth.signInWithPassword({email:'native0@example.invalid',password:nextPassword})).error,null);
  await admin.query("update app_private.billing_accounts set period_end=extract(epoch from now())::bigint-1 where organization_id=$1",[orgs[0]]);
  assert.equal((await client.rpc('subscription_access',{p_organization_id:orgs[0]})).data.permiteOperacoes,false);
  assert.equal((await client.rpc('account_context')).error,null);
  const unit=(await admin.query('select id,version from public.units where organization_id=$1 limit 1',[orgs[0]])).rows[0];
  const denied=await client.rpc('save_portal_unit',{p_organization_id:orgs[0],p_id:unit.id,p_request_id:randomUUID(),p_base_version:Number(unit.version),p_body:{nome:'Outra cozinha',segmento:'restaurante',fuso:'America/Sao_Paulo'}});
  assert.equal(denied.error.code,'P4020');
 });
 await t.test('fila SMTP cifra o link e entrega por transporte configurado',async()=>{
  const authPool=new pg.Pool({connectionString:env.AUTH_DATABASE_URL,ssl:false}),sent=[];
  const mailer=await createMailer({...env,MAIL_ENCRYPTION_KEY:randomBytes(32).toString('base64'),SMTP_FROM:'Bopra <test@example.invalid>'},authPool,{transport:{sendMail:async message=>sent.push(message),close(){}}});
  try{await mailer.enqueue({email:'native@example.invalid',url:origin+'/#recovery_token=secret-value'});
   const row=(await admin.query('select payload from auth.mail_outbox order by created_at desc limit 1')).rows[0];assert.ok(!row.payload.includes('secret-value'));await mailer.drain();assert.equal(sent.length,1);assert.match(sent[0].text,/secret-value/);
  }finally{await mailer.close();await authPool.end();}
 });
});
