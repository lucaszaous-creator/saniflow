import { test } from '@e2e-dev/web';
import { credentials, expect } from 'e2e';

// Entra uma vez com a conta fictícia do servidor local e guarda a sessão.
test.setup('entrar com a conta local', { sessions: ['rt'] }, async ({ app, screen, session }) => {
  const rt = credentials.user('rt');
  await app.open('/portal/');
  await screen.getByRole('textbox', 'E-mail').fill(rt.username);
  await screen.getByRole('textbox', 'Senha').fill(rt.password);
  await screen.getByRole('button', 'Entrar na minha conta').tap();
  await expect(screen.getByRole('navigation', 'Áreas do painel')).toBeVisible();

  // Conta nova não grava nada sem assinatura vigente: ativa a avaliação
  // simulada. Os dois alvos dividem o mesmo servidor, então no segundo a
  // avaliação já existe e o botão vira a troca de plano.
  await app.open('/portal/index.html?plano=essencial#dashboard');
  const assinatura = screen.getByRole('dialog');
  await assinatura.getByRole('checkbox', { name: /ativação é simulada/ }).check();
  await assinatura.getByRole('button', 'Ativar avaliação simulada')
    .or(assinatura.getByRole('button', 'Confirmar troca simulada')).tap();
  await expect(assinatura).toContainText('Nenhuma cobrança');
  await assinatura.getByRole('button', 'Fechar', { exact: false }).first().tap();
  await session.save('rt');
});
