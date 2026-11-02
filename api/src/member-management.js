import { subscriptionRpcError } from './subscription-access.js';
import { createHash,randomBytes } from 'node:crypto';
import { editMemberSchema,createInviteSchema,resendInviteSchema,revokeInviteSchema,previewInviteSchema,acceptInviteSchema,inviteTokenPattern,roleLabels } from './member-contracts.js';
import { PAISES } from './paises.js';
const fail=(statusCode,message,codigo)=>Object.assign(new Error(message),{statusCode,...(codigo?{codigo}:{})});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const tokenFormat=new RegExp(inviteTokenPattern);
const tokenHash=token=>createHash('sha256').update(token).digest('hex');
const statusFor=code=>code==='42501'?403:['40001','23505','54000','22023'].includes(code)?409:503;
const publicError=code=>code==='54000'?'Limite do plano atingido. Desative um membro ou altere o plano.':code==='22023'?'Mantenha um administrador ativo e revise os dados.':code==='23505'?'E-mail ou operação já cadastrados.':code==='40001'?'Os dados mudaram ou a operação foi reutilizada. Atualize a equipe.':code==='42501'?'Seu perfil não pode administrar este membro.':'O cadastro está indisponível. Tente novamente com a mesma operação.';
// Erros dos convites (migration 20261102170000): o banco levanta um código fixo
// na mensagem, que a API traduz. Os da página pública levam `codigo` para a
// tela mostrar o estado certo (expirado, já usado, cancelado).
const inviteErrors={
  EMAIL_CADASTRADO:[409,'Este e-mail já possui uma conta. Para quem já foi da equipe, use "Reativar membro".'],
  CONVITE_PENDENTE:[409,'Já existe um convite pendente para este e-mail. Use "Reenviar" na lista de convites pendentes.'],
  LIMITE_DE_MEMBROS:[409,'Limite do plano atingido. Desative um membro, cancele um convite pendente ou altere o plano.'],
  OPERACAO_REUTILIZADA:[409,'Os dados mudaram ou a operação foi reutilizada. Atualize a equipe.'],
  CONVITE_INDISPONIVEL:[404,'Este convite não está disponível. Atualize a equipe.'],
  GESTAO_INDISPONIVEL:[403,'Seu perfil não pode administrar a equipe.'],
  CONVITE_INVALIDO:[404,'Este link de convite não é válido. Confira se copiou o endereço inteiro ou peça um novo convite.'],
  CONVITE_EXPIRADO:[410,'Este convite expirou. Peça a quem convidou para reenviar.'],
  CONVITE_USADO:[409,'Este convite já foi usado. Entre com o seu e-mail e a sua senha.'],
  CONVITE_CANCELADO:[410,'Este convite foi cancelado. Se ainda precisa de acesso, fale com quem convidou.'],
  CONVITE_EM_USO:[409,'Este convite está sendo aceito em outra janela. Aguarde um instante e entre com o seu e-mail e a sua senha.'],
  CONTA_NAO_CORRESPONDE:[409,'Não foi possível concluir o convite. Peça um novo convite a quem convidou.'],
  ASSINATURA_NECESSARIA:[402,'A assinatura desta organização não está vigente. Fale com quem convidou.']
};
const inviteError=(error,{publico=false}={})=>{
  const known=inviteErrors[error?.message];
  if(known)return fail(known[0],known[1],error.message);
  if(error?.code==='54000')return fail(409,inviteErrors.LIMITE_DE_MEMBROS[1],'LIMITE_DE_MEMBROS');
  if(error?.code==='42501')return fail(403,'Seu perfil não pode convidar, ou uma unidade escolhida não é da sua organização.');
  if(error?.code==='22023')return fail(400,'Revise o nome, o perfil e as unidades do convite.');
  if(error?.code==='BANCO_INDISPONIVEL')return Object.assign(fail(503,'Banco indisponível.'),{bancoIndisponivel:true});
  return fail(503,publico?'Não foi possível abrir o convite agora. Tente de novo em instantes.':'Os convites estão indisponíveis. Tente novamente com a mesma operação.');
};
const portalBase=env=>new URL(env.PASSWORD_RECOVERY_URL||'https://app.bopra.example/').origin;
export const inviteLink=(env,token)=>`${portalBase(env)}/portal/convite.html#convite=${token}`;

