import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

// O site não publica dados pessoais do dono do produto: autoria institucional
// ("Equipe Bopra"), sem pessoa como autora nos dados estruturados e sem nome,
// e-mail ou telefone pessoal no texto. As páginas saem dos links da landing e
// dos índices de guias, então um guia novo entra na conferência sozinho.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);

const PROIBIDO = /zaous|lucaszaous|@gmail\.|@hotmail\.|@outlook\.|whatsapp|wa\.me\/|\(\d{2}\)\s?9\d{4}-?\d{4}/i;

const lerPagina = () => {
  const autores: string[] = [];
  const visitar = (no: unknown): void => {
    if (Array.isArray(no)) { no.forEach(visitar); return; }
    if (!no || typeof no !== 'object') return;
    const objeto = no as Record<string, unknown>;
    if (objeto.author) {
      const lista = Array.isArray(objeto.author) ? objeto.author : [objeto.author];
      for (const autor of lista as Array<Record<string, unknown>>) autores.push(String(autor['@type'] ?? '') + ':' + String(autor.name ?? autor['@id'] ?? ''));
    }
    Object.values(objeto).forEach(visitar);
  };
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try { visitar(JSON.parse(script.textContent ?? '')); } catch { /* o teste de SEO acusa JSON inválido */ }
  }
  const links = [...new Set([...document.querySelectorAll<HTMLAnchorElement>('a[href]')]
    .map((a) => a.href.split('#')[0])
    .filter((h) => h.startsWith(location.origin) && /\/(es\/)?guias\/[^/]+\.html$/.test(h)))];
  // Os rótulos e campos dos formulários pedem dados do VISITANTE ("Telefone ou
  // WhatsApp (opcional)" no pedido de acesso): não são contato do dono e saem da busca.
  const copia = document.documentElement.cloneNode(true) as HTMLElement;
  copia.querySelectorAll('form label, form input, form textarea, form select').forEach((n) => n.remove());
  return { texto: document.body.innerText, html: copia.outerHTML, autores, links };
};

describe('sem dados pessoais do dono no site', { tags: ['conteudo'] }, () => {
  test('landing, índices e guias pt/es sem pessoa como autora nem contato pessoal', async ({ app, browser }) => {
    const visitadas = new Set<string>();
    const fila = ['/', '/es/', '/guias/', '/es/guias/'];
    const problemas: string[] = [];
    while (fila.length) {
      const caminho = fila.shift()!;
      if (visitadas.has(caminho)) continue;
      visitadas.add(caminho);
      await app.open(caminho);
      const pagina = await browser.evaluate(lerPagina);
      const achado = pagina.html.match(PROIBIDO);
      if (achado) problemas.push(`${caminho}: "${achado[0]}"`);
      for (const autor of pagina.autores) if (!autor.startsWith('Organization')) problemas.push(`${caminho}: autor ${autor}`);
      if (/\/guias\/.+\.html$/.test(caminho)) {
        expect(pagina.texto, `${caminho} assina como equipe`).toMatch(/Equipe Bopra|Equipo Bopra/);
      }
      for (const link of pagina.links) fila.push(new URL(link).pathname);
    }
    expect(visitadas.size, 'guias visitados').toBeGreaterThan(10);
    expect(problemas).toEqual([]);
  });

  test('o Jev vê a assinatura institucional no guia', { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, agent, browser }) => {
    await app.open('/guias/manual-de-boas-praticas.html');
    await browser.evaluate(() => {
      const assinatura = [...document.querySelectorAll<HTMLElement>('body *')].find((el) => el.children.length === 0 && /Equipe Bopra/.test(el.textContent ?? ''));
      assinatura?.scrollIntoView({ block: 'center' });
    });
    await agent.assert('a página mostra a assinatura "Equipe Bopra" como autoria do guia', { vision: 'only' });
  });
});
