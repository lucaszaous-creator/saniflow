import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { readFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';

// Do cadastro à etiqueta, uma ou muitas (proposta aprovada em 04/11/2026):
// produto com categoria e prazo de cada conservação; Etiquetar junta vários
// produtos e gera um PDF só, com um lote por produto e a validade da regra;
// Validades e lotes reimprime vários lotes de uma vez, com o motivo uma vez só.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const UNIDADE = 'Cozinha local de teste';
const sufixo = Math.random().toString(36).slice(2, 6).toUpperCase();

function lerPdf(bytes: Buffer) {
  const bruto = bytes.toString('latin1'); const textos: string[] = [];
  for (const m of bruto.matchAll(/stream\r?\n/g)) {
    const inicio = m.index! + m[0].length, fim = bruto.indexOf('endstream', inicio);
    let conteudo: string; try { conteudo = inflateSync(bytes.subarray(inicio, fim)).toString('latin1'); } catch { conteudo = bruto.slice(inicio, fim); }
    for (const t of conteudo.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) textos.push(Buffer.from(t[1], 'hex').toString('latin1'));
    for (const t of conteudo.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)) textos.push(t[1]);
  }
  return { paginas: Number(bruto.match(/\/Type\s*\/Pages[^]*?\/Count\s+(\d+)/)?.[1] ?? 0), texto: textos.join('\n') };
}

async function focarUnidade(browser: any) {
  if (!(await browser.locator('[data-unit-context]').count())) return;
  const valor = await browser.evaluate((nome: string) => [...document.querySelectorAll('[data-unit-context] option')]
    .find((o) => (o.textContent ?? '').trim().startsWith(nome))?.getAttribute('value') ?? '', UNIDADE);
  if (valor) await browser.locator('[data-unit-context]').selectOption({ value: valor });
}

/** Cadastra pelo formulário novo: categoria escolhida na lista e os prazos sugeridos (resfriado, congelado e descongelamento). */
async function cadastrar(app: any, screen: any, browser: any, nome: string, categoria: string, outro = false) {
  const dialogo = screen.getByRole('dialog', 'Novo produto');
  await expect(dialogo).toBeVisible();
  await dialogo.getByRole('textbox', 'Nome do produto').fill(nome);
  const unidade = await browser.evaluate((u: string) => [...document.querySelectorAll('dialog[open] select[name="unit"] option')].map((o) => o.textContent?.trim() ?? '').find((t) => t.startsWith(u)) ?? '', UNIDADE);
  await browser.locator('dialog[open] select[name="unit"]').selectOption({ label: unidade });
  await dialogo.getByRole('radio', categoria).check();
  if (outro) await dialogo.getByRole('checkbox', 'Abrir outro cadastro depois de salvar').check();
  await dialogo.getByRole('button', 'Salvar produto').tap();
}

