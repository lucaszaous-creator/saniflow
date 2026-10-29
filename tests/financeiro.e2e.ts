import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { readFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';

// Financeiro da consultoria (docs/varredura-concorrentes-2026-10-28.md, G13).
// Cada teste cria o próprio cliente e contrato pela API da página (nomes
// únicos: desktop e celular rodam no mesmo servidor). O contrato começa no
// primeiro dia do mês, então só o mês atual tem cobrança. O cliente não tem
// horas, e a margem não depende do custo da hora que outro teste definir.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const unico = () => Math.random().toString(36).slice(2, 6).toUpperCase();
const hoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

function textoDoPdf(bytes: Buffer) {
  const bruto = bytes.toString('latin1'); const textos: string[] = [];
  for (const m of bruto.matchAll(/stream\r?\n/g)) {
    const inicio = m.index! + m[0].length, fim = bruto.indexOf('endstream', inicio);
    let conteudo: string; try { conteudo = inflateSync(bytes.subarray(inicio, fim)).toString('latin1'); } catch { conteudo = bruto.slice(inicio, fim); }
    for (const t of conteudo.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) textos.push(Buffer.from(t[1], 'hex').toString('latin1'));
    for (const t of conteudo.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)) textos.push(t[1]);
  }
  return { cabecalho: bruto.slice(0, 5), texto: textos.join('\n') };
}

async function clienteComContrato(app: any, screen: any, browser: any, nome: string) {
  await app.open('/portal/#clients');
  await expect(screen.getByRole('heading', 'Clientes e contratos')).toBeVisible();
  await browser.evaluate(async ([n, inicio]: string[]) => {
    const api = (window as any).SaniflowPortalApi, cliente = crypto.randomUUID();
    await api.saveManagement('clientes', cliente, 0, { nome: n, documento: '12345678000190', unidades: [] });
    await api.saveManagement('contratos', crypto.randomUUID(), 0, { clienteId: cliente, titulo: 'Assessoria mensal', inicio, fim: null, valorMensalCentavos: 350000, visitasPorMes: 4, horasPorMes: 12, renovacaoAutomatica: true });
  }, [nome, `${hoje().slice(0, 7)}-01`]);
  await app.open(`/portal/?r=${Date.now()}#clients`);
  await expect(screen.getByRole('row').filter({ hasText: nome })).toBeVisible();
}

async function abrirFinanceiro(screen: any) {
  await screen.getByRole('tab', 'Financeiro').tap();
  await expect(screen.getByRole('tab', 'Financeiro')).toHaveAttribute('aria-selected', 'true');
  await expect(screen.getByRole('heading', /^Por cliente · /)).toBeVisible();
}

async function recebimentoParcial(screen: any, browser: any, nome: string) {
  const cobranca = browser.locator('[data-fin-receivables] tbody tr').filter({ hasText: nome });
  await expect(cobranca.getByText('Prevista', { exact: true })).toBeVisible();
  await cobranca.getByRole('button', 'Registrar recebimento').tap();
  const dialogo = screen.getByRole('dialog', 'Registrar recebimento');
  await expect(dialogo.getByRole('textbox', 'Valor previsto (R$)')).toHaveValue('3500,00');
  await dialogo.getByRole('textbox', 'Valor recebido (R$)').fill('1.500,00');
  await dialogo.getByRole('button', 'Salvar').tap();
  await expect(screen.getByRole('status').filter({ hasText: /Recebimento parcial registrado: faltam R\$\s?2\.000,00/ }).first()).toBeVisible();
  await expect(browser.locator('[data-fin-receivables] tbody tr').filter({ hasText: nome }).getByText(/^Recebida em parte · falta R\$\s?2\.000,00$/)).toBeVisible();
}

