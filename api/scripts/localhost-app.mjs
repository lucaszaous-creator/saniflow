// Executable localhost fixture. Fastify validation/auth/CSRF/projections are real;
// GoTrue, PostgREST, storage and billing are deliberately simulated, without network.
import { buildApp } from '../test/support/legacy-server.js';
import { subscriptionAccess,subscriptionRequiredError,SUBSCRIPTION_REQUIRED } from '../src/subscription-access.js';
import { applyLocalBillingEvent,localBillingEventSchema } from './local-subscriptions.mjs';
import { randomUUID, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { readFile, mkdir, writeFile, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { hashPassword,checkPassword,isManager,localModules,editMemberSchema,createInviteSchema,resendInviteSchema,revokeInviteSchema,previewInviteSchema,acceptInviteSchema,INVITE_DAYS,roleLabels } from './local-members.mjs';
import { renderizar } from '../src/notificacoes/modelos.js';
import { inviteLink } from '../src/member-management.js';
import { PAISES } from '../src/paises.js';
import { createLocalMailRecovery, registerLocalMailRoutes } from './local-mail-recovery.mjs';
import { localSharedDeviceService } from './local-shared-devices.mjs';
import { ocorrenciaContractError,ocorrenciaLinhaDoTempo } from '../src/ocorrencias.js';
import { acao5w2hError } from '../src/acao-5w2h.js';
import { manutencaoLocal } from './localhost-manutencao.mjs';
import { rotinasLocal } from './localhost-rotinas.mjs';
import { checkInError } from '../src/checkin.js';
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
const entityModule={produto:'validades',lote:'validades',movimento_de_lote:'validades',visita:'visitas',resposta_de_visita:'visitas',nao_conformidade:'visitas',equipamento:'temperaturas',medicao:'temperaturas',resfriamento:'temperaturas',documento:'documentos',compromisso:'agenda',insumo:'fichas',ficha_tecnica:'fichas',local:'etiquetagem',ocorrencia:'ocorrencias'};
const entities=new Set(['produto','lote','visita','resposta_de_visita','nao_conformidade','equipamento','medicao','documento','compromisso','insumo','ficha_tecnica','local','resfriamento','movimento_de_lote','ocorrencia']);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Cursos de treinamento (conteúdo e gabarito), lidos uma vez do arquivo do portal.
let treinamentosCarregados;
const catalogoDeTreinamentos=()=>treinamentosCarregados??=readFile(new URL('../../site/portal/dados/treinamentos.json',import.meta.url),'utf8').then(JSON.parse);
const json=(data,status=200)=>Response.json(data,{status});
const failure=(message,statusCode=400)=>Object.assign(new Error(message),{statusCode});
const canonicalJson=value=>Array.isArray(value)?value.map(canonicalJson)
  :value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonicalJson(value[key])])):value;
const idempotencyKeyPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const financialKey=key=>/(pre[cç]o|price|custo|cost|margem|margin|cmv)/i.test(key);
const withoutFinancial=value=>Array.isArray(value)?value.map(withoutFinancial):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).filter(([key])=>!financialKey(key)).map(([key,item])=>[key,withoutFinancial(item)])):value;
const hasFinancial=value=>Array.isArray(value)?value.some(hasFinancial):Boolean(value&&typeof value==='object'&&Object.entries(value).some(([key,item])=>financialKey(key)&&item!==null||hasFinancial(item)));
// Ocorrências (G8): módulo implícito de quem tem a unidade, como no banco (20261030120000).
const canReadModule=(granted,module)=>module==='ocorrencias'||granted.includes(module)||module==='validades'&&granted.includes('etiquetagem')||module==='fichas'&&granted.includes('rotulagem');
const seed=()=>{
  const now=new Date().toISOString();
  const record=(id,corpo)=>({id,unidadeId:localIds.unit,versao:1,atualizadoEm:now,corpo:{id,unidadeId:localIds.unit,...corpo}});
  return {schema:1,units:[{id:localIds.unit,organization_id:localIds.organization,name:'Cozinha local de teste',segment:'restaurante',time_zone:'America/Sao_Paulo',active:true,version:1}],
    grants:[],operations:{},ranges:{},counters:{},audit:[],subscription:null,trialUsed:false,
    records:{
      produto:[record('00000000-0000-0000-0000-000000000020',{nome:'Arroz cozido',categoria:'Guarnições',unidadeDeMedida:'kg',ativo:true,regras:{RESFRIADO:{quantidade:3,unidade:'DIAS',base:'MANIPULACAO',venceNoFimDoDia:true,normaReferencia:null,observacao:'Prazo fictício para teste; revisar pela responsável técnica.'}}})],
      equipamento:[record('00000000-0000-0000-0000-000000000021',{nome:'Geladeira de preparo',minimo:0,maximo:4,turnos:['MANHA','TARDE'],ativo:true})]
    }};
};

