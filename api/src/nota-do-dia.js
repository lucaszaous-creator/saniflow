// Nota operacional do dia por unidade (docs/plano-ondas-1-4.md, item 3).
// Espelha core/painel/NotaDoDia.kt: o app calcula com o banco local, o portal
// recebe daqui, e os dois passam pela mesma tabela de casos
// (core/src/test/resources/nota-do-dia-casos.json).
const PESOS = { temperatura: 50, validades: 25, acoes: 25 };
const TURNOS = ['MANHA', 'TARDE', 'NOITE'];
const turnoDaHora = (hora) => (hora < 12 ? 'MANHA' : hora < 18 ? 'TARDE' : 'NOITE');

export function notaDoDia(fatos) {
  const { medicoesEsperadas: e, medicoesFeitas: f, desviosSemAcao: d, lotesVencidosSemBaixa: l, acoesAtrasadas: a } = fatos;
  let temperatura = null;
  if (!(e === 0 && d === 0)) {
    const possiveis = Math.max(e, f, 1);
    temperatura = Math.round((Math.max(Math.min(f, possiveis) - d, 0) * 100) / possiveis);
  }
  const validades = Math.max(100 - 50 * l, 0);
  const acoes = Math.max(100 - 34 * a, 0);
  const partes = [
    { nome: 'Temperaturas', peso: PESOS.temperatura, valor: temperatura },
    { nome: 'Validades', peso: PESOS.validades, valor: validades },
    { nome: 'Ações', peso: PESOS.acoes, valor: acoes },
  ];
  const validas = partes.filter((p) => p.valor !== null);
  const valor = Math.round(validas.reduce((s, p) => s + p.peso * p.valor, 0) / validas.reduce((s, p) => s + p.peso, 0));
  const pior = validas.filter((p) => p.valor < 100).sort((x, y) => x.valor - y.valor)[0] || null;
  return { valor, semaforo: semaforo(valor), partes, pior: pior?.nome || null };
}

// Mesmas réguas da nota da visita (FaixaDeConformidade): < 70 crítica, < 85 atenção.
export const semaforo = (valor) => (valor < 70 ? 'VERMELHO' : valor < 85 ? 'AMARELO' : 'VERDE');

