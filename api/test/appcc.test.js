// Plano APPCC no portal (site/portal/appcc.js, docs/plano-ondas-1-4.md item 16).
// O gerador do portal e o do núcleo (PlanoAppcc.kt) leem o mesmo catálogo e
// têm de chegar ao mesmo plano: os casos de core/src/test/resources/appcc-casos.json
// valem para os dois lados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const raiz = new URL('../../', import.meta.url);
const ler = caminho => readFileSync(new URL(caminho, raiz), 'utf8');
const contexto = { window: {}, TextEncoder };
vm.runInNewContext(ler('site/portal/appcc.js'), contexto);
const { gerar, entradaDoPortal, normalizar, casa, fnv1a } = contexto.window.BopraAppcc;
const catalogo = JSON.parse(ler('site/portal/dados/appcc.json'));
const casos = JSON.parse(ler('core/src/test/resources/appcc-casos.json'));
const json = valor => JSON.parse(JSON.stringify(valor));

function resumo(plano) {
  return {
    normaSp: plano.normaSp,
    impressao: plano.impressao,
    etapas: plano.etapas.map(e => ({
      id: e.id, numero: e.numero, produtos: e.produtos, equipamentos: e.equipamentos, respostas: e.decisao.respostas, noBopra: e.monitoramento.noBopra,
      limites: e.limites.map(l => `${l.valor} | ${l.fonte}${l.aPartirDe ? ` | a partir de ${l.aPartirDe}` : ''}`),
      alergenicos: e.perigos.filter(x => x.alergenico).map(x => x.descricao).join('')
    })),
    produtos: plano.produtos.map(x => ({ nome: x.nome, tipo: x.tipo, familia: x.familia, servico: x.servico, alergenicos: x.alergenicos, fatos: x.fatos, passosCriticos: x.passosCriticos, fluxo: x.fluxo })),
    familias: plano.familias.map(f => ({ chave: f.chave, produtos: f.produtos, fluxo: f.fluxo })),
    equipamentos: plano.equipamentos.map(q => `${q.nome} | ${q.faixa} | ${q.uso ?? '-'} | ${q.turnos}`),
    pendencias: plano.pendencias.map(x => `${x.codigo} | ${x.tipo} | ${x.alvoTipo}:${x.alvoId ?? ''} | ${x.texto}`)
  };
}

test('os casos compartilhados com o núcleo dão o mesmo plano no portal', () => {
  assert.equal(casos.catalogo, catalogo.versao, 'os casos foram gerados com outra versão do catálogo');
  assert.equal(casos.casos.length, 5);
  for (const caso of casos.casos) assert.deepEqual(json(resumo(gerar(catalogo, caso.entrada, caso.data))), caso.esperado, caso.nome);
});

test('o catálogo só cita etapas e normas que descreve', () => {
  const ids = new Set(catalogo.etapas.map(e => e.id));
  const citadas = [...catalogo.regras.flatMap(r => r.incluir), ...catalogo.sempre, ...catalogo.etapasQueEliminam, ...catalogo.depoisDoResfriamento, ...catalogo.equipamentos.flatMap(u => u.etapas), 'transporte'];
  for (const id of citadas) assert.ok(ids.has(id), id);
  for (const e of catalogo.etapas) {
    for (const l of e.limites) assert.ok(catalogo.normas[l.norma], `${e.id}: ${l.norma}`);
    for (const p of e.perigos) assert.ok(['biologico', 'quimico', 'fisico'].includes(p.tipo), `${e.id}: ${p.tipo}`);
    assert.ok(e.medidaDeControle && e.acaoCorretiva && e.verificacao && e.registro, e.id);
  }
  // A virada de SP mora num lugar só: a CVS 5/2013 vale até a véspera da CVS 3/2026.
  const fim = new Date(`${catalogo.normas.CVS5.vigenteAte}T12:00:00Z`); fim.setUTCDate(fim.getUTCDate() + 1);
  assert.equal(fim.toISOString().slice(0, 10), catalogo.normas.CVS3.vigenteDe);
});

test('os limites de referência conferem com a RDC 216 e a CVS', () => {
  const plano = gerar(catalogo, casos.casos[0].entrada, '2026-10-28');
  const limites = id => plano.etapas.find(e => e.id === id).limites.map(l => `${l.valor} (${l.fonte})`);
  assert.ok(limites('coccao').includes('70 °C ou mais (RDC 216/2004, item 4.8.8)'));
  assert.ok(limites('resfriamento').some(l => l.startsWith('de 60 °C a 10 °C em até 2 h')));
  assert.ok(limites('manutencao_quente').includes('acima de 60 °C por no máximo 6 h (RDC 216/2004, item 4.8.15)'));
  assert.ok(limites('armazenamento_refrigerado').includes('abaixo de 5 °C (RDC 216/2004, itens 4.8.15 e 4.8.16)'));
  assert.ok(limites('armazenamento_congelado').includes('-18 °C ou menos (RDC 216/2004, item 4.8.16)'));
  // Fora de SP, nada das portarias paulistas.
  const fora = gerar(catalogo, casos.casos[4].entrada, '2026-10-28');
  assert.ok(fora.etapas.flatMap(e => e.limites).every(l => l.fonte.startsWith('RDC 216')));
});

