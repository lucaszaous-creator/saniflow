import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

// As telas da landing são capturas reais (site/screens): o Início, Revisar e
// imprimir e Validades do app iOS em modo de demonstração, e a Visão geral da
// demonstração do portal. Cada uma é conferida pelo localizador exato (o alt),
// carregada de verdade (naturalWidth) e na proporção do arquivo, sem salto de
// layout. Os botões das lojas seguem site/lojas.json: hoje só o Google Play.
// Sem Jev: é tudo medido no código.

const PLAY = 'https://play.google.com/store/apps/details?id=com.royalhoteis.manutencao';

const PAGINAS = [
  {
    caminho: '/',
    app: 'Na mesa da gestão. Na mão de quem faz.',
    topo: 'Tela Início do aplicativo Bopra no iPhone, unidade Vila Nova: 6 lotes, 3 críticas, checklist em 98%, 6 câmaras e o botão Novo lote de produção. Dados fictícios.',
    legenda: 'Tela real do aplicativo iOS em modo de demonstração, com dados fictícios.',
    demonstracao: 'Abrir demonstração →',
    telasDoApp: [
      'Tela Revisar e imprimir do aplicativo Bopra no iPhone: arroz cozido e carne moída refogada, congelados, com validade calculada até 03/02/2027 e o botão Gerar 3 etiquetas. Dados fictícios.',
      'Tela Validades do aplicativo Bopra no iPhone: 1 lote vencido, 2 vencendo em 48 horas e 3 no prazo, com o molho bechamel da Geladeira 2 vencido há um dia. Dados fictícios.',
    ],
    portal: 'Visão geral do portal Bopra na demonstração: 2 pendências críticas, 5 que pedem atenção, 1 de 4 visitas concluídas, 3 não conformidades em aberto e o molho bechamel L-0111-04 vencido no Hospital São Lucas. Dados fictícios.',
    aviso: 'O aplicativo Android está disponível no Google Play. O aplicativo iOS está em validação e ainda não foi publicado na App Store.',
    play: 'Disponível no Google Play',
    appStore: 'Baixar na App Store',
  },
  {
    caminho: '/es/',
    app: 'En el escritorio de la gestión. En la mano de quien hace.',
    topo: 'Pantalla de inicio de la app Bopra en iPhone, en portugués, unidad Vila Nova: 6 lotes, 3 críticos, checklist al 98 %, 6 cámaras y el botón para un nuevo lote de producción. Datos ficticios.',
    legenda: 'Pantalla real de la app para iOS en modo de demostración, en portugués y con datos ficticios.',
    demonstracao: 'Demo en portugués →',
    telasDoApp: [
      'Pantalla para revisar e imprimir etiquetas de la app Bopra en iPhone, en portugués: arroz cocido y carne molida, congelados, con vencimiento calculado al 03/02/2027 y el botón para generar 3 etiquetas. Datos ficticios.',
      'Pantalla de vencimientos de la app Bopra en iPhone, en portugués: 1 lote vencido, 2 que vencen en 48 horas y 3 dentro del plazo, con la salsa bechamel de la heladera 2 vencida hace un día. Datos ficticios.',
    ],
    portal: 'Resumen del portal Bopra en la demostración: 2 pendientes críticos, 5 que requieren atención, 1 de 4 visitas finalizadas, 3 no conformidades abiertas y un lote de salsa bechamel vencido en el Hospital São Lucas. Datos ficticios.',
    aviso: 'La app para Android ya está disponible en Google Play. La app para iOS está en validación y todavía no se publicó en App Store.',
    play: 'Disponible en Google Play',
    appStore: 'Descargar en App Store',
  },
];

/** Rola até a imagem, espera ela decodificar e devolve o que foi carregado e o tamanho na tela. */
const medir = (alt: string) =>
  (async () => {
    const img = [...document.querySelectorAll('img')].find((i) => i.alt === alt);
    if (!img) return null;
    img.scrollIntoView({ block: 'center', behavior: 'instant' });
    await img.decode().catch(() => undefined);
    const caixa = img.getBoundingClientRect();
    return {
      natural: img.naturalWidth,
      proporcaoDoArquivo: img.naturalWidth / img.naturalHeight,
      proporcaoNaTela: caixa.width / caixa.height,
      atributos: [img.getAttribute('width'), img.getAttribute('height')],
      preguicosa: img.loading === 'lazy',
      arquivo: new URL(img.currentSrc).pathname,
    };
  })();

