import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { deflateSync } from 'node:zlib';
import { noServidor } from './apoio/estado.ts';

// Configurações · identidade da consultoria nos relatórios
// (docs/plano-ondas-1-4.md, item 1). A gestão preenche nome, registro, contato,
// rodapé e logo; a prévia acompanha a digitação; o PDF baixado sai com o
// cabeçalho da consultoria. No fim volta ao cabeçalho padrão, porque os testes
// de relatório (tests/relatorios-pdf.e2e.ts) esperam o cabeçalho do Bopra.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);

// PNG 24×24 de uma cor, montado aqui para não depender de arquivo.
function pngQuadrado(): Buffer {
  const crcTabela = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcTabela[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const bloco = (tipo: string, dados: Buffer) => { const t = Buffer.from(tipo); const len = Buffer.alloc(4); len.writeUInt32BE(dados.length); const c = Buffer.alloc(4); c.writeUInt32BE(crc(Buffer.concat([t, dados]))); return Buffer.concat([len, t, dados, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(24, 0); ihdr.writeUInt32BE(24, 4); ihdr[8] = 8; ihdr[9] = 2;
  const linha = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: 24 }, () => [11, 107, 76]).flat())]);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), bloco('IHDR', ihdr), bloco('IDAT', deflateSync(Buffer.concat(Array(24).fill(linha)))), bloco('IEND', Buffer.alloc(0))]);
}

function textoDoPdf(bytes: Buffer) {
  const bruto = bytes.toString('latin1'); const textos: string[] = [];
  for (const m of bruto.matchAll(/stream\r?\n/g)) {
    const inicio = m.index! + m[0].length, fim = bruto.indexOf('endstream', inicio);
    let conteudo: string; try { conteudo = inflateSync(bytes.subarray(inicio, fim)).toString('latin1'); } catch { conteudo = bruto.slice(inicio, fim); }
    for (const t of conteudo.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) textos.push(Buffer.from(t[1], 'hex').toString('latin1'));
    for (const t of conteudo.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)) textos.push(t[1]);
  }
  return { texto: textos.join('\n'), imagens: (bruto.match(/\/Subtype\s*\/Image/g) || []).length };
}

const NOME = 'Nutri Consultoria Exemplar';

