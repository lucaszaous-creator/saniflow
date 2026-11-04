import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { readFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';

// Recolhimento (docs/plano-ondas-1-4.md, item 15): do insumo ao que foi
// produzido com ele. A RT escolhe o insumo, vê os lotes produzidos com ele em
// todas as unidades (pela ficha técnica do produto), marca os que saem de uso,
// dá baixa com motivo Recolhimento e baixa o relatório em PDF. A partir de um
// lote, "Rastrear" mostra a ficha e os ingredientes, e cada ingrediente leva
// aos outros lotes.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const UNIDADE = 'Cozinha local de teste';
// Desktop e celular usam o mesmo servidor e o arquivo é lido a cada teste: nomes únicos por teste.
const sufixo = Math.random().toString(36).slice(2, 6).toUpperCase();

function lerPdf(bytes: Buffer) {
  const bruto = bytes.toString('latin1'); const textos: string[] = [];
  for (const m of bruto.matchAll(/stream\r?\n/g)) {
    const inicio = m.index! + m[0].length, fim = bruto.indexOf('endstream', inicio);
    let conteudo: string; try { conteudo = inflateSync(bytes.subarray(inicio, fim)).toString('latin1'); } catch { conteudo = bruto.slice(inicio, fim); }
    for (const t of conteudo.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) textos.push(Buffer.from(t[1], 'hex').toString('latin1'));
    for (const t of conteudo.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)) textos.push(t[1]);
  }
  return {
    cabecalho: bruto.slice(0, 5),
    paginas: Number(bruto.match(/\/Type\s*\/Pages[^]*?\/Count\s+(\d+)/)?.[1] ?? 0),
    caixa: (bruto.match(/\/MediaBox\s*\[\s*([\d.\s-]+)\]/)?.[1] ?? '').trim().split(/\s+/).map(Number),
    textos,
    texto: textos.join('\n'),
  };
}

async function escolherNoDialogo(browser: any, campo: string, inicio: string) {
  const rotulo = await browser.evaluate(([nome, prefixo]: string[]) => [...document.querySelectorAll(`dialog[open] select[name="${nome}"] option`)]
    .map((o) => o.textContent?.trim() ?? '').find((t) => t.startsWith(prefixo)) ?? '', [campo, inicio]);
  expect(rotulo, `opção "${inicio}" em ${campo}`).not.toBe('');
  await browser.locator(`dialog[open] select[name="${campo}"]`).selectOption({ label: rotulo });
}

/** Dia no fuso de São Paulo, deslocado em dias a partir de hoje (AAAA-MM-DD). */
async function diaLocal(browser: any, deslocamento: number) {
  return browser.evaluate((d: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(Date.now() + d * 86_400_000)), deslocamento);
}

// A suíte cria outras unidades no mesmo servidor: a unidade em foco garante que os
// formulários (produto, ficha e lote) abram na unidade local de teste.
async function focarUnidade(browser: any) {
  // Com uma unidade só, o seletor nem aparece: não há o que focar.
  if (!(await browser.locator('[data-unit-context]').count())) return;
  const valor = await browser.evaluate((nome: string) => [...document.querySelectorAll('[data-unit-context] option')]
    .find((o) => (o.textContent ?? '').trim().startsWith(nome))?.getAttribute('value') ?? '', UNIDADE);
  if (!valor) return;
  await browser.locator('[data-unit-context]').selectOption({ value: valor });
  await expect(browser.locator('[data-unit-context]')).toHaveValue(valor);
}

