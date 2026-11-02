import { test } from 'node:test';
import assert from 'node:assert/strict';
import { notaDoDia, fatosDoDia, tendencia } from '../src/nota-do-dia.js';

// Tarefa 1 do relatório de desempenho de 02/11: formatadores Intl em cache por
// fuso e medições agrupadas por dia uma vez só. A saída tem de ser a mesma da
// versão que passava todas as medições para cada dia da série.
const DIA = 86_400_000;
const somaDias = (dia, n) => new Date(Date.parse(dia + 'T12:00:00Z') + n * DIA).toISOString().slice(0, 10);
const diaEm = (ms, fuso) => new Intl.DateTimeFormat('en-CA', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));

// Referência: o laço original, com todas as medições em cada dia.
function tendenciaDeReferencia({ agoraMs, fuso, dias = 30, ...registros }) {
  const hoje = diaEm(agoraMs, fuso);
  const datas = registros.medicoes.map((m) => m.body.emMillis).map((v) => diaEm(v, fuso));
  const primeiro = datas.length ? datas.reduce((a, b) => (a < b ? a : b)) : hoje;
  const desde = [somaDias(hoje, -(dias - 1)), primeiro < hoje ? primeiro : hoje].reduce((a, b) => (a > b ? a : b));
  const quantos = Math.round((Date.parse(hoje + 'T12:00:00Z') - Date.parse(desde + 'T12:00:00Z')) / DIA) + 1;
  const serie = [];
  for (let atras = quantos - 1; atras >= 0; atras -= 1) {
    const dia = somaDias(hoje, -atras);
    serie.push({ dia, ...notaDoDia(fatosDoDia({ dia, agoraMs, fuso, ...registros })) });
  }
  const anteriores = serie.slice(0, -1).slice(-7);
  const media = anteriores.length ? Math.round(anteriores.reduce((s, n) => s + n.valor, 0) / anteriores.length) : null;
  const atual = serie[serie.length - 1];
  return { hoje: atual, serie: serie.map((n) => ({ dia: n.dia, valor: n.valor })), mediaDaSemanaAnterior: media, variacao: media === null ? null : atual.valor - media };
}

// Gerador determinístico: medições espalhadas por 40 dias, com desvio, ação,
// turno ausente e emMillis inválido; lotes e NCs abertos e fechados.
function registros(semente) {
  let x = semente;
  const r = () => ((x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const agoraMs = Date.parse('2026-11-02T15:30:00Z');
  const equipamentos = [0, 1, 2].map((i) => ({ id: 'eq' + i, body: { turnos: ['MANHA', 'TARDE', 'NOITE'].slice(0, 1 + i), ativo: i !== 2 || r() > 0.5 } }));
  const medicoes = Array.from({ length: 900 }, (_, i) => {
    const emMillis = agoraMs - Math.floor(r() * 40 * DIA);
    return { id: 'm' + i, body: { equipamentoId: 'eq' + (i % 3), leitura: Math.round(r() * 90) / 10, minimo: 0, maximo: 5, emMillis: i % 97 === 0 ? 'x' : emMillis,
      ...(i % 4 === 0 ? {} : { turno: ['MANHA', 'TARDE', 'NOITE'][i % 3] }), ...(i % 5 === 0 ? { acaoCorretiva: 'Porta ajustada' } : {}) } };
  });
  const lotes = Array.from({ length: 40 }, (_, i) => ({ id: 'l' + i, body: { venceEmIso: somaDias('2026-10-01', i), criadoEmMillis: agoraMs - (45 - i) * DIA,
    ...(i % 3 === 0 ? { baixaEmMillis: agoraMs - (20 - i) * DIA } : {}) } }));
  const naoConformidades = Array.from({ length: 20 }, (_, i) => ({ id: 'n' + i, body: { prazoIso: somaDias('2026-10-05', i), abertaEmMillis: agoraMs - 35 * DIA,
    ...(i % 2 ? { fechada: true, fechadaEmMillis: agoraMs - (30 - i) * DIA } : {}) } }));
  return { agoraMs, equipamentos, medicoes, lotes, naoConformidades };
}

test('tendência com cache e agrupamento por dia dá a mesma saída da versão original', () => {
  for (const fuso of ['America/Sao_Paulo', 'America/Manaus', 'UTC', 'Asia/Tokyo', 'America/Noronha']) {
    for (const semente of [1, 7, 42]) {
      const dados = registros(semente);
      // emMillis inválido fica fora da referência também (a original o ignorava pelo filtro numérico).
      const validas = { ...dados, medicoes: dados.medicoes.filter((m) => typeof m.body.emMillis === 'number') };
      assert.deepEqual(tendencia({ ...dados, fuso }), tendenciaDeReferencia({ ...validas, fuso }), `${fuso} · ${semente}`);
      assert.equal(JSON.stringify(tendencia({ ...dados, fuso, dias: 7 })), JSON.stringify(tendenciaDeReferencia({ ...validas, fuso, dias: 7 })));
    }
  }
});

test('a tendência cria no máximo dois formatadores por fuso, qualquer que seja o volume', () => {
  const Original = Intl.DateTimeFormat;
  let criados = 0;
  Intl.DateTimeFormat = function (...args) { criados += 1; return new Original(...args); };
  try {
    const dados = registros(3);
    tendencia({ ...dados, fuso: 'Asia/Kathmandu' });
    tendencia({ ...dados, fuso: 'Asia/Kathmandu' });
    assert.ok(criados <= 2, `criou ${criados} formatadores`);
  } finally {
    Intl.DateTimeFormat = Original;
  }
});
