// A2: e-mail sem `;`, `>`, `<`, aspas, vírgula, parênteses nem espaço, que o
// analisador de endereços do envio poderia ler como outro destinatário.
export const emailPattern="^[A-Za-z0-9.!#$%&*+/=?^_{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$";
export const emailSchema={type:'string',minLength:3,maxLength:254,pattern:emailPattern};
// B1: a mesma regra do Auth (passwords.js e infra/supabase/config.toml):
// 12 a 128 caracteres, com minúscula, maiúscula, número e símbolo. Quem viola
// recebe 400 com codigo SENHA_FRACA (server.js, setErrorHandler).
export const strongPasswordPattern='^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[^A-Za-z0-9]).+$';
export const passwordRule='Use uma senha de 12 a 128 caracteres com maiúscula, minúscula, número e símbolo.';
export const strongPasswordSchema={type:'string',minLength:12,maxLength:128,pattern:strongPasswordPattern};
export const strongPassword=value=>typeof value==='string'&&value.length>=12&&value.length<=128&&new RegExp(strongPasswordPattern).test(value);
export const weakPasswordError=()=>Object.assign(new Error(passwordRule),{statusCode:400,codigo:'SENHA_FRACA'});
export const memberRoles=['responsavelTecnica','nutricionista','equipeCozinha','cliente'];
export const memberModules=['etiquetagem','validades','visitas','temperaturas','documentos','equipe','fichas','rotulagem','agenda'];
export const memberUnits={type:'array',maxItems:20,items:{type:'object',additionalProperties:false,required:['unidadeId','modulos'],properties:{
  unidadeId:{type:'string',format:'uuid'},modulos:{type:'array',maxItems:9,uniqueItems:true,items:{type:'string',enum:memberModules}}
}}};
const fields={operacaoId:{type:'string',format:'uuid'},nome:{type:'string',minLength:2,maxLength:160},perfil:{type:'string',enum:memberRoles},unidades:memberUnits,senha:strongPasswordSchema};
export const editMemberSchema={params:{type:'object',additionalProperties:false,required:['id'],properties:{id:{type:'string',format:'uuid'}}},
  body:{type:'object',additionalProperties:false,required:['operacaoId','versaoBase','nome','perfil','ativo','unidades'],properties:{...fields,versaoBase:{type:'integer',minimum:1,maximum:Number.MAX_SAFE_INTEGER},ativo:{type:'boolean'}}}};
// Cadastro só por convite (02/11/2026): a gestão informa nome, e-mail, perfil e
// unidades, sem senha. O token do link tem 32 bytes aleatórios em base64url
// (43 caracteres) e só o hash SHA-256 fica no banco.
export const INVITE_DAYS=7;
export const inviteTokenPattern='^[A-Za-z0-9_-]{43}$';
const inviteToken={type:'string',minLength:43,maxLength:43,pattern:inviteTokenPattern};
const inviteId={type:'object',additionalProperties:false,required:['id'],properties:{id:{type:'string',format:'uuid'}}};
export const createInviteSchema={body:{type:'object',additionalProperties:false,required:['operacaoId','nome','email','perfil','unidades'],properties:{
  operacaoId:fields.operacaoId,nome:fields.nome,perfil:fields.perfil,unidades:memberUnits,email:emailSchema
}}};
export const resendInviteSchema={params:inviteId,body:{type:'object',additionalProperties:false,required:['operacaoId'],properties:{operacaoId:fields.operacaoId}}};
export const revokeInviteSchema={params:inviteId,body:{type:'object',additionalProperties:false}};
export const previewInviteSchema={params:{type:'object',additionalProperties:false,required:['token'],properties:{token:{type:'string',maxLength:64}}}};
export const acceptInviteSchema={body:{type:'object',additionalProperties:false,required:['token','senha'],properties:{token:inviteToken,senha:strongPasswordSchema}}};
export const roleLabels={responsavelTecnica:'Responsável técnica',nutricionista:'Nutricionista',equipeCozinha:'Equipe da cozinha',cliente:'Cliente'};
