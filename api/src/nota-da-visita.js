// Nota da visita com peso e item crítico (G1) e regras dos modelos (G2),
// espelho de core/.../checklist/Score.kt e CondicoesDoRoteiro.kt. As tabelas
// core/src/test/resources/nota-da-visita-casos.json e condicoes-casos.json são
// conferidas aqui (test/nota-da-visita.test.js) e no núcleo Kotlin.
//
// Itens no formato do contrato do modelo (docs/contrato-modelos-de-visita.md):
//   peso: inteiro de 1 a 5 (ausente = 1); critico: boolean;
//   condicoes: [{quando:{resposta:'NAO_CONFORME'|'CONFORME'},
//                entao:{exigirFoto, exigirComentario, exigirAcao, mostrarItens:[ids]}}]
// Respostas: {idDoItem: 'CONFORME' | 'NAO_CONFORME' | 'NAO_SE_APLICA' | 'REGISTRADO'}.

export const PESO_MINIMO=1,PESO_MAXIMO=5,MAXIMO_DE_SUBITENS_POR_REGRA=50;
export const GATILHOS=['NAO_CONFORME','CONFORME'];
const INFORMATIVOS=['texto','foto'];
const chave=id=>String(id??'').toLowerCase();
const condicoesDe=item=>Array.isArray(item?.condicoes)?item.condicoes:[];
const mostrarDe=condicao=>Array.isArray(condicao?.entao?.mostrarItens)?condicao.entao.mostrarItens:[];
const ordenar=itens=>[...(itens||[])].filter(item=>item&&typeof item==='object').sort((a,b)=>(a.ordem??0)-(b.ordem??0));
const pesoDe=item=>Number.isInteger(item?.peso)?Math.min(PESO_MAXIMO,Math.max(PESO_MINIMO,item.peso)):1;

export function dispara(condicao,resposta){return resposta!=null&&resposta===condicao?.quando?.resposta;}

/** Visíveis (na ordem do modelo), ocultos, evidência exigida e quem abriu cada sub-item. */
export function avaliarCondicoes(itens,respostas={}){
  const ordenados=ordenar(itens);
  const porChave=new Map(Object.entries(respostas||{}).map(([id,r])=>[chave(id),r]));
  const resposta=item=>porChave.get(chave(item.id));
  const sub=new Set(ordenados.flatMap(item=>condicoesDe(item).flatMap(mostrarDe)).map(chave));
  const memo=new Map(),emCurso=new Set();
  const visivel=item=>{
    const k=chave(item.id);
    if(memo.has(k))return memo.get(k);
    if(!sub.has(k)){memo.set(k,true);return true;}
    if(emCurso.has(k))return false;
    emCurso.add(k);
    const aberto=ordenados.some(pai=>condicoesDe(pai).some(c=>mostrarDe(c).some(alvo=>chave(alvo)===k)&&dispara(c,resposta(pai)))&&visivel(pai));
    emCurso.delete(k);memo.set(k,aberto);return aberto;
  };
  const visiveis=ordenados.filter(visivel),chavesVisiveis=new Set(visiveis.map(item=>chave(item.id)));
  const exigencias={},abertoPor={};
  for(const item of visiveis){
    const disparadas=condicoesDe(item).filter(c=>dispara(c,resposta(item)));
    const e={foto:disparadas.some(c=>c.entao?.exigirFoto===true),comentario:disparadas.some(c=>c.entao?.exigirComentario===true),acao:disparadas.some(c=>c.entao?.exigirAcao===true)};
    if(e.foto||e.comentario||e.acao)exigencias[item.id]=e;
    for(const alvo of disparadas.flatMap(mostrarDe)){
      const destino=ordenados.find(other=>chave(other.id)===chave(alvo));
      if(!destino||!chavesVisiveis.has(chave(destino.id)))continue;
      (abertoPor[destino.id]??=[]);
      if(!abertoPor[destino.id].includes(item.id))abertoPor[destino.id].push(item.id);
    }
  }
  return {visiveis:visiveis.map(item=>item.id),ocultos:ordenados.filter(item=>!chavesVisiveis.has(chave(item.id))).map(item=>item.id),exigencias,abertoPor};
}

