import { randomUUID } from 'node:crypto';
import { transaction,result } from './database.js';
import { hashPassword,verifyPassword,token,digest } from './passwords.js';
const denied=()=>Object.assign(new Error('Sessão inválida.'),{code:'28000',statusCode:401});
const publicUser=u=>({id:u.id,email:u.email,app_metadata:u.raw_app_meta_data||{},user_metadata:u.raw_user_meta_data||{}});
export function authService(pool,{sendRecovery,origin}={}){
  async function active(c,id){
    return (await c.query('select auth.account_enabled($1::uuid) as enabled',[id])).rows[0]?.enabled===true;
  }
  // Sessão por PIN (item 9): vida total menor e o aparelho da cozinha gravado,
  // para revogar o aparelho derrubar a sessão. Sem essas opções, nada muda.
  async function mint(c,user,purpose='access',sessionId=randomUUID(),{lifetimeMinutes,sharedDeviceId}={}){
    const access=token(),refresh=token(),minutes=purpose==='recovery'?5:15;
    const device=sharedDeviceId?{column:',shared_device_id',value:',$8',params:[sharedDeviceId]}:{column:'',value:'',params:[]};
    const r=await c.query(`insert into auth.sessions(id,user_id,not_after,access_hash,access_expires_at,refresh_hash,purpose${device.column})
      values($1,$2,now()+($7::int*interval '1 minute'),$3,now()+($6::int*interval '1 minute'),$4,$5${device.value})
      returning extract(epoch from access_expires_at)::bigint as expires_at`,
      [sessionId,user.id,digest(access),digest(refresh),purpose,minutes,purpose==='recovery'?5:(lifetimeMinutes??43200),...device.params]);
    return {access_token:access,refresh_token:refresh,expires_in:minutes*60,expires_at:Number(r.rows[0].expires_at),
      token_type:'bearer',session_id:sessionId,user:publicUser(user)};
  }
  async function validate(value,purpose='access'){
    if(typeof value!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(value))throw denied();
    const r=await pool.query(`select u.*,s.id as session_id,s.purpose,
      extract(epoch from s.access_expires_at)::bigint as expires_at
      from auth.sessions s join auth.users u on u.id=s.user_id
      where s.access_hash=$1 and s.access_expires_at>now() and s.not_after>now()
      and s.purpose=$2 and not u.disabled and auth.account_enabled(u.id)`,[digest(value),purpose]);
    if(r.rowCount!==1)throw denied();
    return r.rows[0];
  }
  // A single API process coalesces browser requests refreshing the same cookie.
  // Only five seconds of in-memory reuse; revocation is checked on every reuse.
  const rotations=new Map();
  async function rotateOnce(value,operation){
    const key=digest(value),cached=rotations.get(key);
    if(cached&&cached.until>Date.now()){
      const out=await cached.promise;
      if(!out.error)try{await validate(out.data.session.access_token);}catch{return {data:null,error:{code:'28000',status:401}};}
      return out;
    }
    const promise=operation(),entry={promise,until:Date.now()+5000};
    rotations.set(key,entry);
    const timer=setTimeout(()=>{if(rotations.get(key)===entry)rotations.delete(key);},5000);timer.unref();
    const out=await promise;if(out.error)rotations.delete(key);return out;
  }
  const admin={
    getUserById:id=>result(async()=>{const r=await pool.query('select id,email,raw_user_meta_data,raw_app_meta_data from auth.users where id=$1',[id]);
      if(!r.rowCount)throw Object.assign(new Error('Ausente'),{statusCode:404});return {user:publicUser(r.rows[0])};}),
    createUser:body=>result(async()=>{
      const password=await hashPassword(body.password);
      const r=await pool.query('insert into auth.users(id,email,password_hash,raw_user_meta_data,raw_app_meta_data) values($1,$2,$3,$4,$5) returning id,email,raw_user_meta_data,raw_app_meta_data',
        [body.id||randomUUID(),body.email.trim().toLowerCase(),password,body.user_metadata||{},body.app_metadata||{}]);
      return {user:publicUser(r.rows[0])};
    })
  };
  function client(initialToken){
    let currentToken=initialToken,session;
    return {
      get accessToken(){return currentToken;},
      signInWithPassword:({email,password})=>result(async()=>{
        const r=await pool.query('select * from auth.users where email=$1',[email.trim().toLowerCase()]);
        const user=r.rows[0],valid=await verifyPassword(password,user?.password_hash);
        if(!valid||user.disabled)throw denied();
        session=await transaction(pool,async c=>{
          // A password reset racing with login must invalidate this login too.
          const locked=(await c.query('select * from auth.users where id=$1 for update',[user.id])).rows[0];
          if(locked.disabled||locked.password_hash!==user.password_hash||!await active(c,user.id))throw denied();
          return mint(c,locked);
        });
        currentToken=session.access_token;return {session,user:session.user};
      }),
      getUser:value=>result(async()=>{const user=await validate(value||currentToken);
        currentToken=value||currentToken;return {user:publicUser(user),sessionId:user.session_id};}),
      setSession:args=>result(async()=>{
        try{
          const user=await validate(args.access_token);
          // Bind the browser's refresh cookie to this same session.
          const bound=await pool.query('select 1 from auth.sessions where id=$1 and refresh_hash=$2',[user.session_id,digest(args.refresh_token)]);
          if(!bound.rowCount)throw denied();
          currentToken=args.access_token;session={...args,session_id:user.session_id,user:publicUser(user),
            expires_at:Number(user.expires_at),expires_in:Math.max(1,Number(user.expires_at)-Math.floor(Date.now()/1000))};
        }catch{
          const out=await thisRefresh(args.refresh_token);
          if(out.error)throw denied();session=out.data.session;currentToken=session.access_token;
        }
        return {session,user:session.user};
      }),
      refreshSession:args=>thisRefresh(args.refresh_token),
      signOut:({scope='local'}={})=>result(async()=>{
        let user;try{user=await validate(currentToken);}catch{try{user=await validate(currentToken,'recovery');}catch{return {};}}
        await pool.query(scope==='global'?'delete from auth.sessions where user_id=$1':'delete from auth.sessions where id=$1',
          [scope==='global'?user.id:user.session_id]);currentToken=null;return {};
      }),
      resetPasswordForEmail:(email,{redirectTo}={})=>result(async()=>{
        if(!sendRecovery)throw Object.assign(new Error('E-mail não configurado'),{statusCode:503});
        const secret=token();
        const user=await transaction(pool,async c=>{
          const row=(await c.query('select id,email from auth.users where email=$1 and not disabled for update',[email.trim().toLowerCase()])).rows[0];
          if(!row||!await active(c,row.id))return null;
          await c.query(`insert into auth.recovery(user_id,token_hash,expires_at) values($1,$2,now()+interval '30 minutes')
            on conflict(user_id) do update set token_hash=excluded.token_hash,expires_at=excluded.expires_at`,[row.id,digest(secret)]);
          return row;
        });
        // O app pede o link em /redefinir-senha/; só vale um destino do mesmo portal.
        const destino=origin&&redirectTo&&URL.canParse(redirectTo)&&new URL(redirectTo).origin===new URL(origin).origin?redirectTo:origin;
        if(user)await sendRecovery({email:user.email,url:destino+'#recovery_token='+secret});
        return {};
      }),
      verifyOtp:({token_hash,type})=>result(async()=>{
        if(type!=='recovery')throw denied();
        session=await transaction(pool,async c=>{
          const found=(await c.query('delete from auth.recovery where token_hash=$1 and expires_at>now() returning user_id',[digest(token_hash)])).rows[0];
          if(!found)throw denied();
          const user=(await c.query('select * from auth.users where id=$1 for update',[found.user_id])).rows[0];
          if(!user||user.disabled||!await active(c,user.id))throw denied();
          return mint(c,user,'recovery');
        });currentToken=session.access_token;return {session,user:session.user};
      }),
      updateUser:({password})=>result(async()=>{
        const encoded=await hashPassword(password);
        const user=await validate(currentToken,'recovery');
        await transaction(pool,async c=>{
          await c.query('select id from auth.users where id=$1 for update',[user.id]);
          const r=await c.query("delete from auth.sessions where id=$1 and purpose='recovery' and access_hash=$2 and access_expires_at>now() returning user_id",[user.session_id,digest(currentToken)]);
          if(!r.rowCount||!await active(c,user.id))throw denied();
          // A3: a senha escolhida pela própria pessoa encerra a senha provisória.
          await c.query("update auth.users set password_hash=$2,raw_app_meta_data=raw_app_meta_data-'trocaDeSenhaObrigatoria' where id=$1",[user.id,encoded]);
          await c.query('delete from auth.sessions where user_id=$1',[user.id]);
          await c.query('delete from auth.recovery where user_id=$1',[user.id]);
        });return {};
      }),
      // A3: troca da senha pela própria pessoa, com a sessão normal e a senha
      // atual. Tira a marca de senha provisória e derruba as outras sessões
      // (a atual continua, para o portal seguir sem novo login).
      changePassword:({currentPassword,newPassword})=>result(async()=>{
        const user=await validate(currentToken);
        if(!await verifyPassword(currentPassword,user.password_hash))throw Object.assign(new Error('SENHA_ATUAL_INCORRETA'),{code:'SENHA_ATUAL_INCORRETA',statusCode:400});
        if(currentPassword===newPassword)throw Object.assign(new Error('SENHA_IGUAL_A_ATUAL'),{code:'SENHA_IGUAL_A_ATUAL',statusCode:400});
        const encoded=await hashPassword(newPassword).catch(()=>{throw Object.assign(new Error('SENHA_FRACA'),{code:'SENHA_FRACA',statusCode:400});});
        await transaction(pool,async c=>{
          const locked=(await c.query('select password_hash,disabled from auth.users where id=$1 for update',[user.id])).rows[0];
          // Outra troca ou redefinição ganhou a corrida: esta não vale.
          if(!locked||locked.disabled||locked.password_hash!==user.password_hash||!await active(c,user.id))throw denied();
          const still=await c.query("select 1 from auth.sessions where id=$1 and purpose='access' and access_hash=$2 and access_expires_at>now()",[user.session_id,digest(currentToken)]);
          if(!still.rowCount)throw denied();
          await c.query("update auth.users set password_hash=$2,raw_app_meta_data=raw_app_meta_data-'trocaDeSenhaObrigatoria' where id=$1",[user.id,encoded]);
          await c.query('delete from auth.sessions where user_id=$1 and id<>$2',[user.id,user.session_id]);
          await c.query('delete from auth.recovery where user_id=$1',[user.id]);
        });
        return {};
      })
    };
    async function thisRefresh(value){
      const out=await rotateOnce(value,()=>result(async()=>{
        if(typeof value!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(value))throw denied();
        const refreshed=await transaction(pool,async c=>{
          const old=(await c.query("select s.*,u.email,u.raw_user_meta_data,u.raw_app_meta_data,u.disabled from auth.sessions s join auth.users u on u.id=s.user_id where refresh_hash=$1 and purpose='access' for update of s",[digest(value)])).rows[0];
          if(!old){
            const used=(await c.query('select session_id from auth.used_refresh where hash=$1',[digest(value)])).rows[0];
            if(used)await c.query('delete from auth.sessions where id=$1',[used.session_id]);
            return null; // Commit reuse revocation before returning the error.
          }
          if(old.disabled||new Date(old.not_after)<=new Date()||!await active(c,old.user_id))return null;
          const access=token(),refresh=token();
          await c.query('insert into auth.used_refresh(hash,session_id,expires_at) values($1,$2,$3)',[digest(value),old.id,old.not_after]);
          const r=await c.query("update auth.sessions set access_hash=$2,refresh_hash=$3,access_expires_at=least(not_after,now()+interval '15 minutes') where id=$1 returning extract(epoch from access_expires_at)::bigint as expires_at",[old.id,digest(access),digest(refresh)]);
          return {access_token:access,refresh_token:refresh,expires_in:Math.max(1,Number(r.rows[0].expires_at)-Math.floor(Date.now()/1000)),
            expires_at:Number(r.rows[0].expires_at),session_id:old.id,user:publicUser({...old,id:old.user_id})};
        });
        if(!refreshed)throw denied();session=refreshed;currentToken=session.access_token;
        return {session,user:session.user};
      }));
      if(!out.error){session=out.data.session;currentToken=session.access_token;}
      return out;
    }
  }
  return {client,validate,admin,mint,active};
}