describe('do cadastro à etiqueta, uma ou muitas', { tags: ['portal', 'produtos', 'etiquetas', 'pdf'], session: 'rt' }, () => {
  test('cadastro com categoria e prazos, Etiquetar dois produtos num PDF só e reimpressão em lote', async ({ app, screen, browser, agent }) => {
    const molho = `Molho E${sufixo}`, arroz = `Arroz E${sufixo}`;
    await app.open('/portal/#products');
    await expect(screen.getByRole('heading', 'Produtos e fichas técnicas')).toBeVisible();
    await focarUnidade(browser);

    // Dois cadastros seguidos: "Abrir outro cadastro depois de salvar" reabre o formulário.
    await screen.getByRole('button', 'Novo produto').tap();
    await cadastrar(app, screen, browser, molho, 'Molhos', true);
    await expect(screen.getByRole('status').filter({ hasText: 'Produto salvo no catálogo' }).first()).toBeVisible();
    await cadastrar(app, screen, browser, arroz, 'Guarnições');
    await expect(screen.getByRole('dialog', 'Novo produto')).toBeHidden();

    // O catálogo filtra por categoria e mostra os prazos de cada produto.
    await screen.getByRole('button', 'Molhos').first().tap();
    const cartaoDoMolho = browser.locator('article.record-card').filter({ hasText: molho });
    await expect(cartaoDoMolho).toContainText('Resfriado 3 dias · Congelado 90 dias · Descongelamento 24 h');
    await expect(browser.locator('article.record-card').filter({ hasText: arroz })).toHaveCount(0);

    // Etiquetar: 2 do molho (congelado) e 1 do arroz (resfriado), um PDF com as 3 etiquetas.
    await app.open('/portal/#etiquetar');
    await expect(screen.getByRole('heading', 'Etiquetar')).toBeVisible();
    await browser.locator('[data-et-busca]').fill(`E${sufixo}`);
    await screen.getByRole('button', `Adicionar ${molho}`).tap();
    await screen.getByRole('button', `Mais uma etiqueta de ${molho}`).tap();
    await screen.getByRole('button', `Adicionar ${arroz}`).tap();
    await browser.locator(`select[data-et-conservacao]`).first().selectOption({ value: 'CONGELADO' });
    const gerar = screen.getByRole('button', 'Gerar 3 etiquetas (PDF)');
    await expect(gerar).toBeVisible();
    await gerar.scrollIntoView();
    if (!semJev) await agent.assert('A lista de etiquetas mostra o botão "Gerar 3 etiquetas (PDF)".');
    const arquivo = await browser.waitForDownload(() => gerar.tap());
    const pdf = lerPdf(await readFile(arquivo.absolutePath));
    expect(pdf.paginas).toBe(3);
    for (const trecho of [molho.toUpperCase(), arroz.toUpperCase(), 'CONGELADO EM', 'MANIPULAÇÃO', 'NÃO RECONGELAR.']) expect(pdf.texto, trecho).toContain(trecho);
    await expect(screen.getByRole('status').filter({ hasText: '3 etiquetas de 2 lotes registradas.' }).first()).toBeVisible();

    // Os dois lotes existem, com a conservação escolhida e as etiquetas contadas.
    const lotes = await browser.evaluate(async (nomes: string[]) => {
      const dados = (await (await fetch('/v1/portal/snapshot', { credentials: 'include' })).json()).dados;
      return (dados?.lots ?? []).filter((l: any) => nomes.includes(l.product)).map((l: any) => ({ produto: l.product, conservacao: l._conservacao, etiquetas: l._etiquetas, codigo: l.id }));
    }, [molho, arroz]);
    expect(lotes.map((l: any) => [l.produto, l.conservacao, l.etiquetas]).sort()).toEqual([[arroz, 'RESFRIADO', 1], [molho, 'CONGELADO', 2]].sort());

    // Validades e lotes: marcar os dois e reimprimir de uma vez, com o motivo pedido uma vez.
    await app.open(`/portal/?r=${Date.now()}#lots`);
    for (const l of lotes) await screen.getByRole('checkbox', `Selecionar o lote ${l.codigo}`).check();
    await expect(screen.getByText('2 lotes selecionados', { exact: true })).toBeVisible();
    await screen.getByRole('button', 'Reimprimir etiquetas').tap();
    const reimprimir = screen.getByRole('dialog', 'Reimprimir 2 lotes');
    await reimprimir.getByRole('button', 'Gerar etiquetas (PDF)').tap();
    await expect(reimprimir.getByRole('alert').filter({ hasText: 'Escolha o motivo da reimpressão.' })).toBeVisible();
    await reimprimir.getByRole('combobox', 'Motivo da reimpressão').selectOption('Etiqueta danificada');
    // O registro do segundo lote cai (3ª gravação: movimento e contagem do primeiro passaram). A tela
    // diz o que faltou, e a nova tentativa registra só esse lote, com a versão recarregada.
    let gravacoes = 0;
    await browser.route('**/v1/portal/alteracao', (route: any) => (++gravacoes === 3
      ? route.fulfill({ status: 503, json: { erro: 'Serviço indisponível.' } }) : route.continue()));
    let segundo: any;
    try {
      segundo = await browser.waitForDownload(() => reimprimir.getByRole('button', 'Gerar etiquetas (PDF)').tap());
      await expect(reimprimir.getByRole('alert').filter({ hasText: '1 de 2 lotes registrados; falta 1.' })).toBeVisible();
    } finally {
      await browser.unrouteAll();
    }
    expect(lerPdf(await readFile(segundo.absolutePath)).paginas).toBe(2);
    await reimprimir.getByRole('button', 'Gerar etiquetas (PDF)').tap();
    await expect(screen.getByRole('status').filter({ hasText: '2 etiquetas registradas em 2 lotes.' }).first()).toBeVisible();
    const contagens = await browser.evaluate(async (nomes: string[]) => {
      const dados = (await (await fetch('/v1/portal/snapshot', { credentials: 'include' })).json()).dados;
      return (dados?.lots ?? []).filter((l: any) => nomes.includes(l.product)).map((l: any) => [l.product, l._etiquetas]);
    }, [molho, arroz]);
    // Cada lote ganhou uma etiqueta só: a nova tentativa não registrou de novo o que já tinha passado.
    expect(contagens.sort()).toEqual([[arroz, 2], [molho, 3]].sort());
  });

  test('editar o produto muda o prazo que a etiqueta usa', async ({ app, screen, browser }) => {
    const nome = `Caldo E${sufixo}`;
    await app.open('/portal/#products');
    await focarUnidade(browser);
    await screen.getByRole('button', 'Novo produto').tap();
    await cadastrar(app, screen, browser, nome, 'Bases e caldos');
    await expect(screen.getByRole('dialog', 'Novo produto')).toBeHidden();
    const cartao = browser.locator('article.record-card').filter({ hasText: nome });
    await cartao.getByRole('button', 'Editar').tap();
    const editar = screen.getByRole('dialog', 'Editar produto');
    await editar.getByRole('spinbutton', 'Prazo de resfriado').fill('2');
    await editar.getByRole('checkbox', 'Congelado').uncheck();
    await editar.getByRole('button', 'Salvar produto').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Produto atualizado.' }).first()).toBeVisible();
    await expect(browser.locator('article.record-card').filter({ hasText: nome })).toContainText('Resfriado 2 dias · Descongelamento 24 h');
  });
});
