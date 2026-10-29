// Aparelho da cozinha e PIN (item 9) no ambiente local simulado. Mesmo contrato
// de api/src/postgres/shared-devices.js e as mesmas regras da migration
// 20261030110000: segredo do aparelho só como hash, PIN só como scrypt, 5 erros
// bloqueiam 15 minutos, só equipe da cozinha ativa com acesso à unidade assina,
// e a sessão aberta por PIN é da própria pessoa, com vida de 12 horas.
import { randomBytes,randomUUID,createHash,timingSafeEqual } from 'node:crypto';
import { hashPassword,checkPassword,isManager } from './local-members.mjs';
import { PIN_SESSION_MINUTES,PIN_MAX_FAILURES,PIN_LOCK_MINUTES,pinRefused,pinLocked } from '../src/shared-devices.js';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sha256=value=>createHash('sha256').update(String(value)).digest('hex');
const forbidden=()=>Object.assign(new Error('Só a gestão da conta habilita e revoga o aparelho da cozinha.'),{statusCode:403});
const DECOY={algorithm:'scrypt',salt:'0'.repeat(32),hash:'0'.repeat(128)};

export function localSharedDeviceService({state,persist,serialized,now,userFor,membershipFor,tokenSession,revokeDeviceSessions}){
  state.sharedDevices??=[];state.userPins??={};
  const manager=(actorId,orgId,unitId=null)=>{
    const member=membershipFor(actorId);
    return Boolean(member&&member.organization_id===orgId&&isManager(member.role)
      &&(unitId===null||state.units.some(unit=>unit.id===unitId&&unit.organization_id===orgId&&unit.active)));
  };
  const device=(id,secret)=>{
    if(typeof id!=='string'||!uuid.test(id)||typeof secret!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(secret))return null;
    const row=state.sharedDevices.find(item=>item.id===id&&!item.revokedAt);
    const expected=Buffer.from(row?.secretHash||'0'.repeat(64),'hex'),actual=Buffer.from(sha256(secret),'hex');
    return timingSafeEqual(expected,actual)&&row?row:null;
  };
  const signer=(userId,found)=>{
    const member=membershipFor(userId),user=userFor(userId);
    return Boolean(found&&user&&!user.disabled&&member&&member.role==='equipeCozinha'&&member.organization_id===found.organizationId
      &&state.units.some(unit=>unit.id===found.unitId&&unit.organization_id===found.organizationId&&unit.active)
      &&state.grants.some(grant=>grant.user_id===userId&&grant.organization_id===found.organizationId&&grant.unit_id===found.unitId&&grant.active));
  };
  const iso=ms=>new Date(ms).toISOString();
  return {
    registerDevice:({actorId,organizationId,unitId,name})=>serialized(async()=>{
      if(!manager(actorId,organizationId,unitId))throw forbidden();
      const secret=randomBytes(32).toString('base64url'),row={id:randomUUID(),organizationId,unitId,name,secretHash:sha256(secret),createdBy:actorId,createdAt:now(),revokedAt:null};
      state.sharedDevices.push(row);await persist();
      return {id:row.id,unidadeId:unitId,nome:name,criadoEm:iso(row.createdAt),segredo:secret};
    }),
    listDevices:async({actorId,organizationId})=>{
      if(!manager(actorId,organizationId))throw forbidden();
      return state.sharedDevices.filter(row=>row.organizationId===organizationId)
        .sort((a,b)=>Number(Boolean(a.revokedAt))-Number(Boolean(b.revokedAt))||b.createdAt-a.createdAt)
        .map(row=>({id:row.id,unidadeId:row.unitId,unidade:state.units.find(unit=>unit.id===row.unitId)?.name||null,nome:row.name,
          criadoEm:iso(row.createdAt),criadoPor:userFor(row.createdBy)?.display_name||null,revogadoEm:row.revokedAt?iso(row.revokedAt):null}));
    },
    revokeDevice:({actorId,organizationId,deviceId})=>serialized(async()=>{
      if(!manager(actorId,organizationId))throw forbidden();
      const row=state.sharedDevices.find(item=>item.id===deviceId&&item.organizationId===organizationId);
      if(!row)return false;
      row.revokedAt??=now();revokeDeviceSessions(row.id);await persist();return true;
    }),
    pinStatus:async({userId})=>{
      const pin=state.userPins[userId];
      return {definido:Boolean(pin),atualizadoEm:pin?iso(pin.updatedAt):null};
    },
    setPin:({userId,pin})=>serialized(async()=>{
      if(typeof pin!=='string'||!/^[0-9]{6}$/.test(pin))throw Object.assign(new Error('PIN inválido.'),{statusCode:400});
      state.userPins[userId]={hash:await hashPassword(pin),failedCount:0,lockedUntil:null,updatedAt:now()};await persist();
    }),
    removePin:({userId})=>serialized(async()=>{delete state.userPins[userId];await persist();}),
    // Senha trocada ou conta desativada: como o gatilho auth.revoke_user_pin.
    revokePin:userId=>{delete state.userPins[userId];},
    signers:async({deviceId,secret})=>{
      const found=device(deviceId,secret);
      if(!found)return null;
      const pessoas=Object.keys(state.userPins).filter(userId=>signer(userId,found))
        .map(userId=>({id:userId,nome:userFor(userId)?.display_name?.trim()||'Pessoa da equipe'}))
        .sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR')||a.id.localeCompare(b.id));
      return {unidadeId:found.unitId,pessoas};
    },
    signInWithPin:({deviceId,secret,personId,pin})=>serialized(async()=>{
      const found=device(deviceId,secret),entry=found&&typeof personId==='string'?state.userPins[personId]:null;
      if(!entry||!signer(personId,found)){await checkPassword(String(pin),DECOY);throw pinRefused();}
      if(entry.lockedUntil&&entry.lockedUntil>now())throw pinLocked();
      if(!await checkPassword(pin,entry.hash)){
        entry.failedCount+=1;
        if(entry.failedCount>=PIN_MAX_FAILURES){entry.failedCount=0;entry.lockedUntil=now()+PIN_LOCK_MINUTES*60_000;await persist();throw pinLocked();}
        await persist();throw pinRefused();
      }
      entry.failedCount=0;entry.lockedUntil=null;
      revokeDeviceSessions(found.id);
      return tokenSession(personId,{notAfterMs:now()+PIN_SESSION_MINUTES*60_000,sharedDeviceId:found.id});
    })
  };
}
