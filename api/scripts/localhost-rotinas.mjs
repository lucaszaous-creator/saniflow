// Rotinas da equipe (G18) no servidor local: espelha
// infra/supabase/migrations/20261030170000_checkin_e_rotinas.sql (mesmos códigos,
// gravação só da gestão, versão otimista, C1 e autoria da sessão; leitura para
// quem lê visitas na unidade, com as visitas das últimas 48 h dos modelos
// programados).
import { erroNaProgramacao } from '../src/rotinas.js';

const ROTAS=['team_routines','save_team_routine'].map(n=>'/rest/v1/rpc/'+n);
const falha=(message,code='22023')=>Object.assign(new Error(message),{code});

export function rotinasLocal({url,body,state,orgId,actor,member,now,isManager,permitted,userFor,persist,json}){
  if(!ROTAS.includes(url.pathname))return null;
  if(body.p_organization_id!==orgId)return json({code:'42501'},400);
  const lista=state.rotinasDaEquipe||=[];
  const unidade=id=>state.units.find(u=>u.id===id&&u.organization_id===orgId)||null;
  const modelos=()=>(state.roteiros||[]).filter(r=>r.organizationId===orgId&&!r.deleted);
  const modelo=id=>modelos().find(r=>r.id===String(id??'').toLowerCase())||null;
  // Todas as versões da linhagem, como ModelosDeVisita.linhagem no núcleo.
  const linhagem=id=>{
    const todos=modelos(),porId=new Map(todos.map(r=>[r.id,r])),ids=[String(id).toLowerCase()];
    for(let a=porId.get(ids[0])?.corpo?.substituiVersao;a&&!ids.includes(String(a).toLowerCase());a=porId.get(String(a).toLowerCase())?.corpo?.substituiVersao)ids.push(String(a).toLowerCase());
    for(let s=todos.find(r=>String(r.corpo?.substituiVersao??'').toLowerCase()===ids[0]);s&&!ids.includes(s.id);s=todos.find(r=>String(r.corpo?.substituiVersao??'').toLowerCase()===s.id))ids.push(s.id);
    return ids;
  };
  const pessoa=id=>userFor(id)?.display_name?.trim()||'Equipe';
  const projetar=r=>{const u=unidade(r.unidadeId);return {id:r.id,unidadeId:r.unidadeId,unidadeNome:u?.name||'',unidadeFuso:u?.time_zone||'America/Sao_Paulo',
    roteiroId:r.roteiroId,roteiroNome:modelo(r.roteiroId)?.corpo?.nome||'Modelo de visita',roteiroIds:linhagem(r.roteiroId),nome:r.nome,horarios:r.horarios,dias:r.dias,
    toleranciaMin:r.toleranciaMin,ativa:r.ativa,criadaEmMillis:r.criadaEmMillis,atualizadaPorNome:pessoa(r.atualizadaPor),versao:r.versao};};

  if(url.pathname.endsWith('/team_routines')){
    const visiveis=lista.filter(r=>r.organizationId===orgId&&unidade(r.unidadeId)?.active&&permitted(actor,r.unidadeId,'visitas'));
    const porUnidade=new Map();
    for(const r of visiveis.filter(r=>r.ativa)){const s=porUnidade.get(r.unidadeId)||new Set();for(const id of linhagem(r.roteiroId))s.add(id);porUnidade.set(r.unidadeId,s);}
    const limite=now()-48*3600_000;
    const inicios=(state.records.visita||[]).filter(v=>porUnidade.get(v.unidadeId)?.has(String(v.corpo?.roteiroId??'').toLowerCase())
      &&typeof v.corpo?.iniciadaEmMillis==='number'&&v.corpo.iniciadaEmMillis>=limite)
      .map(v=>({unidadeId:v.unidadeId,roteiroId:String(v.corpo.roteiroId).toLowerCase(),iniciadaEmMillis:v.corpo.iniciadaEmMillis}))
      .sort((a,b)=>a.iniciadaEmMillis-b.iniciadaEmMillis);
    return json({rotinas:visiveis.sort((a,b)=>Number(b.ativa)-Number(a.ativa)||String(unidade(a.unidadeId)?.name).localeCompare(String(unidade(b.unidadeId)?.name))||a.nome.localeCompare(b.nome)).map(projetar),inicios});
  }

  if(!isManager(member.role))return json({code:'42501'},400);
  const d=body.p_body&&typeof body.p_body==='object'?body.p_body:{},versaoBase=body.p_base_version;
  try{
    const atual=lista.find(r=>r.id===body.p_id);
    if(atual&&atual.organizationId!==orgId)return json({code:'42501'},400);
    if(atual&&Object.hasOwn(d,'unidadeId')&&d.unidadeId!==atual.unidadeId)throw falha('ROTINA_UNIDADE_IMUTAVEL');
    const unidadeId=atual?.unidadeId??d.unidadeId;
    if(!unidade(unidadeId)?.active)throw falha('ROTINA_UNIDADE_INVALIDA');
    const roteiroId=Object.hasOwn(d,'roteiroId')?String(d.roteiroId??'').toLowerCase():atual?.roteiroId;
    if(!atual||Object.hasOwn(d,'roteiroId')){const m=modelo(roteiroId);if(!m||m.corpo?.situacao!=='publicado')throw falha('ROTINA_MODELO_INVALIDO');}
    const pega=(k,padrao)=>Object.hasOwn(d,k)?d[k]:atual?atual[k]:padrao;
    const nome=String(pega('nome','')??'').trim(),horarios=pega('horarios',null),dias=pega('dias',null),toleranciaMin=pega('toleranciaMin',30),ativa=pega('ativa',true);
    const problema=erroNaProgramacao({nome,horarios,dias,toleranciaMin});if(problema)throw falha(problema);
    if(typeof ativa!=='boolean')throw falha('DADOS_INVALIDOS');
    const conteudo={unidadeId,roteiroId,nome,horarios:horarios.map(h=>({turno:h.turno,inicio:h.inicio})),dias:[...dias].sort((a,b)=>a-b),toleranciaMin,ativa};
    // Repetição idêntica da criação (C1): "já aplicado", sem nova versão.
    if(atual&&versaoBase===0&&atual.versao===1&&JSON.stringify({unidadeId:atual.unidadeId,roteiroId:atual.roteiroId,nome:atual.nome,horarios:atual.horarios,dias:atual.dias,toleranciaMin:atual.toleranciaMin,ativa:atual.ativa})===JSON.stringify(conteudo))
      return json(projetar(atual));
    if((atual?.versao??0)!==versaoBase)throw falha('VERSAO_CONFLITANTE','40001');
    const linha={...(atual||{id:body.p_id,organizationId:orgId,criadaEmMillis:now(),versao:0}),...conteudo,versao:(atual?.versao??0)+1,atualizadaPor:actor,atualizadaEmMillis:now()};
    state.rotinasDaEquipe=[...lista.filter(r=>r!==atual),linha];
    return persist().then(()=>json(projetar(linha)));
  }catch(error){return json({code:error.code||'22023',message:error.message},400);}
}
