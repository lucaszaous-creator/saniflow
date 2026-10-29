import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

// Configurações · avisos por e-mail (docs/plano-ondas-1-4.md, item 2). Cada
// pessoa liga e desliga o que recebe, a escolha sobrevive a recarregar, e a
// gestão vê a prévia do resumo semanal com os mesmos números do e-mail.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const marcado = (browser: any, chave: string) =>
  browser.evaluate((c: string) => (document.querySelector(`[data-alert="${c}"]`) as HTMLInputElement | null)?.checked ?? null, chave);

describe('configurações: avisos por e-mail', { tags: ['portal', 'configuracoes', 'avisos'], session: 'rt' }, () => {
  test('a pessoa desliga o resumo da semana, recarrega e a escolha continua', async ({ app, screen, browser }) => {
    await app.open('/portal/#settings');
    await expect(screen.getByRole('heading', 'Avisos por e-mail')).toBeVisible();
    await expect(screen.getByRole('switch', 'Temperatura fora da faixa')).toBeVisible();
    await expect(screen.getByRole('switch', 'Validades do dia')).toBeVisible();
    expect(await marcado(browser, 'semanal')).toBe(true);
    try {
      await screen.getByText('Resumo da semana', { exact: true }).tap();
      await expect(screen.getByRole('status').filter({ hasText: 'Resumo da semana: você não vai mais receber' }).first()).toBeVisible();
      await app.open('/portal/#settings');
      await expect(screen.getByRole('heading', 'Avisos por e-mail')).toBeVisible();
      await expect(screen.getByRole('switch', 'Resumo da semana')).toBeVisible();
      expect(await marcado(browser, 'semanal')).toBe(false);
      expect(await marcado(browser, 'temperatura')).toBe(true);
    } finally {
      if ((await marcado(browser, 'semanal')) === false) {
        await screen.getByText('Resumo da semana', { exact: true }).tap();
        await expect(screen.getByRole('status').filter({ hasText: 'Resumo da semana: você vai receber' }).first()).toBeVisible();
      }
    }
  });

  test('a gestão vê a prévia do próximo resumo com assunto e números', async ({ app, screen }) => {
    await app.open('/portal/#settings');
    await expect(screen.getByText(/^Prévia do próximo resumo · semana de \d{2}\/\d{2} a \d{2}\/\d{2}$/)).toBeVisible();
    await expect(screen.getByText(/^Semana \d{2}\/\d{2} a \d{2}\/\d{2} em /)).toBeVisible();
    await expect(screen.getByText('Visitas encerradas', { exact: true })).toBeVisible();
    await expect(screen.getByText('Fora da faixa sem ação', { exact: true })).toBeVisible();
    await expect(screen.getByRole('heading', 'Onde agir primeiro')).toBeVisible();
  });

  test('o Jev vê as três chaves e a prévia do e-mail', { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, screen, agent, browser }) => {
    await app.open('/portal/#settings');
    await expect(screen.getByRole('heading', 'Avisos por e-mail')).toBeVisible();
    await browser.evaluate(() => document.querySelector('.alerts-settings')?.scrollIntoView({ block: 'start' }));
    await agent.assert('abaixo do título "Avisos por e-mail" há três chaves liga/desliga, com os rótulos "Temperatura fora da faixa", "Validades do dia" e "Resumo da semana"', { vision: 'only' });
    await browser.evaluate(() => document.querySelector('.digest-mail')?.scrollIntoView({ block: 'center' }));
    await agent.assert('há um quadro branco com o rótulo pequeno "Assunto" e, logo abaixo dele, um texto em negrito que começa com "Semana"', { vision: 'only' });
  });
});
