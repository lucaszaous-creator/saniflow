import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { readdirSync } from 'node:fs';

// O site institucional é só comercial: nenhum link leva ao portal (nem ao
// login, nem a uma demonstração, que não existe mais). Entrar com e-mail e
// senha fica na entrada do portal.
// Em produção o domínio do site ainda manda o login para o endereço do portal
// (Caddyfile; tests-infra/site-sem-login.e2e.ts).
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const PAGINAS = ['/index.html', '/es/index.html', '/privacidade.html', '/termos.html',
  ...readdirSync('site/guias').filter((nome) => nome.endsWith('.html')).map((nome) => `/guias/${nome}`)];

describe('site sem login', { tags: ['landing', 'portal'] }, () => {
  test('nenhuma página do site leva ao login do portal', async ({ app, browser }) => {
    for (const pagina of PAGINAS) {
      await app.open(pagina);
      const links = await browser.evaluate(() => [...document.querySelectorAll('a[href]')]
        .map((a) => ({ href: (a as HTMLAnchorElement).href, texto: (a.textContent ?? '').replace(/\s+/g, ' ').trim() }))
        .filter((l) => new URL(l.href).pathname.includes('/portal/')));
      expect(links, `${pagina}: link para o portal`).toEqual([]);
      const textos = await browser.evaluate(() => [...document.querySelectorAll('a')].map((a) => (a.textContent ?? '').trim()));
      for (const proibido of ['Entrar', 'Entrar no portal', 'Área do cliente', 'Área de clientes']) {
        expect(textos, `${pagina} ainda tem "${proibido}"`).not.toContain(proibido);
      }
      expect(textos.some((t) => t.startsWith('Já tenho conta')), `${pagina} ainda tem "Já tenho conta"`).toBe(false);
    }
  });

  test('a entrada do portal é só e-mail e senha', async ({ app, screen }) => {
    await app.open('/portal/');
    await expect(screen.getByRole('button', 'Entrar na minha conta', { exact: false })).toBeVisible();
    await expect(screen.getByRole('textbox', 'E-mail')).toBeVisible();
    await expect(screen.getByRole('button', 'Explorar espaço demonstrativo')).toHaveCount(0);
  });

  test('a entrada troca para espanhol e lembra a escolha', async ({ app, screen }) => {
    await app.open('/portal/');
    await screen.getByRole('button', 'ES').tap();
    await expect(screen.getByRole('heading', 'Accede a tu operación')).toBeVisible();
    await expect(screen.getByRole('button', 'Ingresar a mi cuenta')).toBeVisible();
    await expect(screen.getByRole('link', 'Términos de uso')).toHaveAttribute('href', '../es/terminos.html');
    await app.open('/portal/');
    await expect(screen.getByRole('heading', 'Accede a tu operación')).toBeVisible();
    await screen.getByRole('button', 'PT').tap();
    await expect(screen.getByRole('heading', 'Acesse sua operação')).toBeVisible();
  });

  test('o Jev vê a entrada do portal com e-mail, senha e o botão de entrar', { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, screen, agent, browser }) => {
    await app.open('/portal/');
    await expect(screen.getByRole('textbox', 'E-mail')).toBeVisible();
    await browser.evaluate(() => document.querySelector('.entrada-formulario')?.scrollIntoView({ block: 'center' }));
    await agent.assert('o formulário de entrada mostra os campos "E-mail" e "Senha" e o botão azul "Entrar na minha conta"', { vision: 'only' });
  });
});
