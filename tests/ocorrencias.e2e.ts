import { afterEach, describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { desativarEquipeTemporaria, lembrarDeDesativar } from './apoio/equipe-temporaria.ts';
import { liberarSenhaProvisoria } from './apoio/troca-de-senha.ts';

// Ocorrências e reclamações (G8, docs/varredura-concorrentes-2026-10-28.md).
// A equipe da cozinha registra (no app ou no portal); a gestão vê nas pendências,
// investiga e encerra com a conclusão. O servidor decide (só a gestão muda a
// situação, encerrar exige conclusão); a tela avisa antes com as mesmas frases.
//
// Nada entra como rt pelo formulário de login (limite de tentativas): a gestão
// age pela sessão salva, e a cozinha entra só neste navegador (cookies trocados
// na página) ou pelo Node.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
// Desktop e celular rodam no mesmo servidor: cada teste cria os próprios nomes.
const unico = () => Math.random().toString(36).slice(2, 7).toUpperCase();
const SENHA = 'Equipe-Ocorr!123';
const UNIDADE = 'Cozinha local de teste';
const BASE = 'http://localhost:4173';

/** Com a sessão de gestão aberta na página: id da unidade local e uma pessoa nova da equipe com acesso a ela. */
async function equipeNova(browser: any, nome: string): Promise<{ email: string; senha: string; unidadeId: string }> {
  const nova = await browser.evaluate(async ([n, senha, unidadeNome]: string[]) => {
    const r = await fetch('/v1/portal/snapshot', { credentials: 'include' });
    const unidade = ((await r.json()).dados?.units ?? []).find((u: any) => String(u.name).startsWith(unidadeNome));
    const email = `${n.toLowerCase().replace(/[^a-z0-9]+/g, '.')}@example.invalid`;
    // Só temperaturas: ocorrência não pede módulo na liberação de acesso.
    await (window as any).SaniflowPortalApi.createMember({ operacaoId: crypto.randomUUID(), nome: n, email, senha, perfil: 'equipeCozinha',
      unidades: [{ unidadeId: unidade.id, modulos: ['temperaturas'] }] });
    return { email, senha, unidadeId: unidade.id };
  }, [nome, SENHA, UNIDADE]);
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

/** A cozinha registra pelo Node (como o app faria ao sincronizar), sem mexer no navegador da gestão. */
async function cozinhaRegistra(email: string, senha: string, unidadeId: string, categoria: string, descricao: string) {
  const entrada = await fetch(`${BASE}/v1/web/acesso/entrar`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', origin: BASE }, body: JSON.stringify({ email, senha }) });
  expect(entrada.status, 'entrada da conta da cozinha pelo Node').toBe(200);
  const cookie = entrada.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const csrf = (await entrada.json()).csrfToken as string;
  const id = crypto.randomUUID(), agora = Date.now();
  const corpo = { id, unidadeId, categoria, descricao, ocorridoEmMillis: agora - 30 * 60_000, registradoEmMillis: agora, situacao: 'ABERTA', lotesIds: [] };
  const r = await fetch(`${BASE}/v1/portal/alteracao`, { method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', origin: BASE, cookie, 'x-csrf-token': csrf },
    body: JSON.stringify({ id: crypto.randomUUID(), entidade: 'ocorrencia', registroId: id, tipo: 'criacao', corpo: JSON.stringify(corpo), criadaEmMillis: agora, versaoBase: 0 }) });
  const resposta = await r.json();
  expect(resposta.aceitos?.length, JSON.stringify(resposta)).toBe(1);
  return id;
}

describe('ocorrências: equipe da cozinha', { tags: ['portal', 'ocorrencias'], session: 'rt' }, () => {
  test('a equipe registra uma reclamação e vê a ocorrência aberta, sem os botões da gestão', async ({ app, screen, browser }) => {
    const id = unico(), descricao = `Cliente achou fio de cabelo na salada ${id}`;
    await app.open('/portal/#ocorrencias');
    await expect(screen.getByRole('heading', 'Ocorrências e reclamações')).toBeVisible();
    const cozinha = await equipeNova(browser, `Lia Ocorrencia ${id}`);

    await virarCozinha(browser, cozinha.email, cozinha.senha);
    await app.open(`/portal/?r=${Date.now()}#ocorrencias`);
    await expect(screen.getByRole('heading', 'Ocorrências e reclamações')).toBeVisible();
    await screen.getByRole('button', 'Registrar ocorrência').first().tap();
    const dialogo = screen.getByRole('dialog', 'Registrar ocorrência');
    await dialogo.getByRole('radio', { name: /^Corpo estranho/ }).check();
    await dialogo.getByRole('textbox', 'O que aconteceu').fill(descricao);
    await dialogo.getByRole('button', 'Registrar ocorrência').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Ocorrência registrada' }).first()).toBeVisible();

    // Recarregar mostra o que o servidor guardou, com a autoria da sessão.
    await app.open(`/portal/?r=${Date.now()}#ocorrencias`);
    const linha = screen.getByRole('row').filter({ hasText: descricao });
    await expect(linha).toBeVisible();
    await expect(linha.getByText('Aberta', { exact: true })).toBeVisible();
    await expect(linha.getByText(`Lia Ocorrencia ${id}`, { exact: true })).toBeVisible();
    await linha.getByRole('button', { name: /^Abrir a ocorrência Corpo estranho/ }).tap();
    const detalhe = screen.getByRole('region', 'Corpo estranho');
    await expect(detalhe.getByText(descricao, { exact: true })).toBeVisible();
    await expect(detalhe.getByText('A responsável técnica ou a nutricionista investiga e encerra esta ocorrência.')).toBeVisible();
    await expect(detalhe.getByRole('button', 'Iniciar investigação')).toHaveCount(0);
  });

  test('descrição curta é explicada sem perder o que foi digitado', async ({ app, screen }) => {
    await app.open('/portal/#ocorrencias');
    await expect(screen.getByRole('heading', 'Ocorrências e reclamações')).toBeVisible();
    await screen.getByRole('button', 'Registrar ocorrência').first().tap();
    const dialogo = screen.getByRole('dialog', 'Registrar ocorrência');
    await dialogo.getByRole('radio', { name: /^Falta de energia ou água/ }).check();
    await dialogo.getByRole('textbox', 'O que aconteceu').fill('Sem luz');
    await dialogo.getByRole('button', 'Registrar ocorrência').tap();
    await expect(dialogo.getByRole('alert').filter({ hasText: 'Descreva o que aconteceu com pelo menos 10 caracteres.' })).toBeVisible();
    await expect(dialogo.getByRole('textbox', 'O que aconteceu')).toHaveValue('Sem luz');
    await dialogo.getByRole('button', 'Cancelar').tap();
  });
});

describe('ocorrências: gestão', { tags: ['portal', 'ocorrencias'], session: 'rt' }, () => {
  test('a gestão vê a ocorrência nas pendências, investiga e só encerra com conclusão', async ({ app, screen, browser }) => {
    const id = unico(), descricao = `Dois clientes passaram mal depois do almoço ${id}`;
    await app.open('/portal/#ocorrencias');
    await expect(screen.getByRole('heading', 'Ocorrências e reclamações')).toBeVisible();
    const cozinha = await equipeNova(browser, `Rui Ocorrencia ${id}`);
    await cozinhaRegistra(cozinha.email, cozinha.senha, cozinha.unidadeId, 'SUSPEITA_DTA', descricao);

    // Painel do dia: a suspeita de DTA aberta entra nas pendências da gestão.
    await app.open(`/portal/?r=${Date.now()}#dashboard`);
    const pendencia = screen.getByRole('row').filter({ hasText: descricao.slice(0, 40) });
    await expect(pendencia).toBeVisible();
    await expect(pendencia.getByText('Pendente: investigar hoje', { exact: true })).toBeVisible();
    await pendencia.getByRole('button', { name: /Abrir ocorrência/ }).tap();

    const detalhe = screen.getByRole('region', 'Suspeita de DTA');
    await expect(detalhe.getByText(descricao, { exact: true })).toBeVisible();
    await detalhe.getByRole('button', 'Iniciar investigação').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Investigação iniciada.' }).first()).toBeVisible();
    const investigando = screen.getByRole('region', 'Suspeita de DTA');
    await expect(investigando.getByText('Em investigação', { exact: true }).first()).toBeVisible();

    await investigando.getByRole('button', 'Encerrar ocorrência').tap();
    const encerrar = screen.getByRole('dialog', 'Encerrar: Suspeita de DTA');
    await encerrar.getByRole('textbox', 'Conclusão da investigação').fill('curta');
    await encerrar.getByRole('button', 'Encerrar ocorrência').tap();
    await expect(encerrar.getByRole('alert').filter({ hasText: 'Escreva a conclusão da investigação, com pelo menos 10 caracteres, para encerrar.' })).toBeVisible();
    await encerrar.getByRole('textbox', 'Conclusão da investigação').fill('Maionese caseira fora de temperatura; lote descartado e equipe orientada.');
    await encerrar.getByRole('button', 'Encerrar ocorrência').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Ocorrência encerrada.' }).first()).toBeVisible();

    const encerrada = screen.getByRole('region', 'Suspeita de DTA');
    await expect(encerrada.getByText(/Maionese caseira fora de temperatura; lote descartado e equipe orientada\./)).toBeVisible();
    await expect(encerrada.getByText('Investigação iniciada', { exact: true })).toBeVisible();
    await expect(encerrada.getByText('Ocorrência encerrada', { exact: true })).toBeVisible();
    await expect(encerrada.getByRole('button', 'Encerrar ocorrência')).toHaveCount(0);
    await expect(encerrada.getByRole('button', 'Salvar nota')).toHaveCount(0);
  });

  test('filtro por categoria e situação mostra só o que foi pedido', async ({ app, screen, browser }) => {
    const id = unico(), energia = `Queda de energia na câmara ${id}`, reclamacao = `Cliente reclamou do arroz frio ${id}`;
    await app.open('/portal/#ocorrencias');
    await expect(screen.getByRole('heading', 'Ocorrências e reclamações')).toBeVisible();
    const cozinha = await equipeNova(browser, `Gil Ocorrencia ${id}`);
    await cozinhaRegistra(cozinha.email, cozinha.senha, cozinha.unidadeId, 'FALTA_ENERGIA_AGUA', energia);
    await cozinhaRegistra(cozinha.email, cozinha.senha, cozinha.unidadeId, 'RECLAMACAO_CLIENTE', reclamacao);
    await app.open(`/portal/?r=${Date.now()}#ocorrencias`);
    await expect(screen.getByRole('row').filter({ hasText: energia })).toBeVisible();
    await screen.getByRole('combobox', { name: /^Categoria/ }).selectOption({ label: 'Reclamação de cliente' });
    await expect(screen.getByRole('row').filter({ hasText: reclamacao })).toBeVisible();
    await expect(screen.getByRole('row').filter({ hasText: energia })).toHaveCount(0);
    await screen.getByRole('combobox', { name: /^Situação/ }).selectOption({ label: 'Encerrada' });
    await expect(screen.getByRole('row').filter({ hasText: reclamacao })).toHaveCount(0);
  });

  test('o Jev vê a suspeita de DTA aberta, marcada como grave, com o botão para investigar', { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, screen, agent, browser }) => {
    const id = unico(), descricao = `Três clientes com mal-estar depois do jantar ${id}`;
    await app.open('/portal/#ocorrencias');
    await expect(screen.getByRole('heading', 'Ocorrências e reclamações')).toBeVisible();
    const cozinha = await equipeNova(browser, `Ana Ocorrencia ${id}`);
    await cozinhaRegistra(cozinha.email, cozinha.senha, cozinha.unidadeId, 'SUSPEITA_DTA', descricao);
    await app.open(`/portal/?r=${Date.now()}#ocorrencias`);
    const linha = screen.getByRole('row').filter({ hasText: descricao });
    await expect(linha).toBeVisible();
    await linha.getByRole('button', { name: /^Abrir a ocorrência Suspeita de DTA/ }).tap();
    const detalhe = screen.getByRole('region', 'Suspeita de DTA');
    await expect(detalhe.getByText(descricao, { exact: true })).toBeVisible();
    await detalhe.scrollIntoView();
    await agent.assert(`há um painel com o título "Suspeita de DTA", os selos "Aberta" e "Grave", o texto "${descricao}" e um botão "Iniciar investigação"`, { vision: 'only' });
  });
});
