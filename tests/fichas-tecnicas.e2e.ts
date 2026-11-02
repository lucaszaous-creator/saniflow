import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { noServidor } from './apoio/estado.ts';

// Fichas técnicas · revisar uma ficha (docs/auditoria-pre-cadastro-2026-11-01.md,
// "Funções ainda sem teste"). Em "Produtos e fichas técnicas", cada ficha ativa
// tem "Criar nova versão": abre o editor preenchido com a versão vigente, e o
// envio grava a versão seguinte, que substitui a anterior (versao + 1,
// substituiVersao = id da anterior). O teste cria o insumo e a ficha de que
// precisa, revisa a ficha pelos controles da tela, confere o servidor e a tela
// recarregada, e o Jev confere a versão nova no cartão.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const comJev = { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY: o Jev confere a tela' } : {}) };
const UNIDADE = 'Cozinha local de teste';
// Desktop e celular usam o mesmo servidor: nomes únicos por rodada.
const sufixo = Math.random().toString(36).slice(2, 6).toUpperCase();

async function escolherNoDialogo(browser: any, campo: string, inicio: string) {
  const rotulo = await browser.evaluate(([nome, prefixo]: string[]) => [...document.querySelectorAll(`dialog[open] select[name="${nome}"] option`)]
    .map((o) => o.textContent?.trim() ?? '').find((t) => t.startsWith(prefixo)) ?? '', [campo, inicio]);
  expect(rotulo, `opção "${inicio}" em ${campo}`).not.toBe('');
  await browser.locator(`dialog[open] select[name="${campo}"]`).selectOption({ label: rotulo });
}

// A suíte cria outras unidades no mesmo servidor: a unidade em foco garante que
// os formulários abram na unidade local de teste.
async function focarUnidade(browser: any) {
  if (!(await browser.locator('[data-unit-context]').count())) return;
  const valor = await browser.evaluate((nome: string) => [...document.querySelectorAll('[data-unit-context] option')]
    .find((o) => (o.textContent ?? '').trim().startsWith(nome))?.getAttribute('value') ?? '', UNIDADE);
  if (!valor) return;
  await browser.locator('[data-unit-context]').selectOption({ value: valor });
  await expect(browser.locator('[data-unit-context]')).toHaveValue(valor);
}

const alvo = async (browser: any) => ((await browser.evaluate(() => window.innerWidth)) > 900 ? 'desktop' : 'celular');

