import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderizar } from '../src/notificacoes/modelos.js';
import { iniciarAlertas, diaLocal } from '../src/notificacoes/alertas.js';

test('recuperação de senha mantém o formato antigo da fila (sem tipo)', () => {
  const email = renderizar({ email: 'a@b.com', url: 'https://app.x.com/portal/#recovery_token=abc' });
  assert.equal(email.assunto, 'Redefina sua senha Bopra');
  assert.match(email.texto, /recovery_token=abc/);
  assert.match(email.html, /href="https:\/\/app\.x\.com\/portal\/#recovery_token=abc"/);
});

test('boas-vindas traz organização, e-mail de acesso e link do portal', () => {
  const email = renderizar({ tipo: 'boas_vindas', email: 'ana@x.com', nome: 'Ana', organizacao: 'Cozinha Sul', perfil: 'Nutricionista', url: 'https://app.x.com/portal/' });
  assert.match(email.assunto, /Cozinha Sul/);
  assert.match(email.texto, /ana@x\.com/);
  assert.match(email.html, /Entrar no Bopra/);
});

test('alerta de temperatura mostra leitura, faixa e unidade, com HTML escapado', () => {
  const email = renderizar({ tipo: 'alerta_temperatura', email: 'rt@x.com', unidade: 'Hospital <Sul>', equipamento: 'Geladeira 2',
    leitura: 7.8, minimo: 0, maximo: 5, em: '2026-10-28T12:00:00Z', autor: 'Júlia', url: 'https://app.x.com/portal/#temperatures' });
  assert.match(email.assunto, /Geladeira 2 a 7,8 °C/);
  assert.match(email.texto, /fora da faixa 0 °C a 5 °C/);
  assert.match(email.html, /Hospital &lt;Sul&gt;/);
  assert.doesNotMatch(email.html, /Hospital <Sul>/);
});

test('resumo de validades separa vencidos dos que vencem', () => {
  const email = renderizar({ tipo: 'resumo_validades', email: 'rt@x.com', dia: '2026-10-28', url: 'https://app.x.com/portal/#lots',
    lotes: [{ produto: 'Molho', codigo: 'L-1', unidade: 'Centro', vence: '2026-10-27' }, { produto: 'Arroz', codigo: 'L-2', unidade: 'Centro', vence: '2026-10-29' }] });
  assert.match(email.assunto, /2 lotes pedem atenção/);
  assert.match(email.texto, /Molho \(L-1, Centro\): vencido em 27\/10\/2026/);
  assert.match(email.texto, /Arroz \(L-2, Centro\): vence 29\/10\/2026/);
});

test('tipo desconhecido não vira e-mail', () => {
  assert.throws(() => renderizar({ tipo: 'qualquer', email: 'a@b.com' }), /desconhecido/);
});

test('alertas: cada destinatário recebe a mensagem na mesma transação da marcação', async () => {
  const consultas = []; const fila = [];
  const cliente = { query: async (sql, params) => {
    consultas.push(sql.trim().split(/\s+/).slice(0, 4).join(' '));
    if (sql.includes('claim_temperature_alerts')) return { rows: [{ unidade: 'Centro', equipamento: 'Câmara', leitura: '9.5', minimo: '0', maximo: '5', em: new Date('2026-10-28T10:00:00Z'), autor: 'Ana', destinatarios: ['rt@x.com', 'nutri@x.com'] }] };
    if (sql.includes('claim_daily_expiry_digest')) { assert.equal(params[0], '2026-10-28'); return { rows: [{ lotes: [{ produto: 'Molho', codigo: 'L-1', unidade: 'Centro', vence: '2026-10-28' }], destinatarios: ['rt@x.com'] }] }; }
    return { rows: [] };
  }, release() {} };
  const pool = { connect: async () => cliente };
  const mailer = { enqueueWith: async (c, m) => { assert.equal(c, cliente); fila.push(m); }, drain: async () => {} };
  const alertas = iniciarAlertas({ pool, mailer, portalUrl: 'https://app.x.com/portal/', intervaloMs: 3_600_000, relogio: () => new Date('2026-10-28T12:00:00Z') });
  await alertas.ciclo(); await alertas.parar();
  assert.deepEqual(fila.map((m) => [m.tipo, m.email]), [['alerta_temperatura', 'rt@x.com'], ['alerta_temperatura', 'nutri@x.com'], ['resumo_validades', 'rt@x.com']]);
  assert.equal(fila[0].leitura, 9.5);
  assert.equal(fila[0].url, 'https://app.x.com/portal/#temperatures');
  assert.ok(consultas.filter((c) => c === 'commit').length >= 2);
});

test('resumo de validades espera as 7h de Brasília', async () => {
  const fila = [];
  const cliente = { query: async (sql) => (sql.includes('claim_daily_expiry_digest') ? { rows: [{ lotes: [], destinatarios: ['rt@x.com'] }] } : { rows: [] }), release() {} };
  const alertas = iniciarAlertas({ pool: { connect: async () => cliente }, mailer: { enqueueWith: async (_c, m) => fila.push(m), drain: async () => {} },
    portalUrl: 'https://app.x.com/portal/', intervaloMs: 3_600_000, relogio: () => new Date('2026-10-28T08:00:00Z') });
  await alertas.ciclo(); await alertas.parar();
  assert.equal(fila.length, 0);
  assert.equal(diaLocal(new Date('2026-10-28T02:00:00Z')), '2026-10-27');
});
