import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

// O mascote Broto foi retirado do sistema. Abre a landing (pt e es), as páginas
// legais, os guias e cada área do portal e confere que não sobrou o widget, a
// imagem do mascote nem o nome; o Jev confere as seções que perderam a figura.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);

const PAGINAS = ['/', '/es/', '/privacidade.html', '/termos.html', '/es/privacidad.html', '/es/terminos.html', '/guias/', '/guias/manual-de-boas-praticas.html'];
const AREAS = ['dashboard', 'routines', 'issues', 'actions', 'agenda', 'reports', 'lots', 'temperatures', 'documents', 'units', 'products', 'team'];

const sobrasDoBroto = () => {
  const sobras: string[] = [];
  if (document.querySelector('.broto-widget, [data-broto-open], .hero-broto, .contact-broto')) sobras.push('elemento do Broto');
  for (const el of document.querySelectorAll<HTMLImageElement | HTMLLinkElement | HTMLScriptElement>('img, link, script')) {
    const url = (el as HTMLImageElement).src || (el as HTMLLinkElement).href || '';
    if (/mascot|broto\.(js|css)/i.test(url)) sobras.push(url);
  }
  if (/\bBroto\b/.test(document.body.innerText)) sobras.push('texto "Broto"');
  return sobras;
};

describe('sem o Broto', { tags: ['site', 'portal', 'marca'] }, () => {
  test('o site não mostra o mascote em nenhuma página', async ({ app, browser }) => {
    for (const pagina of PAGINAS) {
      await app.open(pagina);
      expect(await browser.evaluate(sobrasDoBroto), pagina).toEqual([]);
    }
  });

  test('o portal não mostra o mascote na entrada nem nas áreas', { session: 'rt' }, async ({ app, browser }) => {
    for (const area of AREAS) {
      await app.open(`/portal/#${area}`);
      expect(await browser.evaluate(sobrasDoBroto), area).toEqual([]);
    }
  });

  test('a seção de confiança ocupa a largura sem a figura', async ({ app, browser }) => {
    await app.open('/');
    const medida = await browser.evaluate(() => {
      const grade = document.querySelector('.trust-grid-wrap')!;
      const lista = grade.querySelector('.trust-grid')!;
      return { filhos: grade.children.length, lista: lista.getBoundingClientRect().width, grade: grade.getBoundingClientRect().width };
    });
    expect(medida.filhos).toBe(1);
    expect(medida.lista / medida.grade).toBeGreaterThan(0.9);
    // No desktop os quatro motivos ficam em duas colunas; no celular, em uma.
    // offsetTop é a posição no layout: a animação .reveal desloca cada motivo
    // com um atraso diferente, e o getBoundingClientRect no meio da transição
    // dava 1 px de diferença entre dois motivos da mesma linha.
    const topos = await browser.evaluate(() => [...document.querySelectorAll<HTMLElement>('.trust-grid > li')].map((li) => li.offsetTop));
    const largo = (await browser.evaluate(() => innerWidth)) > 900;
    expect(topos).toHaveLength(4);
    if (largo) expect(topos[0]).toBe(topos[1]);
    else expect(topos[1]).toBeGreaterThan(topos[0]);
  });

  test('o Jev vê as seções que tinham o mascote', { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, agent, browser }) => {
    await browser.emulateMedia({ reducedMotion: 'reduce' });
    await app.open('/');
    await browser.evaluate(() => document.querySelector('.trust')?.scrollIntoView({ block: 'center' }));
    await agent.assert('a seção "Feito para a cozinha de verdade" mostra quatro motivos com ícone: Alvos de toque para luva, Funciona no campo, Trilha de auditoria e dados isolados e Sem fidelidade', { vision: 'only' });
    await browser.evaluate(() => document.querySelector('#contato')?.scrollIntoView({ block: 'start' }));
    await agent.assert('a seção de contato mostra o texto de convite e o formulário de pedido de acesso', { vision: 'only' });
  });
});
