import { scrypt,randomBytes,timingSafeEqual,createHash } from 'node:crypto';
import { promisify } from 'node:util';
const derive=promisify(scrypt);
export const token=()=>randomBytes(32).toString('base64url');
export const digest=value=>createHash('sha256').update(String(value)).digest('hex');
export const strongPassword=value=>typeof value==='string'&&value.length>=12&&value.length<=128
  &&/[a-z]/.test(value)&&/[A-Z]/.test(value)&&/[0-9]/.test(value)&&/[^A-Za-z0-9]/.test(value);
export async function hashPassword(value){
  if(!strongPassword(value))throw Object.assign(new Error('Use uma senha de 12 a 128 caracteres com maiúscula, minúscula, número e símbolo.'),{statusCode:400,codigo:'SENHA_FRACA'});
  return derivedHash(value);
}
// PIN do aparelho da cozinha: a regra (6 dígitos, sem trivial) é conferida antes,
// em regra-do-pin.js; aqui só o formato, e o mesmo scrypt da senha.
export async function hashPin(value){
  if(typeof value!=='string'||!/^[0-9]{6}$/.test(value))throw Object.assign(new Error('PIN inválido.'),{statusCode:400});
  return derivedHash(value);
}
async function derivedHash(value){
  const salt=randomBytes(16).toString('hex');
  const hash=await derive(value,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024});
  return ['scrypt',salt,hash.toString('hex')].join('$');
}
export async function verifyPassword(value,encoded){
  const parts=String(encoded||'').split('$');
  const valid=parts[0]==='scrypt'&&/^[0-9a-f]{32}$/.test(parts[1]||'')&&/^[0-9a-f]{128}$/.test(parts[2]||'');
  // The same work for an unknown account; never reveal account existence.
  const salt=valid?parts[1]:'00000000000000000000000000000000';
  const actual=await derive(String(value).slice(0,128),salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024});
  return valid&&timingSafeEqual(actual,Buffer.from(parts[2],'hex'));
}
