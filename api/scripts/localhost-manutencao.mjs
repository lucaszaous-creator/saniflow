// Manutenção, chamados e calibração no servidor local: espelha
// infra/supabase/migrations/20261030130000_manutencao_e_calibracao.sql
// (mesmos códigos, mesmas permissões, versão otimista, C1 e autoria da sessão).
import { dentroDaTolerancia,proximaCalibracao } from '../src/manutencao.js';

const ROTAS=['maintenance_overview','save_maintenance_plan','save_maintenance_ticket','save_calibration'].map(n=>'/rest/v1/rpc/'+n);
const PERIODOS=['SEMANAL','QUINZENAL','MENSAL','BIMESTRAL','TRIMESTRAL','SEMESTRAL','ANUAL'];
const URG=['BAIXA','MEDIA','ALTA'];
const falha=(message,code='22023')=>Object.assign(new Error(message),{code});
const texto=(v,max,multilinha=false)=>{const t=String(v??'').trim();
  if((multilinha?t.replace(/[\n\r\t]/g,''):t).match(/[\u0000-\u001f\u007f]/))throw falha('TEXTO_INVALIDO');
  if(t.length>max)throw falha('TEXTO_LONGO');return t;};
const data=v=>{if(v==null)return null;if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||Number.isNaN(Date.parse(v+'T00:00:00Z'))
  ||new Date(v+'T00:00:00Z').toISOString().slice(0,10)!==v)throw falha('DATA_INVALIDA');return v;};
const menosDias=(iso,n)=>new Date(Date.parse(iso+'T00:00:00Z')-n*86_400_000).toISOString().slice(0,10);

