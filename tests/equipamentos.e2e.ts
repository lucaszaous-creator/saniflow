import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { lerEstado } from './apoio/estado.ts';

// Equipamentos de temperatura: desativar (tests/portal-areas.e2e.ts cadastra e
// mede; tests/portal-funcionalidades.e2e.ts edita a faixa). Equipamento inativo
// deixa de receber medição: some da lista de "Nova medição". O servidor confere
// o `ativo: false`; o Jev confere o selo "Inativo" no cartão.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const comJev = { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY: o Jev confere a tela' } : {}) };
const alvo = async (browser: any) => ((await browser.evaluate(() => window.innerWidth)) > 900 ? 'desktop' : 'celular');
const unico = () => Math.random().toString(36).slice(2, 6).toUpperCase();

describe('equipamentos de temperatura', { tags: ['portal', 'temperaturas', 'equipamentos'], session: 'rt' }, () => {
  test('a gestão desativa um equipamento, que sai da lista de medição e fica "Inativo"', comJev, async ({ app, screen, agent, browser }) => {
    await app.open('/portal/#temperatures');
    const nome = `Freezer de sobremesas ${await alvo(browser)} ${unico()}`;
    await screen.getByRole('button', 'Cadastrar equipamento').tap();
    const cadastro = screen.getByRole('dialog', 'Cadastrar equipamento');
    const unidade = await browser.evaluate(() => [...document.querySelectorAll('dialog[open] select[name="unit"] option')]
      .map((o) => o.textContent?.trim() ?? '').find((t) => t.startsWith('Cozinha local de teste')) ?? '');
    if (unidade) await cadastro.getByRole('combobox', 'Unidade').selectOption(unidade);
    await cadastro.getByRole('textbox', 'Nome').fill(nome);
    await cadastro.getByRole('spinbutton', 'Mínimo (°C)').fill('-25');
    await cadastro.getByRole('spinbutton', 'Máximo (°C)').fill('-18');
    await cadastro.getByRole('checkbox', 'Manhã').check();
    await cadastro.getByRole('button', 'Salvar equipamento').tap();
    await expect(cadastro).toBeHidden();
    // O registro vigente fica em records.equipamento (history guarda as versões antigas).
    const gravado = async () => ((await lerEstado()).records?.equipamento ?? []).find((r: any) => r.corpo?.nome === nome)?.corpo?.ativo;
    await expect.poll(gravado, { message: 'o equipamento chegou ao servidor, ativo' }).toBe(true);

    const cartao = screen.getByRole('article').filter({ has: screen.getByRole('heading', nome) });
    await cartao.getByRole('button', 'Editar equipamento').tap();
    const edicao = screen.getByRole('dialog', 'Editar equipamento');
    await edicao.getByRole('combobox', 'Situação').selectOption('Inativo');
    await edicao.getByRole('button', 'Salvar equipamento').tap();
    await expect(edicao).toBeHidden();
    await expect.poll(gravado, { message: 'o servidor guardou ativo: false' }).toBe(false);

    await app.open(`/portal/?r=${Date.now()}#temperatures`);
    await expect(cartao.getByText('Inativo', { exact: true })).toBeVisible();
    // Fora da lista de medição.
    await screen.getByRole('button', 'Nova medição').tap();
    await expect(screen.getByRole('dialog', 'Registrar medição').getByRole('combobox', 'Equipamento')).toBeVisible();
    const opcoes = await browser.evaluate(() => [...document.querySelectorAll('dialog[open] select[name="equipment"] option')].map((o) => o.textContent ?? ''));
    expect(opcoes.length, 'a lista de medição tem outros equipamentos').toBeGreaterThan(0);
    expect(opcoes.some((t: string) => t.startsWith(nome)), 'equipamento inativo na lista de medição').toBe(false);
    await screen.getByRole('dialog', 'Registrar medição').getByRole('button', 'Cancelar').tap();

    await cartao.scrollIntoView();
    await agent.assert(`o cartão do equipamento "${nome}" tem o selo "Inativo"`, { vision: 'only' });
  });
});
