import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { memberRoles,memberModules } from '../src/member-contracts.js';
export { editMemberSchema,createInviteSchema,resendInviteSchema,revokeInviteSchema,previewInviteSchema,acceptInviteSchema,INVITE_DAYS,roleLabels } from '../src/member-contracts.js';

const derive=promisify(scrypt);
export { memberRoles };
export const localModules=memberModules;
export const isManager=role=>['responsavelTecnica','nutricionista'].includes(role);
export async function hashPassword(password){
  const salt=randomBytes(16).toString('hex');
  const hash=(await derive(password,salt,64,{N:16384,r:8,p:1})).toString('hex');
  return {algorithm:'scrypt',salt,hash};
}
export async function checkPassword(password,value){
  if(value?.algorithm!=='scrypt'||!/^[a-f0-9]{32}$/.test(value.salt)||!/^[a-f0-9]{128}$/.test(value.hash))return false;
  const actual=await derive(password,value.salt,64,{N:16384,r:8,p:1});
  return timingSafeEqual(actual,Buffer.from(value.hash,'hex'));
}
