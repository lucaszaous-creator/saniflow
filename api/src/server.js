import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { postgresBackend } from './postgres/backend.js';
import { databaseUnavailable,wasUnavailable } from './postgres/database.js';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { validateEnvironment } from './environment.js';
import { bindRequestSignal } from './network.js';
import { accountLimiter,failureLimiter } from './account-limit.js';
import { emailSchema,strongPasswordSchema,strongPasswordPattern,passwordRule } from './member-contracts.js';
import { validatedPdf,warmPdfValidation } from './pdf-validation.js';
import { registerStripe } from './stripe-billing.js';
import { postgresStripeReadiness } from './stripe-readiness.js';
import { postgresDocumentStore } from './document-store.js';
import { postgresEvidenceStore } from './evidence-store.js';
import { registerEvidence } from './evidence.js';
import { registerLotRanges } from './lot-ranges.js';
import { projectLotDates } from './lot-dates.js';
import { registerMembers } from './member-management.js';
import { registerOperationalMetrics } from './operational-metrics.js';
import { subscriptionRpcError } from './subscription-access.js';
import { cnpjValido } from './cnpj.js';
import { regiaoDaConta,temServico } from './paises.js';
import { ROTEIRO_RDC216_ID,roteiroDoSistema,findItem,vigentes } from './roteiros.js';
import { notaDaVisita,avaliarCondicoes } from './nota-da-visita.js';
import { renderizar } from './notificacoes/modelos.js';
import { tendencia } from './nota-do-dia.js';
import { registerSharedDevices } from './shared-devices.js';
import { projetarOcorrencias } from './ocorrencias.js';
import { paginaPublica as alergenosDaPaginaPublica } from './alergenos.js';
import { registerManutencao } from './manutencao.js';
import { registerRotinas } from './rotinas.js';
import { localizacaoDaVisita } from './checkin.js';

export async function buildApp({env=process.env,logger,notifyImplementation,changePasswordImplementation,loginLimiterOptions={},fetchImplementation=globalThis.fetch,stripeClientImplementation,billingStoreImplementation,stripeReadinessImplementation,documentStoreImplementation,evidenceStoreImplementation,localMemberRoutes=false,backendImplementation,sharedDevicesImplementation,environmentValidator=validateEnvironment,globalRateLimitMax=120,loginRateLimitMax=5,passwordChangeRateLimitMax=10,snapshotConcurrency}={}){
environmentValidator(env);
const backend=backendImplementation??await postgresBackend(env);
const webOrigins=new Set((env.WEB_ORIGINS||'https://app.bopra.example').split(',').map(value=>value.trim()).filter(Boolean));
// Site público (landing): só o pedido de acesso aceita esta origem, sem cookie
// nem CORS (o Caddy do site repassa o caminho na mesma origem).
const siteOrigins=new Set((env.SITE_ORIGIN||'').split(',').map(value=>value.trim()).filter(Boolean));
for(const value of siteOrigins){
  let url;try{url=new URL(value);}catch{throw new Error('SITE_ORIGIN inválida.');}
  if(url.origin!==value||(env.NODE_ENV==='production'&&url.protocol!=='https:'))throw new Error('SITE_ORIGIN precisa ser uma origem exata, com HTTPS em produção.');
}
const contactEmail=(env.CONTATO_EMAIL||'').trim().toLowerCase();
const port=Number(env.API_PORT||8080);
const host=env.API_HOST||'0.0.0.0';
const secureCookies=env.COOKIE_SECURE!=='false';
const COOKIE_ACCESS='__Host-sf_access';
const COOKIE_REFRESH='__Host-sf_refresh';
const COOKIE_CSRF='__Host-sf_csrf';
const SESSION_MAX_AGE=60*60*24*30;
const recoveryUrl=new URL(env.PASSWORD_RECOVERY_URL||'https://app.bopra.example/');
if(!webOrigins.has(recoveryUrl.origin)||recoveryUrl.hash||recoveryUrl.search||recoveryUrl.username||recoveryUrl.password||
   (env.NODE_ENV==='production'&&recoveryUrl.protocol!=='https:'))throw new Error('PASSWORD_RECOVERY_URL precisa ser uma URL do portal autorizada, sem parâmetros.');
// Pedidos feitos pelo app levam o link para /redefinir-senha/: no celular com o
// Bopra instalado, o App Link abre o app; fora dele, a página repassa ao portal.
const appRecoveryUrl=new URL('/redefinir-senha/',recoveryUrl.origin);

if(!secureCookies&&env.NODE_ENV==='production')throw new Error('COOKIE_SECURE precisa ser true em produção.');
if(!Number.isInteger(port)||port<1||port>65535)throw new Error('API_PORT inválida.');

const client=backend.createClient;

const app=Fastify({
  bodyLimit:512*1024,
  ajv:{customOptions:{removeAdditional:false,coerceTypes:false}},
  logger:logger??{serializers:{req:request=>({method:request.method,url:request.url?.split('?')[0]?.replace(/(\/v1\/files\/ticket\/).*/, '$1[redacted]')?.replace(/(\/v1\/publico\/alergenos\/).*/, '$1[redacted]')?.replace(/(\/v1\/web\/convites\/)(?!aceitar).*/, '$1[redacted]'),remoteAddress:request.ip})},redact:['req.headers.authorization','req.headers.cookie','req.body.senha','req.body.renovacao','req.body.tokenHash','req.body.token','req.body.conteudo','req.body.segredo','req.body.pin','res.headers.set-cookie']},
  requestTimeout:30000,
  handlerTimeout:30000,
  trustProxy:env.TRUSTED_PROXIES?.split(',').map(value=>value.trim()).filter(Boolean)||false
});
app.addHook('onClose',async()=>backend.close?.());
registerOperationalMetrics(app,env);
const documentStore=documentStoreImplementation??postgresDocumentStore(env);
if(documentStore)app.addHook('onClose',async()=>documentStore.close?.());
const evidenceStore=evidenceStoreImplementation??postgresEvidenceStore(env);
if(evidenceStore)app.addHook('onClose',async()=>evidenceStore.close?.());
const stripeReadiness=env.STRIPE_SECRET_KEY?(stripeReadinessImplementation??postgresStripeReadiness(env)):null;
if(stripeReadiness)app.addHook('onClose',async()=>stripeReadiness.close?.());

app.addHook('onRequest',async(request,reply)=>{
  request.serviceSignal=bindRequestSignal(request,reply);
  reply.header('Cache-Control','no-store');
});
await app.register(cookie);
await app.register(helmet,{crossOriginResourcePolicy:{policy:'cross-origin'}});
await app.register(cors,{
  credentials:true,
  methods:['GET','POST','PATCH','OPTIONS'],
  allowedHeaders:['Content-Type','Authorization','X-CSRF-Token','X-Saniflow-Cliente','Idempotency-Key'],
  exposedHeaders:['X-Saniflow-File-Revision'],
  origin(origin,callback){
    if(!origin||webOrigins.has(origin))return callback(null,true);
    // Origem do site: sem cabeçalho CORS (a chamada é na mesma origem), sem recusa aqui.
    if(siteOrigins.has(origin))return callback(null,false);
    return callback(Object.assign(new Error('Origem não permitida.'),{statusCode:403}),false);
  }
});
await app.register(rateLimit,{global:true,max:globalRateLimitMax,timeWindow:'1 minute',errorResponseBuilder:()=>({statusCode:429,message:'Muitas requisições. Aguarde e tente novamente.'})});

const jsonObject={type:'object',additionalProperties:false};
// Proteção contra pico (relatório de 02/11, tarefa 3): no máximo N snapshots
// montados ao mesmo tempo por processo (SNAPSHOT_SIMULTANEOS, padrão 3). Cada
// um ocupa CPU e memória por centenas de milissegundos; o excedente recebe 503
// com Retry-After em vez de empilhar até estourar a memória.
const snapshotLimit=(()=>{const value=snapshotConcurrency??env.SNAPSHOT_SIMULTANEOS??3;const n=Number(value);
  if(!Number.isInteger(n)||n<1||n>64)throw new Error('SNAPSHOT_SIMULTANEOS inválido.');return n;})();
let snapshotsAtivos=0;
const busyError=(reply,message,codigo)=>{reply.header('Retry-After','2');return Object.assign(new Error(message),{statusCode:503,codigo,expor:true});};
async function withSnapshotSlot(reply,action){
  if(snapshotsAtivos>=snapshotLimit)throw busyError(reply,'O servidor está ocupado. Tente de novo em instantes.','SNAPSHOT_OCUPADO');
  snapshotsAtivos++;
  try{return await action();}finally{snapshotsAtivos--;}
}
const unavailableError=()=>Object.assign(new Error('Banco indisponível.'),{bancoIndisponivel:true,statusCode:503});
const validUnitZones=new Set();
function unitTimeZone(unit){
  const zone=unit.time_zone;
  if(typeof zone!=='string'||zone.length>100)throw Object.assign(new Error('Fuso da unidade indisponível.'),{statusCode:503});
  if(!validUnitZones.has(zone)){
    try{new Intl.DateTimeFormat('en-US',{timeZone:zone});}catch{throw Object.assign(new Error('Fuso da unidade indisponível.'),{statusCode:503});}
    validUnitZones.add(zone);
  }
  return zone;
}
const signInSchema={body:{...jsonObject,required:['email','senha'],properties:{email:emailSchema,senha:{type:'string',minLength:8,maxLength:128}}}};
// A1: por conta, contam só as falhas; o sucesso zera; espera progressiva de
// no máximo 1 minuto no lugar do bloqueio de 15 (account-limit.js).
// Com o PostgreSQL, as janelas ficam em auth.rate_limits e valem para todas as
// instâncias (tarefa 5); o simulador e os testes seguem na memória.
const limitStore=backend.limitStore||null;
const loginFailures=failureLimiter({...loginLimiterOptions,store:loginLimiterOptions.store??limitStore,scope:'login'});
const loginPreHandler=async(request,reply)=>loginFailures.check(request,reply);
const loginOnResponse=async request=>loginFailures.release(request);
// A4: a recuperação também tem limite por conta. Passado o limite, a resposta é
// a mesma 202 de sempre, sem carta nova: não revela se a conta existe.
const recoveryPerAccount=accountLimiter({max:3,store:limitStore,scope:'recuperacao'});
const accountLimited=async(limiter,request)=>{try{await limiter(request,{header(){}});return false;}catch(error){if(error.statusCode===429)return true;throw error;}};
const passwordChangeRequired=user=>user?.app_metadata?.trocaDeSenhaObrigatoria===true;
const passwordChangeError=()=>Object.assign(new Error('Troque a senha provisória antes de continuar.'),{statusCode:403,codigo:'TROCA_DE_SENHA_OBRIGATORIA'});
// Accept existing client refresh-token contracts; the backend validates token format.
const refreshSchema={body:{...jsonObject,required:['renovacao'],properties:{renovacao:{type:'string',minLength:12,maxLength:4096}}}};
const logoutSchema={body:{...jsonObject,properties:{renovacao:{anyOf:[{type:'string',minLength:1,maxLength:4096},{type:'null'}]}}}};

function authCookies(reply,session){
  const options={path:'/',secure:secureCookies,httpOnly:true,sameSite:'lax'};
  const accessAge=Math.max(1,Math.floor(Number(session.expires_in)||3600));
  reply.setCookie(COOKIE_ACCESS,session.access_token,{...options,maxAge:accessAge});
  reply.setCookie(COOKIE_REFRESH,session.refresh_token,{...options,maxAge:SESSION_MAX_AGE});
  return accessAge;
}
function csrfCookie(reply,value){
  reply.setCookie(COOKIE_CSRF,value,{path:'/',secure:secureCookies,httpOnly:false,sameSite:'strict',maxAge:SESSION_MAX_AGE});
}
function clearAuthCookies(reply){
  const options={path:'/',secure:secureCookies,sameSite:'lax'};
  reply.clearCookie(COOKIE_ACCESS,options);
  reply.clearCookie(COOKIE_REFRESH,options);
  reply.clearCookie(COOKIE_CSRF,{path:'/',secure:secureCookies,sameSite:'strict'});
}
function csrfToken(){return randomBytes(32).toString('base64url');}
function sameSecret(a,b){
  if(typeof a!=='string'||typeof b!=='string')return false;
  const left=Buffer.from(a),right=Buffer.from(b);
  return left.length===right.length&&timingSafeEqual(left,right);
}
function requireWebOrigin(request){
  const origin=request.headers.origin;
  if(typeof origin==='string'&&webOrigins.has(origin))return;
  // Browsers omit Origin on same-origin reads. Accept only their protected
  // Fetch Metadata plus an allowlisted Referer matching the original Host.
  // Mutations still require the explicit Origin and their CSRF token.
  if(origin===undefined&&['GET','HEAD'].includes(request.method)&&request.headers['sec-fetch-site']==='same-origin'){
    try{
      const referer=new URL(request.headers.referer);
      if(!referer.username&&!referer.password&&webOrigins.has(referer.origin)&&referer.host===request.headers.host)return;
    }catch{}
  }
  throw Object.assign(new Error('Origem não permitida.'),{statusCode:403});
}
function requireCsrf(request){
  if(!sameSecret(request.cookies[COOKIE_CSRF],request.headers['x-csrf-token'])){
    throw Object.assign(new Error('Requisição web recusada.'),{statusCode:403});
  }
}
function profileName(profile,user){return String(profile?.nome||profile?.name||profile?.full_name||profile?.display_name||user?.email||'Usuário Bopra');}
function profileRole(profile,membership){return String(membership?.perfil||membership?.role||profile?.perfil||profile?.role||'CLIENTE');}
function profileRegistration(profile){return profile?.registro_profissional||profile?.professional_registration||profile?.registration_number||profile?.crn||null;}
function orgIdFor(membership){return membership?.organizacao_id||membership?.organization_id||membership?.org_id||null;}
function orgNameFor(organization){return String(organization?.nome||organization?.name||organization?.legal_name||'Bopra');}

async function accountFor(supabase,user,{comRoteiros=false}={}){
  // Uma consulta determina perfil e tenant no mesmo snapshot do banco. O
  // snapshot do aplicativo pede os modelos de visita na mesma ida ao banco;
  // banco ainda sem a RPC combinada cai na consulta de sempre.
  let {data,error}=await supabase.rpc(comRoteiros?'account_context_roteiros':'account_context');
  if(comRoteiros&&error&&['PGRST202','42883'].includes(error.code)){
    comRoteiros=false;
    ({data,error}=await supabase.rpc('account_context'));
  }
  if(error)throw Object.assign(new Error(error.code==='28000'?'Sessão inválida ou expirada.':'Não foi possível carregar o perfil autenticado.'),{statusCode:error.code==='28000'?401:503});
  const account=Array.isArray(data)?data[0]:data;
  if(!account||account.id!==user.id||!account.organizacao?.id||!['responsavelTecnica','nutricionista','equipeCozinha','cliente'].includes(account.perfil))throw Object.assign(new Error('Acesso não habilitado para esta conta.'),{statusCode:403});
  // País e idioma (api/src/paises.js): o banco sem a migração de 01/11/2026
  // não devolve os campos, e a conta segue no Brasil, em português.
  const regiao=regiaoDaConta({pais:account.organizacao.pais,idiomaDaEmpresa:account.organizacao.idioma,idiomaDaPessoa:account.idioma});
  const conta={id:user.id,nome:account.nome,email:user.email||'',perfil:account.perfil,
    registroProfissional:account.registroProfissional??null,organizacao:{id:account.organizacao.id,nome:account.organizacao.nome,pais:regiao.pais},
    idioma:regiao.idioma,regiao};
  if(passwordChangeRequired(user))conta.trocaDeSenhaObrigatoria=true;
  if(comRoteiros&&Array.isArray(account.roteiros))Object.defineProperty(conta,'roteiros',{value:account.roteiros,enumerable:false});
  return conta;
}

async function requireBearer(request,{allowPendingPassword=false}={}){
  const header=request.headers.authorization||'';
  const match=header.match(/^Bearer ([A-Za-z0-9._~-]{20,8192})$/);
  if(!match)throw Object.assign(new Error('Autenticação necessária.'),{statusCode:401});
  const token=match[1];
  const supabase=client({Authorization:`Bearer ${token}`},request.serviceSignal);
  const {data,error}=await supabase.auth.getUser(token);
  if(error?.code==='BANCO_INDISPONIVEL')throw unavailableError();
  if(error||!data?.user)throw Object.assign(new Error('Sessão inválida ou expirada.'),{statusCode:401});
  if(!allowPendingPassword&&passwordChangeRequired(data.user))throw passwordChangeError();
  return {supabase,user:data.user,token,sessionId:data.sessionId};
}

async function requireWebSession(request,reply,{allowPendingPassword=false}={}){
  const access=request.cookies[COOKIE_ACCESS];
  const refresh=request.cookies[COOKIE_REFRESH];
  if(!access||!refresh){clearAuthCookies(reply);throw Object.assign(new Error('Sessão encerrada.'),{statusCode:401});}
  const supabase=client({},request.serviceSignal);
  const {data,error}=await supabase.auth.setSession({access_token:access,refresh_token:refresh});
  // Banco fora do ar não encerra a sessão: o cookie fica e o portal tenta de novo.
  if(error?.code==='BANCO_INDISPONIVEL')throw unavailableError();
  if(error||!data?.session){clearAuthCookies(reply);throw Object.assign(new Error('Sessão encerrada.'),{statusCode:401});}
  const session=data.session;
  const {data:verified,error:verifyError}=await supabase.auth.getUser(session.access_token);
  if(verifyError?.code==='BANCO_INDISPONIVEL')throw unavailableError();
  if(verifyError||!verified?.user){clearAuthCookies(reply);throw Object.assign(new Error('Sessão encerrada.'),{statusCode:401});}
  authCookies(reply,session);
  if(!allowPendingPassword&&passwordChangeRequired(verified.user))throw passwordChangeError();
  const account=await accountFor(supabase,verified.user);
  return {supabase,user:verified.user,session,account,sessionId:verified.sessionId||session.session_id};
}

function mobileSessionBody(session,account){
  const roles={responsavelTecnica:'RESPONSAVEL_TECNICA',nutricionista:'NUTRICIONISTA',equipeCozinha:'EQUIPE_COZINHA',cliente:'CLIENTE'};
  return {
    token:session.access_token,
    expiraEmMillis:(Number(session.expires_at)||Math.floor(Date.now()/1000)+(Number(session.expires_in)||3600))*1000,
    profissionalId:account.id,
    nome:account.nome,
    registroProfissional:account.registroProfissional,
    perfil:roles[account.perfil]||'CLIENTE',
    idioma:account.idioma,pais:account.regiao.pais,servicos:account.regiao.servicos,
    renovacao:session.refresh_token,
    // A3: com senha provisória, as rotas de dados respondem 403
    // TROCA_DE_SENHA_OBRIGATORIA até POST /v1/acesso/trocar-senha.
    trocaDeSenhaObrigatoria:account.trocaDeSenhaObrigatoria===true
  };
}
function sanitizeChanges(value,user){
  if(!Array.isArray(value)||value.length>50)throw Object.assign(new Error('O lote excede o limite permitido.'),{statusCode:413});
  return value.map(item=>{
    const timestamp=item?.criadaEmMillis;
    const version=item?.versaoBase;
    const allowed=['id','entidade','registroId','tipo','corpo','criadaEmMillis','autorId','versaoBase'];
    if(!item||typeof item!=='object'||Array.isArray(item)||typeof item.id!=='string'||item.id.length>128||typeof item.entidade!=='string'||item.entidade.length>80||typeof item.registroId!=='string'||item.registroId.length>128||typeof item.tipo!=='string'||item.tipo.length>80||typeof item.corpo!=='string'||Buffer.byteLength(item.corpo,'utf8')>256*1024||!Number.isSafeInteger(timestamp)||timestamp<0||(version!==undefined&&version!==null&&(!Number.isSafeInteger(version)||version<0))||Object.keys(item).some(key=>!allowed.includes(key)))throw Object.assign(new Error('Uma alteração está fora do contrato.'),{statusCode:400});
    return {id:item.id,entidade:item.entidade,registroId:item.registroId,tipo:item.tipo,corpo:item.corpo,criadaEmMillis:timestamp,autorId:user.id,...(version===undefined?{}:{versaoBase:version})};
  });
}
function sanitizeAudit(value,user,account){
  if(!Array.isArray(value)||value.length>100)throw Object.assign(new Error('O lote de auditoria excede o limite permitido.'),{statusCode:413});
  return value.map(item=>{
    const allowed=['id','unidadeId','entidade','registroId','acao','descricao','autorId','autorNome','latitude','longitude','valorAnterior','valorNovo','corrigeEvento','registradoEmMillis'];
    const timestamp=item?.registradoEmMillis;
    if(!item||typeof item!=='object'||Array.isArray(item)||typeof item.id!=='string'||typeof item.registroId!=='string'||typeof item.entidade!=='string'||typeof item.acao!=='string'||typeof item.descricao!=='string'||Buffer.byteLength(item.descricao,'utf8')>2000||!Number.isSafeInteger(timestamp)||timestamp<0||Object.keys(item).some(key=>!allowed.includes(key))||['unidadeId','corrigeEvento','autorId','autorNome'].some(key=>item[key]!=null&&typeof item[key]!=='string')||['valorAnterior','valorNovo'].some(key=>item[key]!=null&&(typeof item[key]!=='string'||Buffer.byteLength(item[key],'utf8')>10000))||['latitude','longitude'].some(key=>item[key]!=null&&typeof item[key]!=='number'))throw Object.assign(new Error('Um evento está fora do contrato.'),{statusCode:400});
    return {id:item.id,unidadeId:item.unidadeId??null,entidade:item.entidade,registroId:item.registroId,acao:item.acao,descricao:item.descricao,autorId:user.id,autorNome:account.nome,latitude:item.latitude??null,longitude:item.longitude??null,valorAnterior:item.valorAnterior??null,valorNovo:item.valorNovo??null,corrigeEvento:item.corrigeEvento??null,registradoEmMillis:timestamp};
  });
}

// Texto da RT guardado com o Manual e os POPs validados (site/portal/boas-praticas.js): só campos de texto.
function documentComplements(value){
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const entries=Object.entries(value).filter(([key,text])=>/^[A-Za-z0-9_]{1,40}$/.test(key)&&typeof text==='string'&&text.length<=2000).slice(0,40);
  return entries.length?Object.fromEntries(entries):null;
}
function portalRecords(snapshot,entity){
  const list=snapshot?.registros?.[entity];
  return Array.isArray(list)?list.map(row=>({
    id:row.id,
    unitId:row.unidadeId,
    version:Number(row.versao)||1,
    updatedAt:row.atualizadoEm,
    timeZone:entity==='lote'?row.timeZone:undefined,
    body:row.corpo&&typeof row.corpo==='object'?row.corpo:{}
  })):[];
}
// Um formatador para o fuso do portal, criado uma vez (criar a cada linha dominava o snapshot).
const DIA_SP=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'});
const HORA_SP=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',hour12:false});
function localDate(value){
  if(value==null||value==='')return '';
  if(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}/.test(value))return value.slice(0,10);
  const numeric=typeof value==='number'||/^\d+$/.test(String(value))?Number(value):Date.parse(String(value));
  const date=new Date(numeric);
  return Number.isFinite(date.getTime())?DIA_SP.format(date):'';
}
function localTime(value){
  if(value==null||value==='')return '—';
  const numeric=typeof value==='number'||/^\d+$/.test(String(value))?Number(value):Date.parse(String(value));
  const date=new Date(numeric);
  return Number.isFinite(date.getTime())?HORA_SP.format(date):'—';
}
function roleLabel(value){return ({responsavelTecnica:'Responsável técnica',nutricionista:'Nutricionista',equipeCozinha:'Equipe da cozinha',cliente:'Cliente'})[value]||'Cliente';}
function portalStatus(value){
  const normalized=String(value||'').toUpperCase();
  if(['ENCERRADA','SINCRONIZADA','CONCLUIDA','CONCLUÍDA'].includes(normalized))return 'Concluído';
  if(['EM_ANDAMENTO','EM ANDAMENTO'].includes(normalized))return 'Em andamento';
  if(['ABERTA','PENDENTE','RASCUNHO'].includes(normalized))return 'Pendente';
  return value||'Sem informação';
}