// Meio ponto vai para o par, como kotlin.math.round no app: 12,5 vira 12.
function arredondar(numerador,denominador){
  const q=Math.floor(numerador/denominador),resto=numerador-q*denominador;
  if(resto*2>denominador)return q+1;
  if(resto*2<denominador)return q;
  return q%2===0?q:q+1;
}

/**
 * Nota da visita: percentual ponderado, faixa (Crítica com item crítico não
 * conforme), contagens e itens críticos reprovados ({id, titulo}).
 */
export function notaDaVisita(itens,respostas={}){
  const avaliacao=avaliarCondicoes(itens,respostas);
  const ocultos=new Set(avaliacao.ocultos.map(chave));
  const porChave=new Map(Object.entries(respostas||{}).map(([id,r])=>[chave(id),r]));
  const nota={conformes:0,naoConformes:0,naoSeAplica:0,naoRespondidos:0,registrados:0,ocultos:0,pontosConformes:0,pontosNaoConformes:0,itensCriticosReprovados:[]};
  for(const item of ordenar(itens)){
    if(ocultos.has(chave(item.id))){nota.ocultos++;continue;}
    const peso=pesoDe(item);
    switch(porChave.get(chave(item.id))){
      case 'CONFORME':nota.conformes++;nota.pontosConformes+=peso;break;
      case 'NAO_CONFORME':nota.naoConformes++;nota.pontosNaoConformes+=peso;if(item.critico===true)nota.itensCriticosReprovados.push({id:item.id,titulo:item.titulo??''});break;
      case 'NAO_SE_APLICA':nota.naoSeAplica++;break;
      case 'REGISTRADO':nota.registrados++;break;
      default:nota.naoRespondidos++;
    }
  }
  const pontos=nota.pontosConformes+nota.pontosNaoConformes;
  nota.percentual=nota.conformes+nota.naoConformes===0||pontos===0?100:arredondar(nota.pontosConformes*100,pontos);
  nota.ponderado=nota.pontosConformes!==nota.conformes||nota.pontosNaoConformes!==nota.naoConformes;
  nota.faixa=nota.itensCriticosReprovados.length?'CRITICA':faixaDe(nota.percentual);
  return nota;
}

export function faixaDe(percentual){return percentual<70?'CRITICA':percentual<85?'ATENCAO':percentual<95?'ADEQUADA':'EXCELENTE';}

/** `Reprovada por item crítico: Potabilidade da água, Temperatura de conservação`, ou null. */
export function motivoDaReprovacao(nota){
  const itens=nota?.itensCriticosReprovados||[];
  return itens.length?`Reprovada por item crítico: ${itens.map(item=>item.titulo||item.id).join(', ')}`:null;
}

const absent=value=>value===undefined||value===null;
const somente=(objeto,chaves)=>objeto&&typeof objeto==='object'&&!Array.isArray(objeto)&&Object.keys(objeto).every(k=>chaves.includes(k));
const booleanoOpcional=value=>absent(value)||typeof value==='boolean';

/**
 * Formato de peso, item crítico e regras de um item, sem olhar os outros itens.
 * Mesmo critério de app_private.roteiro_item_regras_ok (migration 20261030080000).
 */
export function regrasDoItemValidas(item){
  if(!item||typeof item!=='object')return false;
  if(!absent(item.peso)&&!(Number.isInteger(item.peso)&&item.peso>=PESO_MINIMO&&item.peso<=PESO_MAXIMO))return false;
  if(!booleanoOpcional(item.critico))return false;
  if(absent(item.condicoes))return true;
  if(!Array.isArray(item.condicoes)||item.condicoes.length>GATILHOS.length)return false;
  if(item.condicoes.length&&INFORMATIVOS.includes(item.tipo??'conformidade'))return false;
  const gatilhos=new Set();
  for(const c of item.condicoes){
    if(!somente(c,['quando','entao'])||!somente(c.quando,['resposta'])||!somente(c.entao,['exigirFoto','exigirComentario','exigirAcao','mostrarItens']))return false;
    if(!GATILHOS.includes(c.quando.resposta)||gatilhos.has(c.quando.resposta))return false;
    gatilhos.add(c.quando.resposta);
    const e=c.entao;
    if(!booleanoOpcional(e.exigirFoto)||!booleanoOpcional(e.exigirComentario)||!booleanoOpcional(e.exigirAcao))return false;
    if(!absent(e.mostrarItens)&&!(Array.isArray(e.mostrarItens)&&e.mostrarItens.length<=MAXIMO_DE_SUBITENS_POR_REGRA&&e.mostrarItens.every(id=>typeof id==='string'&&id.length>=1&&id.length<=128)))return false;
    const mostra=e.mostrarItens||[];
    if(new Set(mostra.map(chave)).size!==mostra.length||mostra.some(id=>chave(id)===chave(item.id)))return false;
    if(e.exigirFoto!==true&&e.exigirComentario!==true&&e.exigirAcao!==true&&!mostra.length)return false;
  }
  return true;
}

