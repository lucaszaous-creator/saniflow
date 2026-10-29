// Matriz de alérgenos por unidade (varredura de concorrentes, G11).
//
// Mesma regra de core/.../alergenos/MatrizDeAlergenos.kt e de
// site/portal/alergenos.js; os casos de core/src/test/resources/alergenos-casos.json
// conferem os três. Aqui ela alimenta a página pública por QR
// (GET /v1/publico/alergenos/:token), que devolve só nomes de preparações e a
// matriz: nenhum id interno, nenhum dado de pessoa.

export const GLUTEN = 'GLUTEN';
// Grupos da RDC 727/2022 na ordem do anexo; o terceiro valor marca os cereais com glúten.
export const ALERGENICOS = Object.freeze([
  ['TRIGO', 'trigo', true], ['CENTEIO', 'centeio', true], ['CEVADA', 'cevada', true], ['AVEIA', 'aveia', true], ['TRITICALE', 'triticale', true],
  ['CRUSTACEOS', 'crustáceos'], ['OVOS', 'ovos'], ['PEIXES', 'peixes'], ['AMENDOIM', 'amendoim'], ['SOJA', 'soja'], ['LEITE', 'leite'],
  ['AMENDOA', 'amêndoa'], ['AVELA', 'avelã'], ['CASTANHA_DE_CAJU', 'castanha-de-caju'], ['CASTANHA_DO_BRASIL', 'castanha-do-brasil'],
  ['MACADAMIA', 'macadâmia'], ['NOZES', 'nozes'], ['PECA', 'pecã'], ['PISTACHE', 'pistache'], ['PINOLI', 'pinoli'], ['CASTANHAS', 'castanhas'],
  ['LATEX_NATURAL', 'látex natural'],
]);
const primeiraMaiuscula = t => t.charAt(0).toUpperCase() + t.slice(1);
export const GRUPOS = Object.freeze([{ codigo: GLUTEN, rotulo: 'Glúten' }, ...ALERGENICOS.map(([codigo, rotulo]) => ({ codigo, rotulo: primeiraMaiuscula(rotulo) }))]);
const conhecidos = new Map(ALERGENICOS.map(([codigo, , gluten]) => [codigo, gluten === true]));

export const normalizar = codigo => String(codigo ?? '').trim().toUpperCase();
export const chave = nome => String(nome ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().trim().replace(/\s+/g, ' ');
const comparar = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export function marca(linha, grupo) {
  if (linha.contem.includes(grupo)) return 'CONTEM';
  if (linha.podeConter.includes(grupo)) return 'PODE_CONTER';
  return 'NADA';
}

/** fichas: {id,nome,versao,substituiVersao,arquivada,insumoIds}; insumos: {id,alergenicos,podeConter}. */
export function montar(fichas = [], insumos = []) {
  const porId = new Map(insumos.map(i => [String(i.id), i]));
  const substituidas = new Set(fichas.map(f => f.substituiVersao).filter(s => typeof s === 'string' && s.trim()));
  const vigentes = fichas.filter(f => !substituidas.has(f.id) && f.arquivada !== true);
  const extras = new Set();
  const codigos = lista => (Array.isArray(lista) ? lista : []).map(normalizar).filter(c => c && c !== GLUTEN);
  const brutas = vigentes.map(f => {
    const ids = Array.isArray(f.insumoIds) ? f.insumoIds : [];
    const usados = ids.map(id => (typeof id === 'string' && id.trim() ? porId.get(id) : null)).filter(Boolean);
    const incompleta = ids.length === 0 || usados.length < ids.length;
    const contem = new Set(usados.flatMap(i => codigos(i.alergenicos)));
    const pode = new Set(usados.flatMap(i => codigos(i.podeConter)).filter(c => !contem.has(c)));
    for (const c of [...contem, ...pode]) if (!conhecidos.has(c)) extras.add(c);
    return { f, contem, pode, incompleta };
  });
  const grupos = [...GRUPOS, ...[...extras].sort(comparar).map(c => ({ codigo: c, rotulo: primeiraMaiuscula(c.toLowerCase()) }))];
  const ordem = new Map(grupos.map((g, i) => [g.codigo, i]));
  const ordenar = lista => [...lista].sort((a, b) => ordem.get(a) - ordem.get(b));
  const linhas = brutas.map(({ f, contem, pode, incompleta }) => {
    const glutenContem = [...contem].some(c => conhecidos.get(c) === true);
    const glutenPode = !glutenContem && [...pode].some(c => conhecidos.get(c) === true);
    return {
      nome: String(f.nome ?? '').trim().replace(/\s+/g, ' '),
      versao: Number(f.versao) || 1,
      contem: ordenar([...contem, ...(glutenContem ? [GLUTEN] : [])]),
      podeConter: ordenar([...pode, ...(glutenPode ? [GLUTEN] : [])]),
      incompleta,
    };
  }).sort((a, b) => comparar(chave(a.nome), chave(b.nome)) || a.versao - b.versao);
  const gruposComOcorrencia = grupos.map(g => g.codigo).filter(g => linhas.some(l => marca(l, g) !== 'NADA'));
  return { grupos, linhas, gruposComOcorrencia };
}

/** Preparações sem nenhum dos grupos; preparação incompleta nunca passa. */
export const sem = (matriz, grupos = []) => matriz.linhas.filter(l => !l.incompleta && grupos.every(g => marca(l, g) === 'NADA'));

/**
 * Resposta da página pública a partir do que o banco devolve
 * (public_allergen_matrix). Só nomes, códigos de grupo e datas.
 */
export function paginaPublica(dados) {
  const fichas = (Array.isArray(dados?.fichas) ? dados.fichas : []).map(f => ({
    id: String(f.id), nome: String(f.nome ?? 'Preparação'), versao: Number(f.versao) || 1,
    substituiVersao: typeof f.substituiVersao === 'string' ? f.substituiVersao : null, arquivada: f.arquivada === true,
    insumoIds: Array.isArray(f.insumoIds) ? f.insumoIds.map(id => (typeof id === 'string' ? id : null)) : [],
  }));
  const insumos = (Array.isArray(dados?.insumos) ? dados.insumos : []).map(i => ({ id: String(i.id), alergenicos: i.alergenicos, podeConter: i.podeConter }));
  const matriz = montar(fichas, insumos);
  const presentes = new Set(matriz.gruposComOcorrencia);
  const atualizado = Number(dados?.atualizadoEmMillis);
  return {
    unidade: String(dados?.unidade ?? '').slice(0, 120),
    atualizadoEmMillis: Number.isFinite(atualizado) && atualizado > 0 ? atualizado : null,
    grupos: matriz.grupos.map(g => ({ codigo: g.codigo, rotulo: g.rotulo, presente: presentes.has(g.codigo) })),
    preparacoes: matriz.linhas.map(l => ({ nome: l.nome, contem: l.contem, podeConter: l.podeConter, incompleta: l.incompleta })),
  };
}
