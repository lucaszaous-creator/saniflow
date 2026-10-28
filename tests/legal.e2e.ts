import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

// Política de Privacidade e Termos de Uso, nos dois idiomas: o que a LGPD
// pede antes de receber dados de clientes. Confere o que buscadores leem
// (título, h1, canônica, hreflang de ida e volta), que a landing leva até as
// páginas pelo rodapé e que nenhuma delas expõe dados pessoais do dono do
// produto: o único contato publicado é o e-mail do Bopra.
const BASE = 'https://bopra.example/';
const CONTATO = 'contato@bopra.example';

const PAGINAS = [
  { caminho: '/privacidade.html', lingua: 'pt-BR', titulo: 'Política de Privacidade | Bopra', h1: 'Política de Privacidade', par: '/es/privacidad.html' },
  { caminho: '/termos.html', lingua: 'pt-BR', titulo: 'Termos de Uso do serviço | Bopra', h1: 'Termos de Uso', par: '/es/terminos.html' },
  { caminho: '/es/privacidad.html', lingua: 'es', titulo: 'Política de Privacidad | Bopra', h1: 'Política de Privacidad', par: '/privacidade.html' },
  { caminho: '/es/terminos.html', lingua: 'es', titulo: 'Términos de Uso del servicio | Bopra', h1: 'Términos de Uso', par: '/termos.html' },
];

// Roda na página: cabeçalho, ligações de idioma e o que poderia ser dado pessoal.
const lerPagina = () => {
  const texto = document.body.innerText;
  const html = document.documentElement.outerHTML;
  const logo = document.querySelector<HTMLImageElement>('header img[src*="bopra-logotipo"]');
  return {
    lingua: document.documentElement.lang,
    // O servidor local marca o título com "TESTE LOCAL — "; o publicado não tem.
    titulo: document.title.replace(/^TESTE LOCAL — /, ''),
    h1: [...document.querySelectorAll('h1')].map((h) => h.textContent?.trim() ?? ''),
    robots: document.querySelector<HTMLMetaElement>('meta[name="robots"]')?.content ?? '',
    canonica: document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.getAttribute('href') ?? '',
    alternativas: Object.fromEntries([...document.querySelectorAll<HTMLLinkElement>('link[rel="alternate"][hreflang]')].map((l) => [l.hreflang, l.getAttribute('href') ?? ''])),
    tiposJsonLd: [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => {
      try { return String(JSON.parse(s.textContent ?? '')['@type']); } catch { return 'inválido'; }
    }),
    logoCarregado: Boolean(logo?.complete && logo.naturalWidth > 0),
    // Qualquer e-mail, no texto ou nos links, precisa ser o do Bopra.
    emails: [...new Set(html.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) ?? [])],
    // CPF, CNPJ e telefone no formato brasileiro.
    documentos: texto.match(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b|\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b|\(?\b\d{2}\)?\s?9?\d{4}-\d{4}\b/g) ?? [],
    // Nome de pessoa entraria como autor ou Person no JSON-LD.
    pessoa: /"@type"\s*:\s*"Person"|<meta\s+name="author"/i.test(html),
  };
};