/** Primeiro ciclo nas ligações "mostra", como lista de ids; null sem ciclo. */
export function cicloDasRegras(itens){
  const ordenados=ordenar(itens);
  const arestas=new Map(ordenados.map(item=>[chave(item.id),condicoesDe(item).flatMap(mostrarDe).map(chave).filter(k=>k!==chave(item.id))]));
  const estado=new Map(),pilha=[];
  const visitar=no=>{
    estado.set(no,1);pilha.push(no);
    for(const proximo of arestas.get(no)||[]){
      if(estado.get(proximo)===1)return [...pilha.slice(pilha.indexOf(proximo)),proximo];
      if(!estado.has(proximo)&&arestas.has(proximo)){const achado=visitar(proximo);if(achado)return achado;}
    }
    pilha.pop();estado.set(no,2);return null;
  };
  for(const item of ordenados){const k=chave(item.id);if(!estado.has(k)){const achado=visitar(k);if(achado)return achado;}}
  return null;
}

/**
 * Problemas de peso e regras do modelo, com os códigos do núcleo
 * (CondicoesDoRoteiro.problemas). Lista vazia: pode gravar.
 */
export function problemasDasRegras(itens){
  const ordenados=ordenar(itens),ids=new Set(ordenados.map(item=>chave(item.id)));
  const problemas=[];
  const p=(item,codigo)=>{if(!problemas.some(x=>x.itemId===item.id&&x.codigo===codigo))problemas.push({itemId:item.id,codigo});};
  for(const item of ordenados){
    if(!absent(item.peso)&&!(Number.isInteger(item.peso)&&item.peso>=PESO_MINIMO&&item.peso<=PESO_MAXIMO))p(item,'PESO_INVALIDO');
    const condicoes=condicoesDe(item);
    if(!condicoes.length)continue;
    if(INFORMATIVOS.includes(item.tipo??'conformidade')){p(item,'REGRA_EM_ITEM_INFORMATIVO');continue;}
    if(condicoes.length>GATILHOS.length)p(item,'REGRAS_DEMAIS');
    if(condicoes.some(c=>!GATILHOS.includes(c?.quando?.resposta)))p(item,'GATILHO_INVALIDO');
    if(new Set(condicoes.map(c=>c?.quando?.resposta)).size!==condicoes.length)p(item,'GATILHO_REPETIDO');
    for(const c of condicoes){
      const mostra=mostrarDe(c),e=c?.entao||{};
      if(e.exigirFoto!==true&&e.exigirComentario!==true&&e.exigirAcao!==true&&!mostra.length)p(item,'REGRA_SEM_EFEITO');
      if(mostra.length>MAXIMO_DE_SUBITENS_POR_REGRA)p(item,'SUBITENS_DEMAIS');
      if(new Set(mostra.map(chave)).size!==mostra.length)p(item,'SUBITEM_REPETIDO');
      if(mostra.some(id=>chave(id)===chave(item.id)))p(item,'AUTORREFERENCIA');
      if(mostra.some(id=>!ids.has(chave(id))))p(item,'ITEM_INEXISTENTE');
    }
  }
  const ciclo=cicloDasRegras(ordenados);
  if(ciclo){const primeiro=ordenados.find(item=>chave(item.id)===ciclo[0]);p(primeiro,'CICLO');}
  return problemas;
}

/** O modelo inteiro: formato de cada item, sub-itens que existem e nenhum ciclo. */
export function regrasDoModeloValidas(itens){
  if(!Array.isArray(itens))return false;
  if(!itens.every(regrasDoItemValidas))return false;
  return problemasDasRegras(itens).length===0;
}
