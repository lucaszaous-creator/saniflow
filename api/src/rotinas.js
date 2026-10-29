// Rotinas da equipe com cobrança (G18). Espelha core/rotinas/RotinaDaEquipe.kt;
// os dois conferem core/src/test/resources/rotinas-casos.json. O banco
// (20261030170000_checkin_e_rotinas.sql) guarda a programação e confere quem
// grava; esta camada converte as horas para o fuso de cada unidade, calcula as
// ocorrências do dia e as pendências para o portal desenhar e traduz os códigos.
// A nota do dia não muda: rotina esquecida é pendência, não ponto a menos.

export const TURNOS={MANHA:'Manhã',TARDE:'Tarde',NOITE:'Noite'};
export const ANTECEDENCIA_MIN=60,TOLERANCIA_MINIMA=5,TOLERANCIA_MAXIMA=240;
export const MENSAGENS={
  ROTINA_NOME_OBRIGATORIO:'Dê um nome à rotina, de 2 a 80 caracteres (por exemplo, "Rotina de abertura").',
  ROTINA_MODELO_INVALIDO:'Escolha um modelo de visita publicado desta organização.',
  ROTINA_UNIDADE_INVALIDA:'Escolha uma unidade ativa desta organização.',
  ROTINA_UNIDADE_IMUTAVEL:'A unidade da rotina não muda. Desative esta rotina e programe outra.',
  ROTINA_HORARIOS_INVALIDOS:'Escolha ao menos um turno, com o horário dentro dele: Manhã até 11:59, Tarde de 12:00 a 17:59, Noite a partir de 18:00.',
  ROTINA_DIAS_INVALIDOS:'Escolha ao menos um dia da semana.',
  ROTINA_TOLERANCIA_INVALIDA:'A tolerância vai de 5 a 240 minutos.',
  TEXTO_INVALIDO:'Remova caracteres especiais do nome.',
  TEXTO_LONGO:'O nome passou do limite de 80 caracteres.'
};

// ── Horas locais ("2026-10-29T07:00") como minutos, sem fuso ────────────────
const pad=n=>String(n).padStart(2,'0');
const minutos=local=>{const [d,h='00:00']=String(local).split('T');const [a,m,dia]=d.split('-').map(Number);const [hh,mm]=h.split(':').map(Number);return Date.UTC(a,m-1,dia,hh,mm)/60_000;};
const deMinutos=min=>{const t=new Date(min*60_000);return `${t.getUTCFullYear()}-${pad(t.getUTCMonth()+1)}-${pad(t.getUTCDate())}T${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`;};
const diaDaSemana=data=>{const d=new Date(minutos(data)*60_000).getUTCDay();return d===0?7:d;};
const hhmm=local=>String(local).slice(11,16);
const turnoDe=hora=>hora<12?'MANHA':hora<18?'TARDE':'NOITE';

/** Instante → hora local da unidade, no mesmo formato da regra. */
export function horaLocal(ms,fuso='America/Sao_Paulo'){
  const partes=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:fuso,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
    .formatToParts(new Date(ms)).map(p=>[p.type,p.value]));
  return `${partes.year}-${partes.month}-${partes.day}T${partes.hour}:${partes.minute}`;
}

export const horarioNoTurno=(turno,inicio)=>/^([01]\d|2[0-3]):[0-5]\d$/.test(String(inicio))&&turnoDe(Number(String(inicio).slice(0,2)))===turno;

export function fimDoTurno(data,turno){
  const base=minutos(`${data}T00:00`);
  return base+({MANHA:12*60,TARDE:18*60,NOITE:24*60})[turno];
}

export function detalhe(situacao,horario,tolerancia,iniciadaEm,deOntem){
  const base=(deOntem?'Ontem · ':'')+TURNOS[horario.turno];
  if(situacao==='INICIADA')return `${base} · iniciada às ${hhmm(iniciadaEm)}`;
  if(situacao==='ATRASADA')return `${base} · prevista para ${horario.inicio} · tolerância de ${tolerancia} min`;
  return `${base} · prevista para ${horario.inicio}`;
}

