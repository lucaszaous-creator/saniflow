import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

// Aprovação do gerente em checagem crítica (docs/plano-ondas-1-4.md, item 10):
// leitura fora da faixa com ação corretiva aparece "Aguardando aprovação" nas
// pendências e nas temperaturas; a gestão aprova ou devolve com motivo.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);

async function leituraComAcao(app: any, screen: any, browser: any, nome: string) {
  await app.open('/portal/#temperatures');
  await screen.getByRole('button', 'Cadastrar equipamento').tap();
  const equipamento = screen.getByRole('dialog', 'Cadastrar equipamento');
  const rotulo = await browser.evaluate(() => [...document.querySelectorAll('dialog[open] select[name="unit"] option')]
    .map((o) => o.textContent?.trim() ?? '').find((t) => t.startsWith('Cozinha local de teste')) ?? '');
  if (rotulo) await equipamento.getByRole('combobox', 'Unidade').selectOption(rotulo);
  await equipamento.getByRole('textbox', 'Nome').fill(nome);
  await equipamento.getByRole('spinbutton', 'Mínimo (°C)').fill('0');
  await equipamento.getByRole('spinbutton', 'Máximo (°C)').fill('5');
  await equipamento.getByRole('checkbox', 'Manhã').check();
  await equipamento.getByRole('button', 'Salvar equipamento').tap();
  await expect(equipamento).toBeHidden();
  await screen.getByRole('button', 'Nova medição').tap();
  const leitura = screen.getByRole('dialog', 'Registrar medição');
  await leitura.getByRole('combobox', 'Equipamento').selectOption(`${nome} · 0 a 5 °C · Cozinha local de teste`);
  await leitura.getByRole('spinbutton', 'Temperatura (°C)').fill('9');
  await leitura.getByRole('button', 'Salvar medição').tap();
  await expect(leitura).toBeHidden();
  const linha = screen.getByRole('row').filter({ hasText: nome }).first();
  await linha.getByRole('button', 'Registrar ação').tap();
  const acao = screen.getByRole('dialog', 'Registrar ação corretiva');
  await acao.getByRole('textbox', 'O que foi feito?').fill('Porta da câmara fechada e alimentos conferidos');
  await acao.getByRole('button', 'Registrar ação').tap();
  await expect(acao).toBeHidden();
  return screen.getByRole('row').filter({ hasText: nome }).first();
}

describe('aprovação da ação corretiva', { tags: ['portal', 'temperaturas', 'aprovacao'], session: 'rt' }, () => {
  test('a gestão aprova a ação e a leitura sai das pendências', async ({ app, screen, browser }) => {
    const nome = `Câmara aprovação ${Date.now() % 100000}`;
    let linha = await leituraComAcao(app, screen, browser, nome);
    await expect(linha.getByText('Aguardando aprovação', { exact: true })).toBeVisible();
    await app.open('/portal/#dashboard');
    const pendencia = screen.getByRole('row').filter({ hasText: nome });
    await expect(pendencia.getByText('Aguardando aprovação', { exact: true })).toBeVisible();
    await pendencia.getByRole('button', 'Aprovar ação →').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Ação aprovada' }).first()).toBeVisible();
    await app.open('/portal/#temperatures');
    linha = screen.getByRole('row').filter({ hasText: nome }).first();
    await expect(linha.getByText('Ação aprovada', { exact: true })).toBeVisible();
    await app.open('/portal/#dashboard');
    await expect(screen.getByRole('heading', 'Pendências')).toBeVisible();
    await expect(screen.getByRole('row').filter({ hasText: nome }).filter({ hasText: 'Aguardando aprovação' })).toHaveCount(0);
  });

  test('devolver pede o motivo e mostra para a equipe o que fazer', async ({ app, screen, browser }) => {
    const nome = `Câmara devolução ${Date.now() % 100000}`;
    const linha = await leituraComAcao(app, screen, browser, nome);
    await linha.getByRole('button', 'Devolver').tap();
    const dialogo = screen.getByRole('dialog', 'Devolver ação corretiva');
    await dialogo.getByRole('textbox', 'O que precisa ser feito?').fill('x');
    await dialogo.getByRole('button', 'Devolver à equipe').tap();
    await expect(dialogo).toBeVisible();
    await dialogo.getByRole('textbox', 'O que precisa ser feito?').fill('Transferir os alimentos e medir de novo em 30 minutos');
    await dialogo.getByRole('button', 'Devolver à equipe').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Ação devolvida' }).first()).toBeVisible();
    const depois = screen.getByRole('row').filter({ hasText: nome }).first();
    await expect(depois.getByText('Ação devolvida', { exact: true })).toBeVisible();
    await expect(depois.getByText(/Transferir os alimentos e medir de novo em 30 minutos/)).toBeVisible();
  });

  test('o Jev vê a leitura aguardando aprovação com os botões da gestão', { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, screen, agent, browser }) => {
    const nome = `Câmara Jev ${Date.now() % 100000}`;
    const linha = await leituraComAcao(app, screen, browser, nome);
    await expect(linha.getByText('Aguardando aprovação', { exact: true })).toBeVisible();
    await browser.evaluate((n: string) => [...document.querySelectorAll('tr')].find((tr) => tr.textContent?.includes(n))?.scrollIntoView({ block: 'center' }), nome);
    await agent.assert(`a linha "${nome}" mostra a ação "Porta da câmara fechada e alimentos conferidos", o aviso "Aguardando aprovação" e os botões "Aprovar ação" e "Devolver"`, { vision: 'only' });
  });
});
