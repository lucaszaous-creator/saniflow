// Configura a Stripe a partir de uma chave: produtos e preços mensais dos três
// planos, webhook apontado para a API e portal do cliente. Idempotente: acha o
// que já existe pela metadata (bopra_plano, bopra) e pelo lookup_key dos
// preços, e só cria o que falta. Rodar de novo não duplica nada.
//
// Quem chama é infra/deploy/configurar-pagamento.sh (docs/stripe-producao.md).
// A chave chega pela entrada padrão, nunca por argumento ou log:
//   printf 'rk_live_...\n' | DOMINIO=bopra.com.br BILLING_DATABASE_PASSWORD=... node scripts/configurar-stripe.mjs > pagamento.env
//   printf 'sk_test_...\n' | ... node scripts/configurar-stripe.mjs --teste > pagamento.env
// Linhas seguintes da entrada podem trazer o webhook já configurado
// (STRIPE_WEBHOOK_ENDPOINT_ID=we_... e STRIPE_WEBHOOK_SECRET=whsec_...), para
// reaproveitá-lo em vez de trocar o segredo.
//
// Saída padrão: linhas VAR=valor para o pagamento.env (têm segredos, por isso
// o script recusa escrever num terminal). O resumo, sem segredo nenhum, vai
// para a saída de erro.
import Stripe from 'stripe';
import { STRIPE_API_VERSION, STRIPE_EVENTS } from '../src/stripe-billing.js';

// Mesmo catálogo de site/index.html, site/plans.js e docs/planos-e-precos.md.
export const PLANOS = [
  { id: 'essencial', nome: 'Bopra Essencial', brl: 9900, usd: 1900, unidades: 1, membros: 3 },
  { id: 'profissional', nome: 'Bopra Profissional', brl: 24900, usd: 4900, unidades: 5, membros: 15 },
  { id: 'rede', nome: 'Bopra Rede', brl: 59900, usd: 11900, unidades: 20, membros: 50 },
];
// Os eventos que a API trata (api/src/stripe-billing.js): uma lista só, para o
// webhook nunca deixar de assinar um evento que o código espera.
export const EVENTOS = [...STRIPE_EVENTS].sort();
export const lookupKey = (plano) => `bopra_${plano}_brl_mensal`;
export const caminhoDoWebhook = '/v1/stripe/webhook';

const listar = async (lista) => { const itens = []; for await (const item of lista) itens.push(item); return itens; };
const mensal = (preco, plano) => preco.active !== false && preco.currency === 'brl' && preco.unit_amount === plano.brl
  && preco.recurring?.interval === 'month' && (preco.recurring?.interval_count ?? 1) === 1;

// Produção só com chave restrita de produção; ensaio só com --teste e chave de
// teste. Confere antes de qualquer chamada à Stripe.
export function conferirChave(chave, { teste = false } = {}) {
  if (!/^[sr]k_(test|live)_[A-Za-z0-9]+$/.test(chave || '')) {
    throw new Error('Chave Stripe inválida. Use a chave restrita de produção (rk_live_...) ou, com --teste, uma chave de teste.');
  }
  const live = chave.includes('_live_');
  if (teste && live) throw new Error('--teste com chave de produção. Para cobrar de verdade, rode sem --teste.');
  if (!teste && !live) throw new Error('Chave de teste sem --teste. Para ensaiar, rode com --teste; para cobrar de verdade, use a chave restrita rk_live_...');
  if (live && !chave.startsWith('rk_live_')) {
    throw new Error('Em produção use uma chave restrita (rk_live_...) com as permissões de docs/stripe-producao.md. A chave secreta padrão (sk_live_...) abre a conta inteira.');
  }
  return { live };
}

// Linhas da entrada padrão: a primeira é a chave; as outras, NOME=valor do webhook anterior.
export function lerEntrada(texto) {
  const linhas = String(texto).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const anterior = {};
  for (const linha of linhas.slice(1)) {
    const [nome, ...resto] = linha.split('=');
    if (['STRIPE_WEBHOOK_ENDPOINT_ID', 'STRIPE_WEBHOOK_SECRET'].includes(nome)) anterior[nome] = resto.join('=');
  }
  return { chave: linhas[0] || '', anterior };
}

