import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
// @ts-expect-error módulo JS da API, sem tipos
import { renderizar } from '../api/src/notificacoes/modelos.js';
// @ts-expect-error módulo JS de apoio dos testes da API, sem tipos
import { EXEMPLOS } from '../api/test/support/emails-exemplo.js';

// Os 7 e-mails transacionais (api/src/notificacoes/modelos.js) abertos no
// navegador com os dados de exemplo de api/test/support/emails-exemplo.js.
// O HTML é servido por uma rota interceptada em /__emails/<tipo>.html: nada
// passa pelo servidor nem pela fila. Primeiro as conferências exatas (título,
// botão, destino, pré-cabeçalho oculto, alvo de toque); depois o Jev confere
// um fato visível por e-mail, com o elemento rolado para a janela.

type Exemplo = { id: string; titulo: string; botao: string | null; mensagem: Record<string, unknown> & { url?: string } };
type Email = { assunto: string; texto: string; html: string };
const exemplos = EXEMPLOS as Exemplo[];
const emails: Record<string, Email> = Object.fromEntries(exemplos.map((e) => [e.id, renderizar(e.mensagem) as Email]));
const fraseDoPreheader = (html: string) => (html.match(/<div class="preheader"[^>]*>(.*?)&#847;/)?.[1] ?? '').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

const servirEmails = async (browser: any) => {
  await browser.route('**/__emails/*.html', (route: any) => {
    const id = new URL(route.request.url).pathname.split('/').pop()!.replace('.html', '');
    const email = emails[id];
    return email ? route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: email.html }) : route.fulfill({ status: 404, body: '' });
  });
};

const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);

const mostrar = (seletor: string) => {
  document.querySelector(seletor)?.scrollIntoView({ block: 'center' });
};

describe('e-mails transacionais', { tags: ['emails'] }, () => {
  for (const exemplo of exemplos) {
    test(`${exemplo.id}: título, botão, pré-cabeçalho oculto e largura`, async ({ app, browser, screen }) => {
      await servirEmails(browser);
      await app.open(`/__emails/${exemplo.id}.html`);
      await expect(browser).toHaveTitle(exemplo.titulo);
      await expect(screen.getByRole('heading', { level: 1 })).toHaveText(exemplo.titulo);
      await expect(screen.getByRole('img', { name: 'Bopra' })).toBeVisible();
      // Pré-cabeçalho: está no documento, com a frase do tipo, e não aparece.
      const preheader = browser.locator('.preheader');
      await expect(preheader).toBeHidden();
      await expect(preheader).toContainText(fraseDoPreheader(emails[exemplo.id].html));
      if (exemplo.botao) {
        const botao = screen.getByRole('link', { name: exemplo.botao, exact: true });
        await expect(botao).toBeVisible();
        await expect(botao).toHaveAttribute('href', String(exemplo.mensagem.url));
        // Alvo de toque de 44 px ou mais, medido.
        const altura = await browser.evaluate(() => document.querySelector('a.e-botao')!.getBoundingClientRect().height);
        expect(altura).toBeGreaterThanOrEqual(44);
      } else {
        await expect(browser.locator('a.e-botao')).toHaveCount(0);
      }
      // O cartão cabe na janela (no celular, sem rolagem lateral) e não passa de 600 px.
      const medidas = await browser.evaluate(() => ({ cartao: document.querySelector('.e-cartao')!.getBoundingClientRect().width, janela: innerWidth, pagina: document.documentElement.scrollWidth }));
      expect(medidas.cartao).toBeLessThanOrEqual(600);
      expect(medidas.pagina).toBeLessThanOrEqual(medidas.janela);
    });
  }
});

// Um fato concreto por e-mail, o que o olho confere e o código não.
const NA_TELA: Record<string, { rolarAte: string; fato: string }> = {
  recuperacao: { rolarAte: 'a.e-botao', fato: 'o botão azul "Definir nova senha" aparece abaixo do título "Redefina sua senha"' },
  boas_vindas: { rolarAte: 'a.e-botao', fato: 'o botão azul "Entrar no Bopra" aparece na tela' },
  convite: { rolarAte: '.e-selo[data-estado="atencao"]', fato: 'um selo âmbar diz "Vale até 09/11 às 14:30"' },
  pedido_acesso: { rolarAte: '.e-pendencia', fato: 'a mensagem "Temos 3 unidades e queremos testar o registro de temperaturas." aparece num quadro claro' },
  alerta_temperatura: { rolarAte: '.e-noite', fato: 'um cartão escuro mostra a leitura "7,8 °C" em números grandes e brancos' },
  resumo_validades: { rolarAte: '.e-selo[data-estado="critico"]', fato: 'o lote "Molho de tomate" aparece com um selo vermelho "Vencido em 01/11/2026"' },
  // O rótulo "unidades pedem atenção" o código confere (NO_CODIGO); o Jev fica com o que é visual.
  resumo_semanal: { rolarAte: '.e-noite', fato: 'um cartão escuro mostra o número "2" em algarismos grandes' },
};

// O texto que acompanha o fato visual, conferido no código antes de perguntar ao Jev.
const NO_CODIGO: Record<string, { seletor: string; texto: string }> = {
  resumo_semanal: { seletor: '.e-noite', texto: 'unidades pedem atenção' },
};

describe('e-mails na tela', { tags: ['emails', 'jev', 'visual'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, () => {
  for (const exemplo of exemplos) {
    test(`${exemplo.id}: o Jev confere o e-mail`, async ({ app, agent, browser }) => {
      await servirEmails(browser);
      await app.open(`/__emails/${exemplo.id}.html`);
      const { rolarAte, fato } = NA_TELA[exemplo.id];
      await expect(browser.locator(rolarAte).first()).toBeVisible();
      const texto = NO_CODIGO[exemplo.id];
      if (texto) await expect(browser.locator(texto.seletor).first()).toContainText(texto.texto);
      await browser.evaluate(mostrar, rolarAte);
      await agent.assert(fato, { vision: 'only' });
    });
  }
});
