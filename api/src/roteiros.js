// Modelos de visita (entidade `roteiro`), conforme docs/contrato-modelos-de-visita.md.
//
// Este arquivo é a única fonte do modelo do sistema na API (RDC 216/2004, espelho
// de core/.../checklist/RoteiroRdc216.kt; test/roteiros.test.js confere os dois).
// As regras abaixo espelham as do banco (migration 20261030000000_modelos_de_visita)
// e servem ao servidor local de testes e às projeções do portal. Quem decide em
// produção é o banco.
import { createHash } from 'node:crypto';
import { regrasDoModeloValidas } from './nota-da-visita.js';

export const ROTEIRO_RDC216_ID='roteiro-rdc216';
export const ROTEIRO_RDC216_NOME='Boas práticas · RDC 216/2004';
export const BLOCO_ITENS_EXTRAS='Itens extras';
export const TIPOS_DE_ITEM=['conformidade','sim_nao','numero','texto','multipla_escolha','foto'];
export const SITUACOES_DE_ROTEIRO=['rascunho','publicado','arquivado'];
export const SEGMENTOS=['COZINHA_INDUSTRIAL','RESTAURANTE','ALIMENTACAO_ESCOLAR','HOSPITAL','PADARIA','HOTELARIA','REDE','CATERING'];
export const RESPOSTAS=['CONFORME','NAO_CONFORME','NAO_SE_APLICA','REGISTRADO'];

