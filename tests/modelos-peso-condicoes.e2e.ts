import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

// Peso, item crítico e regras nos modelos de visita (G1 e G2 de
// docs/varredura-concorrentes-2026-10-28.md), do jeito que a RT usa: monta o
// modelo no editor (peso 3, item crítico, "se não conforme, exigir foto e
// mostrar o termômetro"), publica, abre o check-in, responde o item crítico
// como não conforme e vê a visita reprovada. As contas são conferidas em
// core (NotaDaVisitaTest.kt), na API (api/test/nota-da-visita.test.js) e no
// PostgreSQL próprio; aqui fica o que a tela mostra.
// Sessão 'rt' já aberta pelo setup: nenhum login de formulário a mais. Os dois
// alvos dividem o servidor e o arquivo roda de novo a cada teste: cada teste
// cria o próprio modelo, com nome único.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const alvo = async (browser: { evaluate<T>(fn: () => T): Promise<T> }) =>
  (await browser.evaluate(() => window.innerWidth)) > 900 ? 'desktop' : 'celular';

async function abrirChecklists(app: any, screen: any) {
  await app.open(`/portal/?r=${Date.now()}#documents`);
  await screen.getByRole('main').getByRole('button', 'Checklists').last().tap();
  await expect(screen.getByRole('main').getByRole('heading', 'Modelos de visita')).toBeVisible();
}

/** Modelo publicado com item crítico, item de peso 3 e sub-item aberto por regra. */
async function criarModelo(app: any, screen: any, nome: string) {
  await abrirChecklists(app, screen);
  await screen.getByRole('button', 'Novo modelo').tap();
  const editor = screen.getByRole('dialog', 'Novo modelo de visita');
  await expect(editor.getByText(/O peso \(1 a 5\) diz quanto o item conta na nota/)).toBeVisible();
  await editor.getByRole('textbox', 'Nome do modelo').fill(nome);
  await editor.getByRole('combobox', 'Ao salvar').selectOption('Publicar agora');

  const agua = editor.getByRole('group', 'Item 1');
  await agua.getByRole('combobox', 'Bloco').fill('Água e frio');
  await agua.getByRole('textbox', 'Título').fill('Potabilidade da água');
  await agua.getByRole('textbox', 'Texto do item').fill('Só água potável na manipulação, com laudo vigente.');
  await agua.getByRole('checkbox', 'Item crítico').check();

  await editor.getByRole('button', 'Adicionar item').tap();
  const camara = editor.getByRole('group', 'Item 2');
  await camara.getByRole('textbox', 'Título').fill('Câmara fria');
  await camara.getByRole('textbox', 'Texto do item').fill('A câmara opera até 5 °C, com registro do dia.');
  await camara.getByRole('combobox', 'Peso na nota').selectOption('3');

  await editor.getByRole('button', 'Adicionar item').tap();
  const termometro = editor.getByRole('group', 'Item 3');
  await termometro.getByRole('textbox', 'Título').fill('Termômetro calibrado');
  await termometro.getByRole('textbox', 'Texto do item').fill('O termômetro da câmara tem certificado de calibração.');

  // Regra da câmara: não conforme exige foto e mostra o termômetro.
  await camara.getByText('Regras do item').tap();
  const seNaoConforme = camara.getByRole('group', 'Se a resposta for Não conforme');
  await seNaoConforme.getByRole('checkbox', 'Exigir foto').check();
  await seNaoConforme.getByRole('checkbox', 'Item 3 · Termômetro calibrado').check();
  await expect(camara.getByText('· não conforme: foto, mostra 1 item')).toBeVisible();

  await editor.getByRole('button', 'Salvar modelo').tap();
  await expect(editor).toBeHidden();
  const cartao = screen.getByRole('main').getByRole('article').filter({ hasText: nome }).first();
  await expect(cartao).toContainText('Publicado · vigente');
  return cartao;
}

/** Check-in com o modelo e o item crítico respondido como não conforme. */
async function visitaReprovada(app: any, screen: any, nome: string) {
  await app.open(`/portal/?r=${Date.now()}#routines`);
  await screen.getByRole('button', 'Novo check-in').tap();
  const checkin = screen.getByRole('dialog', 'Registrar início de check-in');
  await checkin.getByRole('combobox', 'Modelo de visita').selectOption(`${nome} · v. 1`);
  await checkin.getByRole('button', 'Iniciar check-in').tap();
  await expect(checkin).toBeHidden();
  await screen.getByRole('row').filter({ hasText: nome }).first().getByRole('button', 'Abrir visita →').tap();
  const visita = screen.getByRole('dialog', nome);
  // O termômetro só aparece se a câmara for não conforme: dois itens pendentes, não três.
  await expect(visita).toContainText('2 itens pendentes');
  await visita.getByRole('button', 'Preencher ou corrigir item').tap();
  const item = screen.getByRole('dialog', 'Responder item do checklist');
  await expect(item).toContainText('Potabilidade da água');
  await expect(item).toContainText('Item crítico: não conforme reprova a visita.');
  await item.getByRole('combobox', 'Resultado').selectOption('Não conforme');
  await item.getByRole('button', 'Salvar resposta').tap();
  await expect(item).toBeHidden();
  await app.open(`/portal/?r=${Date.now()}#routines`);
  const linha = screen.getByRole('row').filter({ hasText: nome }).first();
  await expect(linha.getByText('Reprovada por item crítico', { exact: true })).toBeVisible();
  await linha.getByRole('button', 'Ver respostas →').tap();
  return screen.getByRole('dialog', nome);
}

