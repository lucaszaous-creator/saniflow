import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { noServidor } from './apoio/estado.ts';

// Busca global do portal (docs/auditoria-pre-cadastro-2026-11-01.md, "Funções
// ainda sem teste"). No topo, "Buscar em todas as áreas" procura áreas,
// unidades, ações e lotes; tocar num resultado leva à área dele. O teste cria
// o dado que vai procurar (produto e lote com nome único), pesquisa pelos
// controles da tela e vai ao resultado.
//
// No celular (até 650 px), o campo só aparece quando a caixa da busca tem foco
// (site/portal/portal.css:34, `.global-search:not(:focus-within) input{display:none}`),
// e a caixa de 44 px só mostra a lupa: um <span aria-hidden> sem papel nem
// foco (site/portal/index.html:111). Sem o campo à vista, nada na caixa recebe
// o foco pelo toque, e não há código que abra a busca ao tocar
// (site/portal/portal.js:1678-1692 só trata clique em resultado e Ctrl K).
// O teste do celular espera o comportamento certo (tocar na lupa abre o campo)
// e falha enquanto o bug existir.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const comJev = { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY: o Jev confere a tela' } : {}) };
const UNIDADE = 'Cozinha local de teste';
const sufixo = Math.random().toString(36).slice(2, 6).toUpperCase();

const alvo = async (browser: any) => ((await browser.evaluate(() => window.innerWidth)) > 900 ? 'desktop' : 'celular');

async function escolherNoDialogo(browser: any, campo: string, inicio: string) {
  const rotulo = await browser.evaluate(([nome, prefixo]: string[]) => [...document.querySelectorAll(`dialog[open] select[name="${nome}"] option`)]
    .map((o) => o.textContent?.trim() ?? '').find((t) => t.startsWith(prefixo)) ?? '', [campo, inicio]);
  expect(rotulo, `opção "${inicio}" em ${campo}`).not.toBe('');
  await browser.locator(`dialog[open] select[name="${campo}"]`).selectOption({ label: rotulo });
}

async function focarUnidade(browser: any) {
  if (!(await browser.locator('[data-unit-context]').count())) return;
  const valor = await browser.evaluate((nome: string) => [...document.querySelectorAll('[data-unit-context] option')]
    .find((o) => (o.textContent ?? '').trim().startsWith(nome))?.getAttribute('value') ?? '', UNIDADE);
  if (!valor) return;
  await browser.locator('[data-unit-context]').selectOption({ value: valor });
  await expect(browser.locator('[data-unit-context]')).toHaveValue(valor);
}

/** Dia no fuso de São Paulo, deslocado em dias a partir de hoje (AAAA-MM-DD). */
async function diaLocal(browser: any, deslocamento: number) {
  return browser.evaluate((d: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(Date.now() + d * 86_400_000)), deslocamento);
}

/** Produto e um lote dele, com nome único; o lote é o que a busca vai achar. */
async function loteParaBuscar(app: any, screen: any, browser: any, produto: string) {
  await app.open('/portal/#products');
  await expect(screen.getByRole('heading', 'Produtos e fichas técnicas', { exact: true })).toBeVisible();
  await focarUnidade(browser);
  await screen.getByRole('button', 'Novo produto').tap();
  const novoProduto = screen.getByRole('dialog', 'Novo produto');
  await novoProduto.getByRole('textbox', 'Nome do produto').fill(produto);
  await escolherNoDialogo(browser, 'unit', UNIDADE);
  await novoProduto.getByRole('textbox', 'Ou uma categoria nova').fill('Sobremesa');
  await novoProduto.getByRole('button', 'Salvar produto').tap();
  await expect(novoProduto).toBeHidden();

  await app.open('/portal/#lots');
  await screen.getByRole('button', 'Novo lote').tap();
  const lote = screen.getByRole('dialog', 'Registrar lote de produção');
  await escolherNoDialogo(browser, 'product', `${produto} ·`);
  // Dia de preparo sorteado nas últimas semanas: cada dia tem uma faixa de
  // códigos no servidor compartilhado (ver tests/recall.e2e.ts).
  await lote.getByRole('textbox', 'Data de preparo').fill(await diaLocal(browser, -(2 + Math.floor(Math.random() * 20))));
  await lote.getByRole('textbox', 'Validade').fill(await diaLocal(browser, 3));
  await lote.getByRole('button', 'Salvar lote').tap();
  await expect(lote).toBeHidden();
  await expect(screen.getByRole('row').filter({ hasText: produto }).first()).toBeVisible();
  expect((await noServidor((o) => o.nome === produto && 'unidadeId' in o)).length, 'o produto chegou ao servidor').toBeGreaterThan(0);
}