describe('páginas legais', { tags: ['site', 'legal'] }, () => {
  test('privacidade e termos têm título, h1, canônica e hreflang de ida e volta, sem dados pessoais', async ({ app, browser }) => {
    const vistas = new Map<string, Awaited<ReturnType<typeof lerPagina>>>();
    for (const pagina of PAGINAS) {
      await app.open(pagina.caminho);
      const lida = await browser.evaluate(lerPagina);
      vistas.set(pagina.caminho, lida);
      const onde = `em ${pagina.caminho}`;
      expect(lida.lingua, `idioma ${onde}`).toBe(pagina.lingua);
      expect(lida.titulo, `título ${onde}`).toBe(pagina.titulo);
      expect(lida.h1, `h1 ${onde}`).toEqual([pagina.h1]);
      expect(lida.robots, `robots ${onde}`).toBe('noindex,follow');
      expect(lida.canonica, `canônica ${onde}`).toBe(BASE + pagina.caminho.slice(1));
      expect(lida.alternativas[pagina.lingua === 'es' ? 'es' : 'pt-BR'], `hreflang próprio ${onde}`).toBe(lida.canonica);
      expect(lida.alternativas[pagina.lingua === 'es' ? 'pt-BR' : 'es'], `hreflang do par ${onde}`).toBe(BASE + pagina.par.slice(1));
      expect(lida.alternativas['x-default'], `x-default ${onde}`).toBe(BASE + (pagina.lingua === 'es' ? pagina.par : pagina.caminho).slice(1));
      expect(lida.tiposJsonLd, `JSON-LD ${onde}`).toEqual(['WebPage']);
      expect(lida.logoCarregado, `logotipo no cabeçalho ${onde}`).toBe(true);
      expect(lida.emails, `e-mails ${onde}`).toEqual([CONTATO]);
      expect(lida.documentos, `CPF, CNPJ ou telefone ${onde}`).toEqual([]);
      expect(lida.pessoa, `nome de pessoa no JSON-LD ${onde}`).toBe(false);
    }
    // hreflang recíproco: cada página aponta para o par, e o par aponta de volta.
    for (const pagina of PAGINAS) {
      const par = vistas.get(pagina.par)!;
      expect(Object.values(par.alternativas), `${pagina.par} aponta de volta para ${pagina.caminho}`).toContain(BASE + pagina.caminho.slice(1));
    }
  });

  test('o rodapé da landing leva às páginas legais do idioma', async ({ app, browser }) => {
    const rodape = () => [...document.querySelectorAll<HTMLAnchorElement>('footer a[href]')].map((a) => ({ texto: a.textContent?.trim() ?? '', caminho: new URL(a.href).pathname }));
    await app.open('/');
    const pt = await browser.evaluate(rodape);
    expect(pt.map((l) => `${l.texto} → ${l.caminho}`)).toContain('Privacidade → /privacidade.html');
    expect(pt.map((l) => `${l.texto} → ${l.caminho}`)).toContain('Termos de uso → /termos.html');
    await app.open('/es/');
    const es = await browser.evaluate(rodape);
    expect(es.map((l) => `${l.texto} → ${l.caminho}`)).toContain('Privacidad → /es/privacidad.html');
    expect(es.map((l) => `${l.texto} → ${l.caminho}`)).toContain('Términos de uso → /es/terminos.html');
    // Os links respondem: a página existe no servidor.
    for (const caminho of ['/privacidade.html', '/termos.html', '/es/privacidad.html', '/es/terminos.html']) {
      expect(await browser.evaluate(async (url) => (await fetch(url)).status, caminho), caminho).toBe(200);
    }
  });

  test('a entrada do portal avisa dos termos e da privacidade', async ({ app, screen }) => {
    await app.open('/portal/');
    const aviso = screen.getByText(/Ao entrar, você concorda com os/);
    await expect(aviso).toBeVisible();
    await expect(screen.getByRole('link', { name: 'Termos de Uso' })).toHaveAttribute('href', '../termos.html');
    await expect(screen.getByRole('link', { name: 'Política de Privacidade' })).toHaveAttribute('href', '../privacidade.html');
  });

  test('o Jev vê o título e o logotipo no topo da política de privacidade', {
    tags: ['jev'],
    ...(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY ? {} : { skip: 'sem TYPESAFE_AI_API_KEY' }),
  }, async ({ app, agent, browser, screen }) => {
    await app.open('/privacidade.html');
    await browser.evaluate(() => window.scrollTo(0, 0));
    await expect(screen.getByRole('heading', { level: 1 })).toHaveText('Política de Privacidade');
    await agent.assert('o cabeçalho da página mostra o logotipo do Bopra, e mais abaixo aparece o título grande "Política de Privacidade"', { vision: 'only' });
  });
});
