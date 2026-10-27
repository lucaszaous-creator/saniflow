import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

// Espaço demonstrativo: dados fictícios só no navegador, sem conta.
describe('espaço demonstrativo', { tags: ['portal'] }, () => {
  test('abre o Painel do dia com pendências de exemplo', async ({ app, screen }) => {
    await app.open('/portal/');
    await screen.getByRole('button', 'Explorar espaço demonstrativo').tap();
    await expect(screen.getByRole('heading', 'Pendências')).toBeVisible();
    await expect(screen.getByRole('button', 'Encerrar prévia')).toBeVisible();
  });

  test('dar baixa num lote vencido tira ele das pendências', async ({ app, screen }) => {
    await app.open('/portal/');
    await screen.getByRole('button', 'Explorar espaço demonstrativo').tap();
    const pendencias = screen.getByRole('table').first();
    const lote = pendencias.getByRole('row').filter({ hasText: 'Vencido' }).first();
    const nome = (await lote.getByRole('cell').first().textContent())?.split('·')[0].trim() ?? '';
    await lote.getByRole('button', 'Dar baixa', { exact: false }).tap();
    const dialogo = screen.getByRole('dialog');
    await expect(dialogo).toBeVisible();
    await dialogo.getByRole('combobox', 'Motivo').selectOption('Validade vencida');
    await dialogo.getByRole('textbox', 'Observação').fill('Descartado no lixo orgânico, conferido pela RT.');
    await dialogo.getByRole('button', 'Registrar motivo').tap();
    await expect(dialogo).toBeHidden();
    await expect(pendencias.getByRole('row').filter({ hasText: nome })).toHaveCount(0);
  });
});
