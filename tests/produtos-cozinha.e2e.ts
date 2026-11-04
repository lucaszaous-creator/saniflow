import { afterEach, describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { desativarEquipeTemporaria, lembrarDeDesativar } from './apoio/equipe-temporaria.ts';
import { aceitarConvite } from './apoio/convite.ts';

// O cadastro de produtos é da cozinha (docs/perfis.md): a equipe com o módulo
// Validades na unidade cadastra o produto pelo portal. Ficha técnica, insumo e
// custo continuam com a responsável técnica e a nutricionista.
//
// Nada entra como rt pelo formulário de login (limite de tentativas): a gestão
// convida pela sessão salva e a cozinha entra só neste navegador.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const unico = () => Math.random().toString(36).slice(2, 7).toUpperCase();
const SENHA = 'Equipe-Produto!123';
const UNIDADE = 'Cozinha local de teste';

/** Com a sessão de gestão aberta na página: uma pessoa nova da equipe com estes módulos na unidade local. */
async function equipeNova(browser: any, nome: string, modulos: string[]): Promise<{ email: string; senha: string }> {
  const nova = await browser.evaluate(async ([n, senha, unidadeNome, mods]: [string, string, string, string[]]) => {
    const r = await fetch('/v1/portal/snapshot', { credentials: 'include' });
    const unidade = ((await r.json()).dados?.units ?? []).find((u: any) => String(u.name).startsWith(unidadeNome));
    const email = `${n.toLowerCase().replace(/[^a-z0-9]+/g, '.')}@example.invalid`;
    await (window as any).SaniflowPortalApi.createInvite({ operacaoId: crypto.randomUUID(), nome: n, email, perfil: 'equipeCozinha',
      unidades: [{ unidadeId: unidade.id, modulos: mods }] });
    return { email, senha };
  }, [nome, SENHA, UNIDADE, modulos]);
  await lembrarDeDesativar(browser, nova.email);
  await aceitarConvite(nova.email, nova.senha);
  return nova;
}

afterEach(desativarEquipeTemporaria);

/** Troca os cookies DESTE navegador pela conta da cozinha, sem encerrar a sessão rt no servidor. */
async function virarCozinha(browser: any, email: string, senha: string) {
  const status = await browser.evaluate(async ([e, s]: string[]) => (await fetch('/v1/web/acesso/entrar', {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ email: e, senha: s }) })).status, [email, senha]);
  expect(status, 'entrada da conta da cozinha').toBe(200);
}

describe('produtos: cadastro da cozinha', { tags: ['portal', 'produtos'], session: 'rt' }, () => {
  test('a equipe com Validades cadastra um produto, sem os botões de ficha e insumo', async ({ app, screen, browser, agent }) => {
    const id = unico(), produto = `Arroz temperado ${id}`;
    await app.open('/portal/#products');
    await expect(screen.getByRole('heading', 'Produtos e fichas técnicas')).toBeVisible();
    const cozinha = await equipeNova(browser, `Teo Produto ${id}`, ['validades']);

    await virarCozinha(browser, cozinha.email, cozinha.senha);
    await app.open(`/portal/?r=${Date.now()}#products`);
    await expect(screen.getByRole('heading', 'Produtos e fichas técnicas')).toBeVisible();
    await expect(screen.getByRole('button', 'Nova ficha')).toBeHidden();
    await expect(screen.getByRole('button', 'Cadastrar insumo')).toBeHidden();

    await screen.getByRole('button', 'Novo produto').tap();
    const dialogo = screen.getByRole('dialog', 'Novo produto');
    await dialogo.getByRole('textbox', 'Nome do produto').fill(produto);
    await dialogo.getByRole('textbox', 'Ou uma categoria nova').fill('Guarnição');
    await dialogo.getByRole('button', 'Salvar produto').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Produto salvo no catálogo' }).first()).toBeVisible();

    // Recarregar mostra o que o servidor guardou.
    await app.open(`/portal/?r=${Date.now()}#products`);
    const titulo = screen.getByRole('heading', produto);
    await expect(titulo).toBeVisible();
    await titulo.scrollIntoView();
    if (!semJev) await agent.assert(`O cartão do produto "${produto}" aparece na lista de produtos.`);
  });

  test('a equipe sem Validades não vê a área de produtos', async ({ app, screen, browser }) => {
    const id = unico();
    await app.open('/portal/#products');
    await expect(screen.getByRole('heading', 'Produtos e fichas técnicas')).toBeVisible();
    const cozinha = await equipeNova(browser, `Bia SemProduto ${id}`, ['temperaturas']);

    await virarCozinha(browser, cozinha.email, cozinha.senha);
    await app.open(`/portal/?r=${Date.now()}#products`);
    await expect(screen.getByRole('heading', 'Produtos e fichas técnicas')).toHaveCount(0);
    await expect(screen.getByRole('button', 'Novo produto')).toHaveCount(0);
  });
});
