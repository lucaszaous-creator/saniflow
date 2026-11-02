import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { noServidor } from './apoio/estado.ts';

// Agenda: reagendar e cancelar um compromisso pelos "Detalhes →" da linha
// (diálogo "Editar compromisso"). Criar já tem teste (portal-areas.e2e.ts e
// portal-funcionalidades.e2e.ts); aqui o compromisso nasce pelo formulário da
// tela, a mudança sai pelos controles da tela e é conferida no servidor
// (tmp/localhost/e2e-state.json) e na tela recarregada. O Jev confere um fato
// visível por teste; os campos são passos `screen` exatos (o Jev não digita).
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const comJev = { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY: o Jev confere a tela' } : {}) };

// Desktop e celular dividem o servidor: cada teste cria o próprio compromisso.
const unico = () => Math.random().toString(36).slice(2, 7).toUpperCase();
const daqui = (dias: number) => new Date(Date.now() + dias * 86_400_000).toISOString().slice(0, 10);

/** A data como a tabela da agenda escreve (mesmo formato do portal, no navegador). */
const naTabela = (browser: any, iso: string): Promise<string> => browser.evaluate((d: string) =>
  new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' }).format(new Date(`${d}T12:00:00`)), iso);

/** O compromisso como o servidor guardou (records.compromisso[].corpo): um registro, atualizado no lugar. */
async function compromissoNoServidor(descricao: string) {
  const achados = await noServidor((o) => o.observacao === descricao && typeof o.quando === 'string');
  expect(achados, `compromisso "${descricao}" no servidor`).toHaveLength(1);
  return achados[0];
}

async function novoCompromisso(app: any, screen: any, descricao: string, data: string, horario: string) {
  await app.open('/portal/#agenda');
  await expect(screen.getByRole('main').getByRole('heading', { level: 1 })).toHaveText('Agenda');
  await screen.getByRole('button', 'Novo compromisso').tap();
  const dialogo = screen.getByRole('dialog', 'Adicionar compromisso');
  await dialogo.getByRole('textbox', 'Descrição').fill(descricao);
  await dialogo.getByRole('textbox', 'Data').fill(data);
  await dialogo.getByRole('textbox', 'Horário').fill(horario);
  await dialogo.getByRole('button', 'Salvar compromisso').tap();
  await expect(dialogo).toBeHidden();
  await expect(screen.getByRole('row').filter({ hasText: descricao })).toHaveCount(1);
}

describe('agenda: reagendar e cancelar', { tags: ['portal', 'agenda'], session: 'rt' }, () => {
  test('reagendar: a nova data e o novo horário chegam ao servidor e à tabela', comJev, async ({ app, screen, agent, browser }) => {
    const descricao = `Visita de reagendamento ${unico()}`, antes = daqui(3), depois = daqui(9);
    await novoCompromisso(app, screen, descricao, antes, '09:00');
    await screen.getByRole('row').filter({ hasText: descricao }).getByRole('button', 'Detalhes →').tap();
    const dialogo = screen.getByRole('dialog', 'Editar compromisso');
    await expect(dialogo.getByRole('textbox', 'Data')).toHaveValue(antes);
    await dialogo.getByRole('textbox', 'Data').fill(depois);
    await dialogo.getByRole('textbox', 'Horário').fill('15:30');
    await dialogo.getByRole('button', 'Salvar compromisso').tap();
    await expect(dialogo).toBeHidden();
    await expect(screen.getByRole('status').filter({ hasText: 'Compromisso atualizado' }).first()).toBeVisible();

    const gravado = await compromissoNoServidor(descricao);
    expect(String(gravado.quando).slice(0, 16)).toBe(`${depois}T15:30`);

    await app.open(`/portal/?r=${Date.now()}#agenda`);
    await expect(browser).toHaveURL(/\/portal\/\?r=\d+#agenda$/);
    const linha = screen.getByRole('row').filter({ hasText: descricao });
    const dataNova = await naTabela(browser, depois);
    await expect(linha.getByText(dataNova, { exact: true })).toBeVisible();
    await expect(linha.getByText(/^15:30 · /)).toBeVisible();
    await expect(linha.getByText(await naTabela(browser, antes), { exact: true })).toHaveCount(0);
    await linha.scrollIntoView();
    await agent.assert(`na tabela da agenda, a linha "${descricao}" mostra a data "${dataNova}" e o horário "15:30"`, { vision: 'only' });
  });

  test('cancelar: a situação "Cancelada" chega ao servidor e à tabela', comJev, async ({ app, screen, agent, browser }) => {
    const descricao = `Retorno a cancelar ${unico()}`;
    await novoCompromisso(app, screen, descricao, daqui(5), '10:00');
    await screen.getByRole('row').filter({ hasText: descricao }).getByRole('button', 'Detalhes →').tap();
    const dialogo = screen.getByRole('dialog', 'Editar compromisso');
    await expect(dialogo.getByRole('combobox', 'Situação')).toHaveValue('AGENDADA');
    await dialogo.getByRole('combobox', 'Situação').selectOption('Cancelada');
    await dialogo.getByRole('button', 'Salvar compromisso').tap();
    await expect(dialogo).toBeHidden();
    await expect(screen.getByRole('status').filter({ hasText: 'Compromisso atualizado' }).first()).toBeVisible();

    const gravado = await compromissoNoServidor(descricao);
    expect(gravado.situacao).toBe('CANCELADA');

    await app.open(`/portal/?r=${Date.now()}#agenda`);
    const linha = screen.getByRole('row').filter({ hasText: descricao });
    await expect(linha.getByText('Cancelada', { exact: true })).toBeVisible();
    await expect(linha.getByText('Agendada', { exact: true })).toHaveCount(0);
    await linha.scrollIntoView();
    await agent.assert(`na tabela da agenda, a linha "${descricao}" tem o selo "Cancelada"`, { vision: 'only' });
  });
});
