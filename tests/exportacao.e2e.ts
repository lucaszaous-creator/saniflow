import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { readFile } from 'node:fs/promises';

// Exportação CSV de todos os registros (docs/plano-ondas-1-4.md, item 4). A RT
// registra uma leitura negativa, abre Relatórios → Exportar dados, baixa a
// planilha de temperaturas e o .zip "Tudo do período", e confere o conteúdo:
// BOM, ponto e vírgula, vírgula decimal, número negativo sem apóstrofo, data
// dd/mm/aaaa hh:mm, cabeçalho com nomes legíveis e o LEIA-ME. A demonstração
// baixa os dados de exemplo e diz que são ilustrativos.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);

// Os dois alvos dividem um servidor: o nome do equipamento leva o alvo.
const alvo = async (browser: { evaluate<T>(fn: () => T): Promise<T> }) =>
  (await browser.evaluate(() => window.innerWidth)) > 900 ? 'desktop' : 'celular';

// .zip sem compressão (o que o portal gera): nome → texto de cada arquivo.
function lerZip(bytes: Buffer): Record<string, string> {
  const arquivos: Record<string, string> = {};
  let p = 0;
  while (bytes.readUInt32LE(p) === 0x04034b50) {
    expect(bytes.readUInt16LE(p + 8)).toBe(0); // sem compressão
    const tamanho = bytes.readUInt32LE(p + 18), nome = bytes.readUInt16LE(p + 26), extra = bytes.readUInt16LE(p + 28);
    const inicio = p + 30 + nome + extra;
    arquivos[bytes.subarray(p + 30, p + 30 + nome).toString('utf8')] = bytes.subarray(inicio, inicio + tamanho).toString('utf8');
    p = inicio + tamanho;
  }
  return arquivos;
}

const CABECALHO_TEMPERATURAS = '"Registro";"Unidade";"Id da unidade";"Equipamento";"Id do equipamento";"Data e hora";"Leitura (°C)";"Mínimo (°C)";"Máximo (°C)";"Resultado";"Responsável pela leitura";"Ação corretiva";"Responsável pela ação";"Ação registrada em"';

async function registrarLeitura(app: any, screen: any, browser: any, nome: string) {
  await app.open('/portal/#temperatures');
  await screen.getByRole('button', 'Cadastrar equipamento').tap();
  const equipamento = screen.getByRole('dialog', 'Cadastrar equipamento');
  const rotulo = await browser.evaluate(() => [...document.querySelectorAll('dialog[open] select[name="unit"] option')]
    .map((o) => o.textContent?.trim() ?? '').find((t) => t.startsWith('Cozinha local de teste')) ?? '');
  if (rotulo) await equipamento.getByRole('combobox', 'Unidade').selectOption(rotulo);
  await equipamento.getByRole('textbox', 'Nome').fill(nome);
  await equipamento.getByRole('spinbutton', 'Mínimo (°C)').fill('-22');
  await equipamento.getByRole('spinbutton', 'Máximo (°C)').fill('-15');
  await equipamento.getByRole('checkbox', 'Manhã').check();
  await equipamento.getByRole('button', 'Salvar equipamento').tap();
  await expect(equipamento).toBeHidden();
  await screen.getByRole('button', 'Nova medição').tap();
  const leitura = screen.getByRole('dialog', 'Registrar medição');
  await leitura.getByRole('combobox', 'Equipamento').selectOption(`${nome} · -22 a -15 °C · Cozinha local de teste`);
  await leitura.getByRole('spinbutton', 'Temperatura (°C)').fill('-18.5');
  await leitura.getByRole('button', 'Salvar medição').tap();
  await expect(leitura).toBeHidden();
  await expect(screen.getByRole('row').filter({ hasText: nome }).first()).toBeVisible();
}

async function abrirExportacao(app: any, screen: any) {
  await app.open('/portal/#reports');
  await expect(screen.getByRole('heading', 'Exportar todos os registros')).toBeVisible();
  await screen.getByRole('button', 'Exportar dados').tap();
  const dialogo = screen.getByRole('dialog', 'Exportar dados');
  await expect(dialogo).toBeVisible();
  return dialogo;
}

