import { describe, test } from '@e2e-dev/web';
import { credentials, expect } from 'e2e';

// Idioma e país da conta (fase 1 do espanhol; api/src/paises.js).
//
// A empresa local "Cocina Andina" fica no Chile, com espanhol como padrão
// (contaDoChile em api/scripts/localhost-server.mjs). O idioma vem da conta,
// não do navegador nem do país de onde se acessa; trocar o idioma só muda os
// textos. O país decide o que fica liberado: no Chile não há a biblioteca de
// normas brasileiras, CNPJ, UF nem o checkout em reais.
//
// Desktop e celular usam o mesmo servidor: cada teste começa voltando a conta
// ao padrão da empresa. A entrada tem limite por conta (10 em 15 minutos), então
// os testes usam a sessão 'cl' (tests/portal.setup.e2e.ts) e só o teste da tela
// de entrada entra de novo.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const SAUDACAO_ES = /^Buen(os días|as tardes|as noches), Valentina\.$/;
const SAUDACAO_PT = /^Bo(m dia|a tarde|a noite), Valentina\.$/;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Tela = any;

async function entrar({ app, screen }: Tela) {
  const cl = credentials.user('cl');
  await app.open(`/portal/?r=${Date.now()}`);
  await screen.getByRole('textbox', { name: /^(E-mail|Correo electrónico)$/ }).fill(cl.username);
  await screen.getByRole('textbox', { name: /^(Senha|Contraseña)$/ }).fill(cl.password);
  await screen.getByRole('button', { name: /^(Entrar na minha conta|Ingresar a mi cuenta)$/ }).tap();
  await expect(screen.getByRole('navigation', { name: /^Áreas d(o painel|el panel)$/ })).toBeAttached();
}

// Escolha da pessoa de volta a nenhuma: vale o padrão da empresa (espanhol).
async function voltarAoPadrao({ browser }: Tela) {
  const status = await browser.evaluate(async () => {
    const csrf = decodeURIComponent((document.cookie.match(/(?:^|; )__Host[-_]sf_csrf=([^;]+)/) || [])[1] || '');
    const r = await fetch('/v1/web/conta/idioma', { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf }, body: JSON.stringify({ idioma: null }) });
    return r.status;
  });
  expect(status, 'idioma da conta volta ao padrão da empresa').toBe(200);
}

// Sair sem passar pelo menu (no celular ele fica fechado) e sem deixar nada
// salvo no navegador: o próximo acesso é como de outro aparelho.
async function sair({ browser }: Tela) {
  await browser.evaluate(async () => {
    const csrf = decodeURIComponent((document.cookie.match(/(?:^|; )__Host[-_]sf_csrf=([^;]+)/) || [])[1] || '');
    await fetch('/v1/web/acesso/sair', { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf }, body: '{}' });
    try { localStorage.removeItem('bopra-idioma'); sessionStorage.removeItem('bopra-idioma-escolhido'); } catch { /* sem armazenamento */ }
  });
}

