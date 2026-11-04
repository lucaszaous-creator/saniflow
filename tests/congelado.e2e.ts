import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

// Etiqueta do congelado e do descongelamento (etapa 1 da impressão de etiquetas).
// O lote congelado sai com "CONGELADO EM" e "NÃO RECONGELAR."; "Descongelar"
// cria um lote novo, em descongelamento, com início, "consumir até" e quando
// o lote de origem foi congelado. Descongelado por inteiro, o congelado se
// encerra. As regras do conteúdo são as de etiqueta-casos.json (núcleo e portal).
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const UNIDADE = 'Cozinha local de teste';
const sufixo = Math.random().toString(36).slice(2, 6).toUpperCase();

async function escolherNoDialogo(browser: any, campo: string, inicio: string) {
  const rotulo = await browser.evaluate(([nome, prefixo]: string[]) => [...document.querySelectorAll(`dialog[open] select[name="${nome}"] option`)]
    .map((o) => o.textContent?.trim() ?? '').find((t) => t.startsWith(prefixo)) ?? '', [campo, inicio]);
  expect(rotulo, `opção "${inicio}" em ${campo}`).not.toBe('');
  await browser.locator(`dialog[open] select[name="${campo}"]`).selectOption({ label: rotulo });
}

async function diaLocal(browser: any, deslocamento: number) {
  return browser.evaluate((d: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(Date.now() + d * 86_400_000)), deslocamento);
}

async function focarUnidade(browser: any) {
  if (!(await browser.locator('[data-unit-context]').count())) return;
  const valor = await browser.evaluate((nome: string) => [...document.querySelectorAll('[data-unit-context] option')]
    .find((o) => (o.textContent ?? '').trim().startsWith(nome))?.getAttribute('value') ?? '', UNIDADE);
  if (!valor) return;
  await browser.locator('[data-unit-context]').selectOption({ value: valor });
}

/** Produto novo e um lote congelado dele, com 4 unidades. */
async function loteCongelado(app: any, screen: any, browser: any, produto: string) {
  await app.open('/portal/#products');
  await expect(screen.getByRole('heading', 'Produtos e fichas técnicas')).toBeVisible();
  await focarUnidade(browser);
  await screen.getByRole('button', 'Novo produto').tap();
  const novoProduto = screen.getByRole('dialog', 'Novo produto');
  await novoProduto.getByRole('textbox', 'Nome do produto').fill(produto);
  await escolherNoDialogo(browser, 'unit', UNIDADE);
  await novoProduto.getByRole('textbox', 'Ou uma categoria nova').fill('Molho');
  await novoProduto.getByRole('button', 'Salvar produto').tap();
  await expect(novoProduto).toBeHidden();

  await app.open('/portal/#lots');
  await screen.getByRole('button', 'Novo lote').tap();
  const lote = screen.getByRole('dialog', 'Registrar lote de produção');
  await escolherNoDialogo(browser, 'product', `${produto} ·`);
  await lote.getByRole('combobox', 'Conservação').selectOption('Congelado');
  await lote.getByRole('spinbutton', 'Quantidade total do lote').fill('4');
  await lote.getByRole('textbox', 'Data de preparo').fill(await diaLocal(browser, -(2 + Math.floor(Math.random() * 20))));
  await lote.getByRole('textbox', 'Validade').fill(await diaLocal(browser, 60));
  await lote.getByRole('button', 'Salvar lote').tap();
  await expect(lote).toBeHidden();
  const linha = screen.getByRole('row').filter({ hasText: produto }).first();
  await expect(linha).toBeVisible();
  return linha;
}