// [bloco, título, texto, gravidade, permite "não se aplica"]
const RDC216=[
  ["Edificação e instalações","Piso, parede e teto","Piso, parede e teto estão íntegros, laváveis, sem infiltração, bolor, descascamento ou trinca.","MEDIA",true],
  ["Edificação e instalações","Iluminação e luminárias","A iluminação é adequada à atividade e as luminárias sobre a área de manipulação são protegidas contra explosão e queda acidental.","MEDIA",true],
  ["Edificação e instalações","Ventilação e fluxo de ar","A ventilação garante conforto térmico e o fluxo de ar não incide diretamente sobre o alimento. Equipamentos de climatização recebem manutenção com registro.","MEDIA",true],
  ["Edificação e instalações","Lavatório exclusivo para mãos","Existe lavatório exclusivo para higiene das mãos na área de manipulação, em posição estratégica, com sabonete líquido, antisséptico, papel-toalha não reciclado e lixeira sem contato manual.","ALTA",true],
  ["Higienização","Frequência e procedimento de higienização","As instalações, os equipamentos, os móveis e os utensílios são higienizados na frequência definida no POP, e o procedimento está descrito e disponível.","MEDIA",true],
  ["Higienização","Produtos saneantes regularizados","Os produtos saneantes são regularizados pelo Ministério da Saúde, estão identificados e guardados fora da área de manipulação.","ALTA",true],
  ["Higienização","Higienização de hortifrúti","A higienização de frutas, legumes e verduras segue procedimento com produto e tempo de contato definidos, com registro do preparo da solução.","MEDIA",true],
  ["Higienização","Bancadas e superfícies de contato","Bancadas, tábuas e superfícies em contato direto com o alimento estão íntegras, sem ranhura profunda, e são higienizadas entre preparações.","MEDIA",true],
  ["Controle de pragas","Ausência de vetores e pragas","Não há vestígio de praga ou vetor na área de manipulação, no estoque ou na área de resíduos.","MEDIA",true],
  ["Controle de pragas","Barreiras físicas","Portas, janelas e aberturas contam com barreira contra a entrada de vetores: telas milimetradas removíveis e portas com fechamento automático.","MEDIA",true],
  ["Controle de pragas","Laudo de controle integrado","O controle químico, quando aplicado, foi executado por empresa especializada e o comprovante está disponível e dentro da validade.","ALTA",true],
  ["Controle de pragas","Armazenamento de produtos de controle","Produtos de controle de pragas são armazenados fora da área de alimento, identificados e sob controle.","MEDIA",true],
  ["Abastecimento de água","Potabilidade da água","Deve ser utilizada somente água potável na manipulação de alimentos. Quando houver solução alternativa de abastecimento, a potabilidade deve ser atestada semestralmente por laudo laboratorial.","ALTA",false],
  ["Abastecimento de água","Limpeza do reservatório","O reservatório de água está íntegro, tampado e com registro de higienização em intervalo não superior a seis meses.","ALTA",true],
  ["Abastecimento de água","Gelo e vapor","O gelo e o vapor em contato com o alimento ou com superfície de contato são produzidos a partir de água potável e mantidos protegidos.","MEDIA",true],
  ["Abastecimento de água","Encanamento e refluxo","A rede hidráulica não apresenta vazamento e não há risco de refluxo de esgoto para a área de manipulação.","MEDIA",true],
  ["Resíduos","Coletores na área de manipulação","Os coletores de resíduos são identificados, íntegros, de fácil higienização e dotados de tampa com acionamento não manual.","MEDIA",true],
  ["Resíduos","Retirada da área","Os resíduos são retirados da área de manipulação com a frequência necessária e não retornam a ela.","MEDIA",true],
  ["Resíduos","Área externa de resíduos","A área de armazenamento externo de resíduos é isolada da área de manipulação e mantida higienizada.","MEDIA",true],
  ["Resíduos","Óleo saturado","O descarte de óleo saturado segue procedimento definido, com comprovante de destinação.","MEDIA",true],
  ["Manipuladores","Uniforme e conservação","Os manipuladores usam uniforme compatível, limpo, trocado diariamente e de uso exclusivo na área de manipulação.","ALTA",true],
  ["Manipuladores","Higiene pessoal","Unhas curtas e sem esmalte, cabelo protegido, ausência de adornos, barba feita ou protegida.","ALTA",true],
  ["Manipuladores","Higienização das mãos","A higienização das mãos ocorre na entrada, a cada troca de atividade e após qualquer contaminação. O cartaz de procedimento está afixado no lavatório.","MEDIA",true],
  ["Manipuladores","Capacitação e afastamento","Há registro de capacitação periódica em higiene e doenças transmitidas por alimento, e manipulador com lesão ou sintoma é afastado da manipulação.","ALTA",true],
  ["Matérias-primas e embalagens","Recebimento e inspeção","As matérias-primas são inspecionadas no recebimento quanto a integridade, rotulagem, temperatura e prazo, com registro.","MEDIA",true],
  ["Matérias-primas e embalagens","Rotulagem do fornecedor","Os produtos recebidos têm rótulo íntegro, com identificação do fabricante e registro no órgão competente quando exigido.","MEDIA",true],
  ["Matérias-primas e embalagens","Embalagens","As embalagens são próprias para o contato com alimento, estão íntegras e são armazenadas protegidas.","MEDIA",true],
  ["Matérias-primas e embalagens","Descarte no recebimento","Matéria-prima reprovada no recebimento é identificada e devolvida ou descartada, sem entrar no estoque.","MEDIA",true],
  ["Preparação do alimento","Temperatura de cocção","A cocção atinge, no centro geométrico, temperatura e tempo suficientes para a segurança do alimento, com registro da aferição.","ALTA",true],
  ["Preparação do alimento","Resfriamento pós-cocção","O alimento preparado que não é consumido de imediato é resfriado dentro do tempo e da temperatura definidos no manual, com registro da curva.","ALTA",true],
  ["Preparação do alimento","Descongelamento","O descongelamento é conduzido sob refrigeração ou em forno de micro-ondas, nunca em temperatura ambiente, e o produto descongelado não é recongelado.","ALTA",true],
  ["Preparação do alimento","Contaminação cruzada","O fluxo de produção evita cruzamento entre cru e pronto, e utensílios e superfícies são distintos ou higienizados entre etapas.","ALTA",true],
  ["Armazenamento e transporte","Identificação do manipulado","Todo alimento preparado e conservado está identificado com designação, data de manipulação, prazo de validade e responsável.","ALTA",false],
  ["Armazenamento e transporte","Temperatura de conservação","As câmaras, os freezers e as geladeiras operam dentro da faixa definida, com registro de medição na frequência do POP.","ALTA",true],
  ["Armazenamento e transporte","Organização do estoque","O estoque respeita a ordem de saída por validade, com produtos afastados do piso e da parede e sem contato com material de limpeza.","MEDIA",true],
  ["Armazenamento e transporte","Transporte do preparado","O transporte do alimento preparado mantém a temperatura e a proteção, com veículo e caixa higienizados e identificados.","MEDIA",true],
  ["Exposição ao consumo","Temperatura no balcão","O alimento exposto ao consumo mantém a temperatura definida durante todo o período de exposição, com medição registrada.","ALTA",true],
  ["Exposição ao consumo","Proteção do balcão","O balcão de distribuição tem barreira de proteção que impede a contaminação pelo consumidor.","MEDIA",true],
  ["Exposição ao consumo","Utensílios de servir","Os utensílios de servir são trocados na frequência definida e mantidos protegidos entre os usos.","MEDIA",true],
  ["Exposição ao consumo","Sobra e reaproveitamento","A sobra limpa e a sobra suja são tratadas conforme o manual, e não há reaproveitamento de alimento exposto ao consumo.","ALTA",true],
  ["Documentação e registro","Manual de boas práticas","O manual de boas práticas está disponível, atualizado e acessível aos funcionários.","ALTA",false],
  ["Documentação e registro","POP obrigatórios","Os procedimentos operacionais padronizados exigidos estão redigidos, aprovados, datados e acessíveis.","ALTA",false],
  ["Documentação e registro","Registros preenchidos","Os registros previstos nos POP estão preenchidos, assinados e arquivados pelo período definido.","MEDIA",true],
  ["Documentação e registro","Amostra de referência","A amostra de referência das preparações é coletada, identificada e mantida pelo período definido no manual.","MEDIA",true],
  ["Responsabilidade técnica","Responsável identificado","Há responsável pelas atividades de manipulação identificado e presente ou formalmente designado.","ALTA",false],
  ["Responsabilidade técnica","Comprovação de capacitação do responsável","O responsável comprova capacitação em boas práticas e nos POP adotados pelo estabelecimento.","MEDIA",true],
  ["Responsabilidade técnica","Plano de ação da visita anterior","As não conformidades da visita anterior foram tratadas dentro do prazo, com evidência anexada.","MEDIA",true],
  ["Responsabilidade técnica","Alvará e licenças","O alvará sanitário e as licenças exigidas estão vigentes e disponíveis para apresentação.","ALTA",true]
];

