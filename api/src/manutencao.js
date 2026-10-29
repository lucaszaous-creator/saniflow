// Manutenção, chamados e calibração de termômetros (G9, registro sem hardware).
// Espelha core/manutencao/RegraDeManutencao.kt; os dois conferem
// core/src/test/resources/manutencao-casos.json. O banco
// (20261030130000_manutencao_e_calibracao.sql) é a autoridade: esta camada só
// calcula prazos e pendências para o portal desenhar e traduz os códigos.

export const PERIODICIDADES={SEMANAL:{rotulo:'Semanal',dias:7,meses:0},QUINZENAL:{rotulo:'Quinzenal',dias:14,meses:0},MENSAL:{rotulo:'Mensal',dias:0,meses:1},
  BIMESTRAL:{rotulo:'Bimestral',dias:0,meses:2},TRIMESTRAL:{rotulo:'Trimestral',dias:0,meses:3},SEMESTRAL:{rotulo:'Semestral',dias:0,meses:6},ANUAL:{rotulo:'Anual',dias:0,meses:12}};
export const SITUACOES={ABERTO:'Aberto',EM_ATENDIMENTO:'Em atendimento',RESOLVIDO:'Resolvido'};
export const URGENCIAS={BAIXA:'Baixa',MEDIA:'Média',ALTA:'Alta'};
export const AVISO_PREVENTIVA_DIAS=7,AVISO_CALIBRACAO_DIAS=30;
export const MENSAGENS={
  CHAMADO_DESCRICAO_CURTA:'Descreva o problema com pelo menos 10 caracteres.',
  CHAMADO_URGENCIA_INVALIDA:'Escolha a urgência: baixa, média ou alta.',
  CHAMADO_TRANSICAO_INVALIDA:'Esta mudança de situação não é permitida.',
  CHAMADO_RESOLVIDO:'Este chamado já foi resolvido e não muda mais.',
  CHAMADO_RESOLUCAO_OBRIGATORIA:'Conte o que foi feito para resolver (pelo menos 10 caracteres).',
  CHAMADO_LEITURA_INVALIDA:'A leitura escolhida não é deste equipamento ou não está fora da faixa.',
  CHAMADO_IMUTAVEL:'Equipamento, descrição e leitura não mudam depois que o chamado é aberto.',
  SEM_PERMISSAO:'Só a responsável técnica ou a nutricionista muda a situação do chamado.',
  EQUIPAMENTO_INVALIDO:'Escolha um equipamento desta unidade.',
  PLANO_TITULO_OBRIGATORIO:'Diga o que a preventiva faz (2 a 160 caracteres).',
  PLANO_PERIODICIDADE_INVALIDA:'Escolha de quanto em quanto tempo a preventiva se repete.',
  PLANO_INICIO_OBRIGATORIO:'Informe a data da primeira realização.',
  PLANO_REALIZACAO_INVALIDA:'A data da realização vai até hoje.',
  PLANO_IMUTAVEL:'O equipamento do plano não muda. Crie outro plano.',
  CALIBRACAO_DATA_INVALIDA:'Informe a data da calibração: até hoje e nos últimos 5 anos.',
  CALIBRACAO_PADRAO_OBRIGATORIO:'Informe o padrão de referência usado na calibração.',
  CALIBRACAO_DESVIO_INVALIDO:'Informe o desvio medido, entre -10 e 10 °C.',
  CALIBRACAO_TOLERANCIA_INVALIDA:'Informe a tolerância aceita, entre 0,1 e 5 °C.',
  CALIBRACAO_VALIDADE_INVALIDA:'A validade da calibração vai de 1 a 36 meses.',
  CALIBRACAO_CERTIFICADO_INVALIDO:'Escolha um documento desta unidade como certificado.',
  CALIBRACAO_IMUTAVEL:'Os dados medidos não mudam depois de gravados. Registre uma nova calibração.',
  TEXTO_INVALIDO:'Remova caracteres especiais do texto.',
  TEXTO_LONGO:'Um dos textos passou do limite.',
  DATA_INVALIDA:'Informe uma data válida.'
};