// Modelos de visita da organização mais o modelo do sistema (RDC 216), no formato
// do snapshot: {id, versao (versão do registro no servidor), atualizadoEm, corpo}.
// O corpo segue docs/contrato-modelos-de-visita.md; o do sistema sai de roteiros.js.
const SYSTEM_MODEL_UPDATED_AT='2026-10-30T00:00:00.000Z';
async function visitTemplatesFor(supabase,organizationId,log,carregados){
  let rows=carregados;
  if(!Array.isArray(rows)){
    const {data,error}=await supabase.rpc('visit_templates_json',{p_organization_id:organizationId});
    if(error){log?.error({code:error.code},'Falha ao carregar os modelos de visita');throw Object.assign(new Error('Os modelos de visita não estão disponíveis.'),{statusCode:503});}
    rows=Array.isArray(data)?data:[];
  }
  return [{id:ROTEIRO_RDC216_ID,versao:1,atualizadoEm:SYSTEM_MODEL_UPDATED_AT,corpo:roteiroDoSistema()},
    ...rows.filter(row=>row&&typeof row.id==='string'&&row.corpo&&typeof row.corpo==='object')
      .map(row=>({id:row.id,versao:Number(row.versao)||1,atualizadoEm:row.atualizadoEm||null,corpo:{...row.corpo,id:row.id}}))];
}

