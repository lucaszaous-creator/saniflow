// infra/deploy/configurar-pagamento.sh → api/scripts/configurar-stripe.mjs
// contra uma Stripe falsa na camada HTTP: o SDK real monta e envia os pedidos,
// e um servidor local responde como a conta da Stripe, guardando o estado. Assim
// o teste confere o que vai pela rede (parâmetros, chave, quantas criações) e
// que rodar duas vezes não duplica nada.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { configurarStripe, conferirChave, lerEntrada, EVENTOS, PLANOS, lookupKey } from '../scripts/configurar-stripe.mjs';
import { STRIPE_API_VERSION, STRIPE_EVENTS } from '../src/stripe-billing.js';

const CHAVE_LIVE = 'rk_live_' + 'A1'.repeat(16);
const CHAVE_TESTE = 'sk_test_' + 'B2'.repeat(16);
const SENHA = 'x'.repeat(40);

// `a[b][0]=c&a[b][1]=d` → { a: { b: ['c', 'd'] } }, como a Stripe lê.
function lerFormulario(texto) {
  const raiz = {};
  for (const [chave, valor] of new URLSearchParams(texto)) {
    const partes = chave.replace(/\]/g, '').split('[');
    let alvo = raiz;
    partes.forEach((parte, i) => {
      if (i === partes.length - 1) { alvo[parte] = valor; return; }
      alvo[parte] ??= {};
      alvo = alvo[parte];
    });
  }
  const arrumar = (v) => {
    if (!v || typeof v !== 'object') return v;
    const chaves = Object.keys(v);
    if (chaves.length && chaves.every((k) => /^\d+$/.test(k))) return chaves.sort((a, b) => a - b).map((k) => arrumar(v[k]));
    return Object.fromEntries(chaves.map((k) => [k, arrumar(v[k])]));
  };
  return arrumar(raiz);
}

async function stripeFalsa(t, inicial = {}) {
  const conta = { products: [], prices: [], webhooks: [], portais: [], ...inicial };
  const pedidos = [];
  let n = 100;
  const novoId = (prefixo) => `${prefixo}_${++n}`;
  const lista = (data, url) => ({ object: 'list', data, has_more: false, url });
  const semSegredo = ({ secret, ...w }) => w;
  const servidor = createServer(async (req, res) => {
    let corpo = '';
    for await (const parte of req) corpo += parte;
    const url = new URL(req.url, 'http://stripe.test');
    const dados = lerFormulario(req.method === 'GET' ? url.search.slice(1) : corpo);
    pedidos.push({ metodo: req.method, caminho: url.pathname, dados, chave: req.headers.authorization, versao: req.headers['stripe-version'] });
    const responder = (status, objeto) => { res.writeHead(status, { 'content-type': 'application/json', 'request-id': 'req_teste' }); res.end(JSON.stringify(objeto)); };
    const [, , recurso, a, b] = url.pathname.split('/');
    const rota = `${req.method} ${recurso}${a && recurso !== 'billing_portal' ? '/:id' : ''}${recurso === 'billing_portal' ? '/' + a + (b ? '/:id' : '') : ''}`;
    switch (rota) {
      case 'GET products': return responder(200, lista(conta.products.filter((p) => dados.active !== 'true' || p.active), '/v1/products'));
      case 'POST products': { const p = { id: novoId('prod'), object: 'product', active: true, name: dados.name, metadata: dados.metadata ?? {} }; conta.products.push(p); return responder(200, p); }
      case 'GET prices': return responder(200, lista(conta.prices.filter((p) => (!dados.product || p.product === dados.product)
        && (!dados.lookup_keys || dados.lookup_keys.includes(p.lookup_key)) && (dados.active !== 'true' || p.active)), '/v1/prices'));
      case 'POST prices': {
        if (dados.transfer_lookup_key === 'true') for (const outro of conta.prices) if (outro.lookup_key === dados.lookup_key) outro.lookup_key = null;
        const p = { id: novoId('price'), object: 'price', active: true, product: dados.product, currency: dados.currency, unit_amount: Number(dados.unit_amount),
          recurring: { interval: dados.recurring.interval, interval_count: 1 }, lookup_key: dados.lookup_key ?? null, metadata: dados.metadata ?? {},
          currency_options: dados.currency_options };
        conta.prices.push(p); return responder(200, p);
      }
      case 'GET prices/:id': return responder(200, conta.prices.find((p) => p.id === a));
      case 'POST prices/:id': {
        const p = conta.prices.find((x) => x.id === a);
        if (dados.transfer_lookup_key === 'true') for (const outro of conta.prices) if (outro.lookup_key === dados.lookup_key) outro.lookup_key = null;
        Object.assign(p, { lookup_key: dados.lookup_key }); return responder(200, p);
      }
      case 'GET webhook_endpoints': return responder(200, lista(conta.webhooks.map(semSegredo), '/v1/webhook_endpoints'));
      case 'POST webhook_endpoints': {
        const w = { id: novoId('we'), object: 'webhook_endpoint', url: dados.url, enabled_events: dados.enabled_events, api_version: dados.api_version,
          description: dados.description, status: 'enabled', secret: `whsec_${'S'.repeat(20)}${n}` };
        conta.webhooks.push(w); return responder(200, w);
      }
      case 'POST webhook_endpoints/:id': { const w = conta.webhooks.find((x) => x.id === a); Object.assign(w, { enabled_events: dados.enabled_events, description: dados.description }); return responder(200, semSegredo(w)); }
      case 'DELETE webhook_endpoints/:id': conta.webhooks = conta.webhooks.filter((x) => x.id !== a); return responder(200, { id: a, object: 'webhook_endpoint', deleted: true });
      case 'GET billing_portal/configurations': return responder(200, lista(conta.portais, '/v1/billing_portal/configurations'));
      case 'POST billing_portal/configurations': { const c = { id: novoId('bpc'), object: 'billing_portal.configuration', active: true, ...dados }; conta.portais.push(c); return responder(200, c); }
      case 'POST billing_portal/configurations/:id': { const c = conta.portais.find((x) => x.id === b); Object.assign(c, dados); return responder(200, c); }
      default: return responder(404, { error: { type: 'invalid_request_error', message: `rota não simulada: ${rota}` } });
    }
  });
  await new Promise((pronto) => servidor.listen(0, '127.0.0.1', pronto));
  t.after(() => servidor.close());
  const porta = servidor.address().port;
  return { conta, pedidos, porta, stripeOptions: { host: '127.0.0.1', port: porta, protocol: 'http', maxNetworkRetries: 0 } };
}

