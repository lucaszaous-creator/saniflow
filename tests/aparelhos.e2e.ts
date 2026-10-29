import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

// Aparelhos da cozinha (docs/plano-ondas-1-4.md, item 9): em Equipe e membros a
// gestão vê os celulares habilitados para a troca de pessoa por PIN e revoga os
// que saíram de uso. Habilitar é no aplicativo (Minha conta), com a conta da
// gestão no próprio celular; a regra (PIN, bloqueio, autoria e revogação) é
// conferida em api/test/pin.test.js e no PostgreSQL próprio.
// Sessão 'rt' já aberta pelo setup: nenhum login de formulário a mais (o limite
// de entrada é de 10 por conta a cada 15 minutos).
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);

describe('equipe: aparelhos da cozinha', { tags: ['portal', 'equipe', 'aparelhos'], session: 'rt' }, () => {
  test('a gestão vê a seção de aparelhos da cozinha com a explicação e a lista', async ({ app, screen, browser }) => {
    await app.open('/portal/#team');
    await expect(screen.getByRole('heading', 'Equipe e membros')).toBeVisible();
    const secao = screen.getByRole('region', 'Aparelhos da cozinha');
    await expect(secao).toBeVisible();
    await expect(secao.getByText(/troca de pessoa com um PIN de 6 números/)).toBeVisible();
    await expect(secao.getByText(/Cada registro continua assinado por quem entrou/)).toBeVisible();
    // Vazio ou com aparelhos, conforme rodadas anteriores; nunca o carregamento preso nem erro.
    await expect(secao.getByText('Carregando os aparelhos…')).toBeHidden();
    await expect(secao.getByRole('alert')).toHaveCount(0);
    const itens = await browser.evaluate(() => document.querySelectorAll('[data-kitchen-devices] .kitchen-device').length);
    if (itens === 0) await expect(secao.getByText('Nenhum aparelho da cozinha habilitado.')).toBeVisible();
    else await expect(secao.getByText(/^(Ativo|Revogado)$/).first()).toBeVisible();
  });

  test('o Jev vê a seção de aparelhos da cozinha abaixo da equipe', { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, screen, agent, browser }) => {
    await app.open('/portal/#team');
    await expect(screen.getByRole('heading', 'Aparelhos da cozinha')).toBeVisible();
    await browser.evaluate(() => document.querySelector('[data-kitchen-devices]')?.scrollIntoView({ block: 'center' }));
    await agent.assert('há um cartão com o título "Aparelhos da cozinha", um texto explicando a troca de pessoa por PIN de 6 números e, abaixo, uma lista de aparelhos ou a frase "Nenhum aparelho da cozinha habilitado."', { vision: 'only' });
  });
});
