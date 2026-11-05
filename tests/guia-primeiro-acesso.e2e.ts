import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { copyFile, mkdir } from 'node:fs/promises';

// Guia de primeiro acesso do portal (site/portal/guia.js). As outras suítes
// nascem com o guia desligado (e2e.config.ts); aqui cada teste o liga antes de
// abrir a página. O e2e confere de forma exata o passo, o controle apontado,
// o foco e a chave gravada; o Jev confere na tela um fato só por vez, com o
// controle já rolado para a vista. Que a seta aponta para o controle é medido
// no código (posição da ponta): a relação espacial ficou indecisa para o Jev. Sem a chave da TypeSafe, os passos do Jev
// se pulam e o resto roda.
const comJev = Boolean(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const CAPTURAS = process.env.BOPRA_GUIA_CAPTURAS;

const ligarGuia = 'window.__e2eGuiaLigado = true;';

type Medida = { celular: boolean; alvoVisivel: boolean; setaNoAlvo: boolean; folgaDaSeta: number; cartaoNoRodape: boolean; alvoAcimaDoCartao: boolean };
// Onde o balão está em relação ao controle apontado: no computador, a seta cai
// dentro da largura do controle e a ponta dela encosta no contorno (7 px); no celular, o balão é
// um cartão no rodapé e o controle fica inteiro acima dele.
const medir = () => {
  const balao = document.getElementById('guia-balao')!;
  const alvo = document.querySelector('.guia-alvo')!;
  const b = balao.getBoundingClientRect();
  const a = alvo.getBoundingClientRect();
  const s = balao.querySelector('.guia-seta')!.getBoundingClientRect();
  const setaX = s.left + s.width / 2;
  return {
    celular: window.innerWidth <= 640,
    alvoVisivel: a.top >= 0 && a.bottom <= window.innerHeight,
    setaNoAlvo: setaX >= a.left && setaX <= a.right,
    folgaDaSeta: Math.round(b.top >= a.bottom ? s.top - a.bottom : a.top - s.bottom),
    cartaoNoRodape: Math.round(window.innerHeight - b.bottom) <= 16 && b.left <= 16,
    alvoAcimaDoCartao: a.bottom <= b.top,
  } as Medida;
};

async function guardar(app: { screenshot(label?: string): Promise<string> }, nome: string) {
  const caminho = await app.screenshot(nome);
  if (CAPTURAS) {
    await mkdir(CAPTURAS, { recursive: true });
    await copyFile(caminho, `${CAPTURAS}/${nome}.png`);
  }
}

test('Temperaturas: a primeira visita aponta "Registre a leitura aqui" para o botão Nova medição', { session: 'rt', tags: ['portal', 'guia', 'jev'] }, async ({ app, screen, browser, agent }) => {
  await browser.addInitScript(ligarGuia);
  await app.open('/portal/#temperatures');
  const balao = screen.getByRole('dialog', 'Registre a leitura aqui');
  await expect(balao).toBeVisible();
  await expect(balao).toContainText('Passo 1 de 3');
  await expect(balao).toBeFocused();
  await expect(browser.locator('.guia-alvo')).toHaveAttribute('data-action', 'new-temperature');
  await expect(screen.getByRole('button', 'Nova medição')).toHaveAttribute('aria-describedby', /guia-texto/);

  const m = await browser.evaluate(medir);
  expect(m.alvoVisivel, 'o botão apontado está na vista').toBe(true);
  if (m.celular) {
    expect(m.cartaoNoRodape, 'no celular o balão vira cartão no rodapé').toBe(true);
    expect(m.alvoAcimaDoCartao, 'o cartão não cobre o botão apontado').toBe(true);
  } else {
    expect(m.setaNoAlvo, 'a seta cai sobre o botão').toBe(true);
    expect(m.folgaDaSeta, 'a ponta da seta encosta no contorno do botão').toBeGreaterThanOrEqual(0);
    expect(m.folgaDaSeta, 'a ponta da seta encosta no contorno do botão').toBeLessThanOrEqual(10);
  }
  const larg = await browser.evaluate(() => window.innerWidth);
  await guardar(app, `temperaturas-passo1-${larg <= 640 ? 'celular' : 'desktop'}`);
  if (comJev) {
    await agent.assert(
      m.celular
        ? 'um cartão com o título "Registre a leitura aqui" aparece no rodapé da tela'
        : 'um balão do guia com o título "Registre a leitura aqui" está aberto na tela',
      { vision: 'only' },
    );
  }

  // Próximo avança para o equipamento; Voltar volta ao primeiro passo.
  await balao.getByRole('button', 'Próximo').tap();
  const passo2 = screen.getByRole('dialog', 'Cadastre os equipamentos');
  await expect(passo2).toContainText('Passo 2 de 3');
  await expect(browser.locator('.guia-alvo')).toHaveAttribute('data-action', 'new-equipment');
  // Destaque de botão é pequeno para o olho: mede o contorno no código (3 px, cor acento).
  const contorno = await browser.evaluate(() => {
    const estilo = getComputedStyle(document.querySelector('.guia-alvo')!);
    return { largura: estilo.outlineWidth, cor: estilo.outlineColor, tipo: estilo.outlineStyle };
  });
  expect(contorno).toEqual({ largura: '3px', cor: 'rgb(29, 78, 216)', tipo: 'solid' });
  if (comJev) await agent.assert('o guia mostra o título "Cadastre os equipamentos"', { vision: 'only' });
  await passo2.getByRole('button', 'Voltar').tap();
  await expect(screen.getByRole('dialog', 'Registre a leitura aqui')).toContainText('Passo 1 de 3');

  // Pular fecha, devolve o foco ao controle e grava a chave da pessoa e da área.
  await screen.getByRole('button', 'Pular guia').tap();
  await expect(screen.getByRole('dialog')).toHaveCount(0);
  await expect(screen.getByRole('button', 'Nova medição')).toBeFocused();
  const chaves = await browser.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('bopra-guia-visto:')));
  expect(chaves).toHaveLength(1);
  expect(chaves[0]).toMatch(/^bopra-guia-visto:[^:]+:temperatures$/);

  // Recarregar não mostra de novo.
  await browser.reload();
  await expect(screen.getByRole('heading', { level: 1, name: 'Temperaturas' })).toBeVisible();
  await expect.poll(() => browser.evaluate(() => document.body.dataset.guia)).toBe('visto');
  await expect(screen.getByRole('dialog')).toHaveCount(0);

  // "Rever o guia desta área" mostra de novo, a partir do primeiro passo.
  await screen.getByRole('button', 'Rever o guia desta área').tap();
  await expect(screen.getByRole('dialog', 'Registre a leitura aqui')).toContainText('Passo 1 de 3');
});