const criacoes = (pedidos) => pedidos.filter((p) => p.metodo === 'POST' && !p.caminho.match(/\/(prices|webhook_endpoints|configurations)\/[a-z]+_\d+$/))
  .map((p) => p.caminho);

test('a lista de eventos do webhook é a mesma que a API trata', () => {
  assert.deepEqual(EVENTOS, [...STRIPE_EVENTS].sort());
  assert.ok(EVENTOS.includes('radar.early_fraud_warning.created'));
});

test('produção só com chave restrita rk_live_; teste só com --teste; nada vai à Stripe antes disso', async (t) => {
  assert.deepEqual(conferirChave(CHAVE_LIVE), { live: true });
  assert.deepEqual(conferirChave(CHAVE_TESTE, { teste: true }), { live: false });
  assert.deepEqual(conferirChave('rk_test_abc', { teste: true }), { live: false });
  assert.throws(() => conferirChave(CHAVE_TESTE), /Chave de teste sem --teste/);
  assert.throws(() => conferirChave(CHAVE_LIVE, { teste: true }), /--teste com chave de produção/);
  assert.throws(() => conferirChave('sk_live_' + 'C3'.repeat(16)), /chave restrita \(rk_live_/);
  assert.throws(() => conferirChave('pk_live_abc'), /Chave Stripe inválida/);
  const { pedidos, stripeOptions } = await stripeFalsa(t);
  await assert.rejects(configurarStripe({ chave: CHAVE_TESTE, dominio: 'bopra.com.br', senhaBilling: SENHA, stripeOptions }), /sem --teste/);
  await assert.rejects(configurarStripe({ chave: 'sk_live_' + 'C3'.repeat(16), dominio: 'bopra.com.br', senhaBilling: SENHA, stripeOptions }), /restrita/);
  assert.equal(pedidos.length, 0);
});

test('conta vazia: cria os três planos mensais em reais, o webhook da API e o portal, e devolve o pagamento.env', async (t) => {
  const { conta, pedidos, stripeOptions } = await stripeFalsa(t);
  const { variaveis, resumo } = await configurarStripe({ chave: CHAVE_LIVE, dominio: 'bopra.com.br', senhaBilling: SENHA, stripeOptions });
  assert.ok(pedidos.every((p) => p.chave === `Bearer ${CHAVE_LIVE}` && p.versao === STRIPE_API_VERSION));

  assert.deepEqual(conta.products.map((p) => [p.name, p.metadata.bopra_plano]), PLANOS.map((p) => [p.nome, p.id]));
  const mapa = JSON.parse(variaveis.STRIPE_PRICE_MAP);
  assert.deepEqual(Object.keys(mapa), ['essencial', 'profissional', 'rede']);
  for (const plano of PLANOS) {
    const preco = conta.prices.find((p) => p.id === mapa[plano.id]);
    assert.equal(preco.currency, 'brl');
    assert.equal(preco.unit_amount, { essencial: 9900, profissional: 24900, rede: 59900 }[plano.id]);
    assert.deepEqual(preco.recurring, { interval: 'month', interval_count: 1 });
    assert.equal(preco.lookup_key, lookupKey(plano.id));
    assert.equal(preco.product, conta.products.find((p) => p.metadata.bopra_plano === plano.id).id);
  }

  assert.equal(conta.webhooks.length, 1);
  const [webhook] = conta.webhooks;
  assert.equal(webhook.url, 'https://api.bopra.com.br/v1/stripe/webhook');
  assert.deepEqual([...webhook.enabled_events].sort(), EVENTOS);
  assert.equal(webhook.api_version, STRIPE_API_VERSION);

  assert.equal(conta.portais.length, 1);
  const { features, business_profile: perfil, default_return_url: volta } = conta.portais[0];
  assert.equal(volta, 'https://app.bopra.com.br/portal/');
  assert.equal(perfil.privacy_policy_url, 'https://bopra.com.br/privacidade.html');
  assert.equal(perfil.terms_of_service_url, 'https://bopra.com.br/termos.html');
  assert.deepEqual(features.subscription_cancel, { enabled: 'true', mode: 'at_period_end' });
  assert.equal(features.invoice_history.enabled, 'true');
  assert.equal(features.payment_method_update.enabled, 'true');
  assert.equal(features.subscription_update.enabled, 'true');
  assert.deepEqual(features.subscription_update.default_allowed_updates, ['price']);
  assert.deepEqual(features.subscription_update.products.map((p) => p.prices), PLANOS.map((p) => [mapa[p.id]]));

  assert.deepEqual(Object.keys(variaveis), ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'STRIPE_WEBHOOK_ENDPOINT_ID', 'STRIPE_WEBHOOK_API_VERSION',
    'STRIPE_PRICE_MAP', 'STRIPE_PORTAL_RETURN_URL', 'STRIPE_PORTAL_CONFIGURATION_ID', 'STRIPE_DATABASE_URL']);
  assert.equal(variaveis.STRIPE_WEBHOOK_SECRET, webhook.secret);
  assert.equal(variaveis.STRIPE_WEBHOOK_ENDPOINT_ID, webhook.id);
  assert.equal(variaveis.STRIPE_PORTAL_CONFIGURATION_ID, conta.portais[0].id);
  // O resumo vai para a tela: nenhum segredo nele.
  for (const segredo of [CHAVE_LIVE, webhook.secret, SENHA]) assert.ok(!resumo.includes(segredo));
  assert.match(resumo, /PRODUÇÃO/);
});

