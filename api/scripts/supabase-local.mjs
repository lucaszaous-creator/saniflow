// Integration against the complete local Supabase stack, never a cloud project.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { dirname } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import { PDFDocument } from 'pdf-lib';
import jpeg from 'jpeg-js';
import pg from 'pg';
import { buildApp } from '../test/support/legacy-server.js';
import { runMobileLocal } from './mobile-local.mjs';

let settings;
try{
  settings=JSON.parse(await readFile(process.env.SANIFLOW_LOCAL_STATUS_FILE||'tmp/supabase-local.json','utf8'));
  const apiUrl=new URL(settings.API_URL),databaseUrl=new URL(settings.DB_URL);
  const local=url=>['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if(!local(apiUrl)||!local(databaseUrl)||apiUrl.protocol!=='http:'||!['postgres:','postgresql:'].includes(databaseUrl.protocol)
    ||apiUrl.username||apiUrl.password||apiUrl.search||apiUrl.hash||databaseUrl.search||databaseUrl.hash)throw new Error();
}catch{
  // Parser errors can include the input, including a database password. Never log them.
  throw new Error('Configuração de testes inválida; somente Supabase localhost sem parâmetros de conexão é permitido.');
}
const publicKey=settings.ANON_KEY||settings.PUBLISHABLE_KEY;
const adminKey=settings.SERVICE_ROLE_KEY||settings.SECRET_KEY;
if(!publicKey||!adminKey)throw new Error('Configuração local de testes incompleta.');
const supabase=(key=publicKey)=>createClient(settings.API_URL,key,{auth:{persistSession:false,autoRefreshToken:false}});
const admin=supabase(adminKey),pool=new pg.Pool({connectionString:settings.DB_URL,max:5});
const origin='http://localhost:4173',password='LocalFixture123!';
const cases=[];let app,portalLotFixture,minimalLotFixture;
const safeAuthDiagnostic=error=>error?{
  code:typeof error.code==='string'&&/^[a-z0-9_]{1,80}$/.test(error.code)?error.code:null,
  status:Number.isInteger(error.status)&&error.status>=100&&error.status<=599?error.status:null,
  name:typeof error.name==='string'&&/^[A-Za-z0-9_]{1,80}$/.test(error.name)?error.name:null
}:undefined;
const syncReasons=new Set(['SEM_PERMISSAO','VERSAO_BASE_AUSENTE','VERSAO_BASE_INVALIDA','VERSAO_CONFLITANTE','CAMPO_FINANCEIRO_NAO_PERMITIDO',
  'DADOS_INVALIDOS','AUTORIA_INVALIDA','CAMPO_TENANT_NAO_PERMITIDO','IDENTIFICADOR_INVALIDO','IDENTIFICADOR_RESPOSTA_INVALIDO','ENTIDADE_GERENCIADA_NO_SERVIDOR',
  'UNIDADE_INVALIDA','REGISTRO_AMBIGUO','REGISTRO_PAI_NAO_ENCONTRADO','UNIDADE_NAO_ENCONTRADA','REGISTRO_NAO_ENCONTRADO','UNIDADE_NAO_PODE_MUDAR',
  'UNIDADE_OBRIGATORIA','ID_REUTILIZADO','REGISTRO_JA_EXISTE','REGISTRO_EXCLUIDO','MEDICAO_IMUTAVEL','CORRECAO_INVALIDA','EQUIPAMENTO_INVALIDO',
  'ACAO_CORRETIVA_INVALIDA','BAIXA_JA_REGISTRADA','BAIXA_INVALIDA','DOCUMENTO_INVALIDO','COMPROMISSO_INVALIDO','FICHA_INVALIDA','FICHA_REFERENCIA_INVALIDA',
  'INSUMO_INVALIDO','PRODUTO_INVALIDO','LOTE_INVALIDO','FAIXA_DE_LOTE_OBRIGATORIA','FAIXA_DE_LOTE_INVALIDA','LOTE_CODIGO_DUPLICADO','LOTE_IDENTIDADE_IMUTAVEL',
  'VISITA_INVALIDA','VISITA_ENCERRADA','RESPOSTA_INVALIDA','ANEXO_INVALIDO','ANEXO_NAO_APROVADO','ASSINATURA_NECESSARIA']);
const safeSyncDiagnostic=(result,rpc)=>({status:result.status,
  aceitosLength:Array.isArray(result.data?.aceitos)?result.data.aceitos.length:null,
  recusadosLength:Array.isArray(result.data?.recusados)?result.data.recusados.length:null,
  motivos:Array.isArray(result.data?.recusados)?result.data.recusados.slice(0,50).map(row=>syncReasons.has(row?.motivo)?row.motivo:'CODIGO_NAO_RECONHECIDO'):[],
  ...(rpc?{rpc}:{})});