export async function buildLocalApp({globalRateLimitMax,loginRateLimitMax,passwordChangeRateLimitMax,memberRateLimitMax=30,statePath,now=()=>Date.now(),webOrigin='http://localhost:4173',additionalOrganizations=[],localMailKey,metricsToken,allowBillingSimulation=false}={}){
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
  state.sessionMetadata??=[];state.memberOperations??={};state.invites??=[];
  // Conta adicional que já nasce com assinatura (só fixtures do e2e): plano e
  // datas relativas ao início do servidor. `pagamentoFalhouHaDias` simula a
  // fatura recusada (past_due); `diasRestantes`, um período pago em curso.
  const seededSubscription=seed=>{
    if(!seed)return null;
    const seconds=Math.floor(now()/1000),day=86400;
    if(!localPlans.some(plan=>plan.id===seed.plano))throw failure('Plano da conta adicional local inválido.');
    if(seed.status==='past_due'&&Number.isSafeInteger(seed.pagamentoFalhouHaDias))return {status:'past_due',plano:seed.plano,
      current_period_end:seconds-seed.pagamentoFalhouHaDias*day,past_due_since:seconds-seed.pagamentoFalhouHaDias*day,cancel_at_period_end:false,trial_end:null};
    if(seed.status==='active'&&Number.isSafeInteger(seed.diasRestantes))return {status:'active',plano:seed.plano,
      current_period_end:seconds+seed.diasRestantes*day,cancel_at_period_end:false,trial_end:null};
    throw failure('Assinatura da conta adicional local inválida.');
  };
  for(const org of additionalOrganizations){
    if(state.organizations.some(item=>item.id===org.id))continue;
    if(!uuid.test(org.id)||!uuid.test(org.userId)||state.users.some(item=>item.email===org.email?.trim().toLowerCase()))throw failure('Conta adicional local inválida.');
    state.organizations.push({id:org.id,name:org.nome||'Empresa fictícia adicional',subscription:seededSubscription(org.assinatura),trialUsed:Boolean(org.assinatura),
      ...(org.pais?{country_code:org.pais}:{}),...(org.idioma?{default_locale:org.idioma}:{})});
    for(const name of org.unidades||[])state.units.push({id:randomUUID(),organization_id:org.id,name,segment:'restaurante',time_zone:'America/Sao_Paulo',active:true,version:1});
    // senhaProvisoria: conta antiga, de antes do convite, ainda com a senha que o gestor definiu (A3).
    state.users.push({id:org.userId,email:org.email.trim().toLowerCase(),display_name:org.nomeAdmin||'Administrador local',professional_registration:null,password:await hashPassword(org.senha),...(org.senhaProvisoria===true?{mustChangePassword:true}:{})});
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
    return user&&member&&org?{id:user.id,nome:user.display_name,perfil:member.role,registroProfissional:user.professional_registration,idioma:user.locale??null,
      organizacao:{id:org.id,nome:org.name,pais:org.country_code||'BR',idioma:org.default_locale||'pt-BR'}}:null;
  };
  // Resumo semanal: mesma regra de app_private.weekly_digest_data.
  const diaSP=ms=>typeof ms==='number'?new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date(ms)):null;
  const semanaPassada=agora=>{const hoje=new Date(diaSP(agora.getTime())+'T12:00:00Z'),volta=(hoje.getUTCDay()+6)%7+7;return new Date(hoje.getTime()-volta*86_400_000).toISOString().slice(0,10);};
  const resumoSemanal=(orgId,de)=>{
    const ate=new Date(Date.parse(de+'T12:00:00Z')+6*86_400_000).toISOString().slice(0,10),dentro=ms=>{const d=diaSP(ms);return d!==null&&d>=de&&d<=ate;};
    const unidades=state.units.filter(u=>u.organization_id===orgId&&u.active),ids=new Set(unidades.map(u=>u.id));
    const de_=entity=>(state.records[entity]||[]).filter(r=>ids.has(r.unidadeId));
    const visitas=de_('visita').filter(r=>dentro(r.corpo.encerradaEmMillis)),notas=v=>v.filter(r=>typeof r.corpo.score==='number').map(r=>r.corpo.score);
    const media=v=>{const n=notas(v);return n.length?Math.round(n.reduce((a,b)=>a+b,0)/n.length):null;};
    const ncs=de_('nao_conformidade').map(r=>({u:r.unidadeId,aberta:dentro(r.corpo.abertaEmMillis),concluida:r.corpo.fechada===true&&dentro(r.corpo.fechadaEmMillis),
      atrasada:r.corpo.fechada!==true&&/^\d{4}-\d{2}-\d{2}/.test(r.corpo.prazoIso||'')&&r.corpo.prazoIso.slice(0,10)<=ate}));
    const leituras=de_('medicao').filter(r=>typeof r.corpo.leitura==='number'&&dentro(r.corpo.emMillis)).map(r=>({u:r.unidadeId,
      fora:(typeof r.corpo.minimo==='number'&&r.corpo.leitura<r.corpo.minimo)||(typeof r.corpo.maximo==='number'&&r.corpo.leitura>r.corpo.maximo),comAcao:'acaoCorretiva' in r.corpo}));
    const descartes=de_('lote').filter(r=>String(r.corpo.baixaMotivo||'').startsWith('DESCARTE')&&dentro(r.corpo.baixaEmMillis));
    const equipadas=new Set(de_('equipamento').map(r=>r.unidadeId));
    const atencao=unidades.map(u=>{
      const atrasadas=ncs.filter(n=>n.u===u.id&&n.atrasada).length,semAcao=leituras.filter(l=>l.u===u.id&&l.fora&&!l.comAcao).length,
        semLeitura=equipadas.has(u.id)&&!leituras.some(l=>l.u===u.id),m=media(visitas.filter(v=>v.unidadeId===u.id)),baixa=m!==null&&m<70;
      const motivos=[atrasadas&&`${atrasadas} ${atrasadas===1?'não conformidade atrasada':'não conformidades atrasadas'}`,
        semAcao&&`${semAcao} ${semAcao===1?'leitura fora da faixa sem ação':'leituras fora da faixa sem ação'}`,
        semLeitura&&'nenhuma leitura de temperatura na semana',baixa&&`nota média de ${m}%`].filter(Boolean);
      return {unidade:u.name,motivos,peso:atrasadas*3+semAcao*2+(semLeitura?2:0)+(baixa?1:0)};
    }).filter(a=>a.motivos.length).sort((a,b)=>b.peso-a.peso||a.unidade.localeCompare(b.unidade)).map(({unidade,motivos})=>({unidade,motivos}));
    return {de,ate,visitas:{encerradas:visitas.length,media:media(visitas)},
      naoConformidades:{abertas:ncs.filter(n=>n.aberta).length,concluidas:ncs.filter(n=>n.concluida).length,atrasadas:ncs.filter(n=>n.atrasada).length},
      temperaturas:{leituras:leituras.length,foraDaFaixa:leituras.filter(l=>l.fora).length,semAcao:leituras.filter(l=>l.fora&&!l.comAcao).length},
      descartes:descartes.length,atencao};
  };
  const grantsFor=(userId,orgId)=>state.grants.filter(grant=>grant.user_id===userId&&grant.organization_id===orgId&&grant.active);
  const permitted=(actor,unitId,module,write=false)=>{
    const member=membershipFor(actor),unit=state.units.find(item=>item.id===unitId&&item.active&&item.organization_id===member?.organization_id);
    if(!unit||!member||write&&member.role==='cliente')return false;
    return isManager(member.role)||grantsFor(actor,member.organization_id).some(grant=>grant.unit_id===unitId&&(!module||(write?grant.modules.includes(module)||module==='ocorrencias'&&member.role==='equipeCozinha':canReadModule(grant.modules,module))));
  };
  // Sessão por PIN (item 9): `notAfterMs` limita a vida total, também na
  // renovação, e `sharedDeviceId` liga a sessão ao aparelho da cozinha.
  // A3: senha provisória, como raw_app_meta_data.trocaDeSenhaObrigatoria no banco.
  const appMetadataFor=userId=>userFor(userId)?.mustChangePassword?{trocaDeSenhaObrigatoria:true}:{};
  const mintSession=async(userId,{notAfterMs=null,sharedDeviceId=null}={})=>{
    if(!membershipFor(userId))throw failure('Conta sem acesso ativo.',403);
    const stored=userFor(userId),user={id:stored.id,email:stored.email,app_metadata:appMetadataFor(userId)};
    const refresh=randomBytes(32).toString('base64url'),exp=Math.min(Math.floor(now()/1000)+3600,notAfterMs?Math.floor(notAfterMs/1000):Infinity),id=randomUUID();
    const access=`eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({sub:user.id,exp,session_id:id})).toString('base64url')}.${randomBytes(32).toString('base64url')}`;
    const data={access_token:access,refresh_token:refresh,token_type:'bearer',expires_in:Math.max(1,exp-Math.floor(now()/1000)),expires_at:exp,user};
    if(notAfterMs)Object.defineProperties(data,{notAfterMs:{value:notAfterMs},sharedDeviceId:{value:sharedDeviceId}});
    sessions.set(access,data);refreshes.set(refresh,data);
    state.sessionMetadata.push({id,userId,createdAt:now(),expiresAt:exp*1000,revokedAt:null});await persist();return data;
  };
  const tokenSession=(userId,options)=>serialized(()=>mintSession(userId,options));
  const revoke=userId=>{
    for(const [token,data] of sessions)if(data.user.id===userId){sessions.delete(token);refreshes.delete(data.refresh_token);}
    for(const meta of state.sessionMetadata)if(meta.userId===userId&&!meta.revokedAt)meta.revokedAt=now();
    // Senha trocada ou conta desativada derrubam também o PIN (item 9).
    if(state.userPins)delete state.userPins[userId];
  };
  const revokeDeviceSessions=deviceId=>{
    for(const [token,data] of sessions)if(data.sharedDeviceId===deviceId){sessions.delete(token);refreshes.delete(data.refresh_token);}
  };
  const recovery=createLocalMailRecovery({
    findUser:email=>state.users.find(user=>user.email===email),
    isActive:userId=>Boolean(membershipFor(userId)),
    createSession:tokenSession, now, recoveryUrl:webOrigin+'/portal/index.html',
    commitPasswordReset:(userId,password)=>serialized(async()=>{
      if(!membershipFor(userId))throw failure('Conta sem acesso ativo.',403);
      const hash=await hashPassword(password),user=userFor(userId),oldPassword=user.password;
      const metadata=state.sessionMetadata.map(meta=>({...meta}));
      const oldPending=user.mustChangePassword;
      user.password=hash;delete user.mustChangePassword;
      for(const meta of state.sessionMetadata)if(meta.userId===userId&&!meta.revokedAt)meta.revokedAt=now();
      try{await persist();}catch(error){user.password=oldPassword;if(oldPending)user.mustChangePassword=true;state.sessionMetadata=metadata;throw error;}
      revoke(userId);
    })
  });
  const organization=orgId=>state.organizations.find(item=>item.id===orgId);
  const usage=orgId=>({unidades:state.units.filter(unit=>unit.active&&unit.organization_id===orgId).length,membros:state.memberships.filter(member=>member.status==='active'&&member.organization_id===orgId).length});
  // Na tolerância de 7 dias vale o plano pago, como app_private.organization_capacity.
  const currentPlan=orgId=>{
    const subscription=effectiveSubscription(orgId);
    return subscriptionAccess(subscription,{nowMs:now()}).permiteOperacoes?localPlans.find(plan=>plan.id===subscription.plano)||localPlans[0]:localPlans[0];
  };
  const effectiveSubscription=orgId=>{
    const subscription=organization(orgId)?.subscription;
    if(!subscription)return {status:'none',plano:null,cancel_at_period_end:false};
    // No payment is invented when a free trial expires. Um período pago que
    // terminou sem renovação continua `active` durante a tolerância de 7 dias
    // (api/src/subscription-access.js); depois dela, ou no fim da avaliação
    // gratuita, vira encerrado.
    if(['active','trialing'].includes(subscription.status)&&subscription.current_period_end<=Math.floor(now()/1000)
      &&!subscriptionAccess(subscription,{nowMs:now()}).tolerancia)return {...subscription,status:subscription.cancel_at_period_end?'canceled':'expired'};
    return {...subscription};
  };
  // O que o portal recebe: o estado efetivo, a tolerância e o limite do plano em vigor.
  const portalSubscription=orgId=>{
    const subscription=effectiveSubscription(orgId),access=subscriptionAccess(subscription,{nowMs:now()}),plan=currentPlan(orgId);
    return {subscription:{...subscription,tolerancia:access.tolerancia,toleranciaAte:access.toleranciaAte},access,
      limit:{plano:plan.id,unidades:plan.unidades,membros:plan.membros}};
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
      // Check-in e check-out com localização (G7), como 20261030170000_checkin_e_rotinas.sql.
      const checkIn=checkInError(merged,previous?.corpo??null,actor);if(checkIn)return checkIn;
    }
    if(entity==='resposta_de_visita'){
      const visit=(state.records.visita||[]).find(row=>row.id===merged.visitaId);
      return respostaError(visitItem(visit,merged.itemId),merged);
    }
    return null;
  }
  function serverRuleError(entity,type,merged,previous,manager,actor){
    if(type!=='exclusao'){const templateError=templateRuleError(entity,merged,previous,actor);if(templateError)return templateError;}
    if(type==='exclusao')return previous&&['medicao','lote','nao_conformidade','compromisso','ocorrencia'].includes(entity)&&!manager?'SEM_PERMISSAO':null;
    if(entity==='ocorrencia')return ocorrenciaContractError({body:merged,previous:type==='criacao'?null:previous?.corpo??null,manager,
      loteDaUnidade:id=>(state.records.lote||[]).some(row=>row.id===id&&row.unidadeId===merged.unidadeId)});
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
      // 5W2H opcional (G17): formato depois das regras de fechamento do T2, como no banco.
      const formato=acao5w2hError(merged);if(formato)return formato;
      const after=merged.situacaoAcao||'PENDENTE',before=previous?previous.corpo.situacaoAcao||'PENDENTE':null;
      if(before===null&&!['PENDENTE','EM_ANDAMENTO'].includes(after))return 'ACAO_TRANSICAO_INVALIDA';
      if(before!==null&&before!==after){
        if(before==='EM_VERIFICACAO'&&!manager)return 'SEM_PERMISSAO';
        if(!issueTransitions.has(`${before}>${after}`))return 'ACAO_TRANSICAO_INVALIDA';
      }
    }
    if(entity==='lote'&&previous&&merged.venceEmIso!==previous.corpo.venceEmIso)return 'LOTE_VALIDADE_IMUTAVEL';
    // Motivos da baixa como no banco; RECOLHIMENTO entra com o recall (20261030070000_recall.sql).
    if(entity==='lote'&&merged.baixaMotivo!=null&&!['CONSUMO','TRANSFERENCIA','DESCARTE_VENCIMENTO','DESCARTE_AVARIA','DESCARTE_TEMPERATURA','DEVOLUCAO','RECOLHIMENTO'].includes(merged.baixaMotivo))return 'BAIXA_INVALIDA';
    // Medição com ação corretiva não muda; sem ação, só a ação pode entrar (espelha 20260927000000).
    if(entity==='medicao'&&previous&&type!=='exclusao'){
      const acao=['acaoCorretiva','acaoCorretivaEmMillis','acaoAutorId','acaoAutorNome','acaoAutorRegistro'];
      const sem=b=>JSON.stringify(Object.fromEntries(Object.entries(b||{}).filter(([k])=>!acao.includes(k)).sort(([a],[b2])=>a.localeCompare(b2))));
      if(sem(merged)!==sem(previous.corpo)||(previous.corpo.acaoCorretiva!=null&&JSON.stringify(merged)!==JSON.stringify(previous.corpo)))return 'MEDICAO_IMUTAVEL';
    }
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
    // Linha do tempo da ocorrência: como o gatilho do banco, com a autoria da sessão.
    const stored=entity==='ocorrencia'&&type!=='exclusao'?ocorrenciaLinhaDoTempo({body:merged,previous:previous?.corpo??null,changeId:change.id,
      actorId:actor,actorName:userFor(actor)?.display_name?.trim()||null,nowMs:now()}):merged;
    if(entity==='equipamento'&&previous){
      state.history||={};
      (state.history[`equipamento:${recordId}`]||=[]).push(previous.corpo);
    }
    const row={id:recordId,unidadeId:unitId,versao:base+1,atualizadoEm:new Date(now()).toISOString(),registradoEmMillis:now(),corpo:stored};
    if(entity==='lote')row.timeZone=state.units.find(unit=>unit.id===unitId).time_zone;
    state.records[entity]=[...rows.filter(item=>item.id!==recordId),...(change.tipo.toLowerCase()==='exclusao'?[]:[row])];
    // Lápide para o delta do portal (?desde=), como synced_records.is_deleted.
    if(change.tipo.toLowerCase()==='exclusao'&&previous)(state.excluidos||=[]).push({entidade:entity,id:recordId,unidadeId:unitId,versao:base+1,atualizadoEm:row.atualizadoEm});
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
        if(old.notAfterMs&&old.notAfterMs<=now()){sessions.delete(old.access_token);refreshes.delete(old.refresh_token);return json({msg:'Invalid refresh token'},400);}
        sessions.delete(old.access_token);refreshes.delete(old.refresh_token);return json(await tokenSession(old.user.id,{notAfterMs:old.notAfterMs||null,sharedDeviceId:old.sharedDeviceId||null}));
      }
      const candidate=state.users.find(item=>item.email===String(body.email||'').trim().toLowerCase());
      if(!candidate||!membershipFor(candidate.id)||!await checkPassword(body.password,candidate.password))return json({msg:'Invalid credentials'},400);
      return json(await tokenSession(candidate.id));
    }
    if(url.pathname==='/auth/v1/settings')return json({external:{email:true}});
    if(url.pathname==='/rest/v1/rpc/api_readiness_v2')return json(true);
    // Leitura pública de alérgenos, sem sessão: espelha public_allergen_matrix (20261030140000).
    if(url.pathname==='/rest/v1/rpc/public_allergen_matrix'){
      const pedido=Buffer.from(String(body.p_token_hash||'').padEnd(64,'-').slice(0,64));
      // Compara todos os hashes em tempo constante, sem parar no primeiro.
      let link=null;
      for(const l of state.alergenosLinks||[]){const salvo=Buffer.from(l.tokenHash);if(timingSafeEqual(salvo,pedido)&&!l.revogadoEmMillis)link=l;}
      const unidade=link&&state.units.find(u=>u.id===link.unidadeId&&u.organization_id===link.organizationId&&u.active);
      if(!/^[0-9a-f]{64}$/.test(String(body.p_token_hash||''))||!unidade)return json(null);
      const linhas=entity=>(state.records[entity]||[]).filter(r=>r.unidadeId===unidade.id);
      const datas=[...linhas('ficha_tecnica'),...linhas('insumo')].map(r=>Date.parse(r.atualizadoEm)).filter(Number.isFinite);
      return json({unidade:link.nomePublico,atualizadoEmMillis:datas.length?Math.max(...datas):null,
        fichas:linhas('ficha_tecnica').map(r=>({id:r.id,nome:String(r.corpo.nome??'Preparação').slice(0,160),versao:typeof r.corpo.versao==='number'?r.corpo.versao:1,
          substituiVersao:typeof r.corpo.substituiVersao==='string'?r.corpo.substituiVersao:null,arquivada:r.corpo.arquivado===true,
          insumoIds:(Array.isArray(r.corpo.ingredientes)?r.corpo.ingredientes:[]).map(i=>typeof i?.insumoId==='string'?i.insumoId:null)})),
        insumos:linhas('insumo').map(r=>({id:r.id,alergenicos:Array.isArray(r.corpo.alergenicos)?r.corpo.alergenicos:[],podeConter:Array.isArray(r.corpo.podeConter)?r.corpo.podeConter:[]}))});
    }
    // QR da etiqueta sem login: espelha public_lot_summary (20261104100000). Só o que a etiqueta imprime, sem nome de pessoa.
    if(url.pathname==='/rest/v1/rpc/public_lot_summary'){
      const lote=(state.records.lote||[]).find(r=>r.id===body.p_lot_id),unidade=lote&&state.units.find(u=>u.id===lote.unidadeId&&u.active);
      if(!lote||!unidade)return json(null);
      const c=lote.corpo||{},iso=v=>typeof v==='string'?v.slice(0,40):null;
      return json({produto:String(c.nomeDoProduto??'Produto').slice(0,160),codigo:String(c.codigo??'').slice(0,100),unidade:unidade.name,
        conservacao:['CONGELADO','RESFRIADO','AMBIENTE','DESCONGELAMENTO'].includes(c.conservacao)?c.conservacao:null,
        manipuladoEmIso:iso(c.manipuladoEmIso),venceEmIso:iso(c.venceEmIso),congeladoEmIso:iso(c.congeladoEmIso),baixado:typeof c.baixaMotivo==='string',timeZone:unidade.time_zone});
    }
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
    if(url.pathname==='/auth/v1/user')return json({...session.user,app_metadata:appMetadataFor(session.user.id)});
    if(url.pathname==='/auth/v1/logout'){
      return serialized(async()=>{
      const scope=url.searchParams.get('scope');
      if(scope==='global')revoke(actor);
      else{sessions.delete(token);refreshes.delete(session.refresh_token);const meta=state.sessionMetadata.find(item=>item.id===JSON.parse(Buffer.from(token.split('.')[1],'base64url')).session_id);if(meta)meta.revokedAt=now();}
      await persist();return new Response(null,{status:204});
      });
    }
    if(url.pathname==='/rest/v1/rpc/account_context')return json(account);
    // Mesma regra de public.set_my_locale (infra/postgres/migrations/20261101000000_pais_e_idioma.sql).
    if(url.pathname==='/rest/v1/rpc/set_my_locale'){
      if(body.p_locale!==null&&!['pt-BR','es'].includes(body.p_locale))return json({code:'22023',message:'IDIOMA_INVALIDO'},400);
      return serialized(async()=>{const user=userFor(actor);user.locale=body.p_locale;await persist();return json(accountFor(actor));});
    }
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
    // Snapshot recortado e histórico paginado: mesmas regras de
    // infra/supabase/migrations/20261102120000_snapshot_recortado.sql.
    if(url.pathname==='/rest/v1/rpc/portal_snapshot_window_json'){
      const janela=body.p_janela==null?null:Date.parse(body.p_janela),desde=body.p_desde==null?null:Date.parse(body.p_desde);
      if((janela===null)===(desde===null)||Number.isNaN(janela)||Number.isNaN(desde)||desde!==null&&desde>now()||janela!==null&&janela<now()-401*86_400_000)return json({code:'22023',message:'PARAMETROS_INVALIDOS'},400);
      const all=recordSnapshot(),at=row=>Date.parse(row.atualizadoEm);
      const visitaDe=row=>String(row.corpo?.visitaId||'');
      let registros;
      if(janela!==null){
        const focus=new Set((all.visita||[]).filter(v=>at(v)>=janela||!v.corpo?.encerradaEmMillis).map(v=>v.id));
        registros=Object.fromEntries(Object.entries(all).map(([entity,rows])=>[entity,rows.filter(row=>
          ['medicao','movimento_de_lote'].includes(entity)?at(row)>=janela
          :entity==='lote'?row.corpo?.baixaEmMillis==null||at(row)>=janela
          :entity==='resposta_de_visita'?at(row)>=janela||focus.has(visitaDe(row)):true)]));
      }else{
        const changedVisits=new Set([...(all.resposta_de_visita||[]).filter(row=>at(row)>desde).map(visitaDe)]);
        registros=Object.fromEntries(Object.entries(all).map(([entity,rows])=>[entity,rows.filter(row=>at(row)>desde
          ||['produto','ficha_tecnica','insumo','equipamento','local'].includes(entity)
          ||entity==='visita'&&changedVisits.has(row.id)||entity==='resposta_de_visita'&&changedVisits.has(visitaDe(row)))]));
      }
      const excluidos=desde===null?[]:(state.excluidos||[]).filter(row=>Date.parse(row.atualizadoEm)>desde&&permitted(actor,row.unidadeId,entityModule[row.entidade])).map(row=>({...row,excluido:true}));
      return json({geradoEm:new Date(now()).toISOString(),registros,excluidos});
    }
    // Histórico do lote pelo QR, com login: espelha portal_lot_history (20261104100000), com o recorte de can_read_record.
    if(url.pathname==='/rest/v1/rpc/portal_lot_history'){
      const lote=(state.records.lote||[]).find(r=>r.id===body.p_lot_id);
      if(!lote||!permitted(actor,lote.unidadeId,'validades'))return json(null);
      const c=lote.corpo||{},num=v=>typeof v==='number'?v:null,txt=(v,n)=>typeof v==='string'?v.slice(0,n):null;
      const daUnidade=entity=>(state.records[entity]||[]).filter(r=>r.unidadeId===lote.unidadeId);
      const origem=daUnidade('lote').find(r=>r.id===c.loteDeOrigemId);
      return json({loteId:lote.id,unidadeId:lote.unidadeId,autorNome:txt(c.autorNome,200),criadoEmMillis:num(c.criadoEmMillis),quantidade:num(c.quantidade),
        unidadeDeMedida:c.unidadeDeMedida??null,etiquetasImpressas:num(c.etiquetasImpressas)??0,baixaMotivo:c.baixaMotivo??null,baixaEmMillis:num(c.baixaEmMillis),
        movimentos:daUnidade('movimento_de_lote').filter(m=>m.corpo?.loteId===lote.id)
          .sort((a,b)=>(num(a.corpo.emMillis)??Infinity)-(num(b.corpo.emMillis)??Infinity)||(a.id<b.id?-1:1))
          .map(m=>({tipo:txt(m.corpo.tipo,40),detalhe:txt(m.corpo.detalhe,500),autorNome:txt(m.corpo.autorNome,200),emMillis:num(m.corpo.emMillis)})),
        derivados:daUnidade('lote').filter(d=>d.corpo?.loteDeOrigemId===lote.id)
          .sort((a,b)=>String(a.corpo.manipuladoEmIso).localeCompare(String(b.corpo.manipuladoEmIso))||(a.id<b.id?-1:1))
          .map(d=>({loteId:d.id,codigo:d.corpo.codigo??null,conservacao:d.corpo.conservacao??null,manipuladoEmIso:d.corpo.manipuladoEmIso??null,venceEmIso:d.corpo.venceEmIso??null,autorNome:txt(d.corpo.autorNome,200)})),
        origem:origem?{loteId:origem.id,codigo:origem.corpo.codigo??null,manipuladoEmIso:origem.corpo.manipuladoEmIso??null}:null});
    }
    if(url.pathname==='/rest/v1/rpc/portal_records_page_json'){
      const de=Date.parse(body.p_de),ate=Date.parse(body.p_ate),limit=body.p_limit;
      if(body.p_organization_id!==orgId)return json({code:'42501'},400);
      if(!['medicao','resposta_de_visita','lote','movimento_de_lote'].includes(body.p_entity)||!Number.isInteger(limit)||limit<1||limit>500
        ||!Number.isFinite(de)||!Number.isFinite(ate)||ate<=de||ate-de>401*86_400_000||(body.p_cursor_em==null)!==(body.p_cursor_id==null)
        ||body.p_visit_id!=null&&body.p_entity!=='resposta_de_visita')return json({code:'22023',message:'PARAMETROS_INVALIDOS'},400);
      const eventAt=row=>['medicao','movimento_de_lote'].includes(body.p_entity)&&/^[0-9]{1,15}$/.test(String(row.corpo?.emMillis??''))?Number(row.corpo.emMillis):Date.parse(row.atualizadoEm);
      const cursor=body.p_cursor_em==null?null:Date.parse(body.p_cursor_em);
      const visitas=new Set((state.records.visita||[]).map(v=>v.id));
      const rows=(recordSnapshot()[body.p_entity]||[])
        .filter(row=>state.units.some(u=>u.id===row.unidadeId&&u.organization_id===orgId)&&(body.p_unit_id==null||row.unidadeId===body.p_unit_id))
        .filter(row=>body.p_entity!=='resposta_de_visita'||visitas.has(String(row.corpo?.visitaId||'')))
        .filter(row=>body.p_visit_id==null||row.corpo?.visitaId===body.p_visit_id)
        .map(row=>({row,em:eventAt(row)})).filter(({em})=>em>=de&&em<ate)
        .filter(({row,em})=>cursor===null||em<cursor||em===cursor&&row.id<body.p_cursor_id)
        .sort((a,b)=>b.em-a.em||(a.row.id<b.row.id?1:a.row.id>b.row.id?-1:0)).slice(0,limit+1)
        .map(({row,em})=>({...row,em:new Date(em).toISOString()}));
      const visita=body.p_visit_id==null?null:(recordSnapshot().visita||[]).find(v=>v.id===body.p_visit_id)||null;
      return json({registros:rows,visita});
    }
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
    // Identidade da consultoria: espelha infra/supabase/migrations/20261030020000.
    if(url.pathname.startsWith('/rest/v1/rpc/')&&/identity|organization_logo/.test(url.pathname)){
      if(body.p_organization_id!==orgId)return json({code:'42501'},400);
      state.identities||={};
      const org=state.organizations.find(item=>item.id===orgId),atual=state.identities[orgId];
      const publica=()=>{const i=state.identities[orgId];return {nomeDeExibicao:i?.nome??org?.name??'',registro:i?.registro??'',contato:i?.contato??'',rodape:i?.rodape??'',
        logoSha256:i?.logo?.sha256??null,logoMime:i?.logo?.mime??null,versao:i?.versao??0};};
      if(url.pathname==='/rest/v1/rpc/organization_identity')return json(publica());
      if(url.pathname==='/rest/v1/rpc/organization_identity_logo')return json(atual?.logo?{mime:atual.logo.mime,sha256:atual.logo.sha256,base64:atual.logo.base64}:null);
      if(!isManager(member.role))return json({code:'42501'},400);
      if(body.p_base_version!==(atual?.versao??0))return json({code:'40001',message:'VERSAO_CONFLITANTE'},400);
      const texto=(valor,max)=>{const v=String(valor??'').trim();if(/[\u0000-\u001f\u007f]/.test(v))throw Object.assign(new Error('IDENTIDADE_TEXTO_INVALIDO'),{code:'22023'});
        if(v.length>max)throw Object.assign(new Error('IDENTIDADE_TEXTO_LONGO'),{code:'22023'});return v;};
      try{
        if(url.pathname==='/rest/v1/rpc/save_organization_identity'){
          const dados=body.p_body||{},nome=texto(dados.nomeDeExibicao,120);
          if(nome.length<2)return json({code:'22023',message:'IDENTIDADE_NOME_OBRIGATORIO'},400);
          state.identities[orgId]={...atual,nome,registro:texto(dados.registro,80),contato:texto(dados.contato,160),rodape:texto(dados.rodape,200),versao:(atual?.versao??0)+1};
        }else if(url.pathname==='/rest/v1/rpc/save_organization_logo'){
          let logo=null;
          if(body.p_logo_base64!=null){
            if(!['image/png','image/jpeg'].includes(body.p_mime))return json({code:'22023',message:'LOGO_FORMATO'},400);
            const bytes=Buffer.from(body.p_logo_base64,'base64');
            if(!bytes.length||bytes.length>307200)return json({code:'22023',message:'LOGO_TAMANHO'},400);
            const png=bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')),jpeg=bytes.subarray(0,3).equals(Buffer.from('ffd8ff','hex'));
            if(body.p_mime==='image/png'?!png:!jpeg)return json({code:'22023',message:'LOGO_FORMATO'},400);
            logo={mime:body.p_mime,base64:bytes.toString('base64'),sha256:createHash('sha256').update(bytes).digest('hex')};
          }
          state.identities[orgId]={nome:atual?.nome??String(org?.name??'').slice(0,120),registro:atual?.registro??'',contato:atual?.contato??'',rodape:atual?.rodape??'',logo,versao:(atual?.versao??0)+1};
        }else if(url.pathname==='/rest/v1/rpc/reset_organization_identity'){
          delete state.identities[orgId];
        }else return json({code:'42883'},404);
      }catch(error){return json({code:error.code||'22023',message:error.message},400);}
      await persist();return json(publica());
    }
    // Manutenção, chamados e calibração (G9): espelha infra/supabase/migrations/20261030130000.
    const manutencao=manutencaoLocal({url,body,state,orgId,actor,member,now,isManager,permitted,userFor,persist,json});
    if(manutencao)return manutencao;
    // Rotinas da equipe (G18): espelha infra/supabase/migrations/20261030170000.
    const rotinas=rotinasLocal({url,body,state,orgId,actor,member,now,isManager,permitted,userFor,persist,json});
    if(rotinas)return rotinas;
    // Link público de alérgenos (G11): espelha infra/supabase/migrations/20261030140000.
    if(['/rest/v1/rpc/allergen_public_links','/rest/v1/rpc/create_allergen_public_link','/rest/v1/rpc/revoke_allergen_public_link'].includes(url.pathname)){
      if(body.p_organization_id!==orgId||!isManager(member.role))return json({code:'42501'},400);
      state.alergenosLinks||=[];
      const fail=(message,code='22023')=>json({code,message},400);
      const publico=l=>({id:l.id,unidadeId:l.unidadeId,nomePublico:l.nomePublico,criadoEmMillis:l.criadoEmMillis,criadoPorNome:userFor(l.criadoPorId)?.display_name?.trim()||null});
      const ativos=()=>state.alergenosLinks.filter(l=>l.organizationId===orgId&&!l.revogadoEmMillis&&state.units.some(u=>u.id===l.unidadeId));
      if(url.pathname.endsWith('/allergen_public_links'))return json(ativos().sort((a,b)=>b.criadoEmMillis-a.criadoEmMillis).map(publico));
      if(url.pathname.endsWith('/revoke_allergen_public_link')){
        const l=ativos().find(x=>x.id===body.p_id);if(!l)return fail('NAO_ENCONTRADO');
        Object.assign(l,{revogadoEmMillis:now(),revogadoPorId:actor});await persist();return json(null);
      }
      if(state.alergenosLinks.some(l=>l.id===body.p_id))return fail('LINK_REPETIDO','23505');
      if(!/^[0-9a-f]{64}$/.test(String(body.p_token_hash||'')))return fail('TOKEN_INVALIDO');
      const unidade=state.units.find(u=>u.id===body.p_unit_id&&u.organization_id===orgId&&u.active);
      if(!unidade)return fail('UNIDADE_INVALIDA');
      const pedido=String(body.p_display_name??'').trim();
      if(/[\u0000-\u001f\u007f]/.test(pedido))return fail('TEXTO_INVALIDO');if(pedido.length>120)return fail('TEXTO_LONGO');
      const nome=(pedido||String(unidade.name||'').trim()).slice(0,120);if(nome.length<2)return fail('NOME_INVALIDO');
      for(const l of ativos())if(l.unidadeId===unidade.id)Object.assign(l,{revogadoEmMillis:now(),revogadoPorId:actor});
      const link={id:body.p_id,organizationId:orgId,unidadeId:unidade.id,tokenHash:body.p_token_hash,nomePublico:nome,criadoEmMillis:now(),criadoPorId:actor,revogadoEmMillis:null};
      state.alergenosLinks.push(link);await persist();return json(publico(link));
    }
    // Cronograma de implantação: espelha infra/supabase/migrations/20261030090000.
    if(['/rest/v1/rpc/implementation_plan','/rest/v1/rpc/save_implementation_step','/rest/v1/rpc/delete_implementation_step'].includes(url.pathname)){
      if(body.p_organization_id!==orgId||!isManager(member.role))return json({code:'42501'},400);
      state.cronograma||=[];
      const g=state.gestao||{clientes:[],vinculos:{}};
      const fail=(message,code='22023')=>json({code,message},400);
      const hoje=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date(now()));
      const docs=clienteId=>(state.records.documento||[]).filter(r=>g.vinculos[r.unidadeId]===clienteId&&(!r.corpo.venceEmIso||String(r.corpo.venceEmIso).slice(0,10)>=hoje)).map(r=>r.corpo);
      const sugestao=e=>{if(e.concluidaEmMillis)return null;const d=docs(e.clienteId);const n=t=>new Set(d.filter(x=>x.tipo===t).map(x=>String(x.titulo||'').trim().toLowerCase())).size;
        if(e.codigo==='MANUAL'&&n('MANUAL_BOAS_PRATICAS'))return 'Manual de Boas Práticas vigente em Documentos';
        if(e.codigo==='POPS'&&n('POP')>=4)return '4 ou mais POPs vigentes em Documentos';
        if(e.codigo==='LAUDOS'&&n('LAUDO_AGUA')&&n('LAUDO_PRAGAS'))return 'Laudos de água e de controle de pragas vigentes';
        if(e.codigo==='APPCC'&&d.some(x=>String(x.titulo||'').startsWith('Plano APPCC')))return 'Plano APPCC validado em Documentos';
        return null;};
      const publica=e=>({...e,concluidaPorNome:e.concluidaPorId?(userFor(e.concluidaPorId)?.display_name||null):null,sugestao:sugestao(e)});
      if(url.pathname.endsWith('/implementation_plan'))return json(state.cronograma.filter(e=>g.clientes.some(c=>c.id===e.clienteId)).sort((a,b)=>a.clienteId.localeCompare(b.clienteId)||a.ordem-b.ordem).map(publica));
      const atual=state.cronograma.find(e=>e.id===body.p_id);
      if(url.pathname.endsWith('/delete_implementation_step')){
        if(!atual)return fail('NAO_ENCONTRADO');if(atual.versao!==body.p_base_version)return fail('VERSAO_CONFLITANTE','40001');
        state.cronograma=state.cronograma.filter(e=>e.id!==atual.id);await persist();return json(null);
      }
      if((atual?.versao??0)!==body.p_base_version)return fail('VERSAO_CONFLITANTE','40001');
      const d=body.p_body||{},clienteId=atual?.clienteId||d.clienteId;
      if(!g.clientes.some(c=>c.id===clienteId))return fail('CLIENTE_INVALIDO');
      const titulo=String(d.titulo??atual?.titulo??'').trim();if(titulo.length<2||titulo.length>160)return fail('TITULO_OBRIGATORIO');
      const codigo=atual?.codigo??(d.codigo||null);if(codigo&&!['DIAGNOSTICO','MANUAL','POPS','LAUDOS','TREINAMENTO','ADEQUACOES','APPCC'].includes(codigo))return fail('TIPO_INVALIDO');
      const prazo='prazo' in d?d.prazo:atual?.prazo??null;if(prazo!=null&&!/^\d{4}-\d{2}-\d{2}$/.test(prazo))return fail('DATA_INVALIDA');
      const concluida='concluida' in d?d.concluida===true:Boolean(atual?.concluidaEmMillis);
      const registro={id:body.p_id,clienteId,codigo,titulo,prazo,ordem:'ordem' in d?Number(d.ordem)||0:atual?.ordem??0,
        concluidaEmMillis:concluida?(atual?.concluidaEmMillis||now()):null,concluidaPorId:concluida?(atual?.concluidaPorId||actor):null,versao:(atual?.versao??0)+1};
      if(atual)Object.assign(atual,registro);else state.cronograma.push(registro);
      await persist();return json(publica(registro));
    }
    // Revisão da ação corretiva pela gestão: espelha infra/supabase/migrations/20261030060000.
    if(['/rest/v1/rpc/corrective_action_reviews','/rest/v1/rpc/review_corrective_action'].includes(url.pathname)){
      if(body.p_organization_id!==orgId)return json({code:'42501'},400);
      state.reviews||={};
      const nome=id=>userFor(id)?.display_name?.trim()||'Gestão';
      const publica=r=>({registroId:r.registroId,unidadeId:r.unidadeId,decisao:r.decisao,motivo:r.motivo,decididoPorId:r.decididoPorId,decididoPorNome:nome(r.decididoPorId),decididoEmMillis:r.decididoEmMillis,versao:r.versao});
      if(url.pathname.endsWith('/corrective_action_reviews'))
        return json(Object.values(state.reviews).filter(r=>permitted(actor,r.unidadeId,'temperaturas')||isManager(member.role)).sort((a,b)=>b.decididoEmMillis-a.decididoEmMillis).map(publica));
      if(!isManager(member.role))return json({code:'42501'},400);
      const leitura=(state.records.medicao||[]).find(r=>r.id===body.p_record_id&&state.units.some(u=>u.id===r.unidadeId&&u.organization_id===orgId));
      if(!leitura)return json({code:'22023',message:'NAO_ENCONTRADO'},400);
      if(typeof leitura.corpo.acaoCorretiva!=='string'||!leitura.corpo.acaoCorretiva.trim())return json({code:'22023',message:'APROVACAO_SEM_ACAO'},400);
      if(!['APROVADA','DEVOLVIDA'].includes(body.p_decision))return json({code:'22023',message:'APROVACAO_INVALIDA'},400);
      const motivo=String(body.p_reason??'').trim();
      if(/[\u0000-\u001f\u007f]/.test(motivo)||motivo.length>300||(body.p_decision==='DEVOLVIDA'&&motivo.length<3))return json({code:'22023',message:'MOTIVO_OBRIGATORIO'},400);
      const atual=state.reviews[leitura.id];
      if((atual?.versao??0)!==body.p_base_version)return json({code:'40001',message:'VERSAO_CONFLITANTE'},400);
      state.reviews[leitura.id]={registroId:leitura.id,unidadeId:leitura.unidadeId,decisao:body.p_decision,motivo:body.p_decision==='DEVOLVIDA'?motivo:'',decididoPorId:actor,decididoEmMillis:now(),versao:(atual?.versao??0)+1};
      await persist();return json(publica(state.reviews[leitura.id]));
    }
    // Gestão da consultoria: espelha infra/supabase/migrations/20261030030000.
    if(['consultancy_overview','organization_suppliers','save_consultancy_client','save_consultancy_contract','save_consultancy_time_entry','save_consultancy_supplier','delete_consultancy_record']
      .map(n=>'/rest/v1/rpc/'+n).includes(url.pathname)){
      if(body.p_organization_id!==orgId)return json({code:'42501'},400);
      const g=state.gestao||={clientes:[],vinculos:{},contratos:[],horas:[],fornecedores:[]};
      const fail=(message,code='22023')=>json({code,message},400);
      const erro=message=>Object.assign(new Error(message),{code:'22023'});
      const texto=(v,max)=>{const t=String(v??'').trim();if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(t))throw erro('TEXTO_INVALIDO');if(t.length>max)throw erro('TEXTO_LONGO');return t;};
      const data=v=>{if(v==null)return null;if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||Number.isNaN(Date.parse(v+'T00:00:00Z')))throw erro('DATA_INVALIDA');return v;};
      const publico=f=>{const {observacoes,...resto}=f;return resto;};
      if(url.pathname.endsWith('/organization_suppliers'))return json(g.fornecedores.filter(f=>f.ativo).sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR')).map(publico));
      if(!isManager(member.role))return json({code:'42501'},400);
      const overview=()=>{
        const inicio=new Date(now());inicio.setUTCDate(1);inicio.setUTCMonth(inicio.getUTCMonth()-5);const desde=inicio.toISOString().slice(0,10);
        const meses=new Map();
        for(const v of state.records.visita||[]){
          const c=g.vinculos[v.unidadeId],fim=v.corpo?.encerradaEmMillis,ini=v.corpo?.iniciadaEmMillis;
          if(!c||typeof fim!=='number'||typeof ini!=='number')continue;
          const dia=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date(fim));if(dia<desde)continue;
          const mes=dia.slice(0,7),k=c+'|'+mes,atual=meses.get(k)||{clienteId:c,mes,visitas:0,minutos:0};
          atual.visitas+=1;atual.minutos+=Math.max(0,Math.min(720,Math.round((fim-ini)/60000)));meses.set(k,atual);
        }
        return {clientes:g.clientes.map(c=>({...c,unidades:Object.entries(g.vinculos).filter(([,cid])=>cid===c.id).map(([u])=>u).sort()})),
          contratos:g.contratos,horas:g.horas.filter(h=>h.data>=desde).sort((a,b)=>b.data.localeCompare(a.data)),visitasPorMes:[...meses.values()],fornecedores:g.fornecedores};
      };
      if(url.pathname.endsWith('/consultancy_overview'))return json(overview());
      try{
        if(url.pathname.endsWith('/delete_consultancy_record')){
          const alvo={cliente:g.clientes,contrato:g.contratos,horas:g.horas,fornecedor:g.fornecedores}[body.p_kind];
          if(!alvo)return fail('TIPO_INVALIDO');
          const i=alvo.findIndex(r=>r.id===body.p_id);if(i<0)return fail('NAO_ENCONTRADO');
          if(alvo[i].versao!==body.p_base_version)return fail('VERSAO_CONFLITANTE','40001');
          if(body.p_kind==='cliente'&&(g.contratos.some(k=>k.clienteId===body.p_id)||g.horas.some(h=>h.clienteId===body.p_id)
            ||(g.despesas||[]).some(x=>x.clienteId===body.p_id)||(g.cobrancas||[]).some(x=>x.clienteId===body.p_id&&(x.recebidoCentavos>0||x.origem==='MANUAL'))))return fail('CLIENTE_COM_HISTORICO');
          if(body.p_kind==='cliente')g.cobrancas=(g.cobrancas||[]).filter(x=>x.clienteId!==body.p_id);
          if(body.p_kind==='contrato')for(const x of g.cobrancas||[])if(x.contratoId===body.p_id)x.contratoId=null;
          alvo.splice(i,1);
          if(body.p_kind==='cliente')for(const [u,c] of Object.entries(g.vinculos))if(c===body.p_id)delete g.vinculos[u];
          await persist();return json(null);
        }
        const lista={save_consultancy_client:g.clientes,save_consultancy_contract:g.contratos,save_consultancy_time_entry:g.horas,save_consultancy_supplier:g.fornecedores}[url.pathname.split('/').pop()];
        const atual=lista.find(r=>r.id===body.p_id),d=body.p_body||{};
        if((atual?.versao??0)!==body.p_base_version)return fail('VERSAO_CONFLITANTE','40001');
        const versao=(atual?.versao??0)+1,clienteOk=id=>g.clientes.some(c=>c.id===id);
        let registro;
        if(url.pathname.endsWith('/save_consultancy_client')){
          const nome=texto(d.nome,160);if(nome.length<2)return fail('NOME_OBRIGATORIO');
          const documento=String(d.documento||'').replace(/\D/g,'');if(documento&&![11,14].includes(documento.length))return fail('DOCUMENTO_INVALIDO');
          const unidades=d.unidades===undefined?null:d.unidades;
          if(unidades!==null&&(!Array.isArray(unidades)||unidades.some(u=>!state.units.some(x=>x.id===u&&x.organization_id===orgId))))return fail('UNIDADES_INVALIDAS');
          registro={id:body.p_id,nome,documento,contatoNome:texto(d.contatoNome,120),contatoEmail:texto(d.contatoEmail,160),contatoTelefone:texto(d.contatoTelefone,40),
            observacoes:texto(d.observacoes,1000),ativo:d.ativo!==false,versao};
          if(unidades!==null){
            for(const [u,c] of Object.entries(g.vinculos))if(c===body.p_id&&!unidades.includes(u))delete g.vinculos[u];
            for(const u of unidades)g.vinculos[u]=body.p_id;
          }
        }else if(url.pathname.endsWith('/save_consultancy_contract')){
          if(!clienteOk(d.clienteId))return fail('CLIENTE_INVALIDO');
          const titulo=texto(d.titulo,160);if(titulo.length<2)return fail('TITULO_OBRIGATORIO');
          const inicio=data(d.inicio);if(!inicio)return fail('INICIO_OBRIGATORIO');
          const fim=data(d.fim??null);if(fim&&fim<inicio)return fail('FIM_ANTES_DO_INICIO');
          const n=(v,max)=>{const x=v==null?0:v;if(typeof x!=='number'||x<0||x>max)throw erro('NUMERO_INVALIDO');return x;};
          registro={id:body.p_id,clienteId:d.clienteId,titulo,inicio,fim,valorMensalCentavos:Math.round(n(d.valorMensalCentavos,1e10)),visitasPorMes:Math.round(n(d.visitasPorMes,60)),
            horasPorMes:Math.round(n(d.horasPorMes,744)*100)/100,renovacaoAutomatica:d.renovacaoAutomatica===true,observacoes:texto(d.observacoes,1000),ativo:d.ativo!==false,versao};
        }else if(url.pathname.endsWith('/save_consultancy_time_entry')){
          if(!clienteOk(d.clienteId))return fail('CLIENTE_INVALIDO');
          if(d.unidadeId&&!state.units.some(x=>x.id===d.unidadeId&&x.organization_id===orgId))return fail('UNIDADES_INVALIDAS');
          const dia=data(d.data),amanha=new Date(now()+86_400_000).toISOString().slice(0,10);if(!dia||dia>amanha)return fail('DATA_INVALIDA');
          if(typeof d.minutos!=='number'||d.minutos<1||d.minutos>1440)return fail('MINUTOS_INVALIDOS');
          const tipo=d.tipo||'outro';if(!['remoto','deslocamento','documentacao','treinamento','reuniao','outro'].includes(tipo))return fail('TIPO_INVALIDO');
          registro={id:body.p_id,clienteId:d.clienteId,unidadeId:d.unidadeId||null,data:dia,minutos:Math.round(d.minutos),tipo,descricao:texto(d.descricao,300),autorId:actor,versao};
        }else{
          const nome=texto(d.nome,160);if(nome.length<2)return fail('NOME_OBRIGATORIO');
          const cnpj=String(d.cnpj||'').replace(/\D/g,'');if(cnpj&&cnpj.length!==14)return fail('DOCUMENTO_INVALIDO');
          const categorias=d.categorias??[];if(!Array.isArray(categorias)||categorias.length>10)return fail('CATEGORIAS_INVALIDAS');
          const documentos=d.documentos??[];if(!Array.isArray(documentos)||documentos.length>20)return fail('DOCUMENTOS_INVALIDOS');
          const docs=documentos.map(x=>{if(!x||typeof x!=='object'||texto(x.tipo,60).length<2)throw erro('DOCUMENTOS_INVALIDOS');return {tipo:texto(x.tipo,60),numero:texto(x.numero,60),validade:data(x.validade??null)};});
          registro={id:body.p_id,nome,cnpj,contato:texto(d.contato,160),categorias:[...new Set(categorias.map(c=>texto(c,40)).filter(Boolean))],documentos:docs,
            observacoes:texto(d.observacoes,1000),ativo:d.ativo!==false,versao};
        }
        if(atual)Object.assign(atual,registro);else lista.push(registro);
        await persist();
        if(url.pathname.endsWith('/save_consultancy_client'))return json(overview().clientes.find(c=>c.id===body.p_id));
        return json(registro);
      }catch(error){return fail(error.message||'TEXTO_INVALIDO',error.code||'22023');}
    }
    // Financeiro da consultoria: espelha infra/supabase/migrations/20261030150000.
    if(['consultancy_finance','save_consultancy_expense','save_consultancy_receivable','save_consultancy_finance_settings','delete_consultancy_finance_record']
      .map(n=>'/rest/v1/rpc/'+n).includes(url.pathname)){
      if(body.p_organization_id!==orgId||!isManager(member.role))return json({code:'42501'},400);
      const g=state.gestao||={clientes:[],vinculos:{},contratos:[],horas:[],fornecedores:[]};
      g.despesas||=[];g.cobrancas||=[];g.ajustes||={custoHoraCentavos:0,versao:0};
      const fail=(message,code='22023')=>json({code,message},400);
      const erro=message=>Object.assign(new Error(message),{code:'22023'});
      const hoje=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date(now()));
      const amanha=new Date(Date.parse(hoje+'T12:00:00Z')+86_400_000).toISOString().slice(0,10);
      const texto=(v,max)=>{const t=String(v??'').trim();if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(t))throw erro('TEXTO_INVALIDO');if(t.length>max)throw erro('TEXTO_LONGO');return t;};
      const data=v=>{if(v==null)return null;if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||Number.isNaN(Date.parse(v+'T00:00:00Z')))throw erro('DATA_INVALIDA');return v;};
      const centavos=v=>{if(typeof v!=='number'||!Number.isInteger(v)||v<0||v>1e10)throw erro('VALOR_INVALIDO');return v;};
      const idDaCobranca=(contrato,mes)=>{const h=createHash('md5').update(`cobranca:${contrato}:${mes}`).digest('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;};
      const fimDoMes=mes=>{const [a,m]=mes.split('-').map(Number);return new Date(Date.UTC(a,m,0)).toISOString().slice(0,10);};
      const vale=(k,mes)=>k.inicio<=fimDoMes(mes)&&(!k.fim||k.fim>=mes+'-01');
      const publica=c=>({id:c.id,clienteId:c.clienteId,contratoId:c.contratoId,mes:c.mes,previstoCentavos:c.previstoCentavos,recebidoCentavos:c.recebidoCentavos,recebidoEm:c.recebidoEm,
        situacao:c.recebidoCentavos===0?'PREVISTA':c.recebidoCentavos<c.previstoCentavos?'PARCIAL':'RECEBIDA',observacoes:c.observacoes,origem:c.origem,ajustada:c.ajustada,versao:c.versao});
      const custoDasHoras=(minutos,custo)=>Math.round(minutos*custo/60);
      try{
        if(url.pathname.endsWith('/consultancy_finance')){
          const n=body.p_months??6;if(!Number.isInteger(n)||n<1||n>12)return fail('MESES_INVALIDOS');
          const [a,m]=hoje.split('-').map(Number);
          const meses=Array.from({length:n},(_,i)=>new Date(Date.UTC(a,m-1-(n-1-i),1)).toISOString().slice(0,7));
          const inicio=meses[0]+'-01',fim=fimDoMes(meses.at(-1)),noPeriodo=d=>d>=inicio&&d<=fim;
          const virtuais=g.contratos.filter(k=>k.ativo&&k.valorMensalCentavos>0).flatMap(k=>meses.filter(mes=>vale(k,mes)&&!g.cobrancas.some(c=>c.contratoId===k.id&&c.mes===mes))
            .map(mes=>({id:idDaCobranca(k.id,mes),clienteId:k.clienteId,contratoId:k.id,mes,previstoCentavos:k.valorMensalCentavos,recebidoCentavos:0,recebidoEm:null,observacoes:'',origem:'CONTRATO',ajustada:false,versao:0})));
          const cobrancas=[...g.cobrancas.filter(c=>meses.includes(c.mes)),...virtuais];
          const minutos=new Map(),soma=(mapa,k,v)=>mapa.set(k,(mapa.get(k)||0)+v);
          for(const v of state.records.visita||[]){
            const c=g.vinculos[v.unidadeId],f=v.corpo?.encerradaEmMillis,i=v.corpo?.iniciadaEmMillis;
            if(!c||typeof f!=='number'||typeof i!=='number')continue;
            const dia=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date(f));if(!noPeriodo(dia))continue;
            soma(minutos,c+'|'+dia.slice(0,7),Math.max(0,Math.min(720,Math.round((f-i)/60000))));
          }
          for(const h of g.horas)if(noPeriodo(h.data))soma(minutos,h.clienteId+'|'+h.data.slice(0,7),h.minutos);
          const despesas=g.despesas.filter(d=>noPeriodo(d.data)),gastos=new Map();
          for(const d of despesas)soma(gastos,(d.clienteId||'')+'|'+d.data.slice(0,7),d.valorCentavos);
          const custo=g.ajustes.custoHoraCentavos;
          const porCliente=g.clientes.flatMap(c=>meses.map(mes=>{
            const doMes=cobrancas.filter(x=>x.clienteId===c.id&&x.mes===mes),min=minutos.get(c.id+'|'+mes)||0,gasto=gastos.get(c.id+'|'+mes)||0;
            const previsto=doMes.reduce((s,x)=>s+x.previstoCentavos,0),custoHoras=custoDasHoras(min,custo);
            return {clienteId:c.id,mes,previstoCentavos:previsto,recebidoCentavos:doMes.reduce((s,x)=>s+x.recebidoCentavos,0),
              emAbertoCentavos:doMes.reduce((s,x)=>s+Math.max(0,x.previstoCentavos-x.recebidoCentavos),0),minutos:min,custoHorasCentavos:custoHoras,
              despesasCentavos:gasto,margemCentavos:previsto-custoHoras-gasto};
          }));
          return json({meses,custoHoraCentavos:custo,ajustesVersao:g.ajustes.versao,porCliente,
            despesasGerais:meses.filter(mes=>gastos.has('|'+mes)).map(mes=>({mes,despesasCentavos:gastos.get('|'+mes)})),
            cobrancas:cobrancas.sort((x,y)=>y.mes.localeCompare(x.mes)||x.clienteId.localeCompare(y.clienteId)).map(publica),
            despesas:despesas.sort((x,y)=>y.data.localeCompare(x.data))});
        }
        if(url.pathname.endsWith('/save_consultancy_finance_settings')){
          if(body.p_base_version!==g.ajustes.versao)return fail('VERSAO_CONFLITANTE','40001');
          const custo=centavos((body.p_body||{}).custoHoraCentavos);if(custo>1e8)return fail('VALOR_INVALIDO');
          g.ajustes={custoHoraCentavos:custo,versao:g.ajustes.versao+1};await persist();return json(g.ajustes);
        }
        if(url.pathname.endsWith('/delete_consultancy_finance_record')){
          const lista={despesa:g.despesas,cobranca:g.cobrancas}[body.p_kind];if(!lista)return fail('TIPO_INVALIDO');
          const i=lista.findIndex(r=>r.id===body.p_id);if(i<0)return fail('NAO_ENCONTRADO');
          if(lista[i].versao!==body.p_base_version)return fail('VERSAO_CONFLITANTE','40001');
          lista.splice(i,1);await persist();return json(null);
        }
        const d=body.p_body||{},clienteOk=id=>g.clientes.some(c=>c.id===id);
        if(url.pathname.endsWith('/save_consultancy_expense')){
          const atual=g.despesas.find(r=>r.id===body.p_id);
          if((atual?.versao??0)!==body.p_base_version)return fail('VERSAO_CONFLITANTE','40001');
          if(d.clienteId!=null&&!clienteOk(d.clienteId))return fail('CLIENTE_INVALIDO');
          const dia=data(d.data);if(!dia||dia>amanha)return fail('DATA_INVALIDA');
          if(!['DESLOCAMENTO','MATERIAL','LABORATORIO','TERCEIROS','IMPOSTOS','OUTRO'].includes(d.categoria))return fail('CATEGORIA_INVALIDA');
          const valor=centavos(d.valorCentavos);if(valor<1)return fail('VALOR_INVALIDO');
          const registro={id:body.p_id,clienteId:d.clienteId??null,data:dia,categoria:d.categoria,valorCentavos:valor,descricao:texto(d.descricao,300),versao:(atual?.versao??0)+1};
          if(atual)Object.assign(atual,registro);else g.despesas.push(registro);
          await persist();return json(registro);
        }
        // save_consultancy_receivable
        const atual=g.cobrancas.find(r=>r.id===body.p_id);
        if((atual?.versao??0)!==body.p_base_version)return fail('VERSAO_CONFLITANTE','40001');
        let base=atual,contrato=atual?.contratoId?g.contratos.find(k=>k.id===atual.contratoId):null;
        if(!base){
          const mes=d.mes;if(typeof mes!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes))return fail('MES_INVALIDO');
          if(d.contratoId!=null){
            contrato=g.contratos.find(k=>k.id===d.contratoId);
            if(!contrato||body.p_id!==idDaCobranca(contrato.id,mes))return fail('COBRANCA_INVALIDA');
            if(!vale(contrato,mes))return fail('COBRANCA_FORA_DO_CONTRATO');
            base={clienteId:contrato.clienteId,contratoId:contrato.id,mes,origem:'CONTRATO',previstoCentavos:contrato.valorMensalCentavos,ajustada:false,recebidoCentavos:0,recebidoEm:null,observacoes:''};
          }else{
            if(!clienteOk(d.clienteId))return fail('CLIENTE_INVALIDO');
            base={clienteId:d.clienteId,contratoId:null,mes,origem:'MANUAL',previstoCentavos:null,ajustada:false,recebidoCentavos:0,recebidoEm:null,observacoes:''};
          }
        }
        let previsto=base.previstoCentavos,ajustada=base.ajustada;
        if('previstoCentavos' in d){previsto=centavos(d.previstoCentavos);ajustada=base.origem==='CONTRATO'&&previsto!==(contrato?.valorMensalCentavos??previsto);}
        if(previsto==null||(base.origem==='MANUAL'&&previsto<1))return fail('VALOR_INVALIDO');
        const recebido='recebidoCentavos' in d?centavos(d.recebidoCentavos):base.recebidoCentavos;
        if(recebido>previsto)return fail('RECEBIDO_MAIOR_QUE_PREVISTO');
        let recebidoEm='recebidoEm' in d?data(d.recebidoEm):base.recebidoEm;
        if(recebido===0)recebidoEm=null;else if(!recebidoEm||recebidoEm>amanha)return fail('DATA_INVALIDA');
        const observacoes='observacoes' in d?texto(d.observacoes,300):base.observacoes;
        const registro={id:body.p_id,clienteId:base.clienteId,contratoId:base.contratoId,mes:base.mes,origem:base.origem,previstoCentavos:previsto,ajustada,
          recebidoCentavos:recebido,recebidoEm,observacoes,versao:(atual?.versao??0)+1};
        if(atual)Object.assign(atual,registro);else g.cobrancas.push(registro);
        await persist();return json(publica(registro));
      }catch(error){return fail(error.message||'TEXTO_INVALIDO',error.code||'22023');}
    }
    // Mural e escala: espelha infra/supabase/migrations/20261030040000.
    if(['notice_board','save_notice','archive_notice','confirm_notice_read','shift_week','my_shifts','save_shift_assignment','delete_shift_assignment','confirm_shift_presence']
      .map(n=>'/rest/v1/rpc/'+n).includes(url.pathname)){
      if(body.p_organization_id!==orgId)return json({code:'42501'},400);
      const mu=state.mural||={avisos:[],leituras:{}},es=state.escala||={turnos:[],presencas:{}};
      const fail=(message,code='22023')=>json({code,message},400);
      const erro=message=>Object.assign(new Error(message),{code:'22023'});
      const texto=(v,max,multi=false)=>{const t=String(v??'').trim();if((multi?/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/:/[\u0000-\u001f\u007f]/).test(t))throw erro('TEXTO_INVALIDO');if(t.length>max)throw erro('TEXTO_LONGO');return t;};
      const diaEm=(ms,tz='America/Sao_Paulo')=>new Intl.DateTimeFormat('en-CA',{timeZone:tz}).format(new Date(ms));
      const horaEm=(ms,tz)=>Number(new Intl.DateTimeFormat('en-GB',{timeZone:tz,hour:'2-digit',hourCycle:'h23'}).format(new Date(ms)));
      const data=v=>{if(v==null)return null;if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||Number.isNaN(Date.parse(v+'T00:00:00Z'))||new Date(v+'T00:00:00Z').toISOString().slice(0,10)!==v)throw erro('DATA_INVALIDA');return v;};
      const somaDias=(iso,n)=>new Date(Date.parse(iso+'T12:00:00Z')+n*86_400_000).toISOString().slice(0,10);
      const hoje=diaEm(now()),agoraIso=()=>new Date(now()).toISOString(),gestao=isManager(member.role);
      const nomeDe=id=>(state.users.find(u=>u.id===id)?.display_name||'').trim()||'Pessoa sem nome';
      const unidadeAtiva=id=>state.units.find(u=>u.id===id&&u.organization_id===orgId&&u.active);
      const comAcesso=(userId,unitId)=>state.grants.some(g=>g.user_id===userId&&g.organization_id===orgId&&g.active&&unidadeAtiva(g.unit_id)&&(!unitId||g.unit_id===unitId));
      const ativos=roles=>state.memberships.filter(m=>m.organization_id===orgId&&m.status==='active'&&roles.includes(m.role));
      const audiencia=unitId=>ativos(['equipeCozinha','cliente']).filter(m=>comAcesso(m.user_id,unitId)).map(m=>({pessoaId:m.user_id,nome:nomeDe(m.user_id),perfil:m.role}));
      const expirado=n=>Boolean(n.validoAte&&n.validoAte<hoje);
      const avisoJson=(n,comLeitura)=>{
        const lidos=mu.leituras[n.id]||{};
        const base={id:n.id,unidadeId:n.unidadeId,unidadeNome:n.unidadeId?state.units.find(u=>u.id===n.unidadeId)?.name??null:null,titulo:n.titulo,texto:n.texto,
          importante:n.importante,validoAte:n.validoAte,autorNome:n.autorNome,publicadoEm:n.publicadoEm,alteradoEm:n.alteradoEm,encerradoEm:n.encerradoEm,expirado:expirado(n),versao:n.versao,lidoEm:lidos[actor]??null};
        if(!comLeitura)return base;
        return {...base,leitura:audiencia(n.unidadeId).map(p=>({...p,lidoEm:lidos[p.pessoaId]??null}))
          .sort((a,b)=>Number(a.lidoEm!==null)-Number(b.lidoEm!==null)||a.nome.toLowerCase().localeCompare(b.nome.toLowerCase()))};
      };
      const janela=(turno,hora)=>turno==='MANHA'?hora<12:turno==='TARDE'?hora>=11&&hora<18:turno==='NOITE'?hora>=17:false;
      const turnoJson=s=>{const u=state.units.find(x=>x.id===s.unidadeId),tz=u?.time_zone||'America/Sao_Paulo',presencaEm=es.presencas[s.id]??null;
        return {id:s.id,unidadeId:s.unidadeId,unidadeNome:u?.name??'',pessoaId:s.pessoaId,pessoaNome:nomeDe(s.pessoaId),data:s.data,turno:s.turno,funcao:s.funcao,versao:s.versao,presencaEm,
          podeConfirmar:presencaEm===null&&s.data===diaEm(now(),tz)&&janela(s.turno,horaEm(now(),tz))};};
      const ordemTurno=t=>['MANHA','TARDE','NOITE'].indexOf(t);
      const ordenar=lista=>lista.sort((a,b)=>a.data.localeCompare(b.data)||ordemTurno(a.turno)-ordemTurno(b.turno));
      try{
        if(url.pathname.endsWith('/notice_board')){
          if(gestao){
            const limite=now()-90*86_400_000;
            return json({gestao:true,avisos:mu.avisos.filter(n=>n.organizationId===orgId&&(!n.encerradoEm||Date.parse(n.encerradoEm)>limite))
              .sort((a,b)=>Number(!b.encerradoEm)-Number(!a.encerradoEm)||b.publicadoEm.localeCompare(a.publicadoEm)).map(n=>avisoJson(n,true))});
          }
          return json({gestao:false,avisos:mu.avisos.filter(n=>n.organizationId===orgId&&!n.encerradoEm&&!expirado(n)&&audiencia(n.unidadeId).some(p=>p.pessoaId===actor))
            .sort((a,b)=>Number(b.importante)-Number(a.importante)||b.publicadoEm.localeCompare(a.publicadoEm)).map(n=>avisoJson(n,false))});
        }
        if(url.pathname.endsWith('/confirm_notice_read')){
          const n=mu.avisos.find(x=>x.id===body.p_id&&x.organizationId===orgId);if(!n)return fail('NAO_ENCONTRADO');
          if(!audiencia(n.unidadeId).some(p=>p.pessoaId===actor))return fail('NAO_E_DESTINATARIO');
          const lidos=mu.leituras[n.id]||={};
          if(lidos[actor])return json({id:n.id,lidoEm:lidos[actor]});
          if(n.encerradoEm||expirado(n))return fail('AVISO_ENCERRADO');
          if(n.versao!==body.p_version)return fail('VERSAO_CONFLITANTE','40001');
          lidos[actor]=agoraIso();await persist();return json({id:n.id,lidoEm:lidos[actor]});
        }
        if(url.pathname.endsWith('/my_shifts'))
          return json({hoje,agora:agoraIso(),turnos:ordenar(es.turnos.filter(s=>s.organizationId===orgId&&s.pessoaId===actor&&s.data>=somaDias(hoje,-7)&&s.data<=somaDias(hoje,21)&&permitted(actor,s.unidadeId))).map(turnoJson)});
        if(url.pathname.endsWith('/shift_week')){
          const u=unidadeAtiva(body.p_unit_id);if(!u)return fail('UNIDADE_INVALIDA');
          if(!gestao&&!permitted(actor,u.id))return json({code:'42501'},400);
          const tz=u.time_zone||'America/Sao_Paulo',ref=body.p_week||diaEm(now(),tz),dow=new Date(ref+'T12:00:00Z').getUTCDay(),inicio=somaDias(ref,-((dow+6)%7)),fim=somaDias(inicio,6);
          return json({unidadeId:u.id,inicio,fim,hoje:diaEm(now(),tz),gestao,
            pessoas:gestao?ativos(['equipeCozinha']).filter(m=>state.grants.some(g=>g.user_id===m.user_id&&g.unit_id===u.id&&g.active)).map(m=>({id:m.user_id,nome:nomeDe(m.user_id)})).sort((a,b)=>a.nome.toLowerCase().localeCompare(b.nome.toLowerCase())):[],
            turnos:ordenar(es.turnos.filter(s=>s.organizationId===orgId&&s.unidadeId===u.id&&s.data>=inicio&&s.data<=fim&&(gestao||s.pessoaId===actor))).map(turnoJson)});
        }
        if(url.pathname.endsWith('/confirm_shift_presence')){
          const s=es.turnos.find(x=>x.id===body.p_id&&x.organizationId===orgId);if(!s)return fail('NAO_ENCONTRADO');
          if(s.pessoaId!==actor)return fail('TURNO_DE_OUTRA_PESSOA');
          if(!permitted(actor,s.unidadeId))return json({code:'42501'},400);
          if(es.presencas[s.id])return json({id:s.id,presencaEm:es.presencas[s.id]});
          const tz=state.units.find(x=>x.id===s.unidadeId)?.time_zone||'America/Sao_Paulo';
          if(s.data!==diaEm(now(),tz))return fail('FORA_DO_DIA');
          if(!janela(s.turno,horaEm(now(),tz)))return fail('FORA_DO_HORARIO');
          es.presencas[s.id]=agoraIso();await persist();return json({id:s.id,presencaEm:es.presencas[s.id]});
        }
        if(!gestao)return json({code:'42501'},400);
        if(url.pathname.endsWith('/save_notice')){
          const atual=mu.avisos.find(n=>n.id===body.p_id);
          if(atual&&atual.organizationId!==orgId)return json({code:'42501'},400);
          if((atual?.versao??0)!==body.p_base_version)return fail('VERSAO_CONFLITANTE','40001');
          if(atual?.encerradoEm)return fail('AVISO_ENCERRADO');
          const d=body.p_body||{};
          const titulo=texto(d.titulo,120);if(titulo.length<2)return fail('TITULO_OBRIGATORIO');
          const corpo=texto(d.texto,2000,true);if(!corpo)return fail('TEXTO_OBRIGATORIO');
          const unidadeId=d.unidadeId??null;if(unidadeId!==null&&(typeof unidadeId!=='string'||!unidadeAtiva(unidadeId)))return fail('UNIDADE_INVALIDA');
          const validoAte=data(d.validoAte??null);if(validoAte&&validoAte<hoje)return fail('VALIDADE_PASSADA');
          if(d.importante!==undefined&&d.importante!==null&&typeof d.importante!=='boolean')return fail('IMPORTANTE_INVALIDO');
          const agora=agoraIso();
          if(atual){
            const mudou=atual.titulo!==titulo||atual.texto!==corpo;
            Object.assign(atual,{unidadeId,titulo,texto:corpo,importante:d.importante===true,validoAte,versao:atual.versao+1,alteradoEm:mudou?agora:atual.alteradoEm});
            if(mudou)delete mu.leituras[atual.id];
            await persist();return json(avisoJson(atual,true));
          }
          const novo={id:body.p_id,organizationId:orgId,unidadeId,titulo,texto:corpo,importante:d.importante===true,validoAte,autorNome:nomeDe(actor),publicadoEm:agora,alteradoEm:agora,encerradoEm:null,versao:1};
          mu.avisos.push(novo);await persist();return json(avisoJson(novo,true));
        }
        if(url.pathname.endsWith('/archive_notice')){
          const n=mu.avisos.find(x=>x.id===body.p_id&&x.organizationId===orgId);if(!n)return fail('NAO_ENCONTRADO');
          if(n.versao!==body.p_base_version)return fail('VERSAO_CONFLITANTE','40001');
          n.encerradoEm||=agoraIso();n.versao+=1;await persist();return json(avisoJson(n,true));
        }
        if(url.pathname.endsWith('/delete_shift_assignment')){
          const i=es.turnos.findIndex(s=>s.id===body.p_id&&s.organizationId===orgId);if(i<0)return fail('NAO_ENCONTRADO');
          if(es.turnos[i].versao!==body.p_base_version)return fail('VERSAO_CONFLITANTE','40001');
          if(es.presencas[body.p_id])return fail('PRESENCA_REGISTRADA');
          es.turnos.splice(i,1);await persist();return json(null);
        }
        // save_shift_assignment
        const atual=es.turnos.find(s=>s.id===body.p_id);
        if(atual&&atual.organizationId!==orgId)return json({code:'42501'},400);
        if((atual?.versao??0)!==body.p_base_version)return fail('VERSAO_CONFLITANTE','40001');
        const d=body.p_body||{};
        if(typeof d.unidadeId!=='string'||!unidadeAtiva(d.unidadeId))return fail('UNIDADE_INVALIDA');
        if(typeof d.pessoaId!=='string'||!ativos(['equipeCozinha']).some(m=>m.user_id===d.pessoaId&&state.grants.some(g=>g.user_id===m.user_id&&g.unit_id===d.unidadeId&&g.active)))return fail('PESSOA_SEM_ACESSO');
        const dia=data(d.data??null);if(!dia||dia<somaDias(hoje,-30)||dia>somaDias(hoje,370))return fail('DATA_INVALIDA');
        if(!['MANHA','TARDE','NOITE'].includes(d.turno))return fail('TURNO_INVALIDO');
        const funcao=texto(d.funcao,60);
        if(atual&&es.presencas[atual.id]&&(atual.unidadeId!==d.unidadeId||atual.pessoaId!==d.pessoaId||atual.data!==dia||atual.turno!==d.turno))return fail('PRESENCA_REGISTRADA');
        if(es.turnos.some(s=>s.id!==body.p_id&&s.unidadeId===d.unidadeId&&s.pessoaId===d.pessoaId&&s.data===dia&&s.turno===d.turno))return fail('TURNO_DUPLICADO');
        const registro={id:body.p_id,organizationId:orgId,unidadeId:d.unidadeId,pessoaId:d.pessoaId,data:dia,turno:d.turno,funcao,versao:(atual?.versao??0)+1};
        if(atual)Object.assign(atual,registro);else es.turnos.push(registro);
        await persist();return json(turnoJson(atual||registro));
      }catch(error){return fail(error.message||'TEXTO_INVALIDO',error.code||'22023');}
    }
    // Treinamentos: espelha infra/supabase/migrations/20261030050000. O gabarito
    // vem do mesmo JSON que a migration semeia (o teste de conteúdo confere).
    if(['training_overview','my_trainings','submit_training_attempt','save_training_assignment','remove_training_assignment']
      .map(n=>'/rest/v1/rpc/'+n).includes(url.pathname)){
      if(body.p_organization_id!==orgId)return json({code:'42501'},400);
      const t=state.treinamentos||={atribuicoes:[],tentativas:[]};
      const fail=(message,code='22023')=>json({code,message},400);
      const catalogo=await catalogoDeTreinamentos();
      const atuais=catalogo.cursos.map(c=>({id:c.id,versao:c.versao,titulo:c.titulo,duracaoMinutos:c.duracaoMinutos,notaMinima:c.notaMinima,validadeMeses:c.validadeMeses,perguntas:c.questionario.perguntas.length}))
        .sort((a,b)=>a.id<b.id?-1:1);
      const hoje=diaSP(now());
      const maisMeses=(iso,meses)=>{const [a,m,d]=iso.split('-').map(Number),alvo=new Date(Date.UTC(a,m-1+meses,1)),ultimo=new Date(Date.UTC(alvo.getUTCFullYear(),alvo.getUTCMonth()+1,0)).getUTCDate();
        alvo.setUTCDate(Math.min(d,ultimo));return alvo.toISOString().slice(0,10);};
      const papel=member.role,gestor=isManager(papel);
      const daCozinha=userId=>state.memberships.some(m=>m.organization_id===orgId&&m.user_id===userId&&m.status==='active'&&m.role==='equipeCozinha');
      const temUnidade=(userId,unitId)=>state.grants.some(g=>g.organization_id===orgId&&g.user_id===userId&&g.unit_id===unitId&&g.active);
      const situacoes=(pessoas,todos)=>{
        const linhas=[];
        for(const p of [...new Set(pessoas)].sort())for(const c of atuais){
          const alvo=t.atribuicoes.filter(a=>a.organizationId===orgId&&a.cursoId===c.id&&(a.pessoaId===p||(a.unidadeId&&daCozinha(p)&&temUnidade(p,a.unidadeId))));
          const minhas=t.tentativas.filter(x=>x.organizationId===orgId&&x.pessoaId===p&&x.cursoId===c.id);
          const ok=minhas.filter(x=>x.aprovado).sort((a,b)=>b.concluidoEm.localeCompare(a.concluidoEm))[0];
          if(!todos&&!alvo.length&&!minhas.length)continue;
          const prazos=alvo.map(a=>a.prazo).filter(Boolean).sort();
          linhas.push({pessoaId:p,cursoId:c.id,situacao:ok?.validoAte>=hoje?'em-dia':ok?'vencido':alvo.length?'pendente':'disponivel',atribuido:alvo.length>0,prazo:prazos[0]??null,
            nota:ok?.nota??null,cursoVersao:ok?.cursoVersao??null,concluidoEm:ok?.concluidoEm??null,validoAte:ok?.validoAte??null});
        }
        return linhas;
      };
      const publica=x=>({id:x.id,pessoaId:x.pessoaId,cursoId:x.cursoId,cursoVersao:x.cursoVersao,acertos:x.acertos,total:x.total,nota:x.nota,aprovado:x.aprovado,concluidoEm:x.concluidoEm,validoAte:x.validoAte});
      const resultado=(x,replay)=>{const c=catalogo.cursos.find(k=>k.id===x.cursoId&&k.versao===x.cursoVersao);
        return {...publica(x),notaMinima:c.notaMinima,jaRegistrada:replay,erradas:c.questionario.perguntas.filter(q=>x.respostas[q.id]!==q.correta).map(q=>q.id).sort()};};
      const atribuicao=a=>({id:a.id,cursoId:a.cursoId,cursoVersao:a.cursoVersao,pessoaId:a.pessoaId,unidadeId:a.unidadeId,prazo:a.prazo,versao:a.versao,atribuidaEm:a.atribuidaEm});
      if(url.pathname.endsWith('/training_overview')){
        if(!gestor&&papel!=='cliente')return json({code:'42501'},400);
        const unidades=state.units.filter(u=>u.organization_id===orgId&&u.active&&(gestor||permitted(actor,u.id))),ids=new Set(unidades.map(u=>u.id));
        const pessoas=state.memberships.filter(m=>m.organization_id===orgId&&m.status==='active'&&m.role==='equipeCozinha'&&(gestor||state.grants.some(g=>g.organization_id===orgId&&g.user_id===m.user_id&&g.active&&ids.has(g.unit_id)))).map(m=>m.user_id);
        return json({hoje,podeAtribuir:gestor,cursos:atuais,
          unidades:unidades.map(u=>({id:u.id,nome:u.name})).sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR')),
          pessoas:pessoas.map(id=>({id,nome:userFor(id)?.display_name||'',unidades:state.grants.filter(g=>g.organization_id===orgId&&g.user_id===id&&g.active&&ids.has(g.unit_id)).map(g=>g.unit_id).sort()}))
            .sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR')),
          atribuicoes:t.atribuicoes.filter(a=>a.organizationId===orgId&&(gestor||ids.has(a.unidadeId)||pessoas.includes(a.pessoaId))).map(atribuicao),
          situacoes:situacoes(pessoas,false),
          conclusoes:t.tentativas.filter(x=>x.organizationId===orgId&&pessoas.includes(x.pessoaId)).sort((a,b)=>b.concluidoEm.localeCompare(a.concluidoEm)).map(publica)});
      }
      if(url.pathname.endsWith('/my_trainings')){
        if(papel==='cliente')return json({code:'42501'},400);
        return json({hoje,cursos:atuais,situacoes:situacoes([actor],true),
          conclusoes:t.tentativas.filter(x=>x.organizationId===orgId&&x.pessoaId===actor).sort((a,b)=>b.concluidoEm.localeCompare(a.concluidoEm)).slice(0,100).map(publica)});
      }
      if(url.pathname.endsWith('/submit_training_attempt')){
        if(papel==='cliente')return json({code:'42501'},400);
        const respostas=body.p_answers,existente=t.tentativas.find(x=>x.id===body.p_id);
        if(existente){
          const igual=existente.pessoaId===actor&&existente.organizationId===orgId&&existente.cursoId===body.p_course_id&&existente.cursoVersao===body.p_course_version&&JSON.stringify(canonicalJson(existente.respostas))===JSON.stringify(canonicalJson(respostas));
          return igual?json(resultado(existente,true)):fail('TENTATIVA_REPETIDA');
        }
        const c=catalogo.cursos.find(k=>k.id===body.p_course_id&&k.versao===body.p_course_version);
        if(!c)return fail('CURSO_INVALIDO');
        const chaves=c.questionario.perguntas.map(q=>q.id).sort();
        if(!respostas||typeof respostas!=='object'||Array.isArray(respostas)||JSON.stringify(Object.keys(respostas).sort())!==JSON.stringify(chaves))return fail('RESPOSTAS_INCOMPLETAS');
        if(Object.values(respostas).some(v=>!Number.isInteger(v)||v<0||v>9))return fail('RESPOSTAS_INVALIDAS');
        const acertos=c.questionario.perguntas.filter(q=>respostas[q.id]===q.correta).length,total=chaves.length,nota=Math.round(100*acertos/total),aprovado=nota>=c.notaMinima;
        const x={id:body.p_id,organizationId:orgId,pessoaId:actor,cursoId:c.id,cursoVersao:c.versao,respostas,acertos,total,nota,aprovado,
          concluidoEm:new Date(now()).toISOString(),validoAte:aprovado?maisMeses(hoje,c.validadeMeses):null};
        t.tentativas.push(x);await persist();return json(resultado(x,false));
      }
      if(!gestor)return json({code:'42501'},400);
      if(url.pathname.endsWith('/remove_training_assignment')){
        const i=t.atribuicoes.findIndex(a=>a.id===body.p_id&&a.organizationId===orgId);
        if(i<0)return fail('NAO_ENCONTRADO');
        if(t.atribuicoes[i].versao!==body.p_base_version)return fail('VERSAO_CONFLITANTE','40001');
        t.atribuicoes.splice(i,1);await persist();return json(null);
      }
      const atual=t.atribuicoes.find(a=>a.id===body.p_id);
      if(atual&&atual.organizationId!==orgId)return json({code:'42501'},400);
      if((atual?.versao??0)!==body.p_base_version)return fail('VERSAO_CONFLITANTE','40001');
      const d=body.p_body||{},versoes=catalogo.cursos.filter(k=>k.id===d.cursoId).map(k=>k.versao);
      if(!versoes.length)return fail('CURSO_INVALIDO');
      const pessoa=uuid.test(d.pessoaId||'')?d.pessoaId:null,unidade=uuid.test(d.unidadeId||'')?d.unidadeId:null;
      if(!pessoa===!unidade)return fail('DESTINO_INVALIDO');
      if(pessoa&&!daCozinha(pessoa))return fail('PESSOA_INVALIDA');
      if(unidade&&!state.units.some(u=>u.id===unidade&&u.organization_id===orgId&&u.active))return fail('UNIDADES_INVALIDAS');
      const prazo=d.prazo??null;
      if(prazo!==null&&(typeof prazo!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(prazo)||Number.isNaN(Date.parse(prazo+'T00:00:00Z'))))return fail('DATA_INVALIDA');
      if(prazo&&prazo<hoje&&prazo!==atual?.prazo)return fail('PRAZO_INVALIDO');
      if(atual){
        if(atual.cursoId!==d.cursoId||atual.pessoaId!==pessoa||atual.unidadeId!==unidade)return fail('ATRIBUICAO_IMUTAVEL');
        atual.prazo=prazo;atual.versao+=1;await persist();return json(atribuicao(atual));
      }
      if(t.atribuicoes.some(a=>a.organizationId===orgId&&a.cursoId===d.cursoId&&((pessoa&&a.pessoaId===pessoa)||(unidade&&a.unidadeId===unidade))))return fail('JA_ATRIBUIDO');
      const nova={id:body.p_id,organizationId:orgId,cursoId:d.cursoId,cursoVersao:Math.max(...versoes),pessoaId:pessoa,unidadeId:unidade,prazo,versao:1,atribuidaEm:new Date(now()).toISOString()};
      t.atribuicoes.push(nova);await persist();return json(atribuicao(nova));
    }
    // Avisos e resumo semanal: espelha infra/postgres/migrations/20261030100000.
    if(['/rest/v1/rpc/my_notification_preferences','/rest/v1/rpc/save_my_notification_preferences','/rest/v1/rpc/weekly_digest_preview'].includes(url.pathname)){
      if(body.p_organization_id!==orgId)return json({code:'42501'},400);
      state.preferences||={};
      const chave=`${orgId}:${actor}`,lerPrefs=()=>({temperatura:true,validades:true,semanal:true,...state.preferences[chave],recebe:isManager(member.role)});
      if(url.pathname.endsWith('/my_notification_preferences'))return json(lerPrefs());
      if(url.pathname.endsWith('/save_my_notification_preferences')){
        const p=body.p_body||{};
        if(!['temperatura','validades','semanal'].every(k=>typeof p[k]==='boolean'))return json({code:'22023',message:'invalid'},400);
        state.preferences[chave]={temperatura:p.temperatura,validades:p.validades,semanal:p.semanal};await persist();return json(lerPrefs());
      }
      if(!isManager(member.role))return json({code:'42501'},400);
      return json(resumoSemanal(orgId,semanaPassada(new Date(now()))));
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
  // A3: troca da senha pela própria pessoa, com as regras do Auth nativo
  // (src/postgres/auth.js changePassword): confere a senha atual, recusa a mesma,
  // tira a marca de provisória e derruba as outras sessões.
  const changePasswordImplementation=({userId,accessToken,currentPassword,newPassword})=>serialized(async()=>{
    const user=userFor(userId),session=sessions.get(accessToken);
    if(!user||!membershipFor(userId)||session?.user.id!==userId)return {error:{code:'28000',status:401}};
    if(!await checkPassword(currentPassword,user.password))return {error:{code:'SENHA_ATUAL_INCORRETA',status:400}};
    if(currentPassword===newPassword)return {error:{code:'SENHA_IGUAL_A_ATUAL',status:400}};
    user.password=await hashPassword(newPassword);delete user.mustChangePassword;
    for(const [token,data] of sessions)if(data.user.id===userId&&token!==accessToken){sessions.delete(token);refreshes.delete(data.refresh_token);}
    let currentId=null;try{currentId=JSON.parse(Buffer.from(accessToken.split('.')[1],'base64url')).session_id;}catch{}
    for(const meta of state.sessionMetadata)if(meta.userId===userId&&!meta.revokedAt&&meta.id!==currentId)meta.revokedAt=now();
    if(state.userPins)delete state.userPins[userId];
    await persist();return {error:null};
  });
  // Pedido de acesso da landing (B2): fica no estado e na caixa local (porta
  // 8291), como a fila auth.mail_outbox no banco. O destino é o comercial.
  const notifyImplementation=message=>serialized(async()=>{
    if(message?.tipo!=='pedido_acesso')return false;
    state.pedidosDeAcesso??=[];
    const pedido={id:randomUUID(),recebidoEm:new Date(now()).toISOString(),nome:message.nome,email:message.contato,empresa:message.empresa,
      telefone:message.telefone||null,mensagem:message.mensagem||null,motivo:message.motivo||'avaliacao',horario:message.horario||null,destino:message.email};
    state.pedidosDeAcesso.push(pedido);
    while(state.pedidosDeAcesso.length>200)state.pedidosDeAcesso.shift();
    const conversa=pedido.motivo==='conversa';
    recovery.capture({recipient:message.email,assunto:conversa?`Agendar uma conversa sobre o Bopra: ${pedido.empresa}`:`Pedido de acesso ao Bopra: ${pedido.empresa}`,
      texto:`Nome: ${pedido.nome}\nEmpresa: ${pedido.empresa}\nE-mail: ${pedido.email}\nTelefone: ${pedido.telefone||'—'}${conversa?`\nMelhor horário: ${pedido.horario||'não informado'}`:''}\n\nMensagem:\n${pedido.mensagem||'(sem mensagem)'}`});
    await persist();return true;
  });
  const app=await buildApp({env:{NODE_ENV:'development',SUPABASE_URL:'http://localhost:54321',SUPABASE_PUBLIC_KEY:'sb_publishable_local_test',WEB_ORIGINS:'http://localhost:4173,http://127.0.0.1:4173',PASSWORD_RECOVERY_URL:webOrigin+'/portal/index.html',COOKIE_SECURE:'true',METRICS_TOKEN:metricsToken,CONTATO_EMAIL:'contato@bopra.example'},logger:false,fetchImplementation,localMemberRoutes:true,loginLimiterOptions:{now},changePasswordImplementation,notifyImplementation,sharedDevicesImplementation:localSharedDeviceService({state,persist,serialized,now,userFor,membershipFor,tokenSession:mintSession,revokeDeviceSessions}),...(globalRateLimitMax?{globalRateLimitMax}:{}),...(loginRateLimitMax?{loginRateLimitMax}:{}),...(passwordChangeRateLimitMax?{passwordChangeRateLimitMax}:{})});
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
    const usuario=session.json().usuario;
    if(usuario.trocaDeSenhaObrigatoria)throw Object.assign(failure('Troque a senha provisória antes de continuar.',403),{codigo:'TROCA_DE_SENHA_OBRIGATORIA'});
    return usuario;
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
    const convites=state.invites.filter(invite=>invite.organization_id===orgId&&!invite.accepted_at&&!invite.revoked_at).sort((a,b)=>b.created_at-a.created_at).map(inviteJson);
    return {modo:'local',cadastroDisponivel:true,conviteDisponivel:true,membros:state.memberships.filter(member=>member.organization_id===orgId).map(publicMember),
      convites,uso:{...usage(orgId),convites:convites.filter(item=>item.estado==='valido').length},limites:{membros:plan.membros,unidades:plan.unidades}};
  });
  // Cadastro com senha provisória: substituído pelo convite (02/11/2026), como na API publicada.
  app.post('/v1/portal/membros',async()=>{throw Object.assign(failure('O cadastro com senha foi substituído pelo convite. Use "Convidar pessoa" em Equipe e membros.',410),{codigo:'CADASTRO_POR_CONVITE'});});
  app.patch('/v1/portal/membros/:id',{schema:editMemberSchema,config:{rateLimit:{max:memberRateLimitMax,timeWindow:'15 minutes'}}},async(request,reply)=>{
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
  // Convites de membro: a mesma regra da migration 20261102170000 (token só
  // como hash, 7 dias, uso único, reenviar troca o token, cancelar, vagas do
  // plano contam os convites pendentes). O e-mail cai na caixa local (8291) com
  // o link; o token não vai para o arquivo de estado.
  const inviteError=(codigo,status,message)=>Object.assign(failure(message,status),{codigo});
  const inviteMessages={
    EMAIL_CADASTRADO:[409,'Este e-mail já possui uma conta. Para quem já foi da equipe, use "Reativar membro".'],
    CONVITE_PENDENTE:[409,'Já existe um convite pendente para este e-mail. Use "Reenviar" na lista de convites pendentes.'],
    LIMITE_DE_MEMBROS:[409,'Limite do plano atingido. Desative um membro, cancele um convite pendente ou altere o plano.'],
    OPERACAO_REUTILIZADA:[409,'Os dados mudaram ou a operação foi reutilizada. Atualize a equipe.'],
    CONVITE_INDISPONIVEL:[404,'Este convite não está disponível. Atualize a equipe.'],
    CONVITE_INVALIDO:[404,'Este link de convite não é válido. Confira se copiou o endereço inteiro ou peça um novo convite.'],
    CONVITE_EXPIRADO:[410,'Este convite expirou. Peça a quem convidou para reenviar.'],
    CONVITE_USADO:[409,'Este convite já foi usado. Entre com o seu e-mail e a sua senha.'],
    CONVITE_CANCELADO:[410,'Este convite foi cancelado. Se ainda precisa de acesso, fale com quem convidou.'],
    ASSINATURA_NECESSARIA:[402,'A assinatura desta organização não está vigente. Fale com quem convidou.']
  };
  const inviteFail=codigo=>inviteError(codigo,...inviteMessages[codigo]);
  const hashToken=token=>createHash('sha256').update(token).digest('hex');
  const inviteState=invite=>invite.accepted_at?'usado':invite.revoked_at?(invite.revoked_reason==='cancelado'?'cancelado':'substituido'):invite.expires_at<=now()?'expirado':'valido';
  const inviterName=invite=>(userFor(invite.actor_id)?.display_name||'').trim()||'Equipe Bopra';
  const inviteJson=invite=>({id:invite.id,nome:invite.nome,email:invite.email,perfil:invite.perfil,unidades:invite.unidades,criadoEm:new Date(invite.created_at).toISOString(),
    expiraEm:new Date(invite.expires_at).toISOString(),estado:inviteState(invite),convidadoPor:inviterName(invite)});
  const seatsInUse=orgId=>usage(orgId).membros+state.invites.filter(invite=>invite.organization_id===orgId&&inviteState(invite)==='valido').length;
  const activeUnits=(orgId,units)=>units.filter(item=>state.units.some(unit=>unit.id===item.unidadeId&&unit.organization_id===orgId&&unit.active));
  const assertInviteUsable=invite=>{
    const estado=inviteState(invite);
    if(estado==='usado')throw inviteFail('CONVITE_USADO');
    if(estado==='cancelado'||estado==='substituido')throw inviteFail('CONVITE_CANCELADO');
    if(estado==='expirado')throw inviteFail('CONVITE_EXPIRADO');
  };
  const sendLocalInvite=(account,invite,token)=>{
    const org=organization(invite.organization_id);
    const message={tipo:'convite',email:invite.email,nome:invite.nome,organizacao:org?.name||'sua organização',perfil:roleLabels[invite.perfil]||invite.perfil,
      convidadoPor:account?.nome||inviterName(invite),expiraEm:new Date(invite.expires_at).toISOString(),fuso:PAISES[org?.country_code||'BR']?.fusos?.[0]||'America/Sao_Paulo',
      url:inviteLink({PASSWORD_RECOVERY_URL:webOrigin+'/portal/index.html'},token)};
    const email=renderizar(message);
    recovery.capture({recipient:invite.email,assunto:email.assunto,texto:email.texto,link:message.url,expiresAt:invite.expires_at});
  };
  const newInvite=(orgId,actorId,fields,operationKey,digest,replacesId=null)=>{
    const token=randomBytes(32).toString('base64url');
    const invite={id:randomUUID(),organization_id:orgId,operation_key:operationKey,digest,actor_id:actorId,email:fields.email,nome:fields.nome,perfil:fields.perfil,unidades:fields.unidades,
      token_hash:hashToken(token),expires_at:now()+INVITE_DAYS*86_400_000,created_at:now(),replaces_id:replacesId,claimed_at:null,accepted_at:null,accepted_user_id:null,revoked_at:null,revoked_reason:null};
    state.invites.push(invite);return {invite,token};
  };
  app.post('/v1/portal/convites',{schema:createInviteSchema,config:{rateLimit:{max:memberRateLimitMax,timeWindow:'15 minutes'}}},async(request,reply)=>{
    const account=await requireManager(request,reply,true);
    const result=await serialized(async()=>{
      if(!isManager(membershipFor(account.id)?.role))throw failure('Sessão de gestão encerrada.',403);
      const body=request.body,orgId=account.organizacao.id,email=body.email.trim().toLowerCase();
      const fields={nome:body.nome.trim(),email,perfil:body.perfil,unidades:body.unidades};
      const key=`${orgId}:${account.id}:${body.operacaoId}`,digest=createHash('sha256').update(JSON.stringify(fields)).digest('hex');
      const old=state.invites.find(invite=>invite.operation_key===key);
      if(old){if(old.digest!==digest||old.replaces_id)throw inviteFail('OPERACAO_REUTILIZADA');return {status:200,convite:inviteJson(old)};}
      if(!subscriptionAccess(effectiveSubscription(orgId),{nowMs:now()}).permiteOperacoes)throw subscriptionRequiredError();
      validateUnits(body.unidades,orgId);
      if(state.users.some(user=>user.email===email))throw inviteFail('EMAIL_CADASTRADO');
      for(const invite of state.invites)if(invite.organization_id===orgId&&invite.email===email&&!invite.accepted_at&&!invite.revoked_at&&invite.expires_at<=now())Object.assign(invite,{revoked_at:now(),revoked_reason:'substituido'});
      if(state.invites.some(invite=>invite.organization_id===orgId&&invite.email===email&&!invite.accepted_at&&!invite.revoked_at))throw inviteFail('CONVITE_PENDENTE');
      if(seatsInUse(orgId)>=currentPlan(orgId).membros)throw inviteFail('LIMITE_DE_MEMBROS');
      const {invite,token}=newInvite(orgId,account.id,fields,key,digest);
      auditMember(account,'convite.criado',invite.id,body.operacaoId);
      sendLocalInvite(account,invite,token);
      await persist();return {status:201,convite:inviteJson(invite)};
    });
    return reply.code(result.status).send({convite:result.convite,enviado:true});
  });
  app.post('/v1/portal/convites/:id/reenviar',{schema:resendInviteSchema,config:{rateLimit:{max:memberRateLimitMax,timeWindow:'15 minutes'}}},async(request,reply)=>{
    const account=await requireManager(request,reply,true);
    return serialized(async()=>{
      if(!isManager(membershipFor(account.id)?.role))throw failure('Sessão de gestão encerrada.',403);
      const orgId=account.organizacao.id,key=`${orgId}:${account.id}:${request.body.operacaoId}`,digest=createHash('sha256').update('reenvio:'+request.params.id).digest('hex');
      const old=state.invites.find(invite=>invite.operation_key===key);
      if(old){if(old.digest!==digest)throw inviteFail('OPERACAO_REUTILIZADA');return {convite:inviteJson(old),enviado:true};}
      const prev=state.invites.find(invite=>invite.id===request.params.id&&invite.organization_id===orgId);
      if(!prev)throw inviteFail('CONVITE_INDISPONIVEL');
      if(prev.accepted_at)throw inviteFail('CONVITE_USADO');
      if(prev.revoked_at)throw inviteFail('CONVITE_CANCELADO');
      if(!subscriptionAccess(effectiveSubscription(orgId),{nowMs:now()}).permiteOperacoes)throw subscriptionRequiredError();
      if(state.users.some(user=>user.email===prev.email))throw inviteFail('EMAIL_CADASTRADO');
      if(prev.expires_at<=now()&&seatsInUse(orgId)>=currentPlan(orgId).membros)throw inviteFail('LIMITE_DE_MEMBROS');
      Object.assign(prev,{revoked_at:now(),revoked_reason:'reenviado'});
      const {invite,token}=newInvite(orgId,account.id,{nome:prev.nome,email:prev.email,perfil:prev.perfil,unidades:activeUnits(orgId,prev.unidades)},key,digest,prev.id);
      auditMember(account,'convite.reenviado',invite.id,request.body.operacaoId);
      sendLocalInvite(account,invite,token);
      await persist();return {convite:inviteJson(invite),enviado:true};
    });
  });
  app.post('/v1/portal/convites/:id/cancelar',{schema:revokeInviteSchema,config:{rateLimit:{max:memberRateLimitMax,timeWindow:'15 minutes'}}},async(request,reply)=>{
    const account=await requireManager(request,reply,true);
    return serialized(async()=>{
      if(!isManager(membershipFor(account.id)?.role))throw failure('Sessão de gestão encerrada.',403);
      const invite=state.invites.find(item=>item.id===request.params.id&&item.organization_id===account.organizacao.id);
      if(!invite)throw inviteFail('CONVITE_INDISPONIVEL');
      if(invite.accepted_at)throw inviteFail('CONVITE_USADO');
      if(!invite.revoked_at){Object.assign(invite,{revoked_at:now(),revoked_reason:'cancelado'});auditMember(account,'convite.cancelado',invite.id,randomUUID());await persist();}
      return {convite:inviteJson(invite)};
    });
  });
  const publicOrigin=request=>{
    const origin=request.headers.origin;
    if(origin&&!['http://localhost:4173','http://127.0.0.1:4173'].includes(origin))throw failure('Origem não permitida.',403);
    return origin;
  };
  app.get('/v1/web/convites/:token',{schema:previewInviteSchema,config:{rateLimit:{max:30,timeWindow:'1 minute'}}},async(request,reply)=>{
    publicOrigin(request);
    reply.header('Referrer-Policy','no-referrer').header('X-Robots-Tag','noindex, nofollow');
    const invalido=()=>reply.code(404).send({erro:inviteMessages.CONVITE_INVALIDO[1],codigo:'CONVITE_INVALIDO',estado:'invalido'});
    if(!/^[A-Za-z0-9_-]{43}$/.test(request.params.token))return invalido();
    const invite=state.invites.find(item=>item.token_hash===hashToken(request.params.token));
    if(!invite)return invalido();
    const estado=inviteState(invite);
    if(estado!=='valido')return {estado:estado==='substituido'?'cancelado':estado,substituido:estado==='substituido',...(estado==='usado'?{email:invite.email}:{})};
    return {estado,organizacao:organization(invite.organization_id)?.name||'',nome:invite.nome,email:invite.email,perfil:invite.perfil,perfilNome:roleLabels[invite.perfil]||invite.perfil,
      expiraEm:new Date(invite.expires_at).toISOString(),convidadoPor:inviterName(invite)};
  });
  app.post('/v1/web/convites/aceitar',{schema:acceptInviteSchema,config:{rateLimit:{max:Math.max(10,memberRateLimitMax),timeWindow:'15 minutes'}}},async(request,reply)=>{
    const origin=publicOrigin(request);
    if(!origin)throw failure('Origem não permitida.',403);
    reply.header('Referrer-Policy','no-referrer');
    const {token,senha}=request.body;
    // Uma fila só no simulador: dois aceites do mesmo link correm em série e o
    // segundo encontra o convite usado.
    const accepted=await serialized(async()=>{
      const invite=state.invites.find(item=>item.token_hash===hashToken(token));
      if(!invite)throw inviteFail('CONVITE_INVALIDO');
      assertInviteUsable(invite);
      const orgId=invite.organization_id;
      if(!subscriptionAccess(effectiveSubscription(orgId),{nowMs:now()}).permiteOperacoes)throw inviteFail('ASSINATURA_NECESSARIA');
      if(state.users.some(user=>user.email===invite.email))throw inviteFail('EMAIL_CADASTRADO');
      if(usage(orgId).membros>=currentPlan(orgId).membros)throw inviteFail('LIMITE_DE_MEMBROS');
      // A senha é da própria pessoa: sem mustChangePassword.
      const user={id:randomUUID(),email:invite.email,display_name:invite.nome,professional_registration:null,password:await hashPassword(senha)};
      const member={organization_id:orgId,user_id:user.id,role:invite.perfil,status:'active',version:1};
      state.users.push(user);state.memberships.push(member);saveGrants(user.id,orgId,activeUnits(orgId,invite.unidades));
      Object.assign(invite,{accepted_at:now(),accepted_user_id:user.id});
      state.audit.push({id:invite.id,organizationId:orgId,actorId:user.id,targetId:user.id,action:'membro.entrou_por_convite',at:now()});
      await persist();
      return {email:invite.email,organizacao:organization(orgId)?.name||null};
    });
    const entrada=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',remoteAddress:request.ip,headers:{origin,'content-type':'application/json'},payload:{email:accepted.email,senha}});
    if(entrada.statusCode!==200)return {ok:true,...accepted,entrou:false};
    if(entrada.headers['set-cookie'])reply.header('set-cookie',entrada.headers['set-cookie']);
    const corpo=entrada.json();
    return {ok:true,...accepted,entrou:true,usuario:corpo.usuario,csrfToken:corpo.csrfToken};
  });
  // Operador local (chave da caixa, só loopback): vence o convite pendente de um
  // e-mail, para o e2e conferir a tela de convite expirado sem esperar 7 dias.
  if(localMailKey)app.post('/v1/local/convites/vencer',{schema:{body:{type:'object',additionalProperties:false,required:['email'],properties:{email:{type:'string',maxLength:254}}}},
    config:{rateLimit:{max:30,timeWindow:'1 minute'}},preHandler:async(request,reply)=>{
      const supplied=Buffer.from(request.headers.authorization?.replace(/^Bearer /,'')||''),key=Buffer.from(localMailKey);
      const local=['127.0.0.1','::1','::ffff:127.0.0.1'].includes(request.ip),host=/^(localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?$/.test(request.headers.host||'');
      if(!local||!host||request.headers.origin||supplied.length!==key.length||!timingSafeEqual(supplied,key))return reply.code(401).send({erro:'Rota local restrita ao operador.'});
    }},async request=>serialized(async()=>{
      const email=request.body.email.trim().toLowerCase();let vencidos=0;
      for(const invite of state.invites)if(invite.email===email&&inviteState(invite)==='valido'){invite.expires_at=now()-1000;vencidos++;}
      await persist();return {vencidos};
    }));
  app.get('/v1/portal/assinatura',async(request,reply)=>{
    const account=await requireManager(request,reply),orgId=account.organizacao.id,{subscription,access,limit}=portalSubscription(orgId);
    return {modo:'local',simulado:true,tax:false,assinaturaOnline:account.regiao?.servicos?.includes('assinaturaOnline')!==false,planos:localPlans.map(plan=>plan.id),catalogo:localPlans,assinatura:subscription,acesso:access,uso:usage(orgId),limite:limit};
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
    // Mesma regra de api/src/stripe-billing.js: o checkout cobra em reais, só no Brasil.
    if(account.regiao&&!account.regiao.servicos.includes('assinaturaOnline'))throw failure('A assinatura online vale para empresas do Brasil. Fale com a gente para contratar.',403);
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
  app.get('/v1/local/ambiente',async()=>({modo:'local',auth:'simulado',banco:'fixture-json',cobranca:'simulada',arquivos:'indisponiveis',cadastroEquipe:'convite por e-mail (caixa local) e senha escolhida pela pessoa',conta:localCredentials.email}));
  return app;
}
