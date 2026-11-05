import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

// Na instalação real (Caddy), o domínio do site não abre o login: a entrada do
// portal vai para o endereço do portal. Não há demonstração pública
// (05/11/2026): os endereços antigos da demonstração, da prévia embutida do app
// e do portal com ?demo= voltam para o início do site com 301, para link
// compartilhado não dar 404 (infra/deploy/Caddyfile).
describe('site sem login (instalação real)', { tags: ['infra'] }, () => {
  test('o login pelo domínio do site vai para o endereço do portal', async ({ app, browser }) => {
    await app.open('https://bopra.localhost/portal/');
    await expect.poll(() => browser.evaluate(() => location.host)).toBe('app.bopra.localhost');
  });

  test('os endereços antigos da demonstração respondem 301 para o início do site', async ({ app, browser }) => {
    await app.open('https://bopra.localhost/');
    const respostas = await browser.evaluate(async () => {
      const caminhos = ['/demo.html', '/demo.js', '/mobile-preview.html', '/mobile-preview.js', '/portal/index.html?demo=1', '/portal/?demo=1#lots'];
      return Promise.all(caminhos.map(async (caminho) => {
        const r = await fetch(caminho, { redirect: 'manual', cache: 'no-store' });
        return { caminho, tipo: r.type, status: r.status };
      }));
    });
    // fetch com redirect "manual" esconde o status (opaqueredirect); a navegação abaixo confere o destino.
    for (const r of respostas) expect(r.tipo, r.caminho).toBe('opaqueredirect');
    for (const caminho of ['/demo.html', '/mobile-preview.html', '/portal/index.html?demo=1']) {
      await app.open(`https://bopra.localhost${caminho}`);
      await expect.poll(() => browser.evaluate(() => `${location.host}${location.pathname}${location.search}`)).toBe('bopra.localhost/');
    }
    await app.open('https://app.bopra.localhost/portal/?demo=1');
    await expect.poll(() => browser.evaluate(() => `${location.host}${location.pathname}${location.search}`)).toBe('bopra.localhost/');
  });
});