const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const rdcItemPattern=/^rdc216-(0[1-9]|[1-3][0-9]|4[0-8])$/;
export const isUuid=value=>typeof value==='string'&&uuidPattern.test(value);

// Mesma derivação de app_private.response_item_uuid: o app grava respostas da
// RDC 216 com este UUID estável; o banco aceita os dois formatos.
export function rdc216ItemUuid(order){
  const bytes=createHash('md5').update(`br.com.saniflow:roteiro-rdc216:item:${order}`).digest();
  bytes[6]=(bytes[6]&0x0f)|0x30;bytes[8]=(bytes[8]&0x3f)|0x80;
  const value=bytes.toString('hex');
  return `${value.slice(0,8)}-${value.slice(8,12)}-${value.slice(12,16)}-${value.slice(16,20)}-${value.slice(20)}`;
}
/** Identidade comparável de um item: UUID minúsculo (rdc216-NN vira o UUID estável). */
export function itemKey(id){
  if(typeof id!=='string')return null;
  if(rdcItemPattern.test(id))return rdc216ItemUuid(Number(id.slice(7)));
  return isUuid(id)?id.toLowerCase():id;
}

const systemModel=Object.freeze({
  id:ROTEIRO_RDC216_ID,nome:ROTEIRO_RDC216_NOME,segmento:null,versao:1,substituiVersao:null,origemId:null,
  situacao:'publicado',doSistema:true,
  itens:RDC216.map(([bloco,titulo,texto,gravidade,permiteNaoSeAplica],index)=>({
    id:`rdc216-${String(index+1).padStart(2,'0')}`,ordem:index+1,bloco,titulo,texto,tipo:'conformidade',
    exigeFotoQuandoNaoConforme:true,gravidadePadrao:gravidade,normaReferencia:'RDC 216/2004',permiteNaoSeAplica
  }))
});
/** O modelo do sistema, sempre publicado, no formato do contrato (cópia nova a cada chamada). */
export function roteiroDoSistema(){return structuredClone(systemModel);}

