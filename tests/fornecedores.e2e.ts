import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { comCampo } from './apoio/estado.ts';

// Fornecedores: editar e excluir (tests/gestao.e2e.ts cobre o cadastro com o
// documento vencido). O servidor confere cada escrita em
// tmp/localhost/e2e-state.json; o Jev confere o cartão editado.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const comJev = { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY: o Jev confere a tela' } : {}) };
const alvo = async (browser: any) => ((await browser.evaluate(() => window.innerWidth)) > 900 ? 'desktop' : 'celular');
const unico = () => Math.random().toString(36).slice(2, 6).toUpperCase();

async function cadastrar(screen: any, nome: string) {
  await screen.getByRole('button', 'Novo fornecedor').tap();
  const dialogo = screen.getByRole('dialog', 'Novo fornecedor');
  await dialogo.getByRole('textbox', 'Nome').fill(nome);
  await dialogo.getByRole('textbox', 'Categorias').fill('Hortifrúti');
  await dialogo.getByRole('button', 'Salvar').tap();
  await expect(screen.getByRole('status').filter({ hasText: 'Fornecedor cadastrado' }).first()).toBeVisible();
}

describe('fornecedores: editar e excluir', { tags: ['portal', 'gestao', 'fornecedores'], session: 'rt' }, () => {
  test('a gestão edita o contato e as categorias, e o cartão recarregado mostra o novo', comJev, async ({ app, screen, agent, browser }) => {
    await app.open('/portal/#suppliers');
    const nome = `Hortas do Vale ${await alvo(browser)} ${unico()}`;
    await cadastrar(screen, nome);
    await screen.getByRole('article').filter({ hasText: nome }).getByRole('button', 'Editar →').tap();
    const edicao = screen.getByRole('dialog', 'Editar fornecedor');
    await expect(edicao.getByRole('textbox', 'Nome')).toHaveValue(nome);
    await edicao.getByRole('textbox', 'Contato').fill('Rafael · (19) 99999-0000');
    await edicao.getByRole('textbox', 'Categorias').fill('Hortifrúti, Orgânicos');
    await edicao.getByRole('button', 'Salvar').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Fornecedor atualizado' }).first()).toBeVisible();
    const [gravado] = await comCampo('nome', nome);
    expect({ contato: gravado?.contato, categorias: gravado?.categorias }).toEqual({ contato: 'Rafael · (19) 99999-0000', categorias: ['Hortifrúti', 'Orgânicos'] });

    await app.open(`/portal/?r=${Date.now()}#suppliers`);
    const cartao = screen.getByRole('article').filter({ hasText: nome });
    await expect(cartao).toContainText('Orgânicos');
    await cartao.scrollIntoView();
    await agent.assert(`o cartão do fornecedor "${nome}" mostra a categoria "Orgânicos"`, { vision: 'only' });
  });

  test('a gestão exclui um fornecedor e ele sai da lista e do servidor', async ({ app, screen, browser }) => {
    await app.open('/portal/#suppliers');
    const nome = `Fornecedor provisório ${await alvo(browser)} ${unico()}`;
    await cadastrar(screen, nome);
    expect(await comCampo('nome', nome)).toHaveLength(1);
    await screen.getByRole('article').filter({ hasText: nome }).getByRole('button', 'Editar →').tap();
    // O portal pede confirmação com window.confirm antes de excluir.
    await browser.evaluate(() => { window.confirm = () => true; });
    await screen.getByRole('dialog', 'Editar fornecedor').getByRole('button', 'Excluir').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Fornecedor excluído' }).first()).toBeVisible();
    await expect.poll(async () => (await comCampo('nome', nome)).length, { message: 'o fornecedor saiu do servidor' }).toBe(0);
    await app.open(`/portal/?r=${Date.now()}#suppliers`);
    await expect(screen.getByRole('heading', { level: 1, name: 'Fornecedores' })).toBeVisible();
    await expect(screen.getByRole('article').filter({ hasText: nome })).toHaveCount(0);
  });
});
