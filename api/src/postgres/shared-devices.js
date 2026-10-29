// Aparelho da cozinha e PIN por pessoa (item 9 do plano), no PostgreSQL próprio.
// Roda no pool do bopra_auth, como o login: as tabelas são de auth e o vínculo
// da pessoa com a unidade vem das funções SECURITY DEFINER da migration
// 20261030110000_pin_aparelho_compartilhado.sql.
import { randomUUID,timingSafeEqual } from 'node:crypto';
import { transaction } from './database.js';
import { token,digest,hashPin,verifyPassword } from './passwords.js';
import { PIN_SESSION_MINUTES,PIN_MAX_FAILURES,PIN_LOCK_MINUTES,pinRefused,pinLocked } from '../shared-devices.js';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const secretFormat=/^[A-Za-z0-9_-]{43}$/;
const forbidden=()=>Object.assign(new Error('Só a gestão da conta habilita e revoga o aparelho da cozinha.'),{statusCode:403});
const ZERO=Buffer.alloc(32);

export function sharedDeviceService(pool,{mint,active}){
  // O segredo é conferido pelo hash, em tempo constante; aparelho ausente ou
  // revogado faz a mesma comparação contra zeros.
  async function device(c,id,secret){
    if(typeof id!=='string'||!uuid.test(id)||typeof secret!=='string'||!secretFormat.test(secret))return null;
    const row=(await c.query('select id,organization_id,unit_id,secret_hash from auth.shared_devices where id=$1 and revoked_at is null',[id])).rows[0];
    const expected=row?Buffer.from(row.secret_hash,'hex'):ZERO,actual=Buffer.from(digest(secret),'hex');
    return timingSafeEqual(expected,actual)&&row?row:null;
  }
  const isManager=async(c,actorId,organizationId,unitId=null)=>
    (await c.query('select auth.shared_device_manager($1::uuid,$2::uuid,$3::uuid) as ok',[actorId,organizationId,unitId])).rows[0]?.ok===true;
  // O mesmo trabalho de scrypt quando a pessoa, o aparelho ou o PIN não existem.
  const decoy=pin=>verifyPassword(typeof pin==='string'?pin:'',null);

  return {
    async registerDevice({actorId,organizationId,unitId,name}){
      const secret=token();
      return transaction(pool,async c=>{
        if(!await isManager(c,actorId,organizationId,unitId))throw forbidden();
        const r=await c.query(`insert into auth.shared_devices(organization_id,unit_id,name,secret_hash,created_by)
          values($1,$2,$3,$4,$5) returning id,created_at`,[organizationId,unitId,name,digest(secret),actorId]);
        return {id:r.rows[0].id,unidadeId:unitId,nome:name,criadoEm:r.rows[0].created_at.toISOString(),segredo:secret};
      });
    },
    async listDevices({actorId,organizationId}){
      const c=await pool.connect();
      try{
        if(!await isManager(c,actorId,organizationId))throw forbidden();
        const r=await c.query('select * from auth.shared_devices_of($1,$2)',[actorId,organizationId]);
        return r.rows.map(row=>({id:row.id,unidadeId:row.unit_id,unidade:row.unit_name,nome:row.name,
          criadoEm:row.created_at.toISOString(),criadoPor:row.created_by_name||null,revogadoEm:row.revoked_at?.toISOString()||null}));
      }finally{c.release();}
    },
    // Revogar é idempotente e derruba a sessão por PIN aberta no aparelho.
    async revokeDevice({actorId,organizationId,deviceId}){
      return transaction(pool,async c=>{
        if(!await isManager(c,actorId,organizationId))throw forbidden();
        const r=await c.query('update auth.shared_devices set revoked_at=coalesce(revoked_at,now()) where id=$1 and organization_id=$2 returning id',[deviceId,organizationId]);
        if(!r.rowCount)return false;
        await c.query('delete from auth.sessions where shared_device_id=$1',[deviceId]);
        return true;
      });
    },
    async pinStatus({userId}){
      const r=await pool.query('select updated_at from auth.user_pins where user_id=$1',[userId]);
      return {definido:r.rowCount===1,atualizadoEm:r.rows[0]?.updated_at.toISOString()||null};
    },
    // A pessoa cria ou troca o próprio PIN com a sessão normal dela; trocar
    // zera erros e bloqueio.
    async setPin({userId,pin}){
      const encoded=await hashPin(pin);
      await pool.query(`insert into auth.user_pins(user_id,pin_hash) values($1,$2)
        on conflict(user_id) do update set pin_hash=excluded.pin_hash,failed_count=0,locked_until=null,updated_at=now()`,[userId,encoded]);
    },
    async removePin({userId}){await pool.query('delete from auth.user_pins where user_id=$1',[userId]);},
    async signers({deviceId,secret}){
      const c=await pool.connect();
      try{
        const found=await device(c,deviceId,secret);
        if(!found)return null;
        const r=await c.query('select id,name from auth.pin_signers($1)',[found.id]);
        return {unidadeId:found.unit_id,pessoas:r.rows.map(row=>({id:row.id,nome:row.name}))};
      }finally{c.release();}
    },
    async signInWithPin({deviceId,secret,personId,pin}){
      const outcome=await transaction(pool,async c=>{
        const found=await device(c,deviceId,secret);
        if(!found||typeof personId!=='string'||!uuid.test(personId)){await decoy(pin);return {status:'refused'};}
        // Mesma ordem de travas da redefinição de senha: conta, depois PIN.
        const user=(await c.query('select * from auth.users where id=$1 for update',[personId])).rows[0];
        const row=user&&(await c.query('select pin_hash,failed_count,coalesce(locked_until>now(),false) as locked from auth.user_pins where user_id=$1 for update',[personId])).rows[0];
        const signer=row&&(await c.query('select auth.pin_signer($1,$2) as ok',[personId,found.id])).rows[0]?.ok===true;
        if(!row||!signer||user.disabled){await decoy(pin);return {status:'refused'};}
        if(row.locked)return {status:'locked'};
        if(!await verifyPassword(pin,row.pin_hash)){
          const failures=row.failed_count+1;
          if(failures>=PIN_MAX_FAILURES){
            await c.query(`update auth.user_pins set failed_count=0,locked_until=now()+($2::int*interval '1 minute') where user_id=$1`,[personId,PIN_LOCK_MINUTES]);
            return {status:'locked'};
          }
          await c.query('update auth.user_pins set failed_count=$2 where user_id=$1',[personId,failures]);
          return {status:'refused'};
        }
        if(!await active(c,personId))return {status:'refused'};
        await c.query('update auth.user_pins set failed_count=0,locked_until=null where user_id=$1',[personId]);
        // Uma sessão por PIN por aparelho: a da pessoa anterior cai aqui também.
        await c.query('delete from auth.sessions where shared_device_id=$1',[found.id]);
        const session=await mint(c,user,'access',randomUUID(),{lifetimeMinutes:PIN_SESSION_MINUTES,sharedDeviceId:found.id});
        return {status:'ok',session};
      });
      if(outcome.status==='locked')throw pinLocked();
      if(outcome.status!=='ok')throw pinRefused();
      return outcome.session;
    }
  };
}
