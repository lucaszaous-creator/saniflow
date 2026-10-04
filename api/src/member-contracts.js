export const memberRoles=['responsavelTecnica','nutricionista','equipeCozinha','cliente'];
export const memberModules=['etiquetagem','validades','visitas','temperaturas','documentos','equipe','fichas','rotulagem','agenda'];
export const memberUnits={type:'array',maxItems:20,items:{type:'object',additionalProperties:false,required:['unidadeId','modulos'],properties:{
  unidadeId:{type:'string',format:'uuid'},modulos:{type:'array',maxItems:9,uniqueItems:true,items:{type:'string',enum:memberModules}}
}}};
const fields={operacaoId:{type:'string',format:'uuid'},nome:{type:'string',minLength:2,maxLength:160},perfil:{type:'string',enum:memberRoles},unidades:memberUnits,senha:{type:'string',minLength:12,maxLength:128}};
export const createMemberSchema={body:{type:'object',additionalProperties:false,required:['operacaoId','nome','email','senha','perfil','unidades'],properties:{
  ...fields,email:{type:'string',minLength:3,maxLength:254,pattern:'^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$'}
}}};
export const editMemberSchema={params:{type:'object',additionalProperties:false,required:['id'],properties:{id:{type:'string',format:'uuid'}}},
  body:{type:'object',additionalProperties:false,required:['operacaoId','versaoBase','nome','perfil','ativo','unidades'],properties:{...fields,versaoBase:{type:'integer',minimum:1,maximum:Number.MAX_SAFE_INTEGER},ativo:{type:'boolean'}}}};