for (const pagina of PAGINAS) {
  describe(`telas reais da landing (${pagina.caminho})`, { tags: ['site'] }, () => {
    test('o topo mostra a tela real do Início do app, carregada já e com a legenda honesta', async ({ app, screen, browser }) => {
      await browser.emulateMedia({ reducedMotion: 'reduce' });
      await app.open(pagina.caminho);
      const tela = screen.getByRole('img', { name: pagina.topo, exact: true });
      await expect(tela).toBeVisible();
      const medida = await browser.evaluate(medir, pagina.topo);
      expect(medida).not.toBeNull();
      expect(medida!.natural).toBeGreaterThan(0);
      expect(medida!.preguicosa).toBe(false);
      expect(medida!.arquivo).toMatch(/\/screens\/ios\/inicio-(390|780)\.webp$/);
      expect(medida!.atributos).toEqual(['390', '846']);
      expect(Math.abs(medida!.proporcaoNaTela - medida!.proporcaoDoArquivo)).toBeLessThan(0.02);
      await expect(screen.getByText(pagina.legenda, { exact: false })).toBeVisible();
      await expect(screen.getByRole('link', { name: pagina.demonstracao, exact: true })).toBeVisible();
      // Nenhuma tela desenhada nem prévia HTML em iframe sobrou na página.
      expect(await browser.evaluate(() => document.querySelectorAll('iframe, .laptop, .phone-card, .float-chip').length)).toBe(0);
    });

    test('a seção dos aplicativos mostra duas telas reais do app iOS', async ({ app, screen, browser }) => {
      await browser.emulateMedia({ reducedMotion: 'reduce' });
      await app.open(pagina.caminho);
      const secao = screen.getByRole('region', { name: pagina.app, exact: true });
      for (const alt of pagina.telasDoApp) {
        const medida = await browser.evaluate(medir, alt);
        expect(medida, alt).not.toBeNull();
        await expect(secao.getByRole('img', { name: alt, exact: true })).toBeVisible();
        expect(medida!.natural, alt).toBeGreaterThan(0);
        expect(medida!.preguicosa, alt).toBe(true);
        expect(medida!.atributos, alt).toEqual(['390', '846']);
        expect(Math.abs(medida!.proporcaoNaTela - medida!.proporcaoDoArquivo), alt).toBeLessThan(0.02);
      }
      await expect(secao.getByText(pagina.aviso, { exact: false })).toBeVisible();
    });

    test('a faixa do portal mostra a captura real da demonstração', async ({ app, screen, browser }) => {
      await browser.emulateMedia({ reducedMotion: 'reduce' });
      await app.open(pagina.caminho);
      const medida = await browser.evaluate(medir, pagina.portal);
      expect(medida).not.toBeNull();
      await expect(screen.getByRole('img', { name: pagina.portal, exact: true })).toBeVisible();
      expect(medida!.natural).toBeGreaterThan(0);
      expect(medida!.arquivo).toMatch(/\/screens\/portal\/(painel-do-dia|panel-del-dia)-(1000|2000)\.webp$/);
      expect(medida!.atributos).toEqual(['1000', '625']);
      expect(Math.abs(medida!.proporcaoNaTela - medida!.proporcaoDoArquivo)).toBeLessThan(0.02);
      // A captura cabe na largura da tela, sem rolar para o lado.
      expect(await browser.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    });

    test('os botões das lojas seguem site/lojas.json: Google Play sim, App Store não', async ({ app, screen, browser }) => {
      await app.open(pagina.caminho);
      for (const lugar of [screen.getByRole('region', { name: pagina.app, exact: true }), screen.getByRole('contentinfo')]) {
        const play = lugar.getByRole('link', { name: pagina.play, exact: true });
        await play.scrollIntoView();
        await expect(play).toBeVisible();
        await expect(play).toHaveAttribute('href', PLAY);
        await expect(play).toHaveAttribute('target', '_blank');
        await expect(play).toHaveAttribute('rel', 'noopener');
        await expect(lugar.getByRole('link', { name: pagina.appStore, exact: true })).toHaveCount(0);
      }
      expect(await browser.evaluate(() => document.querySelectorAll('a[href*="apps.apple.com"], [data-lojas]').length)).toBe(0);
    });
  });
}
