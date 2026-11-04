import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { mkdir, writeFile } from 'node:fs/promises';

// Auditoria de SEO, AEO e GEO no site em produção, só leitura. Mapear é rodar:
// cada página do sitemap é aberta no navegador e o teste registra o que um
// buscador e um assistente de IA leem (head, JSON-LD, títulos, resposta no topo,
// autoria, fontes, links, imagens, desempenho) e o que a pessoa vê na primeira
// tela, com o Jev julgando a tela do celular. Uma lacuna não reprova o teste: vai
// para .e2e/seo/<alvo>-<página>.json, e ferramentas/... junta tudo no relatório.
//   TYPESAFE_AI_API_KEY=... npx e2e run --config e2e.producao.config.ts tests-producao/seo-geo.e2e.ts
const SITE = 'https://bopra.com.br';
const PAGINAS = [
  '/', '/guias/', '/guias/rdc-216-resumo.html', '/guias/manual-de-boas-praticas.html',
  '/guias/pops-obrigatorios-rdc-216.html', '/guias/checklist-boas-praticas-rdc-216-275.html',
  '/guias/planilha-temperatura-geladeira-rdc-216.html', '/guias/controle-de-validade-alimentos-manipulados.html',
  '/guias/etiqueta-de-manipulados-anvisa.html', '/guias/glossario-boas-praticas-seguranca-alimentar.html',
  '/guias/como-escolher-software-boas-praticas.html', '/guias/planilha-papel-ou-aplicativo-boas-praticas.html',
  '/es/', '/es/guias/', '/es/guias/nom-251-ssa1-2009-resumen.html', '/es/guias/checklist-bpm-servicios-de-alimentos.html',
  '/es/guias/registro-temperatura-refrigeradores-camaras.html', '/es/guias/control-de-vencimientos-alimentos-preparados.html',
  '/es/guias/rotulado-alimentos-preparados.html', '/es/guias/glosario-inocuidad-alimentaria.html',
  '/es/guias/como-elegir-software-inocuidad-alimentaria.html', '/es/guias/planilla-papel-o-aplicacion-inocuidad.html',
  '/privacidade.html', '/termos.html', '/es/privacidad.html', '/es/terminos.html',
];