describe('idioma e país da conta', { tags: ['portal', 'idioma'] }, () => {
  test('a empresa no Chile abre o portal em espanhol, sem a Legislação do Brasil', { session: 'cl' }, async ({ app, screen, browser }) => {
    await app.open(`/portal/?r=${Date.now()}`);
    await voltarAoPadrao({ browser });
    await app.open(`/portal/?r=${Date.now()}#dashboard`);
    await expect(screen.getByRole('heading', { level: 1, name: SAUDACAO_ES })).toBeVisible();
    expect(await browser.evaluate(() => document.documentElement.lang)).toBe('es');
    expect(await browser.evaluate(() => document.getElementById('current-area')?.textContent)).toBe('Resumen');
    const menu = await browser.evaluate(() => [...document.querySelectorAll<HTMLElement>('.nav-item')].filter((n) => !n.hidden).map((n) => n.dataset.view ?? ''));
    expect(menu).toContain('temperatures');
    expect(menu, 'a biblioteca de normas é a brasileira').not.toContain('legislation');
    // Pelo endereço também não abre: volta ao Resumen.
    await app.open(`/portal/?r=${Date.now()}#legislation`);
    await expect(screen.getByRole('heading', { level: 1, name: SAUDACAO_ES })).toBeVisible();
  });

  test('a unidade no Chile não pede CNPJ nem UF e oferece os fusos do país', { session: 'cl' }, async ({ app, screen, browser }) => {
    await app.open(`/portal/?r=${Date.now()}`);
    await voltarAoPadrao({ browser });
    await app.open(`/portal/?r=${Date.now()}#units`);
    await screen.getByRole('button', 'Nueva unidad').tap();
    const dialogo = screen.getByRole('dialog');
    await expect(dialogo.getByRole('textbox', 'Nombre de la unidad')).toBeVisible();
    const campos = await browser.evaluate(() => ({
      cnpj: !!document.querySelector('dialog[open] [name="cnpj"]'),
      uf: !!document.querySelector('dialog[open] [name="state"]'),
      fusos: [...document.querySelectorAll<HTMLOptionElement>('dialog[open] [name="zone"] option')].map((o) => o.value),
    }));
    expect(campos).toEqual({ cnpj: false, uf: false, fusos: ['America/Santiago', 'America/Punta_Arenas', 'Pacific/Easter'] });
    await dialogo.getByRole('button', 'Cancelar').tap();
    // O servidor recusa o que a tela não oferece.
    const recusado = await browser.evaluate(async () => {
      const csrf = decodeURIComponent((document.cookie.match(/(?:^|; )__Host[-_]sf_csrf=([^;]+)/) || [])[1] || '');
      const r = await fetch('/v1/portal/unidades', { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf },
        body: JSON.stringify({ id: crypto.randomUUID(), operacaoId: crypto.randomUUID(), versaoBase: 0, dados: { nome: 'Cocina Norte', segmento: 'restaurante', fuso: 'America/Santiago', cnpj: '11222333000181' } }) });
      return { status: r.status, erro: (await r.json()).erro };
    });
    expect(recusado).toEqual({ status: 400, erro: 'CNPJ vale só para empresas do Brasil. Deixe o campo vazio.' });
  });

  test('a assinatura online fica para o Brasil; no Chile a contratação é por proposta', { session: 'cl' }, async ({ app, screen, browser }) => {
    await app.open(`/portal/?r=${Date.now()}`);
    await voltarAoPadrao({ browser });
    await app.open(`/portal/?r=${Date.now()}#dashboard`);
    await screen.getByRole('button', { name: /^(Comenzar evaluación|Ver planes)$/ }).tap();
    await expect(screen.getByRole('dialog').getByText('La suscripción en línea es para empresas de Brasil. Contáctanos para contratar.')).toBeVisible();
    const checkout = await browser.evaluate(async () => {
      const csrf = decodeURIComponent((document.cookie.match(/(?:^|; )__Host[-_]sf_csrf=([^;]+)/) || [])[1] || '');
      const r = await fetch('/v1/portal/assinatura/checkout', { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf }, body: JSON.stringify({ plano: 'essencial' }) });
      return r.status;
    });
    expect(checkout).toBe(403);
  });

  test('o idioma escolhido fica na conta, não no navegador', { session: 'cl' }, async ({ app, screen, browser }) => {
    await app.open(`/portal/?r=${Date.now()}`);
    await voltarAoPadrao({ browser });
    await app.open(`/portal/?r=${Date.now()}#dashboard`);
    await expect(screen.getByRole('heading', { level: 1, name: SAUDACAO_ES })).toBeVisible();
    await screen.getByRole('group', 'Idioma del portal').getByRole('button', 'PT').tap();
    await expect(screen.getByRole('heading', { level: 1, name: SAUDACAO_PT })).toBeVisible();
    // Como em outro aparelho: nada salvo no navegador, e o português volta da conta.
    await browser.evaluate(() => { try { localStorage.removeItem('bopra-idioma'); sessionStorage.removeItem('bopra-idioma-escolhido'); } catch { /* sem armazenamento */ } });
    await app.open(`/portal/?r=${Date.now()}#dashboard`);
    await expect(screen.getByRole('heading', { level: 1, name: SAUDACAO_PT })).toBeVisible();
    // O país não mudou com o idioma: a Legislação continua fora.
    const menu = await browser.evaluate(() => [...document.querySelectorAll<HTMLElement>('.nav-item')].filter((n) => !n.hidden).map((n) => n.dataset.view ?? ''));
    expect(menu).not.toContain('legislation');
    await voltarAoPadrao({ browser });
  });

  test('quem troca o idioma na tela de entrada leva a escolha para a conta', async ({ app, screen, browser }) => {
    await app.open(`/portal/?r=${Date.now()}`);
    await screen.getByRole('button', 'PT').tap();
    await expect(screen.getByRole('heading', 'Acesse sua operação')).toBeVisible();
    await entrar({ app, screen });
    await expect(screen.getByRole('heading', { level: 1, name: SAUDACAO_PT })).toBeVisible();
    const idioma = await browser.evaluate(async () => (await (await fetch('/v1/web/acesso/sessao', { credentials: 'include' })).json()).usuario.idioma);
    expect(idioma).toBe('pt-BR');
    await voltarAoPadrao({ browser });
    await sair({ browser });
  });

  test('o Jev lê o portal da empresa no Chile em espanhol', { session: 'cl', tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, screen, agent, browser }) => {
    await app.open(`/portal/?r=${Date.now()}`);
    await voltarAoPadrao({ browser });
    await app.open(`/portal/?r=${Date.now()}#dashboard`);
    await expect(screen.getByRole('heading', { level: 1, name: SAUDACAO_ES })).toBeVisible();
    // O botão do seletor é pequeno demais para o Jev julgar o destaque: ele é
    // conferido exato, e o Jev lê a saudação da página.
    expect(await browser.evaluate(() => document.querySelector('[data-portal-idioma="es"]')?.getAttribute('aria-pressed') ?? '')).toBe('true');
    await agent.assert('o título grande da página é uma saudação em espanhol para Valentina', { vision: 'only' });
  });
});