const check=(name,condition,diagnostic)=>{cases.push({teste:name,passou:Boolean(condition),...(!condition&&diagnostic?{diagnostico:diagnostic}:{})});if(!condition)throw new Error(name);};
const ids={orgA:randomUUID(),orgB:randomUUID(),unitA:randomUUID(),unitB:randomUUID(),insumo:randomUUID(),insumoB:randomUUID(),doc:randomUUID(),product:randomUUID(),visit:randomUUID(),attachment:randomUUID()};
const actors=[];
const newChange=(entity,record,body,type='CRIACAO',version=0)=>({id:randomUUID(),entidade:entity,registroId:record,tipo:type,corpo:JSON.stringify(body),criadaEmMillis:Date.now(),versaoBase:version});
try{
  for(const [name,role,org,unit] of [['gestora-a','responsavelTecnica',ids.orgA,ids.unitA],['gestora-b','nutricionista',ids.orgB,ids.unitB],['cliente-a','cliente',ids.orgA,ids.unitA]]){
    const email=`${name}@example.invalid`;
    const {data,error}=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{display_name:name}});
    check('Auth local cria usuário fictício '+name,!error&&Boolean(data.user),safeAuthDiagnostic(error));
    actors.push({id:data.user.id,email,role,org,unit,client:supabase()});
  }
  await pool.query("insert into public.organizations(id,name,slug) values($1,'Empresa A fictícia','teste-a'),($2,'Empresa B fictícia','teste-b')",[ids.orgA,ids.orgB]);
  // Explicit commercial fixtures for domain writes. Keep subscription guards
  // enabled: these fictional tenants have a current trial, never a real charge.
  await pool.query("update app_private.plan_capacity set price_id='price_DomainFixtureRede' where plan='rede'");
  await pool.query("insert into app_private.billing_accounts(organization_id,status,price_id,period_end) values($1,'trialing','price_DomainFixtureRede',extract(epoch from now()+interval '14 days')::bigint),($2,'trialing','price_DomainFixtureRede',extract(epoch from now()+interval '14 days')::bigint)",[ids.orgA,ids.orgB]);
  await pool.query("insert into public.units(id,organization_id,name,segment) values($1,$2,'Unidade A','restaurante'),($3,$4,'Unidade B','restaurante')",[ids.unitA,ids.orgA,ids.unitB,ids.orgB]);
  for(const actor of actors){
    await pool.query('insert into public.organization_memberships(organization_id,user_id,role) values($1,$2,$3)',[actor.org,actor.id,actor.role]);
    if(actor.role==='cliente')await pool.query("insert into public.unit_memberships(organization_id,unit_id,user_id,modules) values($1,$2,$3,array['fichas','documentos','visitas'])",[actor.org,actor.unit,actor.id]);
    const {data,error}=await actor.client.auth.signInWithPassword({email:actor.email,password});
    check('Auth local autentica usuário '+actor.role,!error&&Boolean(data.session),safeAuthDiagnostic(error));
    actor.token=data.session.access_token;
  }
  const purchase={nome:'Insumo fictício',precoCentavos:4999,precoPorQuantidade:1000,precoPorUnidade:'GRAMA',composicaoPor100:{proteina:10,energiaKcal:120}};
  for(const [actor,record] of [[actors[0],ids.insumo],[actors[1],ids.insumoB]]){
    const seedChange=randomUUID(),body=JSON.stringify({...purchase,nome:'Insumo fictício '+actor.org});
    await pool.query("insert into public.record_versions(organization_id,unit_id,entity,record_id,version,change_id,change_type,body,submitted_body,is_deleted,actor_id,client_created_at,request_hash) values($1,$2,'insumo',$3,1,$4,'criacao',$5::jsonb,$5::jsonb,false,$6,now(),repeat('a',64))",[actor.org,actor.unit,record,seedChange,body,actor.id]);
    await pool.query("insert into public.synced_records(organization_id,unit_id,entity,record_id,version,body,last_change_id,updated_by) values($1,$2,'insumo',$3,1,$4::jsonb,$5,$6)",[actor.org,actor.unit,record,body,seedChange,actor.id]);
  }
  const validatorPassword=randomBytes(24).toString('hex');
  await pool.query(`alter role saniflow_document_validator login password '${validatorPassword}'`);
  const validatorUrl=new URL(settings.DB_URL);validatorUrl.username='saniflow_document_validator';validatorUrl.password=validatorPassword;validatorUrl.search='';
  const evidencePassword=randomBytes(24).toString('hex');
  await pool.query(`alter role saniflow_evidence_validator login password '${evidencePassword}'`);
  const evidenceUrl=new URL(settings.DB_URL);evidenceUrl.username='saniflow_evidence_validator';evidenceUrl.password=evidencePassword;evidenceUrl.search='';
  let lastSyncRpc;
  const authStages=[];
  const diagnosticEndpoints=new Map([['/auth/v1/user','auth_user'],['/rest/v1/rpc/account_context','account_context'],['/rest/v1/rpc/apply_sync_batch','apply_sync_batch']]);
  const diagnosticFetch=async(input,options)=>{
    const endpoint=diagnosticEndpoints.get(new URL(input instanceof Request?input.url:input).pathname);
    let response;
    try{response=await fetch(input,options);}catch(error){
      if(endpoint)authStages.push({endpoint,status:null,code:null,aborted:options?.signal?.aborted===true,
        name:typeof error.name==='string'&&/^[A-Za-z0-9_]{1,80}$/.test(error.name)?error.name:null});
      throw error;
    }
    if(endpoint){
      const stage={endpoint,status:response.status,code:null,aborted:options?.signal?.aborted===true};
      if(!response.ok){try{const body=await response.clone().json();if(typeof body.code==='string'&&/^[A-Za-z0-9_]{1,40}$/.test(body.code))stage.code=body.code;}catch{}}
      authStages.push(stage);
      if(endpoint==='apply_sync_batch')lastSyncRpc={status:stage.status,code:stage.code};
    }
    return response;
  };
  app=await buildApp({env:{NODE_ENV:'development',SUPABASE_URL:settings.API_URL,SUPABASE_PUBLIC_KEY:publicKey,
    WEB_ORIGINS:origin,PASSWORD_RECOVERY_URL:origin+'/portal/',COOKIE_SECURE:'true',DOCUMENT_DATABASE_URL:validatorUrl.href,EVIDENCE_DATABASE_URL:evidenceUrl.href},logger:false,fetchImplementation:diagnosticFetch});
  await app.listen({host:'127.0.0.1',port:0});const base=`http://127.0.0.1:${app.server.address().port}`;
  const request=async(actor,path,body)=>{
    const response=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{authorization:`Bearer ${actor.token}`,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
    return {status:response.status,data:await response.json()};
  };
  const readiness=await fetch(base+'/ready');check('Readiness verifica Auth e schema no Supabase real',readiness.status===200);
  check('Snapshot sem sessão recebe 401',(await fetch(base+'/v1/sincronizacao/snapshot')).status===401);
  for(const actor of actors){
    const snapshot=await request(actor,'/v1/sincronizacao/snapshot');
    const ownRecord=actor.org===ids.orgA?ids.insumo:ids.insumoB;
    const tenantUsers=new Set(actors.filter(other=>other.org===actor.org).map(other=>other.id));
    check('Snapshot real contém dados e fica no tenant do perfil '+actor.role,snapshot.status===200&&snapshot.data.unidades.length===1&&snapshot.data.unidades[0].id===actor.unit
      &&snapshot.data.unidades[0].timeZone==='America/Sao_Paulo'
      &&snapshot.data.profissionais.some(profile=>profile.id===actor.id)&&snapshot.data.profissionais.every(profile=>tenantUsers.has(profile.id))
      &&snapshot.data.registros.insumo?.some(row=>row.id===ownRecord)&&Object.values(snapshot.data.registros).flat().every(row=>row.unidadeId===actor.unit));
    if(actor.role!=='cliente'){
      const directRows=await actor.client.from('synced_records').select('organization_id,record_id');
      check('REST direto isola dados presentes de '+actor.role,!directRows.error&&directRows.data.length===1&&directRows.data[0].organization_id===actor.org&&directRows.data[0].record_id===ownRecord);
    }
  }
  const raw=await actors[2].client.from('synced_records').select('body');
  check('REST direto não expõe custos para cliente',!raw.error&&raw.data.length===0);
  const projected=await actors[2].client.rpc('portal_snapshot');
  check('RPC direto preserva composição e oculta custos',!projected.error&&projected.data.registros.insumo[0].corpo.precoCentavos==null&&projected.data.registros.insumo[0].corpo.composicaoPor100.proteina===10);
  let invalidZoneSnapshot;
  try{
    await pool.query("update public.units set time_zone='invalid/Fixture' where id=$1",[ids.unitA]);
    invalidZoneSnapshot=await request(actors[0],'/v1/sincronizacao/snapshot');
  }finally{await pool.query("update public.units set time_zone='America/Sao_Paulo' where id=$1",[ids.unitA]);}
  check('Snapshot recusa fuso inválido sem aplicar fuso do aparelho',invalidZoneSnapshot?.status===503);
  const product=newChange('produto',ids.product,{unidadeId:ids.unitA,nome:'Produto local',ativo:true,regras:{}});
  authStages.length=0;
  const created=await request(actors[0],'/v1/sincronizacao/alteracoes',[product]);
  check('Escrita HTTP passa pelo PostgREST e banco reais',created.status===200&&created.data.aceitos?.includes(product.id),
    {...safeSyncDiagnostic(created,lastSyncRpc),authStages:authStages.slice(-10)});
  const repeated=await request(actors[0],'/v1/sincronizacao/alteracoes',[product]);
  const persisted=await pool.query("select version,(select count(*)::int from public.record_versions where organization_id=$1 and change_id=$2) as effects from public.synced_records where organization_id=$1 and entity='produto' and record_id=$3",[ids.orgA,product.id,ids.product]);
  check('Repetição real é idempotente no histórico e na versão',repeated.status===200&&repeated.data.aceitos.includes(product.id)&&persisted.rows.length===1&&Number(persisted.rows[0].version)===1&&persisted.rows[0].effects===1);
  const foreign=await request(actors[1],'/v1/sincronizacao/alteracoes',[newChange('produto',ids.product,{unidadeId:ids.unitA,nome:'Invasão'},'ATUALIZACAO',1)]);
  check('Escrita em outro tenant é recusada no stack real',foreign.data.aceitos.length===0&&foreign.data.recusados.length===1);
  const readonly=await request(actors[2],'/v1/sincronizacao/alteracoes',[newChange('produto',randomUUID(),{unidadeId:ids.unitA,nome:'Cliente tenta gravar',ativo:true,regras:{}})]);
  check('Cliente não grava no stack real',readonly.data.aceitos.length===0);
  const lotDate=(await pool.query('select (statement_timestamp() at time zone time_zone)::date::text as date from public.units where id=$1',[ids.unitA])).rows[0].date;
  const lotRequests=[1,2].map(()=>({unidadeId:ids.unitA,deviceId:randomUUID(),data:lotDate,requestId:randomUUID()}));
  const lotRanges=await Promise.all(lotRequests.map(body=>request(actors[0],'/v1/lotes/faixa',body)));
  const validRange=result=>result.status===200&&result.data.unidadeId===ids.unitA&&result.data.data===lotDate
    &&result.data.timeZone==='America/Sao_Paulo'
    &&typeof result.data.reservaId==='string'&&Number.isInteger(result.data.inicio)&&Number.isInteger(result.data.fim)
    &&result.data.inicio>=1&&result.data.fim<=999&&result.data.fim-result.data.inicio+1===99;
  check('Dois dispositivos recebem faixas de lote distintas por RPC real',lotRanges.every(validRange)
    &&(lotRanges[0].data.fim<lotRanges[1].data.inicio||lotRanges[1].data.fim<lotRanges[0].data.inicio),
    {statuses:lotRanges.map(result=>result.status)});
  const lotReplay=await request(actors[0],'/v1/lotes/faixa',lotRequests[0]);
  check('Reserva de lote repetida devolve a mesma faixa sem novo incremento',lotReplay.status===200
    &&JSON.stringify(lotReplay.data)===JSON.stringify(lotRanges[0].data));
  const lotForeign=await request(actors[1],'/v1/lotes/faixa',{...lotRequests[0],requestId:randomUUID()});
  const lotReadonly=await request(actors[2],'/v1/lotes/faixa',{...lotRequests[0],requestId:randomUUID()});
  check('Faixas de lote recusam tenant alheio e perfil cliente',lotForeign.status===403&&lotReadonly.status===403);
  const invalidLotDate=await request(actors[0],'/v1/lotes/faixa',{...lotRequests[0],data:'2026-02-30'});
  const injectedLotOwner=await request(actors[0],'/v1/lotes/faixa',{...lotRequests[0],organizationId:ids.orgB});
  check('Faixas de lote recusam data impossível e tenant fornecido pelo cliente',invalidLotDate.status===400&&injectedLotOwner.status===400);
  const lotBody=range=>({unidadeId:ids.unitA,produtoId:ids.product,nomeDoProduto:'Produto local',
    codigo:`L-${lotDate.slice(8,10)}${lotDate.slice(5,7)}-${String(range.inicio).padStart(range.inicio>99?3:2,'0')}`,
    reservaId:range.reservaId,manipuladoEmIso:lotDate,venceEmIso:lotDate,conservacao:'RESFRIADO',regraSugerida:true,quantidade:1,unidadeDeMedida:'UNIDADE'});
  const lotChanges=lotRanges.map(range=>newChange('lote',randomUUID(),lotBody(range.data)));
  const issuedLots=await Promise.all(lotChanges.map(change=>request(actors[0],'/v1/sincronizacao/alteracoes',[change])));
  check('Lotes de dois dispositivos usam reserva real e códigos distintos',issuedLots.every((result,index)=>result.status===200&&result.data.aceitos?.includes(lotChanges[index].id))
    &&lotBody(lotRanges[0].data).codigo!==lotBody(lotRanges[1].data).codigo,issuedLots.find(result=>result.status!==200||!result.data.aceitos?.length)
      ?safeSyncDiagnostic(issuedLots.find(result=>result.status!==200||!result.data.aceitos?.length)):undefined);
  const minimalSnapshot=await request(actors[0],'/v1/sincronizacao/snapshot');
  const minimalLot=minimalSnapshot.data.registros?.lote?.find(row=>row.id===lotChanges[0].registroId);
  const minimalBody=JSON.parse(lotChanges[0].corpo);
  check('Snapshot de lote mínimo preserva corpo e publica instante real da primeira versão',minimalSnapshot.status===200
    &&minimalLot&&isDeepStrictEqual(minimalLot.corpo,minimalBody)
    &&!Object.hasOwn(minimalLot.corpo,'autorId')&&!Object.hasOwn(minimalLot.corpo,'autorNome')&&!Object.hasOwn(minimalLot.corpo,'criadoEmMillis')
    &&minimalLot.corpo.manipuladoEmIso===lotDate&&minimalLot.corpo.venceEmIso===lotDate
    &&Number.isSafeInteger(minimalLot.registradoEmMillis)&&minimalLot.registradoEmMillis>0);
  minimalLotFixture={geradoEm:minimalSnapshot.data.geradoEm,unidades:minimalSnapshot.data.unidades,
    profissionais:minimalSnapshot.data.profissionais,
    registros:{produto:minimalSnapshot.data.registros.produto.filter(row=>row.id===ids.product),lote:[minimalLot]}};
  const utcLotNextDay=(await pool.query('select ($1::date+1)::text as date',[lotDate])).rows[0].date;
  const frozenLotBody={...lotBody(lotRanges[0].data),
    codigo:`L-${lotDate.slice(8,10)}${lotDate.slice(5,7)}-${String(lotRanges[0].data.inicio+1).padStart(lotRanges[0].data.inicio+1>99?3:2,'0')}`,
    manipuladoEmIso:`${utcLotNextDay}T02:30:00Z`,venceEmIso:`${utcLotNextDay}T12:00:00Z`};
  const frozenLotChange=newChange('lote',randomUUID(),frozenLotBody);
  let frozenLotReplay,frozenLotResponse;
  try{
    await pool.query("update public.units set time_zone='UTC' where id=$1",[ids.unitA]);
    frozenLotReplay=await request(actors[0],'/v1/lotes/faixa',lotRequests[0]);
    frozenLotResponse=await request(actors[0],'/v1/sincronizacao/alteracoes',[frozenLotChange]);
  }finally{
    await pool.query("update public.units set time_zone='America/Sao_Paulo' where id=$1",[ids.unitA]);
  }
  check('Reserva mantém seu fuso e dia original quando a unidade muda de fuso',frozenLotReplay.status===200
    &&JSON.stringify(frozenLotReplay.data)===JSON.stringify(lotRanges[0].data)
    &&frozenLotResponse.status===200&&frozenLotResponse.data.aceitos?.includes(frozenLotChange.id),safeSyncDiagnostic(frozenLotResponse));
  const missingReservation=lotBody(lotRanges[0].data);delete missingReservation.reservaId;
  const missingLot=await request(actors[0],'/v1/sincronizacao/alteracoes',[newChange('lote',randomUUID(),missingReservation)]);
  check('Lote novo sem prova de faixa é recusado pelo banco',missingLot.status===200&&missingLot.data.recusados?.some(row=>row.motivo==='FAIXA_DE_LOTE_OBRIGATORIA'));
  const lotDateB=(await pool.query('select (statement_timestamp() at time zone time_zone)::date::text as date from public.units where id=$1',[ids.unitB])).rows[0].date;
  const otherTenantRange=await request(actors[1],'/v1/lotes/faixa',{...lotRequests[0],unidadeId:ids.unitB,data:lotDateB,requestId:randomUUID()});
  check('Empresa B reserva códigos somente para sua unidade',otherTenantRange.status===200&&otherTenantRange.data.unidadeId===ids.unitB);
  const foreignLot=await request(actors[0],'/v1/sincronizacao/alteracoes',[newChange('lote',randomUUID(),{...lotBody(lotRanges[0].data),reservaId:otherTenantRange.data.reservaId})]);
  check('Reserva de outro ator e unidade não cria lote no tenant A',foreignLot.status===200&&foreignLot.data.recusados?.some(row=>row.motivo==='FAIXA_DE_LOTE_INVALIDA'));
  const doc=newChange('documento',ids.doc,{id:ids.doc,unidadeId:ids.unitA,titulo:'Documento fictício',tipo:'POP',versao:1,emitidoEmIso:'2026-10-03',venceEmIso:null,substituiVersao:null});
  const documentCreated=await request(actors[0],'/v1/sincronizacao/alteracoes',[doc]);
  check('Documento é criado por RPC real',documentCreated.data.aceitos.includes(doc.id));
  const unsafePath=`${ids.orgA}/${ids.unitA}/${ids.doc}/${randomBytes(16).toString('hex')}.pdf`;
  const unsafe=await actors[0].client.storage.from('saniflow-documentos').upload(unsafePath,Buffer.from('%PDF-1.7\n/JavaScript\n%%EOF'),{contentType:'application/pdf',upsert:false});
  check('Upload direto entra em quarentena',!unsafe.error);
  let version=1;
  const linkedUnsafe=newChange('documento',ids.doc,{unidadeId:ids.unitA,arquivoCaminho:unsafePath,arquivoNome:'nao-aprovado.pdf'},'ATUALIZACAO',version);
  const unsafeLink=await request(actors[0],'/v1/sincronizacao/alteracoes',[linkedUnsafe]);
  const unsafeRecord=await pool.query("select body->>'arquivoCaminho' as path from public.synced_records where organization_id=$1 and entity='documento' and record_id=$2",[ids.orgA,ids.doc]);
  check('Arquivo em quarentena está vinculado ao documento antes do teste de leitura',unsafeLink.status===200&&unsafeLink.data.aceitos.includes(linkedUnsafe.id)&&unsafeRecord.rows[0]?.path===unsafePath);
  version++;
  const unsafeRead=await actors[0].client.storage.from('saniflow-documentos').download(unsafePath);
  const unsafeSigned=await actors[0].client.storage.from('saniflow-documentos').createSignedUrl(unsafePath,60);
  check('Storage real bloqueia download e URL assinada de arquivo não aprovado',Boolean(unsafeRead.error)&&Boolean(unsafeSigned.error));
  const login=await fetch(base+'/v1/web/acesso/entrar',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({email:actors[0].email,senha:password})});
  const logged=await login.json(),cookies=login.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ');
  check('Login web com Auth real entrega sessão em cookies',login.status===200&&Boolean(logged.csrfToken)&&!logged.token);
  let reprintedSnapshot,reprintedData,reprintedRawSnapshot;
  try{
    await pool.query("update public.units set time_zone='UTC' where id=$1",[ids.unitA]);
    reprintedSnapshot=await fetch(base+'/v1/portal/snapshot',{headers:{origin,cookie:cookies}});
    reprintedData=await reprintedSnapshot.json();
    reprintedRawSnapshot=await request(actors[0],'/v1/sincronizacao/snapshot');
  }finally{
    await pool.query("update public.units set time_zone='America/Sao_Paulo' where id=$1",[ids.unitA]);
  }
  const reprintedLot=reprintedData.dados?.lots?.find(row=>row._recordId===frozenLotChange.registroId);
  const reprintedLabel=reprintedData.dados?.labels?.find(row=>row.id===frozenLotBody.codigo);
  const reprintedRawLot=reprintedRawSnapshot.data.registros?.lote?.find(row=>row.id===frozenLotChange.registroId);
  check('Portal reimprime dia da reserva após mudança de fuso e preserva timestamp original',reprintedSnapshot.status===200
    &&reprintedLot?.timeZone==='America/Sao_Paulo'&&reprintedLot.prepared===lotDate
    &&reprintedLabel?.timeZone==='America/Sao_Paulo'&&reprintedLabel.prepared===lotDate
    &&reprintedRawSnapshot.status===200&&reprintedRawLot?.timeZone==='America/Sao_Paulo'
    &&reprintedRawLot.corpo.manipuladoEmIso===frozenLotBody.manipuladoEmIso,
    {status:reprintedSnapshot.status});
  const webLotRequest={unidadeId:ids.unitA,deviceId:randomUUID(),data:lotDate,requestId:randomUUID()};
  const webLotReserve=await fetch(base+'/v1/portal/lotes/faixa',{method:'POST',headers:{origin,cookie:cookies,'x-csrf-token':logged.csrfToken,'content-type':'application/json'},body:JSON.stringify(webLotRequest)});
  const webLotRange=await webLotReserve.json();
  check('Portal reserva faixa real com cookie HttpOnly e CSRF, sem JWT no corpo',webLotReserve.status===200&&webLotRange.unidadeId===ids.unitA
    &&typeof webLotRange.reservaId==='string'&&!webLotRange.token);
  const webLotId=randomUUID();
  const webLot=newChange('lote',webLotId,{...lotBody(webLotRange),id:webLotId,regra:{},regraSugerida:false,
    autorId:actors[0].id,autorNome:logged.usuario.nome,criadoEmMillis:Date.now(),etiquetasImpressas:0});
  const webLotSaved=await fetch(base+'/v1/portal/alteracao',{method:'POST',headers:{origin,cookie:cookies,'x-csrf-token':logged.csrfToken,'content-type':'application/json'},body:JSON.stringify(webLot)});
  const webLotResult=await webLotSaved.json();
  check('Portal cria lote com a mesma prova de reserva validada no banco',webLotSaved.status===200&&webLotResult.aceitos?.includes(webLot.id),safeSyncDiagnostic({status:webLotSaved.status,data:webLotResult}));
  const portalLotSnapshot=await request(actors[0],'/v1/sincronizacao/snapshot');
  const manualLot=portalLotSnapshot.data.registros?.lote?.find(row=>row.id===webLot.registroId);
  check('Lote manual do portal mantém regra vazia e datas literais no contrato móvel',portalLotSnapshot.status===200
    &&manualLot?.corpo.manipuladoEmIso===lotDate&&manualLot.corpo.venceEmIso===lotDate
    &&manualLot.corpo.regraSugerida===false&&manualLot.corpo.regra&&Object.keys(manualLot.corpo.regra).length===0
    &&manualLot.corpo.id===webLotId&&manualLot.corpo.autorId===actors[0].id&&manualLot.corpo.autorNome===logged.usuario.nome
    &&Number.isSafeInteger(manualLot.corpo.criadoEmMillis)&&manualLot.corpo.etiquetasImpressas===0);
  portalLotFixture={geradoEm:portalLotSnapshot.data.geradoEm,unidades:portalLotSnapshot.data.unidades,
    profissionais:portalLotSnapshot.data.profissionais,
    registros:{produto:portalLotSnapshot.data.registros.produto.filter(row=>row.id===ids.product),lote:[manualLot]}};
  const pdf=await PDFDocument.create();pdf.addPage();const bytes=Buffer.from(await pdf.save());
  const upload=await fetch(base+`/v1/portal/documentos/${ids.doc}/arquivo`,{method:'POST',headers:{origin,cookie:cookies,'x-csrf-token':logged.csrfToken,'content-type':'application/json'},body:JSON.stringify({nome:'ficticio.pdf',conteudo:bytes.toString('base64')})});
  const uploaded=await upload.json();check('PDF validado pela API é aprovado pelo worker restrito',upload.status===201&&Boolean(uploaded.caminho));
  const link=newChange('documento',ids.doc,{unidadeId:ids.unitA,arquivoCaminho:uploaded.caminho,arquivoNome:'ficticio.pdf'},'ATUALIZACAO',version);
  const linked=await request(actors[0],'/v1/sincronizacao/alteracoes',[link]);check('Documento aprovado pode ser vinculado',linked.data.aceitos.includes(link.id));
  const allowed=await actors[2].client.storage.from('saniflow-documentos').download(uploaded.caminho);
  check('Cliente autorizado lê exatamente o PDF aprovado no Storage real',!allowed.error&&Buffer.from(await allowed.data.arrayBuffer()).equals(bytes));
  const authorizedSigned=await actors[2].client.storage.from('saniflow-documentos').createSignedUrl(uploaded.caminho,60);
  check('Cliente autorizado gera URL assinada do PDF aprovado',!authorizedSigned.error&&Boolean(authorizedSigned.data.signedUrl));
  check('URL assinada permanece no Supabase localhost',new URL(authorizedSigned.data.signedUrl).origin===new URL(settings.API_URL).origin);
  const signedResponse=await fetch(authorizedSigned.data.signedUrl);
  check('URL assinada autorizada entrega o PDF correto',signedResponse.status===200&&Buffer.from(await signedResponse.arrayBuffer()).equals(bytes));
  const outsider=await actors[1].client.storage.from('saniflow-documentos').createSignedUrl(uploaded.caminho,60);
  check('Outro tenant não gera URL assinada do PDF aprovado',Boolean(outsider.error));

  const visit=newChange('visita',ids.visit,{id:ids.visit,unidadeId:ids.unitA,roteiroId:'roteiro-rdc216',donoId:actors[0].id,iniciadaEmMillis:Date.now(),situacao:'EM_ANDAMENTO'});
  const visitCreated=await request(actors[0],'/v1/sincronizacao/alteracoes',[visit]);
  check('Visita de evidência é criada pelo RPC real',visitCreated.data.aceitos.includes(visit.id));
  const image=Buffer.from(jpeg.encode({width:8,height:8,data:Buffer.alloc(8*8*4,180)},80).data),sha256=createHash('sha256').update(image).digest('hex');
  const imageBody={unidadeId:ids.unitA.toUpperCase(),visitaId:ids.visit.toUpperCase(),tipo:'image/jpeg',capturadoEmMillis:Date.now(),sha256,conteudo:image.toString('base64')};
  const imageUploaded=await request(actors[0],`/v1/anexos/${ids.attachment.toUpperCase()}/arquivo`,imageBody);
  check('JPEG com UUID Swift maiúsculo é validado e aprovado pelo worker real',imageUploaded.status===201&&imageUploaded.data.id===ids.attachment&&imageUploaded.data.sha256===sha256);
  const imageReplay=await request(actors[0],`/v1/anexos/${ids.attachment}/arquivo`,imageBody);
  const attachmentVersions=await pool.query("select count(*)::int as total from public.record_versions where organization_id=$1 and entity='anexo' and record_id=$2",[ids.orgA,ids.attachment]);
  check('Retry de JPEG é idempotente no Storage e histórico',imageReplay.status===200&&imageReplay.data.caminho===imageUploaded.data.caminho&&attachmentVersions.rows[0].total===1);
  const actorImage=await fetch(base+`/v1/anexos/${ids.attachment}/arquivo`,{headers:{authorization:`Bearer ${actors[0].token}`}});
  check('Ator lê imagem aprovada antes do vínculo, byte a byte',actorImage.status===200&&actorImage.headers.get('x-saniflow-file-revision')===sha256&&Buffer.from(await actorImage.arrayBuffer()).equals(image));
  const unlinkedClientImage=await fetch(base+`/v1/anexos/${ids.attachment}/arquivo`,{headers:{authorization:`Bearer ${actors[2].token}`}});
  check('Cliente não lê evidência sem vínculo ao checklist',unlinkedClientImage.status===404);
  const responseChange=newChange('resposta_de_visita','rdc216-01',{visitaId:ids.visit,itemId:'rdc216-01',resposta:'CONFORME',comentario:'Evidência fictícia',anexos:[ids.attachment],respondidoEmMillis:Date.now()},'ATUALIZACAO',0);
  const responseSaved=await request(actors[0],'/v1/sincronizacao/alteracoes',[responseChange]);
  check('Resposta de checklist vincula somente JPEG aprovado',responseSaved.data.aceitos.includes(responseChange.id));
  const clientImage=await fetch(base+`/v1/anexos/${ids.attachment}/arquivo`,{headers:{authorization:`Bearer ${actors[2].token}`}});
  check('Cliente autorizado lê bytes exatos de evidência vinculada',clientImage.status===200&&Buffer.from(await clientImage.arrayBuffer()).equals(image));
  const foreignImage=await fetch(base+`/v1/anexos/${ids.attachment}/arquivo`,{headers:{authorization:`Bearer ${actors[1].token}`}});
  const foreignStorage=await actors[1].client.storage.from('saniflow-evidencias').download(imageUploaded.data.caminho);
  check('Outro tenant não lê evidência por API ou Storage direto',foreignImage.status===404&&Boolean(foreignStorage.error));
  const foreignImageUpload=await request(actors[1],`/v1/anexos/${randomUUID()}/arquivo`,imageBody);
  const clientImageUpload=await request(actors[2],`/v1/anexos/${randomUUID()}/arquivo`,imageBody);
  check('Outro tenant e perfil cliente não enviam evidência para visita',foreignImageUpload.status===403&&clientImageUpload.status===403);
  const fakeImage=Buffer.from([255,216,1,2,3,255,217]);
  const invalidImage=await request(actors[0],`/v1/anexos/${randomUUID()}/arquivo`,{...imageBody,sha256:createHash('sha256').update(fakeImage).digest('hex'),conteudo:fakeImage.toString('base64')});
  check('JPEG com assinatura falsa não recebe confirmação',invalidImage.status===400);
  const noObject=await pool.query("select count(*)::int as total from storage.objects where bucket_id='saniflow-evidencias'");
  check('Uploads recusados não adicionaram bytes ao Storage',noObject.rows[0].total===1);
  const visitDeleted=await request(actors[0],'/v1/sincronizacao/alteracoes',[newChange('visita',ids.visit,{unidadeId:ids.unitA},'EXCLUSAO',1)]);
  check('Tombstone da visita é confirmado pelo banco real',visitDeleted.data.aceitos.length===1);
  const removedImage=await fetch(base+`/v1/anexos/${ids.attachment}/arquivo`,{headers:{authorization:`Bearer ${actors[0].token}`}});
  const removedStorage=await actors[0].client.storage.from('saniflow-evidencias').download(imageUploaded.data.caminho);
  check('Visita removida recusa imagem inclusive ao próprio ator',removedImage.status===404&&Boolean(removedStorage.error));
  if(process.env.SANIFLOW_LOCAL_MOBILE==='true'){
    const mobile=await runMobileLocal({base,actors,password,documentId:ids.doc});
    check('Cliente Android Ktor percorre Auth/snapshot/escrita/JPEG/PDF/revogação no stack real',mobile.passou,mobile);
  }
  const currentSession=(await actors[2].client.auth.getSession()).data.session;
  const renewals=await Promise.all([1,2].map(()=>request(actors[2],'/v1/acesso/renovar',{renovacao:currentSession.refresh_token})));
  check('Renovação concorrente usa rotação real do Auth',renewals.every(result=>result.status===200&&typeof result.data.token==='string'&&typeof result.data.renovacao==='string')
    &&renewals.some(result=>result.data.renovacao!==currentSession.refresh_token),
    {legacyRefreshFormat:typeof currentSession.refresh_token==='string'&&/^[a-z0-9]{12}$/.test(currentSession.refresh_token),
      renewals:renewals.map(result=>({status:result.status,tokenPresent:typeof result.data.token==='string',refreshPresent:typeof result.data.renovacao==='string',
        rotated:typeof result.data.renovacao==='string'&&result.data.renovacao!==currentSession.refresh_token}))});
  for(const renewed of renewals){
    const refreshedSnapshot=await request({...actors[2],token:renewed.data.token},'/v1/sincronizacao/snapshot');
    check('Sessão renovada mantém acesso somente ao tenant original',refreshedSnapshot.status===200&&refreshedSnapshot.data.unidades.length===1&&refreshedSnapshot.data.unidades[0].id===ids.unitA
      &&refreshedSnapshot.data.registros.insumo.some(row=>row.id===ids.insumo));
  }
  const oldJwt=actors[0].token,logout=await actors[0].client.auth.signOut({scope:'local'});
  check('Auth real confirma encerramento da sessão móvel',!logout.error);
  const revoked=await request({...actors[0],token:oldJwt},'/v1/sincronizacao/snapshot');
  check('JWT antigo perde acesso HTTP após logout real',[401,403].includes(revoked.status));
  const direct=createClient(settings.API_URL,publicKey,{auth:{persistSession:false},global:{headers:{Authorization:`Bearer ${oldJwt}`}}});
  const revokedRows=await direct.from('profiles').select('id');
  const revokedSnapshot=await direct.rpc('portal_snapshot');
  check('JWT revogado perde acesso REST e RPC diretos',!revokedRows.error&&revokedRows.data.length===0&&Boolean(revokedSnapshot.error));
  const separateWebSession=await fetch(base+'/v1/portal/snapshot',{headers:{origin,cookie:cookies}});
  check('Logout móvel local preserva sessão web independente',separateWebSession.status===200);
  const recovered=await admin.auth.admin.generateLink({type:'recovery',email:actors[1].email,options:{redirectTo:origin+'/portal/'}});
  check('Auth local gera token de recuperação real',!recovered.error&&Boolean(recovered.data.properties.hashed_token));
  const resetBody={tokenHash:recovered.data.properties.hashed_token,senha:'NovaSenhaLocal456!'};
  const reset=()=>fetch(base+'/v1/web/acesso/redefinir',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(resetBody)});
  check('Recuperação real redefine senha',(await reset()).status===200);
  check('Token de recuperação real não pode ser reutilizado',(await reset()).status===400);
}catch(error){
  if(!cases.some(item=>!item.passou))cases.push({teste:'Execução do stack Supabase local',passou:false,codigo:error.code||error.name});
  process.exitCode=1;
}finally{
  await app?.close();await pool.end();
  const target=process.env.SANIFLOW_LOCAL_RESULT||'docs/auditoria-producao-2026-10-03/rodada-2/supabase-local.json';
  await mkdir(dirname(target),{recursive:true});
  if(portalLotFixture)await writeFile(dirname(target)+'/portal-lot-manual.snapshot.json',JSON.stringify(portalLotFixture,null,2));
  if(minimalLotFixture)await writeFile(dirname(target)+'/lot-minimal.snapshot.json',JSON.stringify(minimalLotFixture,null,2));
  await writeFile(target,JSON.stringify({geradoEm:new Date().toISOString(),escopo:'API HTTP + Supabase Auth/PostgREST/Storage/PostgreSQL localhost reais',casos:cases,passou:cases.length>0&&cases.every(item=>item.passou),limites:['Não testa VPS/TLS público','Stripe usa testes de módulos separados; não realiza cobrança','Usuários e arquivos fictícios; ambiente local descartável']},null,2));
  console.log(JSON.stringify({casos:cases.length,falhas:cases.filter(item=>!item.passou)}));
}