// Roda na página: tudo que buscador e assistente leem, medido, sem julgamento.
const lerPagina = () => {
  const meta = (sel: string) => document.querySelector<HTMLMetaElement>(sel)?.content ?? null;
  const palavras = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;
  const visivel = (el: Element) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const textoVisivel = document.body.innerText.replace(/\s+/g, ' ');
  const main = document.querySelector('main') ?? document.body;
  const h1s = [...document.querySelectorAll('h1')];
  const h1 = h1s[0];
  // Primeiro parágrafo depois do h1: é o trecho que respostas diretas e IAs citam.
  let primeiro: string | null = null;
  if (h1) {
    const todos = [...main.querySelectorAll('p')].filter((p) => visivel(p) && (h1.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING));
    const p = todos.find((x) => palavras(x.innerText) >= 12);
    primeiro = p ? p.innerText.trim() : null;
  }
  const titulos = [...main.querySelectorAll('h1,h2,h3,h4')].map((h) => ({ n: +h.tagName[1], t: (h as HTMLElement).innerText.trim().slice(0, 90) }));
  const saltos = titulos.filter((h, i) => i > 0 && h.n - titulos[i - 1].n > 1).map((h) => h.t);
  const jsonld = [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => {
    try { return { ok: true, dado: JSON.parse(s.textContent ?? '') }; } catch (e) { return { ok: false, erro: String(e).slice(0, 120) }; }
  });
  const tipos: string[] = [];
  const perguntas: { q: string; a: string }[] = [];
  const andar = (n: any) => {
    if (Array.isArray(n)) return n.forEach(andar);
    if (!n || typeof n !== 'object') return;
    if (n['@type']) tipos.push(...[].concat(n['@type']));
    if (n['@type'] === 'Question') perguntas.push({ q: String(n.name ?? ''), a: String(n.acceptedAnswer?.text ?? '') });
    Object.values(n).forEach(andar);
  };
  jsonld.forEach((j) => j.ok && andar(j.dado));
  const normal = (t: string) => t.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  const faqSemTextoVisivel = perguntas.filter((p) => !textoVisivel.includes(normal(p.a).slice(0, 60))).map((p) => p.q);
  const links = [...document.querySelectorAll<HTMLAnchorElement>('a[href]')];
  const internos = links.filter((a) => a.host === location.host);
  const fontes = links.filter((a) => /gov\.br|anvisa|dof\.gob\.mx|gob\.mx|who\.int|fao\.org|codexalimentarius/.test(a.host)).map((a) => a.host);
  const imgs = [...document.querySelectorAll<HTMLImageElement>('img')];
  const dobra = innerHeight;
  const naPrimeiraTela = (el: Element) => { const r = el.getBoundingClientRect(); return r.top < dobra && r.bottom > 0 && visivel(el); };
  const acoes = [...document.querySelectorAll<HTMLElement>('a, button')].filter((a) => /grátis|gratis|começar|comenzar|solicitar|avaliação|prueba|acceso|acesso antecipado|demonstra/i.test(a.innerText));
  const data = document.querySelector('time') ?? null;
  const textoTopo = [...main.querySelectorAll<HTMLElement>('p, li, h1, h2')].filter(naPrimeiraTela).map((e) => e.innerText).join(' ');
  const perf = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  return {
    url: location.href, lang: document.documentElement.lang,
    titulo: document.title, tituloTam: document.title.length,
    descricao: meta('meta[name="description"]'), descricaoTam: meta('meta[name="description"]')?.length ?? 0,
    robots: meta('meta[name="robots"]'),
    canonica: document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href ?? null,
    hreflang: [...document.querySelectorAll<HTMLLinkElement>('link[rel="alternate"][hreflang]')].map((l) => `${l.hreflang} ${l.href}`),
    og: { titulo: meta('meta[property="og:title"]'), descricao: meta('meta[property="og:description"]'), imagem: meta('meta[property="og:image"]'), tipo: meta('meta[property="og:type"]') },
    twitter: meta('meta[name="twitter:card"]'),
    h1: h1s.map((h) => h.innerText.trim()), titulos, saltosDeNivel: saltos,
    primeiroParagrafo: primeiro, primeiroParagrafoPalavras: primeiro ? palavras(primeiro) : 0,
    palavrasNoConteudo: palavras(main.innerText), listas: main.querySelectorAll('ul,ol').length, tabelas: main.querySelectorAll('table').length,
    jsonldTipos: [...new Set(tipos)], jsonldInvalidos: jsonld.filter((j) => !j.ok).length,
    faqNoJsonld: perguntas.length, faqSemTextoVisivel,
    temSameAs: jsonld.some((j) => j.ok && JSON.stringify(j.dado).includes('"sameAs"')),
    temAutorNoJsonld: jsonld.some((j) => j.ok && JSON.stringify(j.dado).includes('"author"')),
    temDataNoJsonld: jsonld.some((j) => j.ok && /"dateModified"|"datePublished"/.test(JSON.stringify(j.dado))),
    dataVisivel: data ? (data as HTMLElement).innerText.trim() : (textoVisivel.match(/(atualizad[oa]|actualizad[oa]|revisad[oa])[^.]{0,40}/i)?.[0] ?? null),
    autoriaVisivel: textoVisivel.match(/(por|escrito por|revisado por|autor[a]?)\s+[A-ZÁÉÍÓÚ][^.,·|]{2,50}/)?.[0] ?? null,
    linksInternos: internos.length, linksParaGuias: new Set(internos.filter((a) => /\/guias\//.test(a.pathname)).map((a) => a.pathname)).size,
    fontesOficiais: [...new Set(fontes)],
    imagens: imgs.length, imagensSemAlt: imgs.filter((i) => !i.hasAttribute('alt')).map((i) => i.getAttribute('src')),
    imagensSemDimensao: imgs.filter((i) => !i.getAttribute('width') || !i.getAttribute('height')).map((i) => i.getAttribute('src')),
    acaoNaPrimeiraTela: acoes.some(naPrimeiraTela), acoes: [...new Set(acoes.map((a) => a.innerText.trim().slice(0, 40)))],
    palavrasNaPrimeiraTela: palavras(textoTopo),
    folhasDeEstilo: document.querySelectorAll('link[rel="stylesheet"]').length,
    fontesPrecarregadas: document.querySelectorAll('link[rel="preload"][as="font"]').length,
    scripts: document.querySelectorAll('script[src]').length,
    tempo: perf ? { ttfb: Math.round(perf.responseStart), dom: Math.round(perf.domContentLoadedEventEnd), carga: Math.round(perf.loadEventEnd), bytes: perf.transferSize } : null,
  };
};

// LCP e CLS: a página guarda as entradas desde o carregamento (buffered).
const lerVitais = () => new Promise<{ lcp: number | null; cls: number }>((ok) => {
  let lcp: number | null = null; let cls = 0;
  try { new PerformanceObserver((l) => { const e = l.getEntries(); lcp = Math.round(e[e.length - 1].startTime); }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries() as any[]) if (!e.hadRecentInput) cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch {}
  setTimeout(() => ok({ lcp, cls: +cls.toFixed(3) }), 1500);
});

// Fora do navegador: cabeçalhos HTTP e o gêmeo em Markdown que o llms.txt anuncia.
const lerHttp = async (caminho: string) => {
  const r = await fetch(SITE + caminho, { headers: { 'accept-encoding': 'br, gzip' } });
  const html = await r.text();
  const md = caminho.endsWith('/') ? `${caminho}index.md` : caminho.replace(/\.html$/, '.md');
  const rm = await fetch(SITE + md);
  return {
    status: r.status, xRobots: r.headers.get('x-robots-tag'), cache: r.headers.get('cache-control'),
    compressao: r.headers.get('content-encoding'), link: r.headers.get('link'), tamanhoHtml: html.length,
    textoNoHtmlSemJs: html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().split(' ').length,
    gemeoMd: { caminho: md, status: rm.status, tipo: rm.headers.get('content-type') },
  };
};

// Jev: só o que a pessoa vê, uma pergunta concreta por vez, na primeira tela do celular.
// Uma resposta "não" vira achado, não falha.
const julgar = async (agent: any, pergunta: string) => {
  try { await agent.assert(pergunta, { vision: 'only' }); return { pergunta, sim: true }; }
  catch (e: any) { return { pergunta, sim: false, motivo: String(e?.message ?? e).replace(/\s+/g, ' ').slice(0, 400) }; }
};

describe('produção: auditoria de SEO, AEO e GEO', { tags: ['producao', 'seo'] }, () => {
  for (const caminho of PAGINAS) {
    test(`registra o que buscadores, IAs e pessoas veem em ${caminho}`, async ({ app, browser, agent }) => {
      await browser.emulateMedia({ reducedMotion: 'reduce' });
      await app.open(caminho);
      await expect(browser).toHaveURL(SITE + caminho);
      const pagina = await browser.evaluate(lerPagina);
      const vitais = await browser.evaluate(lerVitais);
      const http = await lerHttp(caminho);
      const largura: number = await browser.evaluate(() => innerWidth);
      const alvo = largura < 600 ? 'celular' : 'desktop';

      const jev: Array<Record<string, unknown>> = [];
      if (alvo === 'celular' && process.env.TYPESAFE_AI_API_KEY) {
        await browser.evaluate(() => scrollTo(0, 0));
        const legal = /privacid|termos|terminos/.test(caminho);
        jev.push(await julgar(agent, 'abaixo do título principal, sem rolar a tela, aparece um parágrafo de texto corrido com pelo menos duas linhas'));
        if (!legal) {
          jev.push(await julgar(agent, 'a tela mostra, sem rolar, um botão ou link para experimentar ou começar a usar o Bopra'));
          jev.push(await julgar(agent, 'a tela mostra, sem rolar, quem escreveu ou revisou a página ou a data de atualização'));
        }
      }

      await mkdir('.e2e/seo', { recursive: true });
      const nome = caminho.replace(/^\/|\/$/g, '').replace(/[\/.]/g, '_') || 'home';
      await writeFile(`.e2e/seo/${alvo}-${nome}.json`, JSON.stringify({ caminho, alvo, pagina, vitais, http, jev }, null, 1));
      // O fato que o teste garante: a página existe, responde 200 e tem um h1.
      expect(http.status).toBe(200);
      expect(pagina.h1.length).toBeGreaterThan(0);
    });
  }
});