describe('configurações: identidade nos relatórios', { tags: ['portal', 'configuracoes'], session: 'rt' }, () => {
  test('a gestão define a identidade, a prévia acompanha e o PDF sai com ela', async ({ app, screen, browser }) => {
    await app.open('/portal/#settings');
    await expect(screen.getByRole('heading', 'Configurações')).toBeVisible();
    await expect(screen.getByRole('heading', 'Identidade nos relatórios')).toBeVisible();
    try {
      await screen.getByRole('textbox', 'Nome nos relatórios').fill(NOME);
      await screen.getByRole('textbox', 'Registro ou CNPJ').fill('CRN-3 12345');
      await screen.getByRole('textbox', 'Contato').fill('(11) 4000-0000');
      await screen.getByRole('textbox', 'Texto do rodapé').fill('Assessoria técnica em segurança dos alimentos');
      // A prévia muda enquanto a pessoa digita, sem salvar.
      const previa = await browser.evaluate(() => ({
        nome: document.querySelector('[data-preview="nome"]')?.textContent,
        linha: document.querySelector('[data-preview="linha"]')?.textContent,
        rodape: document.querySelector('[data-preview="rodape"]')?.textContent,
      }));
      expect(previa).toEqual({ nome: NOME, linha: 'CRN-3 12345 · (11) 4000-0000', rodape: 'Assessoria técnica em segurança dos alimentos' });

      await screen.getByRole('button', 'Salvar identidade').tap();
      await expect(screen.getByRole('status').filter({ hasText: 'Identidade salva' }).first()).toBeVisible();

      // Logo falso é recusado no navegador; PNG verdadeiro entra e aparece na prévia.
      const caminhoDoLogo = join(await mkdtemp(join(tmpdir(), 'bopra-logo-')), 'logo.png');
      await writeFile(caminhoDoLogo, pngQuadrado());
      await browser.locator('[data-identity-logo]').setInputFiles(caminhoDoLogo);
      await expect(screen.getByRole('status').filter({ hasText: 'Logo atualizado' }).first()).toBeVisible();
      await expect(browser.locator('[data-identity-preview-logo]')).toHaveCount(1);

      // Recarregar mostra o que o servidor guardou, não o que ficou na página.
      await app.open('/portal/#settings');
      await expect(screen.getByRole('textbox', 'Nome nos relatórios')).toHaveValue(NOME);
      await expect(browser.locator('[data-identity-preview-logo]')).toHaveCount(1);

      await app.open('/portal/#reports');
      const arquivo = await browser.waitForDownload(() => screen.getByRole('button', 'Baixar PDF').nth(0).tap());
      const pdf = textoDoPdf(await readFile(arquivo.absolutePath));
      expect(pdf.texto).toContain(NOME);
      expect(pdf.texto).toContain('CRN-3 12345 · (11) 4000-0000');
      expect(pdf.texto).toContain('Assessoria técnica em segurança dos alimentos');
      expect(pdf.texto).toMatch(/pelo Bopra/);
      expect(pdf.imagens).toBeGreaterThanOrEqual(1);
    } finally {
      await app.open('/portal/#settings');
      const voltar = screen.getByRole('button', 'Voltar ao cabeçalho padrão');
      if (await voltar.count()) {
        await browser.evaluate(() => { window.confirm = () => true; });
        await voltar.tap();
        await expect(screen.getByRole('status').filter({ hasText: 'cabeçalho padrão' }).first()).toBeVisible();
      }
    }
  });

  // Remover a logo (docs/auditoria-pre-cadastro-2026-11-01.md, "Funções ainda sem
  // teste"): com a logo enviada, "Remover logo" tira a imagem da prévia e do
  // servidor e mantém o resto da identidade; o botão volta a ser "Enviar logo".
  test('"Remover logo" tira a logo da prévia e do servidor e mantém o nome', { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY: o Jev confere a tela' } : {}) }, async ({ app, screen, agent, browser }) => {
    const nome = `${NOME} ${Math.random().toString(36).slice(2, 6)}`;
    // O servidor local guarda identities[organização] = { nome, ..., logo: { mime, sha256 } | null }.
    const identidadeNoServidor = async () => (await noServidor((o) => 'logo' in o && 'versao' in o && o.nome === nome))[0];
    await app.open('/portal/#settings');
    await expect(screen.getByRole('heading', 'Identidade nos relatórios')).toBeVisible();
    try {
      // O dado de que a remoção precisa: identidade salva com logo.
      await screen.getByRole('textbox', 'Nome nos relatórios').fill(nome);
      await screen.getByRole('button', 'Salvar identidade').tap();
      await expect(screen.getByRole('status').filter({ hasText: 'Identidade salva' }).first()).toBeVisible();
      const caminhoDoLogo = join(await mkdtemp(join(tmpdir(), 'bopra-logo-')), 'logo.png');
      await writeFile(caminhoDoLogo, pngQuadrado());
      await browser.locator('[data-identity-logo]').setInputFiles(caminhoDoLogo);
      await expect(screen.getByRole('status').filter({ hasText: 'Logo atualizado' }).first()).toBeVisible();
      await expect(browser.locator('[data-identity-preview-logo]')).toHaveCount(1);
      await expect.poll(async () => (await identidadeNoServidor())?.logo?.sha256 ?? null, { message: 'a logo chegou ao servidor' }).toMatch(/^[0-9a-f]{64}$/);

      // A remoção, pelo botão da tela.
      await screen.getByRole('button', 'Remover logo').tap();
      await expect(screen.getByRole('status').filter({ hasText: 'Logo removido' }).first()).toBeVisible();
      await expect(browser.locator('[data-identity-preview-logo]')).toHaveCount(0);
      await expect(screen.getByRole('button', 'Remover logo')).toHaveCount(0);

      // O servidor guardou a identidade sem logo e com o mesmo nome.
      await expect.poll(async () => { const i = await identidadeNoServidor(); return i ? { logo: i.logo, nome: i.nome } : 'sem identidade'; })
        .toEqual({ logo: null, nome });

      // Recarregar mostra o que o servidor guardou: nome mantido, sem logo.
      await app.open(`/portal/?r=${Date.now()}#settings`);
      await expect(browser).toHaveURL(/\/portal\/\?r=\d+#settings$/);
      await expect(screen.getByRole('textbox', 'Nome nos relatórios')).toHaveValue(nome);
      await expect(browser.locator('[data-identity-preview-logo]')).toHaveCount(0);
      await expect(screen.getByRole('button', 'Remover logo')).toHaveCount(0);
      const enviar = browser.locator('.identity-logo-actions label.identity-file');
      await expect(enviar).toHaveText('Enviar logo');

      await enviar.scrollIntoView();
      await agent.assert('abaixo do título "Logo" aparece o botão "Enviar logo"', { vision: 'only' });
    } finally {
      await app.open('/portal/#settings');
      const voltar = screen.getByRole('button', 'Voltar ao cabeçalho padrão');
      if (await voltar.count()) {
        await browser.evaluate(() => { window.confirm = () => true; });
        await voltar.tap();
        await expect(screen.getByRole('status').filter({ hasText: 'cabeçalho padrão' }).first()).toBeVisible();
      }
    }
  });

  test('o Jev vê a prévia do cabeçalho com o nome digitado', { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, screen, agent, browser }) => {
    await app.open('/portal/#settings');
    await screen.getByRole('textbox', 'Nome nos relatórios').fill(NOME);
    await browser.evaluate(() => document.querySelector('.identity-preview')?.scrollIntoView({ block: 'center' }));
    // Uma afirmação concreta por vez, descrevendo o que está na tela (a legenda
    // fica fora do quadro da prévia).
    await agent.assert(`abaixo da legenda "Prévia do cabeçalho do PDF" há um quadro branco com o texto "${NOME}" no alto`, { vision: 'only' });
    await agent.assert(`nesse quadro, o texto "Relatório de visita técnica" aparece abaixo de "${NOME}"`, { vision: 'only' });
  });
});
