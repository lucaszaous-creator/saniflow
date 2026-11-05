import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { copyFile, mkdir } from 'node:fs/promises';
import { PREVIA, comDadosDaPrevia, snapshotReal } from './apoio/previa-dados.ts';

// Prévia flutuante (site/portal/previa.js): o nome do lote, do equipamento e da
// não conformidade abre um mini-cartão com os detalhes e as ações de sempre.
//
// O mapeamento que decidiu o gatilho (rodado nos dois alvos, com o Jev): tocar
// na linha ou no nome não fazia nada; as ações já eram botões próprios ("Dar
// baixa", "Registrar ação", "Acompanhar plano"). O nome virou o botão da prévia.
//
// Os dados entram pela rota do snapshot interceptada (tests/apoio/previa-dados.ts):
// o estado do servidor é da suíte inteira e nada aqui grava nele.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const jev = semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {};
// PREVIA_CAPTURAS=<pasta> guarda as capturas das prévias para revisão visual.
const pastaDeCapturas = process.env.PREVIA_CAPTURAS || '';

const larguraDoAlvo = (browser: any): Promise<string> => browser.evaluate(() => (window.innerWidth > 900 ? 'desktop' : 'celular'));
const dataCurta = (browser: any, iso: string): Promise<string> =>
  browser.evaluate((d: string) => new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' }).format(new Date(`${d}T12:00:00`)), iso);
/** Pares rótulo → valor da lista de dados da prévia aberta. */
const dadosDaPrevia = (browser: any): Promise<Record<string, string>> => browser.evaluate(() => Object.fromEntries(
  [...document.querySelectorAll('#previa-flutuante:not([hidden]) .previa-dados > div')].map((d) => [d.querySelector('dt')!.textContent!.trim(), d.querySelector('dd')!.textContent!.trim()])));
const seloDaPrevia = (browser: any): Promise<string> => browser.evaluate(() => document.querySelector('#previa-flutuante:not([hidden]) .previa-selo')?.textContent?.trim() ?? '');
const focoNoGatilho = (browser: any): Promise<string> => browser.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.previa?.split(':')[0] ?? '');

/** O cartão cabe na tela; no celular fica fixo embaixo, com 12 px de margem. */
async function conferirPosicao(browser: any, alvo: string) {
  const caixa = await browser.evaluate(() => {
    const r = document.getElementById('previa-flutuante')!.getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, vw: document.documentElement.clientWidth, vh: window.innerHeight };
  });
  expect(caixa.left, 'o cartão não sai pela esquerda').toBeGreaterThanOrEqual(0);
  expect(caixa.right, 'o cartão não sai pela direita').toBeLessThanOrEqual(caixa.vw);
  expect(caixa.top, 'o cartão não sai por cima').toBeGreaterThanOrEqual(0);
  expect(caixa.bottom, 'o cartão não sai por baixo').toBeLessThanOrEqual(caixa.vh);
  if (alvo === 'celular') {
    expect(Math.round(caixa.left), 'no celular o cartão fica a 12 px da borda').toBe(12);
    expect(Math.round(caixa.vh - caixa.bottom), 'no celular o cartão fica a 12 px do fim da tela').toBe(12);
  }
}

async function capturar(app: any, nome: string) {
  if (!pastaDeCapturas) return;
  await mkdir(pastaDeCapturas, { recursive: true });
  await copyFile(await app.screenshot(nome), `${pastaDeCapturas}/${nome}.png`);
}

/** Abre a área com o snapshot da conta mais o lote, a leitura e a NC da prévia. */
async function abrirComDados(app: any, screen: any, browser: any, area: string, titulo: string) {
  await browser.emulateMedia({ reducedMotion: 'reduce' });
  await app.open('/portal/#dashboard');
  await expect(screen.getByRole('heading', 'Pendências')).toBeVisible();
  const dados = comDadosDaPrevia(await snapshotReal(browser));
  await browser.route('**/v1/portal/snapshot**', (route: any) => route.fulfill({ json: dados.snap }));
  await app.open(`/portal/?r=${Date.now()}#${area}`);
  // A Visão geral tem a saudação da hora no título: lá vale a lista de pendências.
  await expect(titulo ? screen.getByRole('heading', { level: 1, name: titulo }) : screen.getByRole('heading', 'Pendências')).toBeVisible();
  return dados;
}