test('rodar de novo não duplica: acha planos e preços, mantém o webhook e o segredo e atualiza o portal', async (t) => {
  const falsa = await stripeFalsa(t);
  const primeira = await configurarStripe({ chave: CHAVE_LIVE, dominio: 'bopra.com.br', senhaBilling: SENHA, stripeOptions: falsa.stripeOptions });
  falsa.pedidos.length = 0;
  const segunda = await configurarStripe({ chave: CHAVE_LIVE, dominio: 'bopra.com.br', senhaBilling: SENHA, stripeOptions: falsa.stripeOptions,
    anterior: lerEntrada(`${CHAVE_LIVE}\nSTRIPE_WEBHOOK_ENDPOINT_ID=${primeira.variaveis.STRIPE_WEBHOOK_ENDPOINT_ID}\nSTRIPE_WEBHOOK_SECRET=${primeira.variaveis.STRIPE_WEBHOOK_SECRET}\n`).anterior });
  assert.deepEqual(criacoes(falsa.pedidos), [], 'nada criado na segunda vez');
  assert.ok(!falsa.pedidos.some((p) => p.metodo === 'DELETE'), 'nenhum webhook apagado');
  assert.deepEqual(segunda.variaveis, primeira.variaveis);
  assert.equal(falsa.conta.products.length, 3);
  assert.equal(falsa.conta.prices.length, 3);
  assert.equal(falsa.conta.webhooks.length, 1);
  assert.equal(falsa.conta.portais.length, 1);
  assert.match(segunda.resumo, /Webhook mantido/);
  assert.match(segunda.resumo, /Portal do cliente atualizado/);
});

