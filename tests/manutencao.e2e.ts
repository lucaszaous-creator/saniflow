import { afterEach, describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { desativarEquipeTemporaria, lembrarDeDesativar } from './apoio/equipe-temporaria.ts';
import { liberarSenhaProvisoria } from './apoio/troca-de-senha.ts';

// Manutenção, chamados e calibração por equipamento (docs/varredura-concorrentes-2026-10-28.md, G9).
// Da leitura fora da faixa sai um chamado ligado a ela; a gestão atende e
// resolve; o plano preventivo mostra o prazo; a calibração fora da tolerância
// avisa. A equipe da cozinha abre chamado, mas não mexe em plano nem calibração.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
// Desktop e celular rodam no mesmo servidor: cada teste cria os próprios nomes.
const unico = () => Math.random().toString(36).slice(2, 7).toUpperCase();
const SENHA = 'Equipe-Manut!123';

/** Cadastra o equipamento na unidade local e registra uma leitura de 9 °C (faixa 0 a 5 °C); devolve a linha da leitura. */
async function equipamentoComLeituraFora(app: any, screen: any, browser: any, nome: string) {
  await app.open('/portal/#temperatures');
  await screen.getByRole('button', 'Cadastrar equipamento').tap();
  const equipamento = screen.getByRole('dialog', 'Cadastrar equipamento');
  const rotulo = await browser.evaluate(() => [...document.querySelectorAll('dialog[open] select[name="unit"] option')]
    .map((o) => o.textContent?.trim() ?? '').find((t) => t.startsWith('Cozinha local de teste')) ?? '');
  if (rotulo) await equipamento.getByRole('combobox', 'Unidade').selectOption(rotulo);
  await equipamento.getByRole('textbox', 'Nome').fill(nome);
  await equipamento.getByRole('spinbutton', 'Mínimo (°C)').fill('0');
  await equipamento.getByRole('spinbutton', 'Máximo (°C)').fill('5');
  await equipamento.getByRole('checkbox', 'Manhã').check();
  await equipamento.getByRole('button', 'Salvar equipamento').tap();
  await expect(equipamento).toBeHidden();
  await screen.getByRole('button', 'Nova medição').tap();
  const leitura = screen.getByRole('dialog', 'Registrar medição');
  await leitura.getByRole('combobox', 'Equipamento').selectOption(`${nome} · 0 a 5 °C · Cozinha local de teste`);
  await leitura.getByRole('spinbutton', 'Temperatura (°C)').fill('9');
  await leitura.getByRole('button', 'Salvar medição').tap();
  await expect(leitura).toBeHidden();
  return screen.getByRole('row').filter({ hasText: nome }).first();
}

/** Abre o diálogo pelo cartão do equipamento em "Equipamentos da unidade". */
async function abrirManutencao(app: any, screen: any, nome: string) {
  await app.open(`/portal/?r=${Date.now()}#temperatures`);
  const cartao = screen.getByRole('article').filter({ has: screen.getByRole('heading', nome) }).first();
  await cartao.scrollIntoView();
  await cartao.getByRole('button', 'Manutenção e calibração').tap();
  const dialogo = screen.getByRole('dialog', nome);
  await expect(dialogo).toBeVisible();
  return dialogo;
}

/** Na página com a sessão rt: cadastra uma pessoa da cozinha com temperaturas na unidade local. */
async function equipeNova(browser: any, nome: string): Promise<{ email: string; senha: string }> {
  const nova = await browser.evaluate(async ([n, senha]: string[]) => {
    const r = await fetch('/v1/portal/snapshot', { credentials: 'include' });
    const unidade = ((await r.json()).dados?.units ?? []).find((u: any) => String(u.name).startsWith('Cozinha local de teste'));
    const email = `${n.toLowerCase().replace(/[^a-z0-9]+/g, '.')}@example.invalid`;
    await (window as any).SaniflowPortalApi.createMember({ operacaoId: crypto.randomUUID(), nome: n, email, senha, perfil: 'equipeCozinha',
      unidades: [{ unidadeId: unidade.id, modulos: ['temperaturas'] }] });
    return { email, senha };
  }, [nome, SENHA]);
  await lembrarDeDesativar(browser, nova.email);
  await liberarSenhaProvisoria(nova.email, nova.senha);
  return nova;
}

// Quem o teste cadastrou sai da equipe ao fim (vaga do plano compartilhada pela suíte).
afterEach(desativarEquipeTemporaria);

/** Troca os cookies DESTE navegador pela conta da cozinha, sem encerrar a sessão rt no servidor. */
async function virarCozinha(browser: any, email: string, senha: string) {
  const status = await browser.evaluate(async ([e, s]: string[]) => (await fetch('/v1/web/acesso/entrar', {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ email: e, senha: s }) })).status, [email, senha]);
  expect(status, 'entrada da conta da cozinha').toBe(200);
}

