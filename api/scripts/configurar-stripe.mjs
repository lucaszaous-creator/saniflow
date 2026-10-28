// Configura a Stripe a partir da chave secreta: produtos e preços dos planos,
// webhook apontado para a API e portal do cliente. Idempotente: reaproveita o
// que já existe (procura por metadata bopra_plano / URL do webhook).
// A chave chega pela entrada padrão, nunca por argumento ou log.
//   echo sk_live_... | DOMINIO=seudominio.com.br BILLING_DATABASE_PASSWORD=... node scripts/configurar-stripe.mjs
// Saída (stdout): linhas VAR=valor para o arquivo pagamento.env.
import Stripe from 'stripe';
import { STRIPE_API_VERSION } from '../src/stripe-billing.js';

// Mesmo catálogo de site/index.html e docs/planos-e-precos.md.
export const PLANOS = [
  { id: 'essencial', nome: 'Bopra Essencial', brl: 9900, usd: 1900, unidades: 1, membros: 3 },
  { id: 'profissional', nome: 'Bopra Profissional', brl: 24900, usd: 4900, unidades: 5, membros: 15 },
  { id: 'rede', nome: 'Bopra Rede', brl: 59900, usd: 11900, unidades: 20, membros: 50 },
];
export const EVENTOS = ['checkout.session.completed', 'checkout.session.async_payment_succeeded',
  'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted',
  'invoice.paid', 'invoice.payment_failed', 'charge.refunded', 'charge.dispute.created'];

const listar = async (lista) => { const itens = []; for await (const item of lista) itens.push(item); return itens; };

export async function configurarStripe({ chave, dominio, senhaBilling, stripeOptions = {}, segredoWebhookTeste }) {
  if (!/^[sr]k_(test|live)_[A-Za-z0-9]+$/.test(chave || '')) throw new Error('Chave secreta Stripe inválida (sk_live_... ou sk_test_...).');
  if (!/^[a-z0-9.-]+\.[a-z0-9-]+$/.test(dominio || '')) throw new Error('Informe DOMINIO.');
  if (!senhaBilling || senhaBilling.length < 32) throw new Error('Informe BILLING_DATABASE_PASSWORD.');
  const stripe = new Stripe(chave, { apiVersion: STRIPE_API_VERSION, maxNetworkRetries: 2, ...stripeOptions });
  const portal = `https://app.${dominio}/portal/`;
  const webhookUrl = `https://api.${dominio}/v1/stripe/webhook`;

  const produtos = await listar(stripe.products.list({ limit: 100, active: true }));
  const precos = {};
  for (const plano of PLANOS) {
    let produto = produtos.find((p) => p.metadata?.bopra_plano === plano.id);
    if (!produto) produto = await stripe.products.create({ name: plano.nome,
      description: `Até ${plano.unidades} ${plano.unidades === 1 ? 'unidade' : 'unidades'} e ${plano.membros} membros ativos.`,
      metadata: { bopra_plano: plano.id } });
    const existentes = await listar(stripe.prices.list({ product: produto.id, active: true, limit: 100 }));
    let preco = existentes.find((p) => p.currency === 'brl' && p.unit_amount === plano.brl && p.recurring?.interval === 'month');
    if (!preco) preco = await stripe.prices.create({ product: produto.id, currency: 'brl', unit_amount: plano.brl,
      recurring: { interval: 'month' }, currency_options: { usd: { unit_amount: plano.usd } },
      metadata: { bopra_plano: plano.id } });
    precos[plano.id] = preco.id;
  }

  const webhooks = await listar(stripe.webhookEndpoints.list({ limit: 100 }));
  let segredoWebhook = '';
  const antigo = webhooks.find((w) => w.url === webhookUrl);
  // O segredo só é devolvido na criação: um endpoint antigo é trocado por um novo.
  if (antigo) await stripe.webhookEndpoints.del(antigo.id);
  const webhook = await stripe.webhookEndpoints.create({ url: webhookUrl, enabled_events: EVENTOS,
    api_version: STRIPE_API_VERSION, description: 'Bopra API' });
  // A Stripe devolve o segredo só na criação. O simulador (stripe-mock) não devolve:
  // nos testes contra ele, o segredo vem de STRIPE_WEBHOOK_SECRET_TESTE.
  segredoWebhook = webhook.secret || segredoWebhookTeste || '';
  if (!/^whsec_[A-Za-z0-9]+$/.test(segredoWebhook)) throw new Error('A Stripe não devolveu o segredo do webhook. Confira a chave e rode de novo.');

  const configuracoes = await listar(stripe.billingPortal.configurations.list({ limit: 100, active: true }));
  const produtosDosPlanos = await Promise.all(PLANOS.map(async (p) => ({ product: (await stripe.prices.retrieve(precos[p.id])).product, prices: [precos[p.id]] })));
  const desejada = {
    business_profile: { headline: 'Gerencie sua assinatura Bopra' },
    default_return_url: portal,
    features: {
      customer_update: { enabled: true, allowed_updates: ['email', 'address', 'tax_id'] },
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      subscription_cancel: { enabled: true, mode: 'at_period_end' },
      subscription_update: { enabled: true, default_allowed_updates: ['price'], proration_behavior: 'create_prorations',
        products: produtosDosPlanos },
    },
    metadata: { bopra: 'portal' },
  };
  const existente = configuracoes.find((c) => c.metadata?.bopra === 'portal');
  const configuracao = existente
    ? await stripe.billingPortal.configurations.update(existente.id, desejada)
    : await stripe.billingPortal.configurations.create(desejada);

  return {
    STRIPE_SECRET_KEY: chave,
    STRIPE_WEBHOOK_SECRET: segredoWebhook,
    STRIPE_WEBHOOK_API_VERSION: STRIPE_API_VERSION,
    STRIPE_PRICE_MAP: JSON.stringify(precos),
    STRIPE_PORTAL_RETURN_URL: portal,
    STRIPE_PORTAL_CONFIGURATION_ID: configuracao.id,
    STRIPE_DATABASE_URL: `postgresql://saniflow_billing_worker:${senhaBilling}@postgres:5432/bopra`,
  };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  let chave = '';
  for await (const parte of process.stdin) { chave += parte; if (chave.length > 512) throw new Error('Entrada excedida.'); }
  const teste = process.env.STRIPE_API_BASE ? new URL(process.env.STRIPE_API_BASE) : null;
  const variaveis = await configurarStripe({
    chave: chave.trim(), dominio: process.env.DOMINIO, senhaBilling: process.env.BILLING_DATABASE_PASSWORD,
    stripeOptions: teste ? { host: teste.hostname, port: Number(teste.port), protocol: teste.protocol.replace(':', '') } : {},
    segredoWebhookTeste: teste ? process.env.STRIPE_WEBHOOK_SECRET_TESTE : undefined,
  });
  for (const [nome, valor] of Object.entries(variaveis)) console.log(`${nome}=${valor}`);
}
