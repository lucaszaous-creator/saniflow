// Integration against the complete local Supabase stack, never a cloud project.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { dirname } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { PDFDocument } from 'pdf-lib';
import jpeg from 'jpeg-js';
import pg from 'pg';
import { buildApp } from '../src/server.js';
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
const cases=[];let app;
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
  'INSUMO_INVALIDO','PRODUTO_INVALIDO','LOTE_INVALIDO','VISITA_INVALIDA','VISITA_ENCERRADA','RESPOSTA_INVALIDA','ANEXO_INVALIDO','ANEXO_NAO_APROVADO']);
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
  await writeFile(target,JSON.stringify({geradoEm:new Date().toISOString(),escopo:'API HTTP + Supabase Auth/PostgREST/Storage/PostgreSQL localhost reais',casos:cases,passou:cases.length>0&&cases.every(item=>item.passou),limites:['Não testa VPS/TLS público','Stripe usa testes de módulos separados; não realiza cobrança','Usuários e arquivos fictícios; ambiente local descartável']},null,2));
  console.log(JSON.stringify({casos:cases.length,falhas:cases.filter(item=>!item.passou)}));
}
