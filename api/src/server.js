import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { postgresBackend } from './postgres/backend.js';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { validateEnvironment } from './environment.js';
import { bindRequestSignal } from './network.js';
import { accountLimiter } from './account-limit.js';
import { validatedPdf } from './pdf-validation.js';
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

export async function buildApp({env=process.env,logger,fetchImplementation=globalThis.fetch,stripeClientImplementation,billingStoreImplementation,stripeReadinessImplementation,documentStoreImplementation,evidenceStoreImplementation,localMemberRoutes=false,backendImplementation,environmentValidator=validateEnvironment,globalRateLimitMax=120}={}){
environmentValidator(env);
const backend=backendImplementation??await postgresBackend(env);
const webOrigins=new Set((env.WEB_ORIGINS||'https://app.bopra.example').split(',').map(value=>value.trim()).filter(Boolean));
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

if(!secureCookies&&env.NODE_ENV==='production')throw new Error('COOKIE_SECURE precisa ser true em produção.');
if(!Number.isInteger(port)||port<1||port>65535)throw new Error('API_PORT inválida.');

const client=backend.createClient;

const app=Fastify({
  bodyLimit:512*1024,
  ajv:{customOptions:{removeAdditional:false,coerceTypes:false}},
  logger:logger??{serializers:{req:request=>({method:request.method,url:request.url?.split('?')[0]?.replace(/(\/v1\/files\/ticket\/).*/, '$1[redacted]'),remoteAddress:request.ip})},redact:['req.headers.authorization','req.headers.cookie','req.body.senha','req.body.renovacao','req.body.tokenHash','req.body.conteudo','res.headers.set-cookie']},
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
    return callback(Object.assign(new Error('Origem não permitida.'),{statusCode:403}),false);
  }
});
await app.register(rateLimit,{global:true,max:globalRateLimitMax,timeWindow:'1 minute',errorResponseBuilder:()=>({statusCode:429,message:'Muitas requisições. Aguarde e tente novamente.'})});

const jsonObject={type:'object',additionalProperties:false};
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
const signInSchema={body:{...jsonObject,required:['email','senha'],properties:{email:{type:'string',minLength:3,maxLength:254,pattern:'^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$'},senha:{type:'string',minLength:8,maxLength:128}}}};
const limitLoginAccount=accountLimiter();
const loginPreHandler=async(request,reply)=>limitLoginAccount(request,reply);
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

async function accountFor(supabase,user){
  // Uma consulta determina perfil e tenant no mesmo snapshot do banco.
  const {data,error}=await supabase.rpc('account_context');
  if(error)throw Object.assign(new Error(error.code==='28000'?'Sessão inválida ou expirada.':'Não foi possível carregar o perfil autenticado.'),{statusCode:error.code==='28000'?401:503});
  const account=Array.isArray(data)?data[0]:data;
  if(!account||account.id!==user.id||!account.organizacao?.id||!['responsavelTecnica','nutricionista','equipeCozinha','cliente'].includes(account.perfil))throw Object.assign(new Error('Acesso não habilitado para esta conta.'),{statusCode:403});
  return {id:user.id,nome:account.nome,email:user.email||'',perfil:account.perfil,
    registroProfissional:account.registroProfissional??null,organizacao:account.organizacao};
}

async function requireBearer(request){
  const header=request.headers.authorization||'';
  const match=header.match(/^Bearer ([A-Za-z0-9._~-]{20,8192})$/);
  if(!match)throw Object.assign(new Error('Autenticação necessária.'),{statusCode:401});
  const token=match[1];
  const supabase=client({Authorization:`Bearer ${token}`},request.serviceSignal);
  const {data,error}=await supabase.auth.getUser(token);
  if(error||!data?.user)throw Object.assign(new Error('Sessão inválida ou expirada.'),{statusCode:401});
  return {supabase,user:data.user,token,sessionId:data.sessionId};
}

