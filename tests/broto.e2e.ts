import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

// O Broto fica fixo no canto da tela. Onde há conteúdo embaixo dele, ele se
// recolhe numa aba na borda; estes testes medem, tela a tela, se algum texto
// visível cruza a parte visível do Broto, e conferem que ele continua ao
// alcance de quem quer abrir as dicas.

// Roda na página: os trechos de texto visíveis que cruzam o Broto.
const textoSobOBroto = () => {
  const widget = document.querySelector<HTMLElement>('.broto-widget');
  const launcher = widget?.querySelector<HTMLElement>('.broto-launcher');
  // Escondido ou fora de vista (opacidade zero), o Broto não cobre nada.
  if (!widget || !launcher || getComputedStyle(widget).display === 'none' || getComputedStyle(launcher).opacity === '0') return [];
  const b = launcher.getBoundingClientRect();
  const caixa = { left: Math.max(b.left, 0), top: Math.max(b.top, 0), right: Math.min(b.right, innerWidth), bottom: Math.min(b.bottom, innerHeight) };
  const achados: string[] = [];
  const percurso = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let no = percurso.nextNode(); no; no = percurso.nextNode()) {
    const texto = no.textContent?.trim();
    const pai = no.parentElement;
    // Só texto renderizado: a resposta de um <details> fechado ainda devolve posição em alguns Chromium.
    if (!texto || !pai || widget.contains(no) || !pai.checkVisibility({ visibilityProperty: true })) continue;
    const faixa = document.createRange();
    faixa.selectNodeContents(no);
    for (const r of faixa.getClientRects()) {
      if (r.right > caixa.left && r.left < caixa.right && r.bottom > caixa.top && r.top < caixa.bottom) {
        achados.push(texto.slice(0, 40));
        break;
      }
    }
  }
  return achados;
};

// Roda na página: rola para a tela `indice` e diz quantas telas a página tem.
// A landing rola de forma suave; aqui a rolagem é instantânea para medir no
// lugar certo.
const irParaTela = (indice: number) => {
  window.scrollTo({ top: indice * window.innerHeight * 0.8, behavior: 'instant' });
  return Math.ceil(document.documentElement.scrollHeight / (window.innerHeight * 0.8));
};

const AREAS = ['dashboard', 'routines', 'issues', 'actions', 'agenda', 'reports', 'lots', 'temperatures', 'documents', 'units', 'products', 'team'];

describe('Broto', { tags: ['broto'] }, () => {
  test('não cobre texto em nenhuma área do portal', { session: 'rt' }, async ({ app, browser }) => {
    for (const area of AREAS) {
      await app.open(`/portal/#${area}`);
      const telas = await browser.evaluate(irParaTela, 0);
      for (let tela = 0; tela < Math.min(telas, 6); tela++) {
        await browser.evaluate(irParaTela, tela);
        await expect
          .poll(() => browser.evaluate(textoSobOBroto), { timeout: 3_000, message: `#${area}, tela ${tela + 1}` })
          .toEqual([]);
      }
      // No fim da página o rodapé reserva o canto: ali o Broto aparece inteiro.
      await browser.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
      await expect
        .poll(() => browser.evaluate(() => document.querySelector('.broto-widget')!.className), { timeout: 3_000, message: `#${area}, fim da página` })
        .toBe('broto-widget');
    }
  });

  test('não cobre texto ao rolar a landing', async ({ app, browser }) => {
    // Sem a abertura automática das dicas, que cobre a página de propósito.
    await app.open('/');
    await browser.evaluate(() => localStorage.setItem('bopra-broto:landing:v1:dismissed', 'true'));
    await app.open('/');
    const telas = await browser.evaluate(irParaTela, 0);
    for (let tela = 0; tela < telas; tela++) {
      await browser.evaluate(irParaTela, tela);
      await expect
        .poll(() => browser.evaluate(textoSobOBroto), { timeout: 3_000, message: `landing, tela ${tela + 1} de ${telas}` })
        .toEqual([]);
    }
  });

  test('esconder o Broto por fora vale mesmo com a landing animando', async ({ app, browser }) => {
    await app.open('/');
    await browser.evaluate(() => document.querySelector<HTMLElement>('.broto-widget')!.hidden = true);
    for (let tela = 0; tela < 4; tela++) await browser.evaluate(irParaTela, tela);
    await expect
      .poll(() => browser.evaluate(() => getComputedStyle(document.querySelector('.broto-widget')!).display))
      .toBe('none');
  });

  test('o Jev encontra o Broto e abre as dicas', {
    session: 'rt',
    tags: ['jev'],
    ...(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY ? {} : { skip: 'sem TYPESAFE_AI_API_KEY' }),
  }, async ({ app, screen, agent }) => {
    await app.open('/portal/#dashboard');
    await agent.act('abra as dicas do Broto, o mascote no canto da tela');
    await expect(screen.getByRole('dialog', 'Um bom começo para o dia')).toBeVisible();
  });
});