describe('etiqueta do congelado e descongelamento', { tags: ['portal', 'lotes', 'etiquetas'], session: 'rt' }, () => {
  test('o congelado sai com "congelado em" e "não recongelar"', async ({ app, screen, browser }) => {
    const produto = `Molho C1${sufixo}`;
    const linha = await loteCongelado(app, screen, browser, produto);
    await linha.getByRole('button', 'Etiqueta (PDF)').tap();
    const dialogo = screen.getByRole('dialog', 'Etiqueta do lote');
    const previa = browser.locator('dialog[open] [data-label-preview]');
    await expect(previa).toContainText('CONGELADO EM');
    await expect(previa).toContainText('CONGELADO -18 °C OU MENOS');
    await expect(previa).toContainText('NÃO RECONGELAR.');
    await expect(previa).not.toContainText('MANIPULAÇÃO');
    await dialogo.getByRole('button', 'Cancelar').tap();
  });

  test('descongelar o lote inteiro cria o lote em descongelamento e encerra o congelado', async ({ app, screen, browser, agent }) => {
    const produto = `Molho C2${sufixo}`;
    const linha = await loteCongelado(app, screen, browser, produto);
    const codigoCongelado = ((await linha.textContent()) ?? '').match(/L-\d{4}-\d{2,3}/)?.[0] ?? '';
    expect(codigoCongelado).toMatch(/^L-/);

    await linha.getByRole('button', 'Descongelar').tap();
    const dialogo = screen.getByRole('dialog', 'Iniciar descongelamento');
    // O cadastro já sugere 24 h de descongelamento; a validade sai da regra do produto, e a tela diz isso.
    await expect(dialogo.getByText(/Consumir até .*24 h em 0 a 5 °C, pela regra do produto/)).toBeVisible();
    await expect(dialogo.getByRole('spinbutton', 'Quantidade a descongelar')).toHaveValue('4');
    await dialogo.getByRole('button', 'Iniciar descongelamento').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'O lote congelado foi encerrado' }).first()).toBeVisible();

    // O congelado ficou baixado; o lote novo está ativo, sem "Descongelar".
    await app.open(`/portal/?r=${Date.now()}#lots`);
    const linhas = screen.getByRole('row').filter({ hasText: produto });
    await expect(linhas).toHaveCount(2);
    const congelado = linhas.filter({ hasText: codigoCongelado });
    await expect(congelado.getByText('Baixado', { exact: true })).toBeVisible();
    // O baixado não tem etiqueta: a linha com "Etiqueta (PDF)" é a do lote novo.
    const novo = linhas.filter({ has: screen.getByRole('button', 'Etiqueta (PDF)') });
    await expect(novo).toHaveCount(1);
    await expect(novo.getByRole('button', 'Descongelar')).toHaveCount(0);

    await novo.getByRole('button', 'Etiqueta (PDF)').tap();
    await expect(screen.getByRole('dialog', 'Etiqueta do lote')).toBeVisible();
    const previa = browser.locator('dialog[open] [data-label-preview]');
    await expect(previa).toContainText('INÍCIO DESCONG.');
    await expect(previa).toContainText('CONSUMIR ATÉ');
    await expect(previa).toContainText('EM DESCONGELAMENTO 0 A 5 °C');
    await expect(previa).toContainText('NÃO RECONGELAR.');
    await expect(previa).toContainText('CONGELADO EM');
    await previa.scrollIntoView();
    if (!semJev) await agent.assert('A prévia da etiqueta mostra o aviso "NÃO RECONGELAR."');
  });

  test('descongelar parte do lote mantém o congelado ativo', async ({ app, screen, browser }) => {
    const produto = `Molho C3${sufixo}`;
    const linha = await loteCongelado(app, screen, browser, produto);
    const codigoCongelado = ((await linha.textContent()) ?? '').match(/L-\d{4}-\d{2,3}/)?.[0] ?? '';
    await linha.getByRole('button', 'Descongelar').tap();
    const dialogo = screen.getByRole('dialog', 'Iniciar descongelamento');
    await dialogo.getByRole('spinbutton', 'Quantidade a descongelar').fill('9');
    await dialogo.getByRole('button', 'Iniciar descongelamento').tap();
    await expect(dialogo.getByText('A quantidade passa do que o lote congelado tem.')).toBeVisible();
    await dialogo.getByRole('spinbutton', 'Quantidade a descongelar').fill('1');
    await dialogo.getByRole('button', 'Iniciar descongelamento').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Imprima a etiqueta do lote novo' }).first()).toBeVisible();

    await app.open(`/portal/?r=${Date.now()}#lots`);
    const congelado = screen.getByRole('row').filter({ hasText: codigoCongelado });
    await expect(congelado.getByRole('button', 'Descongelar')).toBeVisible();
    await expect(screen.getByRole('row').filter({ hasText: produto })).toHaveCount(2);
  });
});

describe('QR da etiqueta abre o lote', { tags: ['portal', 'lotes', 'etiquetas', 'qr'], session: 'rt' }, () => {
  test('com login mostra quem etiquetou; sem login, só o que a etiqueta imprime', async ({ app, screen, browser, agent }) => {
    const produto = `Molho Q1${sufixo}`;
    const linha = await loteCongelado(app, screen, browser, produto);
    await linha.getByRole('button', 'Etiqueta (PDF)').tap();
    const dialogo = screen.getByRole('dialog', 'Etiqueta do lote');
    // A prévia já traz o QR do lote.
    await expect(browser.locator('dialog[open] [data-label-preview] .label-pdf-qr svg')).toHaveCount(1);
    await browser.waitForDownload(() => dialogo.getByRole('button', 'Baixar PDF').tap());
    await expect(screen.getByRole('status').filter({ hasText: /1 etiqueta registrada no lote L-/ }).first()).toBeVisible();

    const id = await browser.evaluate(async (nome: string) => {
      const dados = (await (await fetch('/v1/portal/snapshot', { credentials: 'include' })).json()).dados;
      return (dados?.lots ?? []).find((l: any) => l.product === nome)?._recordId ?? '';
    }, produto);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);

    await app.open(`/l/${id}`);
    await expect(screen.getByRole('heading', produto)).toBeVisible();
    await expect(screen.getByText('Dentro da validade', { exact: true })).toBeVisible();
    await expect(screen.getByText('Congelado, -18 °C ou menos', { exact: true })).toBeVisible();
    await expect(screen.getByText('Não recongelar', { exact: true })).toBeVisible();
    const quem = screen.getByRole('region', 'Quem etiquetou');
    await expect(quem.getByText('Etiqueta emitida', { exact: true })).toBeVisible();
    await quem.scrollIntoView();
    if (!semJev) await agent.assert('A seção "Quem etiquetou" mostra o item "Etiqueta emitida".');

    // Sem sessão o histórico responde 401: a página fica no resumo e oferece a entrada da equipe.
    await browser.route('**/v1/portal/lote/**', (route: any) => route.fulfill({ status: 401, json: { erro: 'Sessão expirada.' } }));
    try {
      await app.open(`/l/${id}?anonimo=${Date.now()}`);
      await expect(screen.getByRole('heading', produto)).toBeVisible();
      await expect(screen.getByRole('link', 'Entrar no portal')).toBeVisible();
      await expect(screen.getByRole('region', 'Quem etiquetou')).toHaveCount(0);
    } finally {
      await browser.unrouteAll();
    }
  });
});
