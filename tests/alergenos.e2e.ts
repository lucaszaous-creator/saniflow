import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { readFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';

// Alérgenos para o salão (docs/varredura-concorrentes-2026-10-28.md, G11).
// A RT cadastra insumos com alergênicos e fichas; a área Alérgenos mostra a
// matriz da unidade (tabela no computador, cartões no celular), filtra "sem
// glúten" e baixa o PDF. A página pública por QR abre no mesmo navegador pelo
// endereço gerado na tela (#t=…), sem login, e para de funcionar quando o link
// é substituído.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const UNIDADE = 'Cozinha local de teste';
const AVISO = 'Informação conforme fichas técnicas cadastradas; em caso de alergia grave, confirme com a equipe.';
// Desktop e celular usam o mesmo servidor: nomes únicos por teste.
const sufixo = Math.random().toString(36).slice(2, 6).toUpperCase();

function lerPdf(bytes: Buffer) {
  const bruto = bytes.toString('latin1'); const textos: string[] = [];
  for (const m of bruto.matchAll(/stream\r?\n/g)) {
    const inicio = m.index! + m[0].length, fim = bruto.indexOf('endstream', inicio);
    let conteudo: string; try { conteudo = inflateSync(bytes.subarray(inicio, fim)).toString('latin1'); } catch { conteudo = bruto.slice(inicio, fim); }
    for (const t of conteudo.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) textos.push(Buffer.from(t[1], 'hex').toString('latin1'));
    for (const t of conteudo.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)) textos.push(t[1]);
  }
  return { cabecalho: bruto.slice(0, 5), texto: textos.join('\n') };
}

async function escolherNoDialogo(browser: any, campo: string, inicio: string) {
  const rotulo = await browser.evaluate(([nome, prefixo]: string[]) => [...document.querySelectorAll(`dialog[open] select[name="${nome}"] option`)]
    .map((o) => o.textContent?.trim() ?? '').find((t) => t.startsWith(prefixo)) ?? '', [campo, inicio]);
  expect(rotulo, `opção "${inicio}" em ${campo}`).not.toBe('');
  await browser.locator(`dialog[open] select[name="${campo}"]`).selectOption({ label: rotulo });
}

async function insumo(screen: any, browser: any, nome: string, contem: string, podeConter = '') {
  await screen.getByRole('button', 'Cadastrar insumo').tap();
  const cadastro = screen.getByRole('dialog', 'Cadastrar insumo');
  await cadastro.getByRole('textbox', 'Nome do insumo').fill(nome);
  await escolherNoDialogo(browser, 'unit', UNIDADE);
  await cadastro.getByRole('spinbutton', 'Preço pago (R$)').fill('4.50');
  await cadastro.getByRole('spinbutton', 'Quantidade comprada').fill('1');
  await cadastro.getByRole('combobox', 'Unidade de compra').selectOption('Quilo (kg)');
  if (contem) await cadastro.getByRole('textbox', 'Alergênicos (códigos separados por vírgula)').fill(contem);
  if (podeConter) await cadastro.getByRole('textbox', 'Pode conter (códigos separados por vírgula)').fill(podeConter);
  await cadastro.getByRole('button', 'Salvar e sincronizar').tap();
  await expect(cadastro).toBeHidden();
}

async function ficha(screen: any, browser: any, nome: string, nomeDoInsumo: string) {
  await screen.getByRole('button', 'Nova ficha').tap();
  const editor = screen.getByRole('dialog', 'Criar ficha técnica');
  await editor.getByRole('textbox', 'Nome da ficha').fill(nome);
  await escolherNoDialogo(browser, 'unit', UNIDADE);
  await editor.getByRole('spinbutton', 'Rendimento final').fill('1000');
  await escolherNoDialogo(browser, 'recipeInsumo0', `${nomeDoInsumo} ·`);
  await editor.getByRole('spinbutton', 'Quantidade bruta').fill('500');
  await editor.getByRole('button', 'Salvar e sincronizar').tap();
  await expect(editor).toBeHidden();
}