async function requireWebSession(request,reply){
  const access=request.cookies[COOKIE_ACCESS];
  const refresh=request.cookies[COOKIE_REFRESH];
  if(!access||!refresh){clearAuthCookies(reply);throw Object.assign(new Error('Sessão encerrada.'),{statusCode:401});}
  const supabase=client({},request.serviceSignal);
  const {data,error}=await supabase.auth.setSession({access_token:access,refresh_token:refresh});
  if(error||!data?.session){clearAuthCookies(reply);throw Object.assign(new Error('Sessão encerrada.'),{statusCode:401});}
  const session=data.session;
  const {data:verified,error:verifyError}=await supabase.auth.getUser(session.access_token);
  if(verifyError||!verified?.user){clearAuthCookies(reply);throw Object.assign(new Error('Sessão encerrada.'),{statusCode:401});}
  authCookies(reply,session);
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
    renovacao:session.refresh_token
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
function localDate(value){
  if(value==null||value==='')return '';
  if(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}/.test(value))return value.slice(0,10);
  const numeric=typeof value==='number'||/^\d+$/.test(String(value))?Number(value):Date.parse(String(value));
  const date=new Date(numeric);
  return Number.isFinite(date.getTime())?new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(date):'';
}
function localTime(value){
  if(value==null||value==='')return '—';
  const numeric=typeof value==='number'||/^\d+$/.test(String(value))?Number(value):Date.parse(String(value));
  const date=new Date(numeric);
  return Number.isFinite(date.getTime())?new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',hour12:false}).format(date):'—';
}
function roleLabel(value){return ({responsavelTecnica:'Responsável técnica',nutricionista:'Nutricionista',equipeCozinha:'Equipe da cozinha',cliente:'Cliente'})[value]||'Cliente';}
function portalStatus(value){
  const normalized=String(value||'').toUpperCase();
  if(['ENCERRADA','SINCRONIZADA','CONCLUIDA','CONCLUÍDA'].includes(normalized))return 'Concluído';
  if(['EM_ANDAMENTO','EM ANDAMENTO'].includes(normalized))return 'Em andamento';
  if(['ABERTA','PENDENTE','RASCUNHO'].includes(normalized))return 'Pendente';
  return value||'Sem informação';
}