describe('manutenção e calibração: gestão', { tags: ['portal', 'temperaturas', 'manutencao'], session: 'rt' }, () => {
  test('da leitura fora da faixa sai um chamado urgente ligado a ela; vai às pendências e a gestão resolve', async ({ app, screen, browser }) => {
    const nome = `Câmara manut ${unico()}`;
    const linha = await equipamentoComLeituraFora(app, screen, browser, nome);
    await linha.getByRole('button', 'Abrir chamado').tap();
    const dialogo = screen.getByRole('dialog', nome);
    const form = dialogo.getByRole('form', 'Abrir chamado');
    await expect(form.getByRole('combobox', 'Leitura fora da faixa (opcional)')).not.toHaveValue('');
    await form.getByRole('textbox', 'O que está acontecendo?').fill('A porta não veda e a temperatura sobe à tarde');
    await form.getByRole('combobox', 'Urgência').selectOption('Alta');
    await form.getByRole('button', 'Abrir chamado').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Chamado urgente aberto' }).first()).toBeVisible();
    const chamado = dialogo.getByRole('article').filter({ hasText: 'A porta não veda' });
    await expect(chamado.getByText('Urgência alta', { exact: true })).toBeVisible();
    await expect(chamado.getByText(/^Leitura fora da faixa: 9,0 °C/)).toBeVisible();
    await expect(chamado.getByText(/^Aberto por .+ em \d{2}\/\d{2}\/\d{4}/)).toBeVisible();
    await dialogo.getByRole('button', 'Fechar').tap();

    // Pendências da gestão no painel, com atalho para o equipamento.
    await app.open(`/portal/?r=${Date.now()}#dashboard`);
    const pendencia = screen.getByRole('row').filter({ hasText: `${nome}: chamado urgente` });
    await expect(pendencia).toBeVisible();
    await pendencia.getByRole('button', /Abrir manutenção/).tap();
    const deNovo = screen.getByRole('dialog', nome);
    const item = deNovo.getByRole('article').filter({ hasText: 'A porta não veda' });
    await item.getByRole('button', 'Iniciar atendimento').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Atendimento iniciado.' }).first()).toBeVisible();
    await expect(item.getByText('Em atendimento', { exact: true })).toBeVisible();
    await item.getByRole('button', 'Resolver').tap();
    const resolver = item.getByRole('form', 'Resolver chamado');
    await resolver.getByRole('button', 'Marcar como resolvido').tap();
    await expect(resolver.getByRole('alert').filter({ hasText: 'Conte o que foi feito para resolver (pelo menos 10 caracteres).' })).toBeVisible();
    await resolver.getByRole('textbox', 'O que foi feito?').fill('Técnico trocou a borracha da porta; câmara em 3 °C');
    await resolver.getByRole('button', 'Marcar como resolvido').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Chamado resolvido.' }).first()).toBeVisible();
    await expect(item.getByText('Resolvido', { exact: true })).toBeVisible();
    await expect(item.getByText(/^Resolução:/)).toContainText('Técnico trocou a borracha da porta');
  });

  test('plano preventivo atrasado fica em dia com a realização; calibração fora da tolerância avisa', async ({ app, screen, browser }) => {
    const nome = `Freezer manut ${unico()}`;
    await equipamentoComLeituraFora(app, screen, browser, nome);
    const dialogo = await abrirManutencao(app, screen, nome);
    await dialogo.getByRole('tab', /Plano preventivo/).tap();
    await dialogo.getByRole('button', 'Novo plano').tap();
    const plano = dialogo.getByRole('form', 'Novo plano');
    await plano.getByRole('textbox', 'O que fazer').fill('Limpeza do condensador');
    await plano.getByRole('combobox', 'De quanto em quanto tempo').selectOption('Mensal');
    await plano.getByRole('textbox', 'Primeira realização').fill('2026-01-05');
    await plano.getByRole('button', 'Salvar plano').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Plano preventivo cadastrado.' }).first()).toBeVisible();
    const cartao = dialogo.getByRole('article').filter({ hasText: 'Limpeza do condensador' });
    await expect(cartao.getByText('Venceu em 05/01/2026', { exact: true })).toBeVisible();
    await expect(cartao.getByText(/ainda sem realização/)).toBeVisible();
    await cartao.getByRole('button', 'Registrar realização').tap();
    await cartao.getByRole('form', 'Registrar realização').getByRole('button', 'Registrar realização').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Realização registrada.' }).first()).toBeVisible();
    await expect(cartao.getByText(/^Em dia até \d{2}\/\d{2}\/\d{4}$/)).toBeVisible();
    await expect(cartao.getByRole('list', 'Últimas realizações')).toBeVisible();

    await dialogo.getByRole('tab', /Calibrações/).tap();
    await dialogo.getByRole('button', 'Registrar calibração').tap();
    const cal = dialogo.getByRole('form', 'Registrar calibração');
    await cal.getByRole('textbox', 'Padrão de referência').fill('Termômetro padrão RBC, certificado 4471');
    await cal.getByRole('textbox', 'Desvio medido (°C)').fill('1,5');
    await cal.getByRole('button', 'Registrar calibração').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Calibração registrada: fora da tolerância.' }).first()).toBeVisible();
    const registro = dialogo.getByRole('article').filter({ hasText: 'Termômetro padrão RBC' });
    await expect(registro.getByText('Fora da tolerância', { exact: true })).toBeVisible();
    await expect(registro.getByText(/^Termômetro fora da tolerância: ajuste ou troque/)).toBeVisible();
    await expect(registro.getByText(/^Desvio de 1,5 °C para tolerância de ±1,0 °C/)).toBeVisible();
  });

  test('o Jev vê a calibração reprovada com o aviso para trocar o termômetro', { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, screen, agent, browser }) => {
    const nome = `Balcão manut ${unico()}`;
    await equipamentoComLeituraFora(app, screen, browser, nome);
    await browser.evaluate(async (n: string) => {
      const r = await fetch('/v1/portal/snapshot', { credentials: 'include' });
      const eq = ((await r.json()).dados?.equipment ?? []).find((e: any) => e.name === n);
      const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
      await (window as any).SaniflowPortalApi.saveMaintenance('calibracoes', crypto.randomUUID(), 0, { equipamentoId: eq.id, calibradoEm: hoje,
        instrumento: 'Espeto TP-101', padraoDeReferencia: 'Padrão RBC 4471', desvioC: 2, toleranciaC: 1, validadeMeses: 12 });
    }, nome);
    const dialogo = await abrirManutencao(app, screen, nome);
    await dialogo.getByRole('tab', /Calibrações/).tap();
    await expect(dialogo.getByText('Fora da tolerância', { exact: true })).toBeVisible();
    await agent.assert(`a janela de manutenção do equipamento "${nome}" está na aba "Calibrações" e mostra um registro marcado "Fora da tolerância", com o aviso em vermelho "Termômetro fora da tolerância: ajuste ou troque o instrumento e registre uma nova calibração."`, { vision: 'only' });
  });
});

