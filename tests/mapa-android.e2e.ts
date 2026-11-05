import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { mkdir, writeFile } from 'node:fs/promises';

// Mapa da vitrine de aparelhos da landing: de onde vem cada tela (captura,
// iframe ou HTML) e com que legenda. Resultado em .e2e/mapa-android.json.
// Desde 05/11/2026 as telas são capturas reais do app iOS (site/screens/ios);
// a vitrine não tem mais iframe de prévia nem aparelho desenhado.
describe('mapa da vitrine de aparelhos', { tags: ['mapa'] }, () => {
  test('registra a origem e a legenda das telas de celular', async ({ app, browser }) => {
    const mapa: Record<string, unknown> = {};
    for (const pagina of ['/', '/es/']) {
      await app.open(pagina);
      const vitrine = await browser.evaluate(() => {
        const secoes = [document.querySelector('.hero'), document.getElementById('app')].filter((s): s is HTMLElement => s !== null);
        return secoes.map((secao) => ({
          secao: secao.id || secao.className,
          legendas: [...secao.querySelectorAll('figcaption')].map((f) => f.textContent?.trim() ?? ''),
          midias: [...secao.querySelectorAll<HTMLElement>('img, iframe')].map((m) => ({
            tag: m.tagName.toLowerCase(), src: m.getAttribute('src') ?? '', alt: m.getAttribute('alt') ?? m.getAttribute('title') ?? '',
            w: Math.round(m.getBoundingClientRect().width), h: Math.round(m.getBoundingClientRect().height),
          })),
        }));
      });
      mapa[pagina] = vitrine;
      const midias = vitrine.flatMap((s) => s.midias);
      expect(midias.filter((m) => m.tag === 'iframe')).toEqual([]);
      expect(midias.filter((m) => /screens\/ios\/.+\.webp$/.test(m.src)).length).toBe(3);
    }
    await mkdir('.e2e', { recursive: true });
    await writeFile('.e2e/mapa-android.json', JSON.stringify(mapa, null, 1));
  });
});
