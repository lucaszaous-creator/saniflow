import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { readFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';

// Relatórios em PDF e impressão no portal: cada documento é baixado pelo
// navegador e aberto aqui, sem biblioteca: confere o arquivo, o número de
// páginas, os metadados e o texto escrito nas páginas (descomprime os fluxos e
// decodifica as strings WinAnsi). A versão de impressão é conferida com a
// mídia de impressão emulada; o Jev confere a tela.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);

const DOCS = [
  { id: 'resumo', titulo: 'Relatório da unidade', texto: ['Indicadores', 'Situação por unidade', 'Temperaturas fora da faixa'] },
  { id: 'temperaturas', titulo: 'Registro de temperaturas', texto: ['EQUIPAMENTO', 'LEITURA', 'RESPONSÁVEL'] },
  { id: 'acoes', titulo: 'Plano de ação e não conformidades', texto: ['Não conformidades', 'Ações corretivas', 'PRAZO'] },
  { id: 'lotes', titulo: 'Validades e lotes', texto: ['VALIDADE', 'Baixas'] },
];

function lerPdf(bytes: Buffer) {
  const bruto = bytes.toString('latin1');
  const textos: string[] = [];
  for (const m of bruto.matchAll(/stream\r?\n/g)) {
    const inicio = m.index! + m[0].length;
    const fim = bruto.indexOf('endstream', inicio);
    let conteudo: string;
    try { conteudo = inflateSync(bytes.subarray(inicio, fim)).toString('latin1'); } catch { conteudo = bruto.slice(inicio, fim); }
    for (const t of conteudo.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) textos.push(Buffer.from(t[1], 'hex').toString('latin1'));
    for (const t of conteudo.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)) textos.push(t[1]);
  }
  const titulo = bruto.match(/\/Title\s*<FEFF([0-9A-Fa-f]+)>/);
  return {
    cabecalho: bruto.slice(0, 5),
    paginas: Number(bruto.match(/\/Type\s*\/Pages[^]*?\/Count\s+(\d+)/)?.[1] ?? 0),
    titulo: titulo ? Buffer.from(titulo[1], 'hex').swap16().toString('utf16le') : '',
    texto: textos.join('\n'),
  };
}

// O e2e não emula a mídia de impressão: copia as regras `@media print` do
// próprio CSS do portal para uma folha ativa na tela (e a remove depois).
const simularImpressao = (ligar: boolean) => {
  document.getElementById('simula-impressao')?.remove();
  if (!ligar) return;
  const regras: string[] = [];
  for (const folha of [...document.styleSheets]) {
    let lista: CSSRuleList; try { lista = folha.cssRules; } catch { continue; }
    for (const regra of [...lista]) if (regra instanceof CSSMediaRule && regra.conditionText.trim() === 'print') for (const r of [...regra.cssRules]) if (!(r instanceof CSSPageRule)) regras.push(r.cssText);
  }
  const estilo = document.createElement('style'); estilo.id = 'simula-impressao'; estilo.textContent = regras.join('\n');
  document.head.append(estilo);
};

const esconderBroto = () => document.querySelector<HTMLElement>('.broto-widget')?.setAttribute('hidden', '');

describe('relatórios em PDF e impressão', { tags: ['relatorios', 'pdf'] }, () => {
  test('cada relatório baixa um PDF com título, cabeçalho, tabelas e paginação', { session: 'rt' }, async ({ app, screen, browser }) => {
    await app.open('/portal/#reports');
    await expect(screen.getByText('Documentos para a fiscalização')).toBeVisible();
    for (const [indice, doc] of DOCS.entries()) {
      const arquivo = await browser.waitForDownload(() => screen.getByRole('button', 'Baixar PDF').nth(indice).tap());
      expect(arquivo.suggestedFilename, doc.id).toMatch(new RegExp(`^bopra-${doc.id}-\\d{4}-\\d{2}-\\d{2}\\.pdf$`));
      const pdf = lerPdf(await readFile(arquivo.absolutePath));
      expect(pdf.cabecalho, doc.id).toBe('%PDF-');
      expect(pdf.paginas, `${doc.id}: páginas`).toBeGreaterThanOrEqual(1);
      expect(pdf.titulo, `${doc.id}: título nos metadados`).toBe(doc.titulo);
      expect(pdf.texto, `${doc.id}: título na página`).toContain(doc.titulo);
      expect(pdf.texto).toContain('bopra');
      expect(pdf.texto).toContain('Organização:');
      expect(pdf.texto).toContain(`Página 1 de ${pdf.paginas}`);
      expect(pdf.texto).toMatch(/Emitido em \d{2}\/\d{2}\/\d{4}/);
      for (const trecho of doc.texto) expect(pdf.texto, `${doc.id}: ${trecho}`).toContain(trecho);
    }
  });

  test('a versão de impressão mostra só o documento, sem o menu do portal', { session: 'rt' }, async ({ app, screen, browser }) => {
    await app.open('/portal/#reports');
    await screen.getByRole('button', 'Imprimir').nth(1).tap();
    await browser.evaluate(simularImpressao, true);
    const impressao = await browser.evaluate(() => ({
      menu: getComputedStyle(document.querySelector('.sidebar')!).display,
      raiz: getComputedStyle(document.getElementById('print-root')!).display,
      titulo: document.querySelector('#print-root h1')?.textContent ?? '',
      linhas: document.querySelectorAll('#print-root tbody tr').length,
    }));
    expect(impressao.menu).toBe('none');
    expect(impressao.raiz).toBe('block');
    expect(impressao.titulo).toBe('Registro de temperaturas');
    expect(impressao.linhas).toBeGreaterThan(0);
    await browser.evaluate(simularImpressao, false);
    // Trocar de tela descarta a versão de impressão.
    await app.open('/portal/#dashboard');
    expect(await browser.evaluate(() => document.getElementById('print-root')?.innerHTML ?? '')).toBe('');
  });

  test('o Jev vê os botões de PDF e a página de impressão', { session: 'rt', tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, screen, agent, browser }) => {
    await app.open('/portal/#reports');
    await browser.evaluate(esconderBroto);
    await browser.evaluate(() => document.querySelector('.report-docs')?.scrollIntoView({ block: 'center' }));
    await agent.assert('a tela mostra a lista "Documentos para a fiscalização" com botões "Baixar PDF" e "Imprimir" em cada documento', { vision: 'only' });
    await screen.getByRole('button', 'Imprimir').nth(0).tap();
    await browser.evaluate(simularImpressao, true);
    await agent.assert('a página mostra um documento "Relatório da unidade" com tabelas, sem o menu lateral do portal', { vision: 'only' });
    await browser.evaluate(simularImpressao, false);
  });
});