const pad=n=>String(n).padStart(2,'0');
const partes=iso=>String(iso).slice(0,10).split('-').map(Number);
const diaUtc=iso=>{const [a,m,d]=partes(iso);return Date.UTC(a,m-1,d);};
const isoDe=ms=>new Date(ms).toISOString().slice(0,10);
export const dataBr=iso=>{const [a,m,d]=partes(iso);return `${pad(d)}/${pad(m)}/${a}`;};
export const hojeEmSaoPaulo=(agora=Date.now())=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date(agora));

/** Mês curto não estoura: 31/01 + 1 mês = 28/02, como LocalDate.plusMonths e o interval do Postgres. */
export function somarMeses(iso,meses){
  const [a,m,d]=partes(iso),total=a*12+(m-1)+meses,ano=Math.floor(total/12),mes=total-ano*12+1;
  const fim=new Date(Date.UTC(ano,mes,0)).getUTCDate();
  return `${ano}-${pad(mes)}-${pad(Math.min(d,fim))}`;
}
export function somar(iso,periodicidade){
  const p=PERIODICIDADES[periodicidade];if(!p)throw new Error('Periodicidade desconhecida');
  return p.dias?isoDe(diaUtc(iso)+p.dias*86_400_000):somarMeses(iso,p.meses);
}
export const proximaPreventiva=(inicio,ultima,periodicidade)=>ultima?somar(ultima,periodicidade):String(inicio).slice(0,10);
export function prazo(vencimento,hoje,avisoDias){
  const dias=Math.round((diaUtc(vencimento)-diaUtc(hoje))/86_400_000);
  if(dias<0)return {codigo:'ATRASADO',texto:`Venceu em ${dataBr(vencimento)}`,dias};
  if(dias===0)return {codigo:'VENCE_EM_BREVE',texto:'Vence hoje',dias};
  if(dias<=avisoDias)return {codigo:'VENCE_EM_BREVE',texto:`Vence em ${dias} ${dias===1?'dia':'dias'}`,dias};
  return {codigo:'EM_DIA',texto:`Em dia até ${dataBr(vencimento)}`,dias};
}
export const dentroDaTolerancia=(desvio,tolerancia)=>Math.abs(Math.round(Number(desvio)*100))<=Math.round(Number(tolerancia)*100);
export const proximaCalibracao=(calibradoEm,meses)=>somarMeses(calibradoEm,Number(meses));
export function graus(valor){
  const c=Math.abs(Math.round(Number(valor)*100)),sinal=Number(valor)<0&&c>0?'-':'',resto=c%100;
  return `${sinal}${Math.floor(c/100)},${resto%10===0?String(resto/10):pad(resto)} °C`;
}
export function erroNaAbertura(descricao,urgencia){
  const t=String(descricao??'').trim();
  if(t.length<10)return 'CHAMADO_DESCRICAO_CURTA';
  if(t.length>1000)return 'TEXTO_LONGO';
  if(!Object.hasOwn(URGENCIAS,String(urgencia)))return 'CHAMADO_URGENCIA_INVALIDA';
  return null;
}
const TRANSICOES=[['ABERTO','EM_ATENDIMENTO'],['ABERTO','RESOLVIDO'],['EM_ATENDIMENTO','RESOLVIDO']];
export function erroNaTransicao(antes,depois,gestao,resolucao){
  if(antes===depois)return null;
  if(!gestao)return 'SEM_PERMISSAO';
  if(antes==='RESOLVIDO')return 'CHAMADO_RESOLVIDO';
  if(!TRANSICOES.some(([a,b])=>a===antes&&b===depois))return 'CHAMADO_TRANSICAO_INVALIDA';
  if(depois==='RESOLVIDO'&&String(resolucao??'').trim().length<10)return 'CHAMADO_RESOLUCAO_OBRIGATORIA';
  return null;
}
export const proximasSituacoes=(atual,gestao)=>gestao?TRANSICOES.filter(([a])=>a===atual).map(([,b])=>b):[];
const urgente=c=>c.urgencia==='ALTA'&&c.situacao!=='RESOLVIDO';
const menor=(a,b)=>a<b?-1:a>b?1:0;
const nome=x=>String(x.equipamentoNome||'Equipamento').toLowerCase();
export function calibracaoVigente(lista){
  return [...lista].sort((a,b)=>menor(b.calibradoEm,a.calibradoEm)||(Number(b.registradaEmMillis)||0)-(Number(a.registradaEmMillis)||0))[0]||null;
}

