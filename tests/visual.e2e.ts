import { describe, test } from '@e2e-dev/web';

// Conferência visual pelo Jev (vision): o que a árvore de acessibilidade não
// mostra. Cada pergunta é pontual e o elemento perguntado é rolado para a
// tela antes, porque o Jev só vê o que cabe na janela: no celular os planos
// ficam empilhados e as seções do Painel do dia ficam abaixo da dobra.
// A landing anima sem parar e a captura não assenta; com movimento reduzido
// (que o site respeita) o Jev recebe a tela parada.
// Sem a chave da TypeSafe estes testes se pulam.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);

const mostrar = ([seletor, indice]: [string, number]) => {
  document.querySelector<HTMLElement>('.broto-widget')?.setAttribute('hidden', '');
  document.querySelectorAll(seletor)[indice]?.scrollIntoView({ block: 'center' });
};

describe('conferência visual', { tags: ['jev', 'visual'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, () => {
  test('o topo da landing está inteiro e legível', async ({ app, agent, browser }) => {
    await browser.emulateMedia({ reducedMotion: 'reduce' });
    await app.open('/');
    await agent.assert('o título principal aparece inteiro, sem palavras cortadas nem sobrepostas a outros elementos', { vision: true });
    await browser.evaluate(mostrar, ['.hero .stage', 0]);
    await agent.assert('a tela mostra um celular com a tela do Painel do dia dentro da moldura', { vision: 'only' });
  });

  test('cada cartão de plano mostra o preço legível', async ({ app, agent, browser }) => {
    await browser.emulateMedia({ reducedMotion: 'reduce' });
    await app.open('/#planos');
    const planos = ['Essencial', 'Profissional', 'Rede'];
    for (const [indice, plano] of planos.entries()) {
      await browser.evaluate(mostrar, ['.pricing-card', indice]);
      await agent.assert(`o cartão do plano ${plano} aparece com o nome e o preço mensal legíveis`, { vision: 'only' });
    }
  });

  test('as seções do Painel do dia aparecem com o título legível', { session: 'rt' }, async ({ app, agent, browser }) => {
    await app.open('/portal/#dashboard');
    for (const secao of ['Pendências', 'Leituras recentes', 'Situação por unidade']) {
      await browser.evaluate(
        (titulo: string) => {
          document.querySelector<HTMLElement>('.broto-widget')?.setAttribute('hidden', '');
          [...document.querySelectorAll('h2, h3')].find((h) => h.textContent?.trim() === titulo)?.scrollIntoView({ block: 'center' });
        },
        secao,
      );
      await agent.assert(`a seção ${secao} aparece com o título legível e o conteúdo logo abaixo`, { vision: 'only' });
    }
  });
});
