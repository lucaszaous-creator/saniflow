import { describe, test } from '@e2e-dev/web';

// Conferência visual pelo Jev (vision): o que a árvore de acessibilidade não
// mostra, como texto cortado, elementos sobrepostos ou um aparelho torto.
// Sem a chave da TypeSafe estes testes se pulam.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);

describe('conferência visual', { tags: ['jev', 'visual'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, () => {
  test('o topo da landing está inteiro e legível', async ({ app, agent }) => {
    await app.open('/');
    await agent.assert('o título principal aparece inteiro, sem palavras cortadas nem sobrepostas a outros elementos', { vision: true });
    await agent.assert('o celular do topo mostra a tela do Painel do dia, sem conteúdo vazando para fora da moldura', { vision: true });
  });

  test('os planos aparecem lado a lado ou empilhados sem sobreposição', async ({ app, agent }) => {
    await app.open('/#planos');
    await agent.assert('os cartões de plano Essencial, Profissional e Rede aparecem completos, com o preço legível em cada um', { vision: true });
  });

  test('o Painel do dia do portal está organizado', { session: 'rt' }, async ({ app, agent }) => {
    await app.open('/portal/#dashboard');
    await agent.assert('as seções Pendências, Leituras recentes e Situação por unidade aparecem sem texto cortado nem sobreposto', { vision: true });
  });
});