/** Mesma regra do núcleo: hoje inteiro e o de ontem sem início há menos de 24 h; uma visita conta uma vez. */
export function ocorrencias(rotinas,inicios,agora){
  const agoraMin=minutos(agora),hoje=agora.slice(0,10),ontem=deMinutos(minutos(`${hoje}T00:00`)-1440).slice(0,10);
  const menor=(a,b)=>a<b?-1:a>b?1:0;
  const candidatas=[];
  for(const rotina of rotinas.filter(r=>r.ativa!==false))
    for(const data of [ontem,hoje].filter(d=>rotina.dias.includes(diaDaSemana(d))))
      for(const horario of rotina.horarios){
        const inicio=minutos(`${data}T${horario.inicio}`),prazo=inicio+Number(rotina.toleranciaMin),fim=Math.max(fimDoTurno(data,horario.turno),prazo);
        if(inicio<minutos(rotina.desde))continue;
        candidatas.push({rotina,data,horario,inicio,prazo,fim});
      }
  const ordemTurno=t=>['MANHA','TARDE','NOITE'].indexOf(t);
  candidatas.sort((a,b)=>a.inicio-b.inicio||menor(a.rotina.nome.toLowerCase(),b.rotina.nome.toLowerCase())||menor(a.rotina.id,b.rotina.id)||ordemTurno(a.horario.turno)-ordemTurno(b.horario.turno));
  const disponiveis=inicios.map(v=>({...v,min:minutos(v.iniciadaEm)})).filter(v=>v.min<=agoraMin).sort((a,b)=>a.min-b.min);
  const lista=[];
  for(const c of candidatas){
    const unidade=String(c.rotina.unidadeId).toLowerCase(),modelos=new Set(c.rotina.roteiroIds.map(id=>String(id).toLowerCase()));
    const i=disponiveis.findIndex(v=>String(v.unidadeId).toLowerCase()===unidade&&modelos.has(String(v.roteiroId).toLowerCase())&&v.min>=c.inicio-ANTECEDENCIA_MIN&&v.min<c.fim);
    const visita=i>=0?disponiveis.splice(i,1)[0]:null;
    const situacao=visita?'INICIADA':c.prazo<=agoraMin?'ATRASADA':'PREVISTA';
    const deOntem=c.data<hoje;
    if(deOntem&&(situacao!=='ATRASADA'||!(c.inicio>agoraMin-1440)))continue;
    lista.push({rotina:c.rotina,rotinaId:c.rotina.id,data:c.data,turno:c.horario.turno,inicio:deMinutos(c.inicio),prazo:deMinutos(c.prazo),situacao,
      iniciadaEm:visita?.iniciadaEm??null,titulo:situacao==='ATRASADA'?`${c.rotina.nome} não iniciada`:c.rotina.nome,
      detalhe:detalhe(situacao,c.horario,c.rotina.toleranciaMin,visita?.iniciadaEm,deOntem)});
  }
  return lista;
}
export const pendencias=(rotinas,inicios,agora)=>ocorrencias(rotinas,inicios,agora).filter(o=>o.situacao==='ATRASADA');

const CURTOS={1:'Seg',2:'Ter',3:'Qua',4:'Qui',5:'Sex',6:'Sáb',7:'Dom'};
export function rotuloDosDias(dias){
  const ordem=[1,2,3,4,5,6,7].filter(d=>dias.includes(d));
  if(ordem.length===7)return 'Todos os dias';
  if(!ordem.length)return 'Nenhum dia';
  if(ordem.join()==='1,2,3,4,5')return 'Seg a Sex';
  if(ordem.length===1)return CURTOS[ordem[0]];
  return `${ordem.slice(0,-1).map(d=>CURTOS[d]).join(', ')} e ${CURTOS[ordem.at(-1)]}`;
}

/** Formato da programação (o banco confere o mesmo; o servidor local usa esta função). */
export function erroNaProgramacao({nome,horarios,dias,toleranciaMin}){
  const t=String(nome??'').trim();
  if(/[\u0000-\u001f\u007f]/.test(t))return 'TEXTO_INVALIDO';
  if(t.length>80)return 'TEXTO_LONGO';
  if(t.length<2)return 'ROTINA_NOME_OBRIGATORIO';
  if(!Array.isArray(horarios)||!horarios.length||horarios.length>3||new Set(horarios.map(h=>h?.turno)).size!==horarios.length
    ||horarios.some(h=>!h||typeof h!=='object'||Object.keys(h).some(k=>!['turno','inicio'].includes(k))||!Object.hasOwn(TURNOS,h.turno)||!horarioNoTurno(h.turno,h.inicio)))return 'ROTINA_HORARIOS_INVALIDOS';
  if(!Array.isArray(dias)||!dias.length||dias.length>7||new Set(dias).size!==dias.length||dias.some(d=>!Number.isInteger(d)||d<1||d>7))return 'ROTINA_DIAS_INVALIDOS';
  if(!Number.isInteger(toleranciaMin)||toleranciaMin<TOLERANCIA_MINIMA||toleranciaMin>TOLERANCIA_MAXIMA)return 'ROTINA_TOLERANCIA_INVALIDA';
  return null;
}

