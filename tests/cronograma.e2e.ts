import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

// Cronograma de implantação por cliente (docs/varredura-concorrentes-2026-10-28.md, G4).
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const unico = () => Math.random().toString(36).slice(2, 6).toUpperCase();

async function clienteNovo(app: any, screen: any, browser: any, nome: string) {
  await app.open('/portal/#clients');
  await expect(screen.getByRole('heading', 'Clientes e contratos')).toBeVisible();
  await browser.evaluate(async (n: string) => {
    await (window as any).SaniflowPortalApi.saveManagement('clientes', crypto.randomUUID(), 0, { nome: n, unidades: [] });
  }, nome);
  await app.open(`/portal/?r=${Date.now()}#clients`);
  const linha = screen.getByRole('row').filter({ hasText: nome });
  await linha.getByRole('button', 'Detalhes →').tap();
}

describe('clientes: cronograma de implantação', { tags: ['portal', 'gestao', 'cronograma'], session: 'rt' }, () => {
  test('montar o cronograma padrão, concluir uma etapa e ver o progresso na tabela', async ({ app, screen, browser }) => {
    const nome = `Cliente Implantação ${unico()}`;
    await clienteNovo(app, screen, browser, nome);
    const dialogo = screen.getByRole('dialog', nome);
    await dialogo.getByRole('button', 'Montar cronograma padrão').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Cronograma montado' }).first()).toBeVisible();
    const aberto = screen.getByRole('dialog', nome);
    await expect(aberto.getByRole('heading', 'Implantação · 0 de 7')).toBeVisible();
    await aberto.getByRole('checkbox', 'Diagnóstico inicial da unidade').check();
    await expect(screen.getByRole('status').filter({ hasText: 'Etapa concluída' }).first()).toBeVisible();
    await expect(screen.getByRole('dialog', nome).getByRole('heading', 'Implantação · 1 de 7')).toBeVisible();
    await expect(screen.getByRole('dialog', nome).getByText(/^Concluída em \d{2}\/\d{2}\/\d{4}/).first()).toBeVisible();
    await app.open(`/portal/?r=${Date.now()}#clients`);
    await expect(screen.getByRole('row').filter({ hasText: nome }).getByText('Implantação: 1 de 7')).toBeVisible();
  });

  test('o Jev vê as etapas do cronograma com prazo', { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, screen, browser, agent }) => {
    const nome = `Cliente Jev ${unico()}`;
    await clienteNovo(app, screen, browser, nome);
    await screen.getByRole('dialog', nome).getByRole('button', 'Montar cronograma padrão').tap();
    await expect(screen.getByRole('dialog', nome).getByRole('heading', 'Implantação · 0 de 7')).toBeVisible();
    await browser.evaluate(() => document.querySelector('dialog[open] .impl-list')?.scrollIntoView({ block: 'start' }));
    await agent.assert('há uma lista de etapas com caixas de marcar, entre elas "Manual de Boas Práticas", cada uma com a palavra "Prazo" e uma data', { vision: 'only' });
  });
});
