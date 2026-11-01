import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

// Na instalação real (Caddy), o domínio do site não abre o login: a entrada do
// portal sem ?demo=1 vai para o endereço do portal, e a demonstração continua
// no site.
describe('site sem login (instalação real)', { tags: ['infra'] }, () => {
  test('o login pelo domínio do site vai para o endereço do portal', async ({ app, browser }) => {
    await app.open('https://bopra.localhost/portal/');
    await expect.poll(() => browser.evaluate(() => location.host)).toBe('app.bopra.localhost');
  });

  test('a demonstração continua no domínio do site', async ({ app, screen, browser }) => {
    await app.open('https://bopra.localhost/portal/index.html?demo=1');
    await expect(screen.getByRole('button', 'Encerrar prévia')).toBeVisible();
    expect(await browser.evaluate(() => location.host)).toBe('bopra.localhost');
  });
});