// A cozinha entra só neste navegador (cookies trocados); nada entra como rt pelo formulário.
describe('manutenção e calibração: equipe da cozinha', { tags: ['portal', 'temperaturas', 'manutencao'], session: 'rt' }, () => {
  test('a equipe abre chamado, mas não muda situação, plano nem calibração', async ({ app, screen, browser }) => {
    const id = unico(), nome = `Geladeira manut ${id}`, pessoa = `Ivo Manut ${id}`;
    await equipamentoComLeituraFora(app, screen, browser, nome);
    const cozinha = await equipeNova(browser, pessoa);
    await virarCozinha(browser, cozinha.email, cozinha.senha);
    const dialogo = await abrirManutencao(app, screen, nome);
    await dialogo.getByRole('button', 'Abrir chamado').tap();
    const form = dialogo.getByRole('form', 'Abrir chamado');
    await form.getByRole('textbox', 'O que está acontecendo?').fill('Gelo acumulado no fundo da geladeira');
    await form.getByRole('button', 'Abrir chamado').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Chamado aberto. A gestão acompanha por aqui.' }).first()).toBeVisible();
    const chamado = dialogo.getByRole('article').filter({ hasText: 'Gelo acumulado' });
    await expect(chamado.getByText(`Aberto por ${pessoa}`, { exact: false })).toBeVisible();
    await expect(chamado.getByRole('button', 'Iniciar atendimento')).toHaveCount(0);
    await expect(chamado.getByRole('button', 'Resolver')).toHaveCount(0);
    await dialogo.getByRole('tab', /Plano preventivo/).tap();
    await expect(dialogo.getByText('A gestão cadastra o plano preventivo deste equipamento.')).toBeVisible();
    await expect(dialogo.getByRole('button', 'Novo plano')).toHaveCount(0);
    await dialogo.getByRole('tab', /Calibrações/).tap();
    await expect(dialogo.getByRole('button', 'Registrar calibração')).toHaveCount(0);
  });
});
