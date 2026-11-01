import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

// Produção, só leitura: abre a landing, as páginas legais, a entrada do portal
// e o pedido de avaliação (o "criar conta" do Bopra), sem enviar nada.
const SITE = 'https://bopra.com.br';
const PORTAL = 'https://app.bopra.com.br/portal/';

// Roda na página: cada link do rodapé (fora mailto) e o status HTTP dele.
const linksDoRodape = async (seletor: string) => {
  const links = [...document.querySelectorAll<HTMLAnchorElement>(`${seletor} a[href]`)]
    .filter((a) => a.protocol === 'https:')
    .map((a) => ({ texto: a.textContent?.trim() ?? '', url: a.href.split('#')[0] }));
  const unicos = [...new Map(links.map((l) => [l.url, l])).values()];
  return Promise.all(unicos.map(async (l) => ({ ...l, status: (await fetch(l.url, { redirect: 'follow', credentials: 'omit' })).status })));
};

const rolarAte = (seletor: string) => document.querySelector(seletor)?.scrollIntoView({ block: 'center' });

describe('produção: páginas públicas', { tags: ['producao'] }, () => {
  test('a landing abre com o título e o rodapé sem link quebrado', async ({ app, browser, screen, agent }) => {
    await browser.emulateMedia({ reducedMotion: 'reduce' });
    await app.open('/');
    await expect(browser).toHaveURL(`${SITE}/`);
    await expect(browser).toHaveTitle('Software de boas práticas e segurança alimentar | Bopra');
    await expect(screen.getByRole('link', 'Começar 14 dias grátis')).toBeVisible();
    await browser.evaluate(rolarAte, '.hero-actions');
    await agent.assert('um botão com o texto "Começar 14 dias grátis" aparece na tela', { vision: 'only' });

    const rodape = await browser.evaluate(linksDoRodape, 'footer');
    expect(rodape.map((l) => l.url)).toEqual(expect.arrayContaining([`${SITE}/guias/`, `${SITE}/privacidade.html`, `${SITE}/termos.html`, `${SITE}/portal/index.html?demo=1`]));
    expect(rodape.filter((l) => l.status !== 200), 'links do rodapé que não respondem 200').toEqual([]);
  });

  for (const p of [
    { caminho: '/privacidade.html', titulo: 'Política de Privacidade | Bopra', h1: 'Política de Privacidade' },
    { caminho: '/termos.html', titulo: 'Termos de Uso do serviço | Bopra', h1: 'Termos de Uso' },
    { caminho: '/es/privacidad.html', titulo: 'Política de Privacidad | Bopra', h1: 'Política de Privacidad' },
    { caminho: '/es/terminos.html', titulo: 'Términos de Uso del servicio | Bopra', h1: 'Términos de Uso' },
  ]) {
    test(`a página legal ${p.caminho} abre com título, h1 e rodapé sem link quebrado`, async ({ app, browser, screen, agent }) => {
      await app.open(p.caminho);
      await expect(browser).toHaveURL(`${SITE}${p.caminho}`);
      await expect(browser).toHaveTitle(p.titulo);
      await expect(screen.getByRole('heading', p.h1, { exact: true })).toBeVisible();
      await browser.evaluate(rolarAte, 'h1');
      await agent.assert(`o título "${p.h1}" aparece em letras grandes na tela`, { vision: 'only' });
      const rodape = await browser.evaluate(linksDoRodape, 'footer');
      expect(rodape.length).toBeGreaterThan(0);
      expect(rodape.filter((l) => l.status !== 200), 'links do rodapé que não respondem 200').toEqual([]);
    });
  }
});

describe('produção: portal sem login', { tags: ['producao'] }, () => {
  test('a entrada do portal pelo site vai para o endereço do portal', async ({ app, browser }) => {
    await app.open(`${SITE}/portal/`);
    await expect(browser).toHaveURL(PORTAL);
  });

  test('a tela de entrar mostra o formulário e o rodapé sem link quebrado', async ({ app, browser, screen, agent }) => {
    await app.open(PORTAL);
    await expect(browser).toHaveURL(PORTAL);
    await expect(browser).toHaveTitle('Área do cliente | Bopra');
    await expect(screen.getByRole('heading', 'Acesse sua operação')).toBeVisible();
    await expect(screen.getByRole('button', 'Entrar na minha conta')).toBeVisible();
    await browser.evaluate(rolarAte, '#portal-login-form');
    await agent.assert('há um botão "Entrar na minha conta" visível na tela', { vision: 'only' });
    const rodape = await browser.evaluate(linksDoRodape, '.entrada-rodape');
    // Os links do portal são relativos (../termos.html): ficam no host do portal,
    // que serve o site inteiro com noindex. Achado da auditoria; aqui só a rota.
    expect(rodape.map((l) => new URL(l.url).pathname)).toEqual(['/termos.html', '/privacidade.html', '/index.html']);
    expect(rodape.filter((l) => l.status !== 200), 'links do rodapé que não respondem 200').toEqual([]);
  });

  test('"Solicite uma avaliação" leva ao pedido de acesso da landing, sem enviar', async ({ app, browser, screen, agent }) => {
    await app.open(PORTAL);
    await screen.getByRole('link', 'Solicite uma avaliação de 14 dias').tap();
    // Fica no host do portal (link relativo ../index.html#contato): achado da auditoria.
    await expect(browser).toHaveURL('https://app.bopra.com.br/index.html#contato');
    await expect(screen.getByRole('button', /Solicitar acesso de avaliação/)).toBeVisible();
    await browser.evaluate(rolarAte, '#contact-form button[type="submit"]');
    await agent.assert('há um botão "Solicitar acesso de avaliação" visível na tela', { vision: 'only' });
  });
});
