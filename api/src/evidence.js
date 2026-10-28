import { createHash } from 'node:crypto';
import { subscriptionRpcError } from './subscription-access.js';
import { jpegCandidate,decodeJpeg } from './image-validation.js';

const uuid='^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
const idField={type:'string',pattern:uuid};
const params={type:'object',additionalProperties:false,required:['id'],properties:{id:idField}};
const unavailable=()=>Object.assign(new Error('O armazenamento de evidências está indisponível.'),{statusCode:503});
function sessionId(context){
  let id=context.sessionId||context.session?.session_id;
  try{id ||=JSON.parse(Buffer.from((context.token||context.session?.access_token||'').split('.')[1],'base64url').toString('utf8')).session_id;}catch{}
  if(typeof id!=='string'||!new RegExp(uuid).test(id))throw Object.assign(new Error('Sessão encerrada.'),{statusCode:401});
  return id;
}
function failStore(error){
  const billingError=subscriptionRpcError(error);if(billingError)return billingError;
  const status=error.code==='28000'?401:error.code==='42501'?403:['22023','23505','40001','54000','55000','P0001'].includes(error.code)?409:503;
  return Object.assign(new Error(status===401?'Sessão encerrada.':status===403?'Seu perfil não pode enviar esta evidência.':status===409?'O arquivo mudou ou excede o limite da empresa. Revise antes de reenviar.':'O armazenamento de evidências está indisponível.'),{statusCode:status});
}
function validMetadata(value,id){
  if(!value||typeof value.id!=='string'||value.id.toLowerCase()!==id.toLowerCase()||![value.organizationId,value.unitId,value.visitId].every(v=>typeof v==='string'&&new RegExp(uuid).test(v))||!/^[0-9a-f]{64}$/.test(value.sha256||'')||!Number.isSafeInteger(value.size)||value.size<4||value.size>5*1024*1024)return false;
  const prefix=`${value.organizationId}/${value.unitId}/${value.visitId}/`;
  return typeof value.path==='string'&&value.path.startsWith(prefix)&&/^[0-9a-f]{32}\.jpg$/.test(value.path.slice(prefix.length));
}

export async function registerEvidence(app,{evidenceStore,requireBearer,requireWebSession,requireWebOrigin,requireCsrf}){
  let uploads=0;
  const release=async request=>{if(request.evidenceSlot){request.evidenceSlot=false;uploads--;}};
  app.addHook('onRequestAbort',release);
  async function contextFor(request,reply,write=false){
    if(request.headers.authorization)return requireBearer(request);
    if(write){requireWebOrigin(request);requireCsrf(request);}
    return requireWebSession(request,reply);
  }
  app.post('/v1/anexos/:id/arquivo',{
    bodyLimit:7*1024*1024,
    config:{rateLimit:{max:10,timeWindow:'1 minute'}},
    onRequest:async(request,reply)=>{
      // Reject unauthenticated senders before reading their potentially large body.
      request.evidenceContext=await contextFor(request,reply,true);
      if(uploads>=2)throw Object.assign(new Error('O envio está ocupado. Aguarde e tente novamente.'),{statusCode:503});
      uploads++;request.evidenceSlot=true;
    },
    onResponse:release,
    schema:{params,body:{type:'object',additionalProperties:false,required:['unidadeId','visitaId','tipo','capturadoEmMillis','sha256','conteudo'],properties:{
      unidadeId:idField,visitaId:idField,tipo:{const:'image/jpeg'},capturadoEmMillis:{type:'integer',minimum:0,maximum:4102444800000},
      sha256:{type:'string',pattern:'^[0-9a-f]{64}$'},conteudo:{type:'string',minLength:8,maxLength:Math.ceil(5*1024*1024/3)*4}
    }}}
  },async(request,reply)=>{
    const context=request.evidenceContext;
    if(!evidenceStore)throw unavailable();
    const sid=sessionId(context),bytes=jpegCandidate(request.body.conteudo,request.body.sha256);
    const args={actorId:context.user.id,sessionId:sid,unitId:request.body.unidadeId.toLowerCase(),visitId:request.body.visitaId.toLowerCase(),id:request.params.id.toLowerCase(),sha256:request.body.sha256,size:bytes.length,capturedMillis:request.body.capturadoEmMillis};
    let reservation;
    try{reservation=await evidenceStore.reserve(args);}catch(error){throw failStore(error);}
    if(!validMetadata(reservation,args.id)||reservation.sha256!==args.sha256||reservation.size!==args.size||reservation.unitId!==args.unitId||reservation.visitId!==args.visitId||typeof reservation.approved!=='boolean')throw unavailable();
    if(!reservation.approved){
      // The database authorizes the parent and actor before starting the decoder.
      await decodeJpeg(bytes);
      const storage=context.supabase.storage.from('saniflow-evidencias');
      const uploaded=await storage.upload(reservation.path,bytes,{contentType:'image/jpeg',upsert:false});
      // Only a successful immutable upload of these validated bytes may be
      // approved. A subsequent reservation rotates an orphaned quarantine path.
      if(uploaded.error)throw Object.assign(new Error('Não foi possível enviar esta evidência. Atualize a visita antes de tentar novamente.'),{statusCode:409});
      try{await evidenceStore.approve({...args,path:reservation.path});}catch(error){throw failStore(error);}
    }
    return reply.code(reservation.approved?200:201).send({id:reservation.id,sha256:reservation.sha256,caminho:reservation.path});
  });

  app.get('/v1/anexos/:id/arquivo',{schema:{params},config:{rateLimit:{max:60,timeWindow:'1 minute'}}},async(request,reply)=>{
    const context=await contextFor(request,reply);
    const {data,error}=await context.supabase.rpc('evidence_metadata',{p_id:request.params.id});
    if(error||!validMetadata(data,request.params.id)||data.approved!==true)return reply.code(error?.code==='28000'?401:404).send({erro:'Esta evidência não está disponível para sua conta.'});
    const result=await context.supabase.storage.from('saniflow-evidencias').download(data.path);
    if(result.error||!result.data||result.data.size!==data.size)throw unavailable();
    const bytes=Buffer.from(await result.data.arrayBuffer());
    if(createHash('sha256').update(bytes).digest('hex')!==data.sha256)throw unavailable();
    return reply.type('image/jpeg').header('X-Saniflow-File-Revision',data.sha256).header('Content-Disposition','inline; filename="evidencia.jpg"').send(bytes);
  });
}
