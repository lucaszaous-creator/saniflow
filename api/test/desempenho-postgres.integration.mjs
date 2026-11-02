// Relatório de desempenho de 02/11 no PostgreSQL real: snapshot recortado e
// histórico com RLS, uma ida a menos por transação no asActor, renovação com
// janela de 10 s vinda de dois pools diferentes, limites por conta
// compartilhados entre instâncias e WORKER. Banco descartável apenas.
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { randomUUID,randomBytes } from 'node:crypto';
import { buildApp } from '../src/server.js';
import { postgresBackend } from '../src/postgres/backend.js';
import { migrate } from '../scripts/migrate-postgres.mjs';
import { digest } from '../src/postgres/passwords.js';
const adminUrl=process.env.MIGRATION_DATABASE_URL;
if(!adminUrl)throw new Error('Execute somente em PostgreSQL descartável com MIGRATION_DATABASE_URL.');
const origin='http://localhost:4173',password='Perf-Test!Pass123',DIA=86_400_000;

test('PostgreSQL próprio: snapshot recortado, asActor, renovação entre pools e limites compartilhados',async t=>{
 await migrate(adminUrl);
 const admin=new pg.Pool({connectionString:adminUrl,ssl:false});t.after(()=>admin.end());
 const secret=randomBytes(32).toString('hex');
 for(const role of ['bopra_api','bopra_auth','saniflow_document_validator','saniflow_evidence_validator']){
  const q=await admin.query("select format('alter role %I login password %L',$1::text,$2::text) as sql",[role,secret]);await admin.query(q.rows[0].sql);
 }
 const dsn=role=>{const u=new URL(adminUrl);u.username=role;u.password=secret;return u.href;};
 const env={NODE_ENV:'test',DATABASE_TLS:'false',DATABASE_URL:dsn('bopra_api'),AUTH_DATABASE_URL:dsn('bopra_auth'),
  DOCUMENT_DATABASE_URL:dsn('saniflow_document_validator'),EVIDENCE_DATABASE_URL:dsn('saniflow_evidence_validator'),
  WEB_ORIGINS:origin,PASSWORD_RECOVERY_URL:origin+'/portal/',API_PUBLIC_URL:origin,COOKIE_SECURE:'false',NOTIFICACOES:'false'};
 // Duas "instâncias": dois backends, cada um com os seus pools.
 const backendA=await postgresBackend(env,{sendRecovery:async()=>{}}),backendB=await postgresBackend({...env,WORKER:'0'},{sendRecovery:async()=>{}});
 const appA=await buildApp({env,logger:false,backendImplementation:backendA,loginRateLimitMax:1000});t.after(()=>appA.close());
 const appB=await buildApp({env,logger:false,backendImplementation:backendB,loginRateLimitMax:1000});t.after(()=>appB.close());
 const tag=randomUUID().slice(0,8),gestor=randomUUID(),cozinha=randomUUID(),org=randomUUID(),unit=randomUUID();
 const email=who=>`${who}-${tag}@example.invalid`;
 for(const [id,who] of [[gestor,'gestor'],[cozinha,'cozinha']])assert.equal((await backendA.authAdmin.createUser({id,email:email(who),password})).error,null);
 await admin.query('select auth.provision_organization($1,$2,$3,$4,$5)',[gestor,org,'Empresa '+tag,'perf-'+tag,'Gestora']);
 await admin.query("insert into public.profiles(id,email,display_name) values($1,$2,'Cozinha') on conflict do nothing",[cozinha,email('cozinha')]);
 await admin.query("insert into public.organization_memberships(organization_id,user_id,role) values($1,$2,'equipeCozinha')",[org,cozinha]);
 await admin.query("insert into public.units(id,organization_id,name,segment) values($1,$2,'Cozinha central','restaurante')",[unit,org]);
 // A cozinha só tem validades: medição e equipamento não podem aparecer para ela.
 await admin.query("insert into public.unit_memberships(organization_id,unit_id,user_id,modules) values($1,$2,$3,array['validades'])",[org,unit,cozinha]);
 const ids={velha:randomUUID(),nova:randomUUID(),media:randomUUID(),loteAberto:randomUUID(),loteBaixado:randomUUID(),loteBaixadoNovo:randomUUID(),equipamento:randomUUID(),apagar:randomUUID()};
 const inserir=async(entity,id,body,diasAtras)=>{
  const change=randomUUID(),corpo={id,unidadeId:unit,...body};
  await admin.query(`insert into public.record_versions(organization_id,entity,record_id,version,base_version,unit_id,change_id,change_type,body,submitted_body,actor_id,client_created_at,request_hash,is_deleted)
    values($1,$2,$3,1,0,$4,$5,'criacao',$6,$6,$7,now(),$8,false)`,[org,entity,id,unit,change,corpo,gestor,'a'.repeat(64)]);
  await admin.query(`insert into public.synced_records(organization_id,unit_id,entity,record_id,version,body,last_change_id,updated_by,updated_at)
    values($1,$2,$3,$4,1,$5,$6,$7,now()-$8::int*interval '1 day')`,[org,unit,entity,id,corpo,change,gestor,diasAtras]);
 };
 const medicao=(leitura,diasAtras)=>({equipamentoId:ids.equipamento,nomeDoEquipamento:'Geladeira',leitura,minimo:0,maximo:5,dentroDaFaixa:leitura<=5,turno:'MANHA',emMillis:Date.now()-diasAtras*DIA});
 const lote=(codigo,extra={})=>({produtoId:randomUUID(),nomeDoProduto:'Arroz',codigo,condicao:'RESFRIADO',quantidade:2,unidadeDeMedida:'kg',manipuladoEmIso:'2026-07-01T10:00:00-03:00',venceEmIso:'2026-07-04T23:59:00-03:00',criadoEmMillis:Date.now()-150*DIA,...extra});
 await inserir('equipamento',ids.equipamento,{nome:'Geladeira',minimo:0,maximo:5,turnos:['MANHA'],ativo:true},200);
 await inserir('medicao',ids.velha,medicao(3,120),120);
 await inserir('medicao',ids.media,medicao(4,30),30);
 await inserir('medicao',ids.nova,medicao(9,1),1);
 await inserir('medicao',ids.apagar,medicao(2,2),2);
 await inserir('lote',ids.loteAberto,lote('L-ABERTO'),150);
 await inserir('lote',ids.loteBaixado,lote('L-BAIXADO',{baixaEmMillis:Date.now()-140*DIA,baixaMotivo:'CONSUMO'}),140);
 await inserir('lote',ids.loteBaixadoNovo,lote('L-NOVO',{baixaEmMillis:Date.now()-3*DIA,baixaMotivo:'DESCARTE_AVARIA'}),3);
 const entrar=async(app,who)=>{
  const r=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:{email:email(who),senha:password}});
  assert.equal(r.statusCode,200,r.body);
  return {origin,cookie:r.headers['set-cookie'].map(value=>value.split(';')[0]).join('; ')};
 };
 const webGestor=await entrar(appA,'gestor'),webCozinha=await entrar(appB,'cozinha');

 await t.test('?dias=90 recorta no banco e respeita módulo e escopo (RLS)',async()=>{
  const g=await appA.inject({url:'/v1/portal/snapshot?dias=90',headers:webGestor});assert.equal(g.statusCode,200,g.body);
  const d=g.json().dados;
  assert.deepEqual(new Set(d.temperatures.map(r=>r._recordId)),new Set([ids.nova,ids.media,ids.apagar]));
  assert.deepEqual(new Set(d.lots.map(r=>r._recordId)),new Set([ids.loteAberto,ids.loteBaixadoNovo]));
  assert.ok(d.equipment.some(r=>r.id===ids.equipamento),'cadastro antigo vem sempre');
  assert.equal(g.json().janela.dias,90);assert.ok(Number.isFinite(Date.parse(g.json().janela.geradoEm)));
  const completo=(await appA.inject({url:'/v1/portal/snapshot',headers:webGestor})).json().dados;
  assert.equal(completo.temperatures.length,4,'sem parâmetro continua completo');assert.equal(completo.lots.length,3);
  const c=(await appB.inject({url:'/v1/portal/snapshot?dias=90',headers:webCozinha})).json().dados;
  assert.deepEqual(c.temperatures,[],'sem o módulo temperaturas, nenhuma medição');assert.deepEqual(c.equipment,[]);
  assert.deepEqual(new Set(c.lots.map(r=>r._recordId)),new Set([ids.loteAberto,ids.loteBaixadoNovo]));
  const ruim=await appA.inject({url:'/v1/portal/snapshot?dias=401',headers:webGestor});assert.equal(ruim.statusCode,400);
 });

 await t.test('?desde= traz a mudança e a lápide, e a lápide respeita o módulo',async()=>{
  const base=(await appA.inject({url:'/v1/portal/snapshot?dias=90',headers:webGestor})).json();
  // Mais de um minuto antes de desde (margem do delta): o resto fica parado no passado.
  await admin.query("update public.synced_records set updated_at=now()-interval '5 minutes' where organization_id=$1 and updated_at>now()-interval '5 minutes'",[org]);
  const desde=new Date(Date.parse(base.janela.geradoEm)-0).toISOString();
  await admin.query("update public.synced_records set version=2,body=body||'{\"leitura\":4.5}',updated_at=now() where record_id=$1",[ids.media]);
  await admin.query("update public.synced_records set version=2,is_deleted=true,updated_at=now() where record_id=$1",[ids.apagar]);
  await admin.query("update public.synced_records set version=2,body=body||'{\"baixaEmMillis\":1,\"baixaMotivo\":\"CONSUMO\"}',updated_at=now() where record_id=$1",[ids.loteAberto]);
  const g=await appA.inject({url:'/v1/portal/snapshot?desde='+encodeURIComponent(desde),headers:webGestor});assert.equal(g.statusCode,200,g.body);
  const {dados,delta}=g.json();
  assert.deepEqual(dados.temperatures.map(r=>[r._recordId,r.value]),[[ids.media,4.5]]);
  assert.deepEqual(dados.lots.map(r=>r._recordId),[ids.loteAberto],'lote que recebeu baixa volta no delta');
  assert.ok(dados.equipment.some(r=>r.id===ids.equipamento),'cadastros inteiros');
  assert.deepEqual(delta.excluidos.map(r=>[r.entidade,r.id,r.excluido]),[['medicao',ids.apagar,true]]);
  const c=(await appB.inject({url:'/v1/portal/snapshot?desde='+encodeURIComponent(desde),headers:webCozinha})).json();
  assert.deepEqual(c.delta.excluidos,[],'lápide de medição não vaza para quem não lê temperaturas');
  assert.deepEqual(c.dados.temperatures,[]);
 });

 await t.test('histórico paginado: cursor estável, período pela data do fato e RLS',async()=>{
  const dia=ms=>new Date(ms-3*3600_000).toISOString().slice(0,10);
  const q=`entidade=medicao&de=${dia(Date.now()-200*DIA)}&ate=${dia(Date.now())}&limite=1`;
  const vistos=[];let cursor='';
  for(let i=0;i<5;i++){
   const r=await appA.inject({url:'/v1/portal/registros?'+q+(cursor?'&cursor='+cursor:''),headers:webGestor});assert.equal(r.statusCode,200,r.body);
   vistos.push(...r.json().itens.map(x=>x._recordId));cursor=r.json().proximoCursor;if(!cursor)break;
  }
  assert.deepEqual(vistos,[ids.nova,ids.media,ids.velha],'mais recente primeiro, sem repetir nem pular, sem o excluído');
  const curto=(await appA.inject({url:`/v1/portal/registros?entidade=medicao&de=${dia(Date.now()-40*DIA)}&ate=${dia(Date.now()-20*DIA)}&unidade=${unit}`,headers:webGestor})).json();
  assert.deepEqual(curto.itens.map(x=>x._recordId),[ids.media],'período pelo emMillis');
  const cozinha=(await appB.inject({url:'/v1/portal/registros?'+q,headers:webCozinha})).json();
  assert.deepEqual(cozinha.itens,[],'RLS: a cozinha sem temperaturas não lê medição');
  const lotes=(await appB.inject({url:`/v1/portal/registros?entidade=lote&de=${dia(Date.now()-200*DIA)}&ate=${dia(Date.now())}`,headers:webCozinha})).json();
  assert.equal(lotes.itens.length,3);
  assert.equal((await appA.inject({url:'/v1/portal/registros?'+q.replace('limite=1','limite=501'),headers:webGestor})).statusCode,400);
 });

 await t.test('asActor: begin, papel e claims numa ida só, e a RLS segue valendo',async()=>{
  const original=pg.Client.prototype.query;const textos=[];
  pg.Client.prototype.query=function(config,...rest){textos.push(typeof config==='string'?config:config?.text||'');return original.call(this,config,...rest);};
  try{assert.equal((await appB.inject({url:'/v1/portal/snapshot?dias=90',headers:webCozinha})).statusCode,200);}
  finally{pg.Client.prototype.query=original;}
  const begins=textos.filter(x=>/^begin/i.test(x.trim()));
  assert.ok(begins.length>=5);
  assert.ok(begins.every(x=>/^begin;set local role (authenticated;select set_config\('request\.jwt\.claim\.sub'|anon$)/.test(x)),'toda transação abre com papel e claims juntos');
  assert.equal(textos.filter(x=>/^set local role/i.test(x.trim())).length,0,'nenhum set local role avulso');
  assert.equal(textos.filter(x=>/^select set_config/i.test(x.trim())).length,0,'nenhum set_config avulso');
  // A sessão é conferida uma vez por cliente, não a cada consulta.
  const validacoes=textos.filter(x=>x.includes('where s.access_hash=$1')).length;
  console.log(JSON.stringify({consultas:textos.length,transacoes:begins.length,validacoes}));
  assert.ok(validacoes<=3,`${validacoes} validações de sessão`);
 });

 await t.test('duas renovações simultâneas, de dois pools diferentes, recebem o mesmo par; fora da janela, reuso derruba a família',async()=>{
  const login=await backendA.createClient().auth.signInWithPassword({email:email('gestor'),password});assert.equal(login.error,null);
  const refresh=login.data.session.refresh_token;
  const [a,b]=await Promise.all([backendA.createClient().auth.refreshSession({refresh_token:refresh}),backendB.createClient().auth.refreshSession({refresh_token:refresh})]);
  assert.equal(a.error,null);assert.equal(b.error,null);
  assert.deepEqual(a.data.session,b.data.session,'o mesmo par nas duas instâncias');
  assert.notEqual(a.data.session.refresh_token,refresh);
  assert.equal((await backendB.createClient().auth.getUser(a.data.session.access_token)).error,null,'o par novo vale');
  const row=(await admin.query('select rotation_nonce,rotated_at from auth.used_refresh where hash=$1',[digest(refresh)])).rows[0];
  assert.match(row.rotation_nonce,/^[A-Za-z0-9_-]{43}$/);
  const guardado=JSON.stringify((await admin.query('select * from auth.used_refresh where hash=$1',[digest(refresh)])).rows);
  assert.ok(!guardado.includes(a.data.session.refresh_token)&&!guardado.includes(a.data.session.access_token),'o par não fica gravado');
  // Dentro da janela, um terceiro pedido também recebe o mesmo par.
  assert.deepEqual((await backendB.createClient().auth.refreshSession({refresh_token:refresh})).data.session,a.data.session);
  // Fora da janela (10 s), o reuso do token antigo derruba a sessão inteira.
  await admin.query("update auth.used_refresh set rotated_at=now()-interval '11 seconds' where hash=$1",[digest(refresh)]);
  assert.ok((await backendA.createClient().auth.refreshSession({refresh_token:refresh})).error);
  assert.ok((await backendA.createClient().auth.getUser(a.data.session.access_token)).error,'família derrubada');
  assert.equal((await admin.query('select count(*)::int as n from auth.sessions where id=$1',[a.data.session.session_id])).rows[0].n,0);
  // Dentro da janela, mas com o sucessor já renovado: também é reuso.
  const outro=(await backendA.createClient().auth.signInWithPassword({email:email('gestor'),password})).data.session;
  const r1=(await backendA.createClient().auth.refreshSession({refresh_token:outro.refresh_token})).data.session;
  assert.equal((await backendB.createClient().auth.refreshSession({refresh_token:r1.refresh_token})).error,null);
  assert.ok((await backendA.createClient().auth.refreshSession({refresh_token:outro.refresh_token})).error);
  assert.equal((await admin.query('select count(*)::int as n from auth.sessions where id=$1',[outro.session_id])).rows[0].n,0);
 });

 await t.test('falhas de login contam juntas nas duas instâncias; a senha certa entra e zera',async()=>{
  const tentar=(app,senha)=>app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:{email:email('cozinha'),senha}});
  const codigos=[];
  for(let i=0;i<6;i++)codigos.push((await tentar(i%2?appB:appA,'Senha-Errada!123')).statusCode);
  assert.deepEqual(codigos,[401,401,401,401,401,401]);
  const bloqueado=await tentar(appB,password);
  assert.equal(bloqueado.statusCode,429,'a sexta falha liga a espera nas duas instâncias');assert.equal(bloqueado.json().codigo,'AGUARDE');
  const linhas=(await admin.query("select key,count from auth.rate_limits where scope='login'")).rows;
  assert.ok(linhas.length>=1&&linhas.every(r=>/^[0-9a-f]{64}$/.test(r.key)),'chave é HMAC, sem e-mail');
  assert.ok(!JSON.stringify(linhas).includes('cozinha-'));
  await new Promise(resolve=>setTimeout(resolve,1100));
  assert.equal((await tentar(appA,password)).statusCode,200,'passada a espera, a senha certa entra');
  assert.equal((await admin.query("select count(*)::int as n from auth.rate_limits where scope='login'")).rows[0].n,0,'o sucesso zera a conta');
  // Limpeza: janelas vencidas saem.
  await admin.query("insert into auth.rate_limits(scope,key,count,expires_at) values('login',repeat('a',64),3,now()-interval '1 minute')");
  await backendA.limitStore.prune();
  assert.equal((await admin.query("select count(*)::int as n from auth.rate_limits where key=repeat('a',64)")).rows[0].n,0);
 });

 await t.test('WORKER: só a instância 1 roda os timers de fundo',async()=>{
  assert.equal(backendA.worker,true);assert.equal(backendB.worker,false);
  const alertas=await postgresBackend({...env,NOTIFICACOES:'true',WORKER:'0'},{sendRecovery:async()=>{}});
  try{assert.equal(alertas.alertas,null);}finally{await alertas.close();}
  await assert.rejects(postgresBackend({...env,WORKER:'sim'},{sendRecovery:async()=>{}}),/WORKER/);
 });
});
