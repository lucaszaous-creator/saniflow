import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

// Os três destaques da landing de 05/11/2026, conferidos pelo localizador exato:
// - "Agendar uma conversa" ao lado de "Começar 14 dias grátis" (cabeçalho,
//   topo, planos e rodapé), levando ao formulário de contato já na escolha da
//   conversa, com o campo do melhor horário; o pedido vai para a mesma rota da
//   avaliação (POST /v1/web/pedido-acesso) com motivo "conversa";
// - o botão do Google Play no topo, logo abaixo das ações;
// - o cartão de Etiquetas em destaque nos módulos, com as duas telas reais.
// Sem Jev: é tudo medido no código.

const PLAY = 'https://play.google.com/store/apps/details?id=com.royalhoteis.manutencao';

const PAGINAS = [
  {
    caminho: '/',
    topo: /^O caderno de boas práticas que se preenche sozinho/,
    modulos: 'Tudo que o caderno de registros nunca fez por você',
    principal: 'Começar 14 dias grátis',
    conversa: 'Agendar uma conversa',
    escolhaConversa: 'Agendar uma conversa',
    horario: 'Melhor dia e horário para conversar (opcional)',
    enviarConversa: 'Pedir a conversa',
    enviarAvaliacao: 'Solicitar acesso de avaliação',
    recebido: 'Recebemos o seu pedido de conversa.',
    play: 'Disponível no Google Play',
    etiquetas: 'A etiqueta sai do registro da produção',
    itens: ['QR code que abre o rastreio do lote', 'Impressora térmica por Bluetooth ou Wi-Fi, no Android e no iPhone', 'Reimpressão com o motivo registrado no lote'],
    telas: [
      'Tela Etiquetar do aplicativo Bopra no iPhone: arroz cozido com 2 etiquetas e carne moída refogada com 1, somando 3 etiquetas de 2 produtos, e o botão Revisar e imprimir. Dados fictícios.',
      'Tela Rastreio do lote do aplicativo Bopra no iPhone: molho bechamel L-0111-01 com o QR code da etiqueta, manipulação, validade, conservação, responsável e o histórico com a etiqueta emitida. Dados fictícios.',
    ],
  },
  {
    caminho: '/es/',
    topo: /^El cuaderno de buenas prácticas que se llena solo/,
    modulos: 'Todo lo que el cuaderno de registros nunca hizo por ti',
    principal: 'Unirme al acceso anticipado',
    conversa: 'Agendar una conversación',
    escolhaConversa: 'Agendar una conversación',
    horario: 'Mejor día y horario para conversar (opcional)',
    enviarConversa: 'Pedir la conversación',
    enviarAvaliacao: 'Unirme al acceso anticipado',
    recebido: 'Recibimos tu pedido de conversación.',
    play: 'Disponible en Google Play',
    etiquetas: 'La etiqueta sale del registro de producción',
    itens: ['Código QR que abre la trazabilidad del lote', 'Impresora térmica por Bluetooth o Wi-Fi, en Android y en iPhone', 'Reimpresión con el motivo registrado en el lote'],
    telas: [
      'Pantalla para etiquetar de la app Bopra en iPhone, en portugués: arroz cocido con 2 etiquetas y carne molida con 1, en total 3 etiquetas de 2 productos, y el botón para revisar e imprimir. Datos ficticios.',
      'Pantalla de trazabilidad del lote de la app Bopra en iPhone, en portugués: salsa bechamel L-0111-01 con el código QR de la etiqueta, elaboración, vencimiento, conservación, responsable y el historial con la etiqueta emitida. Datos ficticios.',
    ],
  },
];