test('conta com preços antigos sem lookup_key e webhook sem segredo conhecido: marca os preços e troca o webhook', async (t) => {
  const produtos = PLANOS.map((p, i) => ({ id: `prod_antigo${i}`, object: 'product', active: true, name: p.nome, metadata: { bopra_plano: p.id } }));
  const precos = PLANOS.map((p, i) => ({ id: `price_antigo${i}`, object: 'price', active: true, product: `prod_antigo${i}`, currency: 'brl', unit_amount: p.brl,
    recurring: { interval: 'month', interval_count: 1 }, lookup_key: null, metadata: {} }));
  // Um preço anual do Essencial não serve como mensal.
  precos.push({ id: 'price_anual', object: 'price', active: true, product: 'prod_antigo0', currency: 'brl', unit_amount: 9900, recurring: { interval: 'year', interval_count: 1 }, lookup_key: null, metadata: {} });
  const webhooks = [{ id: 'we_velho', object: 'webhook_endpoint', url: 'https://api.bopra.com.br/v1/stripe/webhook', enabled_events: ['invoice.paid'], api_version: STRIPE_API_VERSION, secret: 'whsec_desconhecido' },
    { id: 'we_outro', object: 'webhook_endpoint', url: 'https://outro.example/hook', enabled_events: ['*'], api_version: STRIPE_API_VERSION }];
  const falsa = await stripeFalsa(t, { products: produtos, prices: precos, webhooks });
  const { variaveis, resumo } = await configurarStripe({ chave: CHAVE_LIVE, dominio: 'bopra.com.br', senhaBilling: SENHA, stripeOptions: falsa.stripeOptions });
  assert.deepEqual(JSON.parse(variaveis.STRIPE_PRICE_MAP), { essencial: 'price_antigo0', profissional: 'price_antigo1', rede: 'price_antigo2' });
  assert.deepEqual(falsa.conta.prices.slice(0, 3).map((p) => p.lookup_key), PLANOS.map((p) => lookupKey(p.id)));
  assert.equal(falsa.conta.products.length, 3);
  assert.deepEqual(falsa.conta.webhooks.map((w) => w.id).filter((id) => id !== 'we_outro').length, 1);
  assert.ok(!falsa.conta.webhooks.some((w) => w.id === 'we_velho'), 'o endpoint sem segredo conhecido sai');
  assert.ok(falsa.conta.webhooks.some((w) => w.id === 'we_outro'), 'endpoint de outra URL fica');
  assert.match(resumo, /Webhook recriado/);
});

test('a linha de comando só usa o simulador com --teste, grava o pagamento.env na saída e não mostra segredo na tela', async (t) => {
  const falsa = await stripeFalsa(t);
  const script = fileURLToPath(new URL('../scripts/configurar-stripe.mjs', import.meta.url));
  const rodar = (args, entrada, env = {}) => new Promise((pronto) => {
    const filho = spawn(process.execPath, [script, ...args], { env: { PATH: process.env.PATH, DOMINIO: 'bopra.com.br', BILLING_DATABASE_PASSWORD: SENHA, ...env } });
    let saida = '', erro = '';
    filho.stdout.on('data', (d) => { saida += d; });
    filho.stderr.on('data', (d) => { erro += d; });
    filho.on('close', (codigo) => pronto({ codigo, saida, erro }));
    filho.stdin.end(entrada);
  });
  const base = { STRIPE_API_BASE: `http://127.0.0.1:${falsa.porta}` };
  const semModo = await rodar([], `${CHAVE_TESTE}\n`, base);
  assert.equal(semModo.codigo, 1);
  assert.match(semModo.erro, /só com --teste/);
  assert.ok(!semModo.erro.includes(CHAVE_TESTE));
  const ok = await rodar(['--teste'], `${CHAVE_TESTE}\n`, base);
  assert.equal(ok.codigo, 0, ok.erro);
  const env = Object.fromEntries(ok.saida.trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
  assert.equal(env.STRIPE_SECRET_KEY, CHAVE_TESTE);
  assert.match(env.STRIPE_WEBHOOK_SECRET, /^whsec_/);
  for (const segredo of [CHAVE_TESTE, env.STRIPE_WEBHOOK_SECRET, SENHA]) assert.ok(!ok.erro.includes(segredo), 'segredo no resumo');
  assert.match(ok.erro, /modo TESTE/);
  // Erro da Stripe com a chave na mensagem sai mascarado.
  const recusada = await rodar(['--teste'], 'rk_live_xyz\n', base);
  assert.equal(recusada.codigo, 1);
  assert.ok(!recusada.erro.includes('rk_live_xyz'));
});
