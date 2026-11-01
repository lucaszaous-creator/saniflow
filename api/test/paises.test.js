import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PAISES, CODIGOS_DE_PAIS, SERVICOS_DO_BRASIL, regiaoDaConta, temServico } from '../src/paises.js';

test('atende o Brasil e os países hispânicos da América Latina, cada um com idioma ativo', () => {
  assert.equal(PAISES.BR.idioma, 'pt-BR');
  assert.deepEqual(CODIGOS_DE_PAIS.filter((c) => PAISES[c].idioma === 'es').sort(),
    ['AR', 'BO', 'CL', 'CO', 'CR', 'CU', 'DO', 'EC', 'GT', 'HN', 'MX', 'NI', 'PA', 'PE', 'PY', 'SV', 'UY', 'VE']);
  for (const p of Object.values(PAISES)) {
    assert.ok(p.fusos.length > 0, p.codigo);
    for (const fuso of p.fusos) assert.doesNotThrow(() => new Intl.DateTimeFormat('en', { timeZone: fuso }), fuso);
    assert.match(p.moeda, /^[A-Z]{3}$/);
  }
});

test('a lista do banco é a mesma do catálogo', async () => {
  const sql = await readFile(new URL('../../infra/postgres/migrations/20261101000000_pais_e_idioma.sql', import.meta.url), 'utf8');
  const lista = sql.match(/country_code in \(([^)]*)\)/)[1].match(/'([A-Z]{2})'/g).map((c) => c.slice(1, 3));
  assert.deepEqual(lista.sort(), [...CODIGOS_DE_PAIS].sort());
});

test('os serviços do Brasil só existem no Brasil; o resto vale para todos', () => {
  for (const s of SERVICOS_DO_BRASIL) {
    assert.ok(temServico(regiaoDaConta({ pais: 'BR' }), s));
    assert.ok(!temServico(regiaoDaConta({ pais: 'MX' }), s));
  }
  assert.ok(temServico(regiaoDaConta({ pais: 'CL' }), 'temperatures'));
});

test('o idioma da pessoa vence o da empresa, e trocar o idioma não muda o país', () => {
  assert.equal(regiaoDaConta({ pais: 'CL' }).idioma, 'es');
  assert.equal(regiaoDaConta({ pais: 'CL', idiomaDaEmpresa: 'pt-BR' }).idioma, 'pt-BR');
  const r = regiaoDaConta({ pais: 'CL', idiomaDaEmpresa: 'es', idiomaDaPessoa: 'pt-BR' });
  assert.equal(r.idioma, 'pt-BR'); assert.equal(r.pais, 'CL'); assert.ok(!r.servicos.includes('legislacao'));
  assert.equal(regiaoDaConta({ pais: 'BR', idiomaDaPessoa: 'fr' }).idioma, 'pt-BR');
  // Banco sem a migração: nada vem, e a conta segue no Brasil, em português.
  assert.deepEqual([regiaoDaConta({}).pais, regiaoDaConta({}).idioma], ['BR', 'pt-BR']);
});