const RDC216_ITEMS=[
  ["Edificação e instalações","Piso, parede e teto","Piso, parede e teto estão íntegros, laváveis, sem infiltração, bolor, descascamento ou trinca."],
  ["Edificação e instalações","Iluminação e luminárias","A iluminação é adequada à atividade e as luminárias sobre a área de manipulação são protegidas contra explosão e queda acidental."],
  ["Edificação e instalações","Ventilação e fluxo de ar","A ventilação garante conforto térmico e o fluxo de ar não incide diretamente sobre o alimento. Equipamentos de climatização recebem manutenção com registro."],
  ["Edificação e instalações","Lavatório exclusivo para mãos","Existe lavatório exclusivo para higiene das mãos na área de manipulação, em posição estratégica, com sabonete líquido, antisséptico, papel-toalha não reciclado e lixeira sem contato manual."],
  ["Higienização","Frequência e procedimento de higienização","As instalações, os equipamentos, os móveis e os utensílios são higienizados na frequência definida no POP, e o procedimento está descrito e disponível."],
  ["Higienização","Produtos saneantes regularizados","Os produtos saneantes são regularizados pelo Ministério da Saúde, estão identificados e guardados fora da área de manipulação."],
  ["Higienização","Higienização de hortifrúti","A higienização de frutas, legumes e verduras segue procedimento com produto e tempo de contato definidos, com registro do preparo da solução."],
  ["Higienização","Bancadas e superfícies de contato","Bancadas, tábuas e superfícies em contato direto com o alimento estão íntegras, sem ranhura profunda, e são higienizadas entre preparações."],
  ["Controle de pragas","Ausência de vetores e pragas","Não há vestígio de praga ou vetor na área de manipulação, no estoque ou na área de resíduos."],
  ["Controle de pragas","Barreiras físicas","Portas, janelas e aberturas contam com barreira contra a entrada de vetores: telas milimetradas removíveis e portas com fechamento automático."],
  ["Controle de pragas","Laudo de controle integrado","O controle químico, quando aplicado, foi executado por empresa especializada e o comprovante está disponível e dentro da validade."],
  ["Controle de pragas","Armazenamento de produtos de controle","Produtos de controle de pragas são armazenados fora da área de alimento, identificados e sob controle."],
  ["Abastecimento de água","Potabilidade da água","Deve ser utilizada somente água potável na manipulação de alimentos. Quando houver solução alternativa de abastecimento, a potabilidade deve ser atestada semestralmente por laudo laboratorial."],
  ["Abastecimento de água","Limpeza do reservatório","O reservatório de água está íntegro, tampado e com registro de higienização em intervalo não superior a seis meses."],
  ["Abastecimento de água","Gelo e vapor","O gelo e o vapor em contato com o alimento ou com superfície de contato são produzidos a partir de água potável e mantidos protegidos."],
  ["Abastecimento de água","Encanamento e refluxo","A rede hidráulica não apresenta vazamento e não há risco de refluxo de esgoto para a área de manipulação."],
  ["Resíduos","Coletores na área de manipulação","Os coletores de resíduos são identificados, íntegros, de fácil higienização e dotados de tampa com acionamento não manual."],
  ["Resíduos","Retirada da área","Os resíduos são retirados da área de manipulação com a frequência necessária e não retornam a ela."],
  ["Resíduos","Área externa de resíduos","A área de armazenamento externo de resíduos é isolada da área de manipulação e mantida higienizada."],
  ["Resíduos","Óleo saturado","O descarte de óleo saturado segue procedimento definido, com comprovante de destinação."],
  ["Manipuladores","Uniforme e conservação","Os manipuladores usam uniforme compatível, limpo, trocado diariamente e de uso exclusivo na área de manipulação."],
  ["Manipuladores","Higiene pessoal","Unhas curtas e sem esmalte, cabelo protegido, ausência de adornos, barba feita ou protegida."],
  ["Manipuladores","Higienização das mãos","A higienização das mãos ocorre na entrada, a cada troca de atividade e após qualquer contaminação. O cartaz de procedimento está afixado no lavatório."],
  ["Manipuladores","Capacitação e afastamento","Há registro de capacitação periódica em higiene e doenças transmitidas por alimento, e manipulador com lesão ou sintoma é afastado da manipulação."],
  ["Matérias-primas e embalagens","Recebimento e inspeção","As matérias-primas são inspecionadas no recebimento quanto a integridade, rotulagem, temperatura e prazo, com registro."],
  ["Matérias-primas e embalagens","Rotulagem do fornecedor","Os produtos recebidos têm rótulo íntegro, com identificação do fabricante e registro no órgão competente quando exigido."],
  ["Matérias-primas e embalagens","Embalagens","As embalagens são próprias para o contato com alimento, estão íntegras e são armazenadas protegidas."],
  ["Matérias-primas e embalagens","Descarte no recebimento","Matéria-prima reprovada no recebimento é identificada e devolvida ou descartada, sem entrar no estoque."],
  ["Preparação do alimento","Temperatura de cocção","A cocção atinge, no centro geométrico, temperatura e tempo suficientes para a segurança do alimento, com registro da aferição."],
  ["Preparação do alimento","Resfriamento pós-cocção","O alimento preparado que não é consumido de imediato é resfriado dentro do tempo e da temperatura definidos no manual, com registro da curva."],
  ["Preparação do alimento","Descongelamento","O descongelamento é conduzido sob refrigeração ou em forno de micro-ondas, nunca em temperatura ambiente, e o produto descongelado não é recongelado."],
  ["Preparação do alimento","Contaminação cruzada","O fluxo de produção evita cruzamento entre cru e pronto, e utensílios e superfícies são distintos ou higienizados entre etapas."],
  ["Armazenamento e transporte","Identificação do manipulado","Todo alimento preparado e conservado está identificado com designação, data de manipulação, prazo de validade e responsável."],
  ["Armazenamento e transporte","Temperatura de conservação","As câmaras, os freezers e as geladeiras operam dentro da faixa definida, com registro de medição na frequência do POP."],
  ["Armazenamento e transporte","Organização do estoque","O estoque respeita a ordem de saída por validade, com produtos afastados do piso e da parede e sem contato com material de limpeza."],
  ["Armazenamento e transporte","Transporte do preparado","O transporte do alimento preparado mantém a temperatura e a proteção, com veículo e caixa higienizados e identificados."],
  ["Exposição ao consumo","Temperatura no balcão","O alimento exposto ao consumo mantém a temperatura definida durante todo o período de exposição, com medição registrada."],
  ["Exposição ao consumo","Proteção do balcão","O balcão de distribuição tem barreira de proteção que impede a contaminação pelo consumidor."],
  ["Exposição ao consumo","Utensílios de servir","Os utensílios de servir são trocados na frequência definida e mantidos protegidos entre os usos."],
  ["Exposição ao consumo","Sobra e reaproveitamento","A sobra limpa e a sobra suja são tratadas conforme o manual, e não há reaproveitamento de alimento exposto ao consumo."],
  ["Documentação e registro","Manual de boas práticas","O manual de boas práticas está disponível, atualizado e acessível aos funcionários."],
  ["Documentação e registro","POP obrigatórios","Os procedimentos operacionais padronizados exigidos estão redigidos, aprovados, datados e acessíveis."],
  ["Documentação e registro","Registros preenchidos","Os registros previstos nos POP estão preenchidos, assinados e arquivados pelo período definido."],
  ["Documentação e registro","Amostra de referência","A amostra de referência das preparações é coletada, identificada e mantida pelo período definido no manual."],
  ["Responsabilidade técnica","Responsável identificado","Há responsável pelas atividades de manipulação identificado e presente ou formalmente designado."],
  ["Responsabilidade técnica","Comprovação de capacitação do responsável","O responsável comprova capacitação em boas práticas e nos POP adotados pelo estabelecimento."],
  ["Responsabilidade técnica","Plano de ação da visita anterior","As não conformidades da visita anterior foram tratadas dentro do prazo, com evidência anexada."],
  ["Responsabilidade técnica","Alvará e licenças","O alvará sanitário e as licenças exigidas estão vigentes e disponíveis para apresentação."]
];
const rdc216ItemUuid=order=>{
  const bytes=createHash('md5').update(`br.com.saniflow:roteiro-rdc216:item:${order}`).digest();
  bytes[6]=(bytes[6]&0x0f)|0x30;bytes[8]=(bytes[8]&0x3f)|0x80;
  const value=bytes.toString('hex');
  return `${value.slice(0,8)}-${value.slice(8,12)}-${value.slice(12,16)}-${value.slice(16,20)}-${value.slice(20)}`;
};
const rdc216ItemById=new Map();
RDC216_ITEMS.forEach(([section,title,criterion],index)=>{
  const order=index+1,meta={section,title,criterion};
  rdc216ItemById.set(rdc216ItemUuid(order),meta);
  rdc216ItemById.set(`rdc216-${String(order).padStart(2,'0')}`,meta);
});
const rdc216ChecklistItems=RDC216_ITEMS.map(([section,title,criterion],index)=>({id:`rdc216-${String(index+1).padStart(2,'0')}`,section,title,criterion,order:index+1}));

