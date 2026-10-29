import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

// Plano de ação em 5W2H (G17) e orientação no item do modelo (G15) de
// docs/varredura-concorrentes-2026-10-28.md, do jeito que a RT usa:
//   * registra a não conformidade, define a ação com por quê, onde, como e
//     quanto, e vê o resumo 5W2H no plano de ação e ao registrar a execução;
//   * monta um modelo com "Orientação para quem responde", confere em "Ver
//     itens" e vê o quadro "Como avaliar" ao responder o item no check-in.
// As regras são conferidas no núcleo (Acao5W2HTest.kt), na API
// (api/test/acao-5w2h.test.js) e no PostgreSQL próprio; aqui fica o que a tela
// mostra. Sessão 'rt' já aberta pelo setup: nenhum login de formulário a mais.
// Os dois alvos dividem o servidor: cada teste cria os próprios registros, com
// nome único.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const alvo = async (browser: { evaluate<T>(fn: () => T): Promise<T> }) =>
  (await browser.evaluate(() => window.innerWidth)) > 900 ? 'desktop' : 'celular';
const daqui = (dias: number) => new Date(Date.now() + dias * 86_400_000).toISOString().slice(0, 10);

/** Não conformidade nova e ação definida com 5W2H; devolve a linha do plano de ação. */
async function acaoCom5w2h(app: any, screen: any, achado: string) {
  // A não conformidade nasce de uma visita: sem visita sincronizada o portal
  // nem oferece "Registrar ocorrência". Num servidor recém-aberto não há
  // nenhuma, então o teste abre o próprio check-in antes.
  await app.open(`/portal/?r=${Date.now()}#routines`);
  await screen.getByRole('button', 'Novo check-in').tap();
  const checkin = screen.getByRole('dialog', 'Registrar início de check-in');
  await checkin.getByRole('button', 'Iniciar check-in').tap();
  await expect(checkin).toBeHidden();

  await app.open(`/portal/?r=${Date.now()}#issues`);
  await screen.getByRole('button', 'Registrar ocorrência').tap();
  const nc = screen.getByRole('dialog', 'Registrar não conformidade');
  await nc.getByRole('textbox', 'Descrição do achado').fill(achado);
  await nc.getByRole('combobox', 'Seção').selectOption('Armazenamento');
  await nc.getByRole('combobox', 'Severidade').selectOption('Alta');
  await nc.getByRole('textbox', 'Prazo para correção').fill(daqui(5));
  await nc.getByRole('button', 'Registrar ocorrência').tap();
  await expect(nc).toBeHidden();

  await app.open(`/portal/?r=${Date.now()}#actions`);
  const linha = () => screen.getByRole('main').getByRole('row').filter({ hasText: achado }).first();
  await linha().getByRole('button', 'Atualizar →').tap();
  const definir = screen.getByRole('dialog', 'Definir ação corretiva');
  await definir.getByRole('textbox', 'Ação necessária').fill('Trocar a borracha de vedação da porta');
  await definir.getByRole('textbox', 'Responsável pela execução').fill('Equipe de manutenção');
  await definir.getByText('Detalhar em 5W2H (opcional)').tap();
  await definir.getByRole('textbox', 'Por quê / causa raiz').fill('Borracha ressecada pelo tempo de uso');
  await definir.getByRole('textbox', 'Onde').fill('Câmara 2, porta da esquerda');
  await definir.getByRole('textbox', 'Como').fill('Comprar a vedação do modelo da câmara, trocar e conferir o fechamento');
  await definir.getByRole('textbox', 'Quanto (custo estimado)').fill('250,00');
  await definir.getByRole('button', 'Iniciar ação').tap();
  await expect(definir).toBeHidden();
  await expect(linha()).toContainText('5W2H · Por quê: Borracha ressecada pelo tempo de uso · Onde: Câmara 2, porta da esquerda · Quanto: R$ 250,00');
  return linha;
}

/** Modelo publicado com orientação no primeiro item. */
async function modeloComOrientacao(app: any, screen: any, nome: string) {
  await app.open(`/portal/?r=${Date.now()}#documents`);
  await screen.getByRole('main').getByRole('button', 'Checklists').last().tap();
  await expect(screen.getByRole('main').getByRole('heading', 'Modelos de visita')).toBeVisible();
  await screen.getByRole('button', 'Novo modelo').tap();
  const editor = screen.getByRole('dialog', 'Novo modelo de visita');
  await editor.getByRole('textbox', 'Nome do modelo').fill(nome);
  await editor.getByRole('combobox', 'Ao salvar').selectOption('Publicar agora');
  const item = editor.getByRole('group', 'Item 1');
  await item.getByRole('combobox', 'Bloco').fill('Câmaras');
  await item.getByRole('textbox', 'Título').fill('Vedação da porta');
  await item.getByRole('textbox', 'Texto do item').fill('A borracha está íntegra e a porta fecha sozinha.');
  await item.getByRole('textbox', 'Orientação para quem responde').fill('Feche a porta sobre uma folha de papel: ela não pode sair puxada. Confira as quatro bordas.');
  await editor.getByRole('button', 'Salvar modelo').tap();
  await expect(editor).toBeHidden();
  const cartao = screen.getByRole('main').getByRole('article').filter({ hasText: nome }).first();
  await expect(cartao).toContainText('Publicado · vigente');
  return cartao;
}