const text=(value,min,max)=>typeof value==='string'&&value.trim().length>=min&&value.length<=max;
const optionalBoolean=value=>value===undefined||value===null||typeof value==='boolean';
const absent=value=>value===undefined||value===null;
const finite=value=>typeof value==='number'&&Number.isFinite(value);

/** Valida um item de modelo ou item extra. Devolve true quando o item cumpre o contrato. */
export function validItem(item,{sistema=false}={}){
  if(!item||typeof item!=='object'||Array.isArray(item))return false;
  if(!(sistema?typeof item.id==='string'&&(rdcItemPattern.test(item.id)||isUuid(item.id)):isUuid(item.id)))return false;
  if(!Number.isInteger(item.ordem)||item.ordem<1)return false;
  if(!text(item.bloco,1,120)||!text(item.titulo,1,160)||!text(item.texto,1,2000))return false;
  const tipo=item.tipo??'conformidade';
  if(!TIPOS_DE_ITEM.includes(tipo))return false;
  if(!optionalBoolean(item.exigeFotoQuandoNaoConforme)||!optionalBoolean(item.permiteNaoSeAplica))return false;
  if(!absent(item.gravidadePadrao)&&!['BAIXA','MEDIA','ALTA'].includes(item.gravidadePadrao))return false;
  if(!absent(item.normaReferencia)&&!(typeof item.normaReferencia==='string'&&item.normaReferencia.length<=200))return false;
  if(tipo==='sim_nao'){if(!absent(item.naoConformeQuando)&&!['sim','nao'].includes(item.naoConformeQuando))return false;}
  else if(!absent(item.naoConformeQuando))return false;
  if(tipo==='numero'){
    const faixa=item.faixa;
    if(!faixa||typeof faixa!=='object'||Array.isArray(faixa))return false;
    if(!absent(faixa.minimo)&&!finite(faixa.minimo))return false;
    if(!absent(faixa.maximo)&&!finite(faixa.maximo))return false;
    if(absent(faixa.minimo)&&absent(faixa.maximo))return false;
    if(finite(faixa.minimo)&&finite(faixa.maximo)&&faixa.minimo>faixa.maximo)return false;
    if(!absent(faixa.unidade)&&!(typeof faixa.unidade==='string'&&faixa.unidade.length<=20))return false;
  }else if(!absent(item.faixa))return false;
  if(tipo==='multipla_escolha'){
    const opcoes=item.opcoes;
    if(!Array.isArray(opcoes)||opcoes.length<2||opcoes.length>20)return false;
    if(opcoes.some(opcao=>!opcao||typeof opcao!=='object'||!text(opcao.rotulo,1,120)||typeof opcao.conforme!=='boolean'))return false;
    if(new Set(opcoes.map(opcao=>opcao.rotulo.trim())).size!==opcoes.length)return false;
  }else if(!absent(item.opcoes))return false;
  return true;
}
const continuousOrder=items=>{
  const orders=items.map(item=>item.ordem).sort((a,b)=>a-b);
  return orders.every((order,index)=>order===index+1);
};

