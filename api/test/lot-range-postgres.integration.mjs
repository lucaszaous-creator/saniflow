// Reused by the localhost runner: HTTP is real, and its RPC adapter executes
// the actual PostgreSQL function under the verified fixture actor/session.
import { randomUUID } from 'node:crypto';

export async function runLotRangePostgresChecks({request,pool,uid}){
  const cases=[];
  const check=(teste,condition)=>cases.push({teste,passou:Boolean(condition)});
  const dates=(await pool.query("select (statement_timestamp() at time zone time_zone)::date::text as today,((statement_timestamp() at time zone time_zone)::date+6)::text as allocation,((statement_timestamp() at time zone time_zone)::date-1)::text as past,((statement_timestamp() at time zone time_zone)::date+8)::text as future from public.units where id=$1",[uid(12)])).rows[0];
  const body=()=>({unidadeId:uid(12),deviceId:randomUUID(),data:dates.allocation,requestId:randomUUID()});
  const post=(actor,payload)=>request(actor,'/v1/lotes/faixa',{method:'POST',body:payload});
  const requests=[body(),body()];
  const ranges=await Promise.all(requests.map(payload=>post(1,payload)));
  const valid=result=>result.status===200&&result.data.unidadeId===uid(12)&&result.data.data===dates.allocation
    &&typeof result.data.timeZone==='string'
    &&Number.isInteger(result.data.inicio)&&Number.isInteger(result.data.fim)&&result.data.inicio>=1&&result.data.fim<=999;
  const ready=ranges.every(valid);
  check('Faixas/PG duas conexões e dispositivos não compartilham sequência',ready
    &&(ranges[0].data.fim<ranges[1].data.inicio||ranges[1].data.fim<ranges[0].data.inicio));
  if(!ready)return cases;
  const replay=await Promise.all([post(1,requests[0]),post(1,requests[0])]);
  check('Faixas/PG retries simultâneos preservam reserva, início e fim',replay.every(result=>result.status===200
    &&JSON.stringify(result.data)===JSON.stringify(ranges[0].data)));
  const forbidden=await Promise.all([4,2,3].map(actor=>post(actor,body())));
  check('Faixas/PG tenant alheio, cliente e unidade não atribuída são negados',forbidden.every(result=>result.status===403));
  const dateB=(await pool.query("select ((statement_timestamp() at time zone time_zone)::date+6)::text as allocation from public.units where id=$1",[uid(21)])).rows[0].allocation;
  const independent=await post(4,{...body(),unidadeId:uid(21),data:dateB});
  check('Faixas/PG empresa B reserva exclusivamente na própria unidade',independent.status===200&&independent.data.unidadeId===uid(21));
  const productId=randomUUID();
  const change=(entity,recordId,record)=>({id:randomUUID(),entidade:entity,registroId:recordId,tipo:'CRIACAO',
    corpo:JSON.stringify(record),criadaEmMillis:Date.now(),versaoBase:0});
  const sync=changes=>request(1,'/v1/sincronizacao/alteracoes',{method:'POST',body:changes});
  const product=change('produto',productId,{unidadeId:uid(12),nome:'Produto faixa HTTP fictício',ativo:true,regras:{}});
  const productResult=await sync([product]);
  check('Faixas/PG produto do lote existe na mesma unidade',productResult.status===200&&productResult.data.aceitos?.includes(product.id));
  if(!productResult.data.aceitos?.includes(product.id))return cases;
  const lotBody=(range,sequence=range.inicio)=>({unidadeId:uid(12),produtoId:productId,nomeDoProduto:'Produto faixa HTTP fictício',
    codigo:`L-${dates.allocation.slice(8,10)}${dates.allocation.slice(5,7)}-${String(sequence).padStart(sequence>99?3:2,'0')}`,
    reservaId:range.reservaId,manipuladoEmIso:dates.allocation,venceEmIso:dates.allocation,
    conservacao:'RESFRIADO',regraSugerida:false,quantidade:1,unidadeDeMedida:'UNIDADE'});
  const issued=ranges.map(range=>change('lote',randomUUID(),lotBody(range.data)));
  const lotResults=await Promise.all(issued.map(item=>sync([item])));
  check('Faixas/PG dois dispositivos criam lotes com suas provas e códigos distintos',lotResults.every((result,index)=>result.status===200&&result.data.aceitos?.includes(issued[index].id)));
  const noProof=lotBody(ranges[0].data);delete noProof.reservaId;
  const missing=await sync([change('lote',randomUUID(),noProof)]);
  const foreignProof=await sync([change('lote',randomUUID(),{...lotBody(ranges[0].data),reservaId:independent.data.reservaId})]);
  check('Faixas/PG criação sem prova ou com reserva de outra empresa é recusada',missing.data.recusados?.some(row=>row.motivo==='FAIXA_DE_LOTE_OBRIGATORIA')
    &&foreignProof.data.recusados?.some(row=>row.motivo==='FAIXA_DE_LOTE_INVALIDA'));
  const sameCode=lotBody(ranges[0].data,ranges[0].data.inicio+1);
  const batch=await sync([change('lote',randomUUID(),sameCode),change('lote',randomUUID(),sameCode)]);
  check('Faixas/PG dois IDs do mesmo batch não conseguem emitir o mesmo código',batch.status===200&&batch.data.aceitos?.length===1
    &&batch.data.recusados?.length===1&&batch.data.recusados[0].motivo==='LOTE_CODIGO_DUPLICADO');
  const originalZone=(await pool.query('select time_zone from public.units where id=$1',[uid(12)])).rows[0].time_zone;
  const utcNextDay=(await pool.query('select ($1::date+1)::text as date',[dates.allocation])).rows[0].date;
  let frozenReplay,frozenLot,frozenSnapshot;
  const frozenChange=change('lote',randomUUID(),{...lotBody(ranges[0].data,ranges[0].data.inicio+2),
    manipuladoEmIso:`${utcNextDay}T02:30:00Z`,venceEmIso:`${utcNextDay}T12:00:00Z`});
  try{
    await pool.query("update public.units set time_zone='UTC' where id=$1",[uid(12)]);
    frozenReplay=await post(1,requests[0]);
    frozenLot=await sync([frozenChange]);
    frozenSnapshot=await request(1,'/v1/sincronizacao/snapshot');
  }finally{
    await pool.query('update public.units set time_zone=$2 where id=$1',[uid(12),originalZone]);
  }
  check('Faixas/PG reserva preserva fuso e dia da emissão após mudança do fuso da unidade',
    frozenReplay.status===200&&frozenReplay.data.timeZone===originalZone
    &&JSON.stringify(frozenReplay.data)===JSON.stringify(ranges[0].data)
    &&frozenLot.status===200&&frozenLot.data.aceitos?.includes(frozenChange.id)
    &&frozenSnapshot.status===200&&frozenSnapshot.data.registros.lote.some(row=>row.id===frozenChange.registroId
      &&row.timeZone===originalZone&&row.corpo.manipuladoEmIso===`${utcNextDay}T02:30:00Z`));
  const outside=await Promise.all([dates.past,dates.future].map(data=>post(1,{...body(),data})));
  check('Faixas/PG janela de datas é imposta pelo banco',outside.every(result=>result.status===400));
  const malformed=await post(1,{...body(),data:'2026-02-30'});
  const injected=await post(1,{...body(),organizationId:uid(20)});
  check('Faixas/PG calendário inválido e tenant injetado são recusados',malformed.status===400&&injected.status===400);
  let last=Math.max(...ranges.map(result=>result.data.fim)),quotaValid=true;
  const intervals=ranges.map(result=>({start:result.data.inicio,end:result.data.fim}));
  for(let attempt=0;last<999&&attempt<11;attempt++){
    const next=await post(1,body());
    if(!valid(next)||next.data.inicio!==last+1||next.data.fim-next.data.inicio+1>99){quotaValid=false;break;}
    last=next.data.fim;intervals.push({start:next.data.inicio,end:next.data.fim});
  }
  const exhausted=await post(1,body());
  check('Faixas/PG limite 999 termina com conflito e nenhuma faixa sobreposta',quotaValid&&last===999&&exhausted.status===409
    &&intervals.every((range,index)=>intervals.every((other,otherIndex)=>index===otherIndex||range.end<other.start||other.end<range.start)));
  return cases;
}
