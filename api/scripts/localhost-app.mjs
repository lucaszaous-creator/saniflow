// Executable localhost fixture. Fastify validation/auth/CSRF/projections are real;
// GoTrue, PostgREST, storage and billing are deliberately simulated, without network.
import { buildApp } from '../test/support/legacy-server.js';
import { subscriptionAccess,subscriptionRequiredError,SUBSCRIPTION_REQUIRED } from '../src/subscription-access.js';
import { applyLocalBillingEvent,localBillingEventSchema } from './local-subscriptions.mjs';
import { randomUUID, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { readFile, mkdir, writeFile, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { hashPassword,checkPassword,isManager,localModules,createMemberSchema,editMemberSchema } from './local-members.mjs';
import { createLocalMailRecovery, registerLocalMailRoutes } from './local-mail-recovery.mjs';
import { ROTEIRO_RDC216_ID,roteiroDoSistema,roteiroContractError,roteiroChangeError,itensExtrasValidos,respostaError,findItem } from '../src/roteiros.js';

const responseRecordId=(visitId,itemId)=>{const h=createHash('sha256').update(`resposta:${visitId}:${itemId}`).digest('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`;};

export const localCredentials=Object.freeze({email:'teste@example.invalid',senha:'LocalTeste123!'});
export const localIds=Object.freeze({user:'00000000-0000-0000-0000-000000000001',organization:'00000000-0000-0000-0000-000000000010',unit:'00000000-0000-0000-0000-000000000011'});
export const localPlans=Object.freeze([
  {id:'essencial',nome:'Essencial',precoMensalCentavos:9900,unidades:1,membros:3,diasTeste:14},
  {id:'profissional',nome:'Profissional',precoMensalCentavos:24900,unidades:5,membros:15,diasTeste:14},
  {id:'rede',nome:'Rede',precoMensalCentavos:59900,unidades:20,membros:50,diasTeste:14}
]);
const modules=localModules;
const entityModule={produto:'validades',lote:'validades',movimento_de_lote:'validades',visita:'visitas',resposta_de_visita:'visitas',nao_conformidade:'visitas',equipamento:'temperaturas',medicao:'temperaturas',resfriamento:'temperaturas',documento:'documentos',compromisso:'agenda',insumo:'fichas',ficha_tecnica:'fichas',local:'etiquetagem'};
const entities=new Set(['produto','lote','visita','resposta_de_visita','nao_conformidade','equipamento','medicao','documento','compromisso','insumo','ficha_tecnica','local','resfriamento','movimento_de_lote']);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json=(data,status=200)=>Response.json(data,{status});
const failure=(message,statusCode=400)=>Object.assign(new Error(message),{statusCode});
const canonicalJson=value=>Array.isArray(value)?value.map(canonicalJson)
  :value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonicalJson(value[key])])):value;
const idempotencyKeyPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const financialKey=key=>/(pre[cç]o|price|custo|cost|margem|margin|cmv)/i.test(key);
const withoutFinancial=value=>Array.isArray(value)?value.map(withoutFinancial):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).filter(([key])=>!financialKey(key)).map(([key,item])=>[key,withoutFinancial(item)])):value;
const hasFinancial=value=>Array.isArray(value)?value.some(hasFinancial):Boolean(value&&typeof value==='object'&&Object.entries(value).some(([key,item])=>financialKey(key)&&item!==null||hasFinancial(item)));
const canReadModule=(granted,module)=>granted.includes(module)||module==='validades'&&granted.includes('etiquetagem')||module==='fichas'&&granted.includes('rotulagem');
const seed=()=>{
  const now=new Date().toISOString();
  const record=(id,corpo)=>({id,unidadeId:localIds.unit,versao:1,atualizadoEm:now,corpo:{id,unidadeId:localIds.unit,...corpo}});
  return {schema:1,units:[{id:localIds.unit,organization_id:localIds.organization,name:'Cozinha local de teste',segment:'restaurante',time_zone:'America/Sao_Paulo',active:true,version:1}],
    grants:[],operations:{},ranges:{},counters:{},audit:[],subscription:null,trialUsed:false,
    records:{
      produto:[record('00000000-0000-0000-0000-000000000020',{nome:'Arroz cozido',categoria:'Preparações',unidadeDeMedida:'kg',ativo:true,regras:{RESFRIADO:{quantidade:3,unidade:'DIAS',base:'MANIPULACAO',venceNoFimDoDia:true,normaReferencia:null,observacao:'Prazo fictício para teste; revisar pela responsável técnica.'}}})],
      equipamento:[record('00000000-0000-0000-0000-000000000021',{nome:'Geladeira de preparo',minimo:0,maximo:4,turnos:['MANHA','TARDE'],ativo:true})]
    }};
};