// Na demonstração, sem conta: a mesma prévia, com as ações locais da prévia.
describe('prévia flutuante na demonstração', { tags: ['portal', 'previa'] }, () => {
  test('lote e equipamento abrem a prévia e "Dar baixa" abre a baixa local', async ({ app, screen, browser }) => {
    await app.open('/portal/index.html?demo=1#lots');
    await expect(screen.getByRole('heading', { level: 1, name: 'Validades e lotes' })).toBeVisible();
    const gatilho = screen.getByRole('button', 'Molho bechamel');
    await gatilho.scrollIntoView();
    await gatilho.tap();
    const previa = screen.getByRole('dialog', 'Molho bechamel');
    await expect(previa).toBeVisible();
    // A demonstração conta as datas a partir de hoje: o bechamel foi preparado
    // há 4 dias e o código sai desse dia (L-DDMM-04).
    const codigo = await browser.evaluate(() => {
      const d = new Date();
      d.setDate(d.getDate() - 4);
      return `L-${String(d.getDate()).padStart(2, '0')}${String(d.getMonth() + 1).padStart(2, '0')}-04`;
    });
    expect((await dadosDaPrevia(browser))['Código']).toBe(codigo);
    expect(await seloDaPrevia(browser)).toBe('Vencido');
    await previa.getByRole('button', 'Dar baixa').tap();
    const baixa = screen.getByRole('dialog', 'Registrar baixa de lote');
    await expect(baixa).toBeVisible();
    await baixa.getByRole('button', 'Cancelar').tap();
    await expect(baixa).toBeHidden();

    await app.open('/portal/index.html?demo=1#temperatures');
    await expect(screen.getByRole('heading', { level: 1, name: 'Temperaturas' })).toBeVisible();
    const equipamento = screen.getByRole('button', 'Balcão refrigerado');
    await equipamento.scrollIntoView();
    await equipamento.tap();
    await expect(screen.getByRole('dialog', 'Balcão refrigerado')).toBeVisible();
    expect((await dadosDaPrevia(browser))['Faixa']).toBe('0 a 5 °C');
    expect(await seloDaPrevia(browser)).toBe('Acompanhar');
    await browser.keyboard.press('Escape');
    await expect(screen.getByRole('dialog', 'Balcão refrigerado')).toHaveCount(0);
  });
});

