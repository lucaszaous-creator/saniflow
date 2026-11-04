import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

// SEO, AEO e GEO das páginas públicas: o que buscadores e assistentes leem.
// As páginas saem dos próprios links (landing, índice de guias e guias, nos
// dois idiomas), então uma página nova entra na conferência sem mexer aqui.
const BASE = 'https://bopra.example/';

// Roda na página: o que importa para buscadores, lido do documento carregado.
const lerPagina = () => {
  const meta = (nome: string) => document.querySelector<HTMLMetaElement>(`meta[name="${nome}"]`)?.content ?? '';
  const jsonLd = [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => {
    try { JSON.parse(s.textContent ?? ''); return 'ok'; } catch (erro) { return String(erro); }
  });
  return {
    lingua: document.documentElement.lang,
    // O servidor local marca o título com "TESTE LOCAL — "; o publicado não tem.
    titulo: document.title.replace(/^TESTE LOCAL — /, ''),
    descricao: meta('description'),
    robots: meta('robots'),
    h1: document.querySelectorAll('h1').length,
    canonica: document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href ?? '',
    alternativas: [...document.querySelectorAll<HTMLLinkElement>('link[rel="alternate"][hreflang]')].map((l) => ({ lingua: l.hreflang, href: l.getAttribute('href') ?? '' })),
    jsonLd,
    imagensSemAlt: [...document.querySelectorAll('img:not([alt])')].map((i) => (i as HTMLImageElement).src),
    links: [...new Set([...document.querySelectorAll<HTMLAnchorElement>('a[href]')].map((a) => a.href).filter((h) => h.startsWith(location.origin)).map((h) => h.split('#')[0]))],
  };
};

// Roda na página: os links internos que respondem com erro.
const linksQuebrados = async (links: string[]) => {
  const ruins: string[] = [];
  for (const link of links) {
    const resposta = await fetch(link, { method: 'GET' });
    if (!resposta.ok) ruins.push(`${resposta.status} ${link}`);
  }
  return ruins;
};

const caminho = (url: string) => '/' + url.slice(BASE.length);