/** Insumo com alérgico, produto, ficha ligando os dois e um lote do produto, todos com nome único. */
async function loteComFicha(app: any, screen: any, browser: any, nome: string) {
  const insumo = `Leite ${nome}`, produto = `Pudim ${nome}`;
  await app.open('/portal/#products');
  await expect(screen.getByRole('heading', 'Produtos e fichas técnicas')).toBeVisible();
  await focarUnidade(browser);
  await expect(screen.getByRole('heading', 'Produtos e fichas técnicas')).toBeVisible();
  await screen.getByRole('button', 'Cadastrar insumo').tap();
  const cadastro = screen.getByRole('dialog', 'Cadastrar insumo');
  await cadastro.getByRole('textbox', 'Nome do insumo').fill(insumo);
  await escolherNoDialogo(browser, 'unit', UNIDADE);
  await cadastro.getByRole('spinbutton', 'Preço pago (R$)').fill('5.29');
  await cadastro.getByRole('spinbutton', 'Quantidade comprada').fill('1');
  await cadastro.getByRole('combobox', 'Unidade de compra').selectOption('Quilo (kg)');
  await cadastro.getByRole('textbox', 'Alergênicos (códigos separados por vírgula)').fill('LEITE');
  await cadastro.getByRole('button', 'Salvar e sincronizar').tap();
  await expect(cadastro).toBeHidden();

  await screen.getByRole('button', 'Novo produto').tap();
  const novoProduto = screen.getByRole('dialog', 'Novo produto');
  await novoProduto.getByRole('textbox', 'Nome do produto').fill(produto);
  await escolherNoDialogo(browser, 'unit', UNIDADE);
  await novoProduto.getByRole('textbox', 'Ou uma categoria nova').fill('Sobremesa');
  await novoProduto.getByRole('button', 'Salvar produto').tap();
  await expect(novoProduto).toBeHidden();

  await screen.getByRole('button', 'Nova ficha').tap();
  const editor = screen.getByRole('dialog', 'Criar ficha técnica');
  await editor.getByRole('textbox', 'Nome da ficha').fill(produto);
  await escolherNoDialogo(browser, 'unit', UNIDADE);
  await escolherNoDialogo(browser, 'product', produto);
  await editor.getByRole('spinbutton', 'Rendimento final').fill('1000');
  await escolherNoDialogo(browser, 'recipeInsumo0', `${insumo} ·`);
  await editor.getByRole('spinbutton', 'Quantidade bruta').fill('500');
  await editor.getByRole('button', 'Salvar e sincronizar').tap();
  await expect(editor).toBeHidden();

  await app.open('/portal/#lots');
  await screen.getByRole('button', 'Novo lote').tap();
  const lote = screen.getByRole('dialog', 'Registrar lote de produção');
  await escolherNoDialogo(browser, 'product', `${produto} ·`);
  // Cada página reserva uma faixa de códigos por dia de preparo; um dia de preparo
  // sorteado nas últimas semanas evita esgotar os códigos de hoje no servidor
  // compartilhado. A validade fica no futuro: o lote continua ativo.
  await lote.getByRole('textbox', 'Data de preparo').fill(await diaLocal(browser, -(2 + Math.floor(Math.random() * 20))));
  await lote.getByRole('textbox', 'Validade').fill(await diaLocal(browser, 3));
  await lote.getByRole('button', 'Salvar lote').tap();
  await expect(lote).toBeHidden();
  const linha = screen.getByRole('row').filter({ hasText: produto }).first();
  await expect(linha).toBeVisible();
  return { produto, linha };
}

