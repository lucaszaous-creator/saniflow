// Ocorrências e reclamações (G8, entidade `ocorrencia`).
//
// Quem decide em produção é o banco (infra/supabase/migrations/20261030120000_ocorrencias.sql).
// Este arquivo espelha o contrato e a linha do tempo para o servidor local de
// testes (scripts/localhost-app.mjs) e monta a projeção do portal (server.js).
// As frases e o grafo vivem também no núcleo (core/.../ocorrencia/Ocorrencia.kt)
// e no portal (site/portal/ocorrencias.js), conferidos por
// core/src/test/resources/ocorrencias-casos.json.

export const CATEGORIAS_DE_OCORRENCIA=Object.freeze({
  RECLAMACAO_CLIENTE:'Reclamação de cliente',
  SUSPEITA_DTA:'Suspeita de DTA',
  CORPO_ESTRANHO:'Corpo estranho',
  FALTA_ENERGIA_AGUA:'Falta de energia ou água',
  OUTRO:'Outro'
});
export const SITUACOES_DE_OCORRENCIA=Object.freeze({ABERTA:'Aberta',EM_INVESTIGACAO:'Em investigação',ENCERRADA:'Encerrada'});
const TRANSICOES=new Set(['ABERTA>EM_INVESTIGACAO','EM_INVESTIGACAO>ABERTA','EM_INVESTIGACAO>ENCERRADA']);
const MAXIMO_MS=4102444800000;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const canonico=valor=>Array.isArray(valor)?valor.map(canonico)
  :valor&&typeof valor==='object'?Object.fromEntries(Object.keys(valor).sort().map(chave=>[chave,canonico(valor[chave])])):valor;
const igual=(a,b)=>JSON.stringify(canonico(a??null))===JSON.stringify(canonico(b??null));
const vazio=valor=>valor===undefined||valor===null;
const textoOpcional=valor=>vazio(valor)||(typeof valor==='string'&&valor.trim().length>=1&&valor.trim().length<=2000);
const milissegundos=valor=>Number.isSafeInteger(valor)&&valor>=0&&valor<=MAXIMO_MS;
const lotesDe=valor=>Array.isArray(valor)?valor:[];
const dataValida=valor=>{
  if(typeof valor!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(valor))return false;
  const data=new Date(`${valor}T00:00:00Z`);
  return !Number.isNaN(data.getTime())&&data.toISOString().slice(0,10)===valor;
};

/**
 * Motivo da recusa, igual ao do banco, ou null.
 * @param body corpo já mesclado (anterior + enviado)
 * @param previous corpo gravado, ou null na criação
 * @param manager se quem envia é da gestão
 * @param loteDaUnidade (id) => boolean: lote existe na mesma unidade e não foi excluído
 */
export function ocorrenciaContractError({body,previous,manager,loteDaUnidade}){
  if(!Object.hasOwn(CATEGORIAS_DE_OCORRENCIA,body.categoria)
    ||typeof body.descricao!=='string'||body.descricao.trim().length<10||body.descricao.trim().length>2000
    ||!milissegundos(body.ocorridoEmMillis)||!milissegundos(body.registradoEmMillis)
    ||!Object.hasOwn(SITUACOES_DE_OCORRENCIA,body.situacao)
    ||!textoOpcional(body.conclusao)||!textoOpcional(body.acaoCorretiva)||!textoOpcional(body.novaNota)
    ||(!vazio(body.acaoPrazoIso)&&!dataValida(body.acaoPrazoIso))
    ||(!vazio(body.lotesIds)&&(!Array.isArray(body.lotesIds)||body.lotesIds.length>20
      ||body.lotesIds.some(id=>typeof id!=='string'||!uuid.test(id))
      ||new Set(body.lotesIds.map(id=>id.toLowerCase())).size!==body.lotesIds.length))
    ||(!vazio(body.notas)&&!Array.isArray(body.notas)))return 'OCORRENCIA_INVALIDA';
  const anteriores=new Set(lotesDe(previous?.lotesIds));
  if(lotesDe(body.lotesIds).some(id=>!anteriores.has(id)&&!loteDaUnidade(id)))return 'OCORRENCIA_LOTE_INVALIDO';
  if(!previous){
    if(body.situacao!=='ABERTA'||lotesDe(body.notas).length||!vazio(body.novaNota)||!vazio(body.conclusao)
      ||!vazio(body.acaoCorretiva)||!vazio(body.acaoPrazoIso)
      ||!vazio(body.encerradaPorId)||!vazio(body.encerradaPorNome)||!vazio(body.encerradaEmMillis))return 'OCORRENCIA_INVALIDA';
    return null;
  }
  const antes=previous.situacao,depois=body.situacao;
  if(antes==='ENCERRADA')return igual(body,previous)?null:'OCORRENCIA_ENCERRADA';
  for(const chave of ['categoria','descricao','ocorridoEmMillis','registradoEmMillis','unidadeId','autorId','autorNome','autorRegistro'])
    if(!igual(body[chave],previous[chave]))return 'OCORRENCIA_IMUTAVEL';
  for(const chave of ['notas','encerradaPorId','encerradaPorNome','encerradaEmMillis'])
    if(!igual(body[chave],previous[chave]))return 'OCORRENCIA_INVALIDA';
  if(!manager&&(antes!==depois||!igual(lotesDe(body.lotesIds),lotesDe(previous.lotesIds))
    ||!igual(body.acaoCorretiva,previous.acaoCorretiva)||!igual(body.acaoPrazoIso,previous.acaoPrazoIso)))return 'SEM_PERMISSAO';
  if(antes!==depois&&!TRANSICOES.has(`${antes}>${depois}`))return 'OCORRENCIA_TRANSICAO_INVALIDA';
  if(depois==='ENCERRADA'){if(String(body.conclusao??'').trim().length<10)return 'OCORRENCIA_CONCLUSAO_OBRIGATORIA';}
  else if(!vazio(body.conclusao))return 'OCORRENCIA_INVALIDA';
  return null;
}

