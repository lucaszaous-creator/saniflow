import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

// Levantamento do que o Bopra oferece, tirado da tela: a landing (pt e es) e
// cada área do portal são abertas no navegador e o que aparece é registrado
// em tmp/levantamento.json (planos, preços, o que cada plano inclui, seções da
// landing e, por área do portal, título, descrição e ações). O Jev confere a
// tela onde a leitura exata não basta. Só roda quando pedido pela tag.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const ARQUIVO = 'tmp/levantamento.json';

async function registrar(chave: string, valor: unknown) {
  await mkdir('tmp', { recursive: true });
  let atual: Record<string, unknown> = {};
  try { atual = JSON.parse(await readFile(ARQUIVO, 'utf8')); } catch { /* primeira entrada */ }
  atual[chave] = valor;
  await writeFile(ARQUIVO, JSON.stringify(atual, null, 2));
}

const lerLanding = () => {
  const texto = (n: Element | null | undefined) => (n?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const secoes = [...document.querySelectorAll('main section, main [id]')]
    .map((s) => ({ id: s.id, titulo: texto(s.querySelector('h2')), itens: [...s.querySelectorAll('h3')].map(texto) }))
    .filter((s) => s.titulo);
  const planos = [...document.querySelectorAll('#planos article, #precios article, [id*="plan"] article')]
    .map((a) => ({ nome: texto(a.querySelector('h3')), preco: texto(a.querySelector('[class*="price"], .preco, strong')), para: texto(a.querySelector('p')),
      limites: [...a.querySelectorAll('span, small, b')].map(texto).filter((t) => /unidade|membro|unidad|miembro/i.test(t) && t.length < 40),
      inclui: [...a.querySelectorAll('li')].map(texto) }))
    .filter((p) => p.nome);
  const faq = [...document.querySelectorAll('details summary')].map(texto);
  return { titulo: document.title, h1: texto(document.querySelector('h1')), secoes, planos, faq };
};

const lerArea = () => {
  const texto = (n: Element | null | undefined) => (n?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const main = document.querySelector('main') ?? document.body;
  const unicos = (l: string[]) => [...new Set(l.filter(Boolean))];
  return {
    titulo: texto(main.querySelector('h1')),
    descricao: texto(main.querySelector('.page-header p, h1 + p')),
    secoes: unicos([...main.querySelectorAll('h2')].map(texto)),
    acoes: unicos([...main.querySelectorAll('button, a.button, a[class*="btn"]')].filter((b) => (b as HTMLElement).offsetParent).map(texto)),
    colunas: unicos([...main.querySelectorAll('th')].map(texto)),
  };
};

describe('levantamento de features e serviços', { tags: ['levantamento'] }, () => {
  test('landing: o que é oferecido, em português e espanhol', async ({ app, browser }) => {
    for (const [idioma, caminho] of [['pt', '/'], ['es', '/es/']]) {
      await app.open(caminho);
      const landing = await browser.evaluate(lerLanding);
      expect(landing.planos.length, `planos ${idioma}`).toBe(3);
      await registrar(`landing_${idioma}`, landing);
    }
  });

  test('portal: cada área do menu e as ações que oferece', { session: 'rt' }, async ({ app, screen, browser }) => {
    await app.open('/portal/#dashboard');
    const menu = await browser.evaluate(() => [...document.querySelectorAll('nav[aria-label="Áreas do painel"] a, nav[aria-label="Áreas do painel"] button')]
      .map((a) => ({ nome: (a.textContent ?? '').replace(/\s+/g, ' ').trim(), rota: (a.getAttribute('href') ?? a.getAttribute('data-route') ?? '').replace(/^.*#/, '') }))
      .filter((a) => a.nome));
    expect(menu.length).toBeGreaterThanOrEqual(12);
    const areas: Record<string, unknown> = {};
    for (const [indice, item] of menu.entries()) {
      // Clica no item do menu como a pessoa faria e registra para onde foi.
      await app.open('/portal/#dashboard');
      await browser.evaluate((i) => ([...document.querySelectorAll('nav[aria-label="Áreas do painel"] a, nav[aria-label="Áreas do painel"] button')][i] as HTMLElement).click(), indice);
      await expect(screen.getByRole('heading', { level: 1 })).toBeVisible();
      const rota = await browser.evaluate(() => location.hash.slice(1));
      areas[item.nome.replace(/^\W+|\d+$/gu, '').trim()] = { rota, ...(await browser.evaluate(lerArea)) };
    }
    await registrar('portal_menu', menu);
    await registrar('portal_areas', areas);
  });

  test('cada plano mostra os seus limites', async ({ app, screen }) => {
    await app.open('/');
    const planos = screen.getByRole('region', 'Um preço por organização, sempre visível');
    for (const [plano, unidades, membros] of [['Essencial', '1 unidade', '3 membros ativos'], ['Profissional', '5 unidades', '15 membros ativos'], ['Rede', '20 unidades', '50 membros ativos']]) {
      const cartao = planos.getByRole('article').filter({ hasText: plano });
      await expect(cartao.getByText(unidades, { exact: true })).toBeVisible();
      await expect(cartao.getByText(membros, { exact: true })).toBeVisible();
    }
  });

  test('o Jev confere os documentos que o portal entrega', { session: 'rt', tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, agent, browser }) => {
    await app.open('/portal/#reports');
    await browser.evaluate(() => document.querySelector<HTMLElement>('.broto-widget')?.setAttribute('hidden', ''));
    await browser.evaluate(() => document.querySelector('.report-docs')?.scrollIntoView({ block: 'center' }));
    await agent.assert('a tela mostra a lista "Documentos para a fiscalização" com botões "Baixar PDF" e "Imprimir" em cada documento', { vision: 'only' });
  });
});