async function projectPortalData(supabase,account,snapshot,templates=[],{recorte=false,janela=null}={}){
  const organizationId=account.organizacao?.id;
  if(!organizationId)throw Object.assign(new Error('Esta conta não tem uma organização ativa.'),{statusCode:403});
  const manager=['responsavelTecnica','nutricionista'].includes(account.perfil);
  let ownUnitIds=[];
  let ownGrants=[];
  if(!manager){
    const {data:grants,error:ownGrantError}=await supabase.from('unit_memberships').select('unit_id,modules')
      .eq('organization_id',organizationId).eq('user_id',account.id).eq('active',true);
    if(ownGrantError)throw new Error('Não foi possível carregar as unidades autorizadas.');
    ownGrants=grants||[];
    ownUnitIds=[...new Set((ownGrants||[]).map(row=>row.unit_id))];
  }
  let unitsQuery=supabase.from('units').select('id,name,segment,cnpj,municipality,state_code,local_responsible,time_zone,active,version')
    .eq('organization_id',organizationId).eq('active',true).order('name');
  if(!manager&&ownUnitIds.length)unitsQuery=unitsQuery.in('id',ownUnitIds);
  const [{data:unitRows,error:unitError},{data:memberships,error:membershipError}]=await Promise.all([
    manager||ownUnitIds.length?unitsQuery:Promise.resolve({data:[],error:null}),
    supabase.from('organization_memberships').select('user_id,role,status').eq('organization_id',organizationId).eq('status','active')
  ]);
  if(unitError||membershipError)throw new Error('Não foi possível carregar as unidades e acessos.');
  const ids=[...new Set((memberships||[]).map(row=>row.user_id))];
  const [{data:profiles,error:profileError},{data:unitAccess,error:unitAccessError}]=await Promise.all([
    ids.length?supabase.from('profiles').select('id,display_name,professional_registration').in('id',ids):Promise.resolve({data:[],error:null}),
    ids.length?supabase.from('unit_memberships').select('user_id,unit_id,modules,active,version').eq('organization_id',organizationId).in('user_id',ids):Promise.resolve({data:[],error:null})
  ]);
  if(profileError||unitAccessError)throw new Error('Não foi possível carregar a equipe da organização.');

  const unitsById=new Map((unitRows||[]).map(unit=>[unit.id,unit]));
  const profilesById=new Map((profiles||[]).map(profile=>[profile.id,profile]));
  const grantsByUser=new Map();
  for(const grant of (unitAccess||[]).filter(item=>item.active)){
    if(!grantsByUser.has(grant.user_id))grantsByUser.set(grant.user_id,[]);
    grantsByUser.get(grant.user_id).push(grant);
  }
  const personName=id=>profilesById.get(id)?.display_name||'Profissional';
  const unitName=id=>unitsById.get(id)?.name||'Unidade sem acesso';
  const writableModules=['etiquetagem','validades','visitas','temperaturas','documentos','equipe','fichas','rotulagem','agenda'];
  const writeUnitsByModule=Object.fromEntries(writableModules.map(module=>[module,manager
    ?(unitRows||[]).map(unit=>unit.id)
    :account.perfil==='equipeCozinha'?[...new Set(ownGrants.filter(grant=>(grant.modules||[]).includes(module)).map(grant=>grant.unit_id))]:[]]));
  const canWriteModule=module=>(writeUnitsByModule[module]||[]).length>0;
  const canWriteVisitsInUnit=unitId=>(writeUnitsByModule.visitas||[]).includes(unitId);
  const canWriteVisits=canWriteModule('visitas');
  const writeModules=Object.fromEntries(writableModules.map(module=>[module,canWriteModule(module)]));
  // Ocorrências (G8): quem tem a unidade registra, sem módulo na liberação; o cliente só lê.
  writeUnitsByModule.ocorrencias=manager?(unitRows||[]).map(unit=>unit.id):account.perfil==='equipeCozinha'?ownUnitIds:[];
  writeModules.ocorrencias=writeUnitsByModule.ocorrencias.length>0;
  // B3: o que cada perfil lê, por módulo, para o menu do portal. Gestão: todas
  // as unidades; os demais (inclusive o cliente): a liberação da unidade, com os
  // mesmos atalhos de leitura do banco (etiquetagem lê validades; rotulagem lê
  // fichas) e ocorrências em toda unidade liberada.
  const readsModule=(granted,module)=>granted.includes(module)||module==='validades'&&granted.includes('etiquetagem')||module==='fichas'&&granted.includes('rotulagem');
  const readUnitsByModule=Object.fromEntries([...writableModules,'ocorrencias'].map(module=>[module,manager
    ?(unitRows||[]).map(unit=>unit.id)
    :(module==='ocorrencias'?[...ownUnitIds]:[...new Set(ownGrants.filter(grant=>readsModule(grant.modules||[],module)).map(grant=>grant.unit_id))]).filter(id=>unitsById.has(id))]));
  const visits=portalRecords(snapshot,'visita').filter(row=>unitsById.has(row.unitId));
  const answers=portalRecords(snapshot,'resposta_de_visita');
  const visitsById=new Map(visits.map(row=>[row.id,row]));
  const answersByVisit=new Map();
  // Título e bloco vêm do modelo da própria visita (e dos itens extras dela),
  // não de uma lista fixa: cada versão de modelo tem id próprio.
  const templatesById=new Map(templates.map(template=>[template.id,template.corpo]));
  const visitItem=(visit,itemId)=>findItem(visit?.body?.itensExtras,itemId)||findItem(templatesById.get(String(visit?.body?.roteiroId||''))?.itens,itemId);
  // G1/G2: nota com peso, item crítico e sub-itens, só para modelos que usam algum
  // deles (os demais seguem com a nota gravada pelo app, sem mudança).
  const visitNote=row=>{
    const itens=templatesById.get(String(row.body?.roteiroId||''))?.itens;
    if(!Array.isArray(itens)||!itens.some(item=>item?.critico===true||Number.isInteger(item?.peso)&&item.peso!==1||Array.isArray(item?.condicoes)&&item.condicoes.length))return null;
    const respostas={};
    for(const answer of answersByVisit.get(row.id)||[]){const item=findItem(itens,answer.itemId);if(item&&answer.responseCode)respostas[item.id]=answer.responseCode;}
    const nota=notaDaVisita(itens,respostas),avaliacao=avaliarCondicoes(itens,respostas);
    return {percentual:nota.percentual,faixa:nota.faixa,ponderado:nota.ponderado,criticos:nota.itensCriticosReprovados.map(item=>item.titulo),ocultos:avaliacao.ocultos,exigencias:avaliacao.exigencias};
  };
  for(const row of answers){
    const visitId=String(row.body?.visitaId||'');
    const visit=visitsById.get(visitId);
    if(!visit||!unitsById.has(visit.unitId)||row.unitId!==visit.unitId)continue;
    const itemId=String(row.body?.itemId||'');
    const item=visitItem(visit,itemId);
    const code=String(row.body?.resposta||'').toUpperCase();
    const response=({CONFORME:'Conforme',NAO_CONFORME:'Não conforme',NAO_SE_APLICA:'Não se aplica',REGISTRADO:'Registrado'})[code]||'Sem resposta';
    const attachments=Array.isArray(row.body?.anexos)?row.body.anexos:[];
    const answer={itemId,itemTitle:item?.titulo||itemId||'Item sem identificação',section:item?.bloco||'Item do roteiro',itemType:item?.tipo||'conformidade',
      extra:Boolean(findItem(visit.body?.itensExtras,itemId)),order:Number(item?.ordem)||null,response,responseCode:code||null,
      value:typeof row.body?.valor==='string'?row.body.valor:null,comment:typeof row.body?.comentario==='string'?row.body.comentario:'',attachmentCount:attachments.length,respondedAt:Number.isFinite(Number(row.body?.respondidoEmMillis))?Number(row.body.respondidoEmMillis):null,_version:row.version};
    if(!answersByVisit.has(visitId))answersByVisit.set(visitId,[]);
    answersByVisit.get(visitId).push(answer);
  }
  for(const items of answersByVisit.values())items.sort((a,b)=>Number(a.extra)-Number(b.extra)||(a.order??Infinity)-(b.order??Infinity)||String(a.itemId).localeCompare(String(b.itemId),'pt-BR',{numeric:true}));
  const issues=portalRecords(snapshot,'nao_conformidade').filter(row=>unitsById.has(row.unitId));
  const lots=portalRecords(snapshot,'lote').filter(row=>unitsById.has(row.unitId));
  const equipmentRows=portalRecords(snapshot,'equipamento').filter(row=>unitsById.has(row.unitId)).map(row=>({
    id:row.id,name:row.body.nome||'Equipamento',unitId:row.unitId,unit:unitName(row.unitId),
    minimum:row.body.minimo==null?null:Number(row.body.minimo),maximum:row.body.maximo==null?null:Number(row.body.maximo),
    shifts:Array.isArray(row.body.turnos)?row.body.turnos:[],active:row.body.ativo!==false,_version:row.version
  }));
  const equipment=new Map(equipmentRows.map(row=>[row.id,row.name]));
  // Nota do dia e tendência de 30 dias por unidade (nota-do-dia.js, item 3).
  const byUnit=(entity)=>{const map=new Map();for(const row of portalRecords(snapshot,entity)){if(!map.has(row.unitId))map.set(row.unitId,[]);map.get(row.unitId).push(row);}return map;};
  const dailyInputs={equipamentos:byUnit('equipamento'),medicoes:byUnit('medicao'),lotes:byUnit('lote'),naoConformidades:byUnit('nao_conformidade')};
  const dailyFor=unit=>{const t=tendencia({agoraMs:Date.now(),fuso:unitTimeZone(unit),
    equipamentos:dailyInputs.equipamentos.get(unit.id)||[],medicoes:dailyInputs.medicoes.get(unit.id)||[],lotes:dailyInputs.lotes.get(unit.id)||[],naoConformidades:dailyInputs.naoConformidades.get(unit.id)||[]});
    return {valor:t.hoje.valor,semaforo:t.hoje.semaforo,pior:t.hoje.pior,variacao:t.variacao,serie:t.serie.map(p=>p.valor)};};
  const units=(unitRows||[]).map(unit=>{
    const unitVisits=visits.filter(row=>row.unitId===unit.id);
    const unitIssues=issues.filter(row=>row.unitId===unit.id&&!['true',true].includes(row.body.fechada));
    const scores=unitVisits.filter(row=>portalStatus(row.body.situacao)==='Concluído'&&row.body.score!=null).map(row=>Number(row.body.score)).filter(Number.isFinite);
    const recent=[...visits,...issues,...lots,...portalRecords(snapshot,'medicao'),...portalRecords(snapshot,'documento')]
      .filter(row=>row.unitId===unit.id).sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];
    const location=[unit.municipality,unit.state_code].filter(Boolean).join(' · ')||'Localização não informada';
    return {id:unit.id,name:unit.name,segment:unit.segment,cnpj:unit.cnpj||'',municipality:unit.municipality||'',stateCode:unit.state_code||'',localResponsible:unit.local_responsible||'',timeZone:unitTimeZone(unit),_version:unit.version,city:location,status:unitIssues.length?'Atenção':'Sem classificação',score:scores.length?Math.round(scores.reduce((sum,value)=>sum+value,0)/scores.length):null,last:recent?`${localDate(recent.updatedAt)} · ${localTime(recent.updatedAt)}`:'Sem registros',routines:`${unitVisits.filter(row=>portalStatus(row.body.situacao)==='Concluído').length} / ${unitVisits.length}`,issues:unitIssues.length,daily:dailyFor(unit)};
  });
  const routineRows=visits.map(row=>({time:localTime(row.body.iniciadaEmMillis),name:row.body.nomeDoRoteiro||templatesById.get(String(row.body.roteiroId||''))?.nome||`Visita · ${(row.body.roteiroId||'').slice(0,8)}`,unit:unitName(row.unitId),person:personName(row.body.donoId),done:answersByVisit.get(row.id)?.length||0,total:null,score:row.body.score==null?null:Number(row.body.score),status:portalStatus(row.body.situacao),answers:answersByVisit.get(row.id)||[],_canEditResponses:canWriteVisitsInUnit(row.unitId),_date:localDate(row.body.iniciadaEmMillis),_unitId:row.unitId,_recordId:row.id,_version:row.version,_roteiroId:row.body.roteiroId||'',
    _roteiroVersao:Number.isInteger(row.body.roteiroVersao)?row.body.roteiroVersao:(templatesById.get(String(row.body.roteiroId||''))?.versao??null),
    _itensExtras:Array.isArray(row.body.itensExtras)?row.body.itensExtras:[],_dono:row.body.donoId===account.id,_closed:Boolean(row.body.encerradaEmMillis),_nota:visitNote(row),
    // Check-in e check-out com localização (G7): frase e link do mapa prontos, no fuso da unidade.
    _localizacao:localizacaoDaVisita(row.body,unitsById.has(row.unitId)?unitTimeZone(unitsById.get(row.unitId)):'America/Sao_Paulo'),
    // Snapshot com janela: visita encerrada fora dela vem sem respostas (GET /v1/portal/registros?entidade=resposta_de_visita&visita=).
    ...(janela&&row.body.encerradaEmMillis&&Date.parse(row.updatedAt)<Date.parse(janela)?{_respostasForaDaJanela:true}:{})}));
  const issueRows=issues.map(row=>{
    const closed=['true',true].includes(row.body.fechada)||Boolean(row.body.fechadaEmMillis);
    const actionStatus=String(row.body.situacaoAcao||'').toUpperCase();
    const actionStatuses={PENDENTE:'Pendente',EM_ANDAMENTO:'Em andamento',EM_VERIFICACAO:'Em verificação',CONCLUIDA:'Concluída'};
    const status=actionStatuses[actionStatus]||(closed?'Concluída':'Pendente');
    return {id:row.id,title:row.body.descricao||'Não conformidade registrada',unit:unitName(row.unitId),section:row.body.secao||(row.body.itemId?'Item de roteiro':'Visita'),person:row.body.responsavel||personName(row.body.autorId),date:localDate(row.body.abertaEmMillis||row.updatedAt),status,severity:({ALTA:'Alta',MEDIA:'Média',BAIXA:'Baixa'})[row.body.gravidade]||'Sem classificação',due:row.body.prazoIso||'',source:`NC #${row.id}`,_unitId:row.unitId,_recordId:row.id,_version:row.version,_visitId:row.body.visitaId||'',_itemId:row.body.itemId||'',_actionStatus:actionStatus||(closed?'CONCLUIDA':'PENDENTE'),_actionText:row.body.acaoCorretiva||'',_execution:row.body.execucaoDescricao||'',_executionAt:row.body.execucaoEmMillis||null,_efficacy:row.body.resultadoEficacia||'',_verification:row.body.verificacaoDescricao||'',_verificationAt:row.body.verificacaoEmMillis||null,_porQue:row.body.porQue||'',_onde:row.body.onde||'',_como:row.body.como||'',_custoCentavos:Number.isInteger(row.body.custoEstimadoCentavos)?row.body.custoEstimadoCentavos:null};
  });
  const lotRows=lots.map(row=>{
    const dates=projectLotDates(row.body,row.timeZone);
    return {id:row.body.codigo||row.id,product:row.body.nomeDoProduto||'Produto',unit:unitName(row.unitId),...dates,owner:row.body.autorNome||'—',_unitId:row.unitId,_recordId:row.id,_version:row.version,_produtoId:row.body.produtoId||'',_quantidade:row.body.quantidade==null?null:Number(row.body.quantidade),
      // Etiqueta em PDF e recolhimento (itens 14 e 15): o que a etiqueta imprime e o motivo da baixa.
      _conservacao:row.body.conservacao||null,_manipuladoEmIso:row.body.manipuladoEmIso||null,_venceEmIso:row.body.venceEmIso||null,
      _autorRegistro:row.body.autorRegistro||null,_etiquetas:Number.isInteger(row.body.etiquetasImpressas)?row.body.etiquetasImpressas:0,_baixaMotivo:row.body.baixaMotivo||null,
      // Descongelamento: o lote nasce de um congelado e a etiqueta diz quando ele foi congelado.
      _unidadeDeMedida:typeof row.body.unidadeDeMedida==='string'?row.body.unidadeDeMedida:null,_loteDeOrigemId:row.body.loteDeOrigemId||null,_congeladoEmIso:row.body.congeladoEmIso||null};
  });
  // Revisão da ação corretiva pela gestão (item 10): fica fora da medição, que é imutável.
  const {data:reviewList}=await supabase.rpc('corrective_action_reviews',{p_organization_id:organizationId});
  const reviews=new Map((Array.isArray(reviewList)?reviewList:[]).map(r=>[r.registroId,r]));
  const reviewFor=row=>{const r=reviews.get(row.id);const waiting=typeof row.body.acaoCorretiva==='string'&&row.body.acaoCorretiva.trim()&&row.body.dentroDaFaixa===false;
    return {decision:r?r.decisao:(waiting?'AGUARDANDO':null),decisionBy:r?.decididoPorNome||'',decisionAt:r?.decididoEmMillis||null,decisionReason:r?.motivo||'',_reviewVersion:r?.versao||0};};
  const temperatureRows=portalRecords(snapshot,'medicao').filter(row=>unitsById.has(row.unitId)).map(row=>({date:localDate(row.body.emMillis),correction:row.body.acaoCorretiva||'',correctionAt:row.body.acaoCorretivaEmMillis||null,correctionBy:row.body.acaoAutorNome||'',...reviewFor(row),minimum:row.body.minimo??null,maximum:row.body.maximo??null,time:localTime(row.body.emMillis),equipment:row.body.nomeDoEquipamento||equipment.get(row.body.equipamentoId)||'Equipamento',unit:unitName(row.unitId),value:row.body.leitura==null?null:Number(row.body.leitura),person:row.body.autorNome||personName(row.body.autorId),status:typeof row.body.dentroDaFaixa==='boolean'?(row.body.dentroDaFaixa?'Dentro da faixa':'Acompanhar'):'Sem avaliação',_unitId:row.unitId,_recordId:row.id,_version:row.version,_equipmentId:row.body.equipamentoId||''}));
  const documentRows=portalRecords(snapshot,'documento').filter(row=>unitsById.has(row.unitId)).map(row=>({name:row.body.titulo||'Documento',kind:row.body.tipo||'Documento',unit:unitName(row.unitId),version:`v. ${row.body.versao||'—'}`,validity:row.body.venceEmIso?(row.body.venceEmIso<localDate(Date.now())?'Vencido':'Vigente'):'Sem vencimento',review:localDate(row.body.venceEmIso),_unitId:row.unitId,_recordId:row.id,_version:row.version,documentVersion:Number(row.body.versao)||1,issued:row.body.emitidoEmIso||'',replaces:row.body.substituiVersao||null,hasFile:Boolean(row.body.arquivoCaminho),fileName:row.body.arquivoNome||'Documento.pdf',complements:documentComplements(row.body.complementos)}));
  const supersededDocuments=new Set(documentRows.map(document=>document.replaces).filter(Boolean));
  const documentToday=localDate(Date.now());
  for(const document of documentRows){
    if(supersededDocuments.has(document._recordId)){document.validity='Versão anterior';continue;}
    if(document.review){
      const days=Math.round((new Date(`${document.review}T12:00:00Z`)-new Date(`${documentToday}T12:00:00Z`))/86400000);
      if(days===0)document.validity='Renovar hoje';
      else if(days>0&&days<=30)document.validity=`Renovar em ${days} dias`;
    }
  }
  const appointmentTypes={VISITA_TECNICA:'Visita técnica',REINSPECAO:'Reinspeção',TREINAMENTO:'Treinamento',IMPLANTACAO:'Implantação'};
  const appointmentRows=portalRecords(snapshot,'compromisso').filter(row=>unitsById.has(row.unitId)).map(row=>{const type=appointmentTypes[row.body.tipo]||row.body.tipo||'Visita técnica';return {id:row.id,date:localDate(row.body.quando),time:String(row.body.quando||'').slice(11,16)||'—',title:row.body.observacao||type,unit:unitName(row.unitId),person:personName(row.body.profissionalId),type,status:({AGENDADA:'Agendada',CONFIRMADA:'Confirmada',CONCLUIDA:'Concluída',CANCELADA:'Cancelada'})[row.body.situacao]||'Sem situação',_status:row.body.situacao,_type:row.body.tipo,_personId:row.body.profissionalId,duration:Number(row.body.duracaoEmMinutos)||90,_unitId:row.unitId,_recordId:row.id,_version:row.version};});
  const canSeeCosts=['responsavelTecnica','nutricionista'].includes(account.perfil);
  const disposalReasons={CONSUMO:'Consumo',TRANSFERENCIA:'Transferência para outra unidade',DESCARTE_VENCIMENTO:'Descarte por vencimento',DESCARTE_AVARIA:'Descarte por avaria',DESCARTE_TEMPERATURA:'Descarte por desvio de temperatura',DEVOLUCAO:'Devolução ao fornecedor',RECOLHIMENTO:'Recolhimento (recall)'};
  const disposalRows=lots.filter(row=>row.body.baixaMotivo).map(row=>({
    id:row.id,lot:row.body.codigo||row.id,product:row.body.nomeDoProduto||'Produto',unit:unitName(row.unitId),
    reason:disposalReasons[row.body.baixaMotivo]||'Motivo não reconhecido',reasonCode:row.body.baixaMotivo,
    isLoss:['DESCARTE_VENCIMENTO','DESCARTE_AVARIA','DESCARTE_TEMPERATURA','RECOLHIMENTO'].includes(row.body.baixaMotivo),
    quantity:row.body.baixaQuantidade==null?null:Number(row.body.baixaQuantidade),measure:row.body.unidadeDeMedida||'',
    notes:row.body.baixaObservacao||'',person:row.body.baixaAutorNome||'Autoria não informada',
    date:localDate(row.body.baixaEmMillis),
    cost:canSeeCosts&&row.body.baixaCustoEstimado!=null&&Number.isFinite(Number(row.body.baixaCustoEstimado))?Number(row.body.baixaCustoEstimado)/100:null,
    _unitId:row.unitId,...(recorte?{_recordId:row.id}:{})
  })).sort((a,b)=>b.date.localeCompare(a.date));
  const measureUnits={GRAMA:{family:'mass',factor:1},QUILO:{family:'mass',factor:1000},MILILITRO:{family:'volume',factor:1},LITRO:{family:'volume',factor:1000},UNIDADE:{family:'count',factor:1}};
  const insumoRows=portalRecords(snapshot,'insumo').filter(row=>unitsById.has(row.unitId)).map(row=>({
    id:row.id,name:row.body.nome||'Insumo',unit:unitName(row.unitId),unitId:row.unitId,
    cost:canSeeCosts&&Number.isFinite(Number(row.body.precoCentavos))?Number(row.body.precoCentavos)/100:null,
    purchaseQuantity:Number(row.body.precoPorQuantidade)||null,purchaseUnit:row.body.precoPorUnidade||'',
    density:Number(row.body.densidade)||1,allergens:Array.isArray(row.body.alergenicos)?row.body.alergenicos:[],
    mayContain:Array.isArray(row.body.podeConter)?row.body.podeConter:[],source:row.body.origemDaComposicao||'ESTIMADA',
    reference:row.body.referenciaDaComposicao||'',transgenic:row.body.transgenico===true,composition:row.body.composicaoPor100||{},archived:row.body.arquivado===true,
    _unitId:row.unitId,_recordId:row.id,_version:row.version
  }));
  const insumosById=new Map(insumoRows.map(row=>[row.id,row]));
  const recipeRows=portalRecords(snapshot,'ficha_tecnica').filter(row=>unitsById.has(row.unitId));
  const measureInPurchaseUnit=(quantity,unit,purchaseUnit,density)=>{
    const from=measureUnits[unit],to=measureUnits[purchaseUnit];
    if(!from||!to||!Number.isFinite(quantity)||quantity<0||!Number.isFinite(density)||density<=0)return null;
    let base=quantity*from.factor;
    if(from.family!==to.family){
      if(from.family==='count'||to.family==='count')return null;
      base=from.family==='volume'?base*density:base/density;
    }
    return base/to.factor;
  };
  const summarizeRecipe=ficha=>{
    const ingredients=Array.isArray(ficha.body.ingredientes)?ficha.body.ingredientes:[];
    const resolved=ingredients.map(ingredient=>{
      const insumo=insumosById.get(ingredient.insumoId);
      return {name:ingredient.nome||insumo?.name||'Ingrediente',quantity:Number(ingredient.quantidade),measure:ingredient.unidade||'',factor:Number(ingredient.fatorDeCorrecao)||1,insumoId:ingredient.insumoId||'',note:ingredient.observacao||'',resolved:Boolean(insumo)};
    });
    const portionCount=Number(ficha.body.porcoes);
    let costCents=0,complete=Boolean(resolved.length&&resolved.every(item=>item.resolved));
    if(canSeeCosts&&complete){
      for(const ingredient of ingredients){
        const insumo=insumosById.get(ingredient.insumoId);
        const purchaseQuantity=measureInPurchaseUnit(Number(ingredient.quantidade),ingredient.unidade,insumo.purchaseUnit,insumo.density);
        if(!Number.isFinite(purchaseQuantity)||!(insumo.purchaseQuantity>0)||!Number.isFinite(insumo.cost)){complete=false;break;}
        costCents+=Math.round(insumo.cost*100*purchaseQuantity/insumo.purchaseQuantity);
      }
    }
    const totalCost=canSeeCosts&&complete?costCents/100:null;
    const costPerPortion=totalCost!==null&&portionCount>0?totalCost/portionCount:null;
    const rendimento=`${ficha.body.rendimentoValor??ficha.body.rendimento?.valor??'—'} ${ficha.body.rendimentoUnidade??ficha.body.rendimento?.unidade??''}`.trim();
    return {id:ficha.id,name:ficha.body.nome||'Ficha técnica',category:ficha.body.tipo||'Preparação',unit:unitName(ficha.unitId),unitId:ficha.unitId,
      yield:rendimento,portionCount:Number.isFinite(portionCount)?portionCount:null,cost:totalCost,portion:costPerPortion,
      price:costPerPortion!==null?costPerPortion/0.30:null,ingredients:resolved,
      production:{storage:ficha.body.conservacao,preparationMinutes:ficha.body.tempoDePreparoEmMinutos,
        shelfDays:ficha.body.validadeEmDias,yieldValue:ficha.body.rendimento?.valor??ficha.body.rendimentoValor,
        yieldUnit:ficha.body.rendimento?.unidade??ficha.body.rendimentoUnidade,
        steps:(Array.isArray(ficha.body.modoDePreparo)?ficha.body.modoDePreparo:[]).map(step=>({order:step.ordem,description:step.descricao,critical:step.pontoCritico===true})),
        utensils:Array.isArray(ficha.body.utensilios)?ficha.body.utensilios:[]},
      recipeStatus:complete?'Completa':'Revisar insumos',_unitId:ficha.unitId,_recordId:ficha.id,_version:ficha.version,_produtoId:ficha.body.produtoId||''};
  };
  const fichas=recipeRows.map(row=>({...summarizeRecipe(row),recipeVersion:Number(row.body.versao)||1,archived:row.body.arquivado===true,replaces:row.body.substituiVersao||null,
    recipe:canSeeCosts?Object.fromEntries(['nome','tipo','versao','produtoId','porcoes','rendimento','rendimentoValor','rendimentoUnidade',
      'tempoDePreparoEmMinutos','conservacao','validadeEmDias','ingredientes','modoDePreparo','utensilios'].map(key=>[key,row.body[key]])):null}));
  const fichasById=new Map(fichas.map(ficha=>[ficha.id,ficha]));
  const fichasByProduct=new Map(fichas.filter(ficha=>ficha._produtoId)
    .sort((a,b)=>a.recipeVersion-b.recipeVersion||a.id.localeCompare(b.id))
    .map(ficha=>[`${ficha._unitId}:${ficha._produtoId}`,ficha]));
  const products=portalRecords(snapshot,'produto').filter(row=>unitsById.has(row.unitId)).map(row=>{
    const fichaId=row.body.fichaTecnicaId;
    const candidate=fichasByProduct.get(`${row.unitId}:${row.id}`)||fichasById.get(fichaId);
    const ficha=candidate?._unitId===row.unitId?candidate:null;
    return {name:row.body.nome||'Produto',category:row.body.categoria||'Produto',unit:unitName(row.unitId),yield:ficha?.yield||row.body.rendimento||'Ficha não vinculada',
      cost:ficha?.cost??null,portion:ficha?.portion??null,price:ficha?.price??null,
      ingredients:ficha?.ingredients||[],recipeStatus:ficha?.recipeStatus||'Ficha não vinculada',
      _unitId:row.unitId,_recordId:row.id,_version:row.version,_fichaId:ficha?.id||fichaId||'',_regras:row.body.regras||{},
      _unidadeDeMedida:typeof row.body.unidadeDeMedida==='string'?row.body.unidadeDeMedida:null};
  });
  const actions=issueRows.map(row=>({id:`A-${row.id}`,title:row._actionText||'Ação ainda não definida',issueTitle:row.title,unit:row.unit,person:row.person,due:row.due,status:row.status,source:row.source,_unitId:row._unitId,_recordId:row._recordId,_version:row._version,_actionStatus:row._actionStatus,_actionText:row._actionText,_execution:row._execution,_executionAt:row._executionAt,_efficacy:row._efficacy,_verification:row._verification,_verificationAt:row._verificationAt,_porQue:row._porQue,_onde:row._onde,_como:row._como,_custoCentavos:row._custoCentavos}));
  const labels=lotRows.map(row=>({id:row.id,product:row.product,unit:row.unit,prepared:row.prepared,expires:row.expires,timeZone:row.timeZone,validityOrigin:row.validityOrigin,person:row.owner,_unitId:row._unitId,...(recorte?{_recordId:row._recordId}:{})}));
  const visibleMemberships=(memberships||[]).filter(member=>manager||member.user_id===account.id||(grantsByUser.get(member.user_id)||[]).some(grant=>unitsById.has(grant.unit_id)));
  const team=visibleMemberships.map(member=>{
    const grants=grantsByUser.get(member.user_id)||[];
    const manager=['responsavelTecnica','nutricionista'].includes(member.role);
    return {editableAccess:!manager&&['responsavelTecnica','nutricionista'].includes(account.perfil),grants:['responsavelTecnica','nutricionista'].includes(account.perfil)?(unitAccess||[]).filter(grant=>grant.user_id===member.user_id&&unitsById.has(grant.unit_id)).map(grant=>({unitId:grant.unit_id,modules:grant.modules,active:grant.active,version:grant.version})):[],unitIds:manager?[...unitsById.keys()]:grants.filter(grant=>unitsById.has(grant.unit_id)).map(grant=>grant.unit_id),agendaUnitIds:manager?[...unitsById.keys()]:grants.filter(grant=>(grant.modules||[]).includes('agenda')).map(grant=>grant.unit_id),id:member.user_id,initials:personName(member.user_id).split(/\s+/).map(part=>part[0]||'').join('').slice(0,2).toUpperCase(),name:personName(member.user_id),role:roleLabel(member.role),access:manager?'Acesso de gestão':grants.flatMap(grant=>grant.modules||[]).join(', ')||'Acesso da organização',unit:manager?'Todas as unidades':grants.map(grant=>unitName(grant.unit_id)).join(', ')||'Unidade atribuída'};
  });
  // Modelos de visita no formato do contrato, com a vigência calculada aqui
  // (publicado e não substituído por outra versão publicada).
  const currentTemplates=vigentes(templates.map(template=>template.corpo));
  const roteiros=templates.map(template=>({...template,vigente:currentTemplates.has(template.id)}));
  return {canManageUnits:manager,units,routines:routineRows,issues:issueRows,actions,appointments:appointmentRows,lots:lotRows,temperatures:temperatureRows,documents:documentRows,roteiros,canManageTemplates:manager,products,fichas,insumos:insumoRows,team,labels,disposals:disposalRows,canSeeCosts,equipment:equipmentRows,canWriteVisits,writeModules,writeUnitsByModule,readUnitsByModule,_geradoEm:snapshot?.geradoEm||null,
    ocorrencias:projetarOcorrencias(portalRecords(snapshot,'ocorrencia').filter(row=>unitsById.has(row.unitId)),{unitName,lotes:lots})};
}

