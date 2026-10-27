import { test } from '@e2e-dev/web';
import { expect } from 'e2e';

// Doctor: o servidor local sobe, a landing renderiza e o portal responde.
test('a landing e o portal abrem', { tags: ['smoke'] }, async ({ app, screen, browser }) => {
  await app.open('/');
  await expect(browser).toHaveTitle(/Bopra/);
  await expect(screen.getByRole('heading', { level: 1 })).toContainText('caderno de boas práticas');

  await app.open('/portal/');
  await expect(screen.getByRole('heading', 'Acesse sua operação')).toBeVisible();
});