/** Mesma ordem do núcleo: chamado urgente, calibração reprovada, calibração vencida, preventiva atrasada. */
export function pendencias({planos=[],calibracoes=[],chamados=[]},hoje){
  const lista=[];
  for(const c of chamados.filter(urgente).sort((a,b)=>menor(nome(a),nome(b))))
    lista.push({tipo:'CHAMADO_URGENTE',unidadeId:c.unidadeId,equipamentoId:c.equipamentoId,titulo:`${c.equipamentoNome}: chamado urgente`,detalhe:SITUACOES[c.situacao]||c.situacao,critica:true});
  const porEquipamento=new Map();
  for(const c of calibracoes){if(!porEquipamento.has(c.equipamentoId))porEquipamento.set(c.equipamentoId,[]);porEquipamento.get(c.equipamentoId).push(c);}
  const vigentes=[...porEquipamento.values()].map(calibracaoVigente).filter(Boolean)
    .sort((a,b)=>menor(proximaCalibracao(a.calibradoEm,a.validadeMeses),proximaCalibracao(b.calibradoEm,b.validadeMeses))||menor(nome(a),nome(b)));
  for(const c of vigentes.filter(c=>!dentroDaTolerancia(c.desvioC,c.toleranciaC)))
    lista.push({tipo:'CALIBRACAO_REPROVADA',unidadeId:c.unidadeId,equipamentoId:c.equipamentoId,titulo:`${c.equipamentoNome}: termômetro fora da tolerância`,
      detalhe:`Desvio de ${graus(c.desvioC)} na calibração de ${dataBr(c.calibradoEm)}`,critica:true});
  for(const c of vigentes.filter(c=>dentroDaTolerancia(c.desvioC,c.toleranciaC)&&proximaCalibracao(c.calibradoEm,c.validadeMeses)<hoje))
    lista.push({tipo:'CALIBRACAO_VENCIDA',unidadeId:c.unidadeId,equipamentoId:c.equipamentoId,titulo:`${c.equipamentoNome}: calibração vencida`,
      detalhe:`Venceu em ${dataBr(proximaCalibracao(c.calibradoEm,c.validadeMeses))}`,critica:false});
  const atrasados=planos.filter(p=>p.ativo!==false).map(p=>({p,proxima:proximaPreventiva(p.inicio,p.ultimaRealizacao,p.periodicidade)})).filter(x=>x.proxima<hoje)
    .sort((a,b)=>menor(a.proxima,b.proxima)||menor(nome(a.p),nome(b.p)));
  for(const {p,proxima} of atrasados)
    lista.push({tipo:'PREVENTIVA_ATRASADA',unidadeId:p.unidadeId,equipamentoId:p.equipamentoId,titulo:`${p.equipamentoNome}: ${p.titulo}`,
      detalhe:`Preventiva atrasada desde ${dataBr(proxima)}`,critica:false});
  return lista;
}