describe('recolhimento', { tags: ['portal', 'lotes', 'recall', 'pdf'], session: 'rt' }, () => {
  test('do insumo aos lotes: a RT recolhe, o lote sai das validades e o relatório diz o quê, onde, quem e quando', async ({ app, screen, browser }) => {
    const nome = `R1${sufixo}`, insumo = `Leite ${nome}`;
    const { produto } = await loteComFicha(app, screen, browser, nome);
    // A área abre pelo cabeçalho de Validades e lotes.
    await screen.getByRole('button', 'Recolhimento').first().tap();
    await expect(screen.getByRole('heading', 'Recolhimento', { exact: true })).toBeVisible();
    await screen.getByRole('combobox', 'Insumo').selectOption(insumo);
    await expect(screen.getByRole('heading', `Lotes produzidos com ${insumo}`)).toBeVisible();
    const linha = screen.getByRole('row').filter({ hasText: produto }).first();
    await expect(linha.getByText('Ativo', { exact: true })).toBeVisible();
    await expect(linha.getByText(`${produto} · v1`)).toBeVisible();
    await expect(linha.getByRole('checkbox')).toBeChecked();
    await expect(screen.getByText(/1 lote em 1 unidade; 1 ainda sem baixa\./)).toBeVisible();

    // Sem motivo, não começa.
    await screen.getByRole('button', 'Iniciar recolhimento (1 lote)').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Descreva o motivo do recolhimento' }).first()).toBeVisible();
    await screen.getByRole('textbox', 'Motivo do recolhimento').fill('Fabricante recolheu o lote 4471 do leite por contaminação');
    await screen.getByRole('button', 'Iniciar recolhimento (1 lote)').tap();
    const confirmacao = screen.getByRole('dialog', 'Recolher 1 lote?');
    await expect(confirmacao.getByText(UNIDADE, { exact: false })).toBeVisible();
    await confirmacao.getByRole('button', 'Recolher 1 lote').tap();
    await expect(screen.getByRole('status').filter({ hasText: '1 lote recolhido. O relatório está pronto.' }).first()).toBeVisible();
    await expect(screen.getByRole('heading', /^Recolhimento R-\d{8}-\d{4}$/)).toBeVisible();
    await expect(screen.getByRole('row').filter({ hasText: produto }).first().getByText('Recolhido', { exact: true })).toBeVisible();

    const arquivo = await browser.waitForDownload(() => screen.getByRole('button', 'Relatório (PDF)').tap());
    expect(arquivo.suggestedFilename).toMatch(/^bopra-recolhimento-r-\d{8}-\d{4}\.pdf$/);
    const pdf = lerPdf(await readFile(arquivo.absolutePath));
    expect(pdf.cabecalho).toBe('%PDF-');
    for (const trecho of ['Relatório de recolhimento', 'Referência:', insumo, 'Decidido por:', 'Decidido em:', 'Motivo:', 'Lotes recolhidos', 'Unidades envolvidas', produto, UNIDADE, 'Fabricante recolheu o lote 4471'])
      expect(pdf.texto, trecho).toContain(trecho);
    expect(pdf.texto).toMatch(/L-\d{4}-\d{2,3}/);

    // O lote saiu das validades e a baixa entra no histórico com o motivo.
    await app.open('/portal/#lots');
    const lote = screen.getByRole('row').filter({ hasText: produto }).first();
    await expect(lote.getByText('Baixado', { exact: true })).toBeVisible();
    await expect(lote.getByRole('button', 'Etiqueta (PDF)')).toHaveCount(0);
    await expect(screen.getByText(/Recolhimento \(recall\)/).first()).toBeVisible();
  });

  test('do lote aos ingredientes: "Rastrear" mostra a ficha e leva aos lotes de cada insumo', async ({ app, screen, browser }) => {
    const nome = `R2${sufixo}`, insumo = `Leite ${nome}`;
    const { produto, linha } = await loteComFicha(app, screen, browser, nome);
    await linha.getByRole('button', 'Rastrear').tap();
    await expect(screen.getByRole('heading', 'Recolhimento', { exact: true })).toBeVisible();
    const origem = browser.locator('.recall-origin');
    await expect(origem).toContainText(produto);
    await expect(origem).toContainText(`Ficha técnica: ${produto} · v1.`);
    await expect(origem).toContainText('O Bopra ainda não registra lote usado como ingrediente de outra produção');
    await origem.getByRole('button', insumo).tap();
    await expect(screen.getByRole('heading', `Lotes produzidos com ${insumo}`)).toBeVisible();
    await expect(screen.getByRole('row').filter({ hasText: produto }).first().getByText('Ativo', { exact: true })).toBeVisible();
    // Desmarcar o único lote deixa o botão sem ação.
    await screen.getByRole('row').filter({ hasText: produto }).first().getByRole('checkbox').uncheck();
    await expect(screen.getByRole('button', 'Iniciar recolhimento (0 lotes)')).toBeDisabled();
    // A área também abre pelas Fichas técnicas.
    await app.open('/portal/#products');
    await screen.getByRole('button', 'Recolhimento').first().tap();
    await expect(screen.getByRole('heading', 'Recolhimento', { exact: true })).toBeVisible();
  });

  test('o Jev vê os lotes atingidos com a situação e a ação de recolher', { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, screen, browser, agent }) => {
    const nome = `RJ${sufixo}`, insumo = `Leite ${nome}`;
    const { produto } = await loteComFicha(app, screen, browser, nome);
    await app.open('/portal/#recall');
    await screen.getByRole('combobox', 'Insumo').selectOption(insumo);
    await expect(screen.getByRole('row').filter({ hasText: produto }).first()).toBeVisible();
    await browser.evaluate(() => document.querySelector('.recall-result')?.scrollIntoView({ block: 'start' }));
    await agent.assert(`a seção "Lotes produzidos com ${insumo}" mostra uma linha do produto "${produto}" na unidade "${UNIDADE}" com a situação "Ativo", uma caixa marcada e o botão "Iniciar recolhimento (1 lote)"`, { vision: 'only' });
  });
});