/** Cria um insumo e a ficha (versão 1) e revisa a ficha pela tela; devolve o nome e as duas versões no servidor. */
async function revisarFicha(app: any, screen: any, browser: any, letra: string) {
  await app.open('/portal/#products');
  const onde = await alvo(browser);
  const insumo = `Tomate ${letra}${onde[0]}${sufixo}`, ficha = `Molho ${letra}${onde[0]}${sufixo}`;
  await expect(screen.getByRole('heading', 'Produtos e fichas técnicas', { exact: true })).toBeVisible();
  await focarUnidade(browser);

  // 1. O dado de que a revisão precisa: um insumo e a ficha na versão 1.
  await screen.getByRole('button', 'Cadastrar insumo').tap();
  const cadastro = screen.getByRole('dialog', 'Cadastrar insumo');
  await cadastro.getByRole('textbox', 'Nome do insumo').fill(insumo);
  await escolherNoDialogo(browser, 'unit', UNIDADE);
  await cadastro.getByRole('spinbutton', 'Preço pago (R$)').fill('8.90');
  await cadastro.getByRole('spinbutton', 'Quantidade comprada').fill('1');
  await cadastro.getByRole('combobox', 'Unidade de compra').selectOption('Quilo (kg)');
  await cadastro.getByRole('button', 'Salvar e sincronizar').tap();
  await expect(cadastro).toBeHidden();

  await screen.getByRole('button', 'Nova ficha').tap();
  const editor = screen.getByRole('dialog', 'Criar ficha técnica');
  await editor.getByRole('textbox', 'Nome da ficha').fill(ficha);
  await escolherNoDialogo(browser, 'unit', UNIDADE);
  await editor.getByRole('spinbutton', 'Número de porções').fill('4');
  await editor.getByRole('spinbutton', 'Rendimento final').fill('1000');
  await escolherNoDialogo(browser, 'recipeInsumo0', `${insumo} ·`);
  await editor.getByRole('spinbutton', 'Quantidade bruta').fill('500');
  await editor.getByRole('button', 'Salvar e sincronizar').tap();
  await expect(editor).toBeHidden();

  const cartao = screen.getByRole('article').filter({ hasText: ficha });
  await expect(cartao).toHaveCount(1);
  await expect(cartao).toContainText('Versão 1');
  await expect(cartao).toContainText('4 porções');
  const [v1] = await noServidor((o) => o.nome === ficha && o.versao === 1);
  expect(v1?.id, 'a versão 1 chegou ao servidor').toBeTruthy();

  // 2. A revisão: o editor abre com a versão vigente; muda a porção e o preparo.
  await cartao.getByRole('button', 'Criar nova versão').tap();
  const revisao = screen.getByRole('dialog', 'Criar nova versão da ficha');
  await expect(revisao.getByRole('textbox', 'Nome da ficha')).toHaveValue(ficha);
  await expect(revisao.getByRole('spinbutton', 'Número de porções')).toHaveValue('4');
  await expect(revisao.getByRole('spinbutton', 'Quantidade bruta')).toHaveValue('500');
  await revisao.getByRole('spinbutton', 'Número de porções').fill('8');
  await revisao.getByRole('textbox', { name: /^Modo de preparo/ }).fill('Refogue o tomate\n[CRÍTICO] Ferva por 10 minutos');
  await revisao.getByRole('button', 'Salvar e sincronizar').tap();
  await expect(revisao).toBeHidden();

  const [v2] = await noServidor((o) => o.nome === ficha && o.versao === 2);
  expect(v2, 'a versão 2 chegou ao servidor').toBeTruthy();

  // A tela recarregada lê o que o servidor guardou.
  await app.open(`/portal/?r=${Date.now()}#products`);
  await expect(browser).toHaveURL(/\/portal\/\?r=\d+#products$/);
  await expect(screen.getByRole('heading', 'Produtos e fichas técnicas', { exact: true })).toBeVisible();
  return { ficha, v1, v2 };
}

describe('fichas técnicas: revisar uma ficha', { tags: ['portal', 'fichas'], session: 'rt' }, () => {
  test('"Criar nova versão" grava a versão 2 da ficha, com a porção revisada, no servidor e na tela', comJev, async ({ app, screen, agent, browser }) => {
    const { ficha, v1, v2 } = await revisarFicha(app, screen, browser, 'F');
    // O servidor guardou a versão 2, que substitui a 1, com o que foi revisado.
    expect({ substitui: v2.substituiVersao, porcoes: v2.porcoes, passos: v2.modoDePreparo, quantidade: v2.ingredientes?.[0]?.quantidade })
      .toEqual({ substitui: v1.id, porcoes: 8, passos: [{ ordem: 1, descricao: 'Refogue o tomate', pontoCritico: false }, { ordem: 2, descricao: 'Ferva por 10 minutos', pontoCritico: true }], quantidade: 500 });
    const nova = screen.getByRole('article').filter({ hasText: ficha }).filter({ hasText: 'Versão 2' });
    await expect(nova).toHaveCount(1);
    await expect(nova).toContainText('8 porções');

    await nova.scrollIntoView();
    await agent.assert(`o cartão da ficha "${ficha}" mostra o texto "Versão 2"`, { vision: 'only' });
  });

  // A lista de fichas mostra só a versão vigente, como appcc.js e boas-praticas.js:
  // antes da correção a versão 1 ficava na tela com "Criar nova versão" e "Arquivar ficha".
  test('depois da revisão, a versão substituída sai da lista de fichas', async ({ app, screen, browser }) => {
    const { ficha } = await revisarFicha(app, screen, browser, 'S');
    const cartoes = screen.getByRole('article').filter({ hasText: ficha });
    await expect(cartoes, 'só a versão vigente da ficha fica na lista').toHaveCount(1);
    await expect(cartoes).toContainText('Versão 2');
  });
});
