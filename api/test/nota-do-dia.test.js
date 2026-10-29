import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { notaDoDia, fatosDoDia, tendencia } from '../src/nota-do-dia.js';

// Mesma tabela que core/src/test/kotlin/.../NotaDoDiaTest.kt confere: o app e o
// portal têm de dar a mesma nota para os mesmos fatos.
test('casos compartilhados com o núcleo Kotlin', async () => {
  const { casos } = JSON.parse(await readFile(new URL('../../core/src/test/resources/nota-do-dia-casos.json', import.meta.url), 'utf8'));
  assert.equal(casos.length, 8);
  for (const caso of casos) {
    const nota = notaDoDia(caso.fatos);
    assert.equal(nota.valor, caso.valor, caso.nome);
    assert.equal(nota.semaforo, caso.semaforo, caso.nome);
    assert.equal(nota.partes.find((p) => p.nome === 'Temperaturas').valor, caso.temperatura, caso.nome);
  }
});

test('pior parte aponta onde agir', () => {
  assert.equal(notaDoDia({ medicoesEsperadas: 4, medicoesFeitas: 4, desviosSemAcao: 0, lotesVencidosSemBaixa: 1, acoesAtrasadas: 0 }).pior, 'Validades');
  assert.equal(notaDoDia({ medicoesEsperadas: 4, medicoesFeitas: 4, desviosSemAcao: 0, lotesVencidosSemBaixa: 0, acoesAtrasadas: 0 }).pior, null);
});

const fuso = 'UTC';
const ms = (iso) => Date.parse(iso);
const camara = { id: 'cam', body: { nome: 'Câmara', turnos: ['MANHA', 'TARDE'], ativo: true } };
const freezer = { id: 'frz', body: { nome: 'Freezer', turnos: ['MANHA'], ativo: true } };
const medicao = (eq, leitura, iso, acao) => ({ id: iso + eq.id, body: { equipamentoId: eq.id, leitura, minimo: 0, maximo: 5, emMillis: ms(iso),
  turno: Number(iso.slice(11, 13)) < 12 ? 'MANHA' : Number(iso.slice(11, 13)) < 18 ? 'TARDE' : 'NOITE', ...(acao ? { acaoCorretiva: 'Porta ajustada' } : {}) } });

test('hoje só conta os turnos já começados', () => {
  const base = { dia: '2026-10-28', fuso, equipamentos: [camara, freezer], lotes: [], naoConformidades: [] };
  assert.deepEqual(fatosDoDia({ ...base, agoraMs: ms('2026-10-28T10:00:00Z'), medicoes: [medicao(camara, 3, '2026-10-28T08:00:00Z')] }),
    { medicoesEsperadas: 2, medicoesFeitas: 1, desviosSemAcao: 0, lotesVencidosSemBaixa: 0, acoesAtrasadas: 0 });
  assert.deepEqual(fatosDoDia({ ...base, agoraMs: ms('2026-10-28T15:00:00Z'), medicoes: [medicao(camara, 3, '2026-10-28T08:00:00Z'), medicao(camara, 9, '2026-10-28T14:00:00Z')] }),
    { medicoesEsperadas: 3, medicoesFeitas: 2, desviosSemAcao: 1, lotesVencidosSemBaixa: 0, acoesAtrasadas: 0 });
});

test('dia passado conta inteiro e vê lote e ação como estavam no fim daquele dia', () => {
  const fatos = fatosDoDia({
    dia: '2026-10-27', agoraMs: ms('2026-10-28T10:00:00Z'), fuso, equipamentos: [camara],
    medicoes: [medicao(camara, 9, '2026-10-27T08:00:00Z', true)],
    lotes: [
      { id: 'l1', body: { venceEmIso: '2026-10-25T12:00', criadoEmMillis: ms('2026-10-22T12:00:00Z'), baixaEmMillis: ms('2026-10-28T09:00:00Z') } },
      { id: 'l2', body: { venceEmIso: '2026-10-25T12:00', criadoEmMillis: ms('2026-10-22T12:00:00Z'), baixaEmMillis: ms('2026-10-26T09:00:00Z') } },
      { id: 'l3', body: { venceEmIso: '2026-10-29T12:00', criadoEmMillis: ms('2026-10-26T12:00:00Z') } },
    ],
    naoConformidades: [
      { id: 'n1', body: { prazoIso: '2026-10-26', abertaEmMillis: ms('2026-10-19T00:00:00Z'), fechada: false } },
      { id: 'n2', body: { prazoIso: '2026-10-26', abertaEmMillis: ms('2026-10-19T00:00:00Z'), fechada: true, fechadaEmMillis: ms('2026-10-26T09:00:00Z') } },
      { id: 'n3', body: { prazoIso: '2026-10-28', abertaEmMillis: ms('2026-10-21T00:00:00Z'), fechada: false } },
    ],
  });
  assert.deepEqual(fatos, { medicoesEsperadas: 2, medicoesFeitas: 1, desviosSemAcao: 0, lotesVencidosSemBaixa: 1, acoesAtrasadas: 1 });
});

test('tendência de 30 dias termina hoje e compara com a semana anterior', () => {
  const medicoes = [];
  for (let atras = 1; atras <= 29; atras += 1) {
    const d = new Date(Date.parse('2026-10-28T00:00:00Z') - atras * 86_400_000).toISOString().slice(0, 10);
    medicoes.push(medicao(camara, 3, `${d}T08:00:00Z`), medicao(camara, 3, `${d}T14:00:00Z`));
  }
  medicoes.push(medicao(camara, 3, '2026-10-28T08:00:00Z'));
  const t = tendencia({ agoraMs: ms('2026-10-28T20:00:00Z'), fuso, equipamentos: [camara], medicoes, lotes: [], naoConformidades: [] });
  assert.equal(t.serie.length, 30);
  assert.equal(t.serie[29].dia, '2026-10-28');
  assert.equal(t.serie[0].dia, '2026-09-29');
  assert.equal(t.mediaDaSemanaAnterior, 100);
  assert.equal(t.hoje.valor, 75);
  assert.equal(t.variacao, -25);
});

test('sem medição nenhuma a série é só hoje e não compara com a semana', () => {
  const base = { agoraMs: ms('2026-10-28T20:00:00Z'), fuso, equipamentos: [camara], lotes: [], naoConformidades: [] };
  const vazia = tendencia({ ...base, medicoes: [] });
  assert.equal(vazia.serie.length, 1);
  assert.equal(vazia.variacao, null);
  const desdeOntem = tendencia({ ...base, medicoes: [medicao(camara, 3, '2026-10-27T08:00:00Z')] });
  assert.deepEqual(desdeOntem.serie.map((p) => p.dia), ['2026-10-27', '2026-10-28']);
});