// Criar um Intl.DateTimeFormat custa caro (dezenas de microssegundos e memória);
// a tendência chama estas funções unidades × 30 dias × medições vezes. Um
// formatador por fuso, criado uma vez, dá a mesma saída (relatório de 02/11).
const formatadores = new Map();
const formatador = (tipo, fuso) => {
  const chave = tipo + '|' + fuso;
  let f = formatadores.get(chave);
  if (!f) {
    f = tipo === 'dia'
      ? new Intl.DateTimeFormat('en-CA', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit' })
      : new Intl.DateTimeFormat('en-GB', { timeZone: fuso, hour: '2-digit', hour12: false });
    formatadores.set(chave, f);
  }
  return f;
};
const diaLocal = (ms, fuso) => formatador('dia', fuso).format(new Date(ms));
const horaLocal = (ms, fuso) => Number(formatador('hora', fuso).format(new Date(ms)));
const numero = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const somaDias = (dia, n) => new Date(Date.parse(dia + 'T12:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
const fora = (b) => {
  const leitura = numero(b.leitura); if (leitura === null) return false;
  const min = numero(b.minimo), max = numero(b.maximo);
  return (min !== null && leitura < min) || (max !== null && leitura > max);
};
const temAcao = (b) => typeof b.acaoCorretiva === 'string' && b.acaoCorretiva.trim() !== '';

/**
 * Conta os fatos de um dia a partir das linhas do snapshot ({id, body}) de uma
 * unidade. Hoje só conta turnos já começados; lote e ação são vistos como
 * estavam no fim daquele dia (baixa ou fechamento depois dele não conta).
 */
export function fatosDoDia({ dia, agoraMs, fuso, equipamentos, medicoes, lotes, naoConformidades }) {
  const hoje = diaLocal(agoraMs, fuso);
  const turnos = dia < hoje ? TURNOS : dia === hoje ? TURNOS.slice(0, TURNOS.indexOf(turnoDaHora(horaLocal(agoraMs, fuso))) + 1) : [];
  const esperadas = new Set();
  for (const e of equipamentos) {
    if (e.body?.ativo === false) continue;
    for (const t of Array.isArray(e.body?.turnos) ? e.body.turnos : []) if (turnos.includes(t)) esperadas.add(`${e.id}|${t}`);
  }
  const doDia = medicoes.filter((m) => numero(m.body?.emMillis) !== null && diaLocal(numero(m.body.emMillis), fuso) === dia);
  const feitas = new Set(doDia.map((m) => `${m.body.equipamentoId}|${m.body.turno || turnoDaHora(horaLocal(numero(m.body.emMillis), fuso))}`).filter((k) => esperadas.has(k)));
  const ateOFim = (ms) => ms !== null && diaLocal(ms, fuso) <= dia;
  const lotesVencidos = lotes.filter((l) => {
    const vence = String(l.body?.venceEmIso || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(vence) || !(vence < dia)) return false;
    const criado = numero(l.body?.criadoEmMillis);
    if (criado !== null && !ateOFim(criado)) return false;
    const baixa = numero(l.body?.baixaEmMillis);
    return baixa === null || !ateOFim(baixa);
  }).length;
  const atrasadas = naoConformidades.filter((n) => {
    const prazo = String(n.body?.prazoIso || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(prazo) || !(prazo < dia)) return false;
    const aberta = numero(n.body?.abertaEmMillis);
    if (aberta !== null && !ateOFim(aberta)) return false;
    const fechada = [true, 'true'].includes(n.body?.fechada) ? numero(n.body?.fechadaEmMillis) : null;
    return fechada === null || !ateOFim(fechada);
  }).length;
  return {
    medicoesEsperadas: esperadas.size,
    medicoesFeitas: feitas.size,
    desviosSemAcao: doDia.filter((m) => fora(m.body) && !temAcao(m.body)).length,
    lotesVencidosSemBaixa: lotesVencidos,
    acoesAtrasadas: atrasadas,
  };
}

/** Série dos últimos `dias` dias até hoje (desde a primeira medição), com a variação contra a semana anterior. */
export function tendencia({ agoraMs, fuso, dias = 30, ...registros }) {
  const hoje = diaLocal(agoraMs, fuso);
  // Começa no primeiro dia com medição: antes disso não há registro, não rotina falha.
  const datas = (registros.medicoes || []).map((m) => numero(m.body?.emMillis)).filter((v) => v !== null).map((v) => diaLocal(v, fuso));
  const primeiro = datas.length ? datas.reduce((a, b) => (a < b ? a : b)) : hoje;
  const desde = [somaDias(hoje, -(dias - 1)), primeiro < hoje ? primeiro : hoje].reduce((a, b) => (a > b ? a : b));
  const quantos = Math.round((Date.parse(hoje + 'T12:00:00Z') - Date.parse(desde + 'T12:00:00Z')) / 86_400_000) + 1;
  // Medições agrupadas por dia local uma vez só: cada dia da série olha só as suas.
  const porDia = new Map();
  for (const m of registros.medicoes || []) {
    const ms = numero(m.body?.emMillis); if (ms === null) continue;
    const d = diaLocal(ms, fuso);
    if (!porDia.has(d)) porDia.set(d, []);
    porDia.get(d).push(m);
  }
  const serie = [];
  for (let atras = quantos - 1; atras >= 0; atras -= 1) {
    const dia = somaDias(hoje, -atras);
    serie.push({ dia, ...notaDoDia(fatosDoDia({ dia, agoraMs, fuso, ...registros, medicoes: porDia.get(dia) || [] })) });
  }
  const anteriores = serie.slice(0, -1).slice(-7);
  const media = anteriores.length ? Math.round(anteriores.reduce((s, n) => s + n.valor, 0) / anteriores.length) : null;
  const atual = serie[serie.length - 1];
  return { hoje: atual, serie: serie.map((n) => ({ dia: n.dia, valor: n.valor })), mediaDaSemanaAnterior: media, variacao: media === null ? null : atual.valor - media };
}
