import { describe, test } from '@e2e-dev/web';
import { mkdir, writeFile } from 'node:fs/promises';

// Mapa da vitrine de aparelhos da landing: de onde vem cada tela (imagem, iframe
// ou HTML) e quais cores ela usa. Resultado em .e2e/mapa-android.json.
describe('mapa da vitrine de aparelhos', { tags: ['mapa'] }, () => {
  test('registra a origem e as cores das telas de celular', async ({ app, browser }) => {
    const mapa: Record<string, unknown> = {};
    for (const pagina of ['/', '/es/']) {
      await app.open(pagina);
      mapa[pagina] = await browser.evaluate(() => {
        const alvo = [...document.querySelectorAll<HTMLElement>('*')].find((el) => /^\s*android/i.test(el.textContent ?? '') && el.children.length === 0);
        const secao = alvo?.closest('section') ?? null;
        const midias = secao ? [...secao.querySelectorAll<HTMLElement>('img, iframe, picture source, svg')].map((m) => ({
          tag: m.tagName.toLowerCase(), src: m.getAttribute('src') ?? m.getAttribute('srcset') ?? '', alt: m.getAttribute('alt') ?? m.getAttribute('title') ?? '',
          classe: String(m.getAttribute('class') ?? ''), w: Math.round(m.getBoundingClientRect().width), h: Math.round(m.getBoundingClientRect().height),
        })) : [];
        return { secao: secao ? { id: secao.id, classe: secao.className } : null, legenda: alvo?.parentElement?.textContent?.trim().slice(0, 160), midias };
      });
    }
    await mkdir('.e2e', { recursive: true });
    await writeFile('.e2e/mapa-android.json', JSON.stringify(mapa, null, 1));
  });
});
