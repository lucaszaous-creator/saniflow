// Manual de Boas Práticas e POPs no portal (site/portal/boas-praticas.js, G3 da
// varredura de concorrentes). O gerador do portal e o do núcleo
// (ManualDeBoasPraticas.kt) leem os mesmos modelos e têm de chegar ao mesmo
// texto: os casos de core/src/test/resources/boas-praticas-casos.json valem
// para os dois lados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const raiz = new URL('../../', import.meta.url);
const ler = caminho => readFileSync(new URL(caminho, raiz), 'utf8');
const contexto = { window: {}, TextEncoder };
vm.runInNewContext(ler('site/portal/boas-praticas.js'), contexto);
const { gerar, entradaDoPortal, preencher, fnv1a } = contexto.window.BopraBoasPraticas;
const catalogo = JSON.parse(ler('site/portal/dados/boas-praticas.json'));
const casos = JSON.parse(ler('core/src/test/resources/boas-praticas-casos.json'));
const json = valor => JSON.parse(JSON.stringify(valor));

function resumo(r) {
  return {
    normaSp: r.normaSp,
    normas: r.normas.map(n => `${n.id} | ${n.rotulo} | ${n.situacao ?? ''}`),
    pendencias: r.pendencias.map(p => `${p.codigo} | ${p.tipo} | ${p.alvoTipo}:${p.alvoId ?? ''} | ${p.texto}`),
    documentos: r.documentos.map(d => ({ id: d.id, tipo: d.tipo, numero: String(d.numero), titulo: d.titulo, impressao: d.impressao,
      secoes: d.secoes.map(s => ({ id: s.id, titulo: s.titulo, numerada: s.numerada, paragrafos: s.paragrafos,
        tabela: s.tabela ? [s.tabela.colunas.join(' | '), ...s.tabela.linhas.map(l => l.join(' | ')), `vazio: ${s.tabela.vazio}`] : null,
        complementos: s.complementos.map(c => `${c.chave} | ${c.rotulo} | ${c.valor ?? ''}`) })) }))
  };
}

test('os casos compartilhados com o núcleo dão o mesmo manual e os mesmos POPs no portal', () => {
  assert.equal(casos.catalogo, catalogo.versao, 'os casos foram gerados com outra versão dos modelos');
  assert.equal(casos.casos.length, 4);
  for (const caso of casos.casos) assert.deepEqual(json(resumo(gerar(catalogo, caso.entrada, caso.data))), caso.esperado, caso.nome);
});

test('os modelos só usam campos que o gerador preenche e citam só normas descritas', () => {
  const conhecidos = new Set(['unidade', 'cnpj', 'endereco', 'segmento', 'responsavelLocal', 'rt', 'rtRegistro', 'consultoria', 'turnos', 'cvs5Fim', 'cvs3Inicio',
    'qtdFichas', 'alergenicos', 'limpezaReservatorio', 'laudoPragas', 'laudoAgua', 'planoAppcc', 'normasAplicaveis', ...Object.keys(catalogo.variaveis)]);
  const textos = [...catalogo.manual.secoes.flatMap(s => s.paragrafos), ...catalogo.pops.flatMap(p => catalogo.secoesDoPop.filter(s => s.id !== 'normas').flatMap(s => p[s.id])),
    ...Object.values(catalogo.variaveis).flatMap(o => o.map(x => x.texto))];
  for (const t of textos) for (const [, nome] of t.matchAll(/\{([A-Za-z0-9]+)\}/g)) assert.ok(conhecidos.has(nome), `campo desconhecido {${nome}} em: ${t.slice(0, 60)}`);
  const flags = new Set(['FEDERAL', 'SP', 'FORA_SP', 'SP_CAPITAL', 'FORA_DA_CAPITAL', 'CVS5', 'CVS3', 'CVS3_FUTURA']);
  for (const opcoes of Object.values(catalogo.variaveis)) for (const o of opcoes) for (const f of o.quando) assert.ok(flags.has(f), f);
  for (const s of catalogo.manual.secoes) if (s.bloco) assert.ok(catalogo.blocos[s.bloco], s.bloco);
  // Os 4 POPs da RDC 216/2004, item 4.11.4, com todas as seções preenchidas e os tipos aceitos em Documentos.
  assert.deepEqual(catalogo.pops.map(p => p.numero), [1, 2, 3, 4]);
  for (const p of catalogo.pops) for (const s of catalogo.secoesDoPop.filter(x => x.id !== 'normas')) assert.ok(p[s.id]?.length, `${p.id}: ${s.id}`);
  assert.equal(catalogo.manual.tipo, 'MANUAL_BOAS_PRATICAS');
  assert.ok(catalogo.pops.every(p => p.tipo === 'POP'));
});