/** O que o portal desenha: cada plano e calibração com o prazo pronto, a vigente marcada e as pendências. */
export function projetarManutencao(dados,hoje=hojeEmSaoPaulo()){
  const planos=(dados?.planos||[]).map(p=>{const proximaEm=proximaPreventiva(p.inicio,p.ultimaRealizacao,p.periodicidade);
    return {...p,periodicidadeRotulo:PERIODICIDADES[p.periodicidade]?.rotulo||p.periodicidade,proximaEm,prazo:p.ativo===false?null:prazo(proximaEm,hoje,AVISO_PREVENTIVA_DIAS)};});
  const brutas=(dados?.calibracoes||[]).map(c=>({...c,desvioC:Number(c.desvioC),toleranciaC:Number(c.toleranciaC)}));
  const vigentes=new Set();const grupos=new Map();
  for(const c of brutas){if(!grupos.has(c.equipamentoId))grupos.set(c.equipamentoId,[]);grupos.get(c.equipamentoId).push(c);}
  for(const g of grupos.values())vigentes.add(calibracaoVigente(g).id);
  const calibracoes=brutas.map(c=>({...c,vigente:vigentes.has(c.id),proximaEm:c.proximaEm||proximaCalibracao(c.calibradoEm,c.validadeMeses),
    prazo:vigentes.has(c.id)?prazo(c.proximaEm||proximaCalibracao(c.calibradoEm,c.validadeMeses),hoje,AVISO_CALIBRACAO_DIAS):null}));
  const chamados=(dados?.chamados||[]).map(c=>({...c,medicaoLeitura:c.medicaoLeitura==null?null:Number(c.medicaoLeitura),situacaoRotulo:SITUACOES[c.situacao]||c.situacao,urgenciaRotulo:URGENCIAS[c.urgencia]||c.urgencia}));
  return {hoje,planos,calibracoes,chamados,pendencias:pendencias({planos,calibracoes:brutas,chamados},hoje)};
}

const um=data=>Array.isArray(data)?data[0]:data;
const erro=(reply,error,area)=>{
  if(error.code==='42501')return reply.code(403).send({erro:area==='chamados'
    ?'Seu acesso não permite esta ação nos chamados desta unidade. Abrir chamado é de quem registra temperatura; mudar a situação é da gestão.'
    :'Só a responsável técnica ou a nutricionista registra planos preventivos e calibrações.'});
  if(error.code==='40001')return reply.code(409).send({erro:'Outra pessoa alterou este registro. Recarregue antes de salvar.'});
  return reply.code(400).send({erro:MENSAGENS[error.message]||'Não foi possível salvar. Revise os dados.'});
};
const corpo={type:'object',additionalProperties:false,required:['id','versaoBase','dados'],properties:{
  id:{type:'string',format:'uuid'},versaoBase:{type:'integer',minimum:0,maximum:Number.MAX_SAFE_INTEGER},dados:{type:'object'}}};

/** Rotas do portal (sessão web) e do app (token do aparelho), com as mesmas regras. */
export function registerManutencao({portalRoute,mobileRoute}){
  const ler=async(request,reply,{supabase,organizationId})=>{
    const {data,error}=await supabase.rpc('maintenance_overview',{p_organization_id:organizationId});
    if(error)return erro(reply,error,'leitura');
    return reply.send({manutencao:projetarManutencao(um(data))});
  };
  const gravar=(rpc,area,chave)=>async(request,reply,{supabase,organizationId})=>{
    const {data,error}=await supabase.rpc(rpc,{p_organization_id:organizationId,p_id:request.body.id,p_base_version:request.body.versaoBase,p_body:request.body.dados});
    if(error)return erro(reply,error,area);
    return reply.send({[chave]:um(data)});
  };
  const rotas=[['chamados','save_maintenance_ticket','chamado'],['planos','save_maintenance_plan','plano'],['calibracoes','save_calibration','calibracao']];
  portalRoute('GET','/v1/portal/manutencao',undefined,ler);
  mobileRoute('GET','/v1/manutencao',undefined,ler);
  for(const [area,rpc,chave] of rotas){
    portalRoute('POST',`/v1/portal/manutencao/${area}`,{body:corpo},gravar(rpc,area,chave));
    mobileRoute('POST',`/v1/manutencao/${area}`,{body:corpo},gravar(rpc,area,chave));
  }
}