test('a mesma entrada dá o mesmo plano e a impressão muda quando o cadastro muda', () => {
  const entrada = casos.casos[0].entrada;
  assert.deepEqual(json(gerar(catalogo, entrada, '2026-10-28')), json(gerar(catalogo, entrada, '2026-10-28')));
  const semSalada = { ...entrada, fichas: entrada.fichas.filter(f => f.id !== 'f-salada') };
  const outro = gerar(catalogo, semSalada, '2026-10-28');
  assert.notEqual(outro.impressao, gerar(catalogo, entrada, '2026-10-28').impressao);
  assert.ok(!outro.etapas.some(e => e.id === 'higienizacao_hortifruti'));
});

test('termos do modo de preparo: sem acento, começo de palavra e sequência', () => {
  assert.equal(normalizar('  Cozinhe até 75 °C, SIRVA-QUENTE!  '), 'cozinhe ate 75 c sirva quente');
  assert.ok(casa(['cozinh*'], normalizar('Cozinhe o arroz')));
  assert.ok(!casa(['asse'], normalizar('Passe a massa')));
  assert.ok(casa(['servir fri*'], normalizar('Servir fria')));
  assert.ok(!casa(['banho maria'], normalizar('banho de gelo')));
  assert.equal(fnv1a(''), '811c9dc5');
  assert.equal(fnv1a('Bopra'), fnv1a('Bopra'));
});

test('o snapshot do portal vira a entrada do gerador', () => {
  const data = {
    units: [{ id: 'u1', name: 'Cozinha Central', stateCode: 'SP', segment: 'restaurante' }, { id: 'u2', name: 'Outra', stateCode: 'RJ' }],
    fichas: [
      { id: 'f1', _recordId: 'f1', _unitId: 'u1', name: 'Arroz', archived: false, replaces: null, production: { storage: 'RESFRIADO', shelfDays: 3, steps: [{ order: 2, description: 'Sirva quente', critical: false }, { order: 1, description: 'Cozinhe o arroz', critical: true }] }, ingredients: [{ name: 'Arroz', insumoId: 'i1', resolved: true }] },
      { id: 'f0', _recordId: 'f0', _unitId: 'u1', name: 'Arroz (versão 1)', archived: false, replaces: null, production: { storage: 'RESFRIADO', steps: [] }, ingredients: [] },
      { id: 'f2', _recordId: 'f2', _unitId: 'u1', name: 'Arroz v2', archived: false, replaces: 'f0', production: { storage: 'RESFRIADO', shelfDays: null, steps: [] }, ingredients: [] },
      { id: 'f3', _recordId: 'f3', _unitId: 'u2', name: 'De outra unidade', production: { steps: [] }, ingredients: [] }
    ],
    insumos: [{ id: 'i1', _recordId: 'i1', _unitId: 'u1', name: 'Arroz', allergens: [] }],
    equipment: [{ id: 'e1', unitId: 'u1', name: 'Câmara', minimum: 0, maximum: 5, shifts: ['MANHA'], active: true }],
    products: [{ _recordId: 'p1', _unitId: 'u1', name: 'Queijo', _fichaId: '', _regras: { RESFRIADO: { quantidade: 5, unidade: 'DIAS' } } }],
    documents: []
  };
  const entrada = json(entradaDoPortal(data, 'u1'));
  assert.deepEqual(entrada.unidade, { id: 'u1', nome: 'Cozinha Central', uf: 'SP', segmento: 'restaurante' });
  assert.deepEqual(entrada.fichas.map(f => f.id), ['f1', 'f2'], 'versão substituída e outra unidade ficam de fora');
  assert.deepEqual(entrada.fichas[0].passos, [{ descricao: 'Cozinhe o arroz', critico: true }, { descricao: 'Sirva quente', critico: false }]);
  assert.equal(entrada.fichas[0].validadeEmDias, 3);
  assert.equal(entrada.fichas[1].validadeEmDias, null);
  assert.deepEqual(entrada.equipamentos, [{ id: 'e1', nome: 'Câmara', minimo: 0, maximo: 5, turnos: ['MANHA'], ativo: true }]);
  assert.deepEqual(entrada.produtos, [{ id: 'p1', nome: 'Queijo', fichaId: null, ativo: true, regras: { RESFRIADO: { quantidade: 5, unidade: 'DIAS' } } }]);
  assert.equal(entradaDoPortal(data, 'nenhuma'), null);
  const plano = gerar(catalogo, entrada, '2026-10-28');
  assert.ok(plano.etapas.find(e => e.id === 'coccao').pcc);
});