test('as datas de São Paulo moram num lugar só e batem com o catálogo do APPCC', () => {
  const appcc = JSON.parse(ler('site/portal/dados/appcc.json'));
  assert.equal(catalogo.normas.CVS5.vigenteAte, appcc.normas.CVS5.vigenteAte);
  assert.equal(catalogo.normas.CVS3.vigenteDe, appcc.normas.CVS3.vigenteDe);
  const fim = new Date(`${catalogo.normas.CVS5.vigenteAte}T12:00:00Z`); fim.setUTCDate(fim.getUTCDate() + 1);
  assert.equal(fim.toISOString().slice(0, 10), catalogo.normas.CVS3.vigenteDe);
  // Nenhuma data escrita à mão no texto: as de SP vêm de {cvs5Fim} e {cvs3Inicio}.
  const textos = JSON.stringify([catalogo.manual, catalogo.pops, catalogo.variaveis]);
  assert.ok(!/31\/01\/2027|01\/02\/2027/.test(textos));
});

test('a impressão segue o cadastro, não a RT nem o texto dela', () => {
  const entrada = casos.casos[0].entrada;
  const base = gerar(catalogo, entrada, '2026-10-30');
  assert.deepEqual(json(base), json(gerar(catalogo, entrada, '2026-10-30')));
  const outra = gerar(catalogo, { ...entrada, responsavelTecnica: { nome: 'Outra', registro: 'CRN-1 1' }, complementos: {} }, '2026-10-30');
  assert.deepEqual(outra.documentos.map(d => d.impressao), base.documentos.map(d => d.impressao));
  assert.ok(outra.pendencias.some(p => p.codigo === 'COMPLEMENTO_VAZIO' && p.alvoId === 'MANUAL'));
  const semFreezer = gerar(catalogo, { ...entrada, equipamentos: entrada.equipamentos.filter(e => e.id !== 'e2') }, '2026-10-30');
  assert.notEqual(semFreezer.documentos[0].impressao, base.documentos[0].impressao);
  assert.equal(semFreezer.documentos.find(d => d.id === 'POP_PRAGAS').impressao, base.documentos.find(d => d.id === 'POP_PRAGAS').impressao);
});

test('utilidades: campos entre chaves e impressão', () => {
  assert.equal(preencher('até {cvs5Fim} e {x}', { cvs5Fim: '31/01/2027' }), 'até 31/01/2027 e {x}');
  assert.equal(fnv1a(''), '811c9dc5');
});

