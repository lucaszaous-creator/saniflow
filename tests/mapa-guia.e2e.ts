import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { mkdir, writeFile } from 'node:fs/promises';

// Mapeamento TEMPORÁRIO para o guia de primeiro acesso: abre cada área do menu
// com a sessão rt e registra os controles visíveis da área (botões, filtros,
// abas, buscas) em .e2e/mapa-guia-<alvo>.json; o Jev confere na tela o
// primeiro botão de ação de cada área principal.
const PRINCIPAIS = ['dashboard', 'routines', 'issues', 'actions', 'agenda', 'reports', 'lots', 'temperatures', 'documents', 'units', 'products', 'team'];

test('mapa dos controles de cada área', { session: 'rt', timeout: 600_000 }, async ({ app, screen, agent, browser, platform }) => {
  await app.open('/portal/#dashboard');
  await expect(screen.getByRole('navigation', 'Áreas do painel')).toBeAttached();
  const alvo = await browser.evaluate(() => (window.innerWidth < 800 ? 'celular' : 'desktop'));
  const vistas: string[] = await browser.evaluate(() =>
    [...document.querySelectorAll('.primary-nav .nav-item[data-view]')].filter((n) => !(n as HTMLElement).hidden).map((n) => (n as HTMLElement).dataset.view!),
  );
  const mapa: Record<string, unknown> = {};
  for (const vista of vistas) {
    await browser.goto(`/portal/#${vista}`);
    await expect.poll(() => browser.evaluate(() => location.hash)).toBe(`#${vista}`);
    await expect(browser.locator('#view-root [data-area-carregando]')).toHaveCount(0);
    await expect(browser.locator('#view-root h1')).toBeVisible();
    const controles = await browser.evaluate(() => {
      const raiz = document.getElementById('view-root')!;
      const visivel = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
      return [...raiz.querySelectorAll('button, a[href], select, input, [role="tab"], [role="searchbox"]')].filter(visivel).slice(0, 40).map((el) => {
        const h = el as HTMLElement;
        const r = h.getBoundingClientRect();
        const secao = h.closest('section, .page-header, header, form');
        return {
          tag: h.tagName.toLowerCase(), tipo: (h as HTMLInputElement).type || '', role: h.getAttribute('role') || '',
          texto: (h.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 60), aria: h.getAttribute('aria-label') || '',
          acao: h.dataset.action || '', nome: h.getAttribute('name') || '', dados: Object.keys(h.dataset).join(','),
          classe: h.className && typeof h.className === 'string' ? h.className.slice(0, 60) : '',
          secao: secao ? `${secao.tagName.toLowerCase()}.${(secao as HTMLElement).className}`.slice(0, 60) : '',
          y: Math.round(r.top + scrollY), x: Math.round(r.left),
        };
      });
    });
    const titulo = await browser.evaluate(() => document.querySelector('#view-root h1')?.textContent?.trim() || '');
    mapa[vista] = { titulo, controles };
    if (PRINCIPAIS.includes(vista)) {
      const primeiro = controles.find((c: any) => c.tag === 'button' && c.texto && c.y < 900 && /^(Registrar|Nova|Novo|Adicionar|Iniciar|Convidar|Gerar|Enviar|Criar|Abrir)/.test(c.texto));
      if (primeiro) {
        await browser.evaluate((t: string) => [...document.querySelectorAll('#view-root button')].find((b) => (b as HTMLElement).innerText.trim().replace(/\s+/g, ' ').startsWith(t))?.scrollIntoView({ block: 'center' }), primeiro.texto);
        await agent.assert(`a área "${titulo}" mostra um botão "${primeiro.texto}"`, { vision: 'only' });
      } else {
        await browser.evaluate(() => document.querySelector('#view-root h1')?.scrollIntoView({ block: 'start' }));
        await agent.assert(`o título "${titulo}" aparece no alto da área`, { vision: 'only' });
      }
    }
  }
  await mkdir('.e2e', { recursive: true });
  await writeFile(`.e2e/mapa-guia-${alvo}.json`, JSON.stringify({ platform, mapa }, null, 2));
});
