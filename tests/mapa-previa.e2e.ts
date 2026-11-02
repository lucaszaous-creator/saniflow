import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { mkdir, writeFile } from 'node:fs/promises';
import { PREVIA, comDadosDaPrevia, snapshotReal } from './apoio/previa-dados.ts';

// Mapeamento temporário (sai antes do PR): o que cada linha de lote,
// leitura e não conformidade mostra hoje e o que acontece ao tocar nela.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const jev = semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {};

async function tocarERegistrar(browser: any, screen: any, alvoTexto: string) {
  const antes = await browser.evaluate(() => location.hash);
  const alvo = screen.getByRole('main').getByText(alvoTexto, { exact: true }).first();
  await alvo.scrollIntoView();
  const linha = await browser.evaluate((t: string) => {
    const el = [...document.querySelectorAll('main *')].find((n) => n.childElementCount === 0 && n.textContent?.trim() === t) as HTMLElement | undefined;
    const caixa = el?.closest('tr,article,.list-row,section') as HTMLElement | null;
    return { tag: caixa?.tagName, classe: caixa?.className, texto: caixa?.innerText.replace(/\s+/g, ' ').trim(), botoes: [...(caixa?.querySelectorAll('button') || [])].map((b) => `${b.textContent?.trim()} [${(b as HTMLElement).dataset.action || ''}]`),
      cursor: el ? getComputedStyle(el).cursor : '', ouvinteNaLinha: Boolean((caixa as any)?.onclick) };
  }, alvoTexto);
  await alvo.tap();
  const depois = await browser.evaluate(() => ({ hash: location.hash, dialogo: (document.querySelector('dialog[open]') as HTMLElement | null)?.innerText.slice(0, 80) || null, foco: document.activeElement?.tagName }));
  if (depois.dialogo) await browser.keyboard.press('Escape');
  return { alvoTexto, linha, antes, depois };
}

describe('mapa da prévia flutuante', { tags: ['portal', 'mapa'], session: 'rt' }, () => {
  test('o que lote, leitura e NC mostram e fazem ao toque', { ...jev }, async ({ app, screen, browser, agent }) => {
    await browser.emulateMedia({ reducedMotion: 'reduce' });
    await app.open('/portal/#dashboard');
    await expect(screen.getByRole('heading', 'Pendências')).toBeVisible();
    const { snap } = comDadosDaPrevia(await snapshotReal(browser));
    await browser.route('**/v1/portal/snapshot**', (route: any) => route.fulfill({ json: snap }));
    const alvo = (await browser.evaluate(() => window.innerWidth)) > 900 ? 'desktop' : 'celular';
    const mapa: Record<string, unknown> = { alvo };
    try {
      await app.open(`/portal/?r=${Date.now()}#dashboard`);
      await expect(screen.getByRole('heading', 'Pendências')).toBeVisible();
      mapa.visaoGeralLote = await tocarERegistrar(browser, screen, `${PREVIA.lote.produto} · ${PREVIA.lote.codigo}`);
      await app.open(`/portal/?r=${Date.now()}#dashboard`);
      mapa.visaoGeralLeitura = await tocarERegistrar(browser, screen, `${PREVIA.equipamento.nome} · 7,4 °C`);
      await app.open(`/portal/?r=${Date.now()}#dashboard`);
      mapa.visaoGeralNc = await tocarERegistrar(browser, screen, PREVIA.nc.acao);
      await app.open(`/portal/?r=${Date.now()}#dashboard`);
      await screen.getByRole('main').getByText(PREVIA.nc.acao, { exact: true }).first().scrollIntoView();
      await agent.assert(`a lista de pendências mostra a linha "${PREVIA.nc.acao}"`);

      await app.open(`/portal/?r=${Date.now()}#lots`);
      await expect(screen.getByRole('heading', { level: 1, name: 'Validades e lotes' })).toBeVisible();
      mapa.lotes = await tocarERegistrar(browser, screen, PREVIA.lote.produto);
      await screen.getByRole('main').getByText(PREVIA.lote.produto, { exact: true }).first().scrollIntoView();
      await agent.assert(`a tabela de lotes mostra o lote "${PREVIA.lote.produto}"`);

      await app.open(`/portal/?r=${Date.now()}#temperatures`);
      await expect(screen.getByRole('heading', { level: 1, name: 'Temperaturas' })).toBeVisible();
      mapa.temperaturas = await tocarERegistrar(browser, screen, PREVIA.equipamento.nome);
      mapa.cartaoEquipamento = await browser.evaluate((n: string) => [...document.querySelectorAll('.record-card')].find((c) => c.querySelector('h3')?.textContent === n)?.textContent, PREVIA.equipamento.nome);
      await screen.getByRole('main').getByText(PREVIA.equipamento.nome, { exact: true }).first().scrollIntoView();
      await agent.assert(`a tabela de medições mostra a leitura do equipamento "${PREVIA.equipamento.nome}"`);

      await app.open(`/portal/?r=${Date.now()}#issues`);
      await expect(screen.getByRole('heading', { level: 1, name: 'Não conformidades' })).toBeVisible();
      mapa.naoConformidades = await tocarERegistrar(browser, screen, PREVIA.nc.titulo);
      await screen.getByRole('main').getByText(PREVIA.nc.titulo, { exact: true }).first().scrollIntoView();
      await agent.assert(`um cartão de não conformidade mostra "${PREVIA.nc.titulo}"`);
    } finally {
      await browser.unrouteAll();
      await mkdir('.e2e/mapa', { recursive: true });
      await writeFile(`.e2e/mapa/previa-${alvo}.json`, JSON.stringify(mapa, null, 2));
    }
  });
});