async function projectPortalData(supabase,account,snapshot){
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
  const visits=portalRecords(snapshot,'visita').filter(row=>unitsById.has(row.unitId));
  const answers=portalRecords(snapshot,'resposta_de_visita');
  const visitsById=new Map(visits.map(row=>[row.id,row]));
  const answersByVisit=new Map();
  for(const row of answers){
    const visitId=String(row.body?.visitaId||'');
    const visit=visitsById.get(visitId);
    if(!visit||!unitsById.has(visit.unitId)||row.unitId!==visit.unitId)continue;
    const itemId=String(row.body?.itemId||'');
    const item=rdc216ItemById.get(itemId);
    const response=({CONFORME:'Conforme',NAO_CONFORME:'Não conforme',NAO_SE_APLICA:'Não se aplica'})[String(row.body?.resposta||'').toUpperCase()]||'Sem resposta';
    const attachments=Array.isArray(row.body?.anexos)?row.body.anexos:[];
    const answer={itemId,itemTitle:item?.title||itemId||'Item sem identificação',section:item?.section||'Item do roteiro',response,comment:typeof row.body?.comentario==='string'?row.body.comentario:'',attachmentCount:attachments.length,respondedAt:Number.isFinite(Number(row.body?.respondidoEmMillis))?Number(row.body.respondidoEmMillis):null,_version:row.version};
    if(!answersByVisit.has(visitId))answersByVisit.set(visitId,[]);
    answersByVisit.get(visitId).push(answer);
  }
  for(const items of answersByVisit.values())items.sort((a,b)=>String(a.itemId).localeCompare(String(b.itemId),'pt-BR',{numeric:true}));
  const issues=portalRecords(snapshot,'nao_conformidade').filter(row=>unitsById.has(row.unitId));
  const lots=portalRecords(snapshot,'lote').filter(row=>unitsById.has(row.unitId));
  const equipmentRows=portalRecords(snapshot,'equipamento').filter(row=>unitsById.has(row.unitId)).map(row=>({
    id:row.id,name:row.body.nome||'Equipamento',unitId:row.unitId,unit:unitName(row.unitId),
    minimum:row.body.minimo==null?null:Number(row.body.minimo),maximum:row.body.maximo==null?null:Number(row.body.maximo),
    shifts:Array.isArray(row.body.turnos)?row.body.turnos:[],active:row.body.ativo!==false,_version:row.version
  }));
  const equipment=new Map(equipmentRows.map(row=>[row.id,row.name]));
  const units=(unitRows||[]).map(unit=>{
    const unitVisits=visits.filter(row=>row.unitId===unit.id);
    const unitIssues=issues.filter(row=>row.unitId===unit.id&&!['true',true].includes(row.body.fechada));
    const scores=unitVisits.filter(row=>portalStatus(row.body.situacao)==='Concluído'&&row.body.score!=null).map(row=>Number(row.body.score)).filter(Number.isFinite);
    const recent=[...visits,...issues,...lots,...portalRecords(snapshot,'medicao'),...portalRecords(snapshot,'documento')]
      .filter(row=>row.unitId===unit.id).sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];
    const location=[unit.municipality,unit.state_code].filter(Boolean).join(' · ')||'Localização não informada';
    return {id:unit.id,name:unit.name,segment:unit.segment,cnpj:unit.cnpj||'',municipality:unit.municipality||'',stateCode:unit.state_code||'',localResponsible:unit.local_responsible||'',timeZone:unitTimeZone(unit),_version:unit.version,city:location,status:unitIssues.length?'Atenção':'Sem classificação',score:scores.length?Math.round(scores.reduce((sum,value)=>sum+value,0)/scores.length):null,last:recent?`${localDate(recent.updatedAt)} · ${localTime(recent.updatedAt)}`:'Sem registros',routines:`${unitVisits.filter(row=>portalStatus(row.body.situacao)==='Concluído').length} / ${unitVisits.length}`,issues:unitIssues.length};
  });
  const routineRows=visits.map(row=>({time:localTime(row.body.iniciadaEmMillis),name:row.body.nomeDoRoteiro||`Visita · ${(row.body.roteiroId||'').slice(0,8)}`,unit:unitName(row.unitId),person:personName(row.body.donoId),done:answersByVisit.get(row.id)?.length||0,total:null,score:row.body.score==null?null:Number(row.body.score),status:portalStatus(row.body.situacao),answers:answersByVisit.get(row.id)||[],_canEditResponses:canWriteVisitsInUnit(row.unitId),_date:localDate(row.body.iniciadaEmMillis),_unitId:row.unitId,_recordId:row.id,_version:row.version,_roteiroId:row.body.roteiroId||''}));
  const issueRows=issues.map(row=>{
    const closed=['true',true].includes(row.body.fechada)||Boolean(row.body.fechadaEmMillis);
    const actionStatus=String(row.body.situacaoAcao||'').toUpperCase();
    const actionStatuses={PENDENTE:'Pendente',EM_ANDAMENTO:'Em andamento',EM_VERIFICACAO:'Em verificação',CONCLUIDA:'Concluída'};
    const status=actionStatuses[actionStatus]||(closed?'Concluída':'Pendente');
    return {id:row.id,title:row.body.descricao||'Não conformidade registrada',unit:unitName(row.unitId),section:row.body.secao||(row.body.itemId?'Item de roteiro':'Visita'),person:row.body.responsavel||personName(row.body.autorId),date:localDate(row.body.abertaEmMillis||row.updatedAt),status,severity:({ALTA:'Alta',MEDIA:'Média',BAIXA:'Baixa'})[row.body.gravidade]||'Sem classificação',due:row.body.prazoIso||'',source:`NC #${row.id}`,_unitId:row.unitId,_recordId:row.id,_version:row.version,_visitId:row.body.visitaId||'',_itemId:row.body.itemId||'',_actionStatus:actionStatus||(closed?'CONCLUIDA':'PENDENTE'),_actionText:row.body.acaoCorretiva||'',_execution:row.body.execucaoDescricao||'',_executionAt:row.body.execucaoEmMillis||null,_efficacy:row.body.resultadoEficacia||'',_verification:row.body.verificacaoDescricao||'',_verificationAt:row.body.verificacaoEmMillis||null};
  });
  const lotRows=lots.map(row=>{
    const dates=projectLotDates(row.body,row.timeZone);
    return {id:row.body.codigo||row.id,product:row.body.nomeDoProduto||'Produto',unit:unitName(row.unitId),...dates,owner:row.body.autorNome||'—',_unitId:row.unitId,_recordId:row.id,_version:row.version,_produtoId:row.body.produtoId||'',_quantidade:row.body.quantidade==null?null:Number(row.body.quantidade)};
  });
  const temperatureRows=portalRecords(snapshot,'medicao').filter(row=>unitsById.has(row.unitId)).map(row=>({date:localDate(row.body.emMillis),correction:row.body.acaoCorretiva||'',correctionAt:row.body.acaoCorretivaEmMillis||null,correctionBy:row.body.acaoAutorNome||'',minimum:row.body.minimo??null,maximum:row.body.maximo??null,time:localTime(row.body.emMillis),equipment:row.body.nomeDoEquipamento||equipment.get(row.body.equipamentoId)||'Equipamento',unit:unitName(row.unitId),value:row.body.leitura==null?null:Number(row.body.leitura),person:row.body.autorNome||personName(row.body.autorId),status:typeof row.body.dentroDaFaixa==='boolean'?(row.body.dentroDaFaixa?'Dentro da faixa':'Acompanhar'):'Sem avaliação',_unitId:row.unitId,_recordId:row.id,_version:row.version,_equipmentId:row.body.equipamentoId||''}));
  const documentRows=portalRecords(snapshot,'documento').filter(row=>unitsById.has(row.unitId)).map(row=>({name:row.body.titulo||'Documento',kind:row.body.tipo||'Documento',unit:unitName(row.unitId),version:`v. ${row.body.versao||'—'}`,validity:row.body.venceEmIso?(row.body.venceEmIso<localDate(Date.now())?'Vencido':'Vigente'):'Sem vencimento',review:localDate(row.body.venceEmIso),_unitId:row.unitId,_recordId:row.id,_version:row.version,documentVersion:Number(row.body.versao)||1,issued:row.body.emitidoEmIso||'',replaces:row.body.substituiVersao||null,hasFile:Boolean(row.body.arquivoCaminho),fileName:row.body.arquivoNome||'Documento.pdf'}));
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
  const disposalReasons={CONSUMO:'Consumo',TRANSFERENCIA:'Transferência para outra unidade',DESCARTE_VENCIMENTO:'Descarte por vencimento',DESCARTE_AVARIA:'Descarte por avaria',DESCARTE_TEMPERATURA:'Descarte por desvio de temperatura',DEVOLUCAO:'Devolução ao fornecedor'};
  const disposalRows=lots.filter(row=>row.body.baixaMotivo).map(row=>({
    id:row.id,lot:row.body.codigo||row.id,product:row.body.nomeDoProduto||'Produto',unit:unitName(row.unitId),
    reason:disposalReasons[row.body.baixaMotivo]||'Motivo não reconhecido',reasonCode:row.body.baixaMotivo,
    isLoss:['DESCARTE_VENCIMENTO','DESCARTE_AVARIA','DESCARTE_TEMPERATURA'].includes(row.body.baixaMotivo),
    quantity:row.body.baixaQuantidade==null?null:Number(row.body.baixaQuantidade),measure:row.body.unidadeDeMedida||'',
    notes:row.body.baixaObservacao||'',person:row.body.baixaAutorNome||'Autoria não informada',
    date:localDate(row.body.baixaEmMillis),
    cost:canSeeCosts&&row.body.baixaCustoEstimado!=null&&Number.isFinite(Number(row.body.baixaCustoEstimado))?Number(row.body.baixaCustoEstimado)/100:null,
    _unitId:row.unitId
  })).sort((a,b)=>b.date.localeCompare(a.date));
  const measureUnits={GRAMA:{family:'mass',factor:1},QUILO:{family:'mass',factor:1000},MILILITRO:{family:'volume',factor:1},LITRO:{family:'volume',factor:1000},UNIDADE:{family:'count',factor:1}};
  const insumoRows=portalRecords(snapshot,'insumo').filter(row=>unitsById.has(row.unitId)).map(row=>({
    id:row.id,name:row.body.nome||'Insumo',unit:unitName(row.unitId),unitId:row.unitId,
    cost:canSeeCosts&&Number.isFinite(Number(row.body.precoCentavos))?Number(row.body.precoCentavos)/100:null,
    purchaseQuantity:Number(row.body.precoPorQuantidade)||null,purchaseUnit:row.body.precoPorUnidade||'',
    density:Number(row.body.densidade)||1,allergens:Array.isArray(row.body.alergenicos)?row.body.alergenicos:[],
    mayContain:Array.isArray(row.body.podeConter)?row.body.podeConter:[],source:row.body.origemDaComposicao||'ESTIMADA',
    reference:row.body.referenciaDaComposicao||'',transgenic:row.body.transgenico===true,composition:row.body.composicaoPor100||{},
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
  const fichas=recipeRows.map(row=>({...summarizeRecipe(row),recipeVersion:Number(row.body.versao)||1,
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
  const actions=issueRows.map(row=>({id:`A-${row.id}`,title:row._actionText||'Ação ainda não definida',issueTitle:row.title,unit:row.unit,person:row.person,due:row.due,status:row.status,source:row.source,_unitId:row._unitId,_recordId:row._recordId,_version:row._version,_actionStatus:row._actionStatus,_actionText:row._actionText,_execution:row._execution,_executionAt:row._executionAt,_efficacy:row._efficacy,_verification:row._verification,_verificationAt:row._verificationAt}));
  const labels=lotRows.map(row=>({id:row.id,product:row.product,unit:row.unit,prepared:row.prepared,expires:row.expires,timeZone:row.timeZone,validityOrigin:row.validityOrigin,person:row.owner,_unitId:row._unitId}));
  const visibleMemberships=(memberships||[]).filter(member=>manager||member.user_id===account.id||(grantsByUser.get(member.user_id)||[]).some(grant=>unitsById.has(grant.unit_id)));
  const team=visibleMemberships.map(member=>{
    const grants=grantsByUser.get(member.user_id)||[];
    const manager=['responsavelTecnica','nutricionista'].includes(member.role);
    return {editableAccess:!manager&&['responsavelTecnica','nutricionista'].includes(account.perfil),grants:['responsavelTecnica','nutricionista'].includes(account.perfil)?(unitAccess||[]).filter(grant=>grant.user_id===member.user_id&&unitsById.has(grant.unit_id)).map(grant=>({unitId:grant.unit_id,modules:grant.modules,active:grant.active,version:grant.version})):[],unitIds:manager?[...unitsById.keys()]:grants.filter(grant=>unitsById.has(grant.unit_id)).map(grant=>grant.unit_id),agendaUnitIds:manager?[...unitsById.keys()]:grants.filter(grant=>(grant.modules||[]).includes('agenda')).map(grant=>grant.unit_id),id:member.user_id,initials:personName(member.user_id).split(/\s+/).map(part=>part[0]||'').join('').slice(0,2).toUpperCase(),name:personName(member.user_id),role:roleLabel(member.role),access:manager?'Acesso de gestão':grants.flatMap(grant=>grant.modules||[]).join(', ')||'Acesso da organização',unit:manager?'Todas as unidades':grants.map(grant=>unitName(grant.unit_id)).join(', ')||'Unidade atribuída'};
  });
  const models=[{id:'roteiro-rdc216',_recordId:'roteiro-rdc216',name:'Boas práticas · RDC 216/2004',type:'Checklist',items:rdc216ChecklistItems,version:'v. 1',status:'Publicado',ref:'48 itens · RDC 216/2004'}];
  return {canManageUnits:manager,units,routines:routineRows,issues:issueRows,actions,appointments:appointmentRows,lots:lotRows,temperatures:temperatureRows,documents:documentRows,models,products,fichas,insumos:insumoRows,team,labels,disposals:disposalRows,canSeeCosts,equipment:equipmentRows,canWriteVisits,writeModules,writeUnitsByModule,_geradoEm:snapshot?.geradoEm||null};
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

app.post('/v1/acesso/entrar',{schema:signInSchema,preHandler:loginPreHandler,config:{rateLimit:{max:5,timeWindow:'15 minutes'}}},async(request,reply)=>{
  const email=request.body.email.trim().toLowerCase();
  const supabase=client({},request.serviceSignal);
  const {data,error}=await supabase.auth.signInWithPassword({email,password:request.body.senha});
  if(error||!data?.session||!data?.user)return reply.code(401).send({erro:'E-mail ou senha não conferem.'});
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
if(!localMemberRoutes)await registerMembers(app,{env,authAdmin:backend.authAdmin?(signal)=>typeof backend.authAdmin==='function'?backend.authAdmin(signal):backend.authAdmin:null,requireWebSession,requireWebOrigin,requireCsrf,notify:backend.notify||null});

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
app.get('/v1/sincronizacao/snapshot',async(request,reply)=>{
  const {supabase,user}=await requireBearer(request);
  const account=await accountFor(supabase,user);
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
    if(!assignedIds.length)return reply.send({geradoEm:new Date().toISOString(),unidades:[],profissionais:[{
      id:account.id,nome:account.nome,email:account.email,perfil:account.perfil,
      registroProfissional:account.registroProfissional,unidades:[],modulos:[]
    }],registros:{}});
    unitQuery=unitQuery.in('id',assignedIds);
  }

  const [{data:units,error:unitsError},{data:snapshotData,error:snapshotError}]=await Promise.all([
    unitQuery,
    supabase.rpc('portal_snapshot_json')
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
    unidades:unitRows.map(unit=>({
      id:unit.id,nome:unit.name,segmento:unit.segment,cnpj:unit.cnpj,
      municipio:unit.municipality,uf:unit.state_code,responsavelLocal:unit.local_responsible,timeZone:unitTimeZone(unit)
    })),
    profissionais:professionals,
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
});

app.post('/v1/web/acesso/recuperar',{
  schema:{body:{...jsonObject,required:['email'],properties:{email:{type:'string',minLength:3,maxLength:254,pattern:'^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$'}}}},
  config:{rateLimit:{max:3,timeWindow:'15 minutes'}}
},async(request,reply)=>{
  requireWebOrigin(request);
  const {error}=await client({},request.serviceSignal).auth.resetPasswordForEmail(request.body.email.trim().toLowerCase(),{redirectTo:recoveryUrl.href});
  if(error&&(!error.status||error.status>=500))return reply.code(503).send({erro:'A recuperação está indisponível. Tente novamente em alguns minutos.'});
  return reply.code(202).send({mensagem:'Se houver uma conta para este e-mail, você receberá as instruções de recuperação.'});
});

app.post('/v1/web/acesso/redefinir',{
  schema:{body:{...jsonObject,required:['tokenHash','senha'],properties:{
    tokenHash:{type:'string',minLength:20,maxLength:512,pattern:'^[A-Za-z0-9_-]+$'},
    senha:{type:'string',minLength:12,maxLength:128,pattern:'^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[^A-Za-z0-9]).+$'}
  }}},config:{rateLimit:{max:5,timeWindow:'15 minutes'}}
},async(request,reply)=>{
  requireWebOrigin(request);
  const supabase=client({},request.serviceSignal);
  const {data,error}=await supabase.auth.verifyOtp({token_hash:request.body.tokenHash,type:'recovery'});
  if(error||!data?.session)return reply.code(400).send({erro:'Este link expirou ou já foi utilizado. Solicite uma nova recuperação.'});
  let passwordChanged=false;
  try{
    const {error:updateError}=await supabase.auth.updateUser({password:request.body.senha});
    if(updateError)return reply.code(400).send({erro:'Não foi possível definir esta senha. Solicite outro link e escolha uma senha diferente, seguindo as regras da organização.'});
    passwordChanged=true;
    clearAuthCookies(reply);
    return reply.send({mensagem:'Senha redefinida. Entre novamente com sua nova senha.'});
  }finally{
    await supabase.auth.signOut({scope:passwordChanged?'global':'local'}).catch(()=>{});
  }
});

app.post('/v1/web/acesso/entrar',{schema:signInSchema,preHandler:loginPreHandler,config:{rateLimit:{max:5,timeWindow:'15 minutes'}}},async(request,reply)=>{
  requireWebOrigin(request);
  const supabase=client({},request.serviceSignal);
  const {data,error}=await supabase.auth.signInWithPassword({email:request.body.email.trim().toLowerCase(),password:request.body.senha});
  if(error||!data?.session||!data?.user)return reply.code(401).send({erro:'E-mail ou senha não conferem.'});
  const {data:verified,error:verifyError}=await supabase.auth.getUser(data.session.access_token);
  if(verifyError||!verified?.user){await supabase.auth.signOut({scope:'local'});return reply.code(401).send({erro:'E-mail ou senha não conferem.'});}
  let account;
  try{account=await accountFor(supabase,verified.user);}
  catch(error){await supabase.auth.signOut({scope:'local'}).catch(()=>{});throw error;}
  authCookies(reply,data.session);
  const csrf=csrfToken();csrfCookie(reply,csrf);
  return reply.send({usuario:account,csrfToken:csrf});
});

app.get('/v1/web/acesso/sessao',async(request,reply)=>{
  requireWebOrigin(request);
  const context=await requireWebSession(request,reply);
  let csrf=request.cookies[COOKIE_CSRF];
  if(!csrf){csrf=csrfToken();csrfCookie(reply,csrf);}
  return reply.send({usuario:context.account,csrfToken:csrf});
});

app.post('/v1/web/acesso/sair',{schema:{body:{type:'object',additionalProperties:false}}},async(request,reply)=>{
  requireWebOrigin(request);requireCsrf(request);
  try{
    const context=await requireWebSession(request,reply);
    await context.supabase.auth.signOut({scope:'local'});
  }catch(error){if(error.statusCode!==401)request.log.warn('A revogação web não foi confirmada pelo Auth.');}
  clearAuthCookies(reply);
  return reply.code(204).send();
});

app.get('/v1/portal/snapshot',async(request,reply)=>{
  requireWebOrigin(request);
  const context=await requireWebSession(request,reply);
  const {data,error}=await context.supabase.rpc('portal_snapshot_json');
  if(error){request.log.error({code:error.code},'Falha ao carregar o snapshot do portal');throw Object.assign(new Error('Os dados da operação não estão disponíveis.'),{statusCode:503});}
  const snapshot=Array.isArray(data)?data[0]:data;
  if(!snapshot||typeof snapshot!=='object')throw Object.assign(new Error('Snapshot inválido.'),{statusCode:503});
  const dados=await projectPortalData(context.supabase,context.account,snapshot);
  return reply.send({usuario:context.account,organizacao:context.account.organizacao,dados});
});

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
  const status=reasonSet.has('VERSAO_CONFLITANTE')||reasonSet.has('VERSAO_BASE_AUSENTE')
    ?409:reasonSet.has('SEM_PERMISSAO')?403:reasonSet.has('ASSINATURA_NECESSARIA')?402:response.recusados.length?422:200;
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
  schema:{params:documentParams,body:{...jsonObject,required:['conteudo','nome'],properties:{
    conteudo:{type:'string',minLength:8,maxLength:13981016,pattern:'^[A-Za-z0-9+/]+={0,2}$'},
    nome:{type:'string',minLength:1,maxLength:160}
  }}}
},async(request,reply)=>{
  requireWebOrigin(request);requireCsrf(request);
  const context=await requireWebSession(request,reply),document=await documentFor(context,request.params.id);
  if(!documentStore)return reply.code(503).send({erro:'O envio de documentos está indisponível. Tente novamente em alguns minutos.'});
  let sessionId=context.sessionId||context.session?.session_id;
  try{sessionId ||=JSON.parse(Buffer.from(context.session.access_token.split('.')[1],'base64url').toString('utf8')).session_id;}catch{}
  if(typeof sessionId!=='string'||!/^[0-9a-f-]{36}$/i.test(sessionId))throw Object.assign(new Error('Sessão inválida ou expirada.'),{statusCode:401});
  const content=await validatedPdf(request.body.conteudo,request.body.nome);
  const path=`${document.organization_id}/${document.unit_id}/${document.record_id}/${randomBytes(16).toString('hex')}.pdf`;
  const {error}=await context.supabase.storage.from('saniflow-documentos').upload(path,content,{contentType:'application/pdf',upsert:false});
  if(error)return reply.code(403).send({erro:'Não foi possível enviar o PDF. Confira sua permissão e a configuração do armazenamento.'});
  await documentStore.approve({actorId:context.user.id,organizationId:document.organization_id,unitId:document.unit_id,
    recordId:document.record_id,path,sessionId,sha256:createHash('sha256').update(content).digest('hex')});
  return reply.code(201).send({caminho:path,nome:request.body.nome.replace(/[\x00-\x1f\x7f/\\]/g,'_')});
});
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
  const status=Number.isInteger(error.statusCode)&&error.statusCode>=400&&error.statusCode<600?error.statusCode:500;
  if(status>=500)request.log.error({name:error.name},'Falha inesperada na API');
  const message=error.code==='FST_ERR_HANDLER_TIMEOUT'?'O serviço demorou para responder. Tente novamente.':status>=500?'Serviço temporariamente indisponível.':error.validation?'Revise os campos enviados.':error.message;
  return reply.code(status).send({erro:message});
});

return app;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const app=await buildApp();
  const port=Number(process.env.API_PORT||8080),host=process.env.API_HOST||'0.0.0.0';
  await app.listen({port,host});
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
