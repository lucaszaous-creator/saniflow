import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

// Painel · nota do dia por unidade, semáforo da carteira e tendência de 30 dias
// (docs/plano-ondas-1-4.md, item 3). A nota vem calculada da API
// (api/src/nota-do-dia.js); o portal só desenha.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);

describe('painel: nota do dia por unidade', { tags: ['portal', 'painel', 'nota-do-dia'], session: 'rt' }, () => {
  test('a tabela de unidades traz a nota do dia com o rótulo do semáforo', async ({ app, screen, browser }) => {
    await app.open('/portal/#dashboard');
    await expect(screen.getByRole('heading', 'Situação por unidade')).toBeVisible();
    await expect(screen.getByRole('columnheader', 'NOTA DO DIA')).toBeVisible();
    const celulas = await browser.evaluate(() => [...document.querySelectorAll('.daily-cell')].map((c) => ({
      valor: Number(c.querySelector('.daily-value b')?.textContent),
      rotulo: c.querySelector('.daily-value small')?.textContent,
    })));
    expect(celulas.length).toBeGreaterThan(0);
    for (const c of celulas) {
      expect(c.valor).toBeGreaterThanOrEqual(0);
      expect(c.valor).toBeLessThanOrEqual(100);
      expect(['Em dia', 'Atenção', 'Crítica']).toContain(c.rotulo);
    }
    // O semáforo do cabeçalho soma o mesmo número de unidades da tabela.
    const soma = await browser.evaluate(() => [...document.querySelectorAll('[aria-label="Semáforo da carteira hoje"] .status-pill')]
      .reduce((s, p) => s + Number.parseInt(p.textContent || '0', 10), 0));
    expect(soma).toBe(celulas.length);
  });

  test('o Jev vê a nota e o semáforo na tabela', { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, screen, agent, browser }) => {
    await app.open('/portal/#dashboard');
    await expect(screen.getByRole('heading', 'Situação por unidade')).toBeVisible();
    // O portal rola suave (scroll-behavior: smooth): a rolagem do teste é instantânea, para o Jev ver a tela já parada.
    await browser.evaluate(() => document.querySelector('.daily-cell')?.scrollIntoView({ block: 'center', behavior: 'instant' }));
    // O Jev confere o que a primeira linha mostra de fato (a nota muda com o que a suíte registrou no dia).
    const primeira = await browser.evaluate(() => {
      const c = document.querySelector('.daily-cell');
      return { valor: c?.querySelector('.daily-value b')?.textContent?.trim() ?? '', rotulo: c?.querySelector('.daily-value small')?.textContent?.trim() ?? '' };
    });
    expect(primeira.valor).toMatch(/^\d{1,3}$/);
    expect(['Em dia', 'Atenção', 'Crítica']).toContain(primeira.rotulo);
    await agent.assert(`na tabela "Situação por unidade" há uma coluna "NOTA DO DIA"; na primeira linha, essa coluna mostra o número "${primeira.valor}" e, logo abaixo dele, a palavra "${primeira.rotulo}"`, { vision: 'only' });
  });
});
