import { subscriptionRpcError, requireSubscriptionWrite } from './subscription-access.js';
import { scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import { createMemberSchema,editMemberSchema } from './member-contracts.js';
const derive=promisify(scrypt);
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const statusFor=code=>code==='42501'?403:['40001','23505','54000','22023'].includes(code)?409:503;
const publicError=code=>code==='54000'?'Limite do plano atingido. Desative um membro ou altere o plano.':code==='22023'?'Mantenha um administrador ativo e revise os dados.':code==='23505'?'E-mail ou operação já cadastrados.':code==='40001'?'Os dados mudaram ou a operação foi reutilizada. Atualize a equipe.':code==='42501'?'Seu perfil não pode administrar este membro.':'O cadastro está indisponível. Tente novamente com a mesma operação.';
const provisionMatches=(user,reservation,email)=>user?.id===reservation.usuarioId&&user.email?.toLowerCase()===email&&
  user.app_metadata?.saniflowProvision?.organizationId===reservation.organizacaoId&&
  user.app_metadata?.saniflowProvision?.operationId===reservation.operacaoId&&user.app_metadata?.saniflowProvision?.nonce===reservation.nonce;

export async function registerMembers(app,{env,authAdmin,requireWebOrigin,requireCsrf,requireWebSession,notify}){
  const config=Boolean(authAdmin);
  async function contextFor(request,reply,mutation=false){
    requireWebOrigin(request);if(mutation)requireCsrf(request);
    const context=await requireWebSession(request,reply);
    if(!['responsavelTecnica','nutricionista'].includes(context.account.perfil))throw fail(403,'Seu perfil não pode administrar a equipe.');
    return context;
  }
  const rpc=async(context,name,args)=>{
    const {data,error}=await context.supabase.rpc(name,args);
    const billingError=subscriptionRpcError(error);if(billingError)throw billingError;
    if(error)throw Object.assign(fail(statusFor(error.code),publicError(error.code)),{rpcCode:error.code});
    return data;
  };
  app.get('/v1/portal/membros',async(request,reply)=>{
    const context=await contextFor(request,reply),data=await rpc(context,'organization_members_context');
    return {...data,modo:'postgres',cadastroDisponivel:Boolean(config),redefinicaoAdminDisponivel:false};
  });
  app.post('/v1/portal/membros',{schema:createMemberSchema,config:{rateLimit:{max:30,timeWindow:'15 minutes'}}},async(request,reply)=>{
    const context=await contextFor(request,reply,true);
    if(!config)throw fail(503,'Provisionamento Auth administrativo não configurado neste ambiente.');
    const body=request.body,email=body.email.trim().toLowerCase();
    const passwordProof=(await derive(body.senha,body.operacaoId,64,{N:16384,r:8,p:1})).toString('hex');
    const reservation=await rpc(context,'prepare_member_creation',{p_operation_id:body.operacaoId,p_body:{nome:body.nome.trim(),email,perfil:body.perfil,unidades:body.unidades,passwordProof}});
    if(reservation.estado==='concluido')return {membro:reservation.membro};
    // A reservation may outlive its entitlement. Do not create an Auth orphan
    // on an expired retry; already finalized receipts above remain readable.
    await requireSubscriptionWrite(context.supabase,context.account.organizacao.id);
    if(!uuid.test(reservation.usuarioId)||!uuid.test(reservation.nonce)||reservation.organizacaoId!==context.account.organizacao.id)throw fail(503,'Reserva administrativa inválida.');
    reservation.operacaoId=body.operacaoId;
    const admin=authAdmin(request.serviceSignal);
    let result=await admin.getUserById(reservation.usuarioId);
    if(result.error&&result.error.status!==404)throw fail(503,'Não foi possível confirmar o provisionamento Auth.');
    if(!result.data?.user){
      result=await admin.createUser({id:reservation.usuarioId,email,password:body.senha,email_confirm:true,
        user_metadata:{display_name:body.nome.trim()},app_metadata:{saniflowProvision:{organizationId:reservation.organizacaoId,operationId:body.operacaoId,nonce:reservation.nonce},
          // A3: a senha que o gestor definiu é provisória; a pessoa troca no primeiro acesso.
          trocaDeSenhaObrigatoria:true}});
      // A concurrent retry or a lost ACK may have created this exact UUID.
      if(result.error)result=await admin.getUserById(reservation.usuarioId);
    }
    if(result.error||!provisionMatches(result.data?.user,reservation,email))throw fail(409,'A conta Auth não corresponde à reserva. Nenhum acesso foi concedido.');
    // Never delete across the Auth/SQL boundary: another retry may already
    // have finalized this account. The reservation retains its UUID/capacity
    // until reconciled, including a lost successful SQL acknowledgement.
    const created=await rpc(context,'finalize_member_creation',{p_operation_id:body.operacaoId,p_user_id:reservation.usuarioId});
    // Boas-vindas por e-mail: falha no envio não desfaz o cadastro (a fila reenvia).
    if(notify)await notify({tipo:'boas_vindas',email,nome:body.nome.trim(),organizacao:context.account.organizacao.nome||'sua organização',
      perfil:{responsavelTecnica:'Responsável técnica',nutricionista:'Nutricionista',equipeCozinha:'Equipe da cozinha',cliente:'Cliente'}[body.perfil]||body.perfil,
      url:String(env.PASSWORD_RECOVERY_URL||'').replace(/#.*$/,'')},
      // C2: duas conclusões simultâneas da mesma operação recebem o mesmo
      // resultado; a chave da operação (UUID, sem dado pessoal) enfileira uma vez só.
      {dedupeKey:`boas_vindas:${body.operacaoId.toLowerCase().replace(/^urn:uuid:/,'')}`}).catch(error=>request.log.warn({err:{message:error.message}},'boas-vindas não enfileirada'));
    return created;
  });
  app.patch('/v1/portal/membros/:id',{schema:editMemberSchema,config:{rateLimit:{max:30,timeWindow:'15 minutes'}}},async(request,reply)=>{
    const context=await contextFor(request,reply,true),body=request.body;
    if(body.senha)throw fail(409,'Neste ambiente, a redefinição de senha deve ser solicitada pelo titular pela recuperação de acesso.');
    return rpc(context,'save_organization_member',{p_user_id:request.params.id,p_operation_id:body.operacaoId,p_base_version:body.versaoBase,
      p_body:{nome:body.nome.trim(),perfil:body.perfil,ativo:body.ativo,unidades:body.unidades}});
  });
}