/** Do campo aberto ao resultado: pesquisa o produto e toca no lote achado. */
async function pesquisarEIrAoResultado(screen: any, browser: any, agent: any, produto: string) {
  const campo = screen.getByRole('searchbox', 'Buscar em todas as áreas');
  await campo.fill(produto);
  const resultado = screen.getByRole('button', { name: new RegExp(`^${produto}\\s*Lote `) });
  await expect(resultado).toHaveCount(1);
  await expect(resultado).toBeVisible();
  await resultado.tap();
  await expect.poll(() => browser.evaluate(() => location.hash)).toBe('#lots');
  await expect(screen.getByRole('main').getByRole('heading', { level: 1 })).toHaveText('Validades e lotes');
  // No celular a busca fecha depois de escolher o resultado (o campo sai da árvore
  // de acessibilidade); o valor limpo é conferido no código, igual nos dois alvos.
  await expect.poll(() => browser.evaluate(() => (document.getElementById('global-search') as HTMLInputElement).value)).toBe('');
  const linha = screen.getByRole('row').filter({ hasText: produto }).first();
  await expect(linha).toBeVisible();
  await linha.scrollIntoView();
  await agent.assert(`a tabela de lotes mostra uma linha com o produto "${produto}"`, { vision: 'only' });
}

describe('busca global', { tags: ['portal', 'busca'], session: 'rt' }, () => {
  test('desktop: pesquisar um lote no campo do topo e ir a Validades e lotes', comJev, async ({ app, screen, agent, browser }) => {
    await app.open('/portal/#dashboard');
    test.skip((await alvo(browser)) !== 'desktop', 'o desktop tem o campo sempre à vista; o celular tem o teste dele');
    expect(await browser.evaluate(() => window.innerWidth)).toBe(1440);
    const produto = `Bolo Busca D${sufixo}`;
    await loteParaBuscar(app, screen, browser, produto);
    await app.open('/portal/#dashboard');
    await expect(screen.getByRole('searchbox', 'Buscar em todas as áreas')).toBeVisible();
    await pesquisarEIrAoResultado(screen, browser, agent, produto);
  });

  test('celular: tocar na lupa abre a busca, pesquisar e ir ao resultado', comJev, async ({ app, screen, agent, browser }) => {
    await app.open('/portal/#dashboard');
    test.skip((await alvo(browser)) !== 'celular', 'no desktop o campo fica sempre à vista; o teste do desktop confere a busca');
    expect(await browser.evaluate(() => window.innerWidth)).toBe(375);
    const produto = `Bolo Busca C${sufixo}`;
    await loteParaBuscar(app, screen, browser, produto);
    await app.open('/portal/#dashboard');
    await expect.poll(() => browser.evaluate(() => location.hash)).toBe('#dashboard');

    // O que a pessoa vê no topo: a caixa da busca de 44 px, só com a lupa, sem
    // campo. A lupa (18 px) é pequena demais para o Jev: o código mede.
    const caixa = browser.locator('.global-search');
    await expect(caixa).toBeVisible();
    await caixa.scrollIntoView();
    const topo = await browser.evaluate(() => {
      const r = document.querySelector('.global-search')!.getBoundingClientRect();
      const lupa = getComputedStyle(document.querySelector('.global-search > span')!, '::before');
      return { largura: Math.round(r.width), altura: Math.round(r.height), lupa: [lupa.width, lupa.height] };
    });
    expect(topo).toEqual({ largura: 44, altura: 44, lupa: ['18px', '18px'] });
    await expect(screen.getByRole('searchbox', 'Buscar em todas as áreas')).toBeHidden();

    // Tocar na lupa deveria abrir o campo da busca, com o foco nele.
    await caixa.tap();
    await expect(screen.getByRole('searchbox', 'Buscar em todas as áreas'), 'tocar na lupa abre o campo da busca').toBeVisible();
    await expect(screen.getByRole('searchbox', 'Buscar em todas as áreas')).toBeFocused();
    await pesquisarEIrAoResultado(screen, browser, agent, produto);
  });
});