describe('modelos de visita: peso, item crítico e regras', { tags: ['portal', 'modelos'], session: 'rt' }, () => {
  test('monta o modelo com peso, item crítico e regra; a visita reprova pelo item crítico e esconde o sub-item', async ({ app, screen, browser }) => {
    // A largura da janela só existe com a página aberta.
    await app.open(`/portal/?r=${Date.now()}#documents`);
    const nome = `Água e frio ${await alvo(browser)} ${Date.now() % 100000}`;
    const cartao = await criarModelo(app, screen, nome);

    // "Ver itens" mostra o que foi montado, em frases.
    await cartao.getByRole('button', 'Ver itens').tap();
    const detalhe = screen.getByRole('dialog', nome);
    const itemAgua = detalhe.getByRole('article').filter({ hasText: 'Potabilidade da água' }).first();
    await expect(itemAgua.getByText('Item crítico', { exact: true })).toBeVisible();
    const itemCamara = detalhe.getByRole('article').filter({ hasText: 'Câmara fria' }).first();
    await expect(itemCamara.getByText('Peso 3', { exact: true })).toBeVisible();
    await expect(itemCamara).toContainText('Se a resposta for Não conforme: exige foto; mostra Termômetro calibrado.');
    await detalhe.getByRole('button', 'Fechar').first().tap();

    const visita = await visitaReprovada(app, screen, nome);
    await expect(visita).toContainText('Reprovada por item crítico: Potabilidade da água.');
    await expect(visita).toContainText('A visita fica na faixa Crítica, qualquer que seja o percentual.');
    await expect(visita).toContainText('1 item pendente');
    await visita.getByRole('button', 'Fechar').first().tap();

    // O relatório do período lista a visita reprovada.
    await app.open(`/portal/?r=${Date.now()}#reports`);
    const reprovadas = browser.locator('[data-critical-report]');
    await expect(reprovadas).toContainText('Visitas reprovadas por item crítico');
    await expect(reprovadas).toContainText(nome);
  });

  test('o Jev vê o aviso de reprovação por item crítico na visita', { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, screen, agent, browser }) => {
    // A largura da janela só existe com a página aberta.
    await app.open(`/portal/?r=${Date.now()}#documents`);
    const nome = `Água Jev ${await alvo(browser)} ${Date.now() % 100000}`;
    await criarModelo(app, screen, nome);
    const visita = await visitaReprovada(app, screen, nome);
    await expect(visita.getByText(/Reprovada por item crítico: Potabilidade da água/)).toBeVisible();
    // Entre o resumo e o aviso há o responsável e o check-in (G7). Onde o aviso fica e a faixa vermelha são
    // conferidos na página, exatos; o Jev lê na tela o que o aviso diz.
    const aviso = await browser.evaluate(() => {
      const caixa = document.querySelector('dialog[open] [data-critical-failure].callout') as HTMLElement | null;
      const linhaCheckin = [...document.querySelectorAll('dialog[open] [data-checkin-linha]')].find((n) => /^Check-in \d{2}:\d{2}/.test(n.textContent?.trim() ?? '')) as HTMLElement | undefined;
      const botao = [...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent?.trim() === 'Preencher ou corrigir item') as HTMLElement | undefined;
      if (!caixa || !linhaCheckin || !botao) return null;
      const estilo = getComputedStyle(caixa), r = caixa.getBoundingClientRect();
      return { borda: estilo.borderLeftColor, largura: parseFloat(estilo.borderLeftWidth), critico: getComputedStyle(document.documentElement).getPropertyValue('--sf-critico').trim(),
        depoisDoCheckin: linhaCheckin.getBoundingClientRect().bottom <= r.top, antesDoBotao: r.bottom <= botao.getBoundingClientRect().top,
        naTela: r.top >= 0 && r.bottom <= window.innerHeight };
    });
    expect(aviso, 'aviso, linha do check-in e botão na janela').not.toBeNull();
    expect(aviso!.largura, 'faixa à esquerda do aviso').toBeGreaterThanOrEqual(3);
    const rgb = (hex: string) => `rgb(${[1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)).join(', ')})`;
    expect(aviso!.borda, 'a faixa é vermelha (cor crítica)').toBe(rgb(aviso!.critico));
    expect(aviso!.depoisDoCheckin && aviso!.antesDoBotao, 'o aviso fica entre a linha do check-in e o botão').toBe(true);
    expect(aviso!.naTela, 'o aviso aparece inteiro na tela').toBe(true);
    await agent.assert(`a janela "${nome}" mostra um aviso que começa com "Reprovada por item crítico: Potabilidade da água." e continua com "A visita fica na faixa Crítica, qualquer que seja o percentual."`, { vision: 'only' });
  });
});