export async function buildLocalApp({globalRateLimitMax,statePath,now=()=>Date.now(),webOrigin='http://localhost:4173',additionalOrganizations=[],localMailKey,metricsToken,allowBillingSimulation=false}={}){
  if(!['http://localhost:4173','http://127.0.0.1:4173'].includes(webOrigin))throw failure('Origem local inválida.');
  let state=seed();
  if(statePath){
    try{state=JSON.parse(await readFile(statePath,'utf8'));if(state.schema!==1||!Array.isArray(state.units)||!state.records||!state.operations)throw failure('Arquivo local incompatível.');}
    catch(error){if(error.code!=='ENOENT')throw error;}
  }
  let pending=Promise.resolve();
  const persist=()=>{
    if(!statePath)return Promise.resolve();
    const bytes=JSON.stringify(state,null,2);
    pending=pending.catch(()=>{}).then(async()=>{await mkdir(dirname(statePath),{recursive:true});await writeFile(statePath+'.next',bytes,{mode:0o600});await rename(statePath+'.next',statePath);});
    return pending;
  };
  // Migrate the existing local JSON without deleting operational data. Passwords
  // are salted scrypt hashes; authentication tokens never enter this file.
  if(!state.users){
    state.users=[{id:localIds.user,email:localCredentials.email,display_name:'Responsável técnica · teste local',professional_registration:'DEMONSTRAÇÃO',password:await hashPassword(localCredentials.senha)}];
    state.memberships=[{organization_id:localIds.organization,user_id:localIds.user,role:'responsavelTecnica',status:'active',version:1}];
    state.organizations=[{id:localIds.organization,name:'Empresa fictícia local',subscription:state.subscription,trialUsed:state.trialUsed}];
  }
  state.sessionMetadata??=[];state.memberOperations??={};
  for(const org of additionalOrganizations){
    if(state.organizations.some(item=>item.id===org.id))continue;
    if(!uuid.test(org.id)||!uuid.test(org.userId)||state.users.some(item=>item.email===org.email?.trim().toLowerCase()))throw failure('Conta adicional local inválida.');
    state.organizations.push({id:org.id,name:org.nome||'Empresa fictícia adicional',subscription:null,trialUsed:false});
    state.users.push({id:org.userId,email:org.email.trim().toLowerCase(),display_name:org.nomeAdmin||'Administrador local',professional_registration:null,password:await hashPassword(org.senha)});
    state.memberships.push({organization_id:org.id,user_id:org.userId,role:'responsavelTecnica',status:'active',version:1});
  }
  await persist();
  const sessions=new Map(),refreshes=new Map();
  let mutationQueue=Promise.resolve();
  const serialized=fn=>{
    const job=mutationQueue.then(fn);mutationQueue=job.catch(()=>{});return job;
  };
  const membershipFor=userId=>state.memberships.find(member=>member.user_id===userId&&member.status==='active');
  const userFor=userId=>state.users.find(item=>item.id===userId);
  const accountFor=userId=>{
    const user=userFor(userId),member=membershipFor(userId),org=state.organizations.find(item=>item.id===member?.organization_id);
    return user&&member&&org?{id:user.id,nome:user.display_name,perfil:member.role,registroProfissional:user.professional_registration,organizacao:{id:org.id,nome:org.name}}:null;
  };
  const grantsFor=(userId,orgId)=>state.grants.filter(grant=>grant.user_id===userId&&grant.organization_id===orgId&&grant.active);
  const permitted=(actor,unitId,module,write=false)=>{
    const member=membershipFor(actor),unit=state.units.find(item=>item.id===unitId&&item.active&&item.organization_id===member?.organization_id);
    if(!unit||!member||write&&member.role==='cliente')return false;
    return isManager(member.role)||grantsFor(actor,member.organization_id).some(grant=>grant.unit_id===unitId&&(!module||(write?grant.modules.includes(module):canReadModule(grant.modules,module))));
  };
  const tokenSession=userId=>serialized(async()=>{
    if(!membershipFor(userId))throw failure('Conta sem acesso ativo.',403);
    const stored=userFor(userId),user={id:stored.id,email:stored.email};
    const refresh=randomBytes(32).toString('base64url'),exp=Math.floor(now()/1000)+3600,id=randomUUID();
    const access=`eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({sub:user.id,exp,session_id:id})).toString('base64url')}.${randomBytes(32).toString('base64url')}`;
    const data={access_token:access,refresh_token:refresh,token_type:'bearer',expires_in:3600,expires_at:exp,user};
    sessions.set(access,data);refreshes.set(refresh,data);
    state.sessionMetadata.push({id,userId,createdAt:now(),expiresAt:exp*1000,revokedAt:null});await persist();return data;
  });
  const revoke=userId=>{
    for(const [token,data] of sessions)if(data.user.id===userId){sessions.delete(token);refreshes.delete(data.refresh_token);}
    for(const meta of state.sessionMetadata)if(meta.userId===userId&&!meta.revokedAt)meta.revokedAt=now();
  };
  const recovery=createLocalMailRecovery({
    findUser:email=>state.users.find(user=>user.email===email),
    isActive:userId=>Boolean(membershipFor(userId)),
    createSession:tokenSession, now, recoveryUrl:webOrigin+'/portal/index.html',
    commitPasswordReset:(userId,password)=>serialized(async()=>{
      if(!membershipFor(userId))throw failure('Conta sem acesso ativo.',403);
      const hash=await hashPassword(password),user=userFor(userId),oldPassword=user.password;
      const metadata=state.sessionMetadata.map(meta=>({...meta}));
      user.password=hash;
      for(const meta of state.sessionMetadata)if(meta.userId===userId&&!meta.revokedAt)meta.revokedAt=now();
      try{await persist();}catch(error){user.password=oldPassword;state.sessionMetadata=metadata;throw error;}
      revoke(userId);
    })
  });
  const organization=orgId=>state.organizations.find(item=>item.id===orgId);
  const usage=orgId=>({unidades:state.units.filter(unit=>unit.active&&unit.organization_id===orgId).length,membros:state.memberships.filter(member=>member.status==='active'&&member.organization_id===orgId).length});
  const currentPlan=orgId=>{
    const subscription=effectiveSubscription(orgId);
    return ['active','trialing'].includes(subscription.status)?localPlans.find(plan=>plan.id===subscription.plano)||localPlans[0]:localPlans[0];
  };
  const effectiveSubscription=orgId=>{
    const subscription=organization(orgId)?.subscription;
    if(!subscription)return {status:'none',plano:null,cancel_at_period_end:false};
    // No payment is invented when a free trial expires.
    if(subscription.current_period_end<=Math.floor(now()/1000))return {...subscription,status:subscription.cancel_at_period_end?'canceled':'expired'};
    return {...subscription};
  };
  // Campos que o servidor preenche não distinguem uma repetição (autoria; faixa
  // e avaliação da medição a partir do equipamento).
  const creationDigest=(entity,body)=>{
    const ignored=new Set(['autorId','autorNome','autorRegistro',...(entity==='medicao'?['minimo','maximo','nomeDoEquipamento','dentroDaFaixa','acaoAutorId','acaoAutorNome','acaoAutorRegistro']:[])]);
    return JSON.stringify(canonicalJson(Object.fromEntries(Object.entries(body).filter(([key])=>!ignored.has(key)))));
  };
  // T1 a T5 da rodada de 28/10/2026, como no banco (migrations 20261029000000 a
  // 20261029000400): faixa e avaliação da medição conferidas, fechamento e
  // transições da NC, exclusão só para gestor, autoria da sessão e validade do
  // lote imutável. Devolve o motivo da recusa ou null.
  const closedIssue=body=>[true,'true'].includes(body?.fechada)||(body?.fechadaEmMillis!==undefined&&body?.fechadaEmMillis!==null);
  const issueTransitions=new Set(['PENDENTE>EM_ANDAMENTO','EM_ANDAMENTO>EM_VERIFICACAO','EM_VERIFICACAO>CONCLUIDA','EM_VERIFICACAO>EM_ANDAMENTO']);
  // Modelos de visita, como no banco (migration 20261030000000): itens extras e
  // versão do modelo na visita, coerência da resposta pelo tipo do item e
  // `arquivado` booleano em insumo e ficha.
  const systemItems=roteiroDoSistema().itens;
  function visitItem(visit,itemId){
    if(!visit)return null;
    const extra=findItem(visit.corpo.itensExtras,itemId);if(extra)return extra;
    if(visit.corpo.roteiroId===ROTEIRO_RDC216_ID)return findItem(systemItems,itemId)?{tipo:'conformidade'}:null;
    const template=(state.roteiros||[]).find(row=>row.id===String(visit.corpo.roteiroId).toLowerCase()&&row.organizationId===state.units.find(unit=>unit.id===visit.unidadeId)?.organization_id);
    return findItem(template?.corpo.itens,itemId);
  }
  function templateRuleError(entity,merged,previous,actor){
    if(['insumo','ficha_tecnica'].includes(entity)&&Object.hasOwn(merged,'arquivado')&&typeof merged.arquivado!=='boolean')return entity==='insumo'?'INSUMO_INVALIDO':'FICHA_INVALIDA';
    if(entity==='visita'){
      if((merged.roteiroVersao!=null&&!(Number.isInteger(merged.roteiroVersao)&&merged.roteiroVersao>=1))||!itensExtrasValidos(merged.itensExtras))return 'VISITA_INVALIDA';
      if(previous&&JSON.stringify(previous.corpo.itensExtras??null)!==JSON.stringify(merged.itensExtras??null)&&merged.donoId!==actor)return 'SEM_PERMISSAO';
    }
    if(entity==='resposta_de_visita'){
      const visit=(state.records.visita||[]).find(row=>row.id===merged.visitaId);
      return respostaError(visitItem(visit,merged.itemId),merged);
    }
    return null;
  }
  function serverRuleError(entity,type,merged,previous,manager,actor){
    if(type!=='exclusao'){const templateError=templateRuleError(entity,merged,previous,actor);if(templateError)return templateError;}
    if(type==='exclusao')return previous&&['medicao','lote','nao_conformidade','compromisso'].includes(entity)&&!manager?'SEM_PERMISSAO':null;
    if(entity==='medicao'&&!previous){
      const equipment=(state.records.equipamento||[]).find(row=>row.id===merged.equipamentoId&&row.unidadeId===merged.unidadeId);
      const ranges=equipment?[equipment.corpo,...(state.history?.[`equipamento:${equipment.id}`]||[])]:[];
      const low=merged.minimo??null,high=merged.maximo??null;
      if(typeof merged.leitura!=='number'||(low===null&&high===null)||[low,high].some(value=>value!==null&&typeof value!=='number')
        ||!ranges.some(range=>(range.minimo??null)===low&&(range.maximo??null)===high))return 'MEDICAO_FAIXA_DIVERGENTE';
      if(merged.dentroDaFaixa!==((low===null||merged.leitura>=low)&&(high===null||merged.leitura<=high)))return 'MEDICAO_AVALIACAO_DIVERGENTE';
    }
    if(entity==='nao_conformidade'){
      if(closedIssue(merged)!==(previous?closedIssue(previous.corpo):false)&&!manager)return 'SEM_PERMISSAO';
      const after=merged.situacaoAcao||'PENDENTE',before=previous?previous.corpo.situacaoAcao||'PENDENTE':null;
      if(before===null&&!['PENDENTE','EM_ANDAMENTO'].includes(after))return 'ACAO_TRANSICAO_INVALIDA';
      if(before!==null&&before!==after){
        if(before==='EM_VERIFICACAO'&&!manager)return 'SEM_PERMISSAO';
        if(!issueTransitions.has(`${before}>${after}`))return 'ACAO_TRANSICAO_INVALIDA';
      }
    }
    if(entity==='lote'&&previous&&merged.venceEmIso!==previous.corpo.venceEmIso)return 'LOTE_VALIDADE_IMUTAVEL';
    return null;
  }
  function serverAuthorship(entity,body,previous,actor){
    const user=userFor(actor),name=user?.display_name?.trim()||null,registration=user?.professional_registration??null;
    const result={...body};
    if(previous){for(const key of ['autorId','autorNome','autorRegistro'])delete result[key];}
    else{
      if(result.autorId!==undefined&&result.autorId!==null)result.autorId=actor;
      if(result.autorNome!==undefined&&result.autorNome!==null)result.autorNome=name;
      if(result.autorRegistro!==undefined&&result.autorRegistro!==null)result.autorRegistro=registration;
      if(entity==='medicao'){
        if(result.acaoCorretiva!==undefined&&result.acaoCorretiva!==null)Object.assign(result,{acaoAutorId:actor,acaoAutorNome:name,acaoAutorRegistro:registration});
        else for(const key of ['acaoAutorId','acaoAutorNome','acaoAutorRegistro'])delete result[key];
      }
    }
    if(entity==='medicao'&&previous&&result.acaoCorretiva&&!previous.corpo.acaoCorretiva)
      Object.assign(result,{acaoAutorId:actor,acaoAutorNome:name,acaoAutorRegistro:registration});
    return result;
  }
  // Modelo de visita: da organização, sem unidade; só RT e nutricionista gravam.
  function roteiroResult(change,body,actor,reject,operationKey){
    if(change.registroId===ROTEIRO_RDC216_ID)return reject('ROTEIRO_PUBLICADO_IMUTAVEL');
    if(!uuid.test(change.registroId))return reject('DADOS_INVALIDOS');
    const member=membershipFor(actor),orgId=member?.organization_id;
    if(!isManager(member?.role))return reject('PERFIL_SEM_PERMISSAO');
    if(!subscriptionAccess(effectiveSubscription(orgId),{nowMs:now()}).permiteOperacoes)return reject(SUBSCRIPTION_REQUIRED);
    const {unidadeId,unitId,...corpo}=body;
    state.roteiros??=[];
    const id=change.registroId.toLowerCase(),type=String(change.tipo).toLowerCase(),base=change.versaoBase??null;
    const previous=state.roteiros.find(row=>row.organizationId===orgId&&row.id===id);
    const done=()=>{const result={aceitos:[change.id],recusados:[]};state.operations[operationKey]={input:JSON.stringify(change),result};return result;};
    let merged;
    if(type==='criacao'){
      if(previous)return !previous.deleted&&previous.criacao===JSON.stringify(canonicalJson(corpo))?done():reject('REGISTRO_JA_EXISTE');
      if(base!==null&&base!==0)return reject('VERSAO_BASE_INVALIDA');
      merged=corpo;
    }else if(['atualizacao','exclusao'].includes(type)){
      if(!previous)return reject('REGISTRO_NAO_ENCONTRADO');
      if(previous.deleted)return reject('REGISTRO_EXCLUIDO');
      if(base===null)return reject('VERSAO_BASE_AUSENTE');
      if(base!==previous.versao)return reject('VERSAO_CONFLITANTE');
      merged=type==='atualizacao'?{...previous.corpo,...corpo}:previous.corpo;
    }else return reject('DADOS_INVALIDOS');
    const error=(type==='exclusao'?null:roteiroContractError(merged,id))||roteiroChangeError({type,previous:previous?.corpo??null,merged,
      findById:other=>state.roteiros.find(row=>row.organizationId===orgId&&!row.deleted&&row.id===String(other).toLowerCase())?.corpo||null});
    if(error)return reject(error);
    const row={organizationId:orgId,id,versao:(previous?.versao||0)+1,atualizadoEm:new Date(now()).toISOString(),corpo:{...merged,id},
      deleted:type==='exclusao',criacao:previous?.criacao??JSON.stringify(canonicalJson(corpo))};
    state.roteiros=[...state.roteiros.filter(item=>item!==previous),row];
    return done();
  }
  function changeResult(change,actor,{portal=false}={}){
    const entity=change.entidade.replace(/([a-z0-9])([A-Z])/g,'$1_$2').toLowerCase();
    const reject=motivo=>({aceitos:[],recusados:[{id:change.id,motivo}]});
    const operationKey=`${membershipFor(actor)?.organization_id}:${actor}:${change.id}`;
    const existingOperation=state.operations[operationKey];
    if(existingOperation)return existingOperation.input===JSON.stringify(change)?existingOperation.result:reject('OPERACAO_REUTILIZADA');
    let body;try{body=JSON.parse(change.corpo);}catch{return reject('CORPO_INVALIDO');}
    if(entity==='roteiro'&&body&&typeof body==='object'&&!Array.isArray(body))return roteiroResult(change,body,actor,reject,operationKey);
    if(!entities.has(entity)||!body||typeof body!=='object'||Array.isArray(body))return reject('CORPO_INVALIDO');
    // Como no banco (app_private.response_record_id): a resposta é identificada
    // pela visita e pelo item, não pelo id que o cliente envia; o mesmo item
    // respondido em outra visita é outro registro.
    const recordId=entity==='resposta_de_visita'&&body.visitaId&&body.itemId?responseRecordId(body.visitaId,body.itemId):change.registroId;
    const rows=state.records[entity]||[],previous=rows.find(row=>row.id===recordId);
    const linked=entity==='movimento_de_lote'
      ?state.records.lote?.find(row=>row.id===body.loteId)
      :['resposta_de_visita','nao_conformidade'].includes(entity)?state.records.visita?.find(row=>row.id===body.visitaId):null;
    const unitId=body.unidadeId||body.unitId||previous?.unidadeId||linked?.unidadeId;
    const module=entityModule[entity];
    if(!permitted(actor,unitId,module,true))return reject('SEM_PERMISSAO');
    if(!subscriptionAccess(effectiveSubscription(membershipFor(actor).organization_id),{nowMs:now()}).permiteOperacoes)return reject(SUBSCRIPTION_REQUIRED);
    if(!isManager(membershipFor(actor).role)){
      if(hasFinancial(body))return reject('CAMPO_FINANCEIRO_NAO_PERMITIDO');
      body=withoutFinancial(body);
    }
    const base=change.versaoBase??0;
    // C1, como no banco (public.apply_portal_change): a repetição idêntica de
    // uma criação, com outro id de mudança, é "já aplicada" e não grava versão.
    // Corpo diferente continua recusado.
    const isCreation=String(change.tipo).toLowerCase()==='criacao',creationKey=`${entity}:${recordId}`;
    state.creations??={};
    if(isCreation&&previous){
      const original=state.creations[creationKey];
      if(original&&original.actor===actor&&original.unidadeId===unitId&&original.corpo===creationDigest(entity,body)){
        const result={aceitos:[change.id],recusados:[]};
        state.operations[operationKey]={input:JSON.stringify(change),result};return result;
      }
    }
    if(base!==(previous?.versao??0))return reject('VERSAO_CONFLITANTE');
    if(previous&&previous.unidadeId!==unitId)return reject('SEM_PERMISSAO');
    const type=change.tipo.toLowerCase();
    // Como apply_portal_change: a medição online usa a faixa atual do equipamento.
    if(portal&&entity==='medicao'&&!previous&&!Object.hasOwn(body,'acaoCorretiva')){
      const equipment=(state.records.equipamento||[]).find(row=>row.id===body.equipamentoId&&row.unidadeId===unitId);
      if(equipment&&typeof body.leitura==='number'){
        const low=equipment.corpo.minimo??null,high=equipment.corpo.maximo??null;
        body={...body,minimo:low,maximo:high,nomeDoEquipamento:equipment.corpo.nome,
          dentroDaFaixa:(low===null||body.leitura>=low)&&(high===null||body.leitura<=high)};
      }
    }
    body=serverAuthorship(entity,body,previous,actor);
    const merged={...previous?.corpo,...body,unidadeId:unitId};
    const ruleError=serverRuleError(entity,type,merged,previous,isManager(membershipFor(actor).role),actor);
    if(ruleError)return reject(ruleError);
    if(entity==='equipamento'&&previous){
      state.history||={};
      (state.history[`equipamento:${recordId}`]||=[]).push(previous.corpo);
    }
    const row={id:recordId,unidadeId:unitId,versao:base+1,atualizadoEm:new Date(now()).toISOString(),registradoEmMillis:now(),corpo:merged};
    if(entity==='lote')row.timeZone=state.units.find(unit=>unit.id===unitId).time_zone;
    state.records[entity]=[...rows.filter(item=>item.id!==recordId),...(change.tipo.toLowerCase()==='exclusao'?[]:[row])];
    if(isCreation&&!previous)state.creations[creationKey]={actor,unidadeId:unitId,corpo:creationDigest(entity,body)};
    const result={aceitos:[change.id],recusados:[]};
    state.operations[operationKey]={input:JSON.stringify(change),result};return result;
  }
  const fetchImplementation=async(input,options={})=>{
    const url=new URL(input instanceof Request?input.url:input);
    if(url.origin!=='http://localhost:54321')throw failure('Rede externa recusada pelo ambiente local.');
    const headers=new Headers(options.headers||(input instanceof Request?input.headers:undefined));
    const token=headers.get('authorization')?.replace(/^Bearer /,'');
    const body=options.body?JSON.parse(options.body):{};
    if(['/auth/v1/recover','/auth/v1/verify'].includes(url.pathname)){
      const handled=await recovery.handleAuth({url,method:options.method||'GET',body,token});
      if(handled)return handled;
    }
    if(url.pathname==='/auth/v1/token'){
      if(url.searchParams.get('grant_type')==='refresh_token'){
        const old=refreshes.get(body.refresh_token);if(!old||!membershipFor(old.user.id))return json({msg:'Invalid refresh token'},400);
        sessions.delete(old.access_token);refreshes.delete(old.refresh_token);return json(await tokenSession(old.user.id));
      }
      const candidate=state.users.find(item=>item.email===String(body.email||'').trim().toLowerCase());
      if(!candidate||!membershipFor(candidate.id)||!await checkPassword(body.password,candidate.password))return json({msg:'Invalid credentials'},400);
      return json(await tokenSession(candidate.id));
    }
    if(url.pathname==='/auth/v1/settings')return json({external:{email:true}});
    if(url.pathname==='/rest/v1/rpc/api_readiness_v2')return json(true);
    const session=sessions.get(token);
    if(!session||session.expires_at<=Math.floor(now()/1000)||!membershipFor(session.user.id))return json({code:'28000',msg:'Invalid session'},401);
    const actor=session.user.id,member=membershipFor(actor),orgId=member.organization_id,account=accountFor(actor);
    if(url.pathname==='/auth/v1/user'&&options.method==='PUT'){
      const handled=await recovery.handleAuth({url,method:'PUT',body,token,session});
      if(handled)return handled;
    }
    const matching=(rows)=>rows.filter(row=>{
      for(const [key,value] of url.searchParams){
        if(value.startsWith('eq.')&&String(row[key])!==value.slice(3))return false;
        if(value.startsWith('in.(')&&!value.slice(4,-1).split(',').includes(String(row[key])))return false;
      }
      return true;
    });
    const relevantMembers=state.memberships.filter(item=>item.organization_id===orgId);
    const visibleProfiles=state.users.filter(item=>relevantMembers.some(membership=>membership.user_id===item.id));
    const recordSnapshot=()=>Object.fromEntries(Object.entries(state.records).map(([entity,rows])=>[entity,rows.filter(row=>permitted(actor,row.unidadeId,entityModule[entity])).map(row=>isManager(member.role)?row:{...row,corpo:withoutFinancial(row.corpo)})]));
    if(url.pathname==='/auth/v1/user')return json(session.user);
    if(url.pathname==='/auth/v1/logout'){
      return serialized(async()=>{
      const scope=url.searchParams.get('scope');
      if(scope==='global')revoke(actor);
      else{sessions.delete(token);refreshes.delete(session.refresh_token);const meta=state.sessionMetadata.find(item=>item.id===JSON.parse(Buffer.from(token.split('.')[1],'base64url')).session_id);if(meta)meta.revokedAt=now();}
      await persist();return new Response(null,{status:204});
      });
    }
    if(url.pathname==='/rest/v1/rpc/account_context')return json(account);
    if(url.pathname==='/rest/v1/rpc/account_context_roteiros')return json({...account,roteiros:(state.roteiros||[]).filter(row=>row.organizationId===orgId&&!row.deleted)
      .map(row=>({id:row.id,versao:row.versao,atualizadoEm:row.atualizadoEm,corpo:row.corpo}))});
    if(url.pathname==='/rest/v1/rpc/subscription_access'){
      if(body.p_organization_id!==orgId)return json({code:'42501'},400);
      return json(subscriptionAccess(effectiveSubscription(orgId),{nowMs:now()}));
    }
    if(url.pathname==='/rest/v1/profiles'){
      const profiles=matching(visibleProfiles).map(({password,...profile})=>profile);
      return json(headers.get('accept')?.includes('vnd.pgrst.object')?(profiles[0]||null):profiles);
    }
    if(url.pathname==='/rest/v1/organization_memberships')return json(matching(relevantMembers));
    if(url.pathname==='/rest/v1/organizations')return json(matching(state.organizations.filter(org=>org.id===orgId).map(org=>({id:org.id,name:org.name}))));
    if(url.pathname==='/rest/v1/unit_memberships')return json(matching(state.grants.filter(grant=>grant.organization_id===orgId&&(isManager(member.role)||grant.user_id===actor||permitted(actor,grant.unit_id)))));
    if(url.pathname==='/rest/v1/units')return json(matching(state.units.filter(unit=>permitted(actor,unit.id))));
    if(url.pathname==='/rest/v1/rpc/visit_templates_json'){
      if(body.p_organization_id!==orgId)return json({code:'42501'},400);
      return json((state.roteiros||[]).filter(row=>row.organizationId===orgId&&!row.deleted)
        .map(row=>({id:row.id,versao:row.versao,atualizadoEm:row.atualizadoEm,corpo:row.corpo})));
    }
    if(url.pathname==='/rest/v1/rpc/portal_snapshot_json')return json({geradoEm:new Date(now()).toISOString(),registros:recordSnapshot()});
    if(['/rest/v1/rpc/apply_portal_change','/rest/v1/rpc/apply_sync_batch'].includes(url.pathname)){
      const portal=url.pathname==='/rest/v1/rpc/apply_portal_change';
      const changes=body.p_changes||[body.p_change],results=changes.map(change=>changeResult(change,actor,{portal}));await persist();
      return json({aceitos:results.flatMap(result=>result.aceitos),recusados:results.flatMap(result=>result.recusados)});
    }
    if(url.pathname==='/rest/v1/rpc/append_audit_events'){
      for(const event of body.p_events||[])if(!state.audit.some(existing=>existing.id===event.id&&existing.organizationId===orgId))state.audit.push({...event,organizationId:orgId,actorId:actor});
      await persist();return json({aceitos:(body.p_events||[]).map(event=>event.id),recusados:[]});
    }
    if(url.pathname==='/rest/v1/rpc/reserve_lot_range'){
      const {p_unit_id:unitId,p_device_id:deviceId,p_date:date,p_request_id:requestId}=body;
      if(!permitted(actor,unitId,'validades',true))return json({code:'42501'},400);
      const existing=state.ranges[requestId];
      if(existing){if(existing.unidadeId!==unitId||existing.data!==date||existing.deviceId!==deviceId)return json({code:'23505'},400);return json(existing);}
      if(!subscriptionAccess(effectiveSubscription(orgId),{nowMs:now()}).permiteOperacoes)return json({code:'P4020'},400);
      const key=`${unitId}:${date}`,start=(state.counters[key]||0)+1,end=Math.min(start+98,999);
      if(start>999)return json({code:'54000'},400);
      const range={reservaId:randomUUID(),unidadeId:unitId,data:date,inicio:start,fim:end,timeZone:state.units.find(unit=>unit.id===unitId).time_zone,deviceId};
      state.counters[key]=end;state.ranges[requestId]=range;await persist();return json(range);
    }
    if(url.pathname==='/rest/v1/rpc/save_portal_unit'){
      if(!isManager(member.role)||body.p_organization_id!==orgId)return json({code:'42501'},400);
      const id=body.p_id,previous=state.units.find(unit=>unit.id===id);
      if(previous&&previous.organization_id!==orgId)return json({code:'42501'},400);
      const operationKey=`${orgId}:${actor}:${body.p_request_id}`,operation=state.operations[operationKey];
      if(operation)return operation.input===JSON.stringify(body)?json(operation.result):json({code:'23505'},400);
      if(body.p_base_version!==(previous?.version??0))return json({code:'40001'},400);
      if(!subscriptionAccess(effectiveSubscription(orgId),{nowMs:now()}).permiteOperacoes)return json({code:'P4020'},400);
      if(!previous&&usage(orgId).unidades>=currentPlan(orgId).unidades)return json({code:'54000',message:'Limite de unidades do plano local.'},400);
      try{new Intl.DateTimeFormat('pt-BR',{timeZone:body.p_body.fuso});}catch{return json({code:'22023'},400);}
      const data=body.p_body;
      const unit={id,organization_id:orgId,name:data.nome,segment:data.segmento,time_zone:data.fuso,cnpj:data.cnpj||'',municipality:data.municipio||'',state_code:data.uf||'',local_responsible:data.responsavel||'',active:true,version:(previous?.version||0)+1};
      state.units=[...state.units.filter(unit=>unit.id!==id),unit];
      const result={id,versao:unit.version};state.operations[operationKey]={input:JSON.stringify(body),result};await persist();return json(result);
    }
    if(url.pathname==='/rest/v1/rpc/save_unit_access'){
      if(!isManager(member.role)||body.p_organization_id!==orgId||!relevantMembers.some(item=>item.user_id===body.p_user_id&&item.status==='active')||!state.units.some(unit=>unit.id===body.p_unit_id&&unit.organization_id===orgId&&unit.active))return json({code:'42501'},400);
      const key=`${orgId}:${actor}:${body.p_request_id}`,operation=state.operations[key];
      if(operation)return operation.input===JSON.stringify(body)?json(operation.result):json({code:'23505'},400);
      const previous=state.grants.find(grant=>grant.unit_id===body.p_unit_id&&grant.user_id===body.p_user_id);
      if(body.p_base_version!==(previous?.version||0))return json({code:'40001'},400);
      if(body.p_active&&!subscriptionAccess(effectiveSubscription(orgId),{nowMs:now()}).permiteOperacoes)return json({code:'P4020'},400);
      const grant={organization_id:orgId,user_id:body.p_user_id,unit_id:body.p_unit_id,modules:body.p_modules.filter(module=>modules.includes(module)),active:body.p_active,version:(previous?.version||0)+1};
      state.grants=[...state.grants.filter(item=>item!==previous),grant];const result={versao:grant.version};state.operations[key]={input:JSON.stringify(body),result};await persist();return json(result);
    }
    return json({message:'Operação não implementada no ambiente local simulado'},501);
  };
  const app=await buildApp({env:{NODE_ENV:'development',SUPABASE_URL:'http://localhost:54321',SUPABASE_PUBLIC_KEY:'sb_publishable_local_test',WEB_ORIGINS:'http://localhost:4173,http://127.0.0.1:4173',PASSWORD_RECOVERY_URL:webOrigin+'/portal/index.html',COOKIE_SECURE:'true',METRICS_TOKEN:metricsToken},logger:false,fetchImplementation,localMemberRoutes:true,...(globalRateLimitMax?{globalRateLimitMax}:{})});
  app.decorate('localMailRecovery',recovery);
  if(localMailKey)registerLocalMailRoutes(app,{recovery,adminKey:localMailKey});
  else app.addHook('onClose',async()=>recovery.clear());
  app.addHook('onRequest',async(_request,reply)=>{reply.header('X-Saniflow-Ambiente','local-simulado');});
  app.addHook('onClose',async()=>{await pending;});
  const requireLocalSession=async(request,reply,mutating=false)=>{
    if(mutating){
      const expected=Buffer.from(request.cookies.__Host_sf_csrf||request.cookies['__Host-sf_csrf']||''),actual=Buffer.from(request.headers['x-csrf-token']||'');
      if(!expected.length||expected.length!==actual.length||!timingSafeEqual(expected,actual))throw failure('Requisição web recusada.',403);
    }
    const session=await app.inject({url:'/v1/web/acesso/sessao',headers:{origin:request.headers.origin||'',cookie:request.headers.cookie||''}});
    if(session.statusCode!==200)throw failure('Autenticação local necessária.',session.statusCode);
    if(session.headers['set-cookie'])reply.header('set-cookie',session.headers['set-cookie']);
    return session.json().usuario;
  };
  const requireManager=async(request,reply,mutating=false)=>{
    const account=await requireLocalSession(request,reply,mutating);
    if(!isManager(account.perfil))throw failure('Seu perfil não pode administrar a equipe ou o plano.',403);
    return account;
  };
  const publicMember=member=>{
    const user=userFor(member.user_id);
    return {id:user.id,nome:user.display_name,email:user.email,perfil:member.role,ativo:member.status==='active',versao:member.version,
      unidades:state.grants.filter(grant=>grant.user_id===user.id&&grant.organization_id===member.organization_id&&grant.active).map(grant=>({unidadeId:grant.unit_id,modulos:grant.modules}))};
  };
  const validateUnits=(units,orgId)=>{
    if(new Set(units.map(item=>item.unidadeId)).size!==units.length)throw failure('Cada unidade deve aparecer uma vez.',400);
    if(units.some(item=>!state.units.some(unit=>unit.id===item.unidadeId&&unit.organization_id===orgId&&unit.active)))throw failure('Uma unidade selecionada não pertence à sua organização.',403);
  };
  const saveGrants=(userId,orgId,units)=>{
    const old=state.grants.filter(grant=>grant.user_id===userId&&grant.organization_id===orgId);
    state.grants=state.grants.filter(grant=>!(grant.user_id===userId&&grant.organization_id===orgId));
    for(const unit of units)state.grants.push({organization_id:orgId,user_id:userId,unit_id:unit.unidadeId,modules:unit.modulos,active:true,version:(old.find(item=>item.unit_id===unit.unidadeId)?.version||0)+1});
  };
  const memberOperation=async(account,body)=>{
    const key=`${account.organizacao.id}:${account.id}:${body.operacaoId}`;
    const {senha,...metadata}=body;
    // Never persist a fast unsalted digest containing a password: it would
    // bypass the work factor of the account's scrypt hash in an offline attack.
    const digest=createHash('sha256').update(JSON.stringify(metadata)).digest('hex');
    const old=state.memberOperations[key];
    if(old&&(old.digest!==digest||Boolean(old.passwordDigest)!==Boolean(senha)||senha&&!await checkPassword(senha,old.passwordDigest)))throw failure('A operação já foi utilizada para outros dados.',409);
    return {key,digest,old,passwordDigest:old?old.passwordDigest:senha?await hashPassword(senha):null};
  };
  const auditMember=(account,action,target,operation)=>{
    state.audit.push({id:operation,organizationId:account.organizacao.id,actorId:account.id,targetId:target,action,at:now()});
  };
  app.get('/v1/portal/membros',async(request,reply)=>{
    const account=await requireManager(request,reply),orgId=account.organizacao.id,plan=currentPlan(orgId);
    return {modo:'local',cadastroDisponivel:true,membros:state.memberships.filter(member=>member.organization_id===orgId).map(publicMember),uso:usage(orgId),limites:{membros:plan.membros,unidades:plan.unidades}};
  });
  app.post('/v1/portal/membros',{schema:createMemberSchema,config:{rateLimit:{max:30,timeWindow:'15 minutes'}}},async(request,reply)=>{
    const account=await requireManager(request,reply,true);
    return serialized(async()=>{
      if(!isManager(membershipFor(account.id)?.role))throw failure('Sessão de gestão encerrada.',403);
      const body=request.body,orgId=account.organizacao.id,op=await memberOperation(account,body);
      if(op.old)return op.old.result;
      if(!subscriptionAccess(effectiveSubscription(orgId),{nowMs:now()}).permiteOperacoes)throw subscriptionRequiredError();
      validateUnits(body.unidades,orgId);
      if(usage(orgId).membros>=currentPlan(orgId).membros)throw failure('Limite de membros do plano atingido. Desative um membro ou altere o plano.',409);
      const email=body.email.trim().toLowerCase();
      if(state.users.some(user=>user.email===email))throw failure('Este e-mail já possui uma conta. Escolha outro e-mail.',409);
      const user={id:randomUUID(),email,display_name:body.nome.trim(),professional_registration:null,password:op.passwordDigest};
      const member={organization_id:orgId,user_id:user.id,role:body.perfil,status:'active',version:1};
      state.users.push(user);state.memberships.push(member);saveGrants(user.id,orgId,body.unidades);
      auditMember(account,'membro.criado',user.id,body.operacaoId);
      const result={membro:publicMember(member)};state.memberOperations[op.key]={digest:op.digest,passwordDigest:op.passwordDigest,result};await persist();return result;
    });
  });
  app.patch('/v1/portal/membros/:id',{schema:editMemberSchema,config:{rateLimit:{max:30,timeWindow:'15 minutes'}}},async(request,reply)=>{
    const account=await requireManager(request,reply,true);
    return serialized(async()=>{
      if(!isManager(membershipFor(account.id)?.role))throw failure('Sessão de gestão encerrada.',403);
      const body=request.body,orgId=account.organizacao.id,op=await memberOperation(account,{...body,id:request.params.id});
      if(op.old)return op.old.result;
      const member=state.memberships.find(item=>item.user_id===request.params.id&&item.organization_id===orgId);
      if(!member)throw failure('Membro não encontrado nesta organização.',404);
      if(body.ativo&&!subscriptionAccess(effectiveSubscription(orgId),{nowMs:now()}).permiteOperacoes)throw subscriptionRequiredError();
      if(member.version!==body.versaoBase)throw failure('O membro mudou. Atualize a equipe antes de continuar.',409);
      validateUnits(body.unidades,orgId);
      if(member.status!=='active'&&body.ativo&&usage(orgId).membros>=currentPlan(orgId).membros)throw failure('Limite de membros do plano atingido.',409);
      if(member.status==='active'&&isManager(member.role)&&(!body.ativo||!isManager(body.perfil))&&state.memberships.filter(item=>item.organization_id===orgId&&item.status==='active'&&isManager(item.role)).length===1)throw failure('Mantenha ao menos um administrador ativo na organização.',409);
      const user=userFor(member.user_id),password=op.passwordDigest;
      user.display_name=body.nome.trim();if(password)user.password=password;
      member.role=body.perfil;member.status=body.ativo?'active':'inactive';member.version++;
      saveGrants(user.id,orgId,body.unidades);
      if(!body.ativo||password)revoke(user.id);
      auditMember(account,'membro.atualizado',user.id,body.operacaoId);
      const result={membro:publicMember(member)};state.memberOperations[op.key]={digest:op.digest,passwordDigest:op.passwordDigest,result};await persist();return result;
    });
  });
  app.get('/v1/portal/assinatura',async(request,reply)=>{
    const account=await requireManager(request,reply),orgId=account.organizacao.id;return {modo:'local',simulado:true,tax:false,planos:localPlans.map(plan=>plan.id),catalogo:localPlans,assinatura:effectiveSubscription(orgId),acesso:subscriptionAccess(effectiveSubscription(orgId),{nowMs:now()}),uso:usage(orgId)};
  });
  const empty={body:{type:'object',additionalProperties:false}};
  // Idempotency-Key, como na API real (stripe-billing.js): a repetição recebe a
  // mesma resposta; a mesma chave com outro corpo, 422; chaves valem 24 h.
  const idempotent=(request,orgId,route,run)=>{
    const header=request.headers['idempotency-key'];
    if(header===undefined)return run();
    if(typeof header!=='string'||!idempotencyKeyPattern.test(header))throw failure('Idempotency-Key precisa ser um UUID v4.',400);
    return serialized(async()=>{
      state.idempotency??={};
      for(const [id,entry] of Object.entries(state.idempotency))if(entry.criadaEm<now()-24*3600*1000)delete state.idempotency[id];
      const id=`${orgId}:${route}:${header.toLowerCase()}`,hash=JSON.stringify(canonicalJson(request.body??{})),existing=state.idempotency[id];
      if(existing){if(existing.hash!==hash)throw failure('Esta Idempotency-Key já foi usada com outro pedido.',422);return existing.resposta;}
      const resposta=await run();
      state.idempotency[id]={hash,resposta,criadaEm:now()};await persist();return resposta;
    });
  };
  app.post('/v1/portal/assinatura/checkout',{schema:{body:{type:'object',additionalProperties:false,required:['plano'],properties:{plano:{type:'string',enum:localPlans.map(plan=>plan.id)}}}}},async(request,reply)=>{
    const account=await requireManager(request,reply,true),orgId=account.organizacao.id;
    return idempotent(request,orgId,'checkout',()=>localCheckout(request,orgId));
  });
  const localCheckout=async(request,orgId)=>{
    const org=organization(orgId);
    const plan=localPlans.find(plan=>plan.id===request.body.plano),used=usage(orgId);
    if(used.unidades>plan.unidades||used.membros>plan.membros)throw failure('O uso atual excede os limites deste plano.',409);
    const current=effectiveSubscription(orgId),seconds=Math.floor(now()/1000);
    if(!org.trialUsed){org.trialUsed=true;org.subscription={status:'trialing',plano:plan.id,trial_end:seconds+14*86400,current_period_end:seconds+14*86400,cancel_at_period_end:false};}
    else if(['trialing','active'].includes(current.status))org.subscription={...current,plano:plan.id,cancel_at_period_end:false};
    else throw failure('O teste local expirou. Pagamento e renovação exigem a integração Stripe em sandbox; nenhum pagamento foi simulado como real.',409);
    await persist();return {simulado:true,assinatura:effectiveSubscription(orgId)};
  };
  for(const [action,cancel] of [['cancelar',true],['reativar',false]])app.post(`/v1/portal/assinatura/${action}`,{schema:empty},async(request,reply)=>{
    const account=await requireManager(request,reply,true),org=organization(account.organizacao.id),current=effectiveSubscription(org.id);
    if(!['trialing','active'].includes(current.status))throw failure('Não há assinatura local vigente.',409);
    org.subscription={...current,cancel_at_period_end:cancel};await persist();return {simulado:true,assinatura:effectiveSubscription(org.id)};
  });
  if(allowBillingSimulation)app.post('/v1/local/assinatura/evento',{schema:localBillingEventSchema},async(request,reply)=>{
    const account=await requireManager(request,reply,true);
    return serialized(async()=>{
      const org=organization(account.organizacao.id);
      const result=applyLocalBillingEvent(org,request.body,{nowMs:now(),plans:localPlans,usage:usage(org.id)});
      await persist();return result;
    });
  });
  app.get('/v1/portal/assinatura/faturas',async(request,reply)=>{await requireManager(request,reply);return {simulado:true,faturas:[]};});
  // Recover/reset and storage aren't silently reported as working.
  app.get('/v1/local/ambiente',async()=>({modo:'local',auth:'simulado',banco:'fixture-json',cobranca:'simulada',arquivos:'indisponiveis',cadastroEquipe:'contas locais individuais com senha hash',conta:localCredentials.email}));
  return app;
}
