import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { readdirSync } from 'node:fs';

// O site e o portal não têm demonstração pública (decisão de 05/11/2026): quem
// quer ver o produto começa os 14 dias ou agenda uma conversa. Este teste abre
// cada página pública como um visitante, registra todo link ou texto que ainda
// leve a uma demonstração ou prévia em .e2e/inventario-demonstracao.json (linha
// MAPA-DEMO no log) e falha se encontrar algum. O portal com ?demo=1 abre só a
// entrada com e-mail e senha. Os endereços antigos (/demo.html,
// /mobile-preview.html) voltam para / com 301 no Caddy (tests-infra/site-sem-login.e2e.ts).
const guias = (pasta: string, prefixo: string) =>
  readdirSync(pasta).filter((nome) => nome.endsWith('.html')).map((nome) => `${prefixo}${nome === 'index.html' ? '' : nome}`);
const PAGINAS = ['/', '/es/', '/sobre.html', '/es/acerca.html', '/privacidade.html', '/termos.html', '/es/privacidad.html', '/es/terminos.html', '/404.html',
  ...guias('site/guias', '/guias/'), ...guias('site/es/guias', '/es/guias/')];
// Link para demonstração, prévia embutida do app ou portal em modo demonstração.
const HREF_PROIBIDO = /(demo\.html|demo\.js|mobile-preview|[?&]demo=)/i;
// Texto que anuncia demonstração: "demonstração", "demostración", "demo", "prévia interativa".
const TEXTO_PROIBIDO = /\b(demonstraç(ão|ões)|demonstrativ[oa]s?|demostraci(ón|ones)|demo|prévia interativa)\b/i;

describe('sem demonstração pública', { tags: ['site', 'landing', 'portal'] }, () => {
  test('nenhuma página pública leva a uma demonstração nem a anuncia', async ({ app, browser }) => {
    const achados: Record<string, unknown> = {};
    for (const pagina of PAGINAS) {
      await app.open(pagina);
      const encontrado = await browser.evaluate(({ href, texto }: { href: string; texto: string }) => {
        const hrefProibido = new RegExp(href, 'i'), textoProibido = new RegExp(texto, 'i');
        const links = [...document.querySelectorAll('a[href]')].map((a) => ({ href: a.getAttribute('href') ?? '', texto: (a.textContent ?? '').replace(/\s+/g, ' ').trim() }))
          .filter((l) => hrefProibido.test(l.href) || textoProibido.test(l.texto));
        const textos = (document.body.innerText || '').split('\n').map((linha) => linha.trim()).filter((linha) => textoProibido.test(linha));
        const dados = [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => s.textContent ?? '').filter((j) => textoProibido.test(j) || hrefProibido.test(j));
        return { links, textos, dados: dados.length };
      }, { href: HREF_PROIBIDO.source, texto: TEXTO_PROIBIDO.source });
      if (encontrado.links.length || encontrado.textos.length || encontrado.dados) {
        achados[pagina] = encontrado;
        console.log(`MAPA-DEMO ${JSON.stringify({ pagina, ...encontrado })}`);
      }
    }
    for (const arquivo of ['llms.txt', 'robots.txt']) {
      const texto = await readFile(`site/${arquivo}`, 'utf8');
      const linhas = texto.split('\n').filter((linha) => HREF_PROIBIDO.test(linha) || TEXTO_PROIBIDO.test(linha));
      if (linhas.length) achados[`/${arquivo}`] = { linhas };
    }
    await mkdir('.e2e', { recursive: true });
    await writeFile('.e2e/inventario-demonstracao.json', JSON.stringify(achados, null, 1));
    expect(achados).toEqual({});
  });

  test('o portal com ?demo=1 abre só a entrada com e-mail e senha', async ({ app, screen, browser }) => {
    await app.open('/portal/index.html?demo=1#lots');
    await expect(screen.getByRole('button', 'Entrar na minha conta')).toBeVisible();
    await expect(screen.getByRole('textbox', 'E-mail')).toBeVisible();
    await expect(screen.getByRole('navigation', 'Áreas do painel')).toBeHidden();
    await expect(screen.getByRole('button', 'Encerrar prévia')).toHaveCount(0);
    expect(await browser.evaluate(() => typeof (window as any).BopraDeployment?.demoOnly)).toBe('undefined');
  });

  test('os arquivos da demonstração e da prévia embutida não existem mais', async ({ app, browser }) => {
    for (const caminho of ['/demo.html', '/demo.js', '/mobile-preview.html', '/mobile-preview.js']) {
      await app.open('/');
      const status = await browser.evaluate(async (c: string) => (await fetch(c, { cache: 'no-store' })).status, caminho);
      expect(status, caminho).toBe(404);
    }
  });
});
