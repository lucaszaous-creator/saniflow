import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

// Mapa do portal com o Jev: em cada área do menu, o Jev chega pela navegação
// como a pessoa faria (no celular, abrindo o ☰ antes) e o e2e confere a rota,
// o título e a largura de forma exata. A visão do Jev entra só com perguntas
// pontuais sobre o que está na tela: diante de um "a tela está organizada?"
// genérico o veredito muda de uma rodada para outra.
// Sem a chave da TypeSafe estes testes se pulam.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);

const AREAS: Array<[rota: string, menu: string, titulo: string | RegExp]> = [
  ['routines', 'Rotinas e check-ins', 'Rotinas e check-ins'],
  ['issues', 'Não conformidades', 'Não conformidades'],
  ['actions', 'Plano de ação', 'Plano de ação'],
  ['agenda', 'Agenda', 'Agenda'],
  ['reports', 'Relatórios', 'Relatórios'],
  ['lots', 'Validades e lotes', 'Validades e lotes'],
  ['temperatures', 'Temperaturas', 'Temperaturas'],
  ['documents', 'Documentos e POPs', 'Documentos e POPs'],
  ['units', 'Unidades', 'Unidades'],
  ['products', 'Fichas técnicas', 'Produtos e fichas técnicas'],
  ['team', 'Equipe e membros', 'Equipe e membros'],
  ['dashboard', 'Visão geral', /^Bo[ma] (dia|tarde|noite)/],
];

// O Broto flutua fixo no canto e cobre o que passa por baixo; escondido, a
// captura mostra só a área.
const esconderBroto = () => {
  const broto = document.querySelector<HTMLElement>('.broto-widget');
  if (broto) broto.hidden = true;
};

describe('mapa do portal', { tags: ['jev', 'visual', 'portal', 'mapa'], session: 'rt', ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, () => {
  for (const [rota, menu, titulo] of AREAS) {
    test(`${menu}: o Jev chega pelo menu e a área abre inteira`, async ({ app, screen, agent, browser }) => {
      // Visão geral parte de outra área, para que o Jev tenha de navegar.
      await app.open(rota === 'dashboard' ? '/portal/#agenda' : '/portal/#dashboard');
      await agent.act(`abra a área "${menu}" pelo menu de navegação do painel`);

      await expect.poll(() => browser.evaluate(() => location.hash)).toBe(`#${rota}`);
      await expect(screen.getByRole('heading', { level: 1, name: titulo })).toBeVisible();
      const sobra = await browser.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(sobra, `${menu} rola para o lado`).toBeLessThanOrEqual(0);

      await browser.evaluate(esconderBroto);
      await browser.evaluate(() => document.querySelector('.page-header')?.scrollIntoView({ block: 'start' }));
      await agent.assert('o título da área aparece inteiro e legível, com a descrição logo abaixo', { vision: 'only' });
    });
  }
});
