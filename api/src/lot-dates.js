const zones=new Map();

function formatter(timeZone){
  if(typeof timeZone!=='string'||timeZone.length>100)throw Object.assign(new Error('O fuso do lote está indisponível.'),{statusCode:503});
  if(!zones.has(timeZone)){
    try{zones.set(timeZone,new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}));}
    catch{throw Object.assign(new Error('O fuso do lote está indisponível.'),{statusCode:503});}
  }
  return zones.get(timeZone);
}

export function lotDate(value,timeZone){
  const format=formatter(timeZone);
  if(value==null||value==='')return '';
  // Dates and timestamps without an offset are literal local calendar values.
  // Explicit instants are projected using the zone captured by the reservation.
  if(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(value)
    &&!/(?:[Zz]|[+-]\d{2}:\d{2})$/.test(value))return value.slice(0,10);
  const numeric=typeof value==='number'||/^\d+$/.test(String(value))?Number(value):Date.parse(String(value));
  const date=new Date(numeric);
  if(!Number.isFinite(date.getTime()))return '';
  const parts=Object.fromEntries(format.formatToParts(date).map(part=>[part.type,part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function projectLotDates(body,timeZone,now=Date.now()){
  const prepared=lotDate(body.manipuladoEmIso,timeZone),expires=lotDate(body.venceEmIso,timeZone),today=lotDate(now,timeZone);
  const delta=expires?Math.round((new Date(`${expires}T12:00:00Z`)-new Date(`${today}T12:00:00Z`))/86400000):9999;
  const status=body.baixaMotivo?'Baixado':!expires?'Sem validade':delta<0?'Vencido':delta===0?'Vence hoje':delta===1?'Vence em 1 dia':'No prazo';
  return {prepared,expires,status,timeZone,validityOrigin:lotValidityOrigin(body)};
}

export function lotValidityOrigin(body){
  const rule=body.regra;
  const valid=rule&&typeof rule==='object'&&!Array.isArray(rule)&&Number.isInteger(rule.quantidade)&&rule.quantidade>0
    &&['HORAS','DIAS'].includes(String(rule.unidade).toUpperCase())
    &&['MANIPULACAO','PRODUCAO','ABERTURA','FIM_DO_DESCONGELAMENTO','FIMDODESCONGELAMENTO'].includes(String(rule.base).toUpperCase())
    &&typeof rule.venceNoFimDoDia==='boolean';
  return !valid?'ORIGEM_INDISPONIVEL':body.regraSugerida===true?'REGRA_SUGERIDA':'REGRA_REGISTRADA';
}