describe('SEO das páginas públicas', { tags: ['seo', 'site'] }, () => {
  test('cada página tem idioma, título, descrição, canônica, hreflang recíproco e links que funcionam', async ({ app, browser }) => {
    const fila = ['/', '/guias/'];
    const vistas = new Map<string, Awaited<ReturnType<typeof lerPagina>>>();
    while (fila.length) {
      const atual = fila.shift()!;
      if (vistas.has(atual)) continue;
      await app.open(atual);
      const pagina = await browser.evaluate(lerPagina);
      vistas.set(atual, pagina);
      const onde = `em ${atual}`;
      expect(pagina.lingua, `idioma ${onde}`).toMatch(/^(pt-BR|es)/);
      expect(pagina.titulo.length, `título de ${pagina.titulo.length} caracteres ${onde}`).toBeGreaterThanOrEqual(25);
      expect(pagina.titulo.length, `título de ${pagina.titulo.length} caracteres ${onde}`).toBeLessThanOrEqual(70);
      expect(pagina.descricao.length, `descrição de ${pagina.descricao.length} caracteres ${onde}`).toBeGreaterThanOrEqual(70);
      expect(pagina.descricao.length, `descrição de ${pagina.descricao.length} caracteres ${onde}`).toBeLessThanOrEqual(170);
      expect(pagina.h1, `quantidade de h1 ${onde}`).toBe(1);
      // O lançamento troca noindex por index de uma vez, pelo script de publicação.
      expect(pagina.robots, `robots ${onde}`).toBe('noindex,follow');
      expect(pagina.canonica.startsWith(BASE), `canônica ${onde}: ${pagina.canonica}`).toBe(true);
      expect(pagina.jsonLd.every((r) => r === 'ok'), `JSON-LD ${onde}: ${pagina.jsonLd.join(', ')}`).toBe(true);
      expect(pagina.imagensSemAlt, `imagens sem alt ${onde}`).toEqual([]);
      expect(await browser.evaluate(linksQuebrados, pagina.links), `links quebrados ${onde}`).toEqual([]);
      for (const { href } of pagina.alternativas) if (href.startsWith(BASE)) fila.push(caminho(href));
      // Índices de guias levam aos guias.
      if (/\/guias\/$/.test(atual)) {
        for (const link of pagina.links) {
          const url = new URL(link);
          if (url.pathname.startsWith(atual) && url.pathname.endsWith('.html')) fila.push(url.pathname);
        }
      }
    }
    expect(vistas.has('/es/'), 'a landing em espanhol precisa ser alcançável pelo hreflang').toBe(true);
    // hreflang só vale recíproco: cada versão aponta de volta.
    for (const [onde, pagina] of vistas) {
      for (const { lingua, href } of pagina.alternativas) {
        if (lingua === 'x-default' || href === pagina.canonica) continue;
        const outra = vistas.get(caminho(href));
        expect(outra, `${onde} aponta ${lingua} para ${href}, que não foi visitada`).toBeDefined();
        expect(outra!.alternativas.some((a) => a.href === pagina.canonica), `${caminho(href)} não aponta de volta para ${pagina.canonica}`).toBe(true);
      }
    }
  });

  // A troca e o glossário são um toque cada: o e2e toca pelo nome exato, como
  // o visitante (no celular, abrindo o menu antes), e o Jev confere a página
  // que abriu.
  test('troca o idioma pelo cabeçalho, como um visitante', {
    tags: ['jev'],
    ...(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY ? {} : { skip: 'sem TYPESAFE_AI_API_KEY' }),
  }, async ({ app, agent, browser, screen }) => {
    // No celular a landing é longa e o iframe lazy da prévia do app nunca
    // carrega: a captura de tela que o Jev usa para conferir espera por ele até
    // estourar o tempo. Carregar os iframes em toda página aberta destrava a
    // captura sem mudar o que aparece na janela.
    await browser.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        document.querySelectorAll<HTMLIFrameElement>('iframe[loading="lazy"]').forEach((frame) => { frame.loading = 'eager'; });
      });
    });
    // No celular o seletor do cabeçalho some e o idioma fica no menu.
    const trocar = async (menu: string, navegacao: string, idioma: RegExp) => {
      const noCabecalho = screen.getByRole('banner').getByRole('link', { name: idioma });
      if (await noCabecalho.isVisible()) return noCabecalho.tap();
      await screen.getByRole('button', menu).tap();
      await screen.getByRole('navigation', navegacao).getByRole('link', { name: idioma }).tap();
    };
    await app.open('/');
    await trocar('Abrir menu', 'Navegação móvel', /^Español/);
    await expect.poll(() => browser.evaluate(() => location.pathname)).toBe('/es/');
    expect(await browser.evaluate(() => document.documentElement.lang)).toMatch(/^es/);
    await browser.evaluate(() => window.scrollTo(0, 0));
    await agent.assert('o título principal da página diz "El cuaderno de buenas prácticas que se llena solo."', { vision: 'only' });
    await trocar('Abrir menú', 'Navegación móvil', /^Português/);
    await expect.poll(() => browser.evaluate(() => location.pathname)).toBe('/');
  });

  test('chega ao glossário pelo índice de guias, nos dois idiomas', {
    tags: ['jev'],
    ...(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY ? {} : { skip: 'sem TYPESAFE_AI_API_KEY' }),
  }, async ({ app, agent, browser, screen }) => {
    await app.open('/guias/');
    await screen.getByRole('link', { name: /Glossário de boas práticas e segurança alimentar/ }).tap();
    await expect.poll(() => browser.evaluate(() => location.pathname)).toBe('/guias/glossario-boas-praticas-seguranca-alimentar.html');
    await expect(screen.getByRole('heading', { level: 1 })).toContainText('Glossário');
    await app.open('/es/guias/');
    await screen.getByRole('link', { name: /Glosario de inocuidad alimentaria/ }).tap();
    await expect.poll(() => browser.evaluate(() => location.pathname)).toBe('/es/guias/glosario-inocuidad-alimentaria.html');
    await expect(screen.getByRole('heading', { level: 1 })).toContainText('Glosario');
    await screen.getByRole('heading', { level: 1 }).scrollIntoView();
    await agent.assert('o título "Glosario de inocuidad alimentaria y buenas prácticas" aparece no topo da página', { vision: 'only' });
  });

  // GEO: a página mais forte do site leva aos guias das normas (as buscas de
  // maior volume), a página Sobre diz o que é o Bopra e como os guias são
  // feitos, e os guias-pilar declaram a norma como entidade (Legislation).
  test('a landing leva aos guias das normas e ao Sobre, e os guias-pilar declaram a norma', async ({ app, browser, screen }) => {
    const caminhos = (seletor: string) => browser.evaluate((s) => [...document.querySelectorAll<HTMLAnchorElement>(`${s} a[href]`)].map((a) => new URL(a.href).pathname), seletor);
    await app.open('/');
    const normas = await caminhos('#normas');
    for (const guia of ['rdc-216-resumo', 'manual-de-boas-praticas', 'pops-obrigatorios-rdc-216', 'rdc-275-resumo']) {
      expect(normas, `a seção de guias da landing liga ${guia}`).toContain(`/guias/${guia}.html`);
    }
    expect(await caminhos('footer'), 'o rodapé da landing liga o Sobre').toContain('/sobre.html');
    const perguntas = await browser.evaluate(() => [...document.querySelectorAll('#perguntas summary')].map((s) => s.textContent?.trim()));
    expect(perguntas[0], 'a primeira pergunta do FAQ define o Bopra').toBe('O que é o Bopra?');

    await app.open('/es/');
    expect(await caminhos('#normas'), 'a landing em espanhol liga o resumen da NOM-251').toContain('/es/guias/nom-251-ssa1-2009-resumen.html');
    expect(await caminhos('footer'), 'o rodapé em espanhol liga o Acerca de').toContain('/es/acerca.html');

    await app.open('/sobre.html');
    await expect(screen.getByRole('heading', { level: 1 })).toHaveText('Sobre o Bopra');
    await expect(screen.getByRole('heading', { name: 'Como fazemos os guias' })).toBeVisible();

    await app.open('/guias/rdc-275-resumo.html');
    await expect(screen.getByRole('heading', { level: 1 })).toHaveText('RDC 275/2002: resumo dos POPs e da lista de verificação');
    const dados = await browser.evaluate(() => {
      const grafo = JSON.parse(document.querySelector('script[type="application/ld+json"]')?.textContent ?? '{}')['@graph'] ?? [];
      const artigo = grafo.find((n: { '@type': string }) => n['@type'] === 'Article');
      const lei = grafo.find((n: { '@type': string }) => n['@type'] === 'Legislation');
      return {
        imagem: document.querySelector<HTMLMetaElement>('meta[property="og:image"]')?.content ?? '',
        lei: lei?.legislationIdentifier ?? '',
        sobre: (artigo?.about ?? []).map((a: { '@id': string }) => a['@id']),
        idLei: lei?.['@id'] ?? '',
      };
    });
    expect(dados.imagem, 'imagem de compartilhamento do guia').toMatch(/brand\/bopra-app-icon\.png$/);
    expect(dados.lei).toBe('RDC nº 275/2002');
    expect(dados.sobre, 'o Article aponta para a norma').toContain(dados.idLei);
  });

  test('o Jev vê os cartões das normas na seção de guias da landing', {
    tags: ['jev'],
    ...(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY ? {} : { skip: 'sem TYPESAFE_AI_API_KEY' }),
  }, async ({ app, agent, browser, screen }) => {
    await browser.emulateMedia({ reducedMotion: 'reduce' });
    await app.open('/');
    const cartao = screen.getByRole('link', { name: /RDC 216\/2004: resumo do que a norma exige/ });
    await cartao.scrollIntoView();
    await expect(cartao).toBeVisible();
    await agent.assert('aparece um cartão com o título "RDC 216/2004: resumo do que a norma exige"', { vision: 'only' });
  });
});