/** O que o gatilho app_private.ocorrencia_linha_do_tempo faz no banco. */
export function ocorrenciaLinhaDoTempo({body,previous,changeId,actorId,actorName,nowMs}){
  const notas=[...lotesDe(previous?.notas)];
  const {novaNota,...resto}=body;
  const nome=actorName||'Equipe';
  if(previous){
    const nota={id:changeId,emMillis:nowMs,autorId:actorId,autorNome:nome};
    const texto=typeof novaNota==='string'?novaNota.trim():'';
    if(texto)nota.texto=texto;
    if(previous.situacao!==body.situacao)Object.assign(nota,{situacao:body.situacao,situacaoAnterior:previous.situacao});
    if(!igual(lotesDe(body.lotesIds),lotesDe(previous.lotesIds)))nota.lotesIds=lotesDe(body.lotesIds);
    if(!igual(body.acaoCorretiva,previous.acaoCorretiva)||!igual(body.acaoPrazoIso,previous.acaoPrazoIso))
      Object.assign(nota,{acaoCorretiva:body.acaoCorretiva??null,acaoPrazoIso:body.acaoPrazoIso??null});
    if(['texto','situacao','lotesIds','acaoCorretiva'].some(chave=>Object.hasOwn(nota,chave)))notas.push(nota);
  }
  const resultado={...resto,notas};
  if(body.situacao==='ENCERRADA'&&previous?.situacao!=='ENCERRADA')
    Object.assign(resultado,{encerradaPorId:actorId,encerradaPorNome:nome,encerradaEmMillis:nowMs});
  return resultado;
}

/**
 * Linhas do portal. `lotes` vem do snapshot (registros de lote), para mostrar
 * código e produto dos lotes envolvidos sem outra leitura.
 */
export function projetarOcorrencias(rows,{unitName,lotes=[]}){
  const lotePorId=new Map(lotes.map(row=>[row.id,row]));
  return rows.map(row=>{
    const corpo=row.body||{};
    const lotesIds=lotesDe(corpo.lotesIds);
    return {
      id:row.id,_recordId:row.id,_version:row.version,_unitId:row.unitId,unit:unitName(row.unitId),
      categoria:corpo.categoria,categoriaRotulo:CATEGORIAS_DE_OCORRENCIA[corpo.categoria]||'Outro',
      situacao:corpo.situacao,situacaoRotulo:SITUACOES_DE_OCORRENCIA[corpo.situacao]||'Aberta',
      descricao:corpo.descricao||'',ocorridoEmMillis:corpo.ocorridoEmMillis??null,registradoEmMillis:corpo.registradoEmMillis??null,
      autorNome:corpo.autorNome||'Equipe',autorId:corpo.autorId||null,
      lotesIds,lotes:lotesIds.map(id=>{const lote=lotePorId.get(id);return {id,codigo:lote?.body?.codigo||'Lote excluído',produto:lote?.body?.nomeDoProduto||''};}),
      notas:lotesDe(corpo.notas),conclusao:corpo.conclusao??null,
      acaoCorretiva:corpo.acaoCorretiva??null,acaoPrazoIso:corpo.acaoPrazoIso??null,
      encerradaPorNome:corpo.encerradaPorNome??null,encerradaEmMillis:corpo.encerradaEmMillis??null,
      atualizadoEm:row.updatedAt||null
    };
  }).sort((a,b)=>(b.registradoEmMillis||0)-(a.registradoEmMillis||0));
}