if(backend.downloadTicket)app.get('/v1/files/ticket/:token',async(request,reply)=>{
  const blob=await backend.downloadTicket(request.params.token);
  reply.header('Cache-Control','no-store').header('Referrer-Policy','no-referrer')
    .header('Content-Disposition','attachment; filename="arquivo"').type(blob.type||'application/octet-stream');
  return reply.send(Buffer.from(await blob.arrayBuffer()));
});
app.get('/health',async()=>({status:'ok'}));
app.get('/ready',{config:{rateLimit:{max:20,timeWindow:'1 minute'}}},async(_request,reply)=>{
  try{
    const [database,billing]=await Promise.all([backend.ready(_request.serviceSignal),stripeReadiness?stripeReadiness.check():true]);
    if(database!==true||billing!==true)return reply.code(503).send({status:'unavailable'});
    return {status:'ready'};
  }catch{return reply.code(503).send({status:'unavailable'});}
});

app.post('/v1/acesso/entrar',{schema:signInSchema,preHandler:loginPreHandler,onResponse:loginOnResponse,config:{rateLimit:{max:loginRateLimitMax,timeWindow:'15 minutes'}}},async(request,reply)=>{
  const email=request.body.email.trim().toLowerCase();
  const supabase=client({},request.serviceSignal);
  const {data,error}=await supabase.auth.signInWithPassword({email,password:request.body.senha});
  if(error&&error.status>=500)return reply.code(503).send({erro:'O acesso está indisponível. Tente novamente em alguns minutos.'});
  if(error||!data?.session||!data?.user){await loginFailures.failure(request);return reply.code(401).send({erro:'E-mail ou senha não conferem.'});}
  await loginFailures.success(request);
  try{return reply.send(mobileSessionBody(data.session,await accountFor(supabase,data.user)));}
  catch(error){await supabase.auth.signOut({scope:'local'}).catch(()=>{});throw error;}
});

app.post('/v1/acesso/renovar',{schema:refreshSchema,config:{rateLimit:{max:20,timeWindow:'15 minutes'}}},async(request,reply)=>{
  const supabase=client({},request.serviceSignal);
  const {data,error}=await supabase.auth.refreshSession({refresh_token:request.body.renovacao});
  if(error||!data?.session||!data?.user)return reply.code(401).send({erro:'Sessão inválida ou expirada.'});
  return reply.send(mobileSessionBody(data.session,await accountFor(supabase,data.user)));
});

app.post('/v1/acesso/sair',{schema:logoutSchema},async(request,reply)=>{
  const refresh=request.body.renovacao;
  const bearer=(request.headers.authorization||'').match(/^Bearer ([A-Za-z0-9._~-]{20,8192})$/)?.[1];
  if(refresh){
    const supabase=client({},request.serviceSignal);
    let session=null;
    try{
      if(bearer){
        const {data}=await supabase.auth.setSession({access_token:bearer,refresh_token:refresh});
        session=data?.session||null;
      }
      if(!session){
        const {data}=await supabase.auth.refreshSession({refresh_token:refresh});
        session=data?.session||null;
      }
      if(session){
        const {data:verified}=await supabase.auth.getUser(session.access_token);
        if(verified?.user)await supabase.auth.signOut({scope:'local'});
      }
    }catch{
      // A local sign-out must still complete if a rotated or expired refresh
      // token can no longer be revoked by the server.
    }
  }
  return reply.code(204).send();
});

await registerLotRanges(app,{requireBearer,accountFor,requireWebSession,requireWebOrigin,requireCsrf});
// Item 9: aparelho da cozinha e PIN por pessoa (src/shared-devices.js).
await registerSharedDevices(app,{limitStore,service:sharedDevicesImplementation??backend.sharedDevices,client,requireBearer,accountFor,mobileSessionBody,requireWebSession,requireWebOrigin,requireCsrf});
// Entrada web com e-mail e senha já conferidos por outra rota (aceite de
// convite): mesmos cookies e CSRF do login, sem contar como falha de login.
async function webSignIn(request,reply,{email,senha}){
  const supabase=client({},request.serviceSignal);
  const {data,error}=await supabase.auth.signInWithPassword({email,password:senha});
  if(error||!data?.session||!data?.user)throw Object.assign(new Error('Entrada recusada.'),{statusCode:503});
  let account;
  try{account=await accountFor(supabase,data.user);}
  catch(failure){await supabase.auth.signOut({scope:'local'}).catch(()=>{});throw failure;}
  authCookies(reply,data.session);
  const csrf=csrfToken();csrfCookie(reply,csrf);
  return {usuario:account,csrfToken:csrf};
}
if(!localMemberRoutes)await registerMembers(app,{env,authAdmin:backend.authAdmin?(signal)=>typeof backend.authAdmin==='function'?backend.authAdmin(signal):backend.authAdmin:null,requireWebSession,requireWebOrigin,requireCsrf,
  // Convites por e-mail (cadastro só por convite): a mesma fila do pedido de acesso.
  notify:notifyImplementation??backend.notify??null,client,webSignIn});

app.post('/v1/sincronizacao/alteracoes',async(request,reply)=>{
  const {supabase,user}=await requireBearer(request);
  const account=await accountFor(supabase,user);
  const changes=sanitizeChanges(request.body,user);
  const {data,error}=await supabase.rpc('apply_sync_batch',{p_changes:changes});
  if(error){request.log.error({code:error.code},'Falha ao aplicar lote sincronizado');throw Object.assign(new Error('Não foi possível sincronizar o lote.'),{statusCode:400});}
  const result=Array.isArray(data)?data[0]:data;
  return reply.send({aceitos:result?.aceitos||[],recusados:result?.recusados||[]});
});

app.post('/v1/sincronizacao/trilha',async(request,reply)=>{
  const {supabase,user}=await requireBearer(request);
  const account=await accountFor(supabase,user);
  const events=sanitizeAudit(request.body,user,account);
  const {error}=await supabase.rpc('append_audit_events',{p_events:events});
  if(error){request.log.error({code:error.code},'Falha ao receber eventos de auditoria');throw Object.assign(new Error('Não foi possível registrar a trilha de auditoria.'),{statusCode:400});}
  return reply.code(204).send();
});

// A rota móvel retorna o mesmo snapshot sob bearer. Unidades e equipe são
// incluídas junto da RPC porque cadastro e memberships não fazem parte de
// synced_records. Todas as consultas usam o JWT do profissional e respeitam RLS.
app.get('/v1/sincronizacao/snapshot',async(request,reply)=>withSnapshotSlot(reply,async()=>{
  const {supabase,user}=await requireBearer(request);
  const account=await accountFor(supabase,user,{comRoteiros:true});
  const organizationId=account.organizacao?.id;
  if(!organizationId)throw Object.assign(new Error('Esta conta não tem uma organização ativa.'),{statusCode:403});

  const manager=['responsavelTecnica','nutricionista'].includes(account.perfil);
  const {data:ownGrants,error:ownGrantError}=manager?{data:[],error:null}:await supabase.from('unit_memberships')
    .select('unit_id,modules,active').eq('organization_id',organizationId).eq('user_id',user.id).eq('active',true);
  if(ownGrantError)throw new Error('Não foi possível carregar as unidades autorizadas.');
  const assignedIds=[...new Set((ownGrants||[]).map(row=>row.unit_id))];
  let unitQuery=supabase.from('units')
    .select('id,name,segment,cnpj,municipality,state_code,local_responsible,time_zone,active')
    .eq('organization_id',organizationId).eq('active',true).order('name');
  if(!manager){
    if(!assignedIds.length)return reply.send({geradoEm:new Date().toISOString(),unidades:[],roteiros:await visitTemplatesFor(supabase,organizationId,request.log,account.roteiros),profissionais:[{
      id:account.id,nome:account.nome,email:account.email,perfil:account.perfil,
      registroProfissional:account.registroProfissional,unidades:[],modulos:[]
    }],registros:{}});
    unitQuery=unitQuery.in('id',assignedIds);
  }

  const [{data:units,error:unitsError},{data:snapshotData,error:snapshotError},roteiros]=await Promise.all([
    unitQuery,
    supabase.rpc('portal_snapshot_json'),
    visitTemplatesFor(supabase,organizationId,request.log,account.roteiros)
  ]);
  if(unitsError)throw new Error('Não foi possível carregar as unidades autorizadas.');
  if(snapshotError){request.log.error({code:snapshotError.code},'Falha ao carregar snapshot móvel');throw Object.assign(new Error('Os dados da operação não estão disponíveis.'),{statusCode:503});}
  const snapshot=Array.isArray(snapshotData)?snapshotData[0]:snapshotData;
  if(!snapshot||typeof snapshot!=='object')throw Object.assign(new Error('Snapshot inválido.'),{statusCode:503});

  const {data:memberships,error:membershipsError}=await supabase.from('organization_memberships')
    .select('user_id,role,status').eq('organization_id',organizationId).eq('status','active');
  if(membershipsError)throw new Error('Não foi possível carregar os acessos da equipe.');
  const memberIds=[...new Set((memberships||[]).map(row=>row.user_id))];
  const [{data:profiles,error:profilesError},{data:grants,error:grantsError}]=await Promise.all([
    memberIds.length?supabase.from('profiles').select('id,email,display_name,professional_registration').in('id',memberIds):Promise.resolve({data:[],error:null}),
    memberIds.length?supabase.from('unit_memberships').select('user_id,unit_id,modules,active')
      .eq('organization_id',organizationId).eq('active',true).in('user_id',memberIds):Promise.resolve({data:[],error:null})
  ]);
  if(profilesError||grantsError)throw new Error('Não foi possível carregar os acessos da equipe.');

  const profileById=new Map((profiles||[]).map(profile=>[profile.id,profile]));
  const grantsByUser=new Map();
  for(const grant of grants||[]){
    if(!grantsByUser.has(grant.user_id))grantsByUser.set(grant.user_id,[]);
    grantsByUser.get(grant.user_id).push(grant);
  }
  const unitRows=units||[];
  const permittedUnitIds=new Set(unitRows.map(unit=>unit.id));
  const professionals=(memberships||[]).flatMap(member=>{
    const profile=profileById.get(member.user_id);
    if(!profile)return [];
    const access=grantsByUser.get(member.user_id)||[];
    const memberIsManager=['responsavelTecnica','nutricionista'].includes(member.role);
    const roles={responsavelTecnica:'RESPONSAVEL_TECNICA',nutricionista:'NUTRICIONISTA',equipeCozinha:'EQUIPE_COZINHA',cliente:'CLIENTE'};
    return [{
      id:member.user_id,
      nome:profile.display_name||'Profissional',
      email:profile.email||'',
      perfil:roles[member.role]||'CLIENTE',
      registroProfissional:profile.professional_registration||null,
      unidades:memberIsManager?unitRows.map(unit=>unit.id):access.filter(row=>unitRows.some(unit=>unit.id===row.unit_id)).map(row=>row.unit_id),
      modulos:[...new Set(access.flatMap(row=>row.modules||[]))],
      modulosPorUnidade:Object.fromEntries(access.filter(row=>permittedUnitIds.has(row.unit_id)).map(row=>[row.unit_id,row.modules||[]]))
    }];
  });
  return reply.send({
    geradoEm:snapshot.geradoEm||new Date().toISOString(),
    // Cabeçalho dos PDFs gerados no aparelho, inclusive sem rede depois.
    identidade:await identityFor(supabase,organizationId,request.log),
    unidades:unitRows.map(unit=>({
      id:unit.id,nome:unit.name,segmento:unit.segment,cnpj:unit.cnpj,
      municipio:unit.municipality,uf:unit.state_code,responsavelLocal:unit.local_responsible,timeZone:unitTimeZone(unit)
    })),
    profissionais:professionals,
    // Modelos de visita (fora de `registros`, que é por unidade): sempre com a RDC 216.
    roteiros,
    // portal_snapshot_json respeita o escopo, mas uma conta pode participar de mais de
    // uma organização. Esta resposta escolhe a mesma primeira organização de
    // accountFor e precisa manter unidades, equipe e registros nesse escopo.
    registros:Object.fromEntries(Object.entries(snapshot.registros||{}).map(([entity,rows])=>[
      entity,Array.isArray(rows)?rows.filter(row=>permittedUnitIds.has(row.unidadeId)).map(row=>{
        if(manager)return row;
        const body=row.corpo&&typeof row.corpo==='object'?row.corpo:{};
        if(entity==='lote')return {...row,corpo:{...body,baixaCustoEstimado:null}};
        if(entity!=='insumo')return row;
        return {...row,corpo:{...body,precoCentavos:null,precoPorQuantidade:null,custoOculto:true}};
      }):[]
    ]))
  });
}));

// Recuperação compartilhada entre portal e app. As rotas web exigem a origem do
// portal; as do app seguem /v1/acesso/entrar, sem cookies e sem origem.
const recoveryRequestOptions={
  schema:{body:{...jsonObject,required:['email'],properties:{email:emailSchema}}},
  config:{rateLimit:{max:3,timeWindow:'15 minutes'}}
};
const recoveryResetOptions={
  schema:{body:{...jsonObject,required:['tokenHash','senha'],properties:{
    tokenHash:{type:'string',minLength:20,maxLength:512,pattern:'^[A-Za-z0-9_-]+$'},
    senha:strongPasswordSchema
  }}},config:{rateLimit:{max:5,timeWindow:'15 minutes'}}
};
async function requestRecovery(request,reply,redirectTo){
  if(await accountLimited(recoveryPerAccount,request))return reply.code(202).send({mensagem:'Se houver uma conta para este e-mail, você receberá as instruções de recuperação.'});
  const {error}=await client({},request.serviceSignal).auth.resetPasswordForEmail(request.body.email.trim().toLowerCase(),{redirectTo});
  if(error&&(!error.status||error.status>=500))return reply.code(503).send({erro:'A recuperação está indisponível. Tente novamente em alguns minutos.'});
  return reply.code(202).send({mensagem:'Se houver uma conta para este e-mail, você receberá as instruções de recuperação.'});
}
async function resetPassword(request,reply,{web}){
  const supabase=client({},request.serviceSignal);
  const {data,error}=await supabase.auth.verifyOtp({token_hash:request.body.tokenHash,type:'recovery'});
  if(error||!data?.session)return reply.code(400).send({erro:'Este link expirou ou já foi utilizado. Solicite uma nova recuperação.'});
  let passwordChanged=false;
  try{
    const {error:updateError}=await supabase.auth.updateUser({password:request.body.senha});
    if(updateError)return reply.code(400).send({erro:'Não foi possível definir esta senha. Solicite outro link e escolha uma senha diferente, seguindo as regras da organização.',codigo:updateError.code==='SENHA_FRACA'?'SENHA_FRACA':'REDEFINICAO_RECUSADA'});
    passwordChanged=true;
    if(web)clearAuthCookies(reply);
    return reply.send({mensagem:'Senha redefinida. Entre novamente com sua nova senha.'});
  }finally{
    await supabase.auth.signOut({scope:passwordChanged?'global':'local'}).catch(()=>{});
  }
}

app.post('/v1/web/acesso/recuperar',recoveryRequestOptions,async(request,reply)=>{
  requireWebOrigin(request);
  return requestRecovery(request,reply,recoveryUrl.href);
});

app.post('/v1/acesso/recuperar',recoveryRequestOptions,(request,reply)=>requestRecovery(request,reply,appRecoveryUrl.href));

app.post('/v1/acesso/redefinir',recoveryResetOptions,(request,reply)=>resetPassword(request,reply,{web:false}));

app.post('/v1/web/acesso/redefinir',recoveryResetOptions,async(request,reply)=>{
  requireWebOrigin(request);
  return resetPassword(request,reply,{web:true});
});

app.post('/v1/web/acesso/entrar',{schema:signInSchema,preHandler:loginPreHandler,onResponse:loginOnResponse,config:{rateLimit:{max:loginRateLimitMax,timeWindow:'15 minutes'}}},async(request,reply)=>{
  requireWebOrigin(request);
  const supabase=client({},request.serviceSignal);
  const {data,error}=await supabase.auth.signInWithPassword({email:request.body.email.trim().toLowerCase(),password:request.body.senha});
  if(error&&error.status>=500)return reply.code(503).send({erro:'O acesso está indisponível. Tente novamente em alguns minutos.'});
  if(error||!data?.session||!data?.user){await loginFailures.failure(request);return reply.code(401).send({erro:'E-mail ou senha não conferem.'});}
  await loginFailures.success(request);
  const {data:verified,error:verifyError}=await supabase.auth.getUser(data.session.access_token);
  if(verifyError||!verified?.user){await supabase.auth.signOut({scope:'local'});return reply.code(401).send({erro:'E-mail ou senha não conferem.'});}
  let account;
  try{account=await accountFor(supabase,verified.user);}
  catch(error){await supabase.auth.signOut({scope:'local'}).catch(()=>{});throw error;}
  authCookies(reply,data.session);
  const csrf=csrfToken();csrfCookie(reply,csrf);
  return reply.send({usuario:account,csrfToken:csrf,trocaDeSenhaObrigatoria:account.trocaDeSenhaObrigatoria===true});
});

app.get('/v1/web/acesso/sessao',async(request,reply)=>{
  requireWebOrigin(request);
  const context=await requireWebSession(request,reply,{allowPendingPassword:true});
  let csrf=request.cookies[COOKIE_CSRF];
  if(!csrf){csrf=csrfToken();csrfCookie(reply,csrf);}
  return reply.send({usuario:context.account,csrfToken:csrf});
});

app.post('/v1/web/acesso/sair',{schema:{body:{type:'object',additionalProperties:false}}},async(request,reply)=>{
  requireWebOrigin(request);requireCsrf(request);
  try{
    const context=await requireWebSession(request,reply,{allowPendingPassword:true});
    await context.supabase.auth.signOut({scope:'local'});
  }catch(error){if(error.statusCode!==401)request.log.warn('A revogação web não foi confirmada pelo Auth.');}
  clearAuthCookies(reply);
  return reply.code(204).send();
});

