import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';

// Biblioteca de legislação (docs/plano-ondas-1-4.md, item 8). Um arquivo só,
// site/portal/dados/legislacao.json, serve o portal (fetch) e o app Android
// (a pasta entra como asset no build). Estes testes seguram o formato que as
// duas telas leem e as regras de conteúdo: fonte oficial em https, data da
// conferência e nada de módulo do Bopra que não existe.
const raiz = new URL('../../', import.meta.url);
const ler = async caminho => readFile(new URL(caminho, raiz), 'utf8');
const catalogo = JSON.parse(await ler('site/portal/dados/legislacao.json'));

const ESFERAS = new Set(['federal', 'estadual', 'municipal']);
const SITUACOES = new Set(['vigente', 'aguardando-vigencia', 'revogada']);
const MUDANCAS = new Set(['entra-em-vigor', 'deixa-de-valer']);
// Só módulos que existem hoje no portal e no app. Fornecedores, treinamentos e
// APPCC entram aqui quando os itens 7, 12 e 16 do plano forem entregues.
const MODULOS = new Set(['temperaturas', 'validades', 'documentos', 'visitas', 'fichas']);
// Domínios oficiais. Os dois *.datalegis.net são o AnvisaLegis, sistema de
// legislação da própria Anvisa, e os anexos que ele publica.
const OFICIAIS = [/(^|\.)gov\.br$/, /^anvisalegis\.datalegis\.net$/, /^anexosportal\.datalegis\.net$/];
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const texto = valor => typeof valor === 'string' && valor.trim().length > 0;
const dataValida = valor => DATA.test(valor) && !Number.isNaN(Date.parse(`${valor}T12:00:00Z`));

test('o catálogo tem versão, data de conferência, aviso e temas', () => {
  assert.equal(catalogo.versao, 1);
  assert.ok(dataValida(catalogo.conferidaEm));
  assert.ok(texto(catalogo.aviso));
  assert.ok(catalogo.temas.length >= 5);
  for (const tema of catalogo.temas) { assert.match(tema.id, /^[a-z-]+$/); assert.ok(texto(tema.nome)); }
  assert.equal(new Set(catalogo.temas.map(t => t.id)).size, catalogo.temas.length, 'tema repetido');
});

test('cada norma tem os campos que as telas leem', () => {
  const temas = new Set(catalogo.temas.map(t => t.id));
  const ids = new Set();
  assert.ok(catalogo.normas.length >= 15);
  for (const n of catalogo.normas) {
    const onde = `norma ${n.id}`;
    assert.match(n.id, /^[a-z0-9-]+$/, onde);
    assert.ok(!ids.has(n.id), `${onde}: id repetido`); ids.add(n.id);
    for (const campo of ['sigla', 'titulo', 'orgao', 'resumo', 'paraQuem']) assert.ok(texto(n[campo]), `${onde}: ${campo}`);
    assert.ok(ESFERAS.has(n.esfera), `${onde}: esfera`);
    if (n.esfera !== 'federal') assert.match(n.uf ?? '', /^[A-Z]{2}$/, `${onde}: uf`);
    if (n.esfera === 'municipal') assert.ok(texto(n.municipio), `${onde}: município`);
    assert.ok(SITUACOES.has(n.situacao), `${onde}: situação`);
    assert.ok(Array.isArray(n.temas) && n.temas.length > 0, `${onde}: temas`);
    for (const tema of n.temas) assert.ok(temas.has(tema), `${onde}: tema ${tema}`);
    assert.ok(Array.isArray(n.alteradaPor), `${onde}: alteradaPor`);
    assert.ok(Array.isArray(n.pontosChave) && n.pontosChave.length > 0, `${onde}: pontosChave`);
    for (const p of n.pontosChave) {
      assert.ok(texto(p.texto), `${onde}: ponto sem texto`);
      assert.ok(p.referencia === null || texto(p.referencia), `${onde}: referência`);
    }
    for (const m of n.modulos) assert.ok(MODULOS.has(m), `${onde}: módulo ${m} não existe no Bopra`);
    assert.equal(n.conferidaEm, catalogo.conferidaEm, `${onde}: conferidaEm`);
    assert.ok(n.vigenciaDesde === null || dataValida(n.vigenciaDesde), `${onde}: vigenciaDesde`);
    assert.ok(n.conferir === null || texto(n.conferir), `${onde}: conferir`);
    assert.ok(n.observacao === null || texto(n.observacao), `${onde}: observação`);
  }
});

