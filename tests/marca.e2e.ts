import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { mkdir, writeFile } from 'node:fs/promises';

// Inventário da marca: onde o logo, o ícone e o nome aparecem no site e no portal,
// lido do que o navegador renderiza. O resultado vai para .e2e/inventario-marca.json
// e orienta a troca de marca; a marca no topo é conferida com localizador exato.

// Roda na página: cada uso da marca, com o que é e onde está.
const usosDaMarca = () => {
  const usos: Array<Record<string, string | number>> = [];
  const onde = (el: Element) => {
    const r = el.getBoundingClientRect();
    const h = el.closest('header, footer, nav, main, aside, dialog');
    return { regiao: h ? h.tagName.toLowerCase() + (h.className ? '.' + String(h.className).split(' ')[0] : '') : 'body', x: Math.round(r.x), y: Math.round(r.y + scrollY), w: Math.round(r.width), h: Math.round(r.height) };
  };
  document.querySelectorAll<HTMLImageElement>('img').forEach((img) => {
    const src = img.getAttribute('src') ?? '';
    if (/bopra-mark|bopra-logotipo|bopra-simbolo|bopra-app-icon|mascot/i.test(src)) usos.push({ tipo: 'img', src, alt: img.alt, natural: img.naturalHeight ? +(img.naturalWidth / img.naturalHeight).toFixed(2) : 0, ...onde(img) });
  });
  document.querySelectorAll<HTMLElement>('.brand, [class*="brand"]').forEach((el) => {
    usos.push({ tipo: 'marca', classe: el.className, texto: el.textContent?.trim().slice(0, 40) ?? '', ...onde(el) });
  });
  document.querySelectorAll<HTMLLinkElement>('link[rel*="icon"], link[rel="manifest"]').forEach((l) => usos.push({ tipo: l.rel, href: l.getAttribute('href') ?? '', regiao: 'head', x: 0, y: 0, w: 0, h: 0 }));
  document.querySelectorAll('script[type="application/ld+json"]').forEach((s) => {
    const m = (s.textContent ?? '').match(/"logo"\s*:\s*(\{[^}]*\}|"[^"]*")/g) ?? [];
    m.forEach((logo) => usos.push({ tipo: 'json-ld logo', valor: logo.slice(0, 120), regiao: 'head', x: 0, y: 0, w: 0, h: 0 }));
  });
  const css = [...document.styleSheets].flatMap((sh) => { try { return [...sh.cssRules].map((r) => r.cssText); } catch { return []; } })
    .filter((t) => /bopra-mark|bopra-app-icon|mascot/.test(t)).map((t) => t.slice(0, 160));
  css.forEach((regra) => usos.push({ tipo: 'css', valor: regra, regiao: 'css', x: 0, y: 0, w: 0, h: 0 }));
  return { titulo: document.title, usos };
};

const PAGINAS = ['/', '/es/', '/guias/', '/guias/manual-de-boas-praticas.html', '/es/guias/', '/demo.html', '/mobile-preview.html', '/portal/'];
const AREAS = ['dashboard', 'temperatures', 'team'];

describe('inventário da marca', { tags: ['marca', 'mapa'] }, () => {
  test('registra onde a marca aparece no site e no portal', { session: 'rt' }, async ({ app, browser }) => {
    const inventario: Record<string, unknown> = {};
    for (const pagina of PAGINAS) {
      await app.open(pagina);
      inventario[pagina] = await browser.evaluate(usosDaMarca);
    }
    for (const area of AREAS) {
      await app.open(`/portal/#${area}`);
      inventario[`/portal/#${area}`] = await browser.evaluate(usosDaMarca);
    }
    await mkdir('.e2e', { recursive: true });
    await writeFile('.e2e/inventario-marca.json', JSON.stringify(inventario, null, 1));
    const total = Object.values(inventario).reduce((n, p) => n + (p as { usos: unknown[] }).usos.length, 0);
    expect(total).toBeGreaterThan(0);
    // Nenhuma imagem da marca esmagada: a proporção na tela é a do arquivo.
    type Uso = { tipo: string; src?: string; w: number; h: number; natural?: number };
    const esmagadas = Object.entries(inventario).flatMap(([pagina, p]) =>
      (p as { usos: Uso[] }).usos
        
        .filter((u) => u.tipo === 'img' && !/mascot/.test(u.src ?? '') && u.w > 0 && u.h > 0 && u.natural && Math.abs(u.w / u.h - u.natural) > 0.1)
        .map((u) => `${pagina} ${u.src} ${u.w}x${u.h} (arquivo ${u.natural})`),
    );
    expect(esmagadas, 'marca esmagada').toEqual([]);
  });

  // O Jev não decide sobre o logotipo, nem ampliado 4x (p entre 0,46 e 0,73 em
  // 28/10/2026, com a captura nítida): é detalhe pequeno demais para ele. A marca
  // no topo é conferida com localizador exato; a captura fica como prova.
  test('a marca aparece inteira no topo da landing e do menu do portal', { session: 'rt' }, async ({ app, browser }) => {
    const topo = (seletor: string) => {
      document.querySelector<HTMLElement>('.broto-widget')?.setAttribute('hidden', '');
      const botao = document.querySelector<HTMLElement>('.menu-button');
      if (seletor.includes('portal') && botao?.checkVisibility()) botao.click();
      const img = document.querySelector<HTMLImageElement>(seletor);
      if (!img) return null;
      const r = img.getBoundingClientRect();
      return { carregou: img.complete && img.naturalWidth > 0, alt: img.alt, x: r.x, y: r.y, w: r.width, h: r.height, natural: img.naturalWidth / img.naturalHeight };
    };
    for (const [pagina, seletor] of [['/', 'header .brand img'], ['/portal/#dashboard', '.portal-brand img']] as const) {
      await app.open(pagina);
      await expect.poll(() => browser.evaluate(topo, seletor).then((m) => m?.carregou), { message: `${pagina}: logotipo carregou` }).toBe(true);
      const m = (await browser.evaluate(topo, seletor))!;
      expect(m.alt).toBe('Bopra');
      expect(m.h, `${pagina}: altura`).toBeGreaterThanOrEqual(22);
      expect(Math.abs(m.w / m.h - m.natural), `${pagina}: proporção`).toBeLessThan(0.1);
      expect(m.y, `${pagina}: no topo`).toBeLessThan(80);
    }
  });
});