describe('prévia flutuante', { tags: ['portal', 'previa'], session: 'rt' }, () => {
  test('lote: a prévia mostra o lote vencido e "Dar baixa" abre a baixa', { ...jev }, async ({ app, screen, browser, agent }) => {
    try {
      const dados = await abrirComDados(app, screen, browser, 'lots', 'Validades e lotes');
      const alvo = await larguraDoAlvo(browser);
      const gatilho = screen.getByRole('button', PREVIA.lote.produto);
      await gatilho.scrollIntoView();
      if (alvo === 'celular') {
        const altura = await browser.evaluate((n: string) => [...document.querySelectorAll('[data-previa^="lote:"]')].find((b) => b.textContent === n)!.getBoundingClientRect().height, PREVIA.lote.produto);
        expect(altura, 'no celular o nome do lote é um alvo de pelo menos 44 px').toBeGreaterThanOrEqual(44);
      }
      await gatilho.tap();
      const previa = screen.getByRole('dialog', PREVIA.lote.produto);
      await expect(previa).toBeVisible();
      await expect(gatilho).toHaveAttribute('aria-expanded', 'true');
      expect(await dadosDaPrevia(browser)).toEqual({
        'Código': PREVIA.lote.codigo, 'Unidade': dados.unidade, 'Preparo': await dataCurta(browser, dados.preparo),
        'Validade': await dataCurta(browser, dados.validade), 'Responsável': PREVIA.lote.dono,
      });
      expect(await seloDaPrevia(browser)).toBe('Vencido');
      await conferirPosicao(browser, alvo);
      await agent.assert(`um cartão flutuante mostra o lote "${PREVIA.lote.produto}" com o selo "Vencido"`);
      await capturar(app, `previa-lote-${alvo}`);

      await browser.keyboard.press('Escape');
      await expect(previa).toBeHidden();
      expect(await focoNoGatilho(browser), 'o foco volta ao nome do lote').toBe('lote');

      await gatilho.tap();
      await previa.getByRole('button', 'Dar baixa').tap();
      await expect(previa).toBeHidden();
      const baixa = screen.getByRole('dialog', 'Registrar baixa de lote');
      await expect(baixa).toBeVisible();
      await baixa.getByRole('button', 'Cancelar').tap();
      await expect(baixa).toBeHidden();
    } finally {
      await browser.unrouteAll();
    }
  });

  test('equipamento: a prévia mostra a última leitura e "Registrar leitura" já vem com o equipamento', { ...jev }, async ({ app, screen, browser, agent }) => {
    try {
      const dados = await abrirComDados(app, screen, browser, 'dashboard', '');
      const alvo = await larguraDoAlvo(browser);
      const gatilho = screen.getByRole('button', `${PREVIA.equipamento.nome} · 7,4 °C`);
      await gatilho.scrollIntoView();
      await gatilho.tap();
      const previa = screen.getByRole('dialog', PREVIA.equipamento.nome);
      await expect(previa).toBeVisible();
      await expect(previa.getByText('7,4 °C', { exact: true })).toBeVisible();
      expect(await dadosDaPrevia(browser)).toEqual({
        'Faixa': '0 a 4 °C', 'Horário': `${await dataCurta(browser, dados.hoje)} · ${PREVIA.equipamento.hora}`,
        'Unidade': dados.unidade,
        'Responsável': PREVIA.equipamento.pessoa,
      });
      expect(await seloDaPrevia(browser)).toBe('Acompanhar');
      // A barra de temperatura passa do fim da faixa (7,4 °C numa faixa de 0 a 4 °C ocupa mais de 80% do trilho).
      const barra = await browser.evaluate(() => parseFloat((document.querySelector('#previa-flutuante .reading-bar i') as HTMLElement).style.width));
      expect(barra).toBeGreaterThan(80);
      await expect(previa.getByRole('button', 'Registrar ação')).toBeVisible();
      await conferirPosicao(browser, alvo);
      await agent.assert(`um cartão flutuante mostra a leitura "7,4 °C" do equipamento "${PREVIA.equipamento.nome}"`);
      await capturar(app, `previa-equipamento-${alvo}`);

      await browser.keyboard.press('Escape');
      await expect(previa).toBeHidden();
      expect(await focoNoGatilho(browser), 'o foco volta ao nome do equipamento').toBe('leitura');

      await gatilho.tap();
      await previa.getByRole('button', 'Registrar leitura').tap();
      const medicao = screen.getByRole('dialog', 'Registrar medição');
      await expect(medicao).toBeVisible();
      await expect(medicao.getByRole('combobox', 'Equipamento')).toHaveValue('9f1b6a52-0d3c-4e7a-9a51-7d1f00a0e001');
      await medicao.getByRole('button', 'Cancelar').tap();
      await expect(medicao).toBeHidden();

      if (alvo === 'desktop') {
        // No computador, passar o mouse pelo nome mostra a prévia sem clicar.
        await screen.getByRole('button', `${PREVIA.lote.produto} · ${PREVIA.lote.codigo}`).hover();
        await expect(screen.getByRole('dialog', PREVIA.lote.produto)).toBeVisible();
      }
    } finally {
      await browser.unrouteAll();
    }
  });

  test('não conformidade: a prévia mostra prazo e responsável e "Abrir" abre o plano', { ...jev }, async ({ app, screen, browser, agent }) => {
    try {
      const dados = await abrirComDados(app, screen, browser, 'issues', 'Não conformidades');
      const alvo = await larguraDoAlvo(browser);
      const gatilho = screen.getByRole('button', PREVIA.nc.titulo);
      await gatilho.scrollIntoView();
      await gatilho.tap();
      const previa = screen.getByRole('dialog', PREVIA.nc.titulo);
      await expect(previa).toBeVisible();
      expect(await dadosDaPrevia(browser)).toEqual({
        'Unidade': dados.unidade, 'Prazo': await dataCurta(browser, dados.prazo), 'Responsável': PREVIA.nc.responsavel, 'Gravidade': 'Alta',
      });
      expect(await seloDaPrevia(browser)).toBe('Pendente');
      await conferirPosicao(browser, alvo);
      await agent.assert(`um cartão flutuante mostra a não conformidade "${PREVIA.nc.titulo}" com o responsável "${PREVIA.nc.responsavel}"`);
      await capturar(app, `previa-nc-${alvo}`);

      await browser.keyboard.press('Escape');
      await expect(previa).toBeHidden();
      expect(await focoNoGatilho(browser), 'o foco volta ao título da NC').toBe('nc');

      await gatilho.tap();
      await previa.getByRole('button', 'Abrir').tap();
      const plano = screen.getByRole('dialog', 'Definir ação corretiva');
      await expect(plano).toBeVisible();
      await plano.getByRole('button', 'Cancelar').tap();
      await expect(plano).toBeHidden();

      // Na Visão geral, a ação corretiva da NC abre a mesma prévia; só uma fica aberta por vez.
      await app.open(`/portal/?r=${Date.now()}#dashboard`);
      await expect(screen.getByRole('heading', 'Pendências')).toBeVisible();
      const daAcao = screen.getByRole('button', PREVIA.nc.acao);
      await daAcao.scrollIntoView();
      await daAcao.tap();
      await expect(screen.getByRole('dialog', PREVIA.nc.titulo)).toBeVisible();
      const doLote = screen.getByRole('button', `${PREVIA.lote.produto} · ${PREVIA.lote.codigo}`);
      await doLote.scrollIntoView();
      await doLote.tap();
      await expect(screen.getByRole('dialog', PREVIA.lote.produto)).toBeVisible();
      await expect(screen.getByRole('dialog', PREVIA.nc.titulo)).toHaveCount(0);
      // Tocar fora fecha.
      await screen.getByRole('heading', 'Pendências').tap();
      await expect(screen.getByRole('dialog', PREVIA.lote.produto)).toHaveCount(0);
    } finally {
      await browser.unrouteAll();
    }
  });
});
