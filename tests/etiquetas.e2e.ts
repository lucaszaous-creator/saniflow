import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { readFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';

// Etiquetas com registro, sem impressora integrada (docs/plano-ondas-1-4.md,
// item 14). Em "Validades e lotes", "Etiqueta (PDF)" baixa a etiqueta do lote
// (60 × 40 mm, 100 × 50 mm ou folha A4) ou abre a versão de impressão do
// navegador. Cada emissão fica no lote; a reimpressão pede o motivo. O PDF é
// aberto aqui, sem biblioteca, como em relatorios-pdf.e2e.ts.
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

describe('etiquetas com registro', { tags: ['portal', 'lotes', 'etiquetas', 'pdf'], session: 'rt' }, () => {
  test('a etiqueta 60 × 40 sai em PDF com os campos da norma e a emissão fica no lote', async ({ app, screen, browser }) => {
    const { produto, linha } = await loteComFicha(app, screen, browser, `E1${sufixo}`);
    await linha.getByRole('button', 'Etiqueta (PDF)').tap();
    const dialogo = screen.getByRole('dialog', 'Etiqueta do lote');
    await expect(dialogo.getByRole('combobox', 'Formato')).toHaveValue('ETIQUETA_60X40');
    // A prévia mostra o que vai sair, inclusive o alérgico que veio da ficha.
    const previa = browser.locator('dialog[open] [data-label-preview]');
    await expect(previa).toContainText(produto.toUpperCase());
    await expect(previa).toContainText('ALÉRGICOS: CONTÉM LEITE.');
    // Primeira emissão: não pede motivo.
    await expect(dialogo.getByRole('combobox', 'Motivo da reimpressão')).toHaveCount(0);

    const arquivo = await browser.waitForDownload(() => dialogo.getByRole('button', 'Baixar PDF').tap());
    expect(arquivo.suggestedFilename).toMatch(/^etiqueta-L-\d{4}-\d{2,3}-etiqueta_60x40\.pdf$/);
    const pdf = lerPdf(await readFile(arquivo.absolutePath));
    expect(pdf.cabecalho).toBe('%PDF-');
    expect(pdf.paginas).toBe(1);
    // 60 × 40 mm em pontos.
    expect(Math.round(pdf.caixa[2])).toBe(170);
    expect(Math.round(pdf.caixa[3])).toBe(113);
    for (const trecho of ['COZINHA LOCAL DE TESTE', produto.toUpperCase(), 'MANIPULAÇÃO', 'VALIDADE', 'CONSERVAÇÃO', 'RESFRIADO 0 A 5 °C', 'LOTE', 'RESPONSÁVEL', 'ALÉRGICOS: CONTÉM LEITE.', 'RDC 216/2004'])
      expect(pdf.texto, trecho).toContain(trecho);
    expect(pdf.texto).toMatch(/L-\d{4}-\d{2,3}/);
    expect(pdf.texto).toMatch(/\d{2}\/\d{2}\/\d{4}/);

    await expect(screen.getByRole('status').filter({ hasText: /1 etiqueta registrada no lote L-/ }).first()).toBeVisible();
    // Reabrir mostra a contagem e passa a pedir o motivo.
    await screen.getByRole('row').filter({ hasText: produto }).first().getByRole('button', 'Etiqueta (PDF)').tap();
    const denovo = screen.getByRole('dialog', 'Etiqueta do lote');
    await expect(denovo.getByText(/1 etiqueta já impressa/)).toBeVisible();
    await expect(denovo.getByRole('combobox', 'Motivo da reimpressão')).toBeVisible();
    await denovo.getByRole('button', 'Cancelar').tap();
  });

  test('a reimpressão em folha A4 pede o motivo, sai com 21 etiquetas e a impressão do navegador tem a mesma folha', async ({ app, screen, browser }) => {
    const { produto, linha } = await loteComFicha(app, screen, browser, `E2${sufixo}`);
    await linha.getByRole('button', 'Etiqueta (PDF)').tap();
    let dialogo = screen.getByRole('dialog', 'Etiqueta do lote');
    await browser.waitForDownload(() => dialogo.getByRole('button', 'Baixar PDF').tap());
    await expect(screen.getByRole('status').filter({ hasText: /1 etiqueta registrada/ }).first()).toBeVisible();

    await screen.getByRole('row').filter({ hasText: produto }).first().getByRole('button', 'Etiqueta (PDF)').tap();
    dialogo = screen.getByRole('dialog', 'Etiqueta do lote');
    await dialogo.getByRole('combobox', 'Formato').selectOption({ value: 'A4_21' });
    await expect(dialogo.getByRole('spinbutton', 'Cópias')).toHaveValue('21');
    // Sem motivo, não sai.
    await dialogo.getByRole('button', 'Baixar PDF').tap();
    await expect(dialogo.getByText('Escolha o motivo da reimpressão.')).toBeVisible();
    await dialogo.getByRole('combobox', 'Motivo da reimpressão').selectOption('Etiqueta danificada');
    const arquivo = await browser.waitForDownload(() => dialogo.getByRole('button', 'Baixar PDF').tap());
    const pdf = lerPdf(await readFile(arquivo.absolutePath));
    expect(pdf.paginas).toBe(1);
    expect(Math.round(pdf.caixa[2])).toBe(595);
    expect(pdf.textos.filter((t) => t === produto.toUpperCase()).length, 'uma etiqueta por posição da folha').toBe(21);
    await expect(screen.getByRole('status').filter({ hasText: /21 etiquetas registradas/ }).first()).toBeVisible();

    // Versão de impressão: a mesma folha, sem o portal em volta (window.print é trocado para não abrir o diálogo).
    await screen.getByRole('row').filter({ hasText: produto }).first().getByRole('button', 'Etiqueta (PDF)').tap();
    dialogo = screen.getByRole('dialog', 'Etiqueta do lote');
    await expect(dialogo.getByText(/22 etiquetas já impressas/)).toBeVisible();
    await dialogo.getByRole('combobox', 'Formato').selectOption({ value: 'A4_14' });
    await dialogo.getByRole('combobox', 'Motivo da reimpressão').selectOption('Fracionamento do lote');
    // O que estava na folha no instante da impressão (depois o portal recarrega e limpa a área de impressão).
    await browser.evaluate(() => {
      (window as any).__impressoes = [];
      window.print = () => { (window as any).__impressoes.push({
        etiquetas: document.querySelectorAll('#print-root .label-pdf').length,
        folhas: document.querySelectorAll('#print-root .label-sheet').length,
        pagina: document.getElementById('label-print-style')?.textContent ?? '',
      }); };
    });
    await dialogo.getByRole('button', 'Imprimir').tap();
    await expect.poll(() => browser.evaluate(() => (window as any).__impressoes.length)).toBe(1);
    const [impressao] = await browser.evaluate(() => (window as any).__impressoes);
    expect(impressao.etiquetas).toBe(14);
    expect(impressao.folhas).toBe(1);
    expect(impressao.pagina).toContain('size:A4');
    await expect(screen.getByRole('status').filter({ hasText: /14 etiquetas registradas/ }).first()).toBeVisible();
  });

  test('o Jev vê a prévia da etiqueta com os campos e as ações', { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, screen, browser, agent }) => {
    const { produto, linha } = await loteComFicha(app, screen, browser, `EJ${sufixo}`);
    await linha.getByRole('button', 'Etiqueta (PDF)').tap();
    const dialogo = screen.getByRole('dialog', 'Etiqueta do lote');
    await expect(browser.locator('dialog[open] [data-label-preview]')).toContainText(produto.toUpperCase());
    await agent.assert(`o diálogo "Etiqueta do lote" mostra uma etiqueta com o produto "${produto.toUpperCase()}", as linhas MANIPULAÇÃO, VALIDADE, CONSERVAÇÃO, LOTE e RESPONSÁVEL, a linha "ALÉRGICOS: CONTÉM LEITE." e os botões "Imprimir" e "Baixar PDF"`, { vision: 'only' });
  });
});