test('o snapshot do portal vira a entrada do gerador', () => {
  const data = {
    units: [{ id: 'u1', name: 'Cozinha Central', cnpj: '11222333000181', municipality: 'Campinas', stateCode: 'SP', segment: 'restaurante', localResponsible: 'Rita' }, { id: 'u2', name: 'Outra' }],
    fichas: [
      { id: 'f1', _recordId: 'f1', _unitId: 'u1', name: 'Arroz', archived: false, replaces: null, production: { storage: 'RESFRIADO', steps: [{ order: 2, description: 'Sirva quente', critical: true }, { order: 1, description: 'Cozinhe', critical: true }, { order: 3, description: 'Guarde', critical: false }] }, ingredients: [] },
      { id: 'f0', _recordId: 'f0', _unitId: 'u1', name: 'Arroz v1', archived: false, replaces: null, production: { steps: [] }, ingredients: [] },
      { id: 'f2', _recordId: 'f2', _unitId: 'u1', name: 'Arroz v2', archived: true, replaces: 'f0', production: { steps: [] }, ingredients: [] }
    ],
    insumos: [{ id: 'i1', _recordId: 'i1', _unitId: 'u1', name: 'Leite', allergens: ['LEITE'] }],
    equipment: [{ id: 'e1', unitId: 'u1', name: 'Câmara', minimum: 0, maximum: 5, shifts: ['MANHA'], active: true }],
    documents: [
      { _recordId: 'd1', _unitId: 'u1', name: 'Caixa', kind: 'LAUDO_LIMPEZA_CAIXA', documentVersion: 2, issued: '2026-09-01', review: '2027-03-01', validity: 'Vigente' },
      { _recordId: 'd0', _unitId: 'u1', name: 'Caixa antiga', kind: 'LAUDO_LIMPEZA_CAIXA', documentVersion: 1, issued: '2026-01-01', review: '2026-07-01', validity: 'Versão anterior' },
      { _recordId: 'd9', _unitId: 'u1', name: 'POP 1 · Higienização de instalações, equipamentos e móveis · Cozinha Central', kind: 'POP', documentVersion: 1, issued: '2026-09-01', review: '', validity: 'Vigente' },
      { _recordId: 'd8', _unitId: 'u2', name: 'De outra unidade', kind: 'LAUDO_AGUA', documentVersion: 1, issued: '2026-09-01', review: '', validity: 'Vigente' }
    ]
  };
  const fornecedores = [{ id: 'fo1', nome: 'Serra Azul', categorias: ['Laticínios'], documentos: [{ tipo: 'Licença', numero: '1', validade: '2027-01-01' }], ativo: true }];
  const entrada = json(entradaDoPortal(data, 'u1', { fornecedores, responsavelTecnica: { nome: 'Ana', registro: 'CRN-3 1' }, consultoria: 'Nutri+', complementos: { 'MANUAL.areas': 'Cozinha e estoque' } }));
  assert.deepEqual(entrada.unidade, { id: 'u1', nome: 'Cozinha Central', cnpj: '11222333000181', endereco: null, municipio: 'Campinas', uf: 'SP', segmento: 'restaurante', responsavelLocal: 'Rita' });
  assert.deepEqual(entrada.fichas.map(f => f.id), ['f1', 'f2'], 'versão substituída fica de fora');
  assert.deepEqual(entrada.fichas[0].passosCriticos, ['Cozinhe', 'Sirva quente']);
  assert.equal(entrada.fichas[1].ativa, false);
  assert.deepEqual(entrada.documentos.map(d => [d.id, d.substituido, d.venceEm]), [['d1', false, '2027-03-01'], ['d0', true, '2026-07-01']], 'o próprio POP e outra unidade ficam de fora');
  assert.deepEqual(entrada.fornecedores, [{ id: 'fo1', nome: 'Serra Azul', categorias: ['Laticínios'], ativo: true, documentos: [{ tipo: 'Licença', validade: '2027-01-01' }] }]);
  assert.equal(entradaDoPortal(data, 'nenhuma'), null);
  const r = gerar(catalogo, entrada, '2026-10-30');
  const agua = r.documentos[0].secoes.find(s => s.id === 'agua').paragrafos.join(' ');
  assert.match(agua, /«Caixa», emitido em 01\/09\/2026, válido até 01\/03\/2027/);
  assert.equal(r.documentos[0].secoes.find(s => s.id === 'edificacao').complementos[0].valor, 'Cozinha e estoque');
});
