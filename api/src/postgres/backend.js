import { pruneExpiredAuth } from './maintenance.js';
import { databasePool,result } from './database.js';
import { authService } from './auth.js';
import { token,digest } from './passwords.js';
import { createMailer } from './mail.js';
import { iniciarAlertas } from '../notificacoes/alertas.js';
import { sharedDeviceService } from './shared-devices.js';
import { postgresLimitStore } from '../account-limit.js';
const rpcTypes={
 account_context:{},portal_snapshot_json:{},api_readiness_v2:{},
 // Snapshot recortado e histórico paginado do portal (migration 20261102120000).
 portal_snapshot_window_json:{p_janela:'timestamptz',p_desde:'timestamptz'},
 portal_records_page_json:{p_organization_id:'uuid',p_entity:'text',p_de:'timestamptz',p_ate:'timestamptz',p_unit_id:'uuid',p_visit_id:'uuid',p_limit:'integer',p_cursor_em:'timestamptz',p_cursor_id:'uuid'},
 apply_sync_batch:{p_changes:'jsonb'},append_audit_events:{p_events:'jsonb'},
 apply_portal_change:{p_change:'jsonb'},visit_templates_json:{p_organization_id:'uuid'},account_context_roteiros:{},
 reserve_lot_range:{p_unit_id:'uuid',p_device_id:'uuid',p_date:'date',p_request_id:'uuid'},
 subscription_access:{p_organization_id:'uuid'},billing_status:{p_organization_id:'uuid'},
 evidence_metadata:{p_id:'uuid'},organization_members_context:{},
 prepare_member_creation:{p_operation_id:'uuid',p_body:'jsonb'},
 finalize_member_creation:{p_operation_id:'uuid',p_user_id:'uuid'},
 save_organization_member:{p_user_id:'uuid',p_operation_id:'uuid',p_base_version:'bigint',p_body:'jsonb'},
 // Convites de membro (migration 20261102170000): os três últimos rodam sem sessão (anon).
 organization_member_invites:{},create_member_invite:{p_operation_id:'uuid',p_token_hash:'text',p_body:'jsonb'},
 resend_member_invite:{p_invite_id:'uuid',p_operation_id:'uuid',p_token_hash:'text'},revoke_member_invite:{p_invite_id:'uuid'},
 member_invite_preview:{p_token_hash:'text'},claim_member_invite:{p_token_hash:'text'},finalize_member_invite:{p_token_hash:'text',p_user_id:'uuid',p_nonce:'uuid'},
 save_portal_unit:{p_organization_id:'uuid',p_id:'uuid',p_request_id:'uuid',p_base_version:'bigint',p_body:'jsonb'},
 organization_identity:{p_organization_id:'uuid'},organization_identity_logo:{p_organization_id:'uuid'},
 save_organization_identity:{p_organization_id:'uuid',p_base_version:'bigint',p_body:'jsonb'},
 save_organization_logo:{p_organization_id:'uuid',p_base_version:'bigint',p_mime:'text',p_logo_base64:'text'},
 reset_organization_identity:{p_organization_id:'uuid',p_base_version:'bigint'},
 implementation_plan:{p_organization_id:'uuid'},save_implementation_step:{p_organization_id:'uuid',p_id:'uuid',p_base_version:'bigint',p_body:'jsonb'},delete_implementation_step:{p_organization_id:'uuid',p_id:'uuid',p_base_version:'bigint'},
 maintenance_overview:{p_organization_id:'uuid'},save_maintenance_plan:{p_organization_id:'uuid',p_id:'uuid',p_base_version:'bigint',p_body:'jsonb'},
 save_maintenance_ticket:{p_organization_id:'uuid',p_id:'uuid',p_base_version:'bigint',p_body:'jsonb'},save_calibration:{p_organization_id:'uuid',p_id:'uuid',p_base_version:'bigint',p_body:'jsonb'},
 corrective_action_reviews:{p_organization_id:'uuid'},review_corrective_action:{p_organization_id:'uuid',p_record_id:'uuid',p_base_version:'bigint',p_decision:'text',p_reason:'text'},
 consultancy_overview:{p_organization_id:'uuid'},organization_suppliers:{p_organization_id:'uuid'},
 save_consultancy_client:{p_organization_id:'uuid',p_id:'uuid',p_base_version:'bigint',p_body:'jsonb'},save_consultancy_contract:{p_organization_id:'uuid',p_id:'uuid',p_base_version:'bigint',p_body:'jsonb'},
 save_consultancy_time_entry:{p_organization_id:'uuid',p_id:'uuid',p_base_version:'bigint',p_body:'jsonb'},save_consultancy_supplier:{p_organization_id:'uuid',p_id:'uuid',p_base_version:'bigint',p_body:'jsonb'},
 delete_consultancy_record:{p_organization_id:'uuid',p_kind:'text',p_id:'uuid',p_base_version:'bigint'},
 consultancy_finance:{p_organization_id:'uuid',p_months:'integer'},save_consultancy_finance_settings:{p_organization_id:'uuid',p_base_version:'bigint',p_body:'jsonb'},
 save_consultancy_expense:{p_organization_id:'uuid',p_id:'uuid',p_base_version:'bigint',p_body:'jsonb'},save_consultancy_receivable:{p_organization_id:'uuid',p_id:'uuid',p_base_version:'bigint',p_body:'jsonb'},
 delete_consultancy_finance_record:{p_organization_id:'uuid',p_kind:'text',p_id:'uuid',p_base_version:'bigint'},
 training_overview:{p_organization_id:'uuid'},my_trainings:{p_organization_id:'uuid'},
 submit_training_attempt:{p_organization_id:'uuid',p_id:'uuid',p_course_id:'text',p_course_version:'integer',p_answers:'jsonb'},
 save_training_assignment:{p_organization_id:'uuid',p_id:'uuid',p_base_version:'bigint',p_body:'jsonb'},
 remove_training_assignment:{p_organization_id:'uuid',p_id:'uuid',p_base_version:'bigint'},
 notice_board:{p_organization_id:'uuid'},save_notice:{p_organization_id:'uuid',p_id:'uuid',p_base_version:'bigint',p_body:'jsonb'},
 archive_notice:{p_organization_id:'uuid',p_id:'uuid',p_base_version:'bigint'},confirm_notice_read:{p_organization_id:'uuid',p_id:'uuid',p_version:'bigint'},
 shift_week:{p_organization_id:'uuid',p_unit_id:'uuid',p_week:'date'},my_shifts:{p_organization_id:'uuid'},
 save_shift_assignment:{p_organization_id:'uuid',p_id:'uuid',p_base_version:'bigint',p_body:'jsonb'},delete_shift_assignment:{p_organization_id:'uuid',p_id:'uuid',p_base_version:'bigint'},
 confirm_shift_presence:{p_organization_id:'uuid',p_id:'uuid'},
 set_my_locale:{p_locale:'text'},my_notification_preferences:{p_organization_id:'uuid'},save_my_notification_preferences:{p_organization_id:'uuid',p_body:'jsonb'},weekly_digest_preview:{p_organization_id:'uuid'},
 save_unit_access:{p_organization_id:'uuid',p_user_id:'uuid',p_unit_id:'uuid',p_request_id:'uuid',p_base_version:'bigint',p_modules:'text[]',p_active:'boolean'},
 // Alérgenos para o salão (G11; migration 20261030140000). A leitura pública roda como anon.
 allergen_public_links:{p_organization_id:'uuid'},revoke_allergen_public_link:{p_organization_id:'uuid',p_id:'uuid'},
 create_allergen_public_link:{p_organization_id:'uuid',p_id:'uuid',p_unit_id:'uuid',p_token_hash:'text',p_display_name:'text'},
 public_allergen_matrix:{p_token_hash:'text'},
 // Rotinas da equipe (G18; migration 20261030170000).
 team_routines:{p_organization_id:'uuid'},save_team_routine:{p_organization_id:'uuid',p_id:'uuid',p_base_version:'bigint',p_body:'jsonb'}
};
// RPCs executadas sem sessão (role anon); todas as outras exigem token válido.
const anonymousRpcs=new Set(['api_readiness_v2','public_allergen_matrix','member_invite_preview','claim_member_invite','finalize_member_invite']);
const tables={
 profiles:['id','email','display_name','professional_registration'],
 organization_memberships:['organization_id','user_id','role','status','created_at'],
 units:['id','organization_id','name','segment','cnpj','municipality','state_code','local_responsible','time_zone','active','version'],
 unit_memberships:['organization_id','unit_id','user_id','modules','active','version'],
 accessible_synced_records:['record_id','organization_id','unit_id','body','version','entity','is_deleted']
};
const denied=()=>Object.assign(new Error('Acesso recusado.'),{code:'42501',statusCode:403});
const checkBucket=b=>{if(!['saniflow-documentos','saniflow-evidencias'].includes(b))throw denied();};
const poolSize=(value,fallback)=>{if(value==null||value==='')return fallback;const n=Number(value);if(!Number.isInteger(n)||n<1||n>100)throw new Error('Tamanho de pool inválido.');return n;};
export async function postgresBackend(env,{sendRecovery,mailTransport}={}){
 // Tamanho dos pools por instância (DATABASE_POOL_MAX e AUTH_DATABASE_POOL_MAX;
 // com duas instâncias, 8 e 4 cabem em max_connections=60: infra/deploy/README.md).
 const pool=databasePool(env.DATABASE_URL,env,{role:'bopra_api',max:poolSize(env.DATABASE_POOL_MAX,12)});
 const authPool=databasePool(env.AUTH_DATABASE_URL,env,{role:'bopra_auth',max:poolSize(env.AUTH_DATABASE_POOL_MAX,8)});
 // WORKER (padrão 1): só a instância WORKER=1 roda os timers de fundo (envio de
 // e-mail, alertas e limpeza). Com duas instâncias, a outra usa WORKER=0 e
 // continua pondo e-mails na fila (infra/deploy/README.md).
 if(env.WORKER!==undefined&&env.WORKER!==''&&!['0','1'].includes(env.WORKER))throw new Error('WORKER precisa ser 0 ou 1.');
 const worker=env.WORKER!=='0';
 const mailer=sendRecovery?null:await createMailer(env,authPool,{transport:mailTransport,worker});
 // Limites por conta compartilhados entre instâncias (auth.rate_limits, 20261102130000).
 const limitStore=postgresLimitStore(authPool);
 const auth=authService(authPool,{sendRecovery:sendRecovery||mailer?.enqueue,origin:env.PASSWORD_RECOVERY_URL});
 // Alertas de temperatura e resumo de validades por e-mail (desligáveis com NOTIFICACOES=false).
 const alertas=env.NOTIFICACOES==='false'||!worker?null:iniciarAlertas({pool:authPool,mailer,portalUrl:env.PASSWORD_RECOVERY_URL,
   intervaloMs:Number(env.NOTIFICACOES_INTERVALO_MS)||60000});
 // Uma ida ao banco abre a transação, troca o papel e grava as claims (antes
 // eram três: begin, set local role e set_config). A consulta sem parâmetros
 // vai pelo protocolo simples, que aceita vários comandos; os valores entram
 // com escapeLiteral do próprio pg. O SET LOCAL e as claims continuam valendo
 // só dentro desta transação, e a RLS vê o mesmo papel e o mesmo auth.uid().
 async function asActor(claims,action){
   const c=await pool.connect();let broken;
   try{
     await c.query(claims?'begin;set local role authenticated;select set_config(\'request.jwt.claim.sub\','+c.escapeLiteral(String(claims.id))+',true),set_config(\'request.jwt.claims\','
       +c.escapeLiteral(JSON.stringify({sub:claims.id,session_id:claims.session_id}))+',true)':'begin;set local role anon');
     const r=await action(c);await c.query('commit');return r;
   }catch(e){await c.query('rollback').catch(error=>{broken=error;});throw e;}
   finally{c.release(broken);}
 }
 async function bytes(claims,bucket,name){
   checkBucket(bucket);
   return asActor(claims,async c=>{
     const r=await c.query('select d.bytes,o.metadata from storage.object_data d join storage.objects o on o.id=d.object_id where o.bucket_id=$1 and o.name=$2',[bucket,name]);
     if(r.rowCount!==1)throw denied();
     return new Blob([r.rows[0].bytes],{type:r.rows[0].metadata.mimetype});
   });
 }
 function createClient(headers={},signal){
   const access=(headers.Authorization||headers.authorization||'').replace(/^Bearer /,'');
   const clientAuth=auth.client(access);
   const res=action=>result(action,signal);
   // O cliente vive uma requisição: a sessão é conferida uma vez por token, não
   // a cada consulta (o snapshot faz cerca de dez). Token trocado (renovação no
   // meio da requisição) é conferido de novo; falha não fica guardada.
   let validated=null;
   const claims=async()=>{
     signal?.throwIfAborted();
     const current=clientAuth.accessToken;
     if(validated?.token!==current){
       const promise=auth.validate(current);validated={token:current,promise};
       promise.catch(()=>{if(validated?.promise===promise)validated=null;});
     }
     return validated.promise;
   };
   return {
     auth:clientAuth,
     rpc:(name,args={})=>res(async()=>{
       const spec=rpcTypes[name];if(!spec||Object.keys(args).some(k=>!Object.hasOwn(spec,k)))throw denied();
       const keys=Object.keys(spec),values=keys.map(k=>spec[k]==='jsonb'?JSON.stringify(args[k]??null):args[k]??null);
       const sql='select public.'+name+'('+keys.map((k,i)=>k+'=>$'+(i+1)+'::'+spec[k]).join(',')+') as value';
       return asActor(anonymousRpcs.has(name)?null:await claims(),async c=>(await c.query(sql,values)).rows[0].value);
     }),
     from(table){
       const allowed=tables[table];if(!allowed)throw denied();
       let fields=allowed,filters=[],sort=null,single=false,limit=10000;
       const column=k=>{if(!allowed.includes(k))throw denied();return '"'+k+'"';};
       const query={
         select(value){fields=value==='*'?allowed:value.split(',');fields.forEach(column);return query;},
         eq(k,v){column(k);filters.push({k,v});return query;},
         in(k,v){column(k);if(!Array.isArray(v)||v.length>10000)throw denied();filters.push({k,v,list:true});return query;},
         order(k,{ascending=true}={}){sort=column(k)+(ascending?' asc':' desc');return query;},
         limit(n){if(!Number.isSafeInteger(n)||n<1||n>10000)throw denied();limit=n;return query;},
         maybeSingle(){single=true;return query;},
         then(resolve,reject){return res(async()=>{
           const values=[],where=filters.map(f=>{values.push(f.v);return column(f.k)+(f.list?' = any($'+values.length+')':' = $'+values.length);});
           const sql='select '+fields.map(column).join(',')+' from public.'+table+(where.length?' where '+where.join(' and '):'')+(sort?' order by '+sort:'')+' limit '+limit;
           const rows=await asActor(await claims(),async c=>(await c.query(sql,values)).rows);
           if(single&&rows.length>1)throw denied();return single?rows[0]||null:rows;
         }).then(resolve,reject);}
       };return query;
     },
     storage:{from(bucket){checkBucket(bucket);return {
       upload:(name,content,options)=>res(async()=>{
         if(options?.upsert)throw denied();
         const data=Buffer.from(content);const actor=await claims();
         await asActor(actor,c=>c.query('select public.store_private_file($1,$2,$3,$4)',[bucket,name,data,options.contentType]));
         return {path:name};
       }),
       download:name=>res(async()=>bytes(await claims(),bucket,name)),
       createSignedUrl:(name,seconds)=>res(async()=>{
         if(seconds!==60)throw denied();
         const actor=await claims();
         await asActor(actor,async c=>{const r=await c.query('select 1 from storage.objects o join storage.object_data d on d.object_id=o.id where o.bucket_id=$1 and o.name=$2',[bucket,name]);if(!r.rowCount)throw denied();});
         const secret=token();
         await authPool.query("insert into auth.download_tickets(token_hash,user_id,session_id,bucket,name,expires_at) values($1,$2,$3,$4,$5,now()+interval '60 seconds')",
           [digest(secret),actor.id,actor.session_id,bucket,name]);
         return {signedUrl:new URL('/v1/files/ticket/'+secret,env.API_PUBLIC_URL||env.WEB_ORIGINS.split(',')[0]).href};
       })
     };}}
   };
 }
 async function downloadTicket(secret){
   if(!/^[A-Za-z0-9_-]{43}$/.test(secret))throw denied();
   // Uso único: o ticket válido é consumido no mesmo comando que o confere.
   // Dois pedidos simultâneos disputam a mesma linha; só um recebe o retorno.
   const r=await authPool.query(`delete from auth.download_tickets t using auth.sessions s,auth.users u
     where t.token_hash=$1 and s.id=t.session_id and u.id=s.user_id and t.expires_at>now()
     and s.not_after>now() and s.purpose='access' and not u.disabled and auth.account_enabled(u.id)
     returning t.bucket,t.name,t.session_id,s.user_id`,[digest(secret)]);
   if(r.rowCount!==1)throw denied();const t=r.rows[0];
   return bytes({id:t.user_id,session_id:t.session_id},t.bucket,t.name);
 }
 let closed=false,maintenance=null;
 const maintenanceTimer=worker?setInterval(()=>{
   if(!closed&&!maintenance)maintenance=Promise.all([pruneExpiredAuth(authPool),limitStore.prune()]).catch(()=>{}).finally(()=>{maintenance=null;});
 },300000):null;maintenanceTimer?.unref();
 return {createClient,authAdmin:auth.admin,downloadTicket,limitStore,worker,
   // Aparelho da cozinha e PIN (item 9); depende da migration 20261030110000.
   sharedDevices:sharedDeviceService(authPool,{mint:auth.mint,active:auth.active}),
   // E-mails avulsos (convite de membro); null quando o SMTP não está configurado.
   notify:mailer?(message,options)=>mailer.enqueue(message,options):null,
   alertas,
   ready:async()=>{
     const [r,apiRole,authRole,queue,projection]=await Promise.all([
       createClient().rpc('api_readiness_v2'),
       pool.query("select not rolsuper and not rolbypassrls and not rolcreaterole and not rolcreatedb and not rolinherit as safe from pg_roles where rolname=current_user and current_user=session_user"),
       authPool.query("select not rolsuper and not rolbypassrls and not rolcreaterole and not rolcreatedb and not rolinherit as safe from pg_roles where rolname=current_user and current_user=session_user"),
       authPool.query("select not exists(select 1 from auth.mail_outbox where delivered_at is null and attempts>=3 and created_at>now()-interval '30 minutes') as ready"),
       // O snapshot lê os corpos já serializados nas colunas geradas (20261027000000).
       pool.query("select count(*)=2 as ready from pg_attribute where attrelid='public.synced_records'::regclass and attname in('body_wire','body_without_costs_wire') and not attisdropped and attgenerated='s'")
     ]);
     return !r.error&&r.data===true&&apiRole.rows[0]?.safe===true&&authRole.rows[0]?.safe===true&&queue.rows[0]?.ready===true&&projection.rows[0]?.ready===true;
   },
   close:async()=>{if(closed)return;closed=true;if(maintenanceTimer)clearInterval(maintenanceTimer);await maintenance;await alertas?.parar();await mailer?.close();await Promise.all([pool.end(),authPool.end()]);}
 };
}
