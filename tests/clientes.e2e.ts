import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { comCampo } from './apoio/estado.ts';

// Clientes e contratos: editar o cliente, editar o contrato e excluir o cliente
// (tests/gestao.e2e.ts cobre o cadastro e as horas). Cada passo confere o que o
// servidor gravou em tmp/localhost/e2e-state.json; o Jev confere a linha da
// tabela com o contrato editado.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const comJev = { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY: o Jev confere a tela' } : {}) };
const alvo = async (browser: any) => ((await browser.evaluate(() => window.innerWidth)) > 900 ? 'desktop' : 'celular');
const unico = () => Math.random().toString(36).slice(2, 6).toUpperCase();
// O portal pede confirmação com window.confirm antes de excluir.
const aceitarConfirmacao = (browser: any) => browser.evaluate(() => { window.confirm = () => true; });

async function cadastrarCliente(app: any, screen: any, nome: string) {
  await app.open('/portal/#clients');
  await screen.getByRole('button', 'Novo cliente').tap();
  const dialogo = screen.getByRole('dialog', 'Novo cliente');
  await dialogo.getByRole('textbox', 'Nome do cliente').fill(nome);
  await dialogo.getByRole('textbox', 'E-mail').fill('contato@cliente.example');
  await dialogo.getByRole('button', 'Salvar').tap();
  await expect(screen.getByRole('status').filter({ hasText: 'Cliente cadastrado' }).first()).toBeVisible();
}

async function abrirDetalhes(screen: any, nome: string) {
  await screen.getByRole('row').filter({ hasText: nome }).getByRole('button', 'Detalhes →').tap();
  const detalhes = screen.getByRole('dialog', nome);
  await expect(detalhes.getByRole('heading', 'Últimos seis meses')).toBeVisible();
  return detalhes;
}

describe('clientes e contratos: editar e excluir', { tags: ['portal', 'gestao', 'clientes'], session: 'rt' }, () => {
  test('a gestão edita o contato do cliente e o valor do contrato, e o servidor guarda os dois', comJev, async ({ app, screen, agent, browser }) => {
    await app.open('/portal/#clients');
    const nome = `Cantina Aurora ${await alvo(browser)} ${unico()}`;
    await cadastrarCliente(app, screen, nome);

    // Contrato pelo detalhe do cliente.
    let detalhes = await abrirDetalhes(screen, nome);
    await detalhes.getByRole('button', 'Novo contrato').tap();
    const contrato = screen.getByRole('dialog', 'Novo contrato');
    await contrato.getByRole('textbox', 'Título').fill('Consultoria trimestral');
    await contrato.getByRole('textbox', 'Valor mensal (R$)').fill('1.200,00');
    await contrato.getByRole('spinbutton', 'Visitas por mês').fill('2');
    await contrato.getByRole('textbox', 'Horas por mês').fill('6');
    await contrato.getByRole('button', 'Salvar').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Contrato cadastrado' }).first()).toBeVisible();
    const [cliente] = await comCampo('nome', nome);
    expect(cliente, 'o cliente chegou ao servidor').toBeTruthy();

    // Editar o contrato: valor de 1.200 para 1.500.
    detalhes = await abrirDetalhes(screen, nome);
    await detalhes.getByRole('listitem').filter({ hasText: 'Consultoria trimestral' }).getByRole('button', 'Editar').tap();
    const edicao = screen.getByRole('dialog', 'Editar contrato');
    await expect(edicao.getByRole('textbox', 'Título')).toHaveValue('Consultoria trimestral');
    await edicao.getByRole('textbox', 'Valor mensal (R$)').fill('1.500,00');
    await edicao.getByRole('button', 'Salvar').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Contrato atualizado' }).first()).toBeVisible();
    const contratos = (await comCampo('titulo', 'Consultoria trimestral')).filter((k) => k.clienteId === cliente.id);
    expect(contratos.map((k) => k.valorMensalCentavos), 'o valor editado chegou ao servidor').toEqual([150000]);

    // Editar o cliente: a pessoa de contato.
    detalhes = await abrirDetalhes(screen, nome);
    await detalhes.getByRole('button', 'Editar cliente').tap();
    const editarCliente = screen.getByRole('dialog', 'Editar cliente');
    await expect(editarCliente.getByRole('textbox', 'Nome do cliente')).toHaveValue(nome);
    await editarCliente.getByRole('textbox', 'Pessoa de contato').fill('Marina Teles');
    await editarCliente.getByRole('button', 'Salvar').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Cliente atualizado' }).first()).toBeVisible();
    expect((await comCampo('nome', nome)).map((c) => c.contatoNome), 'o contato chegou ao servidor').toContain('Marina Teles');

    // Recarregada, a linha mostra o contrato com o valor novo.
    await app.open(`/portal/?r=${Date.now()}#clients`);
    const linha = screen.getByRole('row').filter({ hasText: nome });
    await expect(linha.getByText(/Consultoria trimestral · R\$\s?1\.500,00\/mês/)).toBeVisible();
    await linha.scrollIntoView();
    await agent.assert(`na tabela de clientes, a linha de "${nome}" mostra o contrato "Consultoria trimestral" com R$ 1.500,00 por mês`, { vision: 'only' });
  });

  test('cliente sem contrato é excluído; com contrato, a exclusão é recusada com o motivo', async ({ app, screen, browser }) => {
    await app.open('/portal/#clients');
    const provisorio = `Cliente provisório ${await alvo(browser)} ${unico()}`;
    await cadastrarCliente(app, screen, provisorio);
    expect(await comCampo('nome', provisorio)).toHaveLength(1);

    let detalhes = await abrirDetalhes(screen, provisorio);
    await detalhes.getByRole('button', 'Editar cliente').tap();
    await aceitarConfirmacao(browser);
    await screen.getByRole('dialog', 'Editar cliente').getByRole('button', 'Excluir cliente').tap();
    await expect(screen.getByRole('dialog', 'Editar cliente')).toBeHidden();
    await expect.poll(async () => (await comCampo('nome', provisorio)).filter((c) => !c.excluido && !c.deletedAt).length, { message: 'o cliente saiu do servidor' }).toBe(0);
    await app.open(`/portal/?r=${Date.now()}#clients`);
    await expect(screen.getByRole('heading', { level: 1, name: 'Clientes e contratos' })).toBeVisible();
    await expect(screen.getByRole('row').filter({ hasText: provisorio })).toHaveCount(0);

    // Com contrato: o servidor recusa e o formulário explica.
    const comContrato = `Cliente com contrato ${await alvo(browser)} ${unico()}`;
    await cadastrarCliente(app, screen, comContrato);
    detalhes = await abrirDetalhes(screen, comContrato);
    await detalhes.getByRole('button', 'Novo contrato').tap();
    const contrato = screen.getByRole('dialog', 'Novo contrato');
    await contrato.getByRole('textbox', 'Título').fill('Assessoria pontual');
    await contrato.getByRole('button', 'Salvar').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Contrato cadastrado' }).first()).toBeVisible();
    detalhes = await abrirDetalhes(screen, comContrato);
    await detalhes.getByRole('button', 'Editar cliente').tap();
    await aceitarConfirmacao(browser);
    const editar = screen.getByRole('dialog', 'Editar cliente');
    await editar.getByRole('button', 'Excluir cliente').tap();
    await expect(editar.getByRole('alert')).toContainText(/contrato/i);
    expect(await comCampo('nome', comContrato)).toHaveLength(1);
  });
});
