import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { lerEstado } from './apoio/estado';

// Tolerância de 7 dias e plano menor que o uso (docs/planos-e-precos.md), com a
// empresa local em tolerância (contaEmTolerancia em api/scripts/localhost-server.mjs):
// a fatura do Essencial foi recusada 2 dias antes de o servidor subir e ela tem
// 2 unidades para o limite de 1. A conta principal (`rt`) não muda de assinatura.
// Só passos exatos, sem o Jev.

const ORGANIZACAO = '7a2e3b50-6c1f-4d2a-9b61-1d5e2f3a4b01';

// O prazo que o servidor guardou: 7 dias depois da recusa, no formato do aviso.
async function prazo(): Promise<string> {
  const estado = await lerEstado();
  const assinatura = estado.organizations.find((org: { id: string }) => org.id === ORGANIZACAO).subscription;
  const ate = Math.min(assinatura.past_due_since, assinatura.current_period_end) + 7 * 86400;
  return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(new Date(ate * 1000));
}

describe('assinatura com pagamento pendente', { tags: ['portal', 'assinatura'], session: 'tol' }, () => {
  test('a faixa da conta e a tela Assinatura mostram até quando regularizar e o limite do plano', async ({ app, screen, browser }) => {
    const aviso = `Pagamento pendente. Regularize até ${await prazo()} para não bloquear novos registros.`;
    await app.open(`/portal/?r=${Date.now()}#dashboard`);

    // Faixa da conta, acima das áreas: o aviso calmo e o caminho para a assinatura.
    const faixa = screen.getByRole('status').filter({ hasText: 'Regularize até' }).first();
    await expect(faixa).toBeVisible();
    await expect(browser.locator('#plan-banner p')).toHaveText(aviso);
    await faixa.getByRole('button', 'Ver assinatura').tap();

    const janela = screen.getByRole('dialog', 'Assinatura');
    const tolerancia = browser.locator('dialog[open] [data-billing-grace]');
    await tolerancia.scrollIntoView();
    await expect(tolerancia).toHaveText(aviso);
    await expect(janela).toContainText('Pagamento pendente');

    // Plano menor que o uso: ninguém é desativado, só o que é novo fica bloqueado.
    const limite = browser.locator('dialog[open] [data-billing-over-limit]');
    await limite.scrollIntoView();
    await expect(limite).toHaveText('Sua equipe está acima do limite do plano. Ninguém perde o acesso, mas novos membros e unidades ficam bloqueados até caber no plano.');
    await expect(browser.locator('dialog[open] [data-billing-usage]')).toHaveText('Uso atual: 2 unidades e 1 membros · limite 1 / 3.');

    // Cores só dos tokens do design system: âmbar claro (atencaoFundo) no aviso
    // de pagamento e azul de informação (infoFundo) no de limite.
    const fundos = await browser.evaluate(() => ['[data-billing-grace]', '[data-billing-over-limit]']
      .map((seletor) => getComputedStyle(document.querySelector(seletor) as Element).backgroundColor));
    expect(fundos).toEqual(['rgb(255, 244, 223)', 'rgb(234, 241, 248)']);
    await janela.getByRole('button', 'Fechar').first().tap();
    await expect(janela).toBeHidden();
  });
});
