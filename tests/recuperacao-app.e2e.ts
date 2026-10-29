import { test } from '@e2e-dev/web';
import { expect } from 'e2e';

// O link de recuperação pedido pelo app aponta para /redefinir-senha/. No celular
// com o Bopra, o App Link abre o app; aqui, sem o app, a página repassa o
// fragmento ao portal, que abre "Definir nova senha" e tira o token da URL.
test('link de recuperação do app abre a nova senha no portal', async ({ app, screen, browser }) => {
  await app.open('/redefinir-senha/#recovery_token=' + 'a'.repeat(43));
  await expect(screen.getByRole('heading', 'Definir nova senha')).toBeVisible();
  await expect(browser).toHaveURL(/\/portal\/$/);
});
