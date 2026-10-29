import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Conteúdo dos treinamentos (docs/plano-ondas-1-4.md, item 12). Um arquivo só,
// site/portal/dados/treinamentos.json, serve o portal (fetch) e o app Android
// (asset). O gabarito, a nota mínima e a validade também estão na migration,
// porque é o banco que corrige: os dois precisam ser iguais.
const raiz = new URL('../../', import.meta.url);
const ler = async caminho => readFile(new URL(caminho, raiz), 'utf8');
const conteudo = JSON.parse(await ler('site/portal/dados/treinamentos.json'));
const legislacao = JSON.parse(await ler('site/portal/dados/legislacao.json'));
const migration = await ler('infra/supabase/migrations/20261030050000_treinamentos.sql');
const texto = valor => typeof valor === 'string' && valor.trim().length > 0;
const ID = /^[a-z0-9-]{3,60}$/;

test('cada curso tem lições, questionário e regra de aprovação', () => {
  assert.equal(conteudo.versao, 1);
  assert.match(conteudo.conferidaEm, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(texto(conteudo.aviso) && texto(conteudo.requisitoLegal.texto));
  assert.ok(conteudo.cursos.length >= 6);
  const ids = new Set(), perguntas = new Set();
  for (const c of conteudo.cursos) {
    const onde = `curso ${c.id}`;
    assert.match(c.id, ID, onde); assert.ok(!ids.has(c.id), `${onde}: repetido`); ids.add(c.id);
    assert.ok(Number.isInteger(c.versao) && c.versao >= 1, `${onde}: versão`);
    for (const campo of ['titulo', 'resumo']) assert.ok(texto(c[campo]), `${onde}: ${campo}`);
    assert.ok(Number.isInteger(c.duracaoMinutos) && c.duracaoMinutos > 0 && c.duracaoMinutos <= 30, `${onde}: curso curto`);
    assert.ok(Number.isInteger(c.notaMinima) && c.notaMinima >= 50 && c.notaMinima <= 100, `${onde}: nota mínima`);
    assert.ok(Number.isInteger(c.validadeMeses) && c.validadeMeses >= 1 && c.validadeMeses <= 60, `${onde}: validade`);
    assert.ok(c.licoes.length >= 2, `${onde}: lições`);
    for (const l of c.licoes) {
      assert.match(l.id, ID, `${onde}: lição`); assert.ok(texto(l.titulo), `${onde}: título da lição`);
      assert.ok(l.conteudo.length > 0 && l.conteudo.every(texto), `${onde}/${l.id}: conteúdo`);
    }
    const q = c.questionario.perguntas;
    assert.ok(q.length >= 3 && q.length <= 50, `${onde}: perguntas`);
    for (const p of q) {
      assert.match(p.id, /^[a-z0-9-]{1,40}$/, `${onde}: id da pergunta`);
      assert.ok(!perguntas.has(p.id), `${onde}: pergunta ${p.id} repetida`); perguntas.add(p.id);
      assert.ok(texto(p.enunciado) && texto(p.explicacao), `${onde}/${p.id}: texto`);
      assert.ok(p.alternativas.length >= 2 && p.alternativas.length <= 10 && p.alternativas.every(texto), `${onde}/${p.id}: alternativas`);
      assert.equal(new Set(p.alternativas).size, p.alternativas.length, `${onde}/${p.id}: alternativa repetida`);
      assert.ok(Number.isInteger(p.correta) && p.correta >= 0 && p.correta < p.alternativas.length, `${onde}/${p.id}: correta`);
    }
    assert.ok(Array.isArray(c.conferir) && c.conferir.every(texto), `${onde}: conferir`);
  }
});

test('cada curso cita normas do catálogo de legislação', () => {
  const normas = new Map(legislacao.normas.map(n => [n.id, n]));
  for (const ref of [...conteudo.requisitoLegal.normas, ...conteudo.cursos.flatMap(c => c.normas)]) {
    assert.ok(normas.has(ref.id), `norma ${ref.id} não está em legislacao.json`);
    assert.ok(texto(ref.referencia), `${ref.id}: referência`);
    assert.notEqual(normas.get(ref.id).situacao, 'revogada', `${ref.id}: norma revogada`);
  }
  for (const c of conteudo.cursos) assert.ok(c.normas.some(n => n.id === 'rdc-216-2004' || n.id === 'rdc-727-2022'), `${c.id}: sem norma federal`);
});

test('São Paulo: CVS 3/2026 só a partir de 01/02/2027; até lá vale a CVS 5/2013', () => {
  // A CVS 9/2026 adiou a vigência. Todo trecho que a equipe lê e cita a CVS 3/2026 traz a data.
  const lidos = [conteudo.requisitoLegal.texto, ...conteudo.cursos.flatMap(c => [...c.licoes.flatMap(l => l.conteudo), ...c.questionario.perguntas.map(p => p.explicacao)])];
  for (const trecho of lidos.filter(t => /CVS 3\/2026/.test(t))) assert.match(trecho, /01\/02\/2027/, `sem data: ${trecho}`);
  assert.doesNotMatch(JSON.stringify(conteudo), /04\/10\/2026|substituiu a CVS 5/);
  assert.match(conteudo.requisitoLegal.texto, /até 31\/01\/2027 vale a Portaria CVS 5\/2013/);
});

test('o gabarito do banco é o mesmo do arquivo', () => {
  const bloco = migration.match(/\$catalogo\$([\s\S]*?)\$catalogo\$/);
  assert.ok(bloco, 'migration sem o bloco $catalogo$');
  const doBanco = JSON.parse(bloco[1]);
  const doArquivo = conteudo.cursos.map(c => ({ id: c.id, versao: c.versao, titulo: c.titulo, duracaoMinutos: c.duracaoMinutos,
    notaMinima: c.notaMinima, validadeMeses: c.validadeMeses, gabarito: Object.fromEntries(c.questionario.perguntas.map(q => [q.id, q.correta])) }));
  // O banco guarda todas as versões já publicadas; cada versão do arquivo tem de estar lá, igual.
  for (const c of doArquivo) assert.deepEqual(doBanco.find(b => b.id === c.id && b.versao === c.versao), c, `${c.id} v${c.versao} diferente na migration`);
});

test('portal e app leem o mesmo arquivo', async () => {
  assert.match(await ler('site/portal/treinamentos.js'), /dados\/treinamentos\.json/);
  assert.match(await ler('android/app/src/main/kotlin/br/com/saniflow/dados/Treinamentos.kt'), /"treinamentos\.json"/);
});
