import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

// Legislação · biblioteca de normas (docs/plano-ondas-1-4.md, item 8). A área
// lê site/portal/dados/legislacao.json, o mesmo arquivo do app Android. Aqui:
// os filtros por esfera, situação e tema, a busca, o detalhe com o link oficial
// e a ligação com a área do Bopra que ajuda a cumprir a norma.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
// A situação acompanha a data: depois de 01/02/2027 a CVS 3/2026 vira "Vigente
// desde" e a CVS 5/2013 sai do quadro de mudança programada.
const antesDaVirada = new Date() < new Date('2027-02-01T00:00:00-03:00');
const total = (screen: any, texto: string) => screen.getByRole('status').filter({ hasText: new RegExp(`^${texto}$`) }).first();

describe('legislação: biblioteca de normas', { tags: ['portal', 'legislacao'], session: 'rt' }, () => {
  test('filtra por esfera, situação e tema, e busca pelo texto', async ({ app, screen, browser }) => {
    await app.open('/portal/#legislation');
    await expect(screen.getByRole('heading', { level: 1, name: 'Legislação' })).toBeVisible();
    await expect(total(screen, '17 normas')).toBeVisible();
    if (antesDaVirada) {
      const quadro = screen.getByRole('region', 'Mudança programada');
      await expect(quadro.getByText('01/02/2027').first()).toBeVisible();
      await expect(quadro.getByText(/Passa a valer em todo o estado de São Paulo/)).toBeVisible();
    }

    await screen.getByRole('combobox', 'Esfera').selectOption('Estadual');
    await expect(total(screen, '3 normas')).toBeVisible();
    await expect(screen.getByRole('button', { name: /^Portaria SES\/RS 799\/2023/ })).toBeVisible();
    await expect(screen.getByRole('button', { name: /^RDC 216\/2004/ })).toHaveCount(0);
    if (antesDaVirada) {
      await screen.getByRole('combobox', 'Situação').selectOption('Com mudança programada');
      await expect(total(screen, '2 normas')).toBeVisible();
      await screen.getByRole('combobox', 'Tema').selectOption('Água');
      await expect(total(screen, '1 norma')).toBeVisible();
      await expect(screen.getByRole('button', { name: /^Portaria CVS 3\/2026/ })).toBeVisible();
    }

    await screen.getByRole('combobox', 'Esfera').selectOption('Todas');
    await screen.getByRole('combobox', 'Situação').selectOption('Revogadas');
    await screen.getByRole('combobox', 'Tema').selectOption('Todos');
    await expect(total(screen, '2 normas')).toBeVisible();
    await expect(screen.getByRole('button', { name: /^Resolução CD\/FNDE 6\/2020/ })).toBeVisible();

    // A busca troca só a lista: o foco continua no campo enquanto a pessoa digita.
    await screen.getByRole('combobox', 'Situação').selectOption('Todas');
    // "rdc216" acha a RDC 216/2004 e a RS 799/2023, que se declara complementar a ela.
    await screen.getByRole('searchbox', 'Buscar norma').fill('rdc216');
    await expect(total(screen, '2 normas')).toBeVisible();
    await expect(screen.getByRole('button', { name: /^RDC 216\/2004/ })).toBeVisible();
    expect(await browser.evaluate(() => (document.activeElement as HTMLInputElement | null)?.name)).toBe('busca');
    await screen.getByRole('searchbox', 'Buscar norma').fill('nada que exista aqui');
    await expect(screen.getByText(/^Nenhuma norma com esses filtros/)).toBeVisible();

    const sobra = await browser.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(sobra, 'a área Legislação rola para o lado').toBeLessThanOrEqual(0);
  });

  test('o detalhe mostra o que a norma exige, a situação e o link oficial', async ({ app, screen, browser }) => {
    await app.open('/portal/#legislation');
    await screen.getByRole('button', { name: /^Portaria CVS 3\/2026/ }).tap();
    const detalhe = screen.getByRole('article', 'Portaria CVS 3/2026');
    await expect(detalhe.getByRole('heading', { level: 2, name: 'Portaria CVS 3/2026' })).toBeVisible();
    await expect(detalhe.getByText(antesDaVirada ? 'Passa a valer em 01/02/2027' : 'Vigente desde 01/02/2027', { exact: true })).toBeVisible();
    await expect(detalhe.getByRole('heading', 'O que exige na prática')).toBeVisible();
    await expect(detalhe.getByText(/Cocção a 75 °C no centro geométrico/)).toBeVisible();
    await expect(detalhe.getByText('A conferir.', { exact: true })).toBeVisible();
    await expect(detalhe.getByText('Situação conferida em 28/10/2026.', { exact: true })).toBeVisible();
    const oficial = detalhe.getByRole('link', { name: /Centro de Vigilância Sanitária de SP/ });
    await expect(oficial).toHaveAttribute('href', 'https://cvs.saude.sp.gov.br/Legislacao');
    await expect(oficial).toHaveAttribute('target', '_blank');

    // A norma revogada diz por qual foi trocada e não liga a nenhum módulo.
    await screen.getByRole('button', { name: /^Resolução CD\/FNDE 6\/2020/ }).tap();
    const revogada = screen.getByRole('article', 'Resolução CD/FNDE 6/2020');
    await expect(revogada.getByText('Revogada', { exact: true })).toBeVisible();
    await expect(revogada.getByText('Resolução CD/FNDE 4/2026', { exact: true }).first()).toBeVisible();
    await expect(revogada.getByRole('heading', 'Onde o Bopra ajuda')).toHaveCount(0);

    // "Ver norma" no quadro de mudança abre a norma mesmo fora do filtro atual.
    if (antesDaVirada) {
      await screen.getByRole('combobox', 'Tema').selectOption('Rotulagem e alergênicos');
      await screen.getByRole('region', 'Mudança programada').getByRole('button', 'Ver norma').last().tap();
      const antiga = screen.getByRole('article', 'Portaria CVS 5/2013');
      await expect(antiga.getByText('Vigente até 31/01/2027', { exact: true })).toBeVisible();
      await expect(screen.getByRole('combobox', 'Tema')).toHaveValue('todos');
    }

    // A ligação com o módulo leva à área do portal.
    await screen.getByRole('button', { name: /^RDC 216\/2004/ }).tap();
    const rdc = screen.getByRole('article', 'RDC 216/2004');
    await expect(rdc.getByRole('heading', 'Onde o Bopra ajuda')).toBeVisible();
    await rdc.getByRole('button', 'Temperaturas').tap();
    await expect.poll(() => browser.evaluate(() => location.hash)).toBe('#temperatures');
    await expect(screen.getByRole('heading', { level: 1, name: 'Temperaturas' })).toBeVisible();
  });

  test('o Jev vê o aviso de mudança e o detalhe da norma', { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, screen, agent, browser }) => {
    await app.open('/portal/#legislation');
    await expect(screen.getByRole('heading', { level: 1, name: 'Legislação' })).toBeVisible();
    if (antesDaVirada) {
      await browser.evaluate(() => document.querySelector('.legal-upcoming')?.scrollIntoView({ block: 'center' }));
      await agent.assert('há um quadro com o título "Mudança programada" e, dentro dele, a data "01/02/2027" seguida do texto "Portaria CVS 3/2026 (SP)"', { vision: 'only' });
    }
    await screen.getByRole('button', { name: /^RDC 216\/2004/ }).tap();
    await browser.evaluate(() => document.querySelector('.legal-detail')?.scrollIntoView({ block: 'start' }));
    await agent.assert('aparece o título "RDC 216/2004" em letras grandes e, abaixo dele, uma etiqueta verde com o texto "Vigente, com alterações"', { vision: 'only' });
    await browser.evaluate(() => document.querySelector('.legal-sources')?.scrollIntoView({ block: 'center' }));
    await agent.assert('abaixo do título "Texto oficial" há uma lista de links, e o primeiro começa com "Biblioteca Virtual em Saúde"', { vision: 'only' });
  });
});