/** Pão (trigo, pode conter soja) e molho (sem alérgeno), com nomes únicos. */
async function cardapio(app: any, screen: any, browser: any, nome: string) {
  const pao = `Pão ${nome}`, molho = `Molho ${nome}`;
  await app.open('/portal/#products');
  await expect(screen.getByRole('heading', 'Produtos e fichas técnicas')).toBeVisible();
  await insumo(screen, browser, `Farinha ${nome}`, 'TRIGO', 'SOJA');
  await insumo(screen, browser, `Tomate ${nome}`, '');
  await ficha(screen, browser, pao, `Farinha ${nome}`);
  await ficha(screen, browser, molho, `Tomate ${nome}`);
  return { pao, molho };
}

// Com `recarregar`, a query única força um documento novo: só o hash igual não recarrega a página.
async function abrirArea(app: any, screen: any, browser: any, recarregar = false) {
  await app.open(recarregar ? `/portal/?r=${Date.now()}#alergenos` : '/portal/#alergenos');
  await expect(screen.getByRole('heading', 'Alérgenos', { exact: true })).toBeVisible();
  if (await browser.locator('[data-allergen-unit]').count()) {
    const valor = await browser.evaluate((n: string) => [...document.querySelectorAll('[data-allergen-unit] option')]
      .find((o) => (o.textContent ?? '').trim() === n)?.getAttribute('value') ?? '', UNIDADE);
    await browser.locator('[data-allergen-unit]').selectOption({ value: valor });
  }
}

/** Linha da tabela (computador) ou cartão (celular) da preparação, o que estiver visível. */
const preparacao = (browser: any, nome: string) =>
  browser.locator(`.allergen-matrix :is([data-allergen-row="${nome}"], [data-allergen-card="${nome}"]):visible`);

