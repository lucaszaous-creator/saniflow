import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { readFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';

// Manual de Boas Práticas e POPs (varredura de concorrentes, G3). A área monta
// o manual e os 4 POPs da RDC 216/2004 com o cadastro da unidade local: a
// "Geladeira de preparo" entra na tabela de equipamentos, e a falta do registro
// de higienização do reservatório aparece em "O que falta preencher". A RT
// escreve nos campos de texto dela e o texto sai no PDF "Pendente de
// validação". A validação grava um documento do tipo do POP ou do manual e
// anexa o PDF assinado; no servidor local os arquivos estão indisponíveis
// (/v1/local/ambiente), e então a área tem de dizer que o documento ficou sem
// o PDF, em vez de fingir que validou.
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

// Abre a área na unidade local (a suíte cria outras unidades no mesmo servidor)
// e espera o texto do manual, que chega depois dos modelos.
async function abrirManual(app: any, screen: any, browser: any) {
  await app.open(`/portal/?r=${Date.now()}#manual`);
  await expect(screen.getByRole('heading', 'Manual e POPs')).toBeVisible();
  await expect(screen.getByRole('heading', 'Manual de Boas Práticas')).toBeVisible();
  const seletor = browser.locator('[data-bp-unidade]');
  if (await seletor.count()) {
    await seletor.selectOption({ label: UNIDADE });
    await expect(screen.getByRole('heading', 'Manual de Boas Práticas')).toBeVisible();
  }
  return screen.getByRole('article').filter({ has: screen.getByRole('heading', 'Manual de Boas Práticas') });
}

describe('manual de boas práticas e POPs', { tags: ['portal', 'boas-praticas', 'pdf'], session: 'rt' }, () => {
  test('o manual traz os equipamentos da unidade e o que falta preencher', async ({ app, screen, browser }) => {
    const manual = await abrirManual(app, screen, browser);
    // A página não rola para o lado: a tabela vira cartões no celular.
    const sobra = await browser.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(sobra, 'a área rola para o lado').toBeLessThanOrEqual(0);
    // Os 5 documentos: o manual e os 4 POPs da RDC 216/2004.
    const indice = screen.getByRole('navigation', 'Documentos');
    for (const titulo of ['Manual de Boas Práticas', 'POP 1 · Higienização de instalações, equipamentos e móveis', 'POP 2 · Controle integrado de vetores e pragas urbanas',
      'POP 3 · Higienização do reservatório de água', 'POP 4 · Higiene e saúde dos manipuladores']) await expect(indice.getByRole('button').filter({ hasText: titulo }).first()).toBeVisible();
    // A geladeira da conta local está no capítulo de equipamentos, com a faixa.
    const equipamentos = browser.locator('.bp-preview .bp-section').filter({ hasText: '4. Equipamentos de conservação e controle de temperatura' }).first();
    const geladeira = equipamentos.getByRole('row').filter({ hasText: 'Geladeira de preparo' }).first();
    await expect(geladeira).toContainText('0 a 4 °C');
    await expect(manual).toContainText('RDC 216/2004 (Anvisa)');
    // Sem registro da caixa d'água em Documentos, a pendência aponta onde corrigir.
    const pendencia = browser.locator('.bp-issue').filter({ hasText: 'Nenhum registro de higienização do reservatório em Documentos' }).first();
    await expect(pendencia.getByRole('button', 'Abrir Documentos')).toBeVisible();
  });

  test('o texto da RT entra no PDF do POP, que sai pendente de validação', async ({ app, screen, browser }) => {
    await abrirManual(app, screen, browser);
    const onde = (await browser.evaluate(() => window.innerWidth)) < 700 ? 'celular' : 'desktop';
    const saneante = `Hipoclorito 200 ppm ${onde} ${Date.now().toString(36).slice(-4)}`;
    await screen.getByRole('navigation', 'Documentos').getByRole('button').filter({ hasText: 'POP 1 · Higienização de instalações' }).first().tap();
    const pop = screen.getByRole('article').filter({ has: screen.getByRole('heading', 'POP 1 · Higienização de instalações, equipamentos e móveis') });
    await expect(pop.getByRole('heading', 'Procedimento passo a passo')).toBeVisible();
    await expect(pop.getByRole('listitem').filter({ hasText: 'Pré-lavar com água para remover a sujeira solta.' })).toBeVisible();
    await pop.getByRole('textbox', 'Saneantes usados').fill(saneante);
    await pop.getByRole('textbox', 'Nome e cargo dos responsáveis').tap();
    await expect(pop.getByRole('textbox', 'Saneantes usados')).toHaveValue(saneante);

    const arquivo = await browser.waitForDownload(() => screen.getByRole('button', 'Baixar PDF').tap());
    const pdf = textoDoPdf(await readFile(arquivo.absolutePath));
    expect(pdf.cabecalho).toBe('%PDF-');
    expect(pdf.texto).toContain('RDC 216/2004, itens 4.11.4 e 4.11.5');
    expect(pdf.texto).toContain(UNIDADE);
    expect(pdf.texto).toContain('Pendente de validação');
    expect(pdf.texto).toContain('Procedimento passo a passo');
    expect(pdf.texto).toContain(`Saneantes usados: ${saneante}`);
    expect(pdf.texto).toContain('Aprovação');
    expect(pdf.texto).toMatch(/pelo Bopra/);
  });

  test('validar grava o manual em Documentos e diz se o PDF assinado chegou', async ({ app, screen, browser }) => {
    await abrirManual(app, screen, browser);
    const arquivosLocais = await browser.evaluate(async () => {
      try { return (await (await fetch('/v1/local/ambiente')).json()).arquivos as string; } catch { return 'disponiveis'; }
    });
    await screen.getByRole('button', 'Validar e assinar').tap();
    const janela = screen.getByRole('dialog', 'Validar e assinar');
    await expect(janela).toBeVisible();
    // O documento aberto na área vem marcado.
    await expect(janela.getByRole('checkbox', /^Manual de Boas Práticas/)).toBeChecked();
    // Sem registro e sem a confirmação, a validação não sai.
    await janela.getByRole('textbox', 'Registro profissional').fill('');
    await janela.getByRole('button', 'Validar e guardar').tap();
    await expect(janela.getByRole('alert')).toContainText('registro profissional');
    await janela.getByRole('textbox', 'Registro profissional').fill('CRN-3 12345');
    await janela.getByRole('checkbox', 'Conferi no local o conteúdo e completei os campos da responsável técnica.').tap();
    await janela.getByRole('button', 'Validar e guardar').tap();

    if (arquivosLocais === 'indisponiveis') {
      await expect(janela.getByRole('alert')).toContainText('o PDF não foi enviado');
      await janela.getByRole('button', 'Cancelar').tap();
      await expect(screen.getByText('Validação sem o PDF.')).toBeVisible();
    } else {
      await expect(janela).toBeHidden();
      await expect(screen.getByText(/^Validado em \d{2}\/\d{2}\/\d{4}$/).first()).toBeVisible();
    }
    await app.open('/portal/#documents');
    await expect(screen.getByText(`Manual de Boas Práticas · ${UNIDADE}`).first()).toBeVisible();
  });

  test('o Jev vê a lista de documentos e o que falta preencher', { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, screen, agent, browser }) => {
    await abrirManual(app, screen, browser);
    // O texto chega depois dos modelos: rolar só quando o alvo já existe, senão o redesenho volta ao topo.
    await expect(browser.locator('.bp-issue').filter({ hasText: 'Nenhum registro de higienização do reservatório' }).first()).toBeVisible();
    await browser.evaluate(async () => {
      const alvo = () => document.querySelector('#bp-pendencias');
      alvo()?.scrollIntoView({ block: 'start' });
      await new Promise((ok) => setTimeout(ok, 600)); // a página termina de se acomodar
      alvo()?.scrollIntoView({ block: 'start' });
    });
    await agent.assert('há uma seção com o título "O que falta preencher" e, dentro dela, o subtítulo "Falta no cadastro"', { vision: 'only' });
    await browser.evaluate(async () => {
      const alvo = () => document.querySelector('.bp-docs');
      alvo()?.scrollIntoView({ block: 'center' });
      await new Promise((ok) => setTimeout(ok, 400));
    });
    await agent.assert('há uma lista de botões com os títulos "Manual de Boas Práticas" e "POP 1 · Higienização de instalações, equipamentos e móveis", um abaixo do outro', { vision: 'only' });
  });
});
