import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { readFileSync } from 'node:fs';

// Treinamentos > Como usar o Bopra (site/portal/tutoriais.js): vídeos de cerca
// de 50 s, feitos por tutoriais/ (README). O e2e confere de forma exata a aba,
// os cartões do catálogo, o vídeo carregado com a legenda, o pulo de capítulo
// e o "Fazer agora", que abre a área e o guia dela. O Jev confere na tela um
// fato só por vez, com o elemento já rolado para a vista. Sem a chave da
// TypeSafe os passos do Jev se pulam e o resto roda.
const comJev = Boolean(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const CATALOGO = JSON.parse(readFileSync('site/portal/dados/tutoriais.json', 'utf8'));
const LOTES = CATALOGO.videos.find((v: any) => v.id === 'validades-e-lotes');
const BAIXA = LOTES.capitulos.find((c: any) => c.titulo === 'Dar baixa');
// Frase da legenda de Validades e lotes no instante t (segundos), do arquivo publicado.
const segundos = (h: string) => h.split(':').reduce((a, p) => a * 60 + Number(p), 0);
const fraseEm = (t: number) => readFileSync(`site/portal/${LOTES.legendas}`, 'utf8').split('\n\n').map((b) => b.split('\n'))
  .map((l) => ({ faixa: l.find((x) => x.includes('-->')), texto: l[l.length - 1] })).filter((c) => c.faixa)
  .find((c) => { const [a, b] = c.faixa!.split(' --> ').map(segundos); return t >= a && t <= b; })?.texto;

async function abrirAba(app: any, screen: any) {
  await app.open('/portal/#trainings');
  await expect(screen.getByRole('heading', { level: 1, name: 'Treinamentos' })).toBeVisible();
  await screen.getByRole('tab', 'Como usar o Bopra').tap();
  await expect(screen.getByRole('tab', 'Como usar o Bopra')).toHaveAttribute('aria-selected', 'true');
  // Espera o catálogo de verdade, não o "Carregando vídeos…".
  await expect(screen.getByRole('heading', 'Segurança alimentar')).toBeVisible();
}

describe('tutoriais: Como usar o Bopra', { tags: ['portal', 'treinamentos', 'tutoriais'], session: 'rt' }, () => {
  test('a aba lista os vídeos por trilha, com duração e o destaque para começar', async ({ app, screen, browser, agent }) => {
    await abrirAba(app, screen);
    for (const v of CATALOGO.videos) {
      // O cartão pelo id do vídeo: um título pode aparecer no resumo de outro.
      await expect(browser.locator(`article[data-tutorial="${v.id}"] .tutorial-capa`)).toHaveAttribute('aria-label', new RegExp(`^Assistir: ${v.titulo}, `));
      await expect(browser.locator(`article[data-tutorial="${v.id}"] .tutorial-card-rodape`)).toContainText('Novo');
    }
    await expect(browser.locator('.tutorial-hero h2')).toHaveText(CATALOGO.videos[0].titulo);
    await expect(browser.locator('.tutorial-progresso')).toContainText(`0 de ${CATALOGO.videos.length} vídeos assistidos`);
    const sobra = await browser.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(sobra, 'a aba rola para o lado').toBeLessThanOrEqual(0);
    // As capas carregam ao chegar na vista (loading="lazy"): rola até cada uma e espera.
    const capas = await browser.evaluate(async () => {
      const imgs = [...document.querySelectorAll<HTMLImageElement>('.tutorial-card img')];
      for (const img of imgs) {
        img.scrollIntoView({ block: 'center' });
        if (!img.complete) await new Promise((ok) => { img.addEventListener('load', ok, { once: true }); img.addEventListener('error', ok, { once: true }); });
      }
      window.scrollTo(0, 0);
      return imgs.map((i) => i.naturalWidth);
    });
    expect(capas.every((w) => w > 0), 'todas as capas carregaram').toBe(true);
    if (comJev) {
      await browser.locator('.tutorial-hero').scrollIntoView();
      const botao = `Assistir · ${CATALOGO.videos[0].duracao} s`;
      await expect(browser.locator('.tutorial-hero .button-primary')).toHaveText(botao);
      await agent.assert(`há um botão azul com o texto "${botao}"`, { vision: 'only' });
    }
  });

  test('o player abre com legenda, pula de capítulo e marca o capítulo atual', async ({ screen, app, browser, agent }) => {
    await abrirAba(app, screen);
    await screen.getByRole('button', /^Assistir: Validades e lotes/).tap();
    const janela = screen.getByRole('dialog', 'Validades e lotes');
    await expect(janela).toBeVisible();
    await expect.poll(() => browser.evaluate(() => (document.querySelector('dialog[open] video') as HTMLVideoElement)?.readyState ?? 0)).toBeGreaterThanOrEqual(1);
    const legenda = await browser.evaluate(() => document.querySelector<HTMLVideoElement>('dialog[open] video')!.textTracks[0]?.mode);
    expect(legenda, 'a legenda em português vem ligada').toBe('showing');
    await expect(janela.getByRole('button', /Abertura/)).toHaveAttribute('aria-current', '');

    await janela.getByRole('button', /Dar baixa/).tap();
    await expect.poll(() => browser.evaluate(() => document.querySelector<HTMLVideoElement>('dialog[open] video')!.currentTime)).toBeGreaterThanOrEqual(BAIXA.inicio);
    await expect(janela.getByRole('button', /Dar baixa/)).toHaveAttribute('aria-current', '');
    // As legendas do vídeo chegaram (o arquivo .vtt carregou e tem frases).
    await expect.poll(() => browser.evaluate(() => document.querySelector<HTMLVideoElement>('dialog[open] video')!.textTracks[0]?.cues?.length ?? 0)).toBeGreaterThan(5);
    if (comJev) {
      // Parado um pouco depois do início do capítulo, com o balão do passo na tela.
      await browser.evaluate((t: number) => { const v = document.querySelector<HTMLVideoElement>('dialog[open] video')!; v.pause(); v.currentTime = t + 2.6; }, BAIXA.inicio);
      await expect.poll(() => browser.evaluate(() => document.querySelector<HTMLVideoElement>('dialog[open] video')!.seeking)).toBe(false);
      // A legenda daquele instante, lida do .vtt: texto grande, que o Jev lê no quadro.
      await expect.poll(() => browser.evaluate(() => [...(document.querySelector<HTMLVideoElement>('dialog[open] video')!.textTracks[0]?.activeCues ?? [])].length)).toBeGreaterThan(0);
      const frase = await browser.evaluate(() => (document.querySelector<HTMLVideoElement>('dialog[open] video')!.textTracks[0].activeCues![0] as VTTCue).text);
      expect(frase).toBe(fraseEm(BAIXA.inicio + 2.6));
      // O quadro do vídeo e o capítulo atual já foram conferidos de forma exata
      // (tempo, legenda e aria-current); o Jev confere a saída para a prática.
      const fazer = janela.getByRole('button', 'Fazer agora: abrir Validades e lotes');
      await fazer.scrollIntoView();
      await agent.assert('há um botão azul com o texto "Fazer agora: abrir Validades e lotes"', { vision: 'only' });
    }
    // "Próximo" troca o vídeo na mesma janela, que continua sendo o player.
    await janela.getByRole('button', 'Próximo: Temperaturas').tap();
    const seguinte = screen.getByRole('dialog', 'Temperaturas');
    await expect(seguinte).toBeVisible();
    await expect.poll(() => browser.evaluate(() => document.querySelector<HTMLVideoElement>('dialog[open] video')?.currentSrc.split('/').pop())).toMatch(/^temperaturas\.(webm|mp4)$/);
    expect(await browser.evaluate(() => document.querySelector('dialog[open]')?.classList.contains('tutorial-dialog')), 'a janela continua sendo o player').toBe(true);
    await expect(seguinte.getByRole('button', /Abertura/)).toHaveAttribute('aria-current', '');
    await seguinte.getByRole('button', 'Fechar').tap();
  });

  test('ao terminar, "Fazer agora" abre Validades e lotes com o guia, e o vídeo fica assistido', async ({ screen, app, browser, agent }) => {
    await abrirAba(app, screen);
    await screen.getByRole('button', /^Assistir: Validades e lotes/).tap();
    const janela = screen.getByRole('dialog', 'Validades e lotes');
    await expect.poll(() => browser.evaluate(() => (document.querySelector('dialog[open] video') as HTMLVideoElement)?.readyState ?? 0)).toBeGreaterThanOrEqual(1);
    await browser.evaluate(() => { const v = document.querySelector<HTMLVideoElement>('dialog[open] video')!; v.muted = true; v.currentTime = v.duration - 0.4; void v.play(); });
    const fazer = janela.getByRole('button', 'Fazer agora: abrir Validades e lotes');
    await expect(fazer).toBeFocused();
    await expect(janela.getByText('Pronto. Abra a área e repita os passos com o guia.')).toBeVisible();

    await fazer.tap();
    await expect.poll(() => browser.evaluate(() => location.hash)).toBe('#lots');
    await expect(screen.getByRole('heading', { level: 1, name: 'Validades e lotes' })).toBeVisible();
    const guia = screen.getByRole('dialog', 'Registre cada lote aqui');
    await expect(guia).toBeVisible();
    if (comJev) await agent.assert('um balão do guia com o título "Registre cada lote aqui" está aberto na tela', { vision: 'only' });
    await guia.getByRole('button', 'Pular guia').tap();

    await abrirAba(app, screen);
    await expect(browser.locator('article[data-tutorial="validades-e-lotes"] .tutorial-card-rodape')).toContainText('Assistido');
    await expect(browser.locator('.tutorial-progresso')).toContainText(`1 de ${CATALOGO.videos.length} vídeos assistidos`);
  });
});
