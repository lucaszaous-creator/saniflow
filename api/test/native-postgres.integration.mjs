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
 // Cadastro só por convite: os e-mails de convite ficam aqui (a fila real está em mail.js).
 const invitations=[];
 const app=await buildApp({env,logger:false,backendImplementation:backend,notifyImplementation:async(message,options)=>{invitations.push({message,options});return true;}});t.after(()=>app.close());
 let inviteIp=0;
 const tokenOf=email=>{const letter=invitations.filter(item=>item.message.tipo==='convite'&&item.message.email===email).at(-1);assert.ok(letter,'convite para '+email);return new URL(letter.message.url).hash.replace('#convite=','');};
 const accept=(token,senha=password)=>app.inject({method:'POST',url:'/v1/web/convites/aceitar',remoteAddress:'198.18.0.'+(++inviteIp),headers:{origin},payload:{token,senha}});
 // A gestão convida e a pessoa aceita com a própria senha: devolve o membro como a antiga criação direta.
 const inviteAndAccept=async(headers,{senha,...payload})=>{
  const sent=await app.inject({method:'POST',url:'/v1/portal/convites',headers,payload});
  if(sent.statusCode!==201)return sent;
  const accepted=await accept(tokenOf(payload.email),senha);
  if(accepted.statusCode!==200)return accepted;
  const id=(await admin.query('select id from auth.users where email=$1',[payload.email])).rows[0].id,body=JSON.stringify({membro:{id}});
  return {statusCode:200,body,json:()=>JSON.parse(body)};
 };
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
  // PDF repetido: o mesmo arquivo para o mesmo documento reaproveita o objeto.
  const objects=async()=>(await admin.query("select count(*)::int as n from storage.objects where bucket_id='saniflow-documentos' and name like $1",[orgs[0]+'/'+unit+'/'+doc+'/%'])).rows[0].n;
  const repeated=await app.inject({method:'POST',url:'/v1/portal/documentos/'+doc+'/arquivo',headers,payload:{nome:'manual de novo.pdf',conteudo:bytes.toString('base64')}});
  assert.equal(repeated.statusCode,200,repeated.body);assert.equal(repeated.json().caminho,path);assert.equal(repeated.json().reaproveitado,true);
  assert.equal(await objects(),1);
  // A5: sem sessão, o corpo nem é lido: JSON quebrado é recusado pela sessão, não pelo parser.
  const anonymous=await app.inject({method:'POST',url:'/v1/portal/documentos/'+doc+'/arquivo',headers:{origin,'content-type':'application/json'},payload:'{quebrado'});
  assert.equal(anonymous.statusCode,403,anonymous.body);
  const noBearer=await app.inject({method:'POST',url:'/v1/documentos/'+doc+'/arquivo',headers:{'content-type':'application/json'},payload:'{quebrado'});
  assert.equal(noBearer.statusCode,401,noBearer.body);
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
 await t.test('resumo semanal: números da semana, unidades em atenção, preferência e envio único',async()=>{
  const [u1,u2]=[randomUUID(),randomUUID()],ms=iso=>Date.parse(iso);
  await admin.query("insert into public.units(id,organization_id,name,segment) values($1,$3,'Cozinha Norte','restaurante'),($2,$3,'Cozinha Sul','restaurante')",[u1,u2,orgs[1]]);
  const put=async(unit,entity,body)=>{const id=randomUUID(),change=randomUUID();
   await admin.query("insert into public.record_versions(organization_id,entity,record_id,version,base_version,unit_id,change_id,change_type,body,submitted_body,actor_id,client_created_at,request_hash,is_deleted)values($1,$2,$3,1,0,$4,$5,'criacao',$6,$6,$7,now(),$8,false)",[orgs[1],entity,id,unit,change,body,ids[1],'1'.repeat(64)]);
   await admin.query('insert into public.synced_records(organization_id,unit_id,entity,record_id,version,body,last_change_id,updated_by)values($1,$2,$3,$4,1,$5,$6,$7)',[orgs[1],unit,entity,id,body,change,ids[1]]);};
  await put(u1,'equipamento',{nome:'Geladeira'});await put(u2,'equipamento',{nome:'Câmara'});
  await put(u1,'visita',{encerradaEmMillis:ms('2026-10-21T15:00:00Z'),score:60});
  await put(u1,'medicao',{leitura:9,minimo:0,maximo:5,emMillis:ms('2026-10-22T15:00:00Z')});
  await put(u1,'medicao',{leitura:3,minimo:0,maximo:5,emMillis:ms('2026-10-22T16:00:00Z')});
  await put(u1,'nao_conformidade',{abertaEmMillis:ms('2026-10-20T15:00:00Z'),prazoIso:'2026-10-23',fechada:false});
  await put(u1,'lote',{codigo:'RS-001',manipuladoEmIso:'2026-10-20T10:00:00-03:00',baixaMotivo:'DESCARTE_VENCIMENTO',baixaEmMillis:ms('2026-10-24T15:00:00Z')});
  // Fora da semana: domingo anterior, no horário de Brasília.
  await put(u1,'visita',{encerradaEmMillis:ms('2026-10-19T02:00:00Z'),score:100});
  const data=(await admin.query("select app_private.weekly_digest_data($1,'2026-10-19') as d",[orgs[1]])).rows[0].d;
  assert.deepEqual([data.de,data.ate],['2026-10-19','2026-10-25']);
  assert.deepEqual(data.visitas,{encerradas:1,media:60});
  assert.deepEqual(data.naoConformidades,{abertas:1,concluidas:0,atrasadas:1});
  assert.deepEqual(data.temperaturas,{leituras:2,foraDaFaixa:1,semAcao:1});
  assert.equal(data.descartes,1);
  assert.deepEqual(data.atencao,[
   {unidade:'Cozinha Norte',motivos:['1 não conformidade atrasada','1 leitura fora da faixa sem ação','nota média de 60%']},
   {unidade:'Cozinha Sul',motivos:['nenhuma leitura de temperatura na semana']}]);
  const prefs=await other.c.rpc('my_notification_preferences',{p_organization_id:orgs[1]});
  assert.equal(prefs.error,null);assert.deepEqual(prefs.data,{temperatura:true,validades:true,semanal:true,recebe:true});
  assert.equal((await other.c.rpc('my_notification_preferences',{p_organization_id:orgs[0]})).error.code,'42501');
  assert.equal((await other.c.rpc('save_my_notification_preferences',{p_organization_id:orgs[1],p_body:{temperatura:'sim'}})).error.code,'22023');
  const saved=await other.c.rpc('save_my_notification_preferences',{p_organization_id:orgs[1],p_body:{temperatura:true,validades:true,semanal:false}});
  assert.equal(saved.error,null);assert.equal(saved.data.semanal,false);
  const recipients=async kind=>(await admin.query('select app_private.notification_recipients($1,$2) as r',[orgs[1],kind])).rows[0].r;
  assert.deepEqual(await recipients('semanal'),[]);assert.deepEqual(await recipients('validades'),['native1@example.invalid']);
  const preview=await other.c.rpc('weekly_digest_preview',{p_organization_id:orgs[1]});
  assert.equal(preview.error,null);assert.match(preview.data.de,/^\d{4}-\d{2}-\d{2}$/);
  const claim=async()=>(await admin.query("select * from app_private.claim_weekly_digest('2026-10-19')")).rows.filter(r=>r.organization_id===orgs[1]);
  const once=await claim();assert.equal(once.length,1);assert.deepEqual(once[0].destinatarios,[]);assert.equal(once[0].resumo.descartes,1);
  assert.equal((await claim()).length,0);
  await other.c.rpc('save_my_notification_preferences',{p_organization_id:orgs[1],p_body:{temperatura:true,validades:true,semanal:true}});
 });
 await t.test('gestão da consultoria: cliente, contrato, horas de visita e fornecedor com versão e escopo',async()=>{
  const org=orgs[1],c=other.c,cliente=randomUUID(),unit=randomUUID();
  await admin.query("insert into public.units(id,organization_id,name,segment) values($1,$2,'Cozinha Gestão','restaurante')",[unit,org]);
  const save=(fn,id,base,body)=>c.rpc(fn,{p_organization_id:org,p_id:id,p_base_version:base,p_body:body});
  const criado=await save('save_consultancy_client',cliente,0,{nome:' Rede Sabor ',documento:'12.345.678/0001-90',unidades:[unit]});
  assert.equal(criado.error,null,JSON.stringify(criado.error));assert.equal(criado.data.nome,'Rede Sabor');assert.deepEqual(criado.data.unidades,[unit]);
  assert.equal((await save('save_consultancy_client',cliente,0,{nome:'Outro'})).error.code,'40001');
  assert.equal((await save('save_consultancy_client',randomUUID(),0,{nome:'X',unidades:[randomUUID()]})).error.code,'22023');
  assert.equal((await save('save_consultancy_contract',randomUUID(),0,{clienteId:cliente,titulo:'Mensal',inicio:'2026-05-01',fim:'2026-04-01'})).error.message,'FIM_ANTES_DO_INICIO');
  const contrato=await save('save_consultancy_contract',randomUUID(),0,{clienteId:cliente,titulo:'Assessoria',inicio:'2026-01-01',valorMensalCentavos:350000,visitasPorMes:4,horasPorMes:12.5});
  assert.equal(contrato.error,null,JSON.stringify(contrato.error));assert.equal(Number(contrato.data.horasPorMes),12.5);
  const hoje=new Date().toISOString().slice(0,10);
  assert.equal((await save('save_consultancy_time_entry',randomUUID(),0,{clienteId:cliente,data:hoje,minutos:90,tipo:'documentacao'})).error,null);
  assert.equal((await save('save_consultancy_time_entry',randomUUID(),0,{clienteId:cliente,data:hoje,minutos:0})).error.message,'MINUTOS_INVALIDOS');
  // Visita encerrada na unidade do cliente vira horas de visita do mês.
  const visita=randomUUID(),change=randomUUID(),fim=Date.now()-60_000,body={id:visita,unidadeId:unit,iniciadaEmMillis:fim-95*60_000,encerradaEmMillis:fim,situacao:'ENCERRADA'};
  await admin.query("insert into public.record_versions(organization_id,entity,record_id,version,base_version,unit_id,change_id,change_type,body,submitted_body,actor_id,client_created_at,request_hash,is_deleted)values($1,'visita',$2,1,0,$3,$4,'criacao',$5,$5,$6,now(),$7,false)",[org,visita,unit,change,body,ids[1],'1'.repeat(64)]);
  await admin.query("insert into public.synced_records(organization_id,unit_id,entity,record_id,version,body,last_change_id,updated_by)values($1,$2,'visita',$3,1,$4,$5,$6)",[org,unit,visita,body,change,ids[1]]);
  const overview=await c.rpc('consultancy_overview',{p_organization_id:org});
  assert.equal(overview.error,null);
  const mes=overview.data.visitasPorMes.find(v=>v.clienteId===cliente);
  assert.equal(mes.visitas,1);assert.equal(mes.minutos,95);
  const fornecedor=randomUUID();
  const f=await save('save_consultancy_supplier',fornecedor,0,{nome:'Laticínios Serra',categorias:['Laticínios'],documentos:[{tipo:'Licença sanitária',validade:'2027-03-31'}],observacoes:'interno'});
  assert.equal(f.error,null,JSON.stringify(f.error));assert.equal(f.data.documentos[0].validade,'2027-03-31');
  assert.equal((await save('save_consultancy_supplier',randomUUID(),0,{nome:'Ruim',documentos:[{tipo:'Alvará',validade:'31/03/2027'}]})).error.message,'DATA_INVALIDA');
  const lista=await c.rpc('organization_suppliers',{p_organization_id:org});
  assert.equal(lista.data.length,1);assert.equal('observacoes' in lista.data[0],false);
  assert.equal((await first.c.rpc('consultancy_overview',{p_organization_id:org})).error.code,'42501');
  assert.equal((await c.rpc('delete_consultancy_record',{p_organization_id:org,p_kind:'cliente',p_id:cliente,p_base_version:1})).error.message,'CLIENTE_COM_HISTORICO');
  assert.equal((await c.rpc('delete_consultancy_record',{p_organization_id:org,p_kind:'fornecedor',p_id:fornecedor,p_base_version:1})).error,null);
 });
 await t.test('item 10: a gestão aprova ou devolve a ação em nome próprio; a medição com ação continua imutável',async()=>{
  const org=orgs[1],unit=randomUUID(),equipment=randomUUID(),change=randomUUID();
  await admin.query("insert into public.units(id,organization_id,name,segment) values($1,$2,'Cozinha Aprovação','restaurante')",[unit,org]);
  const eqBody={id:equipment,unidadeId:unit,nome:'Câmara',minimo:0,maximo:4,turnos:['MANHA'],ativo:true};
  await admin.query("insert into public.record_versions(organization_id,entity,record_id,version,base_version,unit_id,change_id,change_type,body,submitted_body,actor_id,client_created_at,request_hash,is_deleted)values($1,'equipamento',$2,1,0,$3,$4,'criacao',$5,$5,$6,now(),$7,false)",[org,equipment,unit,change,eqBody,ids[1],'1'.repeat(64)]);
  await admin.query("insert into public.synced_records(organization_id,unit_id,entity,record_id,version,body,last_change_id,updated_by)values($1,$2,'equipamento',$3,1,$4,$5,$6)",[org,unit,equipment,eqBody,change,ids[1]]);
  const web=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:{email:'native1@example.invalid',senha:password}});
  const headers={origin,cookie:web.cookies.map(c=>c.name+'='+c.value).join('; '),'x-csrf-token':web.cookies.find(c=>c.name==='__Host-sf_csrf').value};
  const created=await inviteAndAccept(headers,{operacaoId:randomUUID(),nome:'Cozinha Aprovação',email:'kitchen-approval@example.invalid',senha:password,perfil:'equipeCozinha',unidades:[{unidadeId:unit,modulos:['temperaturas']}]});
  assert.equal(created.statusCode,200,created.body);
  const kitchen=backend.createClient();assert.equal((await kitchen.auth.signInWithPassword({email:'kitchen-approval@example.invalid',password})).error,null);
  const reading=randomUUID();
  const make=(corpo,versaoBase=0)=>({id:randomUUID(),entidade:'MEDICAO',registroId:reading,tipo:versaoBase?'ATUALIZACAO':'CRIACAO',corpo:JSON.stringify({id:reading,unidadeId:unit,...corpo}),criadaEmMillis:Date.now(),versaoBase});
  const kitchenId=created.json().membro.id,actorOf=client=>client===kitchen?kitchenId:ids[1];
  const sync=async(client,item)=>{const r=await client.rpc('apply_sync_batch',{p_changes:[{...item,autorId:actorOf(client)}]});assert.equal(r.error,null,JSON.stringify(r.error));return r.data;};
  const reason=async(client,item)=>(await sync(client,item)).recusados?.[0]?.motivo;
  const base={equipamentoId:equipment,nomeDoEquipamento:'Câmara',leitura:9,minimo:0,maximo:4,dentroDaFaixa:false,turno:'MANHA',emMillis:Date.now()};
  const criada=await sync(kitchen,make({...base,acaoCorretiva:'Porta fechada'}));
  assert.equal(criada.aceitos?.length,1,JSON.stringify(criada));
  // Medição com ação é imutável: a decisão fica fora dela.
  assert.equal(await reason(kitchen,make({...base,acaoCorretiva:'Outra ação'},1)),'MEDICAO_IMUTAVEL');
  const rev=(client,version,decision,reasonText)=>client.rpc('review_corrective_action',{p_organization_id:org,p_record_id:reading,p_base_version:version,p_decision:decision,p_reason:reasonText});
  assert.equal((await rev(kitchen,0,'APROVADA','')).error.code,'42501');
  assert.equal((await rev(other.c,0,'DEVOLVIDA','x')).error.message,'MOTIVO_OBRIGATORIO');
  const devolvida=await rev(other.c,0,'DEVOLVIDA','Transferir os alimentos e medir de novo');
  assert.equal(devolvida.error,null,JSON.stringify(devolvida.error));
  assert.equal(devolvida.data.decididoPorId,ids[1]);
  assert.equal((await rev(other.c,0,'APROVADA','')).error.code,'40001');
  assert.equal((await rev(other.c,1,'APROVADA','')).error,null);
  // A equipe da unidade lê a decisão; a primeira organização não.
  const lidas=await kitchen.rpc('corrective_action_reviews',{p_organization_id:org});
  assert.equal(lidas.error,null);assert.equal(lidas.data.find(r=>r.registroId===reading).decisao,'APROVADA');
  assert.equal((await first.c.rpc('corrective_action_reviews',{p_organization_id:org})).error.code,'42501');
 });
 await t.test('itens 14 e 15: etiqueta conta no lote, baixa por RECOLHIMENTO aceita e motivo desconhecido recusado',async()=>{
  const org=orgs[1],unit=randomUUID(),product=randomUUID(),lot=randomUUID();
  await admin.query("insert into public.units(id,organization_id,name,segment) values($1,$2,'Cozinha Recall','restaurante')",[unit,org]);
  const seed=async(entity,id,body)=>{const change=randomUUID();
   await admin.query("insert into public.record_versions(organization_id,entity,record_id,version,base_version,unit_id,change_id,change_type,body,submitted_body,actor_id,client_created_at,request_hash,is_deleted)values($1,$2,$3,1,0,$4,$5,'criacao',$6,$6,$7,now(),$8,false)",[org,entity,id,unit,change,body,ids[1],'2'.repeat(64)]);
   await admin.query("insert into public.synced_records(organization_id,unit_id,entity,record_id,version,body,last_change_id,updated_by)values($1,$2,$3,$4,1,$5,$6,$7)",[org,unit,entity,id,body,change,ids[1]]);};
  await seed('produto',product,{id:product,unidadeId:unit,nome:'Molho branco',ativo:true,regras:{}});
  await seed('lote',lot,{id:lot,unidadeId:unit,produtoId:product,nomeDoProduto:'Molho branco',codigo:'L-2810-01',manipuladoEmIso:'2026-10-28T10:00:00',venceEmIso:'2026-10-31T23:59:00',
   conservacao:'RESFRIADO',regraSugerida:false,quantidade:3,unidadeDeMedida:'QUILO',etiquetasImpressas:0});
  const update=(corpo,versaoBase)=>({id:randomUUID(),entidade:'LOTE',registroId:lot,tipo:'ATUALIZACAO',corpo:JSON.stringify({unidadeId:unit,...corpo}),criadaEmMillis:Date.now(),versaoBase,autorId:ids[1]});
  const sync=async item=>{const r=await other.c.rpc('apply_sync_batch',{p_changes:[item]});assert.equal(r.error,null,JSON.stringify(r.error));return r.data;};
  assert.equal((await sync(update({etiquetasImpressas:2},1))).aceitos?.length,1);
  const baixa={baixaQuantidade:3,baixaObservacao:'Recolhimento R-20261028-1430 · Insumo: Leite integral',baixaEmMillis:Date.now()};
  assert.equal((await sync(update({...baixa,baixaMotivo:'RECALL'},2))).recusados?.[0]?.motivo,'BAIXA_INVALIDA');
  assert.equal((await sync(update({...baixa,baixaMotivo:'RECOLHIMENTO'},2))).aceitos?.length,1);
  const body=(await admin.query("select body from public.synced_records where organization_id=$1 and entity='lote' and record_id=$2",[org,lot])).rows[0].body;
  assert.equal(body.baixaMotivo,'RECOLHIMENTO');assert.equal(body.etiquetasImpressas,2);assert.equal(body.baixaAutorId,ids[1]);
  // T5 segue: a validade não muda nem junto com outra alteração.
  assert.equal((await sync(update({etiquetasImpressas:3,venceEmIso:'2026-11-30T23:59:00'},3))).recusados?.[0]?.motivo,'LOTE_VALIDADE_IMUTAVEL');
 });
 await t.test('G8: ocorrência da equipe sem módulo novo, grafo só da gestão, linha do tempo da sessão e lote da mesma unidade',async()=>{
  const org=orgs[1],unit=randomUUID(),outra=randomUUID(),product=randomUUID(),productOutra=randomUUID(),lot=randomUUID(),lotOutra=randomUUID();
  for(const [id,name] of [[unit,'Cozinha Ocorrência'],[outra,'Cozinha Vizinha']])
   await admin.query("insert into public.units(id,organization_id,name,segment) values($1,$2,$3,'restaurante')",[id,org,name]);
  const seed=async(unitId,entity,id,body)=>{const change=randomUUID();
   await admin.query("insert into public.record_versions(organization_id,entity,record_id,version,base_version,unit_id,change_id,change_type,body,submitted_body,actor_id,client_created_at,request_hash,is_deleted)values($1,$2,$3,1,0,$4,$5,'criacao',$6,$6,$7,now(),$8,false)",[org,entity,id,unitId,change,body,ids[1],'3'.repeat(64)]);
   await admin.query("insert into public.synced_records(organization_id,unit_id,entity,record_id,version,body,last_change_id,updated_by)values($1,$2,$3,$4,1,$5,$6,$7)",[org,unitId,entity,id,body,change,ids[1]]);};
  const lote=(id,unitId,codigo,produtoId=product)=>({id,unidadeId:unitId,produtoId,nomeDoProduto:'Maionese',codigo,manipuladoEmIso:'2026-10-28T10:00:00',venceEmIso:'2026-10-30T23:59:00',
   conservacao:'RESFRIADO',regraSugerida:false,quantidade:2,unidadeDeMedida:'QUILO'});
  await seed(unit,'produto',product,{id:product,unidadeId:unit,nome:'Maionese',ativo:true,regras:{}});
  await seed(unit,'lote',lot,lote(lot,unit,'L-2810-07'));
  await seed(outra,'produto',productOutra,{id:productOutra,unidadeId:outra,nome:'Maionese',ativo:true,regras:{}});
  await seed(outra,'lote',lotOutra,lote(lotOutra,outra,'L-2810-08',productOutra));
  const web=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:{email:'native1@example.invalid',senha:password}});
  const headers={origin,cookie:web.cookies.map(c=>c.name+'='+c.value).join('; '),'x-csrf-token':web.cookies.find(c=>c.name==='__Host-sf_csrf').value};
  // Equipe só com temperaturas: ocorrência não pede módulo na liberação de acesso.
  const created=await inviteAndAccept(headers,{operacaoId:randomUUID(),nome:'Lia Cozinha',email:'kitchen-ocorrencia@example.invalid',senha:password,perfil:'equipeCozinha',unidades:[{unidadeId:unit,modulos:['temperaturas']}]});
  assert.equal(created.statusCode,200,created.body);
  const kitchenId=created.json().membro.id;
  const kitchen=backend.createClient();assert.equal((await kitchen.auth.signInWithPassword({email:'kitchen-ocorrencia@example.invalid',password})).error,null);
  const actorOf=client=>client===kitchen?kitchenId:ids[1];
  const oc=randomUUID(),agora=Date.now();
  const change=(corpo,versaoBase=0,registroId=oc,tipo=versaoBase?'ATUALIZACAO':'CRIACAO')=>({id:randomUUID(),entidade:'OCORRENCIA',registroId,tipo,
   corpo:JSON.stringify({unidadeId:unit,...corpo}),criadaEmMillis:Date.now(),versaoBase});
  const sync=async(client,item)=>{const r=await client.rpc('apply_sync_batch',{p_changes:[{...item,autorId:actorOf(client)}]});assert.equal(r.error,null,JSON.stringify(r.error));return r.data;};
  const reason=async(client,item)=>(await sync(client,item)).recusados?.[0]?.motivo;
  const stored=async(id=oc)=>(await admin.query("select version::int as version,body from public.synced_records where organization_id=$1 and entity='ocorrencia' and record_id=$2",[org,id])).rows[0];
  const novo={id:oc,categoria:'CORPO_ESTRANHO',descricao:'Cliente achou fio de cabelo na salada',ocorridoEmMillis:agora-3600000,registradoEmMillis:agora,
   situacao:'ABERTA',lotesIds:[lot],autorId:kitchenId,autorNome:'Fiscal da Vigilância'};
  // Formato, categoria fixa e lote de outra unidade.
  assert.equal(await reason(kitchen,change({...novo,id:undefined,categoria:'BARULHO'},0,randomUUID())),'OCORRENCIA_INVALIDA');
  assert.equal(await reason(kitchen,change({...novo,id:undefined,descricao:'curta'},0,randomUUID())),'OCORRENCIA_INVALIDA');
  assert.equal(await reason(kitchen,change({...novo,id:undefined,situacao:'ENCERRADA',conclusao:'Encerrada já na criação'},0,randomUUID())),'OCORRENCIA_INVALIDA');
  assert.equal(await reason(kitchen,change({...novo,id:undefined,lotesIds:[lotOutra]},0,randomUUID())),'OCORRENCIA_LOTE_INVALIDO');
  // Criação pela equipe; autoria vem da sessão (T4).
  const criacao=change(novo);
  assert.equal((await sync(kitchen,criacao)).aceitos?.length,1);
  let row=await stored();
  assert.equal(row.body.autorId,kitchenId);assert.equal(row.body.autorNome,'Lia Cozinha');assert.deepEqual(row.body.notas,[]);
  // C1 pelo portal: a mesma criação com outro id de mudança é "já aplicada".
  const portalOc=randomUUID(),portalBody={...novo,id:portalOc,lotesIds:[]};
  const viaPortal=()=>kitchen.rpc('apply_portal_change',{p_change:{id:randomUUID(),entidade:'ocorrencia',registroId:portalOc,tipo:'criacao',corpo:JSON.stringify({unidadeId:unit,...portalBody}),criadaEmMillis:agora,versaoBase:0}});
  const p1=await viaPortal(),p2=await viaPortal();
  assert.equal(p1.error,null,JSON.stringify(p1.error));assert.equal(p1.data.aceitos.length,1);
  assert.equal(p2.error,null,JSON.stringify(p2.error));assert.equal(p2.data.aceitos.length,1,JSON.stringify(p2.data));
  assert.equal((await stored(portalOc)).version,1);
  const p3=await kitchen.rpc('apply_portal_change',{p_change:{id:randomUUID(),entidade:'ocorrencia',registroId:portalOc,tipo:'criacao',corpo:JSON.stringify({unidadeId:unit,...portalBody,descricao:'Outra descrição para o mesmo id'}),criadaEmMillis:agora,versaoBase:0}});
  assert.equal(p3.data.recusados?.[0]?.motivo,'REGISTRO_JA_EXISTE');
  // A equipe acrescenta nota; não muda a situação, os lotes nem o que já foi dito.
  const nota=change({novaNota:'O cliente trouxe o prato de volta',autorNome:'Outra pessoa'},1);
  assert.equal((await sync(kitchen,nota)).aceitos?.length,1);
  assert.equal((await sync(kitchen,nota)).aceitos?.length,1,'o mesmo envio repetido é reconhecido');
  row=await stored();
  assert.equal(row.version,2);assert.equal(row.body.notas.length,1);assert.equal(row.body.novaNota,undefined);
  assert.equal(row.body.notas[0].texto,'O cliente trouxe o prato de volta');assert.equal(row.body.notas[0].autorId,kitchenId);assert.equal(row.body.notas[0].autorNome,'Lia Cozinha');
  assert.equal(await reason(kitchen,change({situacao:'EM_INVESTIGACAO'},2)),'SEM_PERMISSAO');
  assert.equal(await reason(kitchen,change({lotesIds:[]},2)),'SEM_PERMISSAO');
  assert.equal(await reason(kitchen,change({descricao:'Descrição reescrita depois do registro'},2)),'OCORRENCIA_IMUTAVEL');
  assert.equal(await reason(kitchen,change({notas:[]},2)),'OCORRENCIA_INVALIDA');
  // Gestão: grafo, conclusão obrigatória, autoria e hora do servidor.
  assert.equal(await reason(other.c,change({situacao:'ENCERRADA',conclusao:'Sem investigação não encerra'},2)),'OCORRENCIA_TRANSICAO_INVALIDA');
  assert.equal((await sync(other.c,change({situacao:'EM_INVESTIGACAO',novaNota:'Separar o lote e ouvir a equipe do turno'},2))).aceitos?.length,1);
  assert.equal((await sync(other.c,change({acaoCorretiva:'Touca obrigatória na montagem',acaoPrazoIso:'2026-11-05'},3))).aceitos?.length,1);
  assert.equal(await reason(other.c,change({situacao:'ENCERRADA'},4)),'OCORRENCIA_CONCLUSAO_OBRIGATORIA');
  assert.equal(await reason(other.c,change({situacao:'ENCERRADA',conclusao:'curta'},4)),'OCORRENCIA_CONCLUSAO_OBRIGATORIA');
  assert.equal((await sync(other.c,change({situacao:'ENCERRADA',conclusao:'Falha de paramentação na montagem; equipe treinada.'},4))).aceitos?.length,1);
  row=await stored();
  assert.equal(row.body.situacao,'ENCERRADA');assert.equal(row.body.encerradaPorId,ids[1]);assert.equal(typeof row.body.encerradaEmMillis,'number');
  assert.deepEqual(row.body.notas.map(n=>[n.situacao??null,n.autorId]),[[null,kitchenId],['EM_INVESTIGACAO',ids[1]],[null,ids[1]],['ENCERRADA',ids[1]]]);
  assert.equal(row.body.notas[2].acaoCorretiva,'Touca obrigatória na montagem');
  assert.equal(await reason(other.c,change({novaNota:'Depois de encerrada'},5)),'OCORRENCIA_ENCERRADA');
  assert.equal(await reason(other.c,change({situacao:'EM_INVESTIGACAO'},5)),'OCORRENCIA_ENCERRADA');
  // Exclusão só pela gestão; a equipe lê pelo snapshot e a outra organização não.
  assert.equal(await reason(kitchen,change({},5,oc,'EXCLUSAO')),'SEM_PERMISSAO');
  const snap=await kitchen.rpc('portal_snapshot_json');assert.equal(snap.error,null);
  const lidas=(Array.isArray(snap.data)?snap.data[0]:snap.data).registros.ocorrencia||[];
  assert.ok(lidas.some(r=>r.id===oc&&r.corpo.situacao==='ENCERRADA'));
  const alheia=await first.c.rpc('portal_snapshot_json');
  assert.ok(!((Array.isArray(alheia.data)?alheia.data[0]:alheia.data).registros.ocorrencia||[]).some(r=>r.id===oc));
  // Trilha do app aceita o tipo novo.
  const trilha=await kitchen.rpc('append_audit_events',{p_events:[{id:randomUUID(),unidadeId:unit,entidade:'OCORRENCIA',registroId:oc,acao:'CRIACAO',
   descricao:'Ocorrência registrada: Corpo estranho',autorId:kitchenId,autorNome:'Lia Cozinha',registradoEmMillis:agora}]});
  assert.equal(trilha.error,null,JSON.stringify(trilha.error));assert.equal(trilha.data.aceitos.length,1);
  assert.equal((await sync(other.c,change({},5,oc,'EXCLUSAO'))).aceitos?.length,1);
 });
 await t.test('treinamentos: o banco corrige, grava para quem envia e a gestão atribui',async()=>{
  const org=orgs[1],gestor=other.c,unit=randomUUID(),cozinha=randomUUID(),email='cozinha-treino@example.invalid';
  await admin.query("insert into public.units(id,organization_id,name,segment) values($1,$2,'Cozinha Treino','restaurante')",[unit,org]);
  assert.equal((await backend.authAdmin.createUser({id:cozinha,email,password})).error,null);
  await admin.query("insert into public.organization_memberships(organization_id,user_id,role)values($1,$2,'equipeCozinha')",[org,cozinha]);
  await admin.query("insert into public.unit_memberships(organization_id,unit_id,user_id,modules)values($1,$2,$3,array['temperaturas'])",[org,unit,cozinha]);
  const equipe=backend.createClient();assert.equal((await equipe.auth.signInWithPassword({email,password})).error,null);
  const gabarito={'ts-q1':2,'ts-q2':1,'ts-q3':0,'ts-q4':1,'ts-q5':2},errado=Object.fromEntries(Object.entries(gabarito).map(([k,v])=>[k,(v+1)%4]));
  const enviar=(c,id,respostas,versao=1)=>c.rpc('submit_training_attempt',{p_organization_id:org,p_id:id,p_course_id:'temperaturas-seguras',p_course_version:versao,p_answers:respostas});
  // Não há como mandar nota nem pessoa: a RPC só aceita respostas.
  assert.notEqual((await equipe.rpc('submit_training_attempt',{p_organization_id:org,p_id:randomUUID(),p_course_id:'temperaturas-seguras',p_course_version:1,p_answers:gabarito,p_score:100})).error,null);
  const reprovada=await enviar(equipe,randomUUID(),errado);
  assert.equal(reprovada.error,null,JSON.stringify(reprovada.error));
  assert.deepEqual([reprovada.data.nota,reprovada.data.aprovado,reprovada.data.validoAte,reprovada.data.erradas.length],[0,false,null,5]);
  const id=randomUUID(),aprovada=await enviar(equipe,id,gabarito);
  assert.equal(aprovada.error,null,JSON.stringify(aprovada.error));
  assert.deepEqual([aprovada.data.nota,aprovada.data.aprovado,aprovada.data.pessoaId],[100,true,cozinha]);
  const hoje=(await admin.query("select (now() at time zone 'America/Sao_Paulo')::date::text as d,((now() at time zone 'America/Sao_Paulo')::date+interval '12 months')::date::text as v")).rows[0];
  assert.equal(aprovada.data.validoAte,hoje.v);
  assert.equal((await enviar(equipe,id,gabarito)).data.jaRegistrada,true);
  assert.equal((await enviar(equipe,id,errado)).error.message,'TENTATIVA_REPETIDA');
  assert.equal((await enviar(equipe,randomUUID(),{'ts-q1':2})).error.message,'RESPOSTAS_INCOMPLETAS');
  assert.equal((await enviar(equipe,randomUUID(),{...gabarito,'ts-q1':'2'})).error.message,'RESPOSTAS_INVALIDAS');
  assert.equal((await enviar(equipe,randomUUID(),gabarito,7)).error.message,'CURSO_INVALIDO');
  // Tentativa gravada não muda, nem pelo dono do banco.
  await assert.rejects(admin.query('update app_private.training_attempts set score=100 where id=$1',[reprovada.data.id]),/TENTATIVA_IMUTAVEL/);
  // A cozinha não vê o painel da gestão nem atribui; a gestão atribui à unidade.
  assert.equal((await equipe.rpc('training_overview',{p_organization_id:org})).error.code,'42501');
  assert.equal((await equipe.rpc('save_training_assignment',{p_organization_id:org,p_id:randomUUID(),p_base_version:0,p_body:{cursoId:'alergenicos',unidadeId:unit}})).error.code,'42501');
  const atribuicao=randomUUID();
  const salva=await gestor.rpc('save_training_assignment',{p_organization_id:org,p_id:atribuicao,p_base_version:0,p_body:{cursoId:'alergenicos',unidadeId:unit,prazo:'2099-01-31'}});
  assert.equal(salva.error,null,JSON.stringify(salva.error));assert.equal(salva.data.cursoVersao,1);
  assert.equal((await gestor.rpc('save_training_assignment',{p_organization_id:org,p_id:randomUUID(),p_base_version:0,p_body:{cursoId:'alergenicos',unidadeId:unit}})).error.message,'JA_ATRIBUIDO');
  assert.equal((await gestor.rpc('save_training_assignment',{p_organization_id:org,p_id:randomUUID(),p_base_version:0,p_body:{cursoId:'alergenicos',pessoaId:ids[1]}})).error.message,'PESSOA_INVALIDA');
  assert.equal((await gestor.rpc('save_training_assignment',{p_organization_id:org,p_id:atribuicao,p_base_version:0,p_body:{cursoId:'alergenicos',unidadeId:unit}})).error.code,'40001');
  const minhas=await equipe.rpc('my_trainings',{p_organization_id:org});
  assert.equal(minhas.error,null,JSON.stringify(minhas.error));
  const situacao=curso=>minhas.data.situacoes.find(s=>s.cursoId===curso);
  assert.deepEqual([situacao('temperaturas-seguras').situacao,situacao('alergenicos').situacao,situacao('alergenicos').prazo,situacao('higiene-das-maos').situacao],['em-dia','pendente','2099-01-31','disponivel']);
  const painel=await gestor.rpc('training_overview',{p_organization_id:org});
  assert.equal(painel.error,null,JSON.stringify(painel.error));
  assert.deepEqual(painel.data.pessoas.find(p=>p.id===cozinha).unidades,[unit]);
  assert.deepEqual(painel.data.conclusoes.map(c=>c.pessoaId),[cozinha,cozinha]);
  // Validade passou: a mesma aprovação vira "vencido".
  await admin.query('alter table app_private.training_attempts disable trigger training_attempts_immutable');
  try{await admin.query("update app_private.training_attempts set valid_until=current_date-400, completed_at=now()-interval '800 days' where id=$1",[id]);}
  finally{await admin.query('alter table app_private.training_attempts enable trigger training_attempts_immutable');}
  assert.equal((await equipe.rpc('my_trainings',{p_organization_id:org})).data.situacoes.find(s=>s.cursoId==='temperaturas-seguras').situacao,'vencido');
  assert.equal((await first.c.rpc('training_overview',{p_organization_id:org})).error.code,'42501');
  assert.equal((await gestor.rpc('remove_training_assignment',{p_organization_id:org,p_id:atribuicao,p_base_version:1})).error,null);
 });
 await t.test('G9: chamado aberto pela equipe com temperaturas, grafo da gestão, plano com realização e calibração imutável',async()=>{
  const org=orgs[1],c=other.c,unit=randomUUID(),outra=randomUUID(),equipment=randomUUID(),eqOutra=randomUUID(),reading=randomUUID(),readingOk=randomUUID(),doc=randomUUID();
  for(const [id,name] of [[unit,'Cozinha Manutenção'],[outra,'Cozinha Sem Acesso']])
   await admin.query("insert into public.units(id,organization_id,name,segment) values($1,$2,$3,'restaurante')",[id,org,name]);
  const seed=async(unitId,entity,id,body)=>{const change=randomUUID();
   await admin.query("insert into public.record_versions(organization_id,entity,record_id,version,base_version,unit_id,change_id,change_type,body,submitted_body,actor_id,client_created_at,request_hash,is_deleted)values($1,$2,$3,1,0,$4,$5,'criacao',$6,$6,$7,now(),$8,false)",[org,entity,id,unitId,change,body,ids[1],'9'.repeat(64)]);
   await admin.query("insert into public.synced_records(organization_id,unit_id,entity,record_id,version,body,last_change_id,updated_by)values($1,$2,$3,$4,1,$5,$6,$7)",[org,unitId,entity,id,body,change,ids[1]]);};
  await seed(unit,'equipamento',equipment,{id:equipment,unidadeId:unit,nome:'Câmara de carnes',minimo:0,maximo:4,turnos:['MANHA'],ativo:true});
  await seed(outra,'equipamento',eqOutra,{id:eqOutra,unidadeId:outra,nome:'Freezer vizinho',minimo:-22,maximo:-18,turnos:['MANHA'],ativo:true});
  const leitura=(id,valor,ok)=>({id,unidadeId:unit,equipamentoId:equipment,nomeDoEquipamento:'Câmara de carnes',leitura:valor,minimo:0,maximo:4,dentroDaFaixa:ok,turno:'MANHA',emMillis:Date.now()});
  await seed(unit,'medicao',reading,leitura(reading,9.5,false));
  await seed(unit,'medicao',readingOk,leitura(readingOk,2,true));
  await seed(unit,'documento',doc,{id:doc,unidadeId:unit,titulo:'Certificado de calibração 88',tipo:'OUTRO',versao:1,emitidoEmIso:'2026-10-01'});
  const web=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:{email:'native1@example.invalid',senha:password}});
  const headers={origin,cookie:web.cookies.map(x=>x.name+'='+x.value).join('; '),'x-csrf-token':web.cookies.find(x=>x.name==='__Host-sf_csrf').value};
  // O plano da organização já está no limite de membros: reaproveita a equipe criada nos itens 10 e G8 e libera esta unidade.
  const member=async(email,modulos)=>{const id=(await admin.query('select id from auth.users where email=$1',[email])).rows[0]?.id;assert.ok(id,email);
   const r=await app.inject({method:'POST',url:'/v1/portal/acessos',headers,payload:{usuarioId:id,unidadeId:unit,operacaoId:randomUUID(),versaoBase:0,modulos,ativo:true}});
   assert.equal(r.statusCode,200,r.body);const cl=backend.createClient();assert.equal((await cl.auth.signInWithPassword({email,password})).error,null);return {cl,id};};
  const {cl:kitchen,id:kitchenId}=await member('kitchen-ocorrencia@example.invalid',['temperaturas']);
  const {cl:semModulo}=await member('kitchen-approval@example.invalid',['validades']);
  const ticket=(client,id,base,body)=>client.rpc('save_maintenance_ticket',{p_organization_id:org,p_id:id,p_base_version:base,p_body:body});
  const t1=randomUUID(),abertura={equipamentoId:equipment,descricao:'Porta não veda e a câmara esquenta',urgencia:'ALTA',medicaoId:reading};
  assert.equal((await ticket(kitchen,randomUUID(),0,{...abertura,descricao:'curta'})).error.message,'CHAMADO_DESCRICAO_CURTA');
  assert.equal((await ticket(kitchen,randomUUID(),0,{...abertura,urgencia:'URGENTE'})).error.message,'CHAMADO_URGENCIA_INVALIDA');
  assert.equal((await ticket(kitchen,randomUUID(),0,{...abertura,medicaoId:readingOk})).error.message,'CHAMADO_LEITURA_INVALIDA');
  assert.equal((await ticket(kitchen,randomUUID(),0,{...abertura,equipamentoId:eqOutra,medicaoId:null})).error.code,'42501');
  assert.equal((await ticket(kitchen,randomUUID(),0,{...abertura,equipamentoId:randomUUID()})).error.message,'EQUIPAMENTO_INVALIDO');
  assert.equal((await ticket(semModulo,randomUUID(),0,abertura)).error.code,'42501');
  const aberto=await ticket(kitchen,t1,0,abertura);
  assert.equal(aberto.error,null,JSON.stringify(aberto.error));
  assert.equal(aberto.data.abertoPorId,kitchenId);assert.equal(aberto.data.situacao,'ABERTO');assert.equal(Number(aberto.data.medicaoLeitura),9.5);
  const repetido=await ticket(kitchen,t1,0,abertura);assert.equal(repetido.error,null);assert.equal(repetido.data.versao,1);
  assert.equal((await ticket(kitchen,t1,0,{...abertura,descricao:'Outra descrição no mesmo id'})).error.code,'40001');
  assert.equal((await ticket(kitchen,t1,1,{situacao:'EM_ATENDIMENTO'})).error.code,'42501');
  assert.equal((await ticket(c,t1,1,{descricao:'Reescrita depois de aberta'})).error.message,'CHAMADO_IMUTAVEL');
  assert.equal((await ticket(c,t1,1,{situacao:'EM_ATENDIMENTO'})).data.atendimentoPorNome,'Pessoa 1');
  assert.equal((await ticket(c,t1,2,{situacao:'ABERTO'})).error.message,'CHAMADO_TRANSICAO_INVALIDA');
  assert.equal((await ticket(c,t1,2,{situacao:'RESOLVIDO',resolucao:'curta'})).error.message,'CHAMADO_RESOLUCAO_OBRIGATORIA');
  const resolvido=await ticket(c,t1,2,{situacao:'RESOLVIDO',resolucao:'Gaxeta trocada e temperatura conferida'});
  assert.equal(resolvido.error,null,JSON.stringify(resolvido.error));assert.equal(resolvido.data.resolvidoPorNome,'Pessoa 1');
  assert.equal((await ticket(c,t1,3,{urgencia:'BAIXA'})).error.message,'CHAMADO_RESOLVIDO');
  // O banco recusa resolvido sem resolução mesmo por fora da função.
  await assert.rejects(admin.query("update app_private.maintenance_tickets set resolution='' where id=$1",[t1]));
  // Plano preventivo: só gestão; realização grava quem está na sessão.
  const plano=randomUUID(),savePlan=(client,base,body)=>client.rpc('save_maintenance_plan',{p_organization_id:org,p_id:plano,p_base_version:base,p_body:body});
  assert.equal((await savePlan(kitchen,0,{equipamentoId:equipment,titulo:'Limpeza do evaporador',periodicidade:'MENSAL',inicio:'2026-01-05'})).error.code,'42501');
  assert.equal((await savePlan(c,0,{equipamentoId:equipment,titulo:'Limpeza do evaporador',periodicidade:'DIARIA',inicio:'2026-01-05'})).error.message,'PLANO_PERIODICIDADE_INVALIDA');
  assert.equal((await savePlan(c,0,{equipamentoId:equipment,titulo:'Limpeza do evaporador',periodicidade:'MENSAL',inicio:'2026-01-05'})).error,null);
  assert.equal((await savePlan(c,0,{equipamentoId:equipment,titulo:'Limpeza do evaporador',periodicidade:'MENSAL',inicio:'2026-01-05'})).data.versao,1);
  assert.equal((await savePlan(c,1,{realizadaEm:'2999-01-01'})).error.message,'PLANO_REALIZACAO_INVALIDA');
  const feito=await savePlan(c,1,{realizadaEm:'2026-10-20',observacaoDaRealizacao:'Frio Sul'});
  assert.equal(feito.error,null,JSON.stringify(feito.error));assert.equal(feito.data.ultimaRealizacao,'2026-10-20');assert.equal(feito.data.realizacoes[0].porId,ids[1]);
  assert.equal((await savePlan(c,2,{equipamentoId:eqOutra})).error.message,'PLANO_IMUTAVEL');
  // Calibração: banco calcula aprovação e próxima data; dados medidos imutáveis.
  const cal=randomUUID(),saveCal=(client,base,body)=>client.rpc('save_calibration',{p_organization_id:org,p_id:cal,p_base_version:base,p_body:body});
  const medida={equipamentoId:equipment,instrumento:'Espeto TP-9',calibradoEm:'2026-08-31',padraoDeReferencia:'Padrão RBC 1020',desvioC:0.6,toleranciaC:0.5,validadeMeses:6};
  assert.equal((await saveCal(kitchen,0,medida)).error.code,'42501');
  assert.equal((await saveCal(c,0,{...medida,desvioC:'0.6'})).error.message,'CALIBRACAO_DESVIO_INVALIDO');
  assert.equal((await saveCal(c,0,{...medida,certificadoDocumentoId:randomUUID()})).error.message,'CALIBRACAO_CERTIFICADO_INVALIDO');
  const gravada=await saveCal(c,0,medida);
  assert.equal(gravada.error,null,JSON.stringify(gravada.error));
  assert.equal(gravada.data.aprovada,false);assert.equal(gravada.data.proximaEm,'2027-02-28');
  assert.equal((await saveCal(c,0,medida)).data.versao,1);
  assert.equal((await saveCal(c,1,{desvioC:0.1})).error.message,'CALIBRACAO_IMUTAVEL');
  const certificado=await saveCal(c,1,{certificadoDocumentoId:doc});
  assert.equal(certificado.error,null,JSON.stringify(certificado.error));assert.equal(certificado.data.certificadoTitulo,'Certificado de calibração 88');
  await assert.rejects(admin.query('update app_private.instrument_calibrations set approved=true where id=$1',[cal]));
  // Leitura: equipe da unidade lê; sem o módulo não vê; outra organização não entra.
  const visto=await kitchen.rpc('maintenance_overview',{p_organization_id:org});
  assert.equal(visto.error,null);assert.ok(visto.data.chamados.some(x=>x.id===t1));assert.ok(visto.data.calibracoes.some(x=>x.id===cal));
  assert.deepEqual((await semModulo.rpc('maintenance_overview',{p_organization_id:org})).data.chamados,[]);
  assert.equal((await first.c.rpc('maintenance_overview',{p_organization_id:org})).error.code,'42501');
  // HTTP do portal: prazos e pendências prontos.
  const http=await app.inject({url:'/v1/portal/manutencao',headers});
  assert.equal(http.statusCode,200,http.body);
  assert.ok(http.json().manutencao.pendencias.some(p=>p.tipo==='CALIBRACAO_REPROVADA'&&p.equipamentoId===equipment));
 });
 await t.test('G4: cronograma de implantação com prazo, sugestão por documento e conclusão pela sessão',async()=>{
  const org=orgs[1],c=other.c,cliente=randomUUID(),unit=randomUUID(),etapa=randomUUID();
  await admin.query("insert into public.units(id,organization_id,name,segment) values($1,$2,'Cozinha Cronograma','restaurante')",[unit,org]);
  assert.equal((await c.rpc('save_consultancy_client',{p_organization_id:org,p_id:cliente,p_base_version:0,p_body:{nome:'Cliente Cronograma',unidades:[unit]}})).error,null);
  const salva=await c.rpc('save_implementation_step',{p_organization_id:org,p_id:etapa,p_base_version:0,p_body:{clienteId:cliente,codigo:'POPS',titulo:'POPs obrigatórios',prazo:'2026-12-15'}});
  assert.equal(salva.error,null,JSON.stringify(salva.error));assert.equal(salva.data.sugestao,null);
  for(let i=0;i<4;i++){
    const id=randomUUID(),change=randomUUID(),body={id,unidadeId:unit,titulo:'POP '+i,tipo:'POP',versao:1,venceEmIso:'2099-01-01'};
    await admin.query("insert into public.record_versions(organization_id,entity,record_id,version,base_version,unit_id,change_id,change_type,body,submitted_body,actor_id,client_created_at,request_hash,is_deleted)values($1,'documento',$2,1,0,$3,$4,'criacao',$5,$5,$6,now(),$7,false)",[org,id,unit,change,body,ids[1],'1'.repeat(64)]);
    await admin.query("insert into public.synced_records(organization_id,unit_id,entity,record_id,version,body,last_change_id,updated_by)values($1,$2,'documento',$3,1,$4,$5,$6)",[org,unit,id,body,change,ids[1]]);
  }
  const plano=await c.rpc('implementation_plan',{p_organization_id:org});
  assert.match(plano.data.find(e=>e.id===etapa).sugestao,/POPs vigentes/);
  const feita=await c.rpc('save_implementation_step',{p_organization_id:org,p_id:etapa,p_base_version:1,p_body:{concluida:true}});
  assert.equal(feita.error,null);assert.ok(feita.data.concluidaEmMillis);assert.equal(feita.data.sugestao,null);
  assert.equal((await c.rpc('save_implementation_step',{p_organization_id:org,p_id:etapa,p_base_version:1,p_body:{concluida:false}})).error.code,'40001');
  assert.equal((await first.c.rpc('implementation_plan',{p_organization_id:org})).error.code,'42501');
 });
 await t.test('G13: financeiro com cobrança do contrato, recebimento parcial, despesas, custo da hora e margem igual aos casos',async()=>{
  const {readFile}=await import('node:fs/promises'),{createHash}=await import('node:crypto');
  const casos=JSON.parse(await readFile(new URL('../../core/src/test/resources/financeiro-casos.json',import.meta.url),'utf8')).casos;
  for(const k of casos){
    const r=await admin.query('select app_private.finance_hours_cost($1,$2) as custo,app_private.finance_margin($3,$1,$2,$4) as margem',[k.minutos,k.custoHoraCentavos,k.previstoCentavos,k.despesasCentavos]);
    assert.equal(Number(r.rows[0].custo),k.custoHorasCentavos,k.nome);assert.equal(Number(r.rows[0].margem),k.margemCentavos,k.nome);
  }
  const org=orgs[1],c=other.c,cliente=randomUUID(),contrato=randomUUID(),unit=randomUUID();
  const hoje=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date()),mes=hoje.slice(0,7);
  const idDaCobranca=(k,m)=>{const h=createHash('md5').update(`cobranca:${k}:${m}`).digest('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;};
  const save=(fn,id,base,body)=>c.rpc(fn,{p_organization_id:org,p_id:id,p_base_version:base,p_body:body});
  await admin.query("insert into public.units(id,organization_id,name,segment) values($1,$2,'Cozinha Financeiro','restaurante')",[unit,org]);
  assert.equal((await save('save_consultancy_client',cliente,0,{nome:'Cliente Financeiro',unidades:[unit]})).error,null);
  assert.equal((await save('save_consultancy_contract',contrato,0,{clienteId:cliente,titulo:'Assessoria',inicio:'2025-01-01',valorMensalCentavos:350000,visitasPorMes:4,horasPorMes:12})).error,null);
  const fin=await c.rpc('consultancy_finance',{p_organization_id:org,p_months:3});
  assert.equal(fin.error,null,JSON.stringify(fin.error));assert.equal(fin.data.meses.length,3);assert.equal(fin.data.meses.at(-1),mes);
  const minhas=fin.data.cobrancas.filter(x=>x.clienteId===cliente);
  assert.equal(minhas.length,3);assert.ok(minhas.every(x=>x.versao===0&&x.situacao==='PREVISTA'&&x.previstoCentavos===350000));
  const id=idDaCobranca(contrato,mes);assert.equal(minhas.find(x=>x.mes===mes).id,id);
  const parcial=await save('save_consultancy_receivable',id,0,{contratoId:contrato,mes,recebidoCentavos:150000,recebidoEm:hoje});
  assert.equal(parcial.error,null,JSON.stringify(parcial.error));assert.equal(parcial.data.situacao,'PARCIAL');assert.equal(parcial.data.versao,1);
  assert.equal((await save('save_consultancy_receivable',id,0,{contratoId:contrato,mes,recebidoCentavos:1,recebidoEm:hoje})).error.code,'40001');
  assert.equal((await save('save_consultancy_receivable',id,1,{recebidoCentavos:400000})).error.message,'RECEBIDO_MAIOR_QUE_PREVISTO');
  assert.equal((await save('save_consultancy_receivable',randomUUID(),0,{contratoId:contrato,mes,recebidoCentavos:1,recebidoEm:hoje})).error.message,'COBRANCA_INVALIDA');
  assert.equal((await save('save_consultancy_receivable',idDaCobranca(contrato,'2024-06'),0,{contratoId:contrato,mes:'2024-06'})).error.message,'COBRANCA_FORA_DO_CONTRATO');
  assert.equal((await save('save_consultancy_receivable',randomUUID(),0,{clienteId:cliente,mes,previstoCentavos:0})).error.message,'VALOR_INVALIDO');
  const ajuste=await c.rpc('save_consultancy_finance_settings',{p_organization_id:org,p_base_version:0,p_body:{custoHoraCentavos:9000}});
  assert.equal(ajuste.error,null,JSON.stringify(ajuste.error));assert.deepEqual(ajuste.data,{custoHoraCentavos:9000,versao:1});
  assert.equal((await c.rpc('save_consultancy_finance_settings',{p_organization_id:org,p_base_version:0,p_body:{custoHoraCentavos:1}})).error.code,'40001');
  assert.equal((await save('save_consultancy_time_entry',randomUUID(),0,{clienteId:cliente,data:hoje,minutos:610,tipo:'documentacao'})).error,null);
  const despesa=await save('save_consultancy_expense',randomUUID(),0,{clienteId:cliente,data:hoje,categoria:'LABORATORIO',valorCentavos:12000,descricao:'Análise de água'});
  assert.equal(despesa.error,null,JSON.stringify(despesa.error));assert.equal(despesa.data.categoria,'LABORATORIO');
  assert.equal((await save('save_consultancy_expense',randomUUID(),0,{data:hoje,categoria:'IMPOSTOS',valorCentavos:21000})).error,null);
  assert.equal((await save('save_consultancy_expense',randomUUID(),0,{data:hoje,categoria:'viagem',valorCentavos:100})).error.message,'CATEGORIA_INVALIDA');
  assert.equal((await save('save_consultancy_expense',randomUUID(),0,{data:hoje,categoria:'OUTRO',valorCentavos:10.5})).error.message,'VALOR_INVALIDO');
  const depois=await c.rpc('consultancy_finance',{p_organization_id:org,p_months:3});
  const linha=depois.data.porCliente.find(r=>r.clienteId===cliente&&r.mes===mes);
  assert.deepEqual([linha.previstoCentavos,linha.recebidoCentavos,linha.emAbertoCentavos,linha.minutos,linha.custoHorasCentavos,linha.despesasCentavos,linha.margemCentavos],
    [350000,150000,200000,610,91500,12000,246500]);
  assert.ok(depois.data.despesasGerais.some(g=>g.mes===mes&&g.despesasCentavos>=21000));
  // Cliente só com despesa: a trava do banco impede excluir.
  const so=randomUUID();
  assert.equal((await save('save_consultancy_client',so,0,{nome:'Cliente Só Despesa'})).error,null);
  assert.equal((await save('save_consultancy_expense',randomUUID(),0,{clienteId:so,data:hoje,categoria:'OUTRO',valorCentavos:100})).error,null);
  assert.equal((await c.rpc('delete_consultancy_record',{p_organization_id:org,p_kind:'cliente',p_id:so,p_base_version:1})).error.message,'CLIENTE_COM_HISTORICO');
  assert.equal((await first.c.rpc('consultancy_finance',{p_organization_id:org,p_months:3})).error.code,'42501');
  assert.equal((await first.c.rpc('save_consultancy_expense',{p_organization_id:org,p_id:randomUUID(),p_base_version:0,p_body:{data:hoje,categoria:'OUTRO',valorCentavos:100}})).error.code,'42501');
  assert.equal((await c.rpc('consultancy_finance',{p_organization_id:org,p_months:13})).error.message,'MESES_INVALIDOS');
  assert.equal((await c.rpc('delete_consultancy_finance_record',{p_organization_id:org,p_kind:'cobranca',p_id:id,p_base_version:1})).error,null);
  const volta=(await c.rpc('consultancy_finance',{p_organization_id:org,p_months:3})).data.cobrancas.find(x=>x.id===id);
  assert.deepEqual([volta.situacao,volta.versao,volta.previstoCentavos],['PREVISTA',0,350000]);
 });
 await t.test('G11: link público de alérgenos só pela gestão, leitura anônima sem id nem pessoa, revogação imediata',async()=>{
  const org=orgs[1],unit=randomUUID(),farinha=randomUUID(),leite=randomUUID(),pao=randomUUID(),pao2=randomUUID(),pudim=randomUUID();
  await admin.query("insert into public.units(id,organization_id,name,segment) values($1,$2,'Cozinha Alérgenos','restaurante')",[unit,org]);
  const seed=async(entity,id,body)=>{const change=randomUUID();
   await admin.query("insert into public.record_versions(organization_id,entity,record_id,version,base_version,unit_id,change_id,change_type,body,submitted_body,actor_id,client_created_at,request_hash,is_deleted)values($1,$2,$3,1,0,$4,$5,'criacao',$6,$6,$7,now(),$8,false)",[org,entity,id,unit,change,body,ids[1],'4'.repeat(64)]);
   await admin.query("insert into public.synced_records(organization_id,unit_id,entity,record_id,version,body,last_change_id,updated_by)values($1,$2,$3,$4,1,$5,$6,$7)",[org,unit,entity,id,body,change,ids[1]]);};
  await seed('insumo',farinha,{id:farinha,unidadeId:unit,nome:'Farinha de trigo',alergenicos:['TRIGO'],podeConter:['SOJA'],precoCentavos:500});
  await seed('insumo',leite,{id:leite,unidadeId:unit,nome:'Leite',alergenicos:['LEITE'],podeConter:[]});
  await seed('ficha_tecnica',pao,{id:pao,unidadeId:unit,nome:'Pão de leite',versao:1,ingredientes:[{insumoId:farinha},{insumoId:leite}]});
  await seed('ficha_tecnica',pao2,{id:pao2,unidadeId:unit,nome:'Pão de leite',versao:2,substituiVersao:pao,ingredientes:[{insumoId:farinha},{insumoId:leite},{nome:'Fermento sem insumo'}]});
  await seed('ficha_tecnica',pudim,{id:pudim,unidadeId:unit,nome:'Pudim',versao:1,arquivado:true,ingredientes:[{insumoId:leite}]});
  // RPC: só a gestão da organização; hash malformado é recusado.
  const hash='a'.repeat(64);
  assert.equal((await first.c.rpc('create_allergen_public_link',{p_organization_id:org,p_id:randomUUID(),p_unit_id:unit,p_token_hash:hash,p_display_name:''})).error.code,'42501');
  assert.equal((await first.c.rpc('allergen_public_links',{p_organization_id:org})).error.code,'42501');
  assert.equal((await other.c.rpc('create_allergen_public_link',{p_organization_id:org,p_id:randomUUID(),p_unit_id:unit,p_token_hash:'X',p_display_name:''})).error.message,'TOKEN_INVALIDO');
  assert.equal((await other.c.rpc('create_allergen_public_link',{p_organization_id:org,p_id:randomUUID(),p_unit_id:randomUUID(),p_token_hash:hash,p_display_name:''})).error.message,'UNIDADE_INVALIDA');
  // A tabela fica fechada para a API; a leitura anônima direta não acha nada sem o hash certo.
  assert.equal((await admin.query("select has_table_privilege('bopra_api','app_private.allergen_public_links','SELECT') as p")).rows[0].p,false);
  assert.equal((await backend.createClient().rpc('public_allergen_matrix',{p_token_hash:hash})).data,null);
  // HTTP: a gestão cria pelo portal e o segredo só volta nesta resposta. A sessão
  // web sai de uma entrada direta no backend, sem gastar o limite de 5 entradas
  // por IP que os outros testes já usam.
  const sessao=(await login(1)).session,csrf=randomBytes(32).toString('base64url');
  const headers={origin,cookie:`__Host-sf_access=${sessao.access_token}; __Host-sf_refresh=${sessao.refresh_token}; __Host-sf_csrf=${csrf}`,'x-csrf-token':csrf};
  const criado=await app.inject({method:'POST',url:'/v1/portal/alergenos/links',headers,payload:{id:randomUUID(),unidadeId:unit}});
  assert.equal(criado.statusCode,200,criado.body);
  const {token,link}=criado.json();assert.equal(link.nomePublico,'Cozinha Alérgenos');
  const salvo=(await admin.query('select token_hash from app_private.allergen_public_links where id=$1',[link.id])).rows[0].token_hash;
  assert.match(salvo,/^[0-9a-f]{64}$/);assert.notEqual(salvo,token);
  const publica=await app.inject({url:'/v1/publico/alergenos/'+token});
  assert.equal(publica.statusCode,200,publica.body);
  assert.deepEqual(publica.json().preparacoes,[{nome:'Pão de leite',contem:['GLUTEN','TRIGO','LEITE'],podeConter:['SOJA'],incompleta:true}]);
  assert.equal(publica.json().unidade,'Cozinha Alérgenos');assert.ok(publica.json().atualizadoEmMillis>0);
  for(const proibido of [unit,org,farinha,leite,pao,pao2,ids[1],'native1@','precoCentavos','500'])assert.ok(!publica.body.includes(proibido),proibido);
  // Novo link derruba o anterior; revogar derruba o atual; resposta igual para todos.
  const novo=await app.inject({method:'POST',url:'/v1/portal/alergenos/links',headers,payload:{id:randomUUID(),unidadeId:unit,nomePublico:'Restaurante Teste'}});
  assert.equal(novo.statusCode,200,novo.body);
  const antigo=await app.inject({url:'/v1/publico/alergenos/'+token});assert.equal(antigo.statusCode,404);
  assert.equal((await app.inject({url:'/v1/publico/alergenos/'+novo.json().token})).json().unidade,'Restaurante Teste');
  assert.deepEqual((await other.c.rpc('allergen_public_links',{p_organization_id:org})).data.filter(l=>l.unidadeId===unit).map(l=>l.id),[novo.json().link.id]);
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/alergenos/links/revogar',headers,payload:{id:novo.json().link.id}})).statusCode,200);
  const revogado=await app.inject({url:'/v1/publico/alergenos/'+novo.json().token});
  assert.equal(revogado.statusCode,404);assert.equal(revogado.body,antigo.body);
  assert.equal((await other.c.rpc('revoke_allergen_public_link',{p_organization_id:org,p_id:novo.json().link.id})).error.message,'NAO_ENCONTRADO');
 });
 await t.test('item 9: aparelho da cozinha, PIN por pessoa, bloqueio, autoria da sessão e revogação',async()=>{
  const org=orgs[1],unit=randomUUID(),equipment=randomUUID(),change=randomUUID(),kitchen=randomUUID(),email='pin-cozinha@example.invalid';
  await admin.query("insert into public.units(id,organization_id,name,segment) values($1,$2,'Cozinha PIN','restaurante')",[unit,org]);
  assert.equal((await backend.authAdmin.createUser({id:kitchen,email,password,user_metadata:{}})).error,null);
  await admin.query("insert into public.organization_memberships(organization_id,user_id,role)values($1,$2,'equipeCozinha')",[org,kitchen]);
  await admin.query("insert into public.profiles(id,email,display_name) values($1,$2,'Pessoa do PIN') on conflict(id) do update set display_name=excluded.display_name",[kitchen,email]);
  await admin.query("insert into public.unit_memberships(organization_id,unit_id,user_id,modules)values($1,$2,$3,array['temperaturas'])",[org,unit,kitchen]);
  const eqBody={id:equipment,unidadeId:unit,nome:'Câmara PIN',minimo:0,maximo:4,turnos:['MANHA'],ativo:true};
  await admin.query("insert into public.record_versions(organization_id,entity,record_id,version,base_version,unit_id,change_id,change_type,body,submitted_body,actor_id,client_created_at,request_hash,is_deleted)values($1,'equipamento',$2,1,0,$3,$4,'criacao',$5,$5,$6,now(),$7,false)",[org,equipment,unit,change,eqBody,ids[1],'2'.repeat(64)]);
  await admin.query("insert into public.synced_records(organization_id,unit_id,entity,record_id,version,body,last_change_id,updated_by)values($1,$2,'equipamento',$3,1,$4,$5,$6)",[org,unit,equipment,eqBody,change,ids[1]]);
  const equipe=backend.createClient(),signed=await equipe.auth.signInWithPassword({email,password});assert.equal(signed.error,null);
  const gestao={authorization:'Bearer '+other.session.access_token},cozinha={authorization:'Bearer '+signed.data.session.access_token};
  // Só a gestão habilita; o banco guarda só o hash do segredo.
  assert.equal((await app.inject({method:'POST',url:'/v1/aparelhos-cozinha',headers:cozinha,payload:{unidadeId:unit}})).statusCode,403);
  assert.equal((await app.inject({method:'POST',url:'/v1/aparelhos-cozinha',headers:gestao,payload:{unidadeId:randomUUID()}})).statusCode,403);
  const created=await app.inject({method:'POST',url:'/v1/aparelhos-cozinha',headers:gestao,payload:{unidadeId:unit,nome:'Celular da câmara'}});
  assert.equal(created.statusCode,201,created.body);
  const {aparelho,segredo}=created.json(),row=(await admin.query('select * from auth.shared_devices where id=$1',[aparelho.id])).rows[0];
  assert.equal(row.secret_hash,digest(segredo));assert.equal(row.organization_id,org);assert.ok(!JSON.stringify(row).includes(segredo));
  assert.equal((await app.inject({url:'/v1/aparelhos-cozinha',headers:gestao})).json().aparelhos[0].unidade,'Cozinha PIN');
  assert.equal((await app.inject({url:'/v1/aparelhos-cozinha',headers:{authorization:'Bearer '+first.session.access_token}})).json().aparelhos.length,0);
  // PIN: trivial recusado, guardado só como scrypt.
  assert.equal((await app.inject({method:'POST',url:'/v1/acesso/pin/definir',headers:cozinha,payload:{pin:'123456'}})).json().motivo,'SEQUENCIA');
  assert.equal((await app.inject({method:'POST',url:'/v1/acesso/pin/definir',headers:gestao,payload:{pin:'482915'}})).statusCode,403);
  assert.equal((await app.inject({method:'POST',url:'/v1/acesso/pin/definir',headers:cozinha,payload:{pin:'482915'}})).statusCode,200);
  assert.match((await admin.query('select pin_hash from auth.user_pins where user_id=$1',[kitchen])).rows[0].pin_hash,/^scrypt\$/);
  // A role da API não lê aparelho nem PIN.
  const api=new pg.Client({connectionString:env.DATABASE_URL,ssl:false});await api.connect();
  try{await assert.rejects(api.query('select * from auth.user_pins'),{code:'42501'});await assert.rejects(api.query('select * from auth.shared_devices'),{code:'42501'});}finally{await api.end();}
  const pessoas=(await app.inject({method:'POST',url:'/v1/acesso/pin/pessoas',payload:{aparelhoId:aparelho.id,segredo}})).json();
  assert.deepEqual(pessoas.pessoas,[{id:kitchen,nome:'Pessoa do PIN'}]);
  const entrar=payload=>app.inject({method:'POST',url:'/v1/acesso/pin',payload:{aparelhoId:aparelho.id,segredo,pessoaId:kitchen,pin:'482915',...payload}});
  // Gestor da organização não assina por PIN; segredo errado é a mesma recusa.
  const recusas=[await entrar({pessoaId:ids[1]}),await entrar({segredo:'C'.repeat(43)}),await entrar({pin:'111222'})];
  for(const r of recusas){assert.equal(r.statusCode,401);assert.equal(r.json().erro,recusas[0].json().erro);}
  // PIN certo: sessão comum, 12 horas, ligada ao aparelho; a autoria vem dela.
  const ok=await entrar({});assert.equal(ok.statusCode,200,ok.body);assert.equal(ok.json().profissionalId,kitchen);
  const sessionRow=(await admin.query("select shared_device_id,extract(epoch from not_after-now())::int as left from auth.sessions where access_hash=$1",[digest(ok.json().token)])).rows[0];
  assert.equal(sessionRow.shared_device_id,aparelho.id);assert.ok(sessionRow.left<=12*3600&&sessionRow.left>11*3600);
  assert.equal((await admin.query('select failed_count from auth.user_pins where user_id=$1',[kitchen])).rows[0].failed_count,0);
  const reading=randomUUID(),pinBearer={authorization:'Bearer '+ok.json().token};
  const medicao={id:randomUUID(),entidade:'MEDICAO',registroId:reading,tipo:'CRIACAO',criadaEmMillis:Date.now(),versaoBase:0,
    corpo:JSON.stringify({id:reading,unidadeId:unit,equipamentoId:equipment,nomeDoEquipamento:'Câmara PIN',leitura:3,minimo:0,maximo:4,dentroDaFaixa:true,turno:'MANHA',emMillis:Date.now(),autorId:ids[1],autorNome:'Gestão forjada'})};
  const sent=await app.inject({method:'POST',url:'/v1/sincronizacao/alteracoes',headers:pinBearer,payload:[medicao]});
  assert.equal(sent.statusCode,200,sent.body);assert.equal(sent.json().aceitos.length,1,sent.body);
  const stored=(await admin.query("select body,updated_by from public.synced_records where record_id=$1",[reading])).rows[0];
  assert.equal(stored.updated_by,kitchen);assert.equal(stored.body.autorId,kitchen);
  // 5 erros bloqueiam 15 minutos, inclusive o PIN certo.
  for(let i=1;i<=4;i++)assert.equal((await entrar({pin:'999111'})).statusCode,401);
  assert.equal((await entrar({pin:'999111'})).statusCode,423);
  assert.equal((await entrar({})).statusCode,423);
  const lock=(await admin.query("select failed_count,locked_until>now()+interval '14 minutes' as locked from auth.user_pins where user_id=$1",[kitchen])).rows[0];
  assert.deepEqual(lock,{failed_count:0,locked:true});
  await admin.query("update auth.user_pins set locked_until=now()-interval '1 second' where user_id=$1",[kitchen]);
  const again=await entrar({});assert.equal(again.statusCode,200,again.body);
  // A nova sessão por PIN no aparelho derrubou a anterior.
  assert.equal((await app.inject({url:'/v1/acesso/pin',headers:pinBearer})).statusCode,401);
  // Revogar derruba a sessão por PIN e recusa lista e PIN.
  assert.equal((await app.inject({method:'POST',url:'/v1/aparelhos-cozinha/revogar',headers:{authorization:'Bearer '+again.json().token},payload:{id:aparelho.id}})).statusCode,403);
  assert.equal((await app.inject({method:'POST',url:'/v1/aparelhos-cozinha/revogar',headers:gestao,payload:{id:aparelho.id}})).statusCode,204);
  assert.equal((await app.inject({url:'/v1/acesso/pin',headers:{authorization:'Bearer '+again.json().token}})).statusCode,401);
  assert.equal((await app.inject({method:'POST',url:'/v1/acesso/pin/pessoas',payload:{aparelhoId:aparelho.id,segredo}})).statusCode,401);
  assert.equal((await entrar({})).statusCode,401);
  // Senha trocada apaga o PIN (gatilho auth.revoke_user_pin).
  await admin.query("update auth.users set password_hash=$2 where id=$1",[kitchen,await hashPassword(nextPassword)]);
  assert.equal((await admin.query('select count(*)::int as n from auth.user_pins where user_id=$1',[kitchen])).rows[0].n,0);
 });
 await t.test('G1/G2: modelo com peso, item crítico e regras; o banco recusa formato errado, sub-item inexistente e ciclo',async()=>{
  const item=(ordem,extra={})=>({id:randomUUID(),ordem,bloco:'Câmaras',titulo:'Item '+ordem,texto:'Critério '+ordem+'.',...extra});
  const corpo=itens=>({nome:'Câmaras com regras',segmento:'RESTAURANTE',versao:1,substituiVersao:null,origemId:null,situacao:'rascunho',doSistema:false,itens});
  const motivo=async itens=>{const id=randomUUID();
   const r=await other.c.rpc('apply_sync_batch',{p_changes:[{id:randomUUID(),entidade:'ROTEIRO',registroId:id,tipo:'CRIACAO',corpo:JSON.stringify({id,...corpo(itens)}),criadaEmMillis:Date.now(),autorId:ids[1]}]});
   assert.equal(r.error,null,JSON.stringify(r.error));return r.data.recusados?.[0]?.motivo??(r.data.aceitos?.length===1?'ACEITO':JSON.stringify(r.data));};
  const regra=(entao,resposta='NAO_CONFORME')=>[{quando:{resposta},entao}];
  const sub=item(2),principal=item(1,{peso:3,critico:true,condicoes:regra({exigirFoto:true,exigirComentario:true,mostrarItens:[sub.id]})});
  assert.equal(await motivo([principal,sub]),'ACEITO');
  assert.equal(await motivo([item(1),item(2)]),'ACEITO','modelo sem os campos novos');
  assert.equal(await motivo([item(1,{peso:null,critico:null,condicoes:null})]),'ACEITO');
  for(const [nome,extra] of [['peso 6',{peso:6}],['peso 2,5',{peso:2.5}],['peso em texto',{peso:'3'}],['crítico em texto',{critico:'sim'}],
    ['gatilho N/A',{condicoes:regra({exigirFoto:true},'NAO_SE_APLICA')}],['regra sem efeito',{condicoes:regra({})}],
    ['chave desconhecida',{condicoes:regra({exigirFoto:true,avisar:true})}],['gatilho repetido',{condicoes:[...regra({exigirFoto:true}),...regra({exigirAcao:true})]}],
    ['regra em texto',{tipo:'texto',condicoes:regra({exigirFoto:true})}],['sub-item inexistente',{condicoes:regra({mostrarItens:[randomUUID()]})}]])
   assert.equal(await motivo([item(1,extra)]),'ROTEIRO_INVALIDO',nome);
  const a=item(1),b=item(2),c=item(3);
  a.condicoes=regra({mostrarItens:[b.id]});b.condicoes=regra({mostrarItens:[c.id]});c.condicoes=regra({mostrarItens:[a.id]},'CONFORME');
  assert.equal(await motivo([a,b,c]),'ROTEIRO_INVALIDO','ciclo de três itens');
  assert.equal(await motivo([item(1,{id:a.id,condicoes:regra({mostrarItens:[a.id.toUpperCase()]})})]),'ROTEIRO_INVALIDO','o item mostra a si mesmo');
 });
 await t.test('G17/G15: 5W2H opcional na ação sem afrouxar o T2, e orientação no item do modelo',async()=>{
  const org=orgs[1],unit=randomUUID(),visita=randomUUID();
  await admin.query("insert into public.units(id,organization_id,name,segment) values($1,$2,'Cozinha 5W2H','restaurante')",[unit,org]);
  const vBody={id:visita,unidadeId:unit,roteiroId:'roteiro-rdc216',donoId:ids[1],iniciadaEmMillis:Date.now()-3600000,situacao:'EM_ANDAMENTO'},vChange=randomUUID();
  await admin.query("insert into public.record_versions(organization_id,entity,record_id,version,base_version,unit_id,change_id,change_type,body,submitted_body,actor_id,client_created_at,request_hash,is_deleted)values($1,'visita',$2,1,0,$3,$4,'criacao',$5,$5,$6,now(),$7,false)",[org,visita,unit,vChange,vBody,ids[1],'5'.repeat(64)]);
  await admin.query("insert into public.synced_records(organization_id,unit_id,entity,record_id,version,body,last_change_id,updated_by)values($1,$2,'visita',$3,1,$4,$5,$6)",[org,unit,visita,vBody,vChange,ids[1]]);
  // Equipe da cozinha com o módulo de visitas, como no teste dos treinamentos (sem gastar vaga nem login web).
  const kitchenId=randomUUID();
  assert.equal((await backend.authAdmin.createUser({id:kitchenId,email:'kitchen-5w2h@example.invalid',password})).error,null);
  await admin.query("insert into public.organization_memberships(organization_id,user_id,role)values($1,$2,'equipeCozinha')",[org,kitchenId]);
  await admin.query("insert into public.unit_memberships(organization_id,unit_id,user_id,modules)values($1,$2,$3,array['visitas'])",[org,unit,kitchenId]);
  const kitchen=backend.createClient();assert.equal((await kitchen.auth.signInWithPassword({email:'kitchen-5w2h@example.invalid',password})).error,null);
  const actorOf=client=>client===kitchen?kitchenId:ids[1];
  const change=(nc,corpo,versaoBase=0)=>({id:randomUUID(),entidade:'NAO_CONFORMIDADE',registroId:nc,tipo:versaoBase?'ATUALIZACAO':'CRIACAO',
   corpo:JSON.stringify({unidadeId:unit,...corpo}),criadaEmMillis:Date.now(),versaoBase});
  const reason=async(client,item)=>{const r=await client.rpc('apply_sync_batch',{p_changes:[{...item,autorId:actorOf(client)}]});assert.equal(r.error,null,JSON.stringify(r.error));
   return r.data.recusados?.[0]?.motivo??(r.data.aceitos?.length===1?'ACEITO':JSON.stringify(r.data));};
  const stored=async nc=>(await admin.query("select version::int as version,body from public.synced_records where organization_id=$1 and entity='nao_conformidade' and record_id=$2",[org,nc])).rows[0];
  const nova=nc=>({id:nc,visitaId:visita,descricao:'Porta da câmara sem vedação',gravidade:'ALTA',prazoIso:'2026-11-05',responsavel:'Rita Equipe',anexos:[],abertaEmMillis:Date.now(),fechada:false});
  const plano={porQue:'Borracha ressecada pelo tempo de uso',onde:'Câmara 2, porta da esquerda',como:'Comprar a vedação, trocar e conferir o fechamento'};
  const emAndamento={acaoCorretiva:'Trocar a vedação da porta',responsavel:'Rita Equipe',prazoIso:'2026-11-05',situacaoAcao:'EM_ANDAMENTO'};
  const nc=randomUUID();
  assert.equal(await reason(kitchen,change(nc,nova(nc))),'ACEITO');
  // Formato (pela gestão, que pode mandar custo): cada campo novo com tipo e limite; nada é gravado.
  for(const [nome,extra] of [['por quê longo',{porQue:'a'.repeat(501)}],['onde longo',{onde:'a'.repeat(201)}],['como longo',{como:'a'.repeat(1001)}],
    ['por quê em número',{porQue:12}],['custo negativo',{custoEstimadoCentavos:-1}],['custo acima do limite',{custoEstimadoCentavos:10000000001}],
    ['custo fracionado',{custoEstimadoCentavos:10.5}],['custo em texto',{custoEstimadoCentavos:'250'}]])
   assert.equal(await reason(other.c,change(nc,{...emAndamento,...plano,...extra},1)),'ACAO_CORRETIVA_INVALIDA',nome);
  // Texto longo também é recusado para a equipe.
  assert.equal(await reason(kitchen,change(nc,{...emAndamento,...plano,como:'a'.repeat(1001)},1)),'ACAO_CORRETIVA_INVALIDA');
  // Custo é campo financeiro: a equipe não informa (regra de 20261003001000, intacta).
  assert.equal(await reason(kitchen,change(nc,{...emAndamento,...plano,custoEstimadoCentavos:25000},1)),'CAMPO_FINANCEIRO_NAO_PERMITIDO');
  assert.equal((await stored(nc)).version,1);
  // A equipe define a ação com por quê, onde e como (o grafo do T2 permite PENDENTE → EM_ANDAMENTO).
  assert.equal(await reason(kitchen,change(nc,{...emAndamento,...plano},1)),'ACEITO');
  let gravada=await stored(nc);
  assert.deepEqual([gravada.version,gravada.body.porQue,gravada.body.onde,gravada.body.como],[2,plano.porQue,plano.onde,plano.como]);
  // A gestão acrescenta o custo estimado; formato errado continua recusado para ela.
  assert.equal(await reason(other.c,change(nc,{custoEstimadoCentavos:25000},2)),'ACEITO');
  assert.equal(await reason(other.c,change(nc,{onde:'a'.repeat(201)},3)),'ACAO_CORRETIVA_INVALIDA');
  // T2 continua: a equipe não conclui a ação, mesmo mandando 5W2H válido.
  assert.notEqual(await reason(kitchen,change(nc,{situacaoAcao:'CONCLUIDA',resultadoEficacia:'EFICAZ',verificacaoDescricao:'Conferido',verificacaoEmMillis:Date.now(),fechada:true,fechadaEmMillis:Date.now(),porQue:'Outra causa'},3)),'ACEITO');
  assert.equal((await stored(nc)).version,3);
  // A equipe ajusta o como; o custo nulo que o app manda não apaga o valor da gestão.
  assert.equal(await reason(kitchen,change(nc,{como:'Trocar a vedação e lubrificar a dobradiça',custoEstimadoCentavos:null},3)),'ACEITO');
  gravada=await stored(nc);
  assert.deepEqual([gravada.version,gravada.body.como,gravada.body.custoEstimadoCentavos],[4,'Trocar a vedação e lubrificar a dobradiça',25000]);
  // NC sem situacaoAcao (a do portal): fechar continua só da gestão, e o T2 responde antes do formato do 5W2H.
  const antiga=randomUUID();
  assert.equal(await reason(kitchen,change(antiga,nova(antiga))),'ACEITO');
  assert.equal(await reason(kitchen,change(antiga,{fechada:true,fechadaEmMillis:Date.now(),onde:'Câmara 2'},1)),'SEM_PERMISSAO');
  assert.equal(await reason(kitchen,change(antiga,{fechada:true,fechadaEmMillis:Date.now(),onde:'a'.repeat(201)},1)),'SEM_PERMISSAO');
  // Sem os campos novos, a ação segue como antes.
  assert.equal(await reason(kitchen,change(antiga,emAndamento,1)),'ACEITO');

  // G15: orientação no item do modelo.
  const item=(ordem,extra={})=>({id:randomUUID(),ordem,bloco:'Câmaras',titulo:'Vedação '+ordem,texto:'Borracha íntegra e porta fechando sozinha.',...extra});
  const motivo=async itens=>{const id=randomUUID();
   const r=await other.c.rpc('apply_sync_batch',{p_changes:[{id:randomUUID(),entidade:'ROTEIRO',registroId:id,tipo:'CRIACAO',corpo:JSON.stringify({id,nome:'Câmaras com orientação',segmento:'RESTAURANTE',versao:1,substituiVersao:null,origemId:null,situacao:'rascunho',doSistema:false,itens}),criadaEmMillis:Date.now(),autorId:ids[1]}]});
   assert.equal(r.error,null,JSON.stringify(r.error));return r.data.recusados?.[0]?.motivo??(r.data.aceitos?.length===1?'ACEITO':JSON.stringify(r.data));};
  assert.equal(await motivo([item(1,{referencia:'Feche a porta com uma folha de papel: ela não pode sair puxada.\nConfira as quatro bordas.'}),item(2)]),'ACEITO');
  assert.equal(await motivo([item(1,{referencia:'a'.repeat(500)})]),'ACEITO','no limite');
  assert.equal(await motivo([item(1,{referencia:null})]),'ACEITO','nula');
  for(const [nome,referencia] of [['longa','a'.repeat(501)],['em número',5],['em branco','   '],['caractere de controle','Olhe\u0007 a borda']])
   assert.equal(await motivo([item(1,{referencia})]),'ROTEIRO_INVALIDO',nome);
 });
 await t.test('G7/G18: check-in da dona, imutável, check-out no encerramento; rotina só da gestão, lida por quem lê visitas e cobrada pela API',async()=>{
  const {horaLocal,projetarRotinas}=await import('../src/rotinas.js');
  const {localizacaoDaVisita}=await import('../src/checkin.js');
  const org=orgs[1],c=other.c,unit=randomUUID();
  await admin.query("insert into public.units(id,organization_id,name,segment) values($1,$2,'Cozinha Rotinas','restaurante')",[unit,org]);
  // Equipe da cozinha criada direto no banco, como no teste do 5W2H (sem gastar vaga nem login web).
  const pessoa=async(email,modulos)=>{const id=randomUUID();
   assert.equal((await backend.authAdmin.createUser({id,email,password})).error,null);
   await admin.query("insert into public.organization_memberships(organization_id,user_id,role)values($1,$2,'equipeCozinha')",[org,id]);
   await admin.query("insert into public.unit_memberships(organization_id,unit_id,user_id,modules)values($1,$2,$3,$4)",[org,unit,id,modulos]);
   const cl=backend.createClient();assert.equal((await cl.auth.signInWithPassword({email,password})).error,null);return {cl,id};};
  const {cl:kitchen,id:kitchenId}=await pessoa('kitchen-rotinas@example.invalid',['visitas']);
  // Outra profissional da gestão, para conferir que só a dona grava o ponto.
  const nutriId=randomUUID();assert.equal((await backend.authAdmin.createUser({id:nutriId,email:'nutri-rotinas@example.invalid',password})).error,null);
  await admin.query("insert into public.organization_memberships(organization_id,user_id,role)values($1,$2,'nutricionista')",[org,nutriId]);
  const nutri=backend.createClient();assert.equal((await nutri.auth.signInWithPassword({email:'nutri-rotinas@example.invalid',password})).error,null);
  const {cl:semVisitas}=await pessoa('kitchen-sem-visitas@example.invalid',['validades']);
  const sync=async(client,actor,item)=>{const r=await client.rpc('apply_sync_batch',{p_changes:[{...item,autorId:actor}]});assert.equal(r.error,null,JSON.stringify(r.error));
   return r.data.recusados?.[0]?.motivo??(r.data.aceitos?.length===1?'ACEITO':JSON.stringify(r.data));};
  const visita=(id,corpo,versaoBase=0)=>({id:randomUUID(),entidade:'VISITA',registroId:id,tipo:versaoBase?'ATUALIZACAO':'CRIACAO',
   corpo:JSON.stringify({unidadeId:unit,...corpo}),criadaEmMillis:Date.now(),versaoBase});
  // G7: ponto completo e na faixa; check-in da dona e imutável; check-out só no encerramento.
  const v=randomUUID(),inicio=Date.now()-60000;
  const base={id:v,roteiroId:'roteiro-rdc216',donoId:ids[1],iniciadaEmMillis:inicio,situacao:'EM_ANDAMENTO'};
  // Visita continua só da gestão (regra do banco mantida): a equipe da cozinha não abre visita, nem com o módulo.
  assert.equal(await sync(kitchen,kitchenId,visita(randomUUID(),{...base,donoId:kitchenId})),'SEM_PERMISSAO');
  const ponto={checkInLatitude:-23.55052,checkInLongitude:-46.63331,checkInPrecisaoM:15,checkInEmMillis:inicio+2000};
  assert.equal(await sync(c,ids[1],visita(v,{...base,...ponto,checkInLatitude:95})),'VISITA_INVALIDA');
  assert.equal(await sync(c,ids[1],visita(v,{...base,checkInLatitude:-23.5})),'VISITA_INVALIDA','par incompleto');
  assert.equal(await sync(c,ids[1],visita(v,{...base,...ponto,checkInEmMillis:'agora'})),'VISITA_INVALIDA');
  assert.equal(await sync(c,ids[1],visita(v,base)),'ACEITO');
  assert.equal(await sync(nutri,nutriId,visita(v,ponto,1)),'SEM_PERMISSAO','só a dona grava o check-in');
  assert.equal(await sync(c,ids[1],visita(v,ponto,1)),'ACEITO');
  assert.equal(await sync(c,ids[1],visita(v,{checkInLatitude:-23.6},2)),'VISITA_CHECKIN_IMUTAVEL');
  const saida={checkOutLatitude:-23.5506,checkOutLongitude:-46.6334,checkOutPrecisaoM:9,checkOutEmMillis:Date.now()};
  assert.equal(await sync(c,ids[1],visita(v,saida,2)),'VISITA_INVALIDA','check-out sem encerrar');
  assert.equal(await sync(c,ids[1],visita(v,{...saida,situacao:'ENCERRADA',encerradaEmMillis:Date.now(),score:90},2)),'ACEITO');
  const guardado=(await admin.query("select body from public.synced_records where organization_id=$1 and entity='visita' and record_id=$2",[org,v])).rows[0].body;
  assert.equal(guardado.checkInPrecisaoM,15);assert.equal(guardado.checkOutPrecisaoM,9);
  const semPonto=randomUUID();
  assert.equal(await sync(c,ids[1],visita(semPonto,{...base,id:semPonto})),'ACEITO','sem localização continua válida');
  // A frase do portal sai do corpo guardado (sem login web aqui: o limite de entradas é do teste seguinte).
  const local=localizacaoDaVisita(guardado,'America/Sao_Paulo');
  assert.match(local.checkIn.frase,/^Check-in \d\d:\d\d · ±15 m$/);assert.match(local.checkOut.frase,/^Check-out \d\d:\d\d · ±9 m$/);
  assert.equal(local.checkIn.mapa,'https://www.openstreetmap.org/?mlat=-23.55052&mlon=-46.63331#map=18/-23.55052/-46.63331');
  // G18: modelo publicado (duas versões) e um rascunho.
  const roteiro=(id,extra)=>sync(c,ids[1],{id:randomUUID(),entidade:'ROTEIRO',registroId:id,tipo:'CRIACAO',criadaEmMillis:Date.now(),corpo:JSON.stringify({id,nome:'Checklist de abertura',
   segmento:'RESTAURANTE',versao:1,substituiVersao:null,origemId:null,situacao:'publicado',doSistema:false,itens:[{id:randomUUID(),ordem:1,bloco:'Abertura',titulo:'Item 1',texto:'Critério 1.'}],...extra})});
  const m1=randomUUID(),m2=randomUUID(),rascunho=randomUUID();
  assert.equal(await roteiro(m1,{}),'ACEITO');
  assert.equal(await roteiro(m2,{versao:2,substituiVersao:m1}),'ACEITO');
  assert.equal(await roteiro(rascunho,{nome:'Rascunho de limpeza',situacao:'rascunho'}),'ACEITO');
  const salvar=(client,id,versao,body)=>client.rpc('save_team_routine',{p_organization_id:org,p_id:id,p_base_version:versao,p_body:body});
  const r1=randomUUID(),dados={unidadeId:unit,roteiroId:m1,nome:'Rotina de abertura',horarios:[{turno:'MANHA',inicio:'07:00'}],dias:[1,2,3,4,5,6,7],toleranciaMin:30,ativa:true};
  assert.equal((await salvar(kitchen,r1,0,dados)).error.code,'42501','a equipe não programa rotina');
  for(const [codigo,ajuste] of [['ROTINA_NOME_OBRIGATORIO',{nome:'a'}],['TEXTO_LONGO',{nome:'x'.repeat(81)}],['ROTINA_HORARIOS_INVALIDOS',{horarios:[{turno:'TARDE',inicio:'07:00'}]}],
    ['ROTINA_HORARIOS_INVALIDOS',{horarios:[{turno:'MANHA',inicio:'07:00'},{turno:'MANHA',inicio:'08:00'}]}],['ROTINA_HORARIOS_INVALIDOS',{horarios:[{turno:'MANHA',inicio:'07:00',extra:true}]}],
    ['ROTINA_HORARIOS_INVALIDOS',{horarios:[]}],['ROTINA_DIAS_INVALIDOS',{dias:[]}],['ROTINA_DIAS_INVALIDOS',{dias:[8]}],['ROTINA_DIAS_INVALIDOS',{dias:[1,1]}],
    ['ROTINA_TOLERANCIA_INVALIDA',{toleranciaMin:4}],['ROTINA_TOLERANCIA_INVALIDA',{toleranciaMin:241}],['ROTINA_MODELO_INVALIDO',{roteiroId:rascunho}],
    ['ROTINA_MODELO_INVALIDO',{roteiroId:'roteiro-rdc216'}],['ROTINA_UNIDADE_INVALIDA',{unidadeId:randomUUID()}]])
   {const r=await salvar(c,randomUUID(),0,{...dados,...ajuste});assert.equal(r.error?.message,codigo,codigo+' '+JSON.stringify(r.error));}
  const criada=await salvar(c,r1,0,dados);assert.equal(criada.error,null,JSON.stringify(criada.error));
  assert.equal(criada.data.versao,1);assert.equal(criada.data.unidadeFuso,'America/Sao_Paulo');assert.equal(criada.data.roteiroNome,'Checklist de abertura');
  assert.deepEqual([...criada.data.roteiroIds].sort(),[m1,m2].sort(),'a linhagem inteira do modelo');
  assert.equal((await salvar(c,r1,0,dados)).data.versao,1,'C1: criação repetida é "já aplicada"');
  assert.equal((await salvar(c,r1,0,{...dados,nome:'Outro nome'})).error.code,'40001');
  assert.equal((await salvar(c,r1,1,{unidadeId:randomUUID()})).error.message,'ROTINA_UNIDADE_IMUTAVEL');
  const editada=await salvar(c,r1,1,{toleranciaMin:45});assert.equal(editada.error,null,JSON.stringify(editada.error));assert.equal(editada.data.versao,2);
  assert.equal((await salvar(c,r1,1,{toleranciaMin:50})).error.code,'40001');
  await assert.rejects(admin.query('update app_private.team_routines set tolerance_minutes=2 where id=$1',[r1]));
  // Leitura: quem lê visitas na unidade; sem o módulo, nada; outra organização não entra.
  const visto=await kitchen.rpc('team_routines',{p_organization_id:org});
  assert.equal(visto.error,null,JSON.stringify(visto.error));assert.deepEqual(visto.data.rotinas.map(r=>r.id),[r1]);
  assert.ok(visto.data.inicios.every(i=>[m1,m2].includes(i.roteiroId)),'só visitas dos modelos programados');
  assert.deepEqual((await semVisitas.rpc('team_routines',{p_organization_id:org})).data.rotinas,[]);
  assert.equal((await first.c.rpc('team_routines',{p_organization_id:org})).error.code,'42501');
  // Pendência: horário de duas horas atrás, rotina criada antes dele; some quando a visita com a v2 começa (aberta pela gestão).
  const alvo=Date.now()-2*3600000,quando=horaLocal(alvo,'America/Sao_Paulo'),hora=Number(quando.slice(11,13));
  const r2=randomUUID(),nome='Rotina de limpeza '+r2.slice(0,4);
  assert.equal((await salvar(c,r2,0,{...dados,nome,horarios:[{turno:hora<12?'MANHA':hora<18?'TARDE':'NOITE',inicio:quando.slice(11,16)}]})).error,null);
  await admin.query("update app_private.team_routines set created_at=now()-interval '3 hours' where id=$1",[r2]);
  // Mesma projeção que a rota do portal (/v1/portal/rotinas) aplica à leitura do banco.
  const pendentes=async()=>{const r=await c.rpc('team_routines',{p_organization_id:org});assert.equal(r.error,null,JSON.stringify(r.error));return projetarRotinas(r.data).pendencias.filter(p=>p.rotinaId===r2);};
  assert.deepEqual((await pendentes()).map(p=>p.titulo),[nome+' não iniciada']);
  const iniciada=randomUUID();
  assert.equal(await sync(c,ids[1],visita(iniciada,{id:iniciada,roteiroId:m2,roteiroVersao:2,donoId:ids[1],iniciadaEmMillis:alvo+5*60000,situacao:'EM_ANDAMENTO'})),'ACEITO');
  assert.deepEqual(await pendentes(),[]);
 });
 await t.test('convite: criar, aceitar, expirado, usado, cancelado, reenviar, corrida, outra organização e vagas do plano',async()=>{
  const webOf=async(email,ip)=>{const web=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',remoteAddress:ip,headers:{origin},payload:{email,senha:password}});
   assert.equal(web.statusCode,200,web.body);return {origin,cookie:web.cookies.map(c=>c.name+'='+c.value).join('; '),'x-csrf-token':web.cookies.find(c=>c.name==='__Host-sf_csrf').value};};
  const headers=await webOf('native0@example.invalid','198.18.1.1'),otherHeaders=await webOf('native1@example.invalid','198.18.1.2');
  const invite=(email,extra={})=>app.inject({method:'POST',url:'/v1/portal/convites',headers,payload:{operacaoId:randomUUID(),nome:'Pessoa '+email.split('@')[0],email,perfil:'equipeCozinha',unidades:[],...extra}});
  const preview=token=>app.inject({url:'/v1/web/convites/'+token,headers:{origin}});
  const seats=async()=>(await app.inject({url:'/v1/portal/membros',headers})).json();
  // Cadastro com senha: 410, nada criado.
  const legacy=await app.inject({method:'POST',url:'/v1/portal/membros',headers,payload:{operacaoId:randomUUID(),nome:'X',email:'legado@example.invalid',senha:password,perfil:'cliente',unidades:[]}});
  assert.equal(legacy.statusCode,410);assert.equal(legacy.json().codigo,'CADASTRO_POR_CONVITE');
  // Criar: só o hash do token no banco; repetir a operação não cria nem envia de novo.
  const payload={operacaoId:randomUUID(),nome:'Ana Convidada',email:'ana-convite@example.invalid',perfil:'equipeCozinha',unidades:[]};
  const created=await app.inject({method:'POST',url:'/v1/portal/convites',headers,payload});assert.equal(created.statusCode,201,created.body);
  const replay=await app.inject({method:'POST',url:'/v1/portal/convites',headers,payload});assert.equal(replay.statusCode,200);assert.deepEqual(replay.json().convite,created.json().convite);
  assert.equal(invitations.filter(item=>item.message.email===payload.email).length,1);
  const tokenA=tokenOf(payload.email),row=(await admin.query('select * from app_private.member_invites where email=$1',[payload.email])).rows[0];
  assert.equal(row.token_hash,digest(tokenA));assert.equal(JSON.stringify(row).includes(tokenA),false);
  assert.ok(Math.abs(new Date(row.expires_at)-Date.now()-7*864e5)<60000,'vale 7 dias');
  assert.deepEqual((await preview(tokenA)).json().organizacao,'Empresa 0');
  // RLS e grants: a tabela não é lida por authenticated nem anon.
  assert.equal((await first.c.from('organization_memberships').select('user_id')).error,null);
  {const c=await admin.connect();try{for(const role of ['authenticated','anon'])await assert.rejects(c.query(`set role ${role};select * from app_private.member_invites`),/permission denied/);}finally{await c.query('reset role');c.release();}}
  // Vagas: Essencial tem 3 (gestora + 2 convites pendentes); o terceiro convite passa do limite.
  assert.equal((await invite('bruno-convite@example.invalid')).statusCode,201);
  const full=await invite('carla-convite@example.invalid');assert.equal(full.statusCode,409);assert.equal(full.json().codigo,'LIMITE_DE_MEMBROS');
  assert.equal((await seats()).convites.length,2);
  // Outra organização não vê, não reenvia e não cancela.
  const otherList=(await app.inject({url:'/v1/portal/membros',headers:otherHeaders})).json();
  assert.equal(otherList.convites.some(item=>item.email===payload.email),false);
  const idA=created.json().convite.id;
  assert.equal((await app.inject({method:'POST',url:`/v1/portal/convites/${idA}/cancelar`,headers:otherHeaders,payload:{}})).statusCode,404);
  assert.equal((await app.inject({method:'POST',url:`/v1/portal/convites/${idA}/reenviar`,headers:otherHeaders,payload:{operacaoId:randomUUID()}})).statusCode,404);
  // Reenviar: token novo, o anterior cai como cancelado (substituído).
  const idB=(await seats()).convites.find(item=>item.email==='bruno-convite@example.invalid').id,oldB=tokenOf('bruno-convite@example.invalid');
  const resent=await app.inject({method:'POST',url:`/v1/portal/convites/${idB}/reenviar`,headers,payload:{operacaoId:randomUUID()}});assert.equal(resent.statusCode,200,resent.body);
  const newB=tokenOf('bruno-convite@example.invalid');assert.notEqual(newB,oldB);
  assert.deepEqual((await preview(oldB)).json(),{estado:'cancelado',substituido:true});
  const stale=await accept(oldB);assert.equal(stale.statusCode,410);assert.equal(stale.json().codigo,'CONVITE_CANCELADO');
  // Cancelar: o link novo também deixa de valer e a vaga volta.
  const canceled=await app.inject({method:'POST',url:`/v1/portal/convites/${resent.json().convite.id}/cancelar`,headers,payload:{}});
  assert.equal(canceled.statusCode,200);assert.equal(canceled.json().convite.estado,'cancelado');
  assert.equal((await accept(newB)).json().codigo,'CONVITE_CANCELADO');assert.deepEqual((await preview(newB)).json(),{estado:'cancelado',substituido:false});
  // Expirado: não segura vaga; o aceite recusa com o estado.
  assert.equal((await invite('dora-convite@example.invalid')).statusCode,201);
  await admin.query("update app_private.member_invites set expires_at=now()-interval '1 second' where email='dora-convite@example.invalid'");
  assert.deepEqual((await preview(tokenOf('dora-convite@example.invalid'))).json(),{estado:'expirado',substituido:false});
  const expired=await accept(tokenOf('dora-convite@example.invalid'));assert.equal(expired.statusCode,410);assert.equal(expired.json().codigo,'CONVITE_EXPIRADO');
  assert.equal((await seats()).uso.convites,1);
  // Senha fraca: recusada antes do banco, o convite continua valendo.
  const weak=await accept(tokenA,'minusculasapenas');assert.equal(weak.statusCode,400);assert.equal(weak.json().codigo,'SENHA_FRACA');
  // Tentativa em andamento (claim recente): o segundo clique recebe CONVITE_EM_USO; passados 2 minutos, a nova tentativa segue.
  const claim=await backend.createClient().rpc('claim_member_invite',{p_token_hash:digest(tokenA)});assert.equal(claim.error,null,JSON.stringify(claim.error));
  const busy=await accept(tokenA);assert.equal(busy.statusCode,409);assert.equal(busy.json().codigo,'CONVITE_EM_USO');
  await admin.query("update app_private.member_invites set claimed_at=now()-interval '3 minutes' where id=$1",[idA]);
  // Corrida: dois aceites ao mesmo tempo, um passa e o outro recebe o erro; uma conta só.
  const race=await Promise.all([accept(tokenA),accept(tokenA)]);
  assert.deepEqual(race.map(r=>r.statusCode).sort(),[200,409],race.map(r=>r.body).join(' | '));
  const won=race.find(r=>r.statusCode===200);assert.equal(won.json().entrou,true);assert.equal(won.json().email,payload.email);
  assert.equal((await admin.query('select count(*)::int as n from auth.users where email=$1',[payload.email])).rows[0].n,1);
  const account=(await admin.query('select id,raw_app_meta_data from auth.users where email=$1',[payload.email])).rows[0];
  assert.equal(account.id,claim.data.usuarioId,'a conta usa o UUID reservado');
  assert.equal('trocaDeSenhaObrigatoria' in account.raw_app_meta_data,false,'a senha é da própria pessoa');
  const membership=(await admin.query('select role,status from public.organization_memberships where user_id=$1 and organization_id=$2',[account.id,orgs[0]])).rows[0];
  assert.deepEqual(membership,{role:'equipeCozinha',status:'active'});
  assert.equal((await admin.query("select count(*)::int as n from public.audit_events where record_id=$1 and description='Membro entrou por convite'",[account.id])).rows[0].n,1);
  // Entrou logada: os cookies da resposta abrem a sessão.
  const session=await app.inject({url:'/v1/web/acesso/sessao',headers:{origin,cookie:won.cookies.map(c=>c.name+'='+c.value).join('; ')}});
  assert.equal(session.statusCode,200,session.body);assert.equal(session.json().usuario.email,payload.email);assert.equal(session.json().usuario.trocaDeSenhaObrigatoria,undefined);
  // Usado: o link não serve de novo e a consulta só devolve o estado e o e-mail.
  const used=await accept(tokenA);assert.equal(used.statusCode,409);assert.equal(used.json().codigo,'CONVITE_USADO');
  assert.deepEqual((await preview(tokenA)).json(),{estado:'usado',substituido:false,email:payload.email});
  assert.equal((await app.inject({method:'POST',url:`/v1/portal/convites/${idA}/cancelar`,headers,payload:{}})).statusCode,409);
  // Token desconhecido: o mesmo erro, sem dizer nada do e-mail.
  assert.equal((await accept('z'.repeat(43))).json().codigo,'CONVITE_INVALIDO');assert.equal((await preview('z'.repeat(43))).statusCode,404);
  // E-mail que já tem conta não recebe convite.
  const taken=await invite('native1@example.invalid');assert.equal(taken.statusCode,409);assert.equal(taken.json().codigo,'EMAIL_CADASTRADO');
  // A3 continua para contas antigas: com a marca de senha provisória, os dados ficam fechados até a troca.
  await admin.query("update auth.users set raw_app_meta_data=raw_app_meta_data||'{\"trocaDeSenhaObrigatoria\":true}' where id=$1",[account.id]);
  const member=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',remoteAddress:'198.51.100.31',headers:{origin},payload:{email:payload.email,senha:password}});
  assert.equal(member.statusCode,200,member.body);assert.equal(member.json().trocaDeSenhaObrigatoria,true);
  const memberHeaders={origin,cookie:member.cookies.map(c=>c.name+'='+c.value).join('; '),'x-csrf-token':member.cookies.find(c=>c.name==='__Host-sf_csrf').value};
  const blocked=await app.inject({url:'/v1/portal/snapshot',headers:memberHeaders});
  assert.equal(blocked.statusCode,403);assert.equal(blocked.json().codigo,'TROCA_DE_SENHA_OBRIGATORIA');
  const changed=await app.inject({method:'POST',url:'/v1/web/acesso/trocar-senha',headers:memberHeaders,payload:{senhaAtual:password,novaSenha:nextPassword}});
  assert.equal(changed.statusCode,200,changed.body);
  assert.equal((await admin.query("select raw_app_meta_data ? 'trocaDeSenhaObrigatoria' as pending from auth.users where id=$1",[account.id])).rows[0].pending,false);
  assert.equal((await app.inject({url:'/v1/portal/snapshot',headers:memberHeaders})).statusCode,200);
  assert.equal((await admin.query('select count(*)::int as n from public.organization_memberships where organization_id=$1',[orgs[0]])).rows[0].n,2);
 });
 await t.test('organização nova: o script cria a organização e o convite da primeira responsável técnica, sem senha',async()=>{
  const {spawnSync}=await import('node:child_process');
  const body={email:'primeira-rt@example.invalid',nome:'Rita Primeira',empresa:'Cozinha Nova',slug:'cozinha-nova-'+randomUUID().slice(0,8)};
  const run=()=>spawnSync(process.execPath,['scripts/provision-postgres.mjs'],{input:JSON.stringify(body),encoding:'utf8',
   env:{...process.env,AUTH_DATABASE_URL:dsn('bopra_auth'),DATABASE_TLS:'false',PASSWORD_RECOVERY_URL:origin+'/portal/'}});
  const out=run();assert.equal(out.status,0,out.stderr);
  const printed=JSON.parse(out.stdout.trim().split('\n').at(-1));
  assert.match(printed.link,/^http:\/\/localhost:4173\/portal\/convite\.html#convite=[A-Za-z0-9_-]{43}$/);assert.equal(printed.enviado,false);
  assert.equal((await admin.query('select count(*)::int as n from auth.users where email=$1',[body.email])).rows[0].n,0,'nenhuma conta antes do aceite');
  // Rodar de novo para a mesma empresa troca o link (o anterior cai).
  const again=spawnSync(process.execPath,['scripts/provision-postgres.mjs'],{input:JSON.stringify({...body,organizacaoId:printed.organizacaoId}),encoding:'utf8',
   env:{...process.env,AUTH_DATABASE_URL:dsn('bopra_auth'),DATABASE_TLS:'false',PASSWORD_RECOVERY_URL:origin+'/portal/'}});
  assert.equal(again.status,0,again.stderr);const second=JSON.parse(again.stdout.trim().split('\n').at(-1));
  assert.equal(second.organizacaoId,printed.organizacaoId);
  const oldToken=new URL(printed.link).hash.replace('#convite=',''),token=new URL(second.link).hash.replace('#convite=','');
  assert.equal((await accept(oldToken)).json().codigo,'CONVITE_CANCELADO');
  const preview=(await app.inject({url:'/v1/web/convites/'+token,headers:{origin}})).json();
  assert.equal(preview.organizacao,'Cozinha Nova');assert.equal(preview.perfil,'responsavelTecnica');assert.equal(preview.convidadoPor,'Equipe Bopra');
  const accepted=await accept(token);assert.equal(accepted.statusCode,200,accepted.body);assert.equal(accepted.json().entrou,true);
  const role=await admin.query('select m.role,o.name from public.organization_memberships m join public.organizations o on o.id=m.organization_id join auth.users u on u.id=m.user_id where u.email=$1',[body.email]);
  assert.deepEqual(role.rows,[{role:'responsavelTecnica',name:'Cozinha Nova'}]);
  assert.equal((await admin.query("select status from app_private.billing_accounts where organization_id=$1",[printed.organizacaoId])).rows[0].status,'trialing');
 });
 await t.test('sessão/refresh são armazenados somente como hash; rotação e replay revogam família',async()=>{
  const row=(await admin.query('select * from auth.sessions where id=$1',[first.session.session_id])).rows[0];
  assert.equal(row.access_hash,digest(first.session.access_token));assert.ok(!JSON.stringify(row).includes(first.session.refresh_token));
  const rotated=await first.c.auth.refreshSession({refresh_token:first.session.refresh_token});assert.equal(rotated.error,null);
  assert.ok((await first.c.auth.getUser(first.session.access_token)).error);
  const concurrent=await backend.createClient().auth.refreshSession({refresh_token:first.session.refresh_token});assert.deepEqual(concurrent.data.session,rotated.data.session);
  // Janela de tolerância de 10 s, no banco (auth.used_refresh.rotated_at): depois dela, o replay derruba a família.
  await new Promise(resolve=>setTimeout(resolve,10_100));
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
 await t.test('país e idioma: a operação define o país, a pessoa só troca o idioma',async()=>{
  // A entrada pela API tem limite por IP, gasto pelos testes anteriores: a sessão sai do Auth direto.
  const sessaoDoAuth=(await login(1)).session,csrf=randomBytes(32).toString('base64url');
  const headers={origin,cookie:`__Host-sf_access=${sessaoDoAuth.access_token}; __Host-sf_refresh=${sessaoDoAuth.refresh_token}; __Host-sf_csrf=${csrf}`,'x-csrf-token':csrf};
  const antes=await app.inject({method:'GET',url:'/v1/web/acesso/sessao',headers});assert.equal(antes.statusCode,200,antes.body);
  assert.equal(antes.json().usuario.regiao.pais,'BR');assert.equal(antes.json().usuario.idioma,'pt-BR');assert.ok(antes.json().usuario.regiao.servicos.includes('legislacao'));
  // Ninguém do portal altera o país nem grava o idioma direto na tabela.
  const grants=await admin.query(`select has_column_privilege('authenticated','public.organizations','country_code','UPDATE') as pais,
   has_column_privilege('authenticated','public.profiles','locale','UPDATE') as idioma,
   has_function_privilege('authenticated','auth.set_organization_region(uuid,text,text)','EXECUTE') as regiao`);
  assert.deepEqual(grants.rows[0],{pais:false,idioma:false,regiao:false});
  await assert.rejects(admin.query("update public.organizations set country_code='ES' where id=$1",[orgs[1]]),/organizations_country_code_check/);
  await admin.query("select auth.set_organization_region($1,'CL','es')",[orgs[1]]);
  try{
   // A sessão aberta já recebe o país novo: a conta é lida do banco a cada pedido.
   const sessao=await app.inject({method:'GET',url:'/v1/web/acesso/sessao',headers});assert.equal(sessao.statusCode,200,sessao.body);
   const conta=sessao.json().usuario;
   assert.equal(conta.organizacao.pais,'CL');assert.equal(conta.idioma,'es');assert.equal(conta.regiao.moeda,'CLP');assert.equal(conta.regiao.documentoFiscal,'RUT');
   assert.ok(!conta.regiao.servicos.includes('legislacao'));assert.ok(!conta.regiao.servicos.includes('assinaturaOnline'));
   // A pessoa escolhe português; o país continua Chile e nada é liberado.
   let r=await app.inject({method:'POST',url:'/v1/web/conta/idioma',headers,payload:{idioma:'pt-BR'}});
   assert.equal(r.statusCode,200,r.body);assert.equal(r.json().usuario.idioma,'pt-BR');assert.equal(r.json().usuario.regiao.pais,'CL');
   assert.ok(!r.json().usuario.regiao.servicos.includes('legislacao'));
   assert.equal((await admin.query('select locale from public.profiles where id=$1',[ids[1]])).rows[0].locale,'pt-BR');
   r=await app.inject({method:'POST',url:'/v1/web/conta/idioma',headers,payload:{idioma:'fr'}});assert.equal(r.statusCode,400);
   r=await app.inject({method:'POST',url:'/v1/web/conta/idioma',headers,payload:{idioma:null}});
   assert.equal(r.statusCode,200,r.body);assert.equal(r.json().usuario.idioma,'es');
   // CNPJ, UF e fuso do Brasil são recusados para a empresa no Chile.
   const unidade=(dados)=>app.inject({method:'POST',url:'/v1/portal/unidades',headers,payload:{id:randomUUID(),operacaoId:randomUUID(),versaoBase:0,dados:{nome:'Cocina Andina',segmento:'restaurante',...dados}}});
   r=await unidade({fuso:'America/Santiago',cnpj:'11222333000181'});assert.equal(r.statusCode,400);assert.match(r.json().erro,/CNPJ vale só para empresas do Brasil/);
   r=await unidade({fuso:'America/Santiago',uf:'SP'});assert.equal(r.statusCode,400);assert.match(r.json().erro,/UF vale só/);
   r=await unidade({fuso:'America/Sao_Paulo'});assert.equal(r.statusCode,400);assert.match(r.json().erro,/fuso horário do país/);
   r=await app.inject({method:'POST',url:'/v1/portal/gestao/clientes',headers,payload:{id:randomUUID(),versaoBase:0,dados:{nome:'Cliente',documento:'12345678901'}}});
   assert.equal(r.statusCode,400);assert.match(r.json().erro,/CPF e CNPJ valem só/);
  }finally{await admin.query("select auth.set_organization_region($1,'BR','pt-BR')",[orgs[1]]);await admin.query('update public.profiles set locale=null where id=$1',[ids[1]]);}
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
  // A avaliação gratuita sem cartão não tem os 7 dias de tolerância; o portal
  // recebe a tolerância, o uso e o limite pelo billing_status nativo.
  const status=(await client.rpc('billing_status',{p_organization_id:orgs[0]})).data;
  assert.equal(status.nativeTrial,true);assert.equal(status.tolerancia,false);assert.equal(status.toleranciaAte,null);
  assert.equal(status.limite.plano,'essencial');assert.equal(typeof status.uso.unidades,'number');assert.equal(typeof status.uso.membros,'number');
 });
 await t.test('pagamento recusado tem 7 dias de tolerância, inclusive para aceitar convite',async()=>{
  const client=backend.createClient();assert.equal((await client.auth.signInWithPassword({email:'native0@example.invalid',password:nextPassword})).error,null);
  await admin.query("update app_private.billing_accounts set status='past_due',subscription_id='sub_NativeGrace',period_end=extract(epoch from now()+interval '30 days')::bigint where organization_id=$1",[orgs[0]]);
  try{
   const access=(await client.rpc('subscription_access',{p_organization_id:orgs[0]})).data;
   assert.equal(access.permiteOperacoes,true);assert.equal(access.tolerancia,true);assert.equal(access.politica,'2026-11-05');
   const since=Number((await admin.query('select past_due_since from app_private.billing_accounts where organization_id=$1',[orgs[0]])).rows[0].past_due_since);
   assert.equal(access.toleranciaAte,since+604800);
   assert.equal((await admin.query('select app_private.organization_entitled($1) as value',[orgs[0]])).rows[0].value,true);
   const status=(await client.rpc('billing_status',{p_organization_id:orgs[0]})).data;
   assert.equal(status.tolerancia,true);assert.equal(status.toleranciaAte,since+604800);
   await admin.query("update app_private.billing_accounts set past_due_since=floor(extract(epoch from now()-interval '7 days'))::bigint where organization_id=$1",[orgs[0]]);
   assert.equal((await client.rpc('subscription_access',{p_organization_id:orgs[0]})).data.permiteOperacoes,false);
   assert.equal((await admin.query('select app_private.organization_entitled($1) as value',[orgs[0]])).rows[0].value,false);
  }finally{
   await admin.query("update app_private.billing_accounts set status='trialing',subscription_id=null,period_end=extract(epoch from now())::bigint-1 where organization_id=$1",[orgs[0]]);
  }
 });
 await t.test('fila SMTP cifra o link e entrega por transporte configurado',async()=>{
  const authPool=new pg.Pool({connectionString:env.AUTH_DATABASE_URL,ssl:false}),sent=[];
  const mailer=await createMailer({...env,MAIL_ENCRYPTION_KEY:randomBytes(32).toString('base64'),SMTP_FROM:'Bopra <test@example.invalid>'},authPool,{transport:{sendMail:async message=>sent.push(message),close(){}}});
  try{await mailer.enqueue({email:'native@example.invalid',url:origin+'/#recovery_token=secret-value'});
   const row=(await admin.query('select payload from auth.mail_outbox order by created_at desc limit 1')).rows[0];assert.ok(!row.payload.includes('secret-value'));await mailer.drain();assert.equal(sent.length,1);assert.match(sent[0].text,/secret-value/);
  }finally{await mailer.close();await authPool.end();}
 });
});