/** Contrato do corpo do modelo. Devolve null ou o código de recusa. */
export function roteiroContractError(body,recordId){
  if(!body||typeof body!=='object'||Array.isArray(body))return 'ROTEIRO_INVALIDO';
  if(body.doSistema!==undefined&&body.doSistema!==false)return 'ROTEIRO_INVALIDO';
  if(body.id!==undefined&&String(body.id).toLowerCase()!==String(recordId).toLowerCase())return 'ROTEIRO_INVALIDO';
  if(!text(body.nome,3,160))return 'ROTEIRO_INVALIDO';
  if(!absent(body.segmento)&&!SEGMENTOS.includes(body.segmento))return 'ROTEIRO_INVALIDO';
  if(!Number.isInteger(body.versao)||body.versao<1||body.versao>2147483647)return 'ROTEIRO_INVALIDO';
  if(!absent(body.substituiVersao)&&!(typeof body.substituiVersao==='string'&&body.substituiVersao.length<=128))return 'ROTEIRO_INVALIDO';
  if(!absent(body.origemId)&&!(typeof body.origemId==='string'&&body.origemId.length<=128))return 'ROTEIRO_INVALIDO';
  if(!SITUACOES_DE_ROTEIRO.includes(body.situacao))return 'ROTEIRO_INVALIDO';
  const itens=body.itens;
  if(!Array.isArray(itens)||itens.length<1||itens.length>300)return 'ROTEIRO_INVALIDO';
  if(!itens.every(item=>validItem(item)))return 'ROTEIRO_INVALIDO';
  if(new Set(itens.map(item=>item.id.toLowerCase())).size!==itens.length||!continuousOrder(itens))return 'ROTEIRO_INVALIDO';
  // Peso, item crítico e regras (migration 20261030080000_peso_e_condicoes_nos_modelos).
  if(!regrasDoModeloValidas(itens))return 'ROTEIRO_INVALIDO';
  // Orientação para quem responde (G15, migration 20261030160000_5w2h_e_referencia).
  if(!itens.every(item=>referenciaValida(item.referencia)))return 'ROTEIRO_INVALIDO';
  return null;
}

/** Orientação do item (G15): ausente, ou texto de 1 a 500 caracteres; de controle, só tabulação e quebra de linha. */
export const LIMITE_DA_REFERENCIA=500;
export function referenciaValida(valor){
  if(absent(valor))return true;
  // eslint-disable-next-line no-control-regex
  return typeof valor==='string'&&valor.trim().length>=1&&valor.length<=LIMITE_DA_REFERENCIA&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(valor);
}

/** Itens extras da visita: UUID novo, bloco "Itens extras", tipo conformidade ou texto, ordem contínua. */
export function itensExtrasValidos(value){
  if(value===undefined||value===null)return true;
  if(!Array.isArray(value)||value.length>100)return false;
  if(!value.every(item=>validItem(item)&&item.bloco===BLOCO_ITENS_EXTRAS&&['conformidade','texto'].includes(item.tipo??'conformidade')))return false;
  return new Set(value.map(item=>item.id.toLowerCase())).size===value.length&&continuousOrder(value);
}

// Como a igualdade de jsonb no banco: a ordem das chaves não conta.
const canonical=value=>Array.isArray(value)?value.map(canonical)
  :value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
const comparable=body=>JSON.stringify(canonical({...body,situacao:null}));
/**
 * Regras de versão e situação. `previous` é o corpo atual (null na criação),
 * `merged` o corpo resultante e `findById(id)` devolve outro modelo da mesma
 * organização (ou null). Devolve null ou o código de recusa.
 */
