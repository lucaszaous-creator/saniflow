import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderizar } from '../src/notificacoes/modelos.js';
import { iniciarAlertas, diaLocal, semanaAnterior } from '../src/notificacoes/alertas.js';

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

const resumoDaSemana = {
  de: '2026-10-19', ate: '2026-10-25', visitas: { encerradas: 3, media: 82 }, naoConformidades: { abertas: 2, concluidas: 1, atrasadas: 1 },
  temperaturas: { leituras: 40, foraDaFaixa: 2, semAcao: 1 }, descartes: 1,
  atencao: [{ unidade: 'Cozinha <Norte>', motivos: ['1 não conformidade atrasada', '1 leitura fora da faixa sem ação'] }],
};

test('resumo semanal: período, números, onde agir primeiro e link de preferências', () => {
  const email = renderizar({ tipo: 'resumo_semanal', email: 'rt@x.com', organizacao: 'Consultoria Sul', resumo: resumoDaSemana,
    url: 'https://app.x.com/portal/#dashboard', preferencias: 'https://app.x.com/portal/#settings' });
  assert.equal(email.assunto, 'Semana 19/10 a 25/10 em Consultoria Sul: 1 unidade pede atenção');
  assert.match(email.texto, /Visitas encerradas: 3 · nota média 82%/);
  assert.match(email.texto, /Cozinha <Norte>: 1 não conformidade atrasada; 1 leitura fora da faixa sem ação/);
  assert.match(email.texto, /escolher o que recebe: https:\/\/app\.x\.com\/portal\/#settings/);
  assert.match(email.html, /Cozinha &lt;Norte&gt;/);
  assert.match(email.html, /href="https:\/\/app\.x\.com\/portal\/#settings"/);
});

test('resumo semanal sem pendência diz isso em vez de listar unidades', () => {
  const email = renderizar({ tipo: 'resumo_semanal', email: 'rt@x.com', organizacao: 'Consultoria Sul', resumo: { ...resumoDaSemana, atencao: [] }, url: 'https://app.x.com/portal/#dashboard' });
  assert.match(email.assunto, /nenhuma unidade com pendência/);
  assert.match(email.html, /Nenhuma unidade terminou a semana com pendência aberta/);
  assert.doesNotMatch(email.texto, /escolher o que recebe/);
});

test('resumo semanal sai na segunda depois das 7h, com a semana anterior', async () => {
  const pedidas = []; const fila = [];
  const cliente = { query: async (sql, params) => {
    if (sql.includes('claim_weekly_digest')) { pedidas.push(params[0]); return { rows: [{ organizacao: 'Consultoria Sul', resumo: resumoDaSemana, destinatarios: ['rt@x.com'] }] }; }
    return { rows: [] };
  }, release() {} };
  const rodar = async (instante) => {
    const alertas = iniciarAlertas({ pool: { connect: async () => cliente }, mailer: { enqueueWith: async (_c, m) => fila.push(m), drain: async () => {} },
      portalUrl: 'https://app.x.com/portal/', intervaloMs: 3_600_000, relogio: () => new Date(instante) });
    await alertas.ciclo(); await alertas.parar();
  };
  await rodar('2026-10-26T09:00:00Z'); // segunda, 6h em Brasília
  await rodar('2026-10-27T12:00:00Z'); // terça
  assert.equal(fila.length, 0);
  await rodar('2026-10-26T12:00:00Z'); // segunda, 9h em Brasília
  assert.deepEqual(pedidas, ['2026-10-19']);
  assert.deepEqual(fila.map((m) => [m.tipo, m.email, m.url, m.preferencias]), [['resumo_semanal', 'rt@x.com', 'https://app.x.com/portal/#dashboard', 'https://app.x.com/portal/#settings']]);
  assert.equal(semanaAnterior('2026-11-02'), '2026-10-26');
});