describe('clientes: financeiro da consultoria', { tags: ['portal', 'gestao', 'financeiro'], session: 'rt' }, () => {
  test('a cobrança sai do contrato; recebimento em parte e despesa mudam o em aberto e a margem', async ({ app, screen, browser }) => {
    const nome = `Cliente Financeiro ${unico()}`;
    await clienteComContrato(app, screen, browser, nome);
    await abrirFinanceiro(screen);
    const linha = browser.locator('[data-fin-clients] tbody tr').filter({ hasText: nome });
    await expect(linha).toContainText(/R\$\s?3\.500,00/);
    await recebimentoParcial(screen, browser, nome);

    await screen.getByRole('button', 'Lançar despesa').tap();
    const despesa = screen.getByRole('dialog', 'Lançar despesa');
    await browser.locator('dialog[open] select[name="clienteId"]').selectOption({ label: nome });
    await browser.locator('dialog[open] select[name="categoria"]').selectOption({ label: 'Laboratório e análises' });
    await despesa.getByRole('textbox', 'Valor (R$)').fill('180,00');
    await despesa.getByRole('textbox', 'Descrição').fill('Análise de água');
    await despesa.getByRole('button', 'Salvar').tap();
    await expect(screen.getByRole('status').filter({ hasText: /Despesa de R\$\s?180,00 lançada/ }).first()).toBeVisible();

    // Recarregar mostra o que o servidor guardou: em aberto 2.000, despesa 180, margem 3.500 − 180.
    await app.open(`/portal/?r=${Date.now()}#clients`);
    await abrirFinanceiro(screen);
    const depois = browser.locator('[data-fin-clients] tbody tr').filter({ hasText: nome });
    await expect(depois).toContainText(/R\$\s?1\.500,00/);
    await expect(depois).toContainText(/R\$\s?2\.000,00/);
    await expect(depois).toContainText(/R\$\s?180,00/);
    await expect(depois).toContainText(/R\$\s?3\.320,00/);
    await expect(browser.locator('[data-fin-expenses] tbody tr').filter({ hasText: nome })).toContainText('Análise de água');
    await expect(browser.locator('[data-fin-summary]')).toContainText('em aberto');
  });

  test('recebido acima do previsto é explicado sem fechar o formulário', async ({ app, screen, browser }) => {
    const nome = `Cliente Excesso ${unico()}`;
    await clienteComContrato(app, screen, browser, nome);
    await abrirFinanceiro(screen);
    await browser.locator('[data-fin-receivables] tbody tr').filter({ hasText: nome }).getByRole('button', 'Registrar recebimento').tap();
    const dialogo = screen.getByRole('dialog', 'Registrar recebimento');
    await dialogo.getByRole('textbox', 'Valor recebido (R$)').fill('4.000,00');
    await dialogo.getByRole('button', 'Salvar').tap();
    await expect(dialogo.getByRole('alert').filter({ hasText: 'O valor recebido passa do previsto.' })).toBeVisible();
    await expect(dialogo.getByRole('textbox', 'Valor recebido (R$)')).toHaveValue('4.000,00');
    await dialogo.getByRole('button', 'Cancelar').tap();
  });

  test('o contrato em PDF sai com o cliente, os valores e as cláusulas do modelo', async ({ app, screen, browser }) => {
    const nome = `Cliente Contrato ${unico()}`;
    await clienteComContrato(app, screen, browser, nome);
    await screen.getByRole('row').filter({ hasText: nome }).getByRole('button', 'Detalhes →').tap();
    await screen.getByRole('dialog', nome).getByRole('button', 'Proposta ou contrato (PDF)').tap();
    const dialogo = screen.getByRole('dialog', 'Proposta ou contrato em PDF');
    await expect(dialogo.getByText('Modelo para revisão.')).toBeVisible();
    await dialogo.getByRole('radio', 'Contrato de prestação de serviços').check();
    await expect(dialogo.getByRole('textbox', 'Texto do documento')).toHaveValue(/^1\. Objeto\./);
    const arquivo = await browser.waitForDownload(() => dialogo.getByRole('button', 'Baixar PDF').tap());
    const pdf = textoDoPdf(await readFile(arquivo.absolutePath));
    expect(pdf.cabecalho).toBe('%PDF-');
    expect(pdf.texto).toContain('Contrato de prestação de serviços');
    expect(pdf.texto).toContain(nome);
    expect(pdf.texto).toContain('12.345.678/0001-90');
    expect(pdf.texto).toContain('Resumo do serviço');
    expect(pdf.texto).toMatch(/R\$ 3\.500,00/);
    expect(pdf.texto).toContain('Cláusulas');
    expect(pdf.texto).toContain('CONTRATANTE');
    expect(pdf.texto).toMatch(/pelo Bopra/);
    await expect(screen.getByRole('status').filter({ hasText: /PDF pronto: contrato-cliente-contrato-/ }).first()).toBeVisible();
  });

  test('o Jev vê a tabela por cliente e a cobrança recebida em parte', { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, screen, browser, agent }) => {
    const nome = `Cliente Jev ${unico()}`;
    await clienteComContrato(app, screen, browser, nome);
    await abrirFinanceiro(screen);
    await recebimentoParcial(screen, browser, nome);
    await browser.evaluate(() => document.querySelector('[data-fin-clients]')?.scrollIntoView({ block: 'start' }));
    await agent.assert('há uma tabela com as colunas "PREVISTO", "RECEBIDO", "EM ABERTO", "DESPESAS", "HORAS" e "MARGEM", com valores em reais', { vision: 'only' });
    await browser.evaluate(() => [...document.querySelectorAll('[data-fin-receivables] .status-pill')].find(p => p.textContent?.startsWith('Recebida em parte'))?.scrollIntoView({ block: 'center' }));
    await agent.assert('há uma linha de cobrança com o aviso "Recebida em parte · falta R$ 2.000,00"', { vision: 'only' });
  });
});