export function roteiroChangeError({type,previous,merged,findById}){
  if(type==='exclusao'){
    if(!previous)return null;
    return previous.situacao==='rascunho'?null:'ROTEIRO_PUBLICADO_IMUTAVEL';
  }
  if(!previous){
    if(!['rascunho','publicado'].includes(merged.situacao))return 'ROTEIRO_INVALIDO';
    if(merged.versao===1)return absent(merged.substituiVersao)?null:'ROTEIRO_VERSAO_INVALIDA';
    const anterior=absent(merged.substituiVersao)?null:findById(merged.substituiVersao);
    return anterior&&anterior.versao===merged.versao-1?null:'ROTEIRO_VERSAO_INVALIDA';
  }
  if(merged.versao!==previous.versao||(merged.substituiVersao??null)!==(previous.substituiVersao??null))return 'ROTEIRO_VERSAO_INVALIDA';
  if(previous.situacao==='rascunho'){
    return ['rascunho','publicado'].includes(merged.situacao)?null:'ROTEIRO_INVALIDO';
  }
  // Publicado e arquivado só trocam a situação entre si.
  if(comparable(merged)!==comparable(previous))return 'ROTEIRO_PUBLICADO_IMUTAVEL';
  if(merged.situacao===previous.situacao)return null;
  return ['publicado','arquivado'].includes(merged.situacao)?null:'ROTEIRO_PUBLICADO_IMUTAVEL';
}

/** Vigente: publicado e não substituído por outra versão publicada. */
export function vigentes(roteiros){
  const substituidos=new Set(roteiros.filter(roteiro=>roteiro.situacao==='publicado'&&roteiro.substituiVersao).map(roteiro=>roteiro.substituiVersao));
  return new Set(roteiros.filter(roteiro=>roteiro.situacao==='publicado'&&!substituidos.has(roteiro.id)).map(roteiro=>roteiro.id));
}

/** Item de um modelo (ou da lista de itens extras) pelo id da resposta. */
export function findItem(items,itemId){
  const key=itemKey(itemId);
  return key?(items||[]).find(item=>itemKey(item?.id)===key)||null:null;
}

const decimal=/^-?[0-9]+(\.[0-9]+)?$/;
/**
 * Coerência entre valor e resposta, pela tabela do contrato. `item` é o item
 * conhecido (ou null, quando o servidor não o conhece). Devolve null ou
 * RESPOSTA_INVALIDA / RESPOSTA_INCOERENTE.
 */
export function respostaError(item,body){
  const resposta=body?.resposta,valor=body?.valor??null;
  if(!RESPOSTAS.includes(resposta))return 'RESPOSTA_INVALIDA';
  if(valor!==null&&!(typeof valor==='string'&&valor.length<=2000))return 'RESPOSTA_INVALIDA';
  if(!item)return null;
  const tipo=item.tipo??'conformidade';
  if(resposta==='NAO_SE_APLICA')return valor===null&&item.permiteNaoSeAplica!==false?null:'RESPOSTA_INCOERENTE';
  const expected=(()=>{
    switch(tipo){
      case 'conformidade':return valor===null&&['CONFORME','NAO_CONFORME'].includes(resposta)?resposta:null;
      case 'sim_nao':return ['sim','nao'].includes(valor)?(valor===(item.naoConformeQuando??'nao')?'NAO_CONFORME':'CONFORME'):null;
      case 'numero':{
        if(typeof valor!=='string'||!decimal.test(valor))return null;
        const number=Number(valor),{minimo=null,maximo=null}=item.faixa||{};
        return (minimo===null||number>=minimo)&&(maximo===null||number<=maximo)?'CONFORME':'NAO_CONFORME';
      }
      case 'multipla_escolha':{
        const opcao=(item.opcoes||[]).find(option=>option.rotulo===valor);
        return opcao?(opcao.conforme?'CONFORME':'NAO_CONFORME'):null;
      }
      case 'texto':return typeof valor==='string'&&valor.trim().length>=1?'REGISTRADO':null;
      case 'foto':return valor===null&&Array.isArray(body.anexos)&&body.anexos.length>=1?'REGISTRADO':null;
      default:return null;
    }
  })();
  return expected===resposta?null:'RESPOSTA_INCOERENTE';
}