test('Unidades: Próximo percorre os passos, Concluir fecha e Esc pula', { session: 'rt', tags: ['portal', 'guia', 'jev'] }, async ({ app, screen, browser, agent }) => {
  await browser.addInitScript(ligarGuia);
  await app.open('/portal/#units');
  const balao = screen.getByRole('dialog', 'Cadastre uma unidade');
  await expect(balao).toContainText('Passo 1 de 3');
  await expect(browser.locator('.guia-alvo')).toHaveAttribute('data-action', 'new-unit');
  const larg = await browser.evaluate(() => window.innerWidth);
  await guardar(app, `unidades-passo1-${larg <= 640 ? 'celular' : 'desktop'}`);
  if (comJev) {
    await agent.assert(
      larg <= 640
        ? 'um cartão com o título "Cadastre uma unidade" aparece no rodapé da tela'
        : 'um balão do guia com o título "Cadastre uma unidade" está aberto na tela',
      { vision: 'only' },
    );
  }

  await balao.getByRole('button', 'Próximo').tap();
  await expect(screen.getByRole('dialog', 'Busque e filtre as unidades')).toContainText('Passo 2 de 3');
  await expect(browser.locator('.guia-alvo')).toHaveAttribute('data-filter', 'unit-search');
  await screen.getByRole('dialog').getByRole('button', 'Próximo').tap();
  const ultimo = screen.getByRole('dialog', 'Abra a unidade');
  await expect(ultimo).toContainText('Passo 3 de 3');
  await expect(browser.locator('.guia-alvo')).toHaveAttribute('data-action', /^open-unit:/);
  await expect(ultimo.getByRole('button', 'Próximo')).toHaveCount(0);
  const m = await browser.evaluate(medir);
  expect(m.alvoVisivel, 'o último controle foi rolado para a vista').toBe(true);
  if (m.celular) expect(m.alvoAcimaDoCartao, 'o cartão não cobre o último controle').toBe(true);
  else expect(m.setaNoAlvo, 'a seta cai sobre o controle').toBe(true);
  await guardar(app, `unidades-passo3-${m.celular ? 'celular' : 'desktop'}`);
  if (comJev) await agent.assert('o título "Abra a unidade" aparece no balão do guia', { vision: 'only' });

  await ultimo.getByRole('button', 'Concluir').tap();
  await expect(screen.getByRole('dialog')).toHaveCount(0);
  await expect.poll(() => browser.evaluate(() => document.body.dataset.guia)).toBe('visto');

  // Por teclado: o botão de rever abre, Tab chega a Próximo, Esc fecha.
  await screen.getByRole('button', 'Rever o guia desta área').press('Enter');
  await expect(screen.getByRole('dialog', 'Cadastre uma unidade')).toBeFocused();
  await browser.keyboard.press('Tab');
  await expect(screen.getByRole('button', 'Pular guia')).toBeFocused();
  await browser.keyboard.press('Escape');
  await expect(screen.getByRole('dialog')).toHaveCount(0);
  await expect(screen.getByRole('button', 'Nova unidade')).toBeFocused();
});