export async function configurarStripe({ chave, dominio, senhaBilling, teste = false, anterior = {}, stripeOptions = {}, segredoWebhookTeste }) {
  const { live } = conferirChave(chave, { teste });
  if (!/^[a-z0-9.-]+\.[a-z0-9-]+$/.test(dominio || '')) throw new Error('Informe DOMINIO.');
  if (!senhaBilling || senhaBilling.length < 32) throw new Error('Informe BILLING_DATABASE_PASSWORD.');
  const stripe = new Stripe(chave, { apiVersion: STRIPE_API_VERSION, maxNetworkRetries: 2, ...stripeOptions });
  const portal = `https://app.${dominio}/portal/`;
  const webhookUrl = `https://api.${dominio}${caminhoDoWebhook}`;
  const feito = { produtosCriados: 0, precosCriados: 0, webhook: '', portal: '' };

  // Produtos e preços: um preço mensal em reais por plano (com opção em dólar),
  // marcado com lookup_key para ser achado de novo sem depender do valor.
  const produtos = await listar(stripe.products.list({ limit: 100, active: true }));
  const precos = {};
  for (const plano of PLANOS) {
    let produto = produtos.find((p) => p.metadata?.bopra_plano === plano.id);
    if (!produto) {
      produto = await stripe.products.create({ name: plano.nome,
        description: `Até ${plano.unidades} ${plano.unidades === 1 ? 'unidade' : 'unidades'} e ${plano.membros} membros ativos.`,
        metadata: { bopra_plano: plano.id } });
      feito.produtosCriados++;
    }
    const chaveDoPreco = lookupKey(plano.id);
    const marcados = await listar(stripe.prices.list({ lookup_keys: [chaveDoPreco], active: true, limit: 10 }));
    let preco = marcados.find((p) => p.lookup_key === chaveDoPreco && (p.product?.id ?? p.product) === produto.id && mensal(p, plano));
    if (!preco) {
      const doProduto = await listar(stripe.prices.list({ product: produto.id, active: true, limit: 100 }));
      preco = doProduto.find((p) => mensal(p, plano));
      // Preço certo sem a marca (criado antes do lookup_key): só ganha a marca.
      if (preco && preco.lookup_key !== chaveDoPreco) {
        preco = await stripe.prices.update(preco.id, { lookup_key: chaveDoPreco, transfer_lookup_key: true });
      }
    }
    if (!preco) {
      preco = await stripe.prices.create({ product: produto.id, currency: 'brl', unit_amount: plano.brl,
        recurring: { interval: 'month' }, currency_options: { usd: { unit_amount: plano.usd } },
        lookup_key: chaveDoPreco, transfer_lookup_key: true, metadata: { bopra_plano: plano.id } });
      feito.precosCriados++;
    }
    precos[plano.id] = preco.id;
  }

  // Webhook: o segredo só vem na criação. Se o endpoint salvo da última vez
  // ainda existe com a mesma URL e versão, ele é mantido e só a lista de
  // eventos é atualizada; senão, os endpoints dessa URL dão lugar a um novo.
  const mesmaUrl = (await listar(stripe.webhookEndpoints.list({ limit: 100 }))).filter((w) => w.url === webhookUrl);
  const salvo = mesmaUrl.find((w) => w.id === anterior.STRIPE_WEBHOOK_ENDPOINT_ID);
  let webhook, segredoWebhook;
  if (salvo && /^whsec_[A-Za-z0-9]+$/.test(anterior.STRIPE_WEBHOOK_SECRET || '') && salvo.api_version === STRIPE_API_VERSION) {
    webhook = await stripe.webhookEndpoints.update(salvo.id, { enabled_events: EVENTOS, description: 'Bopra API', disabled: false });
    segredoWebhook = anterior.STRIPE_WEBHOOK_SECRET;
    feito.webhook = 'mantido';
  }
  for (const antigo of mesmaUrl) if (antigo.id !== webhook?.id) await stripe.webhookEndpoints.del(antigo.id);
  if (!webhook) {
    webhook = await stripe.webhookEndpoints.create({ url: webhookUrl, enabled_events: EVENTOS,
      api_version: STRIPE_API_VERSION, description: 'Bopra API' });
    // O simulador (stripe-mock) não devolve o segredo: no CI ele vem de STRIPE_WEBHOOK_SECRET_TESTE.
    segredoWebhook = webhook.secret || segredoWebhookTeste || '';
    feito.webhook = mesmaUrl.length ? 'recriado' : 'criado';
  }
  if (!/^whsec_[A-Za-z0-9]+$/.test(segredoWebhook || '')) throw new Error('A Stripe não devolveu o segredo do webhook. Confira a permissão de Webhook Endpoints da chave e rode de novo.');

  // Portal do cliente: troca entre os três planos, cancelamento no fim do
  // período pago, faturas e cartão. Os links legais aparecem na página da Stripe.
  const produtosDosPlanos = await Promise.all(PLANOS.map(async (p) => {
    const preco = await stripe.prices.retrieve(precos[p.id]);
    return { product: preco.product?.id ?? preco.product, prices: [precos[p.id]] };
  }));
  const desejada = {
    business_profile: { headline: 'Gerencie sua assinatura Bopra',
      privacy_policy_url: `https://${dominio}/privacidade.html`, terms_of_service_url: `https://${dominio}/termos.html` },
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
  const configuracoes = await listar(stripe.billingPortal.configurations.list({ limit: 100, active: true }));
  const existente = configuracoes.find((c) => c.metadata?.bopra === 'portal');
  const configuracao = existente
    ? await stripe.billingPortal.configurations.update(existente.id, desejada)
    : await stripe.billingPortal.configurations.create(desejada);
  feito.portal = existente ? 'atualizado' : 'criado';

  const variaveis = {
    STRIPE_SECRET_KEY: chave,
    STRIPE_WEBHOOK_SECRET: segredoWebhook,
    STRIPE_WEBHOOK_ENDPOINT_ID: webhook.id,
    STRIPE_WEBHOOK_API_VERSION: STRIPE_API_VERSION,
    STRIPE_PRICE_MAP: JSON.stringify(precos),
    STRIPE_PORTAL_RETURN_URL: portal,
    STRIPE_PORTAL_CONFIGURATION_ID: configuracao.id,
    STRIPE_DATABASE_URL: `postgresql://saniflow_billing_worker:${senhaBilling}@postgres:5432/bopra`,
  };
  const resumo = [
    `Stripe em modo ${live ? 'PRODUÇÃO (cobrança real)' : 'TESTE'} para ${dominio}.`,
    ...PLANOS.map((p) => `  ${p.nome}: ${precos[p.id]} (R$ ${(p.brl / 100).toFixed(2).replace('.', ',')}/mês, ${lookupKey(p.id)})`),
    `  Produtos criados agora: ${feito.produtosCriados}; preços criados agora: ${feito.precosCriados}.`,
    `  Webhook ${feito.webhook}: ${webhookUrl} (${webhook.id}), ${EVENTOS.length} eventos.`,
    `  Portal do cliente ${feito.portal}: ${configuracao.id}.`,
  ].join('\n');
  return { variaveis, resumo };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  try {
    // A saída tem a chave e o segredo do webhook: só vai para arquivo ou cano.
    if (process.stdout.isTTY) throw new Error('A saída tem segredos. Redirecione para um arquivo (o infra/deploy/configurar-pagamento.sh já faz isso).');
    let entrada = '';
    for await (const parte of process.stdin) { entrada += parte; if (entrada.length > 2048) throw new Error('Entrada excedida.'); }
    const { chave, anterior } = lerEntrada(entrada);
    const teste = process.argv.includes('--teste');
    const simulador = process.env.STRIPE_API_BASE ? new URL(process.env.STRIPE_API_BASE) : null;
    if (simulador && !teste) throw new Error('STRIPE_API_BASE (simulador) só com --teste.');
    const { variaveis, resumo } = await configurarStripe({
      chave, dominio: process.env.DOMINIO, senhaBilling: process.env.BILLING_DATABASE_PASSWORD, teste, anterior,
      stripeOptions: simulador ? { host: simulador.hostname, port: Number(simulador.port), protocol: simulador.protocol.replace(':', '') } : {},
      segredoWebhookTeste: simulador ? process.env.STRIPE_WEBHOOK_SECRET_TESTE : undefined,
    });
    for (const [nome, valor] of Object.entries(variaveis)) process.stdout.write(`${nome}=${valor}\n`);
    process.stderr.write(resumo + '\n');
  } catch (erro) {
    // Mensagem da Stripe ou nossa, sem a pilha nem a chave.
    const mensagem = String(erro?.message || erro).replace(/[sr]k_(live|test)_[A-Za-z0-9]+/g, '[chave]').replace(/whsec_[A-Za-z0-9]+/g, '[segredo]');
    process.stderr.write(`ERRO: ${mensagem}\n`);
    process.exitCode = 1;
  }
}