// A3: troca da senha pela própria pessoa. A senha definida pelo gestor é
// provisória (app_metadata.trocaDeSenhaObrigatoria); até a troca, as rotas de
// dados respondem 403 TROCA_DE_SENHA_OBRIGATORIA. A troca também serve a quem
// já tem senha própria. Erros: 400 SENHA_FRACA, SENHA_ATUAL_INCORRETA,
// SENHA_IGUAL_A_ATUAL; 429 AGUARDE (falhas por conta, como no login).
const passwordChangeSchema={body:{...jsonObject,required:['senhaAtual','novaSenha'],properties:{
  senhaAtual:{type:'string',minLength:1,maxLength:128},novaSenha:strongPasswordSchema
}}};
const passwordChangeFailures=failureLimiter({keyOf:request=>request.passwordChangeAccount,store:limitStore,scope:'troca_de_senha'});
const passwordChangeErrors={
  SENHA_ATUAL_INCORRETA:'A senha atual não confere.',
  SENHA_IGUAL_A_ATUAL:'Escolha uma senha diferente da atual.',
  SENHA_FRACA:passwordRule
};
async function changePassword(request,reply,context,accessToken){
  // A janela de falhas é da conta (id), não do corpo enviado.
  request.passwordChangeAccount=context.user.id;
  try{
    await passwordChangeFailures.check(request,reply);
    const {senhaAtual,novaSenha}=request.body;
    const outcome=typeof context.supabase.auth.changePassword==='function'
      ?await context.supabase.auth.changePassword({currentPassword:senhaAtual,newPassword:novaSenha})
      :changePasswordImplementation?await changePasswordImplementation({userId:context.user.id,accessToken,currentPassword:senhaAtual,newPassword:novaSenha})
      :{error:{code:'INDISPONIVEL',status:503}};
    const code=outcome?.error?.code;
    if(!outcome?.error)await passwordChangeFailures.success(request);
    else if(code==='SENHA_ATUAL_INCORRETA')await passwordChangeFailures.failure(request);
    if(passwordChangeErrors[code])return reply.code(400).send({erro:passwordChangeErrors[code],codigo:code});
    if(outcome?.error?.status===401||code==='28000'){clearAuthCookies(reply);return reply.code(401).send({erro:'Sessão encerrada. Entre novamente.'});}
    if(outcome?.error)return reply.code(503).send({erro:'A troca de senha está indisponível. Tente novamente em alguns minutos.',codigo:'TROCA_INDISPONIVEL'});
    return reply.send({mensagem:'Senha trocada.',trocaDeSenhaObrigatoria:false});
  }finally{await passwordChangeFailures.release(request);}
}
app.post('/v1/web/acesso/trocar-senha',{schema:passwordChangeSchema,config:{rateLimit:{max:passwordChangeRateLimitMax,timeWindow:'15 minutes'}}},async(request,reply)=>{
  requireWebOrigin(request);requireCsrf(request);
  const context=await requireWebSession(request,reply,{allowPendingPassword:true});
  return changePassword(request,reply,context,context.session.access_token);
});
app.post('/v1/acesso/trocar-senha',{schema:passwordChangeSchema,config:{rateLimit:{max:passwordChangeRateLimitMax,timeWindow:'15 minutes'}}},async(request,reply)=>{
  const context=await requireBearer(request,{allowPendingPassword:true});
  return changePassword(request,reply,context,context.token);
});

// Pedido de acesso da landing (B2). Público: sem cookie, sem CSRF, só da origem
// do portal ou do site (SITE_ORIGIN). Vai para a fila de e-mail, ao endereço
// comercial (CONTATO_EMAIL, o mesmo que o publicar-site.mjs põe no
// data-contact-email). `site` é um honeypot: preenchido, 202 sem enfileirar.
// Responde só {ok:true}; nunca devolve dado de ninguém. `motivo` diz se a
// pessoa quer começar a avaliação ou agendar uma conversa (não há demonstração
// pública); `horario` é o melhor dia e horário para a conversa, em texto livre.
const notify=notifyImplementation??backend.notify??null;
const accessRequestText=(min,max)=>({type:'string',minLength:min,maxLength:max,pattern:'^[^\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f\\u007f]*$'});
app.post('/v1/web/pedido-acesso',{
  schema:{body:{...jsonObject,required:['nome','email','empresa'],properties:{
    nome:accessRequestText(2,160),email:emailSchema,empresa:accessRequestText(2,160),
    telefone:{type:'string',maxLength:40,pattern:'^[0-9+()./ -]*$'},mensagem:accessRequestText(0,2000),site:{type:'string',maxLength:200},
    motivo:{type:'string',enum:['avaliacao','conversa']},horario:accessRequestText(0,120)
  }}},
  config:{rateLimit:{max:5,timeWindow:'15 minutes'}}
},async(request,reply)=>{
  const origin=request.headers.origin;
  if(typeof origin!=='string'||!(webOrigins.has(origin)||siteOrigins.has(origin)))throw Object.assign(new Error('Origem não permitida.'),{statusCode:403});
  const body=request.body;
  if(body.site)return reply.code(202).send({ok:true});
  if(!notify||!contactEmail)return reply.code(503).send({erro:'O pedido de acesso está indisponível. Escreva para o e-mail de contato da página.',codigo:'PEDIDO_INDISPONIVEL'});
  const linha=value=>String(value||'').replace(/\s+/g,' ').trim();
  try{
    await notify({tipo:'pedido_acesso',email:contactEmail,responderPara:body.email.trim().toLowerCase(),
      nome:linha(body.nome),empresa:linha(body.empresa),telefone:linha(body.telefone)||null,
      contato:body.email.trim().toLowerCase(),mensagem:String(body.mensagem||'').trim().slice(0,2000)||null,
      motivo:body.motivo==='conversa'?'conversa':'avaliacao',horario:body.motivo==='conversa'?linha(body.horario)||null:null,
      origem:origin,recebidoEm:new Date().toISOString()});
  }catch{
    request.log.warn('pedido de acesso não enfileirado');
    return reply.code(503).send({erro:'O pedido de acesso está indisponível. Escreva para o e-mail de contato da página.',codigo:'PEDIDO_INDISPONIVEL'});
  }
  return reply.code(202).send({ok:true});
});

// Idioma da própria pessoa (fase 1 do espanhol). Só muda a língua da tela:
// o país da empresa, que decide o que está liberado, não é alterado aqui.
app.post('/v1/web/conta/idioma',{
  schema:{body:{type:'object',additionalProperties:false,required:['idioma'],properties:{idioma:{type:['string','null'],enum:['pt-BR','es',null]}}}},
  config:{rateLimit:{max:30,timeWindow:'15 minutes'}}
},async(request,reply)=>{
  requireWebOrigin(request);requireCsrf(request);
  const context=await requireWebSession(request,reply);
  const {error}=await context.supabase.rpc('set_my_locale',{p_locale:request.body.idioma});
  if(error){
    if(['PGRST202','42883'].includes(error.code))return reply.code(503).send({erro:'A escolha de idioma ainda não está disponível nesta instalação.'});
    return reply.code(error.code==='42501'?403:400).send({erro:'Não foi possível salvar o idioma.'});
  }
  return reply.send({usuario:await accountFor(context.supabase,context.user)});
});

// Snapshot do portal (tarefa 2 do relatório de 02/11). Sem parâmetros, completo
// como sempre. ?dias=N recorta medição, resposta de visita, lote baixado e
// movimento de lote; ?desde=<ISO> traz só o que mudou, com lápides (delta).
const invalidParameters=message=>Object.assign(new Error(message),{statusCode:400,codigo:'PARAMETROS_INVALIDOS'});
const isoInstant=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:?\d{2})$/;
const JANELA_ENTIDADES=['medicao','resposta_de_visita','lote_baixado','movimento_de_lote'];
// Margem do delta: uma gravação que começou antes do snapshot anterior e só
// confirmou depois tem updated_at anterior a geradoEm. Reenviar o último minuto
// é inofensivo (o portal mescla por _recordId).
const DELTA_MARGEM_MS=60_000;
function snapshotWindow(query){
  const {dias,desde}=query||{};
  if(dias===undefined&&desde===undefined)return null;
  if(dias!==undefined&&desde!==undefined)throw invalidParameters('Use dias ou desde, não os dois.');
  if(dias!==undefined){
    if(typeof dias!=='string'||!/^\d{1,3}$/.test(dias)||Number(dias)<1||Number(dias)>400)throw invalidParameters('dias precisa ser um inteiro de 1 a 400.');
    return {dias:Number(dias),janela:new Date(Date.now()-Number(dias)*86_400_000).toISOString()};
  }
  const ms=typeof desde==='string'&&isoInstant.test(desde)?Date.parse(desde):NaN;
  if(!Number.isFinite(ms)||ms>Date.now()+5000)throw invalidParameters('desde precisa ser um instante ISO 8601 com fuso, não futuro.');
  return {desde,consulta:new Date(Math.min(ms,Date.now())-DELTA_MARGEM_MS).toISOString()};
}
const DELTA_COMPLETAS=['products','fichas','insumos','equipment','roteiros','team','canManageUnits','writeModules','writeUnitsByModule','readUnitsByModule','canSeeCosts','canWriteVisits','canManageTemplates','_geradoEm'];
const DELTA_PARCIAIS=['temperatures','lots','labels','disposals','routines','issues','actions','appointments','documents','ocorrencias'];
app.get('/v1/portal/snapshot',async(request,reply)=>{
  requireWebOrigin(request);
  const recorte=snapshotWindow(request.query);
  const context=await requireWebSession(request,reply);
  return withSnapshotSlot(reply,async()=>{
    const {data,error}=recorte
      ?await context.supabase.rpc('portal_snapshot_window_json',{p_janela:recorte.janela??null,p_desde:recorte.consulta??null})
      :await context.supabase.rpc('portal_snapshot_json');
    if(error?.message==='PARAMETROS_INVALIDOS')throw invalidParameters('Parâmetros do snapshot inválidos.');
    if(error){request.log.error({code:error.code},'Falha ao carregar o snapshot do portal');throw Object.assign(new Error('Os dados da operação não estão disponíveis.'),{statusCode:503});}
    const snapshot=Array.isArray(data)?data[0]:data;
    if(!snapshot||typeof snapshot!=='object')throw Object.assign(new Error('Snapshot inválido.'),{statusCode:503});
    const templates=await visitTemplatesFor(context.supabase,context.account.organizacao.id,request.log);
    const dados=await projectPortalData(context.supabase,context.account,snapshot,templates,recorte?{recorte:true,janela:recorte.janela||null}:{});
    const identidade=await identityFor(context.supabase,context.account.organizacao.id,request.log);
    const base={usuario:context.account,organizacao:context.account.organizacao,identidade};
    if(!recorte)return reply.send({...base,dados});
    if(recorte.dias)return reply.send({...base,dados,janela:{dias:recorte.dias,desde:recorte.janela,geradoEm:snapshot.geradoEm||null,entidades:JANELA_ENTIDADES}});
    // Delta: units vem completo (o cadastro sai de consulta própria), mas os
    // agregados (nota do dia, score, pendências) de uma unidade já conhecida
    // precisam da janela inteira: o portal mantém os do último ?dias= e só usa
    // os do delta para unidade nova (que tem todos os registros no delta).
    const parcial=Object.fromEntries([...DELTA_COMPLETAS,...DELTA_PARCIAIS,'units'].filter(key=>key in dados).map(key=>[key,dados[key]]));
    const excluidos=(Array.isArray(snapshot.excluidos)?snapshot.excluidos:[]).map(row=>({entidade:row.entidade,id:row.id,unidadeId:row.unidadeId,versao:Number(row.versao)||1,atualizadoEm:row.atualizadoEm,excluido:true}));
    return reply.send({...base,dados:parcial,delta:{desde:recorte.desde,geradoEm:snapshot.geradoEm||null,excluidos}});
  });
});

// Histórico paginado por período (tarefa 2): uma entidade da janela por vez,
// com cursor. O período vale sobre a data do fato (emMillis de medição e
// movimento; atualizadoEm das outras), no fuso de São Paulo, ate inclusivo.
const HISTORICO_ENTIDADES=new Set(['medicao','resposta_de_visita','lote','movimento_de_lote']);
const uuidText=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PORTAL_ZONE='America/Sao_Paulo';
const zoneParts=new Intl.DateTimeFormat('en-US',{timeZone:PORTAL_ZONE,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});
function zonedMidnight(day){
  const [y,m,d]=day.split('-').map(Number);
  const guess=Date.UTC(y,m-1,d,0,0,0);
  const offsetAt=ms=>{const p=Object.fromEntries(zoneParts.formatToParts(new Date(ms)).map(x=>[x.type,x.value]));
    return Date.UTC(Number(p.year),Number(p.month)-1,Number(p.day),Number(p.hour),Number(p.minute),Number(p.second))-ms;};
  let ms=guess-offsetAt(guess);ms=guess-offsetAt(ms);
  return new Date(ms).toISOString();
}
const validDay=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
const encodeCursor=(em,id)=>Buffer.from(JSON.stringify({em,id})).toString('base64url');
function decodeCursor(value){
  if(value===undefined)return null;
  try{
    if(typeof value!=='string'||value.length>200||!/^[A-Za-z0-9_-]+$/.test(value))throw new Error();
    const parsed=JSON.parse(Buffer.from(value,'base64url').toString('utf8'));
    if(!parsed||typeof parsed.em!=='string'||typeof parsed.id!=='string'||!uuidText.test(parsed.id)||!Number.isFinite(Date.parse(parsed.em))||Object.keys(parsed).length!==2)throw new Error();
    return parsed;
  }catch{throw invalidParameters('cursor inválido.');}
}
app.get('/v1/portal/registros',async(request,reply)=>{
  requireWebOrigin(request);
  const q=request.query||{};
  const known=['entidade','de','ate','unidade','visita','limite','cursor'];
  if(Object.keys(q).some(key=>!known.includes(key))||Object.values(q).some(value=>typeof value!=='string'))throw invalidParameters('Parâmetro desconhecido ou repetido.');
  if(!HISTORICO_ENTIDADES.has(q.entidade))throw invalidParameters('entidade precisa ser medicao, resposta_de_visita, lote ou movimento_de_lote.');
  if(!validDay(q.de)||!validDay(q.ate)||q.ate<q.de)throw invalidParameters('de e ate precisam ser datas AAAA-MM-DD, com ate depois de de.');
  const dias=Math.round((Date.parse(q.ate+'T12:00:00Z')-Date.parse(q.de+'T12:00:00Z'))/86_400_000);
  if(dias>400)throw invalidParameters('O período vai até 400 dias.');
  const limite=q.limite===undefined?200:/^\d{1,3}$/.test(q.limite)?Number(q.limite):NaN;
  if(!Number.isInteger(limite)||limite<1||limite>500)throw invalidParameters('limite precisa ser de 1 a 500.');
  for(const key of ['unidade','visita'])if(q[key]!==undefined&&!uuidText.test(q[key]))throw invalidParameters(key+' precisa ser um uuid.');
  if(q.visita!==undefined&&q.entidade!=='resposta_de_visita')throw invalidParameters('visita só vale com entidade=resposta_de_visita.');
  const cursor=decodeCursor(q.cursor);
  const proximoDia=new Date(Date.parse(q.ate+'T12:00:00Z')+86_400_000).toISOString().slice(0,10);
  const context=await requireWebSession(request,reply);
  return withSnapshotSlot(reply,async()=>{
    const organizationId=context.account.organizacao.id;
    const {data,error}=await context.supabase.rpc('portal_records_page_json',{p_organization_id:organizationId,p_entity:q.entidade,
      p_de:zonedMidnight(q.de),p_ate:zonedMidnight(proximoDia),p_unit_id:q.unidade??null,p_visit_id:q.visita??null,p_limit:limite,
      p_cursor_em:cursor?.em??null,p_cursor_id:cursor?.id??null});
    if(error?.message==='PARAMETROS_INVALIDOS')throw invalidParameters('Parâmetros do histórico inválidos.');
    if(error){request.log.error({code:error.code},'Falha ao carregar o histórico do portal');throw Object.assign(new Error('O histórico não está disponível.'),{statusCode:503});}
    const page=Array.isArray(data)?data[0]:data;
    const rows=Array.isArray(page?.registros)?page.registros:[];
    const registros=rows.slice(0,limite);
    const last=registros.at(-1);
    const proximoCursor=rows.length>limite&&last?encodeCursor(String(last.em),last.id):null;
    let itens=[];
    const clean=registros.map(({em,...row})=>row);
    if(q.entidade==='medicao'||q.entidade==='lote'){
      const dados=await projectPortalData(context.supabase,context.account,{registros:{[q.entidade]:clean}},[],{recorte:true});
      itens=q.entidade==='medicao'?dados.temperatures:dados.lots;
    }else if(q.entidade==='resposta_de_visita'&&q.visita&&page?.visita){
      const templates=await visitTemplatesFor(context.supabase,organizationId,request.log);
      const dados=await projectPortalData(context.supabase,context.account,{registros:{visita:[page.visita],resposta_de_visita:clean}},templates,{recorte:true});
      itens=dados.routines[0]?.answers||[];
    }
    return reply.send({entidade:q.entidade,de:q.de,ate:q.ate,itens,registros:clean,proximoCursor,limite});
  });
});

// Item 4 · Exportação CSV (site/portal/exportacao.js): os resfriamentos não
// estão no snapshot do portal. Só leitura, com o mesmo recorte do snapshot: o
// banco filtra por módulo e as unidades são as de projectPortalData.
app.get('/v1/portal/resfriamentos',async(request,reply)=>withSnapshotSlot(reply,async()=>{
  requireWebOrigin(request);
  const context=await requireWebSession(request,reply);
  const {data,error}=await context.supabase.rpc('portal_snapshot_json');
  if(error){request.log.error({code:error.code},'Falha ao carregar os resfriamentos do portal');throw Object.assign(new Error('Os dados da operação não estão disponíveis.'),{statusCode:503});}
  const snapshot=Array.isArray(data)?data[0]:data;
  if(!snapshot||typeof snapshot!=='object')throw Object.assign(new Error('Snapshot inválido.'),{statusCode:503});
  const {units}=await projectPortalData(context.supabase,context.account,snapshot,[]);
  const unitNames=new Map(units.map(unit=>[unit.id,unit.name]));
  const number=value=>value==null||value===''||!Number.isFinite(Number(value))?null:Number(value);
  const millis=value=>Number.isFinite(Number(value))&&Number(value)>0?Number(value):null;
  const resfriamentos=portalRecords(snapshot,'resfriamento').filter(row=>unitNames.has(row.unitId)).map(row=>({
    id:row.id,unitId:row.unitId,unit:unitNames.get(row.unitId),product:row.body.nomeDoProduto||'Produto',
    lotCode:row.body.codigoDoLote||'',lotId:row.body.loteId||'',startedAt:millis(row.body.iniciadoEmMillis),
    initial:number(row.body.temperaturaInicial),target:number(row.body.temperaturaAlvo),limitHours:number(row.body.limiteEmHoras),
    readings:(Array.isArray(row.body.leituras)?row.body.leituras:[]).map(reading=>({at:millis(reading?.emMillis),temperature:number(reading?.temperatura)}))
      .filter(reading=>reading.at!==null&&reading.temperature!==null).sort((a,b)=>a.at-b.at),
    concludedAt:millis(row.body.concluidoEmMillis),person:row.body.autorNome||'Atribuição indisponível'
  })).filter(row=>row.startedAt!==null).sort((a,b)=>a.startedAt-b.startedAt);
  return reply.header('Cache-Control','no-store').send({resfriamentos});
}));

app.post('/v1/portal/acessos',{
  schema:{body:{type:'object',additionalProperties:false,required:['usuarioId','unidadeId','operacaoId','versaoBase','modulos','ativo'],properties:{
    usuarioId:{type:'string',format:'uuid'},unidadeId:{type:'string',format:'uuid'},operacaoId:{type:'string',format:'uuid'},
    versaoBase:{type:'integer',minimum:0,maximum:Number.MAX_SAFE_INTEGER},ativo:{type:'boolean'},
    modulos:{type:'array',maxItems:9,uniqueItems:true,items:{type:'string',enum:['etiquetagem','validades','visitas','temperaturas','documentos','equipe','fichas','rotulagem','agenda']}}
  }}},config:{rateLimit:{max:30,timeWindow:'15 minutes'}}
},async(request,reply)=>{
  requireWebOrigin(request);requireCsrf(request);
  const context=await requireWebSession(request,reply),body=request.body;
  const {data,error}=await context.supabase.rpc('save_unit_access',{p_organization_id:context.account.organizacao.id,
    p_user_id:body.usuarioId,p_unit_id:body.unidadeId,p_request_id:body.operacaoId,p_base_version:body.versaoBase,p_modules:body.modulos,p_active:body.ativo});
  if(error){const status=error.code==='42501'?403:error.code==='40001'?409:400;
    return reply.code(status).send({erro:status===403?'Seu perfil não pode alterar este acesso.':status===409?'Os acessos mudaram. Atualize a página antes de continuar.':'Não foi possível salvar os acessos. Revise os módulos selecionados.'});}
  return reply.send(data);
});