test('toda norma aponta para fonte oficial em https', () => {
  for (const n of catalogo.normas) {
    assert.ok(n.fontes.length > 0, `${n.id}: sem fonte`);
    for (const fonte of n.fontes) {
      assert.ok(texto(fonte.rotulo), `${n.id}: fonte sem rótulo`);
      const url = new URL(fonte.url);
      assert.equal(url.protocol, 'https:', `${n.id}: ${fonte.url}`);
      assert.ok(OFICIAIS.some(dominio => dominio.test(url.hostname)), `${n.id}: domínio não oficial ${url.hostname}`);
    }
  }
});

test('situação, mudança programada e revogação são coerentes', () => {
  for (const n of catalogo.normas) {
    if (n.situacao === 'revogada') {
      assert.ok(texto(n.revogadaPor), `${n.id}: revogada sem revogadaPor`);
      assert.deepEqual(n.modulos, [], `${n.id}: norma revogada não liga módulo`);
    } else assert.equal(n.revogadaPor, null, `${n.id}: revogadaPor numa norma não revogada`);
    if (n.situacao === 'aguardando-vigencia') {
      assert.ok(dataValida(n.vigenciaDesde), `${n.id}: aguardando sem data`);
      assert.equal(n.mudanca?.tipo, 'entra-em-vigor', `${n.id}: aguardando sem mudança`);
      assert.equal(n.mudanca.data, n.vigenciaDesde, `${n.id}: datas diferentes`);
    }
    if (n.mudanca !== null) {
      assert.ok(MUDANCAS.has(n.mudanca.tipo), `${n.id}: tipo de mudança`);
      assert.ok(dataValida(n.mudanca.data), `${n.id}: data da mudança`);
      assert.ok(texto(n.mudanca.texto), `${n.id}: texto da mudança`);
    }
  }
});

test('São Paulo: CVS 3/2026 entra e CVS 5/2013 sai no mesmo dia, 01/02/2027', () => {
  const por = Object.fromEntries(catalogo.normas.map(n => [n.id, n]));
  const nova = por['portaria-cvs-3-2026-sp'], antiga = por['portaria-cvs-5-2013-sp'];
  assert.equal(nova.situacao, 'aguardando-vigencia');
  assert.deepEqual([nova.mudanca.tipo, nova.mudanca.data], ['entra-em-vigor', '2027-02-01']);
  assert.equal(antiga.situacao, 'vigente');
  assert.deepEqual([antiga.mudanca.tipo, antiga.mudanca.data], ['deixa-de-valer', '2027-02-01']);
  assert.equal(por['resolucao-cd-fnde-6-2020'].situacao, 'revogada');
  assert.equal(por['resolucao-cd-fnde-6-2020'].revogadaPor, 'Resolução CD/FNDE 4/2026');
});

test('portal e app leem o mesmo arquivo', async () => {
  // A pasta inteira vira asset do APK: só conteúdo JSON compartilhado mora nela.
  const arquivos = await readdir(new URL('site/portal/dados/', raiz));
  assert.ok(arquivos.includes('legislacao.json'));
  for (const nome of arquivos) assert.match(nome, /^[a-z0-9-]+\.json$/, `site/portal/dados/${nome} iria para o APK`);
  assert.match(await ler('android/app/build.gradle.kts'), /assets\.srcDir\("\$projectDir\/\.\.\/\.\.\/site\/portal\/dados"\)/);
  assert.match(await ler('site/portal/legislacao.js'), /dados\/legislacao\.json/);
  assert.match(await ler('android/app/src/main/kotlin/br/com/saniflow/dados/Legislacao.kt'), /"legislacao\.json"/);
});
