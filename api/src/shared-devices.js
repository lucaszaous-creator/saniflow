// Item 9 · Assinatura por PIN em aparelho compartilhado (docs/plano-ondas-1-4.md).
//
// A gestão habilita um celular como "aparelho da cozinha" de uma unidade e o
// aplicativo recebe um segredo, uma única vez, que guarda no cofre do Keystore.
// Cada pessoa da equipe da cozinha cria o próprio PIN de 6 dígitos com a sessão
// normal dela. No aparelho, "Trocar pessoa" lista quem tem PIN e acesso à
// unidade, e o PIN, junto com o segredo do aparelho, abre uma sessão comum em
// nome DESSA pessoa: a autoria dos registros continua vindo da sessão (T4 da
// rodada de 28/10/2026), nunca do corpo enviado pelo aparelho.
//
// O servidor é a autoridade: aparelho revogado, pessoa sem acesso, conta
// desativada ou PIN errado recebem a mesma recusa; 5 erros bloqueiam a pessoa
// por 15 minutos; o aparelho e o IP têm limites próprios de tentativas.
import { erroDoPin,ERROS_DO_PIN } from './regra-do-pin.js';
import { accountLimiter } from './account-limit.js';

export const PIN_SESSION_MINUTES=12*60;
export const PIN_MAX_FAILURES=5;
export const PIN_LOCK_MINUTES=15;
export const PIN_REFUSED_MESSAGE='Não foi possível entrar com este PIN. Confira a pessoa e o PIN e tente de novo.';
export const PIN_LOCKED_MESSAGE='Muitas tentativas erradas. O PIN desta pessoa fica bloqueado por 15 minutos. Enquanto isso, entre com e-mail e senha.';
export const pinRefused=()=>Object.assign(new Error(PIN_REFUSED_MESSAGE),{code:'PIN_RECUSADO',statusCode:401});
export const pinLocked=()=>Object.assign(new Error(PIN_LOCKED_MESSAGE),{code:'PIN_BLOQUEADO',statusCode:423});

const MANAGERS=new Set(['responsavelTecnica','nutricionista']);
const secret={type:'string',minLength:43,maxLength:43,pattern:'^[A-Za-z0-9_-]{43}$'};
const id={type:'string',format:'uuid'};
const deviceBody={type:'object',additionalProperties:false,required:['aparelhoId','segredo'],properties:{aparelhoId:id,segredo:secret}};
const pinBody={type:'object',additionalProperties:false,required:['aparelhoId','segredo','pessoaId','pin'],
  properties:{aparelhoId:id,segredo:secret,pessoaId:id,pin:{type:'string',minLength:6,maxLength:6,pattern:'^[0-9]{6}$'}}};
const registerBody={type:'object',additionalProperties:false,required:['unidadeId'],
  properties:{unidadeId:id,nome:{type:'string',minLength:1,maxLength:60}}};
const revokeBody={type:'object',additionalProperties:false,required:['id'],properties:{id}};
const setPinBody={type:'object',additionalProperties:false,required:['pin'],properties:{pin:{type:'string',minLength:1,maxLength:16}}};
const unavailable=()=>Object.assign(new Error('O aparelho da cozinha não está disponível neste servidor.'),{statusCode:503});
const managersOnly=()=>Object.assign(new Error('Só a gestão da conta habilita e revoga o aparelho da cozinha.'),{statusCode:403});
const deviceRefused=()=>Object.assign(new Error('Este aparelho não está habilitado como aparelho da cozinha. Peça à gestão para habilitar de novo.'),{statusCode:401});

