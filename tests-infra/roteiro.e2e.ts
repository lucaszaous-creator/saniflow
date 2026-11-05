import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { readFile } from 'node:fs/promises';

// Roteiro da visita na instalação real (PostgreSQL próprio): duas visitas
// seguidas respondem o mesmo item. O banco identifica a resposta por visita e
// item, então a segunda não pode colidir com a primeira. A rodada de
// tests-infra faz 4 logins, abaixo do limite de 5 a cada 15 minutos por IP.
const CONTA = process.env.BOPRA_CONTA_TESTE || 'tmp/teste-local/etc/conta-teste.json';

describe('roteiro da visita (instalação real)', { tags: ['infra'] }, () => {
  test('o mesmo item é respondido em duas visitas seguidas', async ({ app, screen, browser }) => {
    const conta = JSON.parse(await readFile(CONTA, 'utf8')) as { email: string; senha: string };
    await app.open('/portal/');
    await screen.getByRole('textbox', 'E-mail').fill(conta.email);
    await screen.getByRole('textbox', 'Senha').fill(conta.senha);
    await screen.getByRole('button', 'Entrar na minha conta').tap();
    await expect(screen.getByRole('navigation', 'Áreas do painel')).toBeVisible();
    // "Novo check-in" só aparece para quem grava visitas em alguma unidade: o
    // teste garante a sua, em vez de depender da que outro teste cadastra.
    const temUnidade = await browser.evaluate(async () => {
      const r = await fetch('/v1/portal/snapshot', { credentials: 'include', headers: { Accept: 'application/json' } });
      return ((await r.json().catch(() => null))?.dados?.units?.length ?? 0) > 0;
    });
    if (!temUnidade) {
      await app.open('/portal/#units');
      await screen.getByRole('button', 'Nova unidade').tap();
      const nova = screen.getByRole('dialog');
      await nova.getByRole('textbox', 'Nome da unidade').fill(`Unidade Roteiro ${Date.now().toString(36).slice(-4).toUpperCase()}`);
      await nova.getByRole('textbox', 'Município').fill('São Paulo');
      await nova.getByRole('combobox', 'UF').selectOption('SP');
      await nova.getByRole('button', 'Salvar unidade').tap();
      await expect(nova).toBeHidden();
    }
    for (const rodada of [1, 2]) {
      await app.open(`/portal/?r=${Date.now()}#routines`);
      await screen.getByRole('button', 'Novo check-in').tap();
      const checkin = screen.getByRole('dialog', 'Registrar início de check-in');
      // Com modelos da organização, a RDC 216 (modelo do sistema) continua a primeira opção.
      await expect(checkin.getByRole('combobox', 'Modelo de visita')).toHaveValue('roteiro-rdc216');
      await checkin.getByRole('button', 'Iniciar check-in').tap();
      const linha = screen.getByRole('row').filter({ hasText: '0 respostas registradas' }).first();
      await linha.getByRole('button', 'Abrir visita →').tap();
      await screen.getByRole('button', 'Preencher ou corrigir item').tap();
      const item = screen.getByRole('dialog', 'Responder item do checklist');
      await item.getByRole('combobox', 'Item do roteiro').selectOption({ index: 0 });
      await item.getByRole('combobox', 'Resultado').selectOption('Conforme');
      await item.getByRole('button', 'Salvar resposta').tap();
      await expect(item, `visita ${rodada}`).toBeHidden();
    }
  });
});
