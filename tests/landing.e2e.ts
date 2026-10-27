import { beforeEach, describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

describe('landing', { tags: ['site'] }, () => {
  beforeEach(async ({ app }) => {
    await app.open('/');
  });

  test('não rola para o lado', async ({ browser }) => {
    const sobra = await browser.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(sobra).toBeLessThanOrEqual(0);
  });

  test('todo link de âncora aponta para uma seção que existe', async ({ browser }) => {
    const quebrados = await browser.evaluate(() =>
      [...document.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')]
        .map(link => link.getAttribute('href') ?? '')
        .filter(href => href.length > 1 && !document.getElementById(decodeURIComponent(href.slice(1)))),
    );
    expect(quebrados).toEqual([]);
  });

  test('mostra os três planos com o preço do catálogo', async ({ screen }) => {
    const planos = screen.getByRole('region', 'Um preço por organização, sempre visível');
    for (const [nome, preco] of [['Essencial', 'R$ 99'], ['Profissional', 'R$ 249'], ['Rede', 'R$ 599']]) {
      await expect(planos.getByRole('heading', nome)).toBeVisible();
      await expect(planos.getByText(preco, { exact: false }).first()).toBeVisible();
    }
  });

  test('escolher um plano preenche o pedido de acesso', async ({ screen }) => {
    await screen.getByRole('link', 'Começar com Profissional').tap();
    await expect(screen.getByRole('combobox', 'Plano de interesse')).toHaveValue('profissional');
  });

  test('o pedido de acesso aponta o campo que falta', async ({ screen }) => {
    const enviar = screen.getByRole('button', 'Solicitar acesso de avaliação');
    await enviar.tap();
    await expect(screen.getByRole('alert')).toHaveText('Informe seu nome.');
    await expect(screen.getByRole('textbox', 'Nome')).toBeFocused();

    await screen.getByRole('textbox', 'Nome').fill('Ana Lima');
    await screen.getByRole('textbox', 'E-mail profissional').fill('ana@');
    await enviar.tap();
    await expect(screen.getByRole('alert')).toHaveText('Informe um e-mail válido para receber o acesso.');
    await expect(screen.getByRole('textbox', 'E-mail profissional')).toHaveAttribute('aria-invalid', 'true');
  });

  test('os guias abrem a partir da landing', async ({ screen, browser }) => {
    await screen.getByRole('link', 'Ver todos os guias →').tap();
    await expect(browser).toHaveURL(/\/guias\/(index\.html)?$/);
    await expect(screen.getByRole('heading', { level: 1 })).toBeVisible();
  });

  test('o menu do celular abre e fecha', async ({ screen, browser }) => {
    const largura = await browser.evaluate(() => window.innerWidth);
    test.skip(largura > 900, 'o menu recolhido só existe em tela estreita');
    const menu = screen.getByRole('button', 'Abrir menu');
    await menu.tap();
    const nav = screen.getByRole('navigation', 'Navegação móvel');
    await expect(nav).toBeVisible();
    await nav.getByRole('link', 'Planos').tap();
    await expect(nav).toBeHidden();
    await expect(browser).toHaveURL(/#planos$/);
  });
});