/**
 * O que o portal desenha: cada rotina com os rótulos prontos, as ocorrências de
 * hoje e as pendências, cada unidade no próprio fuso.
 */
export function projetarRotinas(dados,agoraMs=Date.now()){
  const brutas=Array.isArray(dados?.rotinas)?dados.rotinas:[];
  const inicios=Array.isArray(dados?.inicios)?dados.inicios:[];
  const fusoDe=new Map(brutas.map(r=>[r.unidadeId,r.unidadeFuso||'America/Sao_Paulo']));
  const rotinas=brutas.map(r=>({...r,horarios:Array.isArray(r.horarios)?r.horarios:[],dias:Array.isArray(r.dias)?r.dias.map(Number):[],
    roteiroIds:Array.isArray(r.roteiroIds)?r.roteiroIds:[r.roteiroId],diasRotulo:rotuloDosDias(Array.isArray(r.dias)?r.dias.map(Number):[]),
    horariosRotulo:(r.horarios||[]).map(h=>`${TURNOS[h.turno]||h.turno} ${h.inicio}`).join(' · ')}));
  const lista=[];
  for(const unidade of new Set(rotinas.map(r=>r.unidadeId))){
    const fuso=fusoDe.get(unidade),agora=horaLocal(agoraMs,fuso);
    const daUnidade=rotinas.filter(r=>r.unidadeId===unidade).map(r=>({...r,desde:horaLocal(Number(r.criadaEmMillis)||0,fuso)}));
    const visitas=inicios.filter(v=>v.unidadeId===unidade&&Number.isFinite(Number(v.iniciadaEmMillis))).map(v=>({...v,iniciadaEm:horaLocal(Number(v.iniciadaEmMillis),fuso)}));
    for(const o of ocorrencias(daUnidade,visitas,agora)){
      const {rotina,...resto}=o;
      lista.push({...resto,unidadeId:unidade,unidadeNome:rotina.unidadeNome||'',roteiroId:rotina.roteiroId,nome:rotina.nome});
    }
  }
  lista.sort((a,b)=>a.inicio<b.inicio?-1:a.inicio>b.inicio?1:String(a.unidadeNome).localeCompare(String(b.unidadeNome),'pt-BR'));
  return {rotinas,ocorrencias:lista,pendencias:lista.filter(o=>o.situacao==='ATRASADA')};
}

const um=data=>Array.isArray(data)?data[0]:data;
const erro=(reply,error)=>{
  if(error.code==='42501')return reply.code(403).send({erro:'Só a responsável técnica ou a nutricionista programa as rotinas da equipe.'});
  if(error.code==='40001')return reply.code(409).send({erro:'Outra pessoa alterou esta rotina. Recarregue antes de salvar.'});
  return reply.code(400).send({erro:MENSAGENS[error.message]||'Não foi possível salvar a rotina. Revise os dados.'});
};
const corpo={type:'object',additionalProperties:false,required:['id','versaoBase','dados'],properties:{
  id:{type:'string',format:'uuid'},versaoBase:{type:'integer',minimum:0,maximum:Number.MAX_SAFE_INTEGER},dados:{type:'object'}}};

/** Leitura no portal (pronta) e no app (o app calcula no núcleo, também sem sinal); gravação só no portal. */
export function registerRotinas({portalRoute,mobileRoute}){
  const ler=projetar=>async(request,reply,{supabase,organizationId})=>{
    const {data,error}=await supabase.rpc('team_routines',{p_organization_id:organizationId});
    if(error){
      if(error.code==='42501')return reply.code(403).send({erro:'Seu acesso não inclui as rotinas desta organização.'});
      return reply.code(400).send({erro:'Não foi possível carregar as rotinas.'});
    }
    return reply.send({rotinas:projetar?projetarRotinas(um(data)):um(data)});
  };
  portalRoute('GET','/v1/portal/rotinas',undefined,ler(true));
  mobileRoute('GET','/v1/rotinas',undefined,ler(false));
  portalRoute('POST','/v1/portal/rotinas',{body:corpo},async(request,reply,{supabase,organizationId})=>{
    const {data,error}=await supabase.rpc('save_team_routine',{p_organization_id:organizationId,p_id:request.body.id,p_base_version:request.body.versaoBase,p_body:request.body.dados});
    if(error)return erro(reply,error);
    return reply.send({rotina:um(data)});
  });
}