describe('exportação CSV de todos os registros', { tags: ['portal', 'exportacao'], session: 'rt' }, () => {
  test('a RT baixa a planilha de temperaturas e o .zip do período, com os dados certos para o Excel', async ({ app, screen, browser }) => {
    await app.open('/portal/#temperatures');
    const nome = `Freezer exportação ${await alvo(browser)} ${Date.now() % 10000}`;
    await registrarLeitura(app, screen, browser, nome);

    // Uma área só: uma planilha CSV.
    let dialogo = await abrirExportacao(app, screen);
    await expect(dialogo.getByRole('combobox', 'Período')).toHaveValue('30');
    await dialogo.getByRole('combobox', 'Unidade').selectOption({ index: 0 });
    await dialogo.getByRole('combobox', 'O que exportar').selectOption({ index: 1 });
    await expect(dialogo).toContainText(/Uma planilha CSV, de \d{2}\/\d{2}\/\d{4} a \d{2}\/\d{2}\/\d{4}: \d+ registros?\./);
    const planilha = await browser.waitForDownload(() => dialogo.getByRole('button', 'Baixar arquivo').tap());
    expect(planilha.suggestedFilename).toMatch(/^bopra-temperaturas-todas-as-unidades-\d{4}-\d{2}-\d{2}-a-\d{4}-\d{2}-\d{2}\.csv$/);
    const csv = await readFile(planilha.absolutePath, 'utf8');
    expect(csv.startsWith('﻿')).toBe(true);
    const linhas = csv.slice(1).split('\r\n');
    expect(linhas[0]).toBe(CABECALHO_TEMPERATURAS);
    const minha = linhas.find((l) => l.includes(nome)) ?? '';
    // Número negativo com vírgula e sem apóstrofo (bug 2 da rodada de testes), data no formato do Excel pt-BR.
    expect(minha).toMatch(/;"-18,5";"-22,0";"-15,0";"Dentro da faixa";/);
    expect(minha).toMatch(/;"\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}";/);
    expect(minha).toMatch(/^"[0-9a-f-]{36}";"Cozinha local de teste";"[0-9a-f-]{36}";/);
    await expect(screen.getByRole('status').filter({ hasText: 'Arquivo baixado' }).first()).toBeVisible();

    // Tudo do período: .zip com uma planilha por área e o LEIA-ME.
    dialogo = await abrirExportacao(app, screen);
    await dialogo.getByRole('combobox', 'Unidade').selectOption({ index: 0 });
    await dialogo.getByRole('combobox', 'O que exportar').selectOption({ index: 0 });
    await expect(dialogo).toContainText(/Um \.zip com 7 planilhas CSV e um LEIA-ME/);
    const pacote = await browser.waitForDownload(() => dialogo.getByRole('button', 'Baixar arquivo').tap());
    expect(pacote.suggestedFilename).toMatch(/^bopra-registros-todas-as-unidades-.*\.zip$/);
    const arquivos = lerZip(await readFile(pacote.absolutePath));
    expect(Object.keys(arquivos).sort()).toEqual(['LEIA-ME.txt', 'agenda.csv', 'documentos.csv', 'lotes-e-baixas.csv', 'nao-conformidades.csv', 'resfriamentos.csv', 'temperaturas.csv', 'visitas.csv']);
    expect(arquivos['temperaturas.csv']).toContain(nome);
    expect(arquivos['resfriamentos.csv'].slice(1).split('\r\n')[0]).toBe('"Registro";"Unidade";"Id da unidade";"Produto";"Lote";"Id do lote";"Início";"Temperatura inicial (°C)";"Temperatura alvo (°C)";"Limite (h)";"Última temperatura (°C)";"Concluído em";"Situação";"Responsável";"Leituras"');
    expect(arquivos['nao-conformidades.csv']).toContain('"Ação corretiva"');
    expect(arquivos['LEIA-ME.txt']).toMatch(/Período: \d{2}\/\d{2}\/\d{4} a \d{2}\/\d{2}\/\d{4}/);
    expect(arquivos['LEIA-ME.txt']).toMatch(/- temperaturas\.csv: Temperaturas, \d+ registros?/);
    expect(arquivos['LEIA-ME.txt']).not.toContain('ILUSTRATIVOS');
  });

  test('datas escolhidas fora de ordem não baixam nada e a tela explica', async ({ app, screen }) => {
    const dialogo = await abrirExportacao(app, screen);
    await dialogo.getByRole('combobox', 'Período').selectOption('Escolher datas');
    await dialogo.getByRole('textbox', 'De').fill('2026-10-20');
    await dialogo.getByRole('textbox', 'Até').fill('2026-10-10');
    await dialogo.getByRole('button', 'Baixar arquivo').tap();
    await expect(dialogo.getByRole('alert')).toContainText('Escolha as duas datas, com a final igual ou depois da inicial.');
    await expect(dialogo).toBeVisible();
  });

  test('o Jev vê a janela de exportação com as escolhas e o botão de baixar', { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, screen, agent, browser }) => {
    const dialogo = await abrirExportacao(app, screen);
    await expect(dialogo).toContainText(/Um .zip com 7 planilhas CSV e um LEIA-ME/);
    await agent.assert('há uma janela com o título "Exportar dados" e os campos "O que exportar", "Unidade" e "Período"', { vision: 'only' });
    await browser.evaluate(() => document.querySelector('[data-export-submit]')?.scrollIntoView({ block: 'end' }));
    await agent.assert('na janela aparece um texto que começa com "Um .zip com 7 planilhas CSV e um LEIA-ME" e, mais abaixo, o botão "Baixar arquivo"', { vision: 'only' });
  });
});

describe('exportação CSV na demonstração', { tags: ['portal', 'exportacao'] }, () => {
  test('a prévia baixa os registros de exemplo e avisa que são ilustrativos', async ({ app, screen, browser }) => {
    await app.open('/portal/');
    await screen.getByRole('button', 'Explorar espaço demonstrativo').tap();
    await expect(screen.getByRole('heading', 'Pendências')).toBeVisible();
    await browser.evaluate(() => { location.hash = '#reports'; });
    await expect(screen.getByRole('heading', 'Exportar todos os registros')).toBeVisible();
    await screen.getByRole('button', 'Exportar dados').tap();
    const dialogo = screen.getByRole('dialog', 'Exportar dados');
    await expect(dialogo).toContainText('Dados ilustrativos.');
    await expect(dialogo.getByRole('combobox', 'Período')).toHaveCount(0);
    const pacote = await browser.waitForDownload(() => dialogo.getByRole('button', 'Baixar arquivo').tap());
    expect(pacote.suggestedFilename).toBe('bopra-demonstracao-registros-todas-as-unidades.zip');
    const arquivos = lerZip(await readFile(pacote.absolutePath));
    expect(arquivos['LEIA-ME.txt']).toContain('DADOS ILUSTRATIVOS DA DEMONSTRAÇÃO');
    expect(arquivos['temperaturas.csv']).toContain('"Câmara fria 01"');
    expect(arquivos['temperaturas.csv']).toContain('"3,2"');
    expect(arquivos['resfriamentos.csv']).toContain('"Concluído no prazo"');
  });
});
