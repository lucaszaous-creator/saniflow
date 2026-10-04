import { subscriptionRpcError } from './subscription-access.js';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const schema={body:{type:'object',additionalProperties:false,required:['unidadeId','deviceId','data','requestId'],properties:{
  unidadeId:{type:'string',format:'uuid'},deviceId:{type:'string',format:'uuid'},requestId:{type:'string',format:'uuid'},
  data:{type:'string',pattern:'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'}
}}};
const calendarDate=value=>{
  const parsed=new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime())&&parsed.getUTCFullYear()>=1&&parsed.toISOString().slice(0,10)===value;
};
const knownZones=new Set();
const validZone=zone=>{
  if(typeof zone!=='string'||zone.length>100)return false;
  if(knownZones.has(zone))return true;
  try{new Intl.DateTimeFormat('en-US',{timeZone:zone});knownZones.add(zone);return true;}catch{return false;}
};

export async function registerLotRanges(app,{requireBearer,accountFor,requireWebSession,requireWebOrigin,requireCsrf}){
  const handler=web=>async(request,reply)=>{
    if(!calendarDate(request.body.data))throw Object.assign(new Error('Data de lote inválida.'),{statusCode:400});
    let supabase;
    if(web){
      requireWebOrigin(request);requireCsrf(request);
      ({supabase}=await requireWebSession(request,reply));
    }else{
      const context=await requireBearer(request);supabase=context.supabase;
      await accountFor(supabase,context.user);
    }
    const {unidadeId,deviceId,data:date,requestId}=request.body;
    const {data,error}=await supabase.rpc('reserve_lot_range',{
      p_unit_id:unidadeId.toLowerCase(),p_device_id:deviceId.toLowerCase(),p_date:date,p_request_id:requestId.toLowerCase()
    });
    if(error){
      const billingError=subscriptionRpcError(error);if(billingError)throw billingError;
      const statusCode=error.code==='28000'?401:error.code==='42501'?403:
        ['54000','40001','23505','55000'].includes(error.code)?409:error.code==='22023'?400:503;
      throw Object.assign(new Error(statusCode===409?'Não foi possível reservar a faixa. Tente outro pedido ou dia.':
        statusCode===403?'Reserva não autorizada para esta unidade.':statusCode===401?'Sessão inválida ou expirada.':
        statusCode===400?'Pedido de reserva inválido.':'Não foi possível reservar a faixa de lotes.'),{statusCode});
    }
    const range=Array.isArray(data)?data[0]:data;
    if(!range||typeof range.reservaId!=='string'||!uuid.test(range.reservaId)||range.unidadeId!==unidadeId.toLowerCase()||range.data!==date||!validZone(range.timeZone)
      ||!Number.isInteger(range.inicio)||!Number.isInteger(range.fim)||range.inicio<1||range.fim>999||range.fim<range.inicio||range.fim-range.inicio+1>99){
      throw Object.assign(new Error('Confirmação da reserva indisponível.'),{statusCode:503});
    }
    return reply.send({reservaId:range.reservaId,unidadeId:range.unidadeId,data:range.data,inicio:range.inicio,fim:range.fim,timeZone:range.timeZone});
  };
  app.post('/v1/lotes/faixa',{schema},handler(false));
  if(requireWebSession)app.post('/v1/portal/lotes/faixa',{schema},handler(true));
}