export async function registerMembers(app,{env,authAdmin,requireWebOrigin,requireCsrf,requireWebSession,notify,client,webSignIn}){
  const adminReady=Boolean(authAdmin);
  const inviteReady=Boolean(notify);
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
  const inviteRpc=async(supabase,name,args,options)=>{
    const {data,error}=await supabase.rpc(name,args);
    if(error?.code==='P4020'&&!options?.publico)throw subscriptionRpcError(error);
    if(error)throw inviteError(error,options);
    return data;
  };
  // O e-mail do convite: o link leva o token no fragmento, que não vai ao
  // servidor nem a logs. A chave da fila é o id do convite (sem dado pessoal).
  async function sendInvite(request,context,invite,token){
    const organizacao=context.account.organizacao;
    const fuso=PAISES[organizacao.pais]?.fusos?.[0]||'America/Sao_Paulo';
    try{
      await notify({tipo:'convite',email:invite.email,nome:invite.nome,organizacao:organizacao.nome||'sua organização',
        perfil:roleLabels[invite.perfil]||invite.perfil,convidadoPor:context.account.nome||'A gestão',expiraEm:invite.expiraEm,fuso,
        url:inviteLink(env,token)},{dedupeKey:`convite:${String(invite.id).toLowerCase()}`});
      return true;
    }catch(error){request.log.warn({err:{message:error.message}},'convite não enfileirado');return false;}
  }
  app.get('/v1/portal/membros',async(request,reply)=>{
    const context=await contextFor(request,reply),data=await rpc(context,'organization_members_context');
    const convites=await inviteRpc(context.supabase,'organization_member_invites',{});
    const pendentes=(Array.isArray(convites)?convites:[]).filter(item=>item.estado==='valido').length;
    return {...data,uso:{...data.uso,convites:pendentes},convites:Array.isArray(convites)?convites:[],modo:'postgres',
      cadastroDisponivel:inviteReady,conviteDisponivel:inviteReady,redefinicaoAdminDisponivel:false};
  });
  // Cadastro com senha provisória: substituído pelo convite (02/11/2026). Os
  // apps Android e iOS não usam esta rota; a resposta explica o novo caminho.
  app.post('/v1/portal/membros',{config:{rateLimit:{max:30,timeWindow:'15 minutes'}}},async()=>{
    throw fail(410,'O cadastro com senha foi substituído pelo convite. Use "Convidar pessoa" em Equipe e membros.','CADASTRO_POR_CONVITE');
  });
  app.patch('/v1/portal/membros/:id',{schema:editMemberSchema,config:{rateLimit:{max:30,timeWindow:'15 minutes'}}},async(request,reply)=>{
    const context=await contextFor(request,reply,true),body=request.body;
    if(body.senha)throw fail(409,'Neste ambiente, a redefinição de senha deve ser solicitada pelo titular pela recuperação de acesso.');
    return rpc(context,'save_organization_member',{p_user_id:request.params.id,p_operation_id:body.operacaoId,p_base_version:body.versaoBase,
      p_body:{nome:body.nome.trim(),perfil:body.perfil,ativo:body.ativo,unidades:body.unidades}});
  });

  app.post('/v1/portal/convites',{schema:createInviteSchema,config:{rateLimit:{max:30,timeWindow:'15 minutes'}}},async(request,reply)=>{
    const context=await contextFor(request,reply,true);
    if(!inviteReady)throw fail(503,'O envio de convites por e-mail não está configurado neste ambiente.','CONVITE_INDISPONIVEL');
    const body=request.body,token=randomBytes(32).toString('base64url');
    const data=await inviteRpc(context.supabase,'create_member_invite',{p_operation_id:body.operacaoId,p_token_hash:tokenHash(token),
      p_body:{nome:body.nome.trim(),email:body.email.trim().toLowerCase(),perfil:body.perfil,unidades:body.unidades}});
    // Repetição da mesma operação: o convite já existe e o e-mail já saiu.
    if(data?.estado!=='criado')return reply.code(200).send({convite:data.convite,enviado:true});
    const enviado=await sendInvite(request,context,data.convite,token);
    return reply.code(201).send({convite:data.convite,enviado});
  });
  app.post('/v1/portal/convites/:id/reenviar',{schema:resendInviteSchema,config:{rateLimit:{max:30,timeWindow:'15 minutes'}}},async(request,reply)=>{
    const context=await contextFor(request,reply,true);
    if(!inviteReady)throw fail(503,'O envio de convites por e-mail não está configurado neste ambiente.','CONVITE_INDISPONIVEL');
    const token=randomBytes(32).toString('base64url');
    const data=await inviteRpc(context.supabase,'resend_member_invite',{p_invite_id:request.params.id,p_operation_id:request.body.operacaoId,p_token_hash:tokenHash(token)});
    if(data?.estado!=='criado')return {convite:data.convite,enviado:true};
    return {convite:data.convite,enviado:await sendInvite(request,context,data.convite,token)};
  });
  app.post('/v1/portal/convites/:id/cancelar',{schema:revokeInviteSchema,config:{rateLimit:{max:30,timeWindow:'15 minutes'}}},async(request,reply)=>{
    const context=await contextFor(request,reply,true);
    return inviteRpc(context.supabase,'revoke_member_invite',{p_invite_id:request.params.id});
  });

  // Página pública do convite (site/portal/convite.html). Sem sessão: quem tem
  // o link tem o token. Fora do estado válido, só o estado volta.
  app.get('/v1/web/convites/:token',{schema:previewInviteSchema,config:{rateLimit:{max:30,timeWindow:'1 minute'}}},async(request,reply)=>{
    requireWebOrigin(request);
    reply.header('Referrer-Policy','no-referrer').header('X-Robots-Tag','noindex, nofollow');
    const token=request.params.token;
    if(!tokenFormat.test(token))return reply.code(404).send({erro:inviteErrors.CONVITE_INVALIDO[1],codigo:'CONVITE_INVALIDO',estado:'invalido'});
    const data=await inviteRpc(client({},request.serviceSignal),'member_invite_preview',{p_token_hash:tokenHash(token)},{publico:true});
    if(!data||typeof data!=='object')return reply.code(404).send({erro:inviteErrors.CONVITE_INVALIDO[1],codigo:'CONVITE_INVALIDO',estado:'invalido'});
    if(data.estado!=='valido')return {estado:data.estado==='substituido'?'cancelado':data.estado,substituido:data.estado==='substituido',...(data.email?{email:data.email}:{})};
    return {estado:'valido',organizacao:data.organizacao,nome:data.nome,email:data.email,perfil:data.perfil,perfilNome:roleLabels[data.perfil]||data.perfil,
      expiraEm:data.expiraEm,convidadoPor:data.convidadoPor};
  });
  app.post('/v1/web/convites/aceitar',{schema:acceptInviteSchema,config:{rateLimit:{max:10,timeWindow:'15 minutes'}}},async(request,reply)=>{
    requireWebOrigin(request);
    reply.header('Referrer-Policy','no-referrer');
    if(!adminReady)throw fail(503,'O aceite de convites não está configurado neste ambiente.','CONVITE_INDISPONIVEL');
    const {token,senha}=request.body,hash=tokenHash(token),anon=client({},request.serviceSignal);
    // Fase 1: o banco reserva o UUID da conta e um nonce desta tentativa
    // (uma tentativa por vez: o duplo clique recebe CONVITE_EM_USO).
    const claim=await inviteRpc(anon,'claim_member_invite',{p_token_hash:hash},{publico:true});
    if(!uuid.test(claim?.usuarioId)||!uuid.test(claim?.nonce)||!uuid.test(claim?.conviteId)||!uuid.test(claim?.organizacaoId))throw fail(503,'Reserva do convite inválida.');
    const admin=authAdmin(request.serviceSignal);
    const appMetadata={saniflowInvite:{inviteId:claim.conviteId,organizationId:claim.organizacaoId,nonce:claim.nonce}};
    let found=await admin.getUserById(claim.usuarioId);
    if(found.error&&found.error.status!==404)throw fail(503,'Não foi possível criar a conta agora. Tente de novo em instantes.');
    let created;
    if(!found.data?.user){
      // A senha é da própria pessoa: sem a marca trocaDeSenhaObrigatoria.
      created=await admin.createUser({id:claim.usuarioId,email:claim.email,password:senha,email_confirm:true,
        user_metadata:{display_name:claim.nome},app_metadata:appMetadata});
    }else{
      // Retomada de uma tentativa que caiu depois de criar a conta: a conta
      // reservada, ainda sem vínculo, recebe a senha e o nonce desta tentativa.
      if(String(found.data.user.email||'').toLowerCase()!==claim.email)throw fail(409,inviteErrors.CONTA_NAO_CORRESPONDE[1],'CONTA_NAO_CORRESPONDE');
      created=await admin.updateUserById(claim.usuarioId,{password:senha,app_metadata:{...(found.data.user.app_metadata||{}),...appMetadata}});
    }
    if(created.error)throw fail(created.error.status===422||created.error.code==='weak_password'?400:503,
      created.error.status===422||created.error.code==='weak_password'?'Use uma senha de 12 a 128 caracteres com maiúscula, minúscula, número e símbolo.':'Não foi possível criar a conta agora. Tente de novo em instantes.',
      created.error.status===422||created.error.code==='weak_password'?'SENHA_FRACA':undefined);
    // Fase 2: vínculo, unidades e convite usado na mesma transação.
    const done=await inviteRpc(anon,'finalize_member_invite',{p_token_hash:hash,p_user_id:claim.usuarioId,p_nonce:claim.nonce},{publico:true});
    const email=String(done?.email||claim.email);
    // Entra logada; se a entrada falhar, a página leva à tela de entrada com o e-mail.
    let sessao=null;
    try{sessao=await webSignIn(request,reply,{email,senha});}
    catch(error){request.log.warn({err:{message:error.message}},'entrada depois do convite não concluída');}
    return {ok:true,email,organizacao:done?.organizacao||null,entrou:Boolean(sessao),...(sessao||{})};
  });
}