for (const pagina of PAGINAS) {
  describe(`destaques da landing (${pagina.caminho})`, { tags: ['site', 'landing'] }, () => {
    test('o topo tem "Agendar uma conversa" ao lado da ação principal e o Google Play logo abaixo', async ({ app, screen, browser }) => {
      await browser.emulateMedia({ reducedMotion: 'reduce' });
      await app.open(pagina.caminho);
      const topo = screen.getByRole('region', { name: pagina.topo });
      const principal = topo.getByRole('link', { name: pagina.principal, exact: true });
      const conversa = topo.getByRole('link', { name: pagina.conversa, exact: true });
      await expect(principal).toBeVisible();
      await expect(principal).toHaveAttribute('href', '#contato');
      await expect(conversa).toBeVisible();
      await expect(conversa).toHaveAttribute('href', '#agendar');
      const play = topo.getByRole('link', { name: pagina.play, exact: true });
      await expect(play).toBeVisible();
      await expect(play).toHaveAttribute('href', PLAY);
      // Lado a lado no computador; no celular, um embaixo do outro. O Google Play vem logo depois.
      const caixas = await browser.evaluate(() => {
        const r = (seletor: string) => document.querySelector(seletor)!.getBoundingClientRect();
        const acoes = [...document.querySelectorAll('.hero-actions a')].map((a) => a.getBoundingClientRect());
        return { principal: acoes[0], conversa: acoes[1], play: r('.hero-store a[data-loja="android"]'), largura: window.innerWidth };
      });
      if (caixas.largura > 900) expect(Math.abs(caixas.principal.top - caixas.conversa.top), 'as duas ações na mesma linha').toBeLessThan(2);
      expect(caixas.play.top, 'o Google Play vem abaixo das ações').toBeGreaterThanOrEqual(Math.max(caixas.principal.bottom, caixas.conversa.bottom));
      expect(caixas.play.top - Math.max(caixas.principal.bottom, caixas.conversa.bottom), 'e logo abaixo delas').toBeLessThan(40);
      // Nenhuma ação leva a demonstração.
      expect(await browser.evaluate(() => [...document.querySelectorAll('a[href]')].filter((a) => /demo|mobile-preview/.test(a.getAttribute('href') ?? '')).length)).toBe(0);
    });

    test('"Agendar uma conversa" aparece no cabeçalho, nos planos e no rodapé, sempre para #agendar', async ({ app, screen, browser }) => {
      await app.open(pagina.caminho);
      const largura = await browser.evaluate(() => window.innerWidth);
      if (largura > 960) {
        const cabecalho = screen.getByRole('banner');
        await expect(cabecalho.getByRole('link', { name: pagina.conversa, exact: true })).toHaveAttribute('href', '#agendar');
      } else {
        await screen.getByRole('button', { name: /^Abrir men[uú]$/ }).tap();
        await expect(screen.getByRole('navigation', { name: /^Navega(ção móvel|ción móvil)$/ }).getByRole('link', { name: pagina.conversa, exact: true })).toHaveAttribute('href', '#agendar');
        await screen.getByRole('button', { name: /^(Fechar menu|Cerrar menú)$/ }).tap();
      }
      const planos = browser.locator('.pricing-actions a[href="#agendar"]');
      await expect(planos).toHaveCount(1);
      await expect(planos).toHaveText(pagina.conversa);
      await expect(screen.getByRole('contentinfo').getByRole('link', { name: pagina.conversa, exact: true })).toHaveAttribute('href', '#agendar');
      expect(await browser.evaluate(() => [...document.querySelectorAll('a[href="#agendar"]')].every((a) => (a as HTMLElement).dataset.motivo === 'conversa'))).toBe(true);
    });

    test('a conversa abre o formulário já na escolha certa, com o melhor horário, e envia o motivo', async ({ app, screen, browser }) => {
      await browser.emulateMedia({ reducedMotion: 'reduce' });
      await app.open(pagina.caminho);
      await expect(screen.getByRole('textbox', pagina.horario)).toBeHidden();
      await expect(screen.getByRole('button', { name: pagina.enviarAvaliacao, exact: false })).toBeVisible();
      await screen.getByRole('region', { name: pagina.topo }).getByRole('link', { name: pagina.conversa, exact: true }).tap();
      await expect.poll(() => browser.evaluate(() => location.hash)).toBe('#agendar');
      await expect(screen.getByRole('radio', pagina.escolhaConversa)).toBeChecked();
      const horario = screen.getByRole('textbox', pagina.horario);
      await expect(horario).toBeVisible();
      await expect(browser.locator('#contact-form .form-title')).toHaveText(pagina.conversa);
      await screen.getByRole('textbox', { name: /^(Nome|Nombre)$/ }).fill('Bia Rocha');
      await screen.getByRole('textbox', { name: /^(E-mail profissional|Correo de trabajo)$/ }).fill('bia@example.invalid');
      await screen.getByRole('textbox', { name: /^(Empresa ou consultoria|Empresa o consultora)$/ }).fill('Consultoria Bia');
      await horario.fill('Terça à tarde, depois das 14h');
      // A rota tem limite de 5 pedidos por IP em 15 minutos: o teste confere o que a
      // página envia e responde como a API (202). O contrato da API está em
      // api/test/auditoria-2026-11-01.test.js ("pedido de conversa").
      const corpos: any[] = [];
      await browser.route('**/v1/web/pedido-acesso', (route: any) => {
        corpos.push(JSON.parse(route.request.postData ?? '{}'));
        return route.fulfill({ status: 202, json: { ok: true } });
      });
      await screen.getByRole('button', { name: pagina.enviarConversa, exact: false }).tap();
      await expect(browser.locator('#contact-form .form-sent[role="status"]')).toContainText(pagina.recebido);
      expect(corpos).toHaveLength(1);
      expect(corpos[0]).toMatchObject({ motivo: 'conversa', horario: 'Terça à tarde, depois das 14h', nome: 'Bia Rocha', empresa: 'Consultoria Bia', email: 'bia@example.invalid' });
    });

    test('o cartão de Etiquetas abre os módulos, na largura toda, com as duas telas reais carregadas', async ({ app, screen, browser }) => {
      await browser.emulateMedia({ reducedMotion: 'reduce' });
      await app.open(pagina.caminho);
      const modulos = screen.getByRole('region', { name: pagina.modulos, exact: true });
      const cartao = modulos.getByRole('article', { name: pagina.etiquetas, exact: true });
      await cartao.scrollIntoView();
      await expect(cartao).toBeVisible();
      await expect(cartao.getByRole('heading', { name: pagina.etiquetas, exact: true })).toBeVisible();
      for (const item of pagina.itens) await expect(cartao.getByText(item, { exact: true })).toBeVisible();
      for (const alt of pagina.telas) {
        const tela = cartao.getByRole('img', { name: alt, exact: true });
        await tela.scrollIntoView();
        await expect(tela).toBeVisible();
        const medida = await browser.evaluate(async (a: string) => {
          const img = [...document.querySelectorAll('img')].find((i) => i.alt === a)!;
          await img.decode().catch(() => undefined);
          const caixa = img.getBoundingClientRect();
          return { natural: img.naturalWidth, arquivo: new URL(img.currentSrc).pathname, proporcao: Math.abs(caixa.width / caixa.height - img.naturalWidth / img.naturalHeight) };
        }, alt);
        expect(medida.natural, alt).toBeGreaterThan(0);
        expect(medida.arquivo, alt).toMatch(/\/screens\/ios\/(etiquetar-lista|rastreio)-(390|780)\.webp$/);
        expect(medida.proporcao, alt).toBeLessThan(0.02);
      }
      // É o primeiro cartão dos módulos e ocupa a largura da grade.
      const posicao = await browser.evaluate(() => {
        const grade = document.querySelector('#plataforma .mosaic')!, primeiro = grade.firstElementChild as HTMLElement;
        return { primeiro: primeiro.id, largura: primeiro.getBoundingClientRect().width, grade: grade.getBoundingClientRect().width };
      });
      expect(posicao.primeiro).toBe('etiquetas');
      expect(Math.abs(posicao.largura - posicao.grade)).toBeLessThan(2);
      expect(await browser.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    });
  });
}
