import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

// Gestão da consultoria (docs/plano-ondas-1-4.md, itens 5, 6 e 7): cliente com
// unidade, contrato, horas lançadas e o mês do cliente; fornecedor com
// documento vencido aparecendo em destaque.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
// Desktop e celular rodam no mesmo servidor e o arquivo é lido a cada teste:
// nomes únicos por teste, e os testes que dependem de dados existentes
// procuram por texto que qualquer rodada deixa ("Assessoria mensal").
const sufixo = Math.random().toString(36).slice(2, 6).toUpperCase();
const CLIENTE = `Rede Sabor ${sufixo}`;
const FORNECEDOR = `Laticínios Serra ${sufixo}`;
// Três dias atrás: longe da virada do dia em qualquer fuso.
const ontem = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
// As horas contam no mês do cliente: até três dias atrás, mas sem sair do mês
// corrente (no dia 1º, três dias atrás já era o mês anterior e a barra do mês
// ficava vazia).
const diaDoMes = new Date().getUTCDate();
const dataDasHoras = new Date(Date.now() - Math.min(3, diaDoMes - 1) * 86_400_000).toISOString().slice(0, 10);

describe('gestão: clientes, contratos, horas e fornecedores', { tags: ['portal', 'gestao'], session: 'rt' }, () => {
  test('a gestão cadastra cliente, contrato e horas e vê o mês do cliente', async ({ app, screen, browser }) => {
    await app.open('/portal/#clients');
    await expect(screen.getByRole('heading', 'Clientes e contratos')).toBeVisible();
    await screen.getByRole('button', 'Novo cliente').tap();
    await screen.getByRole('textbox', 'Nome do cliente').fill(CLIENTE);
    await screen.getByRole('textbox', 'E-mail').fill('compras@sabor.example');
    await browser.evaluate(() => { const c = document.querySelector('input[name="unidades"]') as HTMLInputElement | null; if (c) c.checked = true; });
    await screen.getByRole('button', 'Salvar').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Cliente cadastrado' }).first()).toBeVisible();
    const linha = screen.getByRole('row').filter({ hasText: CLIENTE });
    await expect(linha).toBeVisible();
    await expect(linha.getByText('Sem contrato vigente', { exact: true })).toBeVisible();

    await screen.getByRole('button', 'Novo contrato').tap();
    await screen.getByRole('textbox', 'Título').fill('Assessoria mensal');
    await screen.getByRole('textbox', 'Valor mensal (R$)').fill('3.500,00');
    await screen.getByRole('spinbutton', 'Visitas por mês').fill('4');
    await screen.getByRole('textbox', 'Horas por mês').fill('12');
    await screen.getByRole('button', 'Salvar').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Contrato cadastrado' }).first()).toBeVisible();
    await expect(linha.getByText(/Assessoria mensal · R\$\s?3\.500,00\/mês/)).toBeVisible();

    await screen.getByRole('button', 'Lançar horas').first().tap();
    // As horas vão para o cliente deste teste, não para o último da lista.
    await screen.getByRole('dialog', 'Lançar horas').getByRole('combobox', 'Cliente').selectOption(CLIENTE);
    await browser.evaluate((d: string) => { const i = document.querySelector('input[name="data"]') as HTMLInputElement; i.value = d; }, dataDasHoras);
    await screen.getByRole('textbox', 'Duração').fill('2:30');
    await screen.getByRole('textbox', 'O que foi feito').fill('Revisão do manual de boas práticas');
    await screen.getByRole('button', 'Salvar').tap();
    await expect(screen.getByRole('status').filter({ hasText: '2 h 30 lançadas' }).first()).toBeVisible();

    // Recarregar mostra o que o servidor guardou.
    await app.open('/portal/#clients');
    await expect(screen.getByRole('row').filter({ hasText: CLIENTE })).toBeVisible();
    await screen.getByRole('row').filter({ hasText: CLIENTE }).getByRole('button', 'Detalhes →').tap();
    await expect(screen.getByRole('heading', 'Últimos seis meses')).toBeVisible();
    await expect(screen.getByText(/Revisão do manual de boas práticas/)).toBeVisible();
  });

  test('erro de data no contrato é explicado sem perder o que foi digitado', async ({ app, screen, browser }) => {
    await app.open('/portal/#clients');
    await expect(screen.getByText('Assessoria mensal', { exact: false }).first()).toBeVisible();
    await screen.getByRole('button', 'Novo contrato').tap();
    await screen.getByRole('textbox', 'Título').fill('Contrato com data errada');
    await browser.evaluate(() => { (document.querySelector('input[name="inicio"]') as HTMLInputElement).value = '2026-05-01'; (document.querySelector('input[name="fim"]') as HTMLInputElement).value = '2026-04-01'; });
    await screen.getByRole('button', 'Salvar').tap();
    await expect(screen.getByRole('alert').filter({ hasText: 'O fim do contrato vem antes do início.' })).toBeVisible();
    await expect(screen.getByRole('textbox', 'Título')).toHaveValue('Contrato com data errada');
    await screen.getByRole('button', 'Cancelar').tap();
  });

  test('fornecedor com documento vencido aparece com o aviso', async ({ app, screen, browser }) => {
    await app.open('/portal/#suppliers');
    await expect(screen.getByRole('heading', 'Fornecedores')).toBeVisible();
    await screen.getByRole('button', 'Novo fornecedor').tap();
    await screen.getByRole('textbox', 'Nome').fill(FORNECEDOR);
    await screen.getByRole('textbox', 'Categorias').fill('Laticínios, Refrigerados');
    await screen.getByRole('button', 'Adicionar documento').tap();
    await screen.getByRole('textbox', 'Documento').fill('Licença sanitária');
    await browser.evaluate((d: string) => { (document.querySelector('input[name="docValidade"]') as HTMLInputElement).value = d; }, ontem);
    await screen.getByRole('button', 'Salvar').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Fornecedor cadastrado' }).first()).toBeVisible();
    await app.open('/portal/#suppliers');
    const cartao = screen.getByRole('article').filter({ hasText: FORNECEDOR });
    await expect(cartao).toBeVisible();
    await expect(cartao.getByText(/^Vencido em \d{2}\/\d{2}\/\d{4}$/)).toBeVisible();
  });

  test('o Jev vê a tabela de clientes com contrato e horas do mês', { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, screen, agent, browser }) => {
    await app.open('/portal/#clients');
    await expect(screen.getByText('Assessoria mensal', { exact: false }).first()).toBeVisible();
    // O Jev só vê a tela: no celular a linha do contrato fica abaixo da dobra.
    // A linha é a do cliente deste arquivo ("Rede Sabor"): tests/financeiro.e2e.ts
    // cria antes outros contratos "Assessoria mensal", sem horas lançadas.
    await browser.evaluate(() => [...document.querySelectorAll('tr')].find(l => l.textContent?.includes('Rede Sabor') && l.textContent?.includes('Assessoria mensal'))?.scrollIntoView({ block: 'center' }));
    // A barra de horas tem 4 px de altura, pequena demais para o Jev julgar:
    // ela é medida, e o Jev confere o que se lê na linha.
    const barraDeHoras = await browser.evaluate(() => {
      const linha = [...document.querySelectorAll('tr')].find(l => l.textContent?.includes('Rede Sabor') && l.textContent?.includes('Assessoria mensal'));
      const barras = [...(linha?.querySelectorAll('.client-bar i') ?? [])] as HTMLElement[];
      return Math.max(0, ...barras.map(b => b.getBoundingClientRect().width));
    });
    expect(barraDeHoras, 'a linha do contrato mostra o andamento das horas lançadas').toBeGreaterThan(0);
    await agent.assert('há uma tabela de clientes em que a linha do cliente "Rede Sabor" mostra o contrato "Assessoria mensal" com o valor por mês', { vision: 'only' });
    await app.open('/portal/#suppliers');
    await expect(screen.getByText(/^Vencido em /).first()).toBeVisible();
    await browser.evaluate(() => [...document.querySelectorAll('.status-pill')].find(p => p.textContent?.startsWith('Vencido em'))?.scrollIntoView({ block: 'center' }));
    await agent.assert('há um cartão de fornecedor com o documento "Licença sanitária" e, ao lado, um aviso vermelho que começa com "Vencido em"', { vision: 'only' });
  });
});