app.post('/v1/portal/unidades',{
  schema:{body:{type:'object',additionalProperties:false,required:['id','operacaoId','versaoBase','dados'],properties:{
    id:{type:'string',format:'uuid'},operacaoId:{type:'string',format:'uuid'},
    versaoBase:{type:'integer',minimum:0,maximum:Number.MAX_SAFE_INTEGER},
    dados:{type:'object',additionalProperties:false,required:['nome','segmento','fuso'],properties:{
      nome:{type:'string',minLength:2,maxLength:160},segmento:{type:'string',enum:['cozinha_industrial','restaurante','alimentacao_escolar','hospital','padaria','hotelaria','rede','catering']},
      cnpj:{type:'string',pattern:'^([0-9]{14})?$'},municipio:{type:'string',maxLength:120},
      uf:{type:'string',pattern:'^([A-Z]{2})?$'},responsavel:{type:'string',maxLength:160},fuso:{type:'string',minLength:1,maxLength:80}
    }}
  }}},config:{rateLimit:{max:30,timeWindow:'15 minutes'}}
},async(request,reply)=>{
  requireWebOrigin(request);requireCsrf(request);
  const context=await requireWebSession(request,reply);
  // País da empresa (api/src/paises.js): CNPJ e UF são do Brasil, e o fuso
  // da unidade é um dos fusos do país.
  const regiao=context.account.regiao;
  if(request.body.dados.cnpj&&!temServico(regiao,'cnpj'))return reply.code(400).send({erro:'CNPJ vale só para empresas do Brasil. Deixe o campo vazio.'});
  if(request.body.dados.uf&&!temServico(regiao,'uf'))return reply.code(400).send({erro:'A UF vale só para unidades no Brasil. Deixe o campo vazio.'});
  if(!regiao.fusos.includes(request.body.dados.fuso))return reply.code(400).send({erro:'Escolha um fuso horário do país da empresa.'});
  // O2: CNPJ novo precisa ter os dígitos verificadores certos. Um CNPJ já gravado
  // antes desta regra e reenviado sem mudança continua aceito (nada é apagado).
  const cnpj=request.body.dados.cnpj;
  if(cnpj&&!cnpjValido(cnpj)){
    const atual=await context.supabase.from('units').select('cnpj').eq('id',request.body.id).maybeSingle();
    if(atual.error||!atual.data||atual.data.cnpj!==cnpj)
      return reply.code(400).send({erro:'CNPJ inválido: os dígitos verificadores não conferem. Confira o número ou deixe o campo vazio.'});
  }
  const {data,error}=await context.supabase.rpc('save_portal_unit',{
    p_organization_id:context.account.organizacao.id,p_id:request.body.id,
    p_request_id:request.body.operacaoId,p_base_version:request.body.versaoBase,p_body:request.body.dados
  });
  if(error){
    const status=error.code==='42501'?403:['40001','23505','54000'].includes(error.code)?409:400;
    return reply.code(status).send({erro:error.code==='54000'?'Limite de unidades do plano atingido. Altere o plano para cadastrar outra unidade.':status===403?'Seu perfil não pode administrar unidades.':status===409?'A unidade mudou ou a operação já foi utilizada. Atualize a página antes de continuar.':'Não foi possível salvar. Revise os dados e a configuração do serviço.'});
  }
  return reply.send(data);
});

// ── Identidade da consultoria nos relatórios ───────────────────────────────
// Lida por qualquer membro (o PDF sai com ela); gravada só por gestor. O banco
// valida textos e logo; aqui só se traduz o erro para a pessoa.
const identityError=(reply,error)=>{
  const mensagens={IDENTIDADE_NOME_OBRIGATORIO:'Informe o nome que aparece nos relatórios (2 a 120 caracteres).',
    IDENTIDADE_TEXTO_LONGO:'Um dos campos passou do tamanho permitido.',IDENTIDADE_TEXTO_INVALIDO:'Use texto de uma linha, sem quebras.',
    LOGO_FORMATO:'Envie o logo em PNG ou JPEG.',LOGO_TAMANHO:'O logo precisa ter até 300 KB.'};
  if(error.code==='42501')return reply.code(403).send({erro:'Só a gestão da conta altera a identidade dos relatórios.'});
  if(error.code==='40001')return reply.code(409).send({erro:'A identidade foi alterada por outra pessoa. Recarregue antes de salvar.'});
  return reply.code(400).send({erro:mensagens[error.message]||'Não foi possível salvar a identidade. Revise os dados.'});
};
async function identityFor(supabase,organizationId,log){
  const {data,error}=await supabase.rpc('organization_identity',{p_organization_id:organizationId});
  if(error){log?.warn({code:error.code},'Identidade da organização indisponível');return null;}
  return Array.isArray(data)?data[0]:data;
}
async function sendIdentityLogo(supabase,organizationId,request,reply){
  const {data,error}=await supabase.rpc('organization_identity_logo',{p_organization_id:organizationId});
  if(error)throw Object.assign(new Error('Logo indisponível.'),{statusCode:error.code==='42501'?403:503});
  const logo=Array.isArray(data)?data[0]:data;
  if(!logo?.base64)return reply.code(404).send({erro:'Esta conta ainda não tem logo.'});
  const etag=`"${logo.sha256}"`;
  reply.header('Cache-Control','private, max-age=300').header('ETag',etag).header('X-Content-Type-Options','nosniff');
  if(request.headers['if-none-match']===etag)return reply.code(304).send();
  return reply.type(logo.mime).send(Buffer.from(logo.base64,'base64'));
}

app.get('/v1/portal/identidade',async(request,reply)=>{
  requireWebOrigin(request);
  const context=await requireWebSession(request,reply);
  const identidade=await identityFor(context.supabase,context.account.organizacao.id,request.log);
  if(!identidade)throw Object.assign(new Error('Identidade indisponível.'),{statusCode:503});
  return reply.send({identidade});
});

app.post('/v1/portal/identidade',{
  schema:{body:{type:'object',additionalProperties:false,required:['versaoBase','dados'],properties:{
    versaoBase:{type:'integer',minimum:0,maximum:Number.MAX_SAFE_INTEGER},
    dados:{type:'object',additionalProperties:false,required:['nomeDeExibicao'],properties:{
      nomeDeExibicao:{type:'string',minLength:2,maxLength:120},registro:{type:'string',maxLength:80},
      contato:{type:'string',maxLength:160},rodape:{type:'string',maxLength:200}
    }}
  }}},config:{rateLimit:{max:30,timeWindow:'15 minutes'}}
},async(request,reply)=>{
  requireWebOrigin(request);requireCsrf(request);
  const context=await requireWebSession(request,reply);
  const {data,error}=await context.supabase.rpc('save_organization_identity',{
    p_organization_id:context.account.organizacao.id,p_base_version:request.body.versaoBase,p_body:request.body.dados});
  if(error)return identityError(reply,error);
  return reply.send({identidade:Array.isArray(data)?data[0]:data});
});

app.post('/v1/portal/identidade/logo',{
  bodyLimit:450*1024,
  schema:{body:{type:'object',additionalProperties:false,required:['versaoBase','mime','base64'],properties:{
    versaoBase:{type:'integer',minimum:0,maximum:Number.MAX_SAFE_INTEGER},
    mime:{type:'string',enum:['image/png','image/jpeg']},
    base64:{anyOf:[{type:'null'},{type:'string',minLength:4,maxLength:420000,pattern:'^[A-Za-z0-9+/]+={0,2}$'}]}
  }}},config:{rateLimit:{max:20,timeWindow:'15 minutes'}}
},async(request,reply)=>{
  requireWebOrigin(request);requireCsrf(request);
  const context=await requireWebSession(request,reply);
  const {data,error}=await context.supabase.rpc('save_organization_logo',{
    p_organization_id:context.account.organizacao.id,p_base_version:request.body.versaoBase,
    p_mime:request.body.mime,p_logo_base64:request.body.base64});
  if(error)return identityError(reply,error);
  return reply.send({identidade:Array.isArray(data)?data[0]:data});
});

app.post('/v1/portal/identidade/restaurar',{
  schema:{body:{type:'object',additionalProperties:false,required:['versaoBase'],properties:{
    versaoBase:{type:'integer',minimum:0,maximum:Number.MAX_SAFE_INTEGER}}}},
  config:{rateLimit:{max:20,timeWindow:'15 minutes'}}
},async(request,reply)=>{
  requireWebOrigin(request);requireCsrf(request);
  const context=await requireWebSession(request,reply);
  const {data,error}=await context.supabase.rpc('reset_organization_identity',{
    p_organization_id:context.account.organizacao.id,p_base_version:request.body.versaoBase});
  if(error)return identityError(reply,error);
  return reply.send({identidade:Array.isArray(data)?data[0]:data});
});

// Avisos por e-mail: cada pessoa escolhe o que recebe; a gestão vê a prévia do
// resumo semanal com os mesmos números que o envio de segunda usa.
const avisos=(data)=>{const v=Array.isArray(data)?data[0]:data;return {temperatura:v.temperatura!==false,validades:v.validades!==false,semanal:v.semanal!==false,recebe:v.recebe===true};};

app.get('/v1/portal/avisos',async(request,reply)=>{
  requireWebOrigin(request);
  const context=await requireWebSession(request,reply);
  const {data,error}=await context.supabase.rpc('my_notification_preferences',{p_organization_id:context.account.organizacao.id});
  if(error){request.log.warn({err:{message:error.message,code:error.code}},'preferências de aviso indisponíveis');throw Object.assign(new Error('Preferências indisponíveis.'),{statusCode:503});}
  return reply.send({avisos:avisos(data)});
});

app.post('/v1/portal/avisos',{
  schema:{body:{type:'object',additionalProperties:false,required:['temperatura','validades','semanal'],properties:{
    temperatura:{type:'boolean'},validades:{type:'boolean'},semanal:{type:'boolean'}
  }}},config:{rateLimit:{max:30,timeWindow:'15 minutes'}}
},async(request,reply)=>{
  requireWebOrigin(request);requireCsrf(request);
  const context=await requireWebSession(request,reply);
  const {data,error}=await context.supabase.rpc('save_my_notification_preferences',{p_organization_id:context.account.organizacao.id,p_body:request.body});
  if(error)return reply.code(error.code==='42501'?403:400).send({erro:'Não foi possível salvar suas preferências de aviso.'});
  return reply.send({avisos:avisos(data)});
});

// Gestão da consultoria: clientes, contratos, horas e fornecedores (onda 2).
// Só a gestão lê e grava; a lista de fornecedores ativos vale para a equipe toda.
const gestaoMensagens={NOME_OBRIGATORIO:'Informe o nome (2 a 160 caracteres).',DOCUMENTO_INVALIDO:'CPF tem 11 dígitos e CNPJ, 14.',
  UNIDADES_INVALIDAS:'Escolha unidades desta organização.',CLIENTE_INVALIDO:'Escolha o cliente.',TITULO_OBRIGATORIO:'Dê um título ao contrato.',
  INICIO_OBRIGATORIO:'Informe o início do contrato.',FIM_ANTES_DO_INICIO:'O fim do contrato vem antes do início.',NUMERO_INVALIDO:'Revise valor, visitas e horas por mês.',
  DATA_INVALIDA:'Informe uma data válida, até amanhã.',MINUTOS_INVALIDOS:'O tempo vai de 1 minuto a 24 horas.',TIPO_INVALIDO:'Escolha o tipo.',
  CATEGORIAS_INVALIDAS:'Use até 10 categorias.',DOCUMENTOS_INVALIDOS:'Cada documento precisa do tipo; use até 20.',TEXTO_INVALIDO:'Remova caracteres especiais do texto.',
  TEXTO_LONGO:'Um dos textos passou do limite.',CLIENTE_COM_HISTORICO:'Este cliente tem contrato ou horas. Marque como inativo em vez de excluir.',NAO_ENCONTRADO:'O registro não existe mais. Recarregue a página.'};
const gestaoError=(reply,error)=>{
  if(error.code==='42501')return reply.code(403).send({erro:'Só a gestão da conta acessa clientes, contratos e fornecedores.'});
  if(error.code==='40001')return reply.code(409).send({erro:'Outra pessoa alterou este registro. Recarregue antes de salvar.'});
  return reply.code(400).send({erro:gestaoMensagens[error.message]||'Não foi possível salvar. Revise os dados.'});
};
const one=data=>Array.isArray(data)?data[0]:data;
app.get('/v1/portal/gestao',async(request,reply)=>{
  requireWebOrigin(request);
  const context=await requireWebSession(request,reply);
  const {data,error}=await context.supabase.rpc('consultancy_overview',{p_organization_id:context.account.organizacao.id});
  if(error)return gestaoError(reply,error);
  return reply.send({gestao:one(data)});
});
const gestaoSave=(path,rpc)=>app.post(path,{
  schema:{body:{type:'object',additionalProperties:false,required:['id','versaoBase','dados'],properties:{
    id:{type:'string',format:'uuid'},versaoBase:{type:'integer',minimum:0,maximum:Number.MAX_SAFE_INTEGER},dados:{type:'object'}
  }}},config:{rateLimit:{max:120,timeWindow:'15 minutes'}}
},async(request,reply)=>{
  requireWebOrigin(request);requireCsrf(request);
  const context=await requireWebSession(request,reply);
  // CPF e CNPJ do cliente e do fornecedor só existem no Brasil (api/src/paises.js).
  const dados=request.body.dados;
  if(!temServico(context.account.regiao,'cnpj')&&(String(dados?.documento??'').trim()||String(dados?.cnpj??'').trim()))
    return reply.code(400).send({erro:'CPF e CNPJ valem só para empresas do Brasil. Deixe o campo vazio.'});
  const {data,error}=await context.supabase.rpc(rpc,{p_organization_id:context.account.organizacao.id,p_id:request.body.id,p_base_version:request.body.versaoBase,p_body:request.body.dados});
  if(error)return gestaoError(reply,error);
  return reply.send({registro:one(data)});
});
gestaoSave('/v1/portal/gestao/clientes','save_consultancy_client');
gestaoSave('/v1/portal/gestao/contratos','save_consultancy_contract');
gestaoSave('/v1/portal/gestao/horas','save_consultancy_time_entry');
gestaoSave('/v1/portal/gestao/fornecedores','save_consultancy_supplier');
// Cronograma de implantação por cliente (varredura G4).
gestaoSave('/v1/portal/gestao/cronograma','save_implementation_step');
app.get('/v1/portal/gestao/cronograma',async(request,reply)=>{
  requireWebOrigin(request);
  const context=await requireWebSession(request,reply);
  const {data,error}=await context.supabase.rpc('implementation_plan',{p_organization_id:context.account.organizacao.id});
  if(error)return gestaoError(reply,error);
  return reply.send({etapas:Array.isArray(data)?data:[]});
});
app.post('/v1/portal/gestao/cronograma/excluir',{
  schema:{body:{type:'object',additionalProperties:false,required:['id','versaoBase'],properties:{id:{type:'string',format:'uuid'},versaoBase:{type:'integer',minimum:1,maximum:Number.MAX_SAFE_INTEGER}}}},
  config:{rateLimit:{max:60,timeWindow:'15 minutes'}}
},async(request,reply)=>{
  requireWebOrigin(request);requireCsrf(request);
  const context=await requireWebSession(request,reply);
  const {error}=await context.supabase.rpc('delete_implementation_step',{p_organization_id:context.account.organizacao.id,p_id:request.body.id,p_base_version:request.body.versaoBase});
  if(error)return gestaoError(reply,error);
  return reply.send({ok:true});
});
app.post('/v1/portal/gestao/excluir',{
  schema:{body:{type:'object',additionalProperties:false,required:['tipo','id','versaoBase'],properties:{
    tipo:{type:'string',enum:['cliente','contrato','horas','fornecedor']},id:{type:'string',format:'uuid'},versaoBase:{type:'integer',minimum:1,maximum:Number.MAX_SAFE_INTEGER}
  }}},config:{rateLimit:{max:60,timeWindow:'15 minutes'}}
},async(request,reply)=>{
  requireWebOrigin(request);requireCsrf(request);
  const context=await requireWebSession(request,reply);
  const {error}=await context.supabase.rpc('delete_consultancy_record',{p_organization_id:context.account.organizacao.id,p_kind:request.body.tipo,p_id:request.body.id,p_base_version:request.body.versaoBase});
  if(error)return gestaoError(reply,error);
  return reply.send({ok:true});
});
app.get('/v1/portal/fornecedores',async(request,reply)=>{
  requireWebOrigin(request);
  const context=await requireWebSession(request,reply);
  const {data,error}=await context.supabase.rpc('organization_suppliers',{p_organization_id:context.account.organizacao.id});
  if(error)return gestaoError(reply,error);
  return reply.send({fornecedores:Array.isArray(data)?data:[]});
});

// Alérgenos para o salão (varredura G11; migration 20261030140000).
// A gestão cria e revoga um link público por unidade. O segredo (32 bytes)
// nasce aqui, vai uma única vez na resposta e só o SHA-256 dele é gravado.
// A leitura pública não tem sessão: devolve nomes de preparação e a matriz,
// sem id interno nem dado de pessoa, e responde 404 igual para link revogado,
// desconhecido ou malformado.
const alergenosMensagens={UNIDADE_INVALIDA:'Escolha uma unidade ativa desta organização.',NOME_INVALIDO:'O nome no cartaz tem de 2 a 120 caracteres.',
  TEXTO_INVALIDO:'Remova caracteres especiais do nome.',TEXTO_LONGO:'O nome no cartaz tem de 2 a 120 caracteres.',NAO_ENCONTRADO:'Este link já foi revogado. Recarregue a página.'};
