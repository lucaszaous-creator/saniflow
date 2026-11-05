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
  await app.open('/portal/index.html?plano=rede#dashboard');
  const assinatura = screen.getByRole('dialog');
  await assinatura.getByRole('checkbox', { name: /ativação é simulada/ }).check();
  await assinatura.getByRole('button', 'Ativar avaliação simulada')
    .or(assinatura.getByRole('button', 'Confirmar troca simulada')).tap();
  await expect(assinatura).toContainText('Nenhuma cobrança');
  await assinatura.getByRole('button', 'Fechar', { exact: false }).first().tap();
  await session.save('rt');
});

// Empresa local com a fatura recusada e acima do limite do plano
// (contaEmTolerancia em api/scripts/localhost-server.mjs). A assinatura já
// nasce no servidor: não há avaliação a ativar.
test.setup('entrar com a conta local em tolerância', { sessions: ['tol'] }, async ({ app, screen, session }) => {
  const tol = credentials.user('tol');
  await app.open('/portal/');
  await screen.getByRole('textbox', 'E-mail').fill(tol.username);
  await screen.getByRole('textbox', 'Senha').fill(tol.password);
  await screen.getByRole('button', 'Entrar na minha conta').tap();
  await expect(screen.getByRole('navigation', 'Áreas do painel')).toBeVisible();
  await session.save('tol');
});

// Empresa local no Chile, em espanhol (tests/idioma-e-pais.e2e.ts). A entrada
// tem limite por conta: os testes usam esta sessão em vez de entrar de novo.
test.setup('entrar com a conta local do Chile', { sessions: ['cl'] }, async ({ app, screen, session }) => {
  const cl = credentials.user('cl');
  await app.open('/portal/');
  await screen.getByRole('textbox', { name: /^(E-mail|Correo electrónico)$/ }).fill(cl.username);
  await screen.getByRole('textbox', { name: /^(Senha|Contraseña)$/ }).fill(cl.password);
  await screen.getByRole('button', { name: /^(Entrar na minha conta|Ingresar a mi cuenta)$/ }).tap();
  await expect(screen.getByRole('navigation', { name: /^Áreas d(o painel|el panel)$/ })).toBeVisible();
  await session.save('cl');
});
