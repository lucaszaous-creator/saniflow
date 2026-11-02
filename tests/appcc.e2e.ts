import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { readFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';

// Plano APPCC (docs/plano-ondas-1-4.md, item 16). A RT cadastra uma ficha com
// cocção e serviço quente; o plano da unidade passa a ter a cocção como PCC,
// com a ficha no fluxo das preparações cozidas. O PDF sai "Pendente de
// validação" com o cabeçalho da conta. A validação grava um documento da
// unidade e anexa o PDF assinado; no servidor local os arquivos estão
// indisponíveis (/v1/local/ambiente), e então a área tem de dizer que o
// documento ficou sem o PDF, em vez de fingir que validou.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const UNIDADE = 'Cozinha local de teste';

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

async function escolherNoDialogo(browser: any, campo: string, inicio: string) {
  const rotulo = await browser.evaluate(([nome, prefixo]: string[]) => [...document.querySelectorAll(`dialog[open] select[name="${nome}"] option`)]
    .map((o) => o.textContent?.trim() ?? '').find((t) => t.startsWith(prefixo)) ?? '', [campo, inicio]);
  expect(rotulo, `opção "${inicio}" em ${campo}`).not.toBe('');
  await browser.locator(`dialog[open] select[name="${campo}"]`).selectOption({ label: rotulo });
}

// Abre o plano da unidade local (a suíte cria outras unidades no mesmo servidor).
async function abrirPlano(app: any, screen: any, browser: any) {
  await app.open(`/portal/?r=${Date.now()}#appcc`);
  await expect(screen.getByRole('heading', 'Plano APPCC')).toBeVisible();
  await expect(screen.getByRole('heading', 'Etapas, perigos e controles')).toBeVisible();
  const seletor = browser.locator('[data-appcc-unidade]');
  if (await seletor.count()) {
    await seletor.selectOption({ label: UNIDADE });
    await expect(screen.getByRole('heading', 'Etapas, perigos e controles')).toBeVisible();
  }
}

describe('plano APPCC', { tags: ['portal', 'appcc', 'pdf'], session: 'rt' }, () => {
  test('a ficha com cocção vira PCC no plano e o PDF sai pendente de validação', async ({ app, screen, browser }) => {
    await app.open('/portal/#products');
    const onde = (await browser.evaluate(() => window.innerWidth)) < 700 ? 'celular' : 'desktop';
    const sufixo = Date.now().toString(36).slice(-4);
    const insumo = `Frango APPCC ${onde} ${sufixo}`, ficha = `Frango assado APPCC ${onde} ${sufixo}`;

    await app.open('/portal/#products');
    await screen.getByRole('button', 'Cadastrar insumo').tap();
    const cadastro = screen.getByRole('dialog', 'Cadastrar insumo');
    await cadastro.getByRole('textbox', 'Nome do insumo').fill(insumo);
    await escolherNoDialogo(browser, 'unit', UNIDADE);
    await cadastro.getByRole('spinbutton', 'Preço pago (R$)').fill('19.90');
    await cadastro.getByRole('spinbutton', 'Quantidade comprada').fill('1');
    await cadastro.getByRole('combobox', 'Unidade de compra').selectOption('Quilo (kg)');
    await cadastro.getByRole('button', 'Salvar e sincronizar').tap();
    await expect(cadastro).toBeHidden();

    await screen.getByRole('button', 'Nova ficha').tap();
    const editor = screen.getByRole('dialog', 'Criar ficha técnica');
    await editor.getByRole('textbox', 'Nome da ficha').fill(ficha);
    await escolherNoDialogo(browser, 'unit', UNIDADE);
    await editor.getByRole('spinbutton', 'Rendimento final').fill('1000');
    await browser.locator('dialog[open] textarea[name="instructions"]').fill('Tempere o frango\nAsse até o centro atingir 75 °C\nSirva quente no balcão térmico');
    await escolherNoDialogo(browser, 'recipeInsumo0', `${insumo} ·`);
    await editor.getByRole('spinbutton', 'Quantidade bruta').fill('500');
    await editor.getByRole('button', 'Salvar e sincronizar').tap();
    await expect(editor).toBeHidden();

    await abrirPlano(app, screen, browser);
    // A tabela larga rola dentro do cartão (no celular vira um cartão por etapa); a página não rola para o lado.
    const sobra = await browser.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(sobra, 'o plano rola para o lado').toBeLessThanOrEqual(0);
    // A cocção é PCC e a ficha nova está na linha dela.
    const coccao = browser.locator('.appcc-table tbody tr').filter({ hasText: /^\s*Cocção/ }).first();
    await expect(coccao).toContainText(ficha);
    await expect(coccao).toContainText('Sim · PCC');
    await expect(coccao).toContainText('70 °C ou mais');
    // O fluxo da ficha: cozida, guardada resfriada e servida quente.
    const familia = browser.locator('.appcc-family').filter({ hasText: 'Cozidas, resfriadas e reaquecidas' }).first();
    await expect(familia).toContainText(ficha);
    await expect(familia).toContainText('Reaquecimento');
    // A geladeira da conta local monitora o armazenamento refrigerado.
    const guarda = browser.locator('.appcc-table tbody tr').filter({ hasText: 'Armazenamento refrigerado' }).first();
    await expect(guarda).toContainText('Medição de temperatura no Bopra');
    await expect(guarda).toContainText('Geladeira de preparo');

    const arquivo = await browser.waitForDownload(() => screen.getByRole('button', 'Baixar PDF').tap());
    const pdf = textoDoPdf(await readFile(arquivo.absolutePath));
    expect(pdf.cabecalho).toBe('%PDF-');
    expect(pdf.texto).toContain(`Plano APPCC · ${UNIDADE}`);
    expect(pdf.texto).toContain('Pendente de validação');
    expect(pdf.texto).toContain('Validação da responsável técnica');
    expect(pdf.texto).toContain('Pontos críticos de controle');
    expect(pdf.texto).toContain(ficha);
    expect(pdf.texto).toMatch(/PCC 1/);
    expect(pdf.texto).toMatch(/pelo Bopra/);
  });

  test('validar grava o plano em Documentos e diz se o PDF assinado chegou', async ({ app, screen, browser }) => {
    await abrirPlano(app, screen, browser);
    const arquivosLocais = await browser.evaluate(async () => {
      try { return (await (await fetch('/v1/local/ambiente')).json()).arquivos as string; } catch { return 'disponiveis'; }
    });
    await screen.getByRole('button', 'Validar e assinar').tap();
    const janela = screen.getByRole('dialog', 'Validar e assinar o plano');
    await expect(janela).toBeVisible();
    // Sem registro e sem a confirmação, a validação não sai.
    await janela.getByRole('button', 'Validar e guardar').tap();
    await expect(janela.getByRole('alert')).toContainText('registro profissional');
    await janela.getByRole('textbox', 'Registro profissional').fill('CRN-3 12345');
    await janela.getByRole('checkbox', 'Conferi no local o fluxograma, os perigos, os pontos críticos, os limites e as ações corretivas.').tap();
    await janela.getByRole('button', 'Validar e guardar').tap();

    if (arquivosLocais === 'indisponiveis') {
      await expect(janela.getByRole('alert')).toContainText('o PDF não foi enviado');
      await janela.getByRole('button', 'Cancelar').tap();
      await expect(screen.getByText('Validação sem o PDF.')).toBeVisible();
    } else {
      await expect(janela).toBeHidden();
      await expect(screen.getByRole('status').filter({ hasText: 'Plano APPCC validado' }).first()).toBeVisible();
      await expect(screen.getByText(/^Validado em \d{2}\/\d{2}\/\d{4}$/)).toBeVisible();
    }
    await app.open('/portal/#documents');
    await expect(screen.getByText(`Plano APPCC · ${UNIDADE}`).first()).toBeVisible();
  });

  test('o Jev vê o plano com a cocção como ponto crítico', { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, screen, agent, browser }) => {
    await abrirPlano(app, screen, browser);
    // A tabela chega depois do catálogo: rolar só quando a linha já existe, senão o redesenho volta ao topo.
    await expect(browser.locator('.appcc-table tbody tr').filter({ hasText: /^\s*Cocção/ }).first()).toBeVisible();
    await browser.evaluate(async () => {
      const alvo = () => [...document.querySelectorAll('.appcc-table tbody tr')].find((tr) => tr.textContent?.trim().startsWith('Cocção'));
      alvo()?.scrollIntoView({ block: 'start', behavior: 'instant' });
      await new Promise((ok) => setTimeout(ok, 600)); // a página termina de se acomodar
      alvo()?.scrollIntoView({ block: 'start', behavior: 'instant' });
    });
    // O número do PCC segue a ordem do fluxo da unidade: outras fichas da suíte,
    // no mesmo servidor, podem pôr um PCC antes da cocção. O Jev confere o
    // número que o plano deu, lido da própria linha.
    const decisao = await browser.evaluate(() => [...document.querySelectorAll('.appcc-table tbody tr')]
      .find((tr) => tr.textContent?.trim().startsWith('Cocção'))?.textContent?.match(/Sim · PCC \d+/)?.[0] ?? '');
    expect(decisao, 'a cocção é PCC').toMatch(/^Sim · PCC \d+$/);
    // A linha é alta: o Jev vê o começo dela, com a decisão e o primeiro limite. No
    // celular a tabela vira um cartão por etapa, com as colunas uma embaixo da outra.
    // O limite crítico é conferido pelo texto da linha; o Jev confere uma coisa
    // só, a decisão ao lado do nome. A pergunta composta (negrito, mesma altura e
    // dois textos) oscilava entre rodadas, como a skill verify-bopra registra.
    const limite = await browser.evaluate(() => [...document.querySelectorAll('.appcc-table tbody tr')]
      .find((tr) => tr.textContent?.trim().startsWith('Cocção'))?.textContent ?? '');
    expect(limite, 'a cocção tem o limite crítico de 70 °C').toContain('70 °C ou mais');
    const celular = (await browser.evaluate(() => window.innerWidth)) < 700;
    await agent.assert(celular
      ? `há um cartão com o título "Cocção" que mostra o texto "${decisao}"`
      : `a linha da etapa "Cocção" na tabela mostra o texto "${decisao}"`, { vision: 'only' });
    await browser.evaluate(() => document.querySelector('.appcc-family')?.scrollIntoView({ block: 'center', behavior: 'instant' }));
    // Um fato por pergunta (CLAUDE.md): a ordem do fluxo é medida; o Jev confere a primeira caixa.
    const primeira = await browser.evaluate(() => document.querySelector('.appcc-family .appcc-flow li')?.textContent?.trim() ?? '');
    expect(primeira, 'o fluxo da família começa na cocção').toMatch(/^Cocção/);
    await agent.assert(`na seção "Fluxos por família de preparação", a primeira caixa do primeiro fluxo é "${primeira}"`, { vision: 'only' });
  });
});