// O guia volta a cada pessoa e área ainda não vistas: a chave do "já vi" fica no
// navegador, e o teste a apaga antes de abrir a área.
const esquecerGuias = () => Object.keys(localStorage).filter((k) => k.startsWith('bopra-guia-visto')).forEach((k) => localStorage.removeItem(k));

test('na conta o guia de Temperaturas aponta para "Nova medição"', { session: 'rt', tags: ['portal', 'guia'] }, async ({ app, screen, browser }) => {
  await browser.addInitScript(ligarGuia);
  await app.open('/portal/#dashboard');
  await browser.evaluate(esquecerGuias);
  await app.open(`/portal/?r=${Date.now()}#temperatures`);
  await expect(screen.getByRole('dialog', 'Registre a leitura aqui')).toBeVisible();
  await expect(browser.locator('.guia-alvo')).toHaveAttribute('data-action', 'new-temperature');
  await screen.getByRole('button', 'Pular guia').tap();
  await expect(screen.getByRole('dialog')).toHaveCount(0);
});

test('na conta em espanhol o guia de lotes fala espanhol', { session: 'cl', tags: ['portal', 'guia'] }, async ({ app, screen, browser }) => {
  await browser.addInitScript(ligarGuia);
  await app.open('/portal/#dashboard');
  await browser.evaluate(esquecerGuias);
  await app.open(`/portal/?r=${Date.now()}#lots`);
  // O primeiro passo depende do que a conta pode fazer na área (com "Nuevo lote"
  // ou só o retiro); o que vale aqui é o balão inteiro em espanhol.
  const balao = screen.getByRole('dialog');
  await expect(balao).toContainText('Guía de esta área');
  await expect(balao).toContainText('Paso 1 de');
  await expect(balao.getByRole('button', 'Saltar guía')).toBeVisible();
  await balao.getByRole('button', 'Saltar guía').tap();
  await expect(screen.getByRole('dialog')).toHaveCount(0);
});

// As outras áreas com guia: o primeiro passo abre no controle certo, e o Jev
// confere o título do balão já na vista.
const PRIMEIROS: Array<[area: string, titulo: string, alvo: string]> = [
  ['dashboard', 'Filtre por unidade', '[data-unit-context]'],
  ['routines', 'Abra um check-in aqui', '[data-action="new-checkin"]'],
  ['agenda', 'Marque um compromisso', '[data-action="new-appointment"]'],
  ['reports', 'Escolha o período', '[data-filter="report-range"]'],
  ['lots', 'Registre cada lote aqui', '[data-action="new-lot"]'],
  ['documents', 'Cadastre documentos e POPs', '[data-action="new-document"]'],
  ['products', 'Cadastre um produto', '[data-action="new-product"]'],
  ['team', 'Traga quem trabalha com você', '[data-action="members:new"]'],
];

test('cada área com guia abre o primeiro passo no controle certo', { session: 'rt', tags: ['portal', 'guia', 'jev'] }, async ({ app, screen, browser, agent }) => {
  await browser.addInitScript(ligarGuia);
  for (const [area, titulo, alvo] of PRIMEIROS) {
    await app.open(`/portal/#${area}`);
    const balao = screen.getByRole('dialog', titulo);
    await expect(balao).toContainText('Passo 1 de');
    await expect(browser.locator(`#view-root ${alvo}`)).toHaveAttribute('class', /\bguia-alvo\b/);
    const m = await browser.evaluate(medir);
    expect(m.alvoVisivel, `${area}: o controle apontado está na vista`).toBe(true);
    if (m.celular) expect(m.alvoAcimaDoCartao, `${area}: o cartão não cobre o controle`).toBe(true);
    else expect(m.setaNoAlvo, `${area}: a seta cai sobre o controle`).toBe(true);
    if (comJev) await agent.assert(`o balão do guia mostra o título "${titulo}"`, { vision: 'only' });
    await balao.getByRole('button', 'Pular guia').tap();
    await expect(screen.getByRole('dialog')).toHaveCount(0);
  }
});
