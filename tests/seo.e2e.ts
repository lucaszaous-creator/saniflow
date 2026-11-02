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
});