/** Cria o link (ou gera outro) e devolve o endereço mostrado uma única vez. */
async function gerarLink(screen: any, browser: any) {
  const area = browser.locator('.allergen-public');
  if (await area.getByRole('button', { name: 'Gerar novo link' }).count()) {
    await area.getByRole('button', { name: 'Gerar novo link' }).click();
    const dialogo = screen.getByRole('dialog', 'Gerar novo link?');
    await dialogo.getByRole('button', 'Gerar novo link').tap();
  } else {
    await area.getByRole('button', { name: 'Criar link público' }).click();
  }
  await expect(area.getByRole('textbox', { name: 'Endereço da página' })).toBeVisible();
  const url = await area.getByRole('textbox', { name: 'Endereço da página' }).inputValue();
  expect(url).toMatch(/\/alergenos\/#t=[A-Za-z0-9_-]{43}$/);
  const nome = (await browser.locator('.allergen-public-ok b').textContent())?.trim() ?? '';
  return { url, caminho: url.slice(url.indexOf('/alergenos/')), nome };
}

/**
 * Abre a página pública do link recém-gerado. Os alvos de computador e celular
 * rodam no mesmo servidor e na mesma unidade: se o outro alvo gerou um link
 * novo no meio do caminho, o nosso caiu (é o comportamento certo) e geramos de novo.
 */
async function abrirPublica(app: any, screen: any, browser: any) {
  for (let tentativa = 0; ; tentativa++) {
    const gerado = await gerarLink(screen, browser);
    await app.open(gerado.caminho);
    const titulo = browser.locator('main h1');
    await expect(titulo).not.toHaveText('Carregando…');
    if ((await titulo.textContent())?.trim() !== 'Consulta indisponível' || tentativa >= 2) return gerado;
    await abrirArea(app, screen, browser);
  }
}

describe('alérgenos para o salão', { tags: ['portal', 'alergenos', 'pdf'], session: 'rt' }, () => {
  test('a matriz vem das fichas, o filtro "sem glúten" tira o pão e o PDF leva o aviso', async ({ app, screen, browser }) => {
    const { pao, molho } = await cardapio(app, screen, browser, `A1${sufixo}`);
    await abrirArea(app, screen, browser);
    const linhaPao = preparacao(browser, pao);
    await expect(linhaPao).toBeVisible();
    await expect(linhaPao).toContainText('Contém');
    await expect(linhaPao).toContainText('Pode conter');
    await expect(preparacao(browser, molho)).toContainText('Nenhum alérgeno declarado');
    await expect(browser.locator('.allergen-note')).toContainText(AVISO);

    await browser.locator('.allergen-filters').getByRole('button', { name: 'glúten', exact: true }).click();
    await expect(browser.locator('.allergen-filters').getByRole('button', { name: 'glúten', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(browser.locator('.allergen-summary')).toContainText('sem glúten');
    await expect(preparacao(browser, pao)).toHaveCount(0);
    await expect(preparacao(browser, molho)).toBeVisible();
    await browser.locator('.allergen-filters').getByRole('button', { name: 'Limpar filtro' }).click();
    await expect(preparacao(browser, pao)).toBeVisible();

    const arquivo = await browser.waitForDownload(() => screen.getByRole('button', 'Matriz (PDF)').tap());
    expect(arquivo.suggestedFilename).toMatch(/^bopra-alergenos-[a-z0-9-]+\.pdf$/);
    const pdf = lerPdf(await readFile(arquivo.absolutePath));
    expect(pdf.cabecalho).toBe('%PDF-');
    for (const trecho of ['Matriz de alérgenos', UNIDADE, pao, molho, 'Glúten, Trigo', 'Soja', 'Informação conforme fichas técnicas cadastradas'])
      expect(pdf.texto, trecho).toContain(trecho);
  });

  test('a página pública abre pelo endereço gerado, sem login, e para quando outro link é gerado', async ({ app, screen, browser }) => {
    const { pao, molho } = await cardapio(app, screen, browser, `A2${sufixo}`);
    await abrirArea(app, screen, browser);
    await gerarLink(screen, browser);
    await expect(browser.locator('[data-allergen-qr] svg')).toBeVisible();
    // Sair da área e voltar, sem recarregar: o endereço não aparece mais.
    await app.open('/portal/#products');
    await expect(screen.getByRole('heading', 'Produtos e fichas técnicas')).toBeVisible();
    await app.open('/portal/#alergenos');
    await expect(screen.getByRole('heading', 'Alérgenos', { exact: true })).toBeVisible();
    await expect(browser.locator('[data-allergen-url]')).toHaveCount(0);
    await expect(browser.locator('[data-allergen-qr]')).toHaveCount(0);
    // A lista da gestão não volta a mostrar o endereço depois de recarregar.
    await abrirArea(app, screen, browser, true);
    await expect(browser.locator('.allergen-public')).toContainText('O endereço completo só aparece quando é gerado');
    await expect(browser.locator('[data-allergen-url]')).toHaveCount(0);

    const primeiro = await abrirPublica(app, screen, browser);
    const pagina = browser.locator('main');
    await expect(pagina.getByRole('heading', { level: 1 })).toHaveText(primeiro.nome);
    await expect(pagina.getByRole('note')).toHaveText(AVISO);
    const cartao = browser.locator('main .prato').filter({ hasText: pao });
    await expect(cartao).toContainText('Contém');
    await expect(cartao).toContainText('Glúten, Trigo');
    await expect(cartao).toContainText('Pode conter');
    await expect(browser.locator('main .prato').filter({ hasText: molho })).toContainText('Nenhum alérgeno declarado nas fichas.');
    await pagina.getByRole('button', { name: 'glúten', exact: true }).click();
    await expect(browser.locator('main .prato').filter({ hasText: pao })).toHaveCount(0);
    await expect(browser.locator('main .prato').filter({ hasText: molho })).toBeVisible();

    // Gerar outro link derruba o primeiro na hora.
    await abrirArea(app, screen, browser);
    await gerarLink(screen, browser);
    await app.open(primeiro.caminho);
    await expect(browser.locator('main').getByRole('heading', { level: 1 })).toHaveText('Consulta indisponível');
    await expect(browser.locator('main')).toContainText('Este cartaz não está mais disponível.');
  });

  test('o Jev vê o pão marcado na página pública', { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, screen, browser, agent }) => {
    const { pao } = await cardapio(app, screen, browser, `AJ${sufixo}`);
    await abrirArea(app, screen, browser);
    await abrirPublica(app, screen, browser);
    await expect(browser.locator('main .prato').filter({ hasText: pao })).toBeVisible();
    await browser.evaluate((nome: string) => [...document.querySelectorAll('.prato')].find((p) => p.textContent?.includes(nome))?.scrollIntoView({ block: 'center' }), pao);
    await agent.assert(`a página mostra um cartão com o título "${pao}", com a marca "Contém" seguida de "Glúten, Trigo" e a marca "Pode conter" seguida de "Soja"`, { vision: 'only' });
  });
});