const alergenosError=(reply,error)=>{
  if(error.code==='42501')return reply.code(403).send({erro:'Só a gestão da conta cria e revoga o link público de alérgenos.'});
  if(error.code==='23505')return reply.code(409).send({erro:'Este pedido já foi atendido. Recarregue a página; se não guardou o link, gere outro.'});
  return reply.code(400).send({erro:alergenosMensagens[error.message]||'Não foi possível concluir. Revise os dados.'});
};
app.get('/v1/portal/alergenos/links',async(request,reply)=>{
  requireWebOrigin(request);
  const context=await requireWebSession(request,reply);
  const {data,error}=await context.supabase.rpc('allergen_public_links',{p_organization_id:context.account.organizacao.id});
  if(error)return alergenosError(reply,error);
  return reply.send({links:Array.isArray(data)?data:[]});
});
app.post('/v1/portal/alergenos/links',{
  schema:{body:{type:'object',additionalProperties:false,required:['id','unidadeId'],properties:{
    id:{type:'string',format:'uuid'},unidadeId:{type:'string',format:'uuid'},nomePublico:{type:'string',maxLength:120}
  }}},config:{rateLimit:{max:20,timeWindow:'15 minutes'}}
},async(request,reply)=>{
  requireWebOrigin(request);requireCsrf(request);
  const context=await requireWebSession(request,reply);
  const token=randomBytes(32).toString('base64url');
  const {data,error}=await context.supabase.rpc('create_allergen_public_link',{p_organization_id:context.account.organizacao.id,p_id:request.body.id,
    p_unit_id:request.body.unidadeId,p_token_hash:createHash('sha256').update(token).digest('hex'),p_display_name:request.body.nomePublico||''});
  if(error)return alergenosError(reply,error);
  return reply.send({link:one(data),token});
});
app.post('/v1/portal/alergenos/links/revogar',{
  schema:{body:{type:'object',additionalProperties:false,required:['id'],properties:{id:{type:'string',format:'uuid'}}}},
  config:{rateLimit:{max:30,timeWindow:'15 minutes'}}
},async(request,reply)=>{
  requireWebOrigin(request);requireCsrf(request);
  const context=await requireWebSession(request,reply);
  const {error}=await context.supabase.rpc('revoke_allergen_public_link',{p_organization_id:context.account.organizacao.id,p_id:request.body.id});
  if(error)return alergenosError(reply,error);
  return reply.send({ok:true});
});
app.get('/v1/publico/alergenos/:token',{config:{rateLimit:{max:30,timeWindow:'1 minute'}}},async(request,reply)=>{
  reply.header('Referrer-Policy','no-referrer').header('X-Robots-Tag','noindex, nofollow');
  const indisponivel=()=>reply.code(404).send({erro:'Este link de alérgenos não está disponível. Peça à equipe o cartaz atualizado.'});
  const token=String(request.params.token||'');
  if(!/^[A-Za-z0-9_-]{43}$/.test(token))return indisponivel();
  const {data,error}=await client({},request.serviceSignal).rpc('public_allergen_matrix',{p_token_hash:createHash('sha256').update(token).digest('hex')});
  if(error){request.log.warn({err:{message:error.message,code:error.code}},'alérgenos públicos indisponíveis');return reply.code(503).send({erro:'Consulta indisponível agora. Tente de novo em instantes.'});}
  if(!data||typeof data!=='object')return indisponivel();
  return reply.send(alergenosDaPaginaPublica(data));
});

// Rastreio do lote pelo QR da etiqueta (/l/<id>, site/l/). Sem login, só o que a
// etiqueta já imprime; com login e acesso aos lotes da unidade, quem gerou cada
// etiqueta e o histórico (20261104100000_rastreio_do_lote).
app.get('/v1/publico/lote/:id',{config:{rateLimit:{max:30,timeWindow:'1 minute'}}},async(request,reply)=>{
  reply.header('Referrer-Policy','no-referrer').header('X-Robots-Tag','noindex, nofollow').header('Cache-Control','no-store');
  const indisponivel=()=>reply.code(404).send({erro:'Este lote não foi encontrado. Confira a etiqueta com a equipe da unidade.'});
  const id=String(request.params.id||'');
  if(!uuidText.test(id))return indisponivel();
  const {data,error}=await client({},request.serviceSignal).rpc('public_lot_summary',{p_lot_id:id.toLowerCase()});
  if(error){request.log.warn({err:{message:error.message,code:error.code}},'resumo público do lote indisponível');return reply.code(503).send({erro:'Consulta indisponível agora. Tente de novo em instantes.'});}
  if(!data||typeof data!=='object')return indisponivel();
  return reply.send(data);
});
app.get('/v1/portal/lote/:id/historico',async(request,reply)=>{
  requireWebOrigin(request);
  reply.header('Cache-Control','no-store');
  const id=String(request.params.id||'');
  if(!uuidText.test(id))throw invalidParameters('id precisa ser um uuid.');
  const context=await requireWebSession(request,reply);
  const {data,error}=await context.supabase.rpc('portal_lot_history',{p_lot_id:id.toLowerCase()});
  if(error){request.log.error({code:error.code},'Falha ao carregar o histórico do lote');throw Object.assign(new Error('O histórico do lote não está disponível.'),{statusCode:503});}
  if(!data||typeof data!=='object')return reply.code(404).send({erro:'Sua conta não tem acesso aos lotes desta unidade.'});
  return reply.send(data);
});

// Financeiro da consultoria (varredura G13): despesas, cobranças por mês a partir
// dos contratos, custo da hora técnica e margem por cliente. Só a gestão.
Object.assign(gestaoMensagens,{VALOR_INVALIDO:'Informe um valor válido em reais.',CATEGORIA_INVALIDA:'Escolha a categoria da despesa.',
  MES_INVALIDO:'Escolha o mês da cobrança.',MESES_INVALIDOS:'Escolha de 1 a 12 meses.',COBRANCA_INVALIDA:'Esta cobrança não corresponde ao contrato. Recarregue a página.',
  COBRANCA_FORA_DO_CONTRATO:'Este mês está fora da vigência do contrato.',RECEBIDO_MAIOR_QUE_PREVISTO:'O valor recebido passa do previsto. Ajuste o valor previsto (reajuste, multa) antes.',
  CLIENTE_COM_HISTORICO:'Este cliente tem contrato, horas ou lançamentos financeiros. Marque como inativo em vez de excluir.'});
app.get('/v1/portal/gestao/financeiro',{
  schema:{querystring:{type:'object',additionalProperties:false,properties:{meses:{type:'string',pattern:'^(?:[1-9]|1[0-2])$'}}}}
},async(request,reply)=>{
  requireWebOrigin(request);
  const context=await requireWebSession(request,reply);
  const {data,error}=await context.supabase.rpc('consultancy_finance',{p_organization_id:context.account.organizacao.id,p_months:Number(request.query.meses??6)});
  if(error)return gestaoError(reply,error);
  return reply.send({financeiro:one(data)});
});
gestaoSave('/v1/portal/gestao/despesas','save_consultancy_expense');
gestaoSave('/v1/portal/gestao/cobrancas','save_consultancy_receivable');
app.post('/v1/portal/gestao/financeiro/ajustes',{
  schema:{body:{type:'object',additionalProperties:false,required:['versaoBase','dados'],properties:{
    versaoBase:{type:'integer',minimum:0,maximum:Number.MAX_SAFE_INTEGER},dados:{type:'object'}
  }}},config:{rateLimit:{max:60,timeWindow:'15 minutes'}}
},async(request,reply)=>{
  requireWebOrigin(request);requireCsrf(request);
  const context=await requireWebSession(request,reply);
  const {data,error}=await context.supabase.rpc('save_consultancy_finance_settings',{p_organization_id:context.account.organizacao.id,p_base_version:request.body.versaoBase,p_body:request.body.dados});
  if(error)return gestaoError(reply,error);
  return reply.send({ajustes:one(data)});
});
app.post('/v1/portal/gestao/financeiro/excluir',{
  schema:{body:{type:'object',additionalProperties:false,required:['tipo','id','versaoBase'],properties:{
    tipo:{type:'string',enum:['despesa','cobranca']},id:{type:'string',format:'uuid'},versaoBase:{type:'integer',minimum:1,maximum:Number.MAX_SAFE_INTEGER}
  }}},config:{rateLimit:{max:60,timeWindow:'15 minutes'}}
},async(request,reply)=>{
  requireWebOrigin(request);requireCsrf(request);
  const context=await requireWebSession(request,reply);
  const {error}=await context.supabase.rpc('delete_consultancy_finance_record',{p_organization_id:context.account.organizacao.id,p_kind:request.body.tipo,p_id:request.body.id,p_base_version:request.body.versaoBase});
  if(error)return gestaoError(reply,error);
  return reply.send({ok:true});
});

// Revisão da ação corretiva (item 10): a gestão aprova ou devolve; quem decidiu vem da sessão.
const reviewMessages={NAO_ENCONTRADO:'A leitura não existe mais. Recarregue a página.',APROVACAO_SEM_ACAO:'Esta leitura ainda não tem ação corretiva.',
  APROVACAO_INVALIDA:'Escolha aprovar ou devolver.',MOTIVO_OBRIGATORIO:'Explique o que precisa ser feito (3 a 300 caracteres).'};
const reviewError=(reply,error)=>{
  if(error.code==='42501')return reply.code(403).send({erro:'Só a responsável técnica ou a nutricionista aprova ações corretivas.'});
  if(error.code==='40001')return reply.code(409).send({erro:'Outra pessoa já decidiu sobre esta ação. Recarregue a página.'});
  return reply.code(400).send({erro:reviewMessages[error.message]||'Não foi possível registrar a decisão.'});
};
const reviewSchema={schema:{body:{type:'object',additionalProperties:false,required:['registroId','versaoBase','decisao'],properties:{
  registroId:{type:'string',format:'uuid'},versaoBase:{type:'integer',minimum:0,maximum:Number.MAX_SAFE_INTEGER},
  decisao:{type:'string',enum:['APROVADA','DEVOLVIDA']},motivo:{type:'string',maxLength:300}
}}},config:{rateLimit:{max:120,timeWindow:'15 minutes'}}};
const review=(supabase,organizationId,body)=>supabase.rpc('review_corrective_action',{p_organization_id:organizationId,p_record_id:body.registroId,p_base_version:body.versaoBase,p_decision:body.decisao,p_reason:body.motivo||''});
app.post('/v1/portal/temperaturas/revisao',reviewSchema,async(request,reply)=>{
  requireWebOrigin(request);requireCsrf(request);
  const context=await requireWebSession(request,reply);
  const {data,error}=await review(context.supabase,context.account.organizacao.id,request.body);
  if(error)return reviewError(reply,error);
  return reply.send({revisao:one(data)});
});

// O app usa as mesmas preferências, com o token do aparelho.
const mobileAccount=async(request)=>{
  const context=await requireBearer(request);
  const account=await accountFor(context.supabase,context.user);
  if(!account.organizacao?.id)throw Object.assign(new Error('Esta conta não tem uma organização ativa.'),{statusCode:403});
  return {supabase:context.supabase,organizationId:account.organizacao.id};
};
app.get('/v1/fornecedores',async(request,reply)=>{
  const {supabase,organizationId}=await mobileAccount(request);
  const {data,error}=await supabase.rpc('organization_suppliers',{p_organization_id:organizationId});
  if(error)return gestaoError(reply,error);
  return reply.send({fornecedores:Array.isArray(data)?data:[]});
});
app.get('/v1/revisoes-de-acao',async(request,reply)=>{
  const {supabase,organizationId}=await mobileAccount(request);
  const {data,error}=await supabase.rpc('corrective_action_reviews',{p_organization_id:organizationId});
  if(error)return reviewError(reply,error);
  return reply.send({revisoes:Array.isArray(data)?data:[]});
});
app.post('/v1/revisoes-de-acao',reviewSchema,async(request,reply)=>{
  const {supabase,organizationId}=await mobileAccount(request);
  const {data,error}=await review(supabase,organizationId,request.body);
  if(error)return reviewError(reply,error);
  return reply.send({revisao:one(data)});
});
app.get('/v1/avisos',async(request,reply)=>{
  const {supabase,organizationId}=await mobileAccount(request);
  const {data,error}=await supabase.rpc('my_notification_preferences',{p_organization_id:organizationId});
  if(error){request.log.warn({err:{message:error.message,code:error.code}},'preferências de aviso indisponíveis');throw Object.assign(new Error('Preferências indisponíveis.'),{statusCode:503});}
  return reply.send({avisos:avisos(data)});
});
app.post('/v1/avisos',{
  schema:{body:{type:'object',additionalProperties:false,required:['temperatura','validades','semanal'],properties:{
    temperatura:{type:'boolean'},validades:{type:'boolean'},semanal:{type:'boolean'}
  }}},config:{rateLimit:{max:30,timeWindow:'15 minutes'}}
},async(request,reply)=>{
  const {supabase,organizationId}=await mobileAccount(request);
  const {data,error}=await supabase.rpc('save_my_notification_preferences',{p_organization_id:organizationId,p_body:request.body});
  if(error)return reply.code(error.code==='42501'?403:400).send({erro:'Não foi possível salvar suas preferências de aviso.'});
  return reply.send({avisos:avisos(data)});
});

// Mural de avisos (item 11 da onda 3): a gestão publica avisos e quem recebe
// confirma a leitura.
const muralMensagens={TITULO_OBRIGATORIO:'Dê um título ao aviso (2 a 120 caracteres).',TEXTO_OBRIGATORIO:'Escreva o texto do aviso.',
  UNIDADE_INVALIDA:'Escolha uma unidade ativa desta organização.',VALIDADE_PASSADA:'A data de validade já passou. Escolha hoje ou uma data futura.',
  IMPORTANTE_INVALIDO:'Revise a marcação de aviso importante.',DATA_INVALIDA:'Informe uma data válida (até 30 dias atrás ou um ano à frente).',
  AVISO_ENCERRADO:'Este aviso foi encerrado ou venceu.',NAO_E_DESTINATARIO:'Este aviso não é para o seu perfil ou unidade.',
  TEXTO_INVALIDO:'Remova caracteres especiais do texto.',
  TEXTO_LONGO:'Um dos textos passou do limite.',NAO_ENCONTRADO:'O registro não existe mais. Recarregue a página.'};
const muralError=(reply,error,area)=>{
  if(error.code==='42501')return reply.code(403).send({erro:'Só a gestão da conta publica e encerra avisos.'});
  if(error.code==='40001')return reply.code(409).send({erro:area==='leitura'?'O aviso foi alterado. Abra de novo para ler a versão atual.':'Outra pessoa alterou este registro. Recarregue antes de salvar.'});
  return reply.code(400).send({erro:muralMensagens[error.message]||'Não foi possível salvar. Revise os dados.'});
};
const idVersao={type:'object',additionalProperties:false,required:['id','versaoBase'],properties:{
  id:{type:'string',format:'uuid'},versaoBase:{type:'integer',minimum:0,maximum:Number.MAX_SAFE_INTEGER}}};
const idDadosVersao={type:'object',additionalProperties:false,required:['id','versaoBase','dados'],properties:{
  id:{type:'string',format:'uuid'},versaoBase:{type:'integer',minimum:0,maximum:Number.MAX_SAFE_INTEGER},dados:{type:'object'}}};
const leituraBody={type:'object',additionalProperties:false,required:['id','versao'],properties:{
  id:{type:'string',format:'uuid'},versao:{type:'integer',minimum:1,maximum:Number.MAX_SAFE_INTEGER}}};
const portalRoute=(method,path,schema,handler)=>app.route({method,url:path,schema,config:{rateLimit:{max:120,timeWindow:'15 minutes'}},handler:async(request,reply)=>{
  requireWebOrigin(request);if(method!=='GET')requireCsrf(request);
  const context=await requireWebSession(request,reply);
  return handler(request,reply,{supabase:context.supabase,organizationId:context.account.organizacao.id});
}});
const mobileRoute=(method,path,schema,handler)=>app.route({method,url:path,schema,config:{rateLimit:{max:120,timeWindow:'15 minutes'}},handler:async(request,reply)=>
  handler(request,reply,await mobileAccount(request))});
const lerMural=async(request,reply,{supabase,organizationId})=>{
  const {data,error}=await supabase.rpc('notice_board',{p_organization_id:organizationId});
  if(error)return muralError(reply,error,'mural');
  return reply.send({mural:one(data)});
};
const confirmarLeitura=async(request,reply,{supabase,organizationId})=>{
  const {data,error}=await supabase.rpc('confirm_notice_read',{p_organization_id:organizationId,p_id:request.body.id,p_version:request.body.versao});
  if(error)return muralError(reply,error,'leitura');
  return reply.send({leitura:one(data)});
};
portalRoute('GET','/v1/portal/mural',undefined,lerMural);
portalRoute('POST','/v1/portal/mural/avisos',{body:idDadosVersao},async(request,reply,{supabase,organizationId})=>{
  const {data,error}=await supabase.rpc('save_notice',{p_organization_id:organizationId,p_id:request.body.id,p_base_version:request.body.versaoBase,p_body:request.body.dados});
  if(error)return muralError(reply,error,'mural');
  return reply.send({aviso:one(data)});
});
portalRoute('POST','/v1/portal/mural/encerrar',{body:idVersao},async(request,reply,{supabase,organizationId})=>{
  const {data,error}=await supabase.rpc('archive_notice',{p_organization_id:organizationId,p_id:request.body.id,p_base_version:request.body.versaoBase});
  if(error)return muralError(reply,error,'mural');
  return reply.send({aviso:one(data)});
});
portalRoute('POST','/v1/portal/mural/lido',{body:leituraBody},confirmarLeitura);
mobileRoute('GET','/v1/mural',undefined,lerMural);
mobileRoute('POST','/v1/mural/lido',{body:leituraBody},confirmarLeitura);
// Manutenção, chamados e calibração por equipamento (varredura G9): api/src/manutencao.js.
registerManutencao({portalRoute,mobileRoute});
// Rotinas da equipe com cobrança (varredura G18): api/src/rotinas.js.
registerRotinas({portalRoute,mobileRoute});

// Treinamentos (item 12): cursos curtos com questionário. A pessoa manda só as
// respostas; o banco tem o gabarito, calcula a nota, decide a aprovação e a
// validade, e grava sempre para quem está na sessão. A gestão atribui e vê a
// situação de todos; o cliente vê a das unidades dele; a equipe, a própria.
const treinamentoMensagens={CURSO_INVALIDO:'Este curso não existe nesta versão. Atualize a página ou o app.',
  RESPOSTAS_INCOMPLETAS:'Responda todas as perguntas antes de enviar.',RESPOSTAS_INVALIDAS:'Revise as respostas e envie de novo.',
  TENTATIVA_REPETIDA:'Esta tentativa já foi registrada com outras respostas. Comece o questionário de novo.',TENTATIVA_INVALIDA:'Comece o questionário de novo.',
  DESTINO_INVALIDO:'Escolha uma pessoa ou uma unidade.',PESSOA_INVALIDA:'Escolha uma pessoa ativa da equipe da cozinha.',
  UNIDADES_INVALIDAS:'Escolha uma unidade ativa desta organização.',PRAZO_INVALIDO:'O prazo não pode ser uma data que já passou.',DATA_INVALIDA:'Informe uma data válida.',
  JA_ATRIBUIDO:'Este curso já está atribuído a esse destino.',ATRIBUICAO_IMUTAVEL:'Depois de criada, a atribuição muda só o prazo.',
  NAO_ENCONTRADO:'A atribuição não existe mais. Recarregue a página.'};
const treinamentoError=(reply,error)=>{
  if(error.code==='42501')return reply.code(403).send({erro:'Seu perfil não tem acesso a esta parte dos treinamentos.'});
  if(error.code==='40001')return reply.code(409).send({erro:'Outra pessoa alterou esta atribuição. Recarregue antes de salvar.'});
  if(error.message==='TENTATIVA_REPETIDA')return reply.code(409).send({erro:treinamentoMensagens.TENTATIVA_REPETIDA});
  return reply.code(400).send({erro:treinamentoMensagens[error.message]||'Não foi possível salvar. Revise os dados.'});
};
// Só respostas: nenhum campo de nota, aprovação ou data entra (additionalProperties falso).
const tentativaBody={type:'object',additionalProperties:false,required:['id','cursoId','cursoVersao','respostas'],properties:{
  id:{type:'string',format:'uuid'},cursoId:{type:'string',pattern:'^[a-z0-9-]{3,60}$'},cursoVersao:{type:'integer',minimum:1,maximum:1000},
  respostas:{type:'object',maxProperties:50,propertyNames:{pattern:'^[a-z0-9-]{1,40}$'},additionalProperties:{type:'integer',minimum:0,maximum:9}}}};
