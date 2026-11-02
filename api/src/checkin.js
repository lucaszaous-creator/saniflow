// Check-in e check-out da visita com localização (G7). Espelha
// core/checklist/CheckInDaVisita.kt; os dois conferem
// core/src/test/resources/checkin-casos.json. O app grava o ponto no corpo da
// visita (checkInLatitude, checkInLongitude, checkInPrecisaoM, checkInEmMillis e
// o mesmo com checkOut); o banco confere o formato
// (20261030170000_checkin_e_rotinas.sql). Aqui só se monta a frase do portal.

const RAIO_DA_TERRA_M=6_371_008.8;
const rad=g=>g*Math.PI/180;

export function distanciaEmMetros(ponto,latitude,longitude){
  const f1=rad(ponto.latitude),f2=rad(latitude),df=rad(latitude-ponto.latitude),dl=rad(longitude-ponto.longitude);
  const h=Math.sin(df/2)*Math.sin(df/2)+Math.cos(f1)*Math.cos(f2)*Math.sin(dl/2)*Math.sin(dl/2);
  return 2*RAIO_DA_TERRA_M*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));
}

/** `15 m`, `980 m`, `1,3 km`. */
export function metros(valor){
  const m=Math.round(valor);
  if(m<1000)return `${m} m`;
  const decimos=Math.round(valor/100);
  return `${Math.floor(decimos/10)},${decimos%10} km`;
}

/** `Check-in 08:12 · ±15 m · a 40 m da unidade`, ou `… · sem localização`. */
export function frase(rotulo,hora,ponto,unidadeLatitude=null,unidadeLongitude=null){
  if(!ponto)return `${rotulo} ${hora} · sem localização`;
  const partes=[`${rotulo} ${hora}`];
  if(ponto.precisaoM!=null)partes.push(`±${metros(ponto.precisaoM)}`);
  if(unidadeLatitude!=null&&unidadeLongitude!=null)partes.push(`a ${metros(distanciaEmMetros(ponto,unidadeLatitude,unidadeLongitude))} da unidade`);
  return partes.join(' · ');
}

export function linkDoMapa(ponto){
  const lat=ponto.latitude.toFixed(5),lon=ponto.longitude.toFixed(5);
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=18/${lat}/${lon}`;
}

export const pontoValido=(latitude,longitude,precisaoM)=>typeof latitude==='number'&&typeof longitude==='number'
  &&Number.isFinite(latitude)&&Number.isFinite(longitude)&&latitude>=-90&&latitude<=90&&longitude>=-180&&longitude<=180
  &&(precisaoM==null||(typeof precisaoM==='number'&&precisaoM>=0&&precisaoM<=100_000));

const CAMPOS=prefixo=>['Latitude','Longitude','PrecisaoM','EmMillis'].map(c=>prefixo+c);
const presente=(corpo,prefixo)=>CAMPOS(prefixo).some(k=>corpo?.[k]!=null);
const mesmo=(a,b,prefixo)=>CAMPOS(prefixo).every(k=>(a?.[k]??null)===(b?.[k]??null));
function formatoOk(corpo,prefixo){
  if(!presente(corpo,prefixo))return true;
  const em=corpo[`${prefixo}EmMillis`];
  return pontoValido(corpo[`${prefixo}Latitude`],corpo[`${prefixo}Longitude`],corpo[`${prefixo}PrecisaoM`]??null)
    &&Number.isSafeInteger(em)&&em>=0&&em<=4102444800000;
}

/**
 * Contrato dos pontos no corpo da visita, como o banco (20261030170000): par
 * completo e dentro da faixa; check-in só pela dona da visita e imutável depois
 * de gravado; check-out só junto do encerramento. Devolve o código ou null.
 */
export function checkInError(merged,previous,actor){
  if(!formatoOk(merged,'checkIn')||!formatoOk(merged,'checkOut'))return 'VISITA_INVALIDA';
  if(presente(merged,'checkOut')&&merged?.encerradaEmMillis==null)return 'VISITA_INVALIDA';
  if(presente(previous,'checkIn')&&!mesmo(previous,merged,'checkIn'))return 'VISITA_CHECKIN_IMUTAVEL';
  if(presente(merged,'checkIn')&&!presente(previous,'checkIn')&&merged?.donoId!==actor)return 'SEM_PERMISSAO';
  if(presente(merged,'checkOut')&&!mesmo(previous,merged,'checkOut')&&merged?.donoId!==actor)return 'SEM_PERMISSAO';
  return null;
}

// Um formatador por fuso (o snapshot chama isto para cada visita).
const horas=new Map();
const hora=(ms,fuso)=>{const z=fuso||'America/Sao_Paulo';let f=horas.get(z);if(!f){f=new Intl.DateTimeFormat('pt-BR',{timeZone:z,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});horas.set(z,f);}return f.format(new Date(ms));};

/**
 * O que o detalhe da visita no portal desenha: uma linha por ponto, com o link do
 * mapa quando há coordenada. Sem ponto, a hora vem do início ou do encerramento.
 */
export function localizacaoDaVisita(corpo,fuso,unidade=null){
  const ponto=prefixo=>{
    const lat=corpo?.[`${prefixo}Latitude`],lon=corpo?.[`${prefixo}Longitude`],precisao=corpo?.[`${prefixo}PrecisaoM`];
    return pontoValido(lat,lon,precisao??null)?{latitude:lat,longitude:lon,precisaoM:precisao??null}:null;
  };
  const linha=(rotulo,prefixo,emPadrao)=>{
    const p=ponto(prefixo),em=Number(corpo?.[`${prefixo}EmMillis`])||Number(emPadrao)||null;
    if(!em)return null;
    return {frase:frase(rotulo,hora(em,fuso),p,unidade?.latitude??null,unidade?.longitude??null),mapa:p?linkDoMapa(p):null};
  };
  const entrada=linha('Check-in','checkIn',corpo?.iniciadaEmMillis);
  const saida=corpo?.encerradaEmMillis?linha('Check-out','checkOut',corpo.encerradaEmMillis):null;
  return {checkIn:entrada,checkOut:saida};
}
