import { createCipheriv,createDecipheriv,randomBytes } from 'node:crypto';
import { transaction } from './database.js';
import { renderizar } from '../notificacoes/modelos.js';
export async function createMailer(env,pool,{transport,worker=true}={}){
  if(!env.SMTP_HOST&&!transport)return null;
  const key=Buffer.from(env.MAIL_ENCRYPTION_KEY||'','base64');
  if(key.length!==32)throw new Error('MAIL_ENCRYPTION_KEY deve conter 32 bytes em base64.');
  if(!env.SMTP_FROM||/[\r\n]/.test(env.SMTP_FROM))throw new Error('Configure SMTP_FROM.');
  if(!transport){
    const {default:nodemailer}=await import('nodemailer');
    transport=nodemailer.createTransport({host:env.SMTP_HOST,port:Number(env.SMTP_PORT||587),
      secure:env.SMTP_PORT==='465',requireTLS:true,
      auth:{user:env.SMTP_USER,pass:env.SMTP_PASSWORD},
      tls:{rejectUnauthorized:true,minVersion:'TLSv1.2'},
      connectionTimeout:10000,socketTimeout:15000,logger:false,debug:false});
  }
  const seal=value=>{
    const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);
    const data=Buffer.concat([c.update(JSON.stringify(value),'utf8'),c.final()]);
    return Buffer.concat([iv,c.getAuthTag(),data]).toString('base64');
  };
  const open=value=>{
    const b=Buffer.from(value,'base64'),d=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));
    d.setAuthTag(b.subarray(12,28));
    return JSON.parse(Buffer.concat([d.update(b.subarray(28)),d.final()]).toString('utf8'));
  };
  let stopped=false,running=null;
  async function drain(){
    if(stopped||running)return;
    running=transaction(pool,async c=>{
      const r=await c.query(`select id,payload,created_at from auth.mail_outbox where delivered_at is null and attempts<8
        and next_attempt<=now() and created_at>now()-interval '6 hours'
        order by created_at for update skip locked limit 10`);
      for(const row of r.rows){
        try{
          const message=open(row.payload);
          // A recuperação vale 30 minutos: depois disso não adianta enviar.
          if(!message.tipo&&Date.now()-new Date(row.created_at).getTime()>30*60*1000){
            await c.query('update auth.mail_outbox set delivered_at=now(),payload=$2 where id=$1',[row.id,'']);continue;
          }
          const email=renderizar(message);
          await transport.sendMail({from:env.SMTP_FROM,to:message.email,subject:email.assunto,
            // Pedido de acesso: responder vai para quem pediu (e-mail já validado no schema).
            ...(message.tipo==='pedido_acesso'&&typeof message.responderPara==='string'?{replyTo:message.responderPara}:{}),
            text:email.texto,html:email.html,disableFileAccess:true,disableUrlAccess:true});
          await c.query('update auth.mail_outbox set delivered_at=now(),payload=$2 where id=$1',[row.id,'']);
        }catch{
          await c.query("update auth.mail_outbox set attempts=attempts+1,next_attempt=now()+interval '2 minutes' where id=$1",[row.id]);
        }
      }
      await c.query("delete from auth.mail_outbox where created_at<now()-interval '1 day'");
    }).catch(()=>{}).finally(()=>{running=null;});
    await running;
  }
  // Só a instância WORKER=1 envia; as outras só põem na fila (auth.mail_outbox).
  const timer=worker?setInterval(drain,5000):null;timer?.unref();
  return {
    // dedupeKey (opcional) identifica a operação que gerou o e-mail, nunca a
    // pessoa: a mesma chave enfileira uma vez só, mesmo com chamadas simultâneas.
    enqueue:async(message,{dedupeKey=null}={})=>{
      if(dedupeKey===null){await pool.query('insert into auth.mail_outbox(payload)values($1)',[seal(message)]);return true;}
      const r=await pool.query('insert into auth.mail_outbox(payload,dedupe_key)values($1,$2) on conflict (dedupe_key) do nothing',[seal(message),dedupeKey]);
      return r.rowCount===1;
    },
    // Enfileira dentro de uma transação já aberta (alertas marcados no mesmo commit).
    enqueueWith:async(client,message)=>{await client.query('insert into auth.mail_outbox(payload)values($1)',[seal(message)]);},
    drain,
    close:async()=>{stopped=true;if(timer)clearInterval(timer);await running;transport.close?.();}
  };
}