const enviarTentativa=async(supabase,organizationId,body,reply)=>{
  const {data,error}=await supabase.rpc('submit_training_attempt',{p_organization_id:organizationId,p_id:body.id,p_course_id:body.cursoId,p_course_version:body.cursoVersao,p_answers:body.respostas});
  if(error)return treinamentoError(reply,error);
  return reply.send({resultado:one(data)});
};
const meusTreinamentos=async(supabase,organizationId,reply)=>{
  const {data,error}=await supabase.rpc('my_trainings',{p_organization_id:organizationId});
  if(error)return treinamentoError(reply,error);
  return reply.send({treinamentos:one(data)});
};
app.get('/v1/portal/treinamentos',async(request,reply)=>{
  requireWebOrigin(request);
  const context=await requireWebSession(request,reply);
  const {data,error}=await context.supabase.rpc('training_overview',{p_organization_id:context.account.organizacao.id});
  if(error)return treinamentoError(reply,error);
  return reply.send({treinamentos:one(data)});
});
app.get('/v1/portal/treinamentos/meus',async(request,reply)=>{
  requireWebOrigin(request);
  const context=await requireWebSession(request,reply);
  return meusTreinamentos(context.supabase,context.account.organizacao.id,reply);
});
app.post('/v1/portal/treinamentos/tentativas',{schema:{body:tentativaBody},config:{rateLimit:{max:60,timeWindow:'15 minutes'}}},async(request,reply)=>{
  requireWebOrigin(request);requireCsrf(request);
  const context=await requireWebSession(request,reply);
  return enviarTentativa(context.supabase,context.account.organizacao.id,request.body,reply);
});
app.post('/v1/portal/treinamentos/atribuicoes',{
  schema:{body:{type:'object',additionalProperties:false,required:['id','versaoBase','dados'],properties:{
    id:{type:'string',format:'uuid'},versaoBase:{type:'integer',minimum:0,maximum:Number.MAX_SAFE_INTEGER},
    dados:{type:'object',additionalProperties:false,required:['cursoId'],properties:{
      cursoId:{type:'string',maxLength:60},pessoaId:{anyOf:[{type:'string',format:'uuid'},{type:'null'}]},
      unidadeId:{anyOf:[{type:'string',format:'uuid'},{type:'null'}]},prazo:{anyOf:[{type:'string',maxLength:10},{type:'null'}]}}}
  }}},config:{rateLimit:{max:200,timeWindow:'15 minutes'}}
},async(request,reply)=>{
  requireWebOrigin(request);requireCsrf(request);
  const context=await requireWebSession(request,reply);
  const {data,error}=await context.supabase.rpc('save_training_assignment',{p_organization_id:context.account.organizacao.id,p_id:request.body.id,p_base_version:request.body.versaoBase,p_body:request.body.dados});
  if(error)return treinamentoError(reply,error);
  return reply.send({atribuicao:one(data)});
});
app.post('/v1/portal/treinamentos/atribuicoes/excluir',{
  schema:{body:{type:'object',additionalProperties:false,required:['id','versaoBase'],properties:{
    id:{type:'string',format:'uuid'},versaoBase:{type:'integer',minimum:1,maximum:Number.MAX_SAFE_INTEGER}}}},
  config:{rateLimit:{max:120,timeWindow:'15 minutes'}}
},async(request,reply)=>{
  requireWebOrigin(request);requireCsrf(request);
  const context=await requireWebSession(request,reply);
  const {error}=await context.supabase.rpc('remove_training_assignment',{p_organization_id:context.account.organizacao.id,p_id:request.body.id,p_base_version:request.body.versaoBase});
  if(error)return treinamentoError(reply,error);
  return reply.send({ok:true});
});
app.get('/v1/treinamentos',async(request,reply)=>{
  const {supabase,organizationId}=await mobileAccount(request);
  return meusTreinamentos(supabase,organizationId,reply);
});
app.post('/v1/treinamentos/tentativas',{schema:{body:tentativaBody},config:{rateLimit:{max:60,timeWindow:'15 minutes'}}},async(request,reply)=>{
  const {supabase,organizationId}=await mobileAccount(request);
  return enviarTentativa(supabase,organizationId,request.body,reply);
});

app.get('/v1/portal/resumo-semanal/previa',async(request,reply)=>{
  requireWebOrigin(request);
  const context=await requireWebSession(request,reply);
  const {data,error}=await context.supabase.rpc('weekly_digest_preview',{p_organization_id:context.account.organizacao.id});
  if(error?.code==='42501')return reply.code(403).send({erro:'Só a gestão da conta vê a prévia do resumo semanal.'});
  if(error){request.log.warn({err:{message:error.message,code:error.code}},'prévia do resumo indisponível');throw Object.assign(new Error('Prévia indisponível.'),{statusCode:503});}
  const resumo=Array.isArray(data)?data[0]:data;
  const email=renderizar({tipo:'resumo_semanal',email:'',organizacao:context.account.organizacao.nome||'sua organização',resumo,url:'#dashboard'});
  return reply.send({resumo,assunto:email.assunto});
});

app.get('/v1/portal/identidade/logo',async(request,reply)=>{
  requireWebOrigin(request);
  const context=await requireWebSession(request,reply);
  return sendIdentityLogo(context.supabase,context.account.organizacao.id,request,reply);
});

app.get('/v1/identidade/logo',async(request,reply)=>{
  const {supabase,user}=await requireBearer(request);
  const account=await accountFor(supabase,user);
  if(!account.organizacao?.id)throw Object.assign(new Error('Esta conta não tem uma organização ativa.'),{statusCode:403});
  return sendIdentityLogo(supabase,account.organizacao.id,request,reply);
});

app.post('/v1/portal/alteracao',{
  schema:{body:{
    type:'object',additionalProperties:false,
    required:['id','entidade','registroId','tipo','corpo','criadaEmMillis'],
    properties:{
      id:{type:'string',minLength:1,maxLength:128},
      entidade:{type:'string',minLength:1,maxLength:80},
      registroId:{type:'string',minLength:1,maxLength:128},
      tipo:{type:'string',minLength:1,maxLength:80},
      corpo:{type:'string',maxLength:262144},
      criadaEmMillis:{type:'integer',minimum:0,maximum:4102444800000},
      versaoBase:{anyOf:[{type:'integer',minimum:0},{type:'null'}]}
    }
  }}
},async(request,reply)=>{
  requireWebOrigin(request);
  requireCsrf(request);
  const context=await requireWebSession(request,reply);
  const [change]=sanitizeChanges([request.body],context.user);
  let body;
  try{body=JSON.parse(change.corpo);}catch{throw Object.assign(new Error('O corpo da alteração precisa ser um objeto JSON.'),{statusCode:400});}
  if(!body||typeof body!=='object'||Array.isArray(body))throw Object.assign(new Error('O corpo da alteração precisa ser um objeto JSON.'),{statusCode:400});
  // Snapshots display these business fields in the client. Derive them from the
  // verified account so a browser cannot impersonate another organization member.
  if(Object.hasOwn(body,'autorId'))body.autorId=context.user.id;
  if(Object.hasOwn(body,'autorNome'))body.autorNome=context.account.nome;
  if(Object.hasOwn(body,'autorRegistro'))body.autorRegistro=context.account.registroProfissional;
  if(body.baixaMotivo){body.baixaAutorId=context.user.id;body.baixaAutorNome=context.account.nome;}
  change.corpo=JSON.stringify(body);
  // The portal RPC derives its actor from auth.uid() and rejects any external
  // actor field. The mobile sanitizer adds that field for the sync contract.
  delete change.autorId;
  const {data,error}=await context.supabase.rpc('apply_portal_change',{p_change:change});
  if(error){
    const billingError=subscriptionRpcError(error);if(billingError)throw billingError;
    request.log.error({code:error.code},'Falha ao aplicar alteração do portal');
    const statusCode=error.code==='28000'?401:error.code==='42501'?403:error.code==='40001'?409:400;
    throw Object.assign(new Error('Não foi possível salvar a alteração.'),{statusCode});
  }
  const result=Array.isArray(data)?data[0]:data;
  const response={aceitos:result?.aceitos||[],recusados:result?.recusados||[]};
  const reasonSet=new Set(response.recusados.map(item=>item?.motivo));
  // ROTEIRO_INVALIDO, ROTEIRO_PUBLICADO_IMUTAVEL, ROTEIRO_VERSAO_INVALIDA e
  // RESPOSTA_INCOERENTE são contrato quebrado: 422, como as demais recusas.
  const status=reasonSet.has('VERSAO_CONFLITANTE')||reasonSet.has('VERSAO_BASE_AUSENTE')
    ?409:reasonSet.has('SEM_PERMISSAO')||reasonSet.has('PERFIL_SEM_PERMISSAO')?403:reasonSet.has('ASSINATURA_NECESSARIA')?402:response.recusados.length?422:200;
  return reply.code(status).send(response);
});

async function documentFor(context,id){
  const {data,error}=await context.supabase.from('accessible_synced_records').select('record_id,organization_id,unit_id,body,version')
    .eq('record_id',id).eq('entity','documento').eq('organization_id',context.account.organizacao?.id).eq('is_deleted',false).maybeSingle();
  if(error||!data)throw Object.assign(new Error('Documento indisponível para esta conta.'),{statusCode:404});
  return data;
}
const documentParams={type:'object',required:['id'],properties:{id:{type:'string',format:'uuid'}}};
app.get('/v1/documentos/:id/arquivo',{schema:{params:documentParams},config:{rateLimit:{max:30,timeWindow:'1 minute'}}},async(request,reply)=>{
  const context=await requireBearer(request);
  context.account=await accountFor(context.supabase,context.user);
  const document=await documentFor(context,request.params.id);
  const prefix=`${document.organization_id}/${document.unit_id}/${document.record_id}/`,path=document.body.arquivoCaminho;
  if(typeof path!=='string'||!path.startsWith(prefix)||!/^[0-9a-f]{32}\.pdf$/.test(path.slice(prefix.length)))return reply.code(404).send({erro:'PDF ainda não disponível para este documento.'});
  const {data,error}=await context.supabase.storage.from('saniflow-documentos').download(path);
  if(error||!data)return reply.code(404).send({erro:'PDF indisponível para esta conta.'});
  if(data.size>10*1024*1024)return reply.code(413).send({erro:'PDF excede o limite de 10 MB.'});
  return reply.header('Cache-Control','no-store').header('X-Saniflow-File-Revision',createHash('sha256').update(path).digest('hex')).header('Content-Disposition','attachment; filename="documento.pdf"')
    .type('application/pdf').send(Buffer.from(await data.arrayBuffer()));
});
app.post('/v1/portal/documentos/:id/arquivo',{
  bodyLimit:15*1024*1024,config:{rateLimit:{max:8,timeWindow:'15 minutes'}},
  // A5: origem, CSRF e sessão antes de ler o corpo de até 15 MB.
  onRequest:async(request,reply)=>{
    requireWebOrigin(request);requireCsrf(request);
    request.documentContext=await requireWebSession(request,reply);
  },
  schema:{params:documentParams,body:{...jsonObject,required:['conteudo','nome'],properties:{
    conteudo:{type:'string',minLength:8,maxLength:13981016,pattern:'^[A-Za-z0-9+/]+={0,2}$'},
    nome:{type:'string',minLength:1,maxLength:160}
  }}}
},async(request,reply)=>{
  const context=request.documentContext;
  let sessionId=context.sessionId||context.session?.session_id;
  try{sessionId ||=JSON.parse(Buffer.from(context.session.access_token.split('.')[1],'base64url').toString('utf8')).session_id;}catch{}
  return storeDocumentPdf(context,sessionId,request,reply);
});
// O app envia o PDF do documento pela mesma validação e aprovação do portal,
// com o token do profissional (contrato: documento criado no app). Foto vira
// PDF de uma página no próprio app; o servidor guarda só PDF.
app.post('/v1/documentos/:id/arquivo',{
  bodyLimit:15*1024*1024,config:{rateLimit:{max:8,timeWindow:'15 minutes'}},
  // A5: o token e a conta são conferidos antes de ler o corpo.
  onRequest:async request=>{
    const context=await requireBearer(request);
    context.account=await accountFor(context.supabase,context.user);
    request.documentContext=context;
  },
  schema:{params:documentParams,body:{...jsonObject,required:['conteudo','nome'],properties:{
    conteudo:{type:'string',minLength:8,maxLength:13981016,pattern:'^[A-Za-z0-9+/]+={0,2}$'},
    nome:{type:'string',minLength:1,maxLength:160}
  }}}
},async(request,reply)=>{
  const context=request.documentContext;
  let sessionId=context.sessionId;
  try{sessionId ||=JSON.parse(Buffer.from(context.token.split('.')[1],'base64url').toString('utf8')).session_id;}catch{}
  return storeDocumentPdf(context,sessionId,request,reply);
});
async function storeDocumentPdf(context,sessionId,request,reply){
  const document=await documentFor(context,request.params.id);
  if(!documentStore)return reply.code(503).send({erro:'O envio de documentos está indisponível. Tente novamente em alguns minutos.'});
  if(typeof sessionId!=='string'||!/^[0-9a-f-]{36}$/i.test(sessionId))throw Object.assign(new Error('Sessão inválida ou expirada.'),{statusCode:401});
  const content=await validatedPdf(request.body.conteudo,request.body.nome);
  const sha256=createHash('sha256').update(content).digest('hex');
  const nome=request.body.nome.replace(/[\x00-\x1f\x7f/\\]/g,'_');
  const approval={actorId:context.user.id,organizationId:document.organization_id,unitId:document.unit_id,recordId:document.record_id,sessionId,sha256};
  // PDF repetido: o mesmo arquivo (hash) para o mesmo documento reaproveita o
  // objeto já aprovado, com a mesma conferência de sessão e permissão.
  const existing=documentStore.existing?await documentStore.existing(approval):null;
  if(existing)return reply.code(200).send({caminho:existing,nome,reaproveitado:true});
  const path=`${document.organization_id}/${document.unit_id}/${document.record_id}/${randomBytes(16).toString('hex')}.pdf`;
  const {error}=await context.supabase.storage.from('saniflow-documentos').upload(path,content,{contentType:'application/pdf',upsert:false});
  if(error)return reply.code(403).send({erro:'Não foi possível enviar o PDF. Confira sua permissão e a configuração do armazenamento.'});
  await documentStore.approve({...approval,path});
  return reply.code(201).send({caminho:path,nome});
}
app.post('/v1/portal/documentos/:id/download',{schema:{params:documentParams,body:jsonObject}},async(request,reply)=>{
  requireWebOrigin(request);requireCsrf(request);
  const context=await requireWebSession(request,reply),document=await documentFor(context,request.params.id);
  const path=document.body.arquivoCaminho,prefix=`${document.organization_id}/${document.unit_id}/${document.record_id}/`;
  if(typeof path!=='string'||!path.startsWith(prefix)||!new RegExp('^[0-9a-f]{32}\\.pdf$').test(path.slice(prefix.length)))return reply.code(404).send({erro:'Este documento ainda não tem um PDF disponível.'});
  const {data,error}=await context.supabase.storage.from('saniflow-documentos').createSignedUrl(path,60,{download:true});
  if(error||!data?.signedUrl)return reply.code(404).send({erro:'O arquivo não está disponível. Atualize o acervo e tente novamente.'});
  return reply.header('Cache-Control','no-store').send({url:data.signedUrl,expiraEmSegundos:60});
});

await registerEvidence(app,{evidenceStore,requireBearer,requireWebSession,requireWebOrigin,requireCsrf});
await registerStripe(app,{env,requireWebSession,requireWebOrigin,requireCsrf,
  stripeClient:stripeClientImplementation,billingStore:billingStoreImplementation});

app.setErrorHandler((error,request,reply)=>{
  if(reply.sent)return;
  let status=Number.isInteger(error.statusCode)&&error.statusCode>=400&&error.statusCode<600?error.statusCode:500;
  // Banco ou pool indisponível (tarefa 3): 503 com Retry-After, nunca 500. A
  // rota pode ter trocado o erro do banco por uma mensagem própria; o sinal da
  // requisição guarda que o banco falhou.
  if(status>=500&&(databaseUnavailable(error)||wasUnavailable(request.serviceSignal))){
    request.log.warn({name:error.name},'Banco indisponível');
    reply.header('Retry-After','2');
    return reply.code(503).send({erro:'O serviço está indisponível no momento. Tente de novo em instantes.',codigo:'BANCO_INDISPONIVEL'});
  }
  if(error.expor===true&&status===503)return reply.code(503).send({erro:error.message,codigo:error.codigo});
  if(status>=500)request.log.error({name:error.name},'Falha inesperada na API');
  if(error.validation&&weakPasswordValidation(error,request))return reply.code(400).send({erro:passwordRule,codigo:'SENHA_FRACA'});
  const message=error.code==='FST_ERR_HANDLER_TIMEOUT'?'O serviço demorou para responder. Tente novamente.':status>=500?'Serviço temporariamente indisponível.':error.validation?'Revise os campos enviados.':error.message;
  const codigo=status<500&&typeof error.codigo==='string'?error.codigo:error.validation?'DADOS_INVALIDOS':undefined;
  return reply.code(status).send(codigo?{erro:message,codigo}:{erro:message});
});
// B1: senha que não cumpre a regra, em rota que define senha (o campo usa
// strongPasswordSchema), vira SENHA_FRACA, não "revise os campos".
function weakPasswordValidation(error,request){
  if(error.validationContext!=='body')return false;
  const properties=request.routeOptions?.schema?.body?.properties||{};
  return error.validation.some(item=>{
    const field=String(item.instancePath||'').replace(/^\//,'');
    return properties[field]?.pattern===strongPasswordPattern&&['pattern','minLength','maxLength'].includes(item.keyword);
  });
}
// P5: 404 próprio, em JSON, sem o formato padrão do Fastify (que repete o caminho).
app.setNotFoundHandler({preHandler:app.rateLimit?app.rateLimit({max:60,timeWindow:'1 minute'}):undefined},(request,reply)=>reply.code(404).send({erro:'Recurso não encontrado.',codigo:'NAO_ENCONTRADO'}));

return app;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const app=await buildApp();
  const port=Number(process.env.API_PORT||8080),host=process.env.API_HOST||'0.0.0.0';
  await app.listen({port,host});
  // Dois Workers de PDF prontos antes do primeiro envio (pdf-validation.js).
  warmPdfValidation();
  let closing=false;
  const shutdown=async()=>{
    if(closing)return;
    closing=true;
    const deadline=setTimeout(()=>process.exit(1),15000).unref();
    try{await app.close();clearTimeout(deadline);}
    catch{app.log.error('Falha ao encerrar a API');process.exitCode=1;}
  };
  process.once('SIGTERM',shutdown);
  process.once('SIGINT',shutdown);
}
