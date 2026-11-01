import test from 'node:test';
import assert from 'node:assert/strict';
import { arquivosParaNovaTentativa } from './e2e-queda-do-jev.mjs';

const resultado = (file, status, code) => ({ file, status, attempts: [{ status, ...(code ? { error: { code } } : {}) }] });
const relatorio = (...results) => ({ run: { errors: [], results } });

test('só queda do Jev: tenta de novo os arquivos atingidos, sem repetir nem o setup', () => {
  const r = relatorio(
    resultado('tests/seo.e2e.ts', 'failed', 'MODEL_PROVIDER_FAILED'),
    resultado('tests/seo.e2e.ts', 'failed', 'MODEL_PROVIDER_FAILED'),
    resultado('tests/portal.setup.e2e.ts', 'failed', 'MODEL_PROVIDER_FAILED'),
    resultado('tests/landing.e2e.ts', 'passed'),
  );
  assert.deepEqual(arquivosParaNovaTentativa(r), ['tests/seo.e2e.ts']);
});

test('qualquer reprovação de verdade deixa a fatia vermelha, sem nova tentativa', () => {
  assert.deepEqual(arquivosParaNovaTentativa(relatorio(
    resultado('tests/seo.e2e.ts', 'failed', 'MODEL_PROVIDER_FAILED'),
    resultado('tests/portal.e2e.ts', 'failed', 'ASSERTION_FAILED'),
  )), []);
  assert.deepEqual(arquivosParaNovaTentativa(relatorio(resultado('tests/x.e2e.ts', 'failed', 'ASSERTION_INCONCLUSIVE'))), []);
  assert.deepEqual(arquivosParaNovaTentativa(relatorio(resultado('tests/x.e2e.ts', 'timed-out'))), []);
});

test('sem falha, sem relatório ou com erro da rodada: nada a tentar de novo', () => {
  assert.deepEqual(arquivosParaNovaTentativa(relatorio(resultado('tests/x.e2e.ts', 'passed'))), []);
  assert.deepEqual(arquivosParaNovaTentativa(null), []);
  assert.deepEqual(arquivosParaNovaTentativa({ run: { errors: [{ code: 'APP_START_FAILED' }], results: [] } }), []);
});

test('grupo em série com membro derrubado pelo Jev conta pelo arquivo do grupo', () => {
  const r = { run: { errors: [], results: [], serialGroups: [{ file: 'tests/validacao-rodada.e2e.ts', status: 'failed',
    attempts: [{ members: [{ status: 'passed' }, { status: 'failed', error: { code: 'MODEL_PROVIDER_FAILED' } }] }] }] } };
  assert.deepEqual(arquivosParaNovaTentativa(r), ['tests/validacao-rodada.e2e.ts']);
});