export function manutencaoLocal({url,body,state,orgId,actor,member,now,isManager,permitted,userFor,persist,json}){
  if(!ROTAS.includes(url.pathname))return null;
  if(body.p_organization_id!==orgId)return json({code:'42501'},400);
  const m=state.manutencao||={planos:[],chamados:[],calibracoes:[]};
  const gestao=isManager(member.role);
  const hoje=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date(now()));
  const pessoa=id=>userFor(id)?.display_name?.trim()||'Equipe';
  const unidadeDoEquipamento=id=>(state.records.equipamento||[]).find(r=>r.id===id&&state.units.some(u=>u.id===r.unidadeId&&u.organization_id===orgId))?.unidadeId||null;
  const nomeDoEquipamento=id=>(state.records.equipamento||[]).find(r=>r.id===id)?.corpo?.nome?.trim()||'Equipamento';
  const medicao=id=>(state.records.medicao||[]).find(r=>r.id===id);
  const plano=p=>({id:p.id,unidadeId:p.unidadeId,equipamentoId:p.equipamentoId,equipamentoNome:nomeDoEquipamento(p.equipamentoId),titulo:p.titulo,periodicidade:p.periodicidade,
    inicio:p.inicio,ultimaRealizacao:p.ultimaRealizacao,realizacoes:p.realizacoes,observacoes:p.observacoes,ativo:p.ativo,versao:p.versao});
  const chamado=c=>{const l=c.medicaoId?medicao(c.medicaoId):null;
    return {id:c.id,unidadeId:c.unidadeId,equipamentoId:c.equipamentoId,equipamentoNome:nomeDoEquipamento(c.equipamentoId),medicaoId:c.medicaoId,
      medicaoLeitura:typeof l?.corpo?.leitura==='number'?l.corpo.leitura:null,medicaoEmMillis:typeof l?.corpo?.emMillis==='number'?l.corpo.emMillis:null,
      descricao:c.descricao,urgencia:c.urgencia,situacao:c.situacao,resolucao:c.resolucao||null,abertoPorId:c.abertoPorId,abertoPorNome:pessoa(c.abertoPorId),abertoEmMillis:c.abertoEmMillis,
      atendimentoPorNome:c.atendimentoPorId?pessoa(c.atendimentoPorId):null,atendimentoEmMillis:c.atendimentoEmMillis??null,
      resolvidoPorNome:c.resolvidoPorId?pessoa(c.resolvidoPorId):null,resolvidoEmMillis:c.resolvidoEmMillis??null,versao:c.versao};};
  const calibracao=c=>({id:c.id,unidadeId:c.unidadeId,equipamentoId:c.equipamentoId,equipamentoNome:nomeDoEquipamento(c.equipamentoId),instrumento:c.instrumento,
    calibradoEm:c.calibradoEm,padraoDeReferencia:c.padraoDeReferencia,desvioC:c.desvioC,toleranciaC:c.toleranciaC,aprovada:c.aprovada,validadeMeses:c.validadeMeses,
    proximaEm:c.proximaEm,certificadoDocumentoId:c.certificadoDocumentoId,
    certificadoTitulo:c.certificadoDocumentoId?((state.records.documento||[]).find(r=>r.id===c.certificadoDocumentoId)?.corpo?.titulo||null):null,
    observacoes:c.observacoes,registradaPorNome:pessoa(c.registradaPorId),registradaEmMillis:c.registradaEmMillis,versao:c.versao});
  const le=unidadeId=>permitted(actor,unidadeId,'temperaturas');
  if(url.pathname.endsWith('/maintenance_overview'))return json({
    planos:m.planos.filter(p=>p.organizationId===orgId&&le(p.unidadeId)).sort((a,b)=>Number(b.ativo)-Number(a.ativo)||a.titulo.toLowerCase().localeCompare(b.titulo.toLowerCase())).map(plano),
    chamados:m.chamados.filter(c=>c.organizationId===orgId&&le(c.unidadeId)).sort((a,b)=>Number(a.situacao==='RESOLVIDO')-Number(b.situacao==='RESOLVIDO')||b.abertoEmMillis-a.abertoEmMillis).map(chamado),
    calibracoes:m.calibracoes.filter(c=>c.organizationId===orgId&&le(c.unidadeId)).sort((a,b)=>b.calibradoEm.localeCompare(a.calibradoEm)||b.registradaEmMillis-a.registradaEmMillis).map(calibracao)});
  const d=body.p_body||{},versaoBase=body.p_base_version;
  const responder=async v=>{await persist();return json(v);};
  try{
    if(url.pathname.endsWith('/save_maintenance_ticket')){
      const atual=m.chamados.find(c=>c.id===body.p_id);
      if(atual&&atual.organizationId!==orgId)return json({code:'42501'},400);
      if(!atual||versaoBase===0){
        const equipamentoId=d.equipamentoId,unidadeId=unidadeDoEquipamento(equipamentoId);
        if(!unidadeId||('unidadeId' in d&&d.unidadeId!==unidadeId))throw falha('EQUIPAMENTO_INVALIDO');
        if(!permitted(actor,unidadeId,'temperaturas',true))return json({code:'42501'},400);
        const descricao=texto(d.descricao,1000,true);if(descricao.length<10)throw falha('CHAMADO_DESCRICAO_CURTA');
        if(!URG.includes(d.urgencia))throw falha('CHAMADO_URGENCIA_INVALIDA');
        if((d.situacao??'ABERTO')!=='ABERTO')throw falha('CHAMADO_TRANSICAO_INVALIDA');
        const medicaoId=d.medicaoId??null;
        if(medicaoId!==null){const l=medicao(medicaoId);if(!l||l.unidadeId!==unidadeId||l.corpo?.equipamentoId!==equipamentoId||l.corpo?.dentroDaFaixa!==false)throw falha('CHAMADO_LEITURA_INVALIDA');}
        if(atual){
          if(atual.abertoPorId===actor&&atual.equipamentoId===equipamentoId&&atual.descricao===descricao&&atual.urgencia===d.urgencia&&atual.medicaoId===medicaoId)return json(chamado(atual));
          throw falha('VERSAO_CONFLITANTE','40001');
        }
        const novo={id:body.p_id,organizationId:orgId,unidadeId,equipamentoId,medicaoId,descricao,urgencia:d.urgencia,situacao:'ABERTO',resolucao:'',abertoPorId:actor,abertoEmMillis:now(),versao:1};
        m.chamados.push(novo);return responder(chamado(novo));
      }
      if(!gestao)return json({code:'42501'},400);
      if(atual.versao!==versaoBase)throw falha('VERSAO_CONFLITANTE','40001');
      if(atual.situacao==='RESOLVIDO')throw falha('CHAMADO_RESOLVIDO');
      if(('equipamentoId' in d&&d.equipamentoId!==atual.equipamentoId)||('descricao' in d&&String(d.descricao??'').trim()!==atual.descricao)||('medicaoId' in d&&(d.medicaoId??null)!==atual.medicaoId))throw falha('CHAMADO_IMUTAVEL');
      const urgencia=d.urgencia??atual.urgencia;if(!URG.includes(urgencia))throw falha('CHAMADO_URGENCIA_INVALIDA');
      const situacao=d.situacao??atual.situacao;
      if(situacao!==atual.situacao&&!['ABERTO>EM_ATENDIMENTO','ABERTO>RESOLVIDO','EM_ATENDIMENTO>RESOLVIDO'].includes(atual.situacao+'>'+situacao))throw falha('CHAMADO_TRANSICAO_INVALIDA');
      let resolucao='';
      if(situacao==='RESOLVIDO'){resolucao=texto(d.resolucao,1000,true);if(resolucao.length<10)throw falha('CHAMADO_RESOLUCAO_OBRIGATORIA');}
      if(atual.situacao==='ABERTO'&&situacao==='EM_ATENDIMENTO'){atual.atendimentoPorId=actor;atual.atendimentoEmMillis=now();}
      Object.assign(atual,{urgencia,situacao,resolucao,resolvidoPorId:situacao==='RESOLVIDO'?actor:null,resolvidoEmMillis:situacao==='RESOLVIDO'?now():null,versao:atual.versao+1});
      return responder(chamado(atual));
    }
    if(!gestao)return json({code:'42501'},400);
    if(url.pathname.endsWith('/save_maintenance_plan')){
      const atual=m.planos.find(p=>p.id===body.p_id);
      if(atual&&atual.organizationId!==orgId)return json({code:'42501'},400);
      if(atual&&'equipamentoId' in d&&d.equipamentoId!==atual.equipamentoId)throw falha('PLANO_IMUTAVEL');
      const equipamentoId=atual?.equipamentoId??d.equipamentoId,unidadeId=atual?.unidadeId??unidadeDoEquipamento(equipamentoId);
      if(!unidadeId)throw falha('EQUIPAMENTO_INVALIDO');
      const titulo=texto(d.titulo??atual?.titulo,160);if(titulo.length<2)throw falha('PLANO_TITULO_OBRIGATORIO');
      const periodicidade=d.periodicidade??atual?.periodicidade;if(!PERIODOS.includes(periodicidade))throw falha('PLANO_PERIODICIDADE_INVALIDA');
      const inicio='inicio' in d?data(d.inicio):atual?.inicio;if(!inicio)throw falha('PLANO_INICIO_OBRIGATORIO');
      if(atual&&versaoBase===0&&atual.versao===1&&atual.titulo===titulo&&atual.periodicidade===periodicidade&&atual.inicio===inicio&&!('realizadaEm' in d))return json(plano(atual));
      if((atual?.versao??0)!==versaoBase)throw falha('VERSAO_CONFLITANTE','40001');
      let realizacoes=atual?.realizacoes||[],ultimaRealizacao=atual?.ultimaRealizacao??null;
      if('realizadaEm' in d){
        const feita=data(d.realizadaEm);if(!feita||feita>hoje||feita<menosDias(hoje,3660))throw falha('PLANO_REALIZACAO_INVALIDA');
        const observacao=texto(d.observacaoDaRealizacao,300);
        realizacoes=[{feitaEm:feita,porId:actor,porNome:pessoa(actor),registradaEmMillis:now(),observacao:observacao||null},...realizacoes].slice(0,50);
        ultimaRealizacao=!ultimaRealizacao||feita>ultimaRealizacao?feita:ultimaRealizacao;
      }
      const registro={id:body.p_id,organizationId:orgId,unidadeId,equipamentoId,titulo,periodicidade,inicio,ultimaRealizacao,realizacoes,
        observacoes:texto(d.observacoes??atual?.observacoes,500,true),ativo:typeof d.ativo==='boolean'?d.ativo:(atual?.ativo??true),versao:(atual?.versao??0)+1};
      if(atual)Object.assign(atual,registro);else m.planos.push(registro);
      return responder(plano(registro));
    }
    // save_calibration
    const atual=m.calibracoes.find(c=>c.id===body.p_id);
    if(atual&&atual.organizationId!==orgId)return json({code:'42501'},400);
    const equipamentoId=atual?.equipamentoId??d.equipamentoId,unidadeId=atual?.unidadeId??unidadeDoEquipamento(equipamentoId);
    if(!unidadeId)throw falha('EQUIPAMENTO_INVALIDO');
    const certificadoDocumentoId='certificadoDocumentoId' in d?(d.certificadoDocumentoId??null):(atual?.certificadoDocumentoId??null);
    if(d.certificadoDocumentoId!=null&&!(state.records.documento||[]).some(r=>r.id===d.certificadoDocumentoId&&r.unidadeId===unidadeId))throw falha('CALIBRACAO_CERTIFICADO_INVALIDO');
    if(atual&&versaoBase>0){
      if(atual.versao!==versaoBase)throw falha('VERSAO_CONFLITANTE','40001');
      if(['equipamentoId','instrumento','calibradoEm','padraoDeReferencia','desvioC','toleranciaC','validadeMeses'].some(k=>k in d))throw falha('CALIBRACAO_IMUTAVEL');
      Object.assign(atual,{certificadoDocumentoId,observacoes:texto(d.observacoes??atual.observacoes,500,true),versao:atual.versao+1});
      return responder(calibracao(atual));
    }
    const calibradoEm=data(d.calibradoEm??null);
    if(!calibradoEm||calibradoEm>hoje||calibradoEm<menosDias(hoje,1830))throw falha('CALIBRACAO_DATA_INVALIDA');
    const padraoDeReferencia=texto(d.padraoDeReferencia,160);if(padraoDeReferencia.length<2)throw falha('CALIBRACAO_PADRAO_OBRIGATORIO');
    const instrumento=texto(d.instrumento,120);
    if(typeof d.desvioC!=='number'||d.desvioC<-10||d.desvioC>10)throw falha('CALIBRACAO_DESVIO_INVALIDO');
    if(typeof d.toleranciaC!=='number'||d.toleranciaC<0.1||d.toleranciaC>5)throw falha('CALIBRACAO_TOLERANCIA_INVALIDA');
    const validadeMeses=d.validadeMeses??12;if(!Number.isInteger(validadeMeses)||validadeMeses<1||validadeMeses>36)throw falha('CALIBRACAO_VALIDADE_INVALIDA');
    const desvioC=Math.round(d.desvioC*100)/100,toleranciaC=Math.round(d.toleranciaC*100)/100;
    if(atual){
      if(atual.equipamentoId===equipamentoId&&atual.calibradoEm===calibradoEm&&atual.padraoDeReferencia===padraoDeReferencia&&atual.desvioC===desvioC
        &&atual.toleranciaC===toleranciaC&&atual.validadeMeses===validadeMeses&&atual.instrumento===instrumento)return json(calibracao(atual));
      throw falha('VERSAO_CONFLITANTE','40001');
    }
    const nova={id:body.p_id,organizationId:orgId,unidadeId,equipamentoId,instrumento,calibradoEm,padraoDeReferencia,desvioC,toleranciaC,
      aprovada:dentroDaTolerancia(desvioC,toleranciaC),validadeMeses,proximaEm:proximaCalibracao(calibradoEm,validadeMeses),certificadoDocumentoId,
      observacoes:texto(d.observacoes,500,true),registradaPorId:actor,registradaEmMillis:now(),versao:1};
    m.calibracoes.push(nova);return responder(calibracao(nova));
  }catch(error){return json({code:error.code||'22023',message:error.message},400);}
}