export async function registerSharedDevices(app,{limitStore=null,service,client,requireBearer,accountFor,mobileSessionBody,requireWebSession,requireWebOrigin,requireCsrf}){
  const need=()=>{if(!service)throw unavailable();return service;};
  // Janela por aparelho, além do limite por IP de cada rota; o aparelho é
  // identificado por HMAC em memória, como a janela de login por e-mail.
  const limitDevice=accountLimiter({field:'aparelhoId',max:30,store:limitStore,scope:'aparelho'});
  const devicePreHandler=async(request,reply)=>limitDevice(request,reply);
  const mobileManager=async request=>{
    const {supabase,user}=await requireBearer(request);
    const account=await accountFor(supabase,user);
    if(!MANAGERS.has(account.perfil))throw managersOnly();
    return account;
  };
  const deviceName=value=>{
    const name=String(value??'').replace(/[\u0000-\u001f\u007f]/g,'').trim();
    return name||'Aparelho da cozinha';
  };

  // Gestão no aplicativo: habilitar este aparelho, listar e revogar.
  app.post('/v1/aparelhos-cozinha',{schema:{body:registerBody},config:{rateLimit:{max:10,timeWindow:'15 minutes'}}},async(request,reply)=>{
    const account=await mobileManager(request);
    const device=await need().registerDevice({actorId:account.id,organizationId:account.organizacao.id,unitId:request.body.unidadeId,name:deviceName(request.body.nome)});
    const {segredo,...aparelho}=device;
    return reply.code(201).send({aparelho,segredo});
  });
  app.get('/v1/aparelhos-cozinha',{config:{rateLimit:{max:60,timeWindow:'15 minutes'}}},async request=>{
    const account=await mobileManager(request);
    return {aparelhos:await need().listDevices({actorId:account.id,organizationId:account.organizacao.id})};
  });
  app.post('/v1/aparelhos-cozinha/revogar',{schema:{body:revokeBody},config:{rateLimit:{max:30,timeWindow:'15 minutes'}}},async(request,reply)=>{
    const account=await mobileManager(request);
    const found=await need().revokeDevice({actorId:account.id,organizationId:account.organizacao.id,deviceId:request.body.id});
    if(!found)return reply.code(404).send({erro:'Aparelho não encontrado nesta organização.'});
    return reply.code(204).send();
  });

  // Gestão no portal (Equipe e membros): listar e revogar.
  app.get('/v1/portal/aparelhos-cozinha',{config:{rateLimit:{max:60,timeWindow:'15 minutes'}}},async(request,reply)=>{
    requireWebOrigin(request);
    const {account}=await requireWebSession(request,reply);
    if(!MANAGERS.has(account.perfil))throw managersOnly();
    return {aparelhos:await need().listDevices({actorId:account.id,organizationId:account.organizacao.id})};
  });
  app.post('/v1/portal/aparelhos-cozinha/revogar',{schema:{body:revokeBody},config:{rateLimit:{max:30,timeWindow:'15 minutes'}}},async(request,reply)=>{
    requireWebOrigin(request);requireCsrf(request);
    const {account}=await requireWebSession(request,reply);
    if(!MANAGERS.has(account.perfil))throw managersOnly();
    const found=await need().revokeDevice({actorId:account.id,organizationId:account.organizacao.id,deviceId:request.body.id});
    if(!found)return reply.code(404).send({erro:'Aparelho não encontrado nesta organização.'});
    return reply.code(204).send();
  });

  // PIN da própria pessoa, com a sessão normal dela (nunca com a sessão por PIN
  // de outra pessoa: o servidor só conhece quem está na sessão).
  app.get('/v1/acesso/pin',{config:{rateLimit:{max:60,timeWindow:'15 minutes'}}},async request=>{
    const {supabase,user}=await requireBearer(request);
    const account=await accountFor(supabase,user);
    return {...await need().pinStatus({userId:account.id}),permitido:account.perfil==='equipeCozinha'};
  });
  app.post('/v1/acesso/pin/definir',{schema:{body:setPinBody},config:{rateLimit:{max:10,timeWindow:'15 minutes'}}},async(request,reply)=>{
    const {supabase,user}=await requireBearer(request);
    const account=await accountFor(supabase,user);
    if(account.perfil!=='equipeCozinha')return reply.code(403).send({erro:'O PIN do aparelho da cozinha é só para a equipe da cozinha. A gestão entra com e-mail e senha.'});
    const erro=erroDoPin(request.body.pin);
    if(erro)return reply.code(400).send({erro:ERROS_DO_PIN[erro],motivo:erro});
    await need().setPin({userId:account.id,pin:request.body.pin});
    return reply.send(await need().pinStatus({userId:account.id}));
  });
  app.post('/v1/acesso/pin/remover',{schema:{body:{type:'object',additionalProperties:false}},config:{rateLimit:{max:10,timeWindow:'15 minutes'}}},async(request,reply)=>{
    const {supabase,user}=await requireBearer(request);
    const account=await accountFor(supabase,user);
    await need().removePin({userId:account.id});
    return reply.code(204).send();
  });

  // No aparelho da cozinha: quem pode assinar (só nomes) e a entrada por PIN.
  // O segredo vai no corpo, nunca na URL, para não cair em log de acesso.
  app.post('/v1/acesso/pin/pessoas',{schema:{body:deviceBody},preHandler:devicePreHandler,config:{rateLimit:{max:60,timeWindow:'15 minutes'}}},async request=>{
    const found=await need().signers({deviceId:request.body.aparelhoId,secret:request.body.segredo});
    if(!found)throw deviceRefused();
    return found;
  });
  app.post('/v1/acesso/pin',{schema:{body:pinBody},preHandler:devicePreHandler,config:{rateLimit:{max:30,timeWindow:'15 minutes'}}},async(request,reply)=>{
    const {aparelhoId,segredo,pessoaId,pin}=request.body;
    const session=await need().signInWithPin({deviceId:aparelhoId,secret:segredo,personId:pessoaId,pin});
    const supabase=client({Authorization:`Bearer ${session.access_token}`},request.serviceSignal);
    try{
      const account=await accountFor(supabase,session.user);
      // Defesa em profundidade: a sessão aberta é da pessoa escolhida e da equipe.
      if(account.id!==pessoaId||account.perfil!=='equipeCozinha')throw pinRefused();
      return reply.send({...mobileSessionBody(session,account),aparelhoId});
    }catch(error){
      await supabase.auth.signOut({scope:'local'}).catch(()=>{});
      if(error.statusCode===401||error.statusCode===403)throw pinRefused();
      throw error;
    }
  });
}