describe('plano de ação em 5W2H e orientação no item do modelo', { tags: ['portal', 'acoes', 'modelos'], session: 'rt' }, () => {
  test('define a ação com por quê, onde, como e quanto; o resumo 5W2H aparece no plano e na execução', async ({ app, screen, browser }) => {
    // A largura da janela só existe com a página aberta.
    await app.open(`/portal/?r=${Date.now()}#actions`);
    const achado = `Porta da câmara sem vedação ${await alvo(browser)} ${Date.now() % 100000}`;
    const linha = await acaoCom5w2h(app, screen, achado);

    await linha().getByRole('button', 'Atualizar →').tap();
    const execucao = screen.getByRole('dialog', 'Registrar execução');
    const plano = execucao.getByRole('region', 'Plano 5W2H');
    await expect(plano).toContainText('Borracha ressecada pelo tempo de uso');
    await expect(plano).toContainText('Câmara 2, porta da esquerda');
    await expect(plano).toContainText('Comprar a vedação do modelo da câmara, trocar e conferir o fechamento');
    await expect(plano).toContainText('Equipe de manutenção');
    await expect(plano).toContainText('R$ 250,00');
    await execucao.getByRole('button', 'Cancelar').tap();
    await expect(execucao).toBeHidden();
  });

  test('a orientação do item aparece em "Ver itens" e como "Como avaliar" ao responder o check-in', async ({ app, screen, browser }) => {
    await app.open(`/portal/?r=${Date.now()}#documents`);
    const nome = `Câmaras orientadas ${await alvo(browser)} ${Date.now() % 100000}`;
    const cartao = await modeloComOrientacao(app, screen, nome);

    await cartao.getByRole('button', 'Ver itens').tap();
    const detalhe = screen.getByRole('dialog', nome);
    const item = detalhe.getByRole('article').filter({ hasText: 'Vedação da porta' }).first();
    await expect(item.getByRole('note')).toContainText('Como avaliar');
    await expect(item.getByRole('note')).toContainText('Feche a porta sobre uma folha de papel');
    await detalhe.getByRole('button', 'Fechar').first().tap();

    await app.open(`/portal/?r=${Date.now()}#routines`);
    await screen.getByRole('button', 'Novo check-in').tap();
    const checkin = screen.getByRole('dialog', 'Registrar início de check-in');
    await checkin.getByRole('combobox', 'Modelo de visita').selectOption(`${nome} · v. 1`);
    await checkin.getByRole('button', 'Iniciar check-in').tap();
    await expect(checkin).toBeHidden();
    await screen.getByRole('main').getByRole('row').filter({ hasText: nome }).first().getByRole('button', 'Abrir visita →').tap();
    await screen.getByRole('dialog', nome).getByRole('button', 'Preencher ou corrigir item').tap();
    const resposta = screen.getByRole('dialog', 'Responder item do checklist');
    await expect(resposta.getByRole('note')).toContainText('Como avaliar');
    await expect(resposta.getByRole('note')).toContainText('Confira as quatro bordas.');
    // Conferida a orientação, a resposta é registrada: a suíte não deixa uma visita
    // aberta e vazia de outro modelo na lista que os demais testes leem.
    await resposta.getByRole('combobox', 'Resultado').selectOption('Conforme');
    await resposta.getByRole('button', 'Salvar resposta').tap();
    await expect(resposta).toBeHidden();
  });

  test('o Jev vê o resumo 5W2H ao registrar a execução', { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, screen, agent, browser }) => {
    await app.open(`/portal/?r=${Date.now()}#actions`);
    const achado = `Vedação Jev ${await alvo(browser)} ${Date.now() % 100000}`;
    const linha = await acaoCom5w2h(app, screen, achado);
    await linha().getByRole('button', 'Atualizar →').tap();
    const execucao = screen.getByRole('dialog', 'Registrar execução');
    await expect(execucao.getByRole('region', 'Plano 5W2H')).toContainText('R$ 250,00');
    await agent.assert('a janela "Registrar execução" mostra um quadro com o título "Plano 5W2H" e as linhas "O quê", "Por quê", "Onde", "Quem", "Quando", "Como" e "Quanto", com "Borracha ressecada pelo tempo de uso" ao lado de "Por quê" e "R$ 250,00" ao lado de "Quanto"', { vision: 'only' });
  });
});
