import { afterEach, describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { desativarEquipeTemporaria, lembrarDeDesativar } from './apoio/equipe-temporaria.ts';
import { liberarSenhaProvisoria } from './apoio/troca-de-senha.ts';

// G7 (check-in e check-out da visita com localização) e G18 (rotinas da equipe
// com cobrança), docs/varredura-concorrentes-2026-10-28.md.
// A gestão programa a rotina em Rotinas e check-ins; a equipe da cozinha só lê.
// O detalhe da visita mostra o check-in com a precisão e o link do mapa.
// A pendência por horário vencido depende do relógio (a rotina só cobra a
// partir do dia seguinte à criação): fica coberta por api/test/rotinas.test.js
// e pelo teste no Postgres real.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
// Desktop e celular rodam no mesmo servidor: cada teste cria os próprios nomes.
const unico = () => Math.random().toString(36).slice(2, 7).toUpperCase();
const SENHA = 'Equipe-Rotina!123';

// Quem o teste cadastrou sai da equipe ao fim (vaga do plano compartilhada pela suíte).
afterEach(desativarEquipeTemporaria);

/** Modelo de visita publicado, criado pela API do portal na página da gestão; devolve o id. */
async function modeloPublicado(browser: any, nome: string): Promise<string> {
  return browser.evaluate(async (n: string) => {
    const id = crypto.randomUUID();
    const corpo = { id, nome: n, segmento: 'RESTAURANTE', versao: 1, substituiVersao: null, origemId: null, situacao: 'publicado', doSistema: false,
      itens: [{ id: crypto.randomUUID(), ordem: 1, bloco: 'Abertura', titulo: 'Bancadas higienizadas', texto: 'Bancadas limpas e sanitizadas antes do preparo.' }] };
    const r = await (window as any).SaniflowPortalApi.saveChange({ id: crypto.randomUUID(), entidade: 'ROTEIRO', registroId: id, tipo: 'CRIACAO',
      corpo: JSON.stringify(corpo), criadaEmMillis: Date.now(), versaoBase: 0 });
    if (r?.recusados?.length) throw new Error(JSON.stringify(r.recusados));
    return id;
  }, nome);
}

/** Unidade local de teste, vista pela sessão aberta na página. */
async function unidadeLocal(browser: any): Promise<string> {
  return browser.evaluate(async () => {
    const r = await fetch('/v1/portal/snapshot', { credentials: 'include' });
    return ((await r.json()).dados?.units ?? []).find((u: any) => String(u.name).startsWith('Cozinha local de teste')).id;
  });
}

/** Programa uma rotina pela API do portal (versão 0). */
async function programar(browser: any, dados: Record<string, unknown>) {
  return browser.evaluate(async (d: Record<string, unknown>) => (window as any).SaniflowPortalApi.saveRoutine(crypto.randomUUID(), 0, d), dados);
}

/** Na página aberta com a sessão rt: troca os cookies DESTE navegador pela conta da cozinha (sem encerrar a sessão rt no servidor). */
async function virarCozinha(browser: any, email: string, senha: string) {
  const status = await browser.evaluate(async ([e, s]: string[]) => (await fetch('/v1/web/acesso/entrar', {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ email: e, senha: s }) })).status, [email, senha]);
  expect(status, 'entrada da conta da cozinha').toBe(200);
}

describe('rotinas da equipe: gestão', { tags: ['portal', 'rotinas'], session: 'rt' }, () => {
  test('a gestão programa uma rotina com modelo publicado e ela aparece na lista', async ({ app, screen, browser }) => {
    const id = unico(), modelo = `Checklist de abertura ${id}`, nome = `Rotina de abertura ${id}`;
    await app.open('/portal/#routines');
    await expect(screen.getByRole('heading', 'Rotinas e check-ins')).toBeVisible();
    await modeloPublicado(browser, modelo);
    await app.open(`/portal/?r=${Date.now()}#routines`);
    const cartao = screen.getByRole('region', 'Rotinas da equipe');
    await expect(cartao.getByRole('heading', 'Rotinas da equipe')).toBeVisible();
    await cartao.getByRole('button', 'Programar rotina').tap();
    const dialogo = screen.getByRole('dialog', 'Programar rotina');
    await dialogo.getByRole('textbox', 'Nome da rotina').fill(nome);
    await dialogo.getByRole('combobox', 'Modelo de visita').selectOption({ label: `${modelo} · v. 1` });
    await dialogo.getByRole('spinbutton', 'Tolerância (minutos)').fill('45');
    await dialogo.getByRole('button', 'Programar rotina').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Rotina programada' }).first()).toBeVisible();

    // Recarregar mostra o que o servidor guardou.
    await app.open(`/portal/?r=${Date.now()}#routines`);
    const linha = screen.getByRole('region', 'Rotinas da equipe').getByRole('row').filter({ hasText: nome });
    await expect(linha).toBeVisible();
    await expect(linha).toContainText('Tolerância de 45 min');
    await expect(linha).toContainText(modelo);
    await expect(linha).toContainText('Manhã 07:00');
    await expect(linha).toContainText('Todos os dias');
    await expect(linha.getByRole('button', `Editar ${nome}`)).toBeVisible();
  });

  test('sem turno marcado, o formulário explica e não grava', async ({ app, screen, browser }) => {
    const id = unico();
    await app.open('/portal/#routines');
    await expect(screen.getByRole('heading', 'Rotinas e check-ins')).toBeVisible();
    await modeloPublicado(browser, `Checklist de limpeza ${id}`);
    await app.open(`/portal/?r=${Date.now()}#routines`);
    await screen.getByRole('region', 'Rotinas da equipe').getByRole('button', 'Programar rotina').tap();
    const dialogo = screen.getByRole('dialog', 'Programar rotina');
    await dialogo.getByRole('textbox', 'Nome da rotina').fill(`Rotina de limpeza ${id}`);
    await dialogo.getByRole('checkbox', 'Manhã').uncheck();
    await dialogo.getByRole('button', 'Programar rotina').tap();
    await expect(dialogo.getByRole('alert').filter({ hasText: 'Escolha ao menos um turno.' })).toBeVisible();
    await expect(dialogo.getByRole('textbox', 'Nome da rotina')).toHaveValue(`Rotina de limpeza ${id}`);
    await dialogo.getByRole('button', 'Cancelar').tap();
  });

  test('o detalhe da visita mostra o check-in com a precisão e o link do mapa', async ({ app, screen, browser }) => {
    const nome = `Visita com check-in ${unico()}`;
    await app.open('/portal/#routines');
    await expect(screen.getByRole('heading', 'Rotinas e check-ins')).toBeVisible();
    await browser.evaluate(async (n: string) => {
      const api = (window as any).SaniflowPortalApi, conta = await api.restoreSession();
      const unidade = ((await (await fetch('/v1/portal/snapshot', { credentials: 'include' })).json()).dados?.units ?? [])
        .find((u: any) => String(u.name).startsWith('Cozinha local de teste')).id;
      const id = crypto.randomUUID(), inicio = Date.now() - 60_000;
      const corpo = { id, unidadeId: unidade, roteiroId: 'roteiro-rdc216', nomeDoRoteiro: n, donoId: conta.id, iniciadaEmMillis: inicio, situacao: 'EM_ANDAMENTO',
        checkInLatitude: -23.55052, checkInLongitude: -46.63331, checkInPrecisaoM: 15, checkInEmMillis: inicio + 2000 };
      const r = await api.saveChange({ id: crypto.randomUUID(), entidade: 'visita', registroId: id, tipo: 'criacao', corpo: JSON.stringify(corpo), criadaEmMillis: Date.now(), versaoBase: 0 });
      if (r?.recusados?.length) throw new Error(JSON.stringify(r.recusados));
    }, nome);
    await app.open(`/portal/?r=${Date.now()}#routines`);
    const linha = screen.getByRole('row').filter({ hasText: nome });
    await linha.getByRole('button', /Abrir visita|Ver respostas/).tap();
    const dialogo = screen.getByRole('dialog', nome);
    await expect(dialogo.getByText(/^Check-in \d{2}:\d{2} · ±15 m/).first()).toBeVisible();
    const mapa = dialogo.getByRole('link', /Ver no mapa/);
    await expect(mapa).toHaveAttribute('href', 'https://www.openstreetmap.org/?mlat=-23.55052&mlon=-46.63331#map=18/-23.55052/-46.63331');
    await expect(mapa).toHaveAttribute('target', '_blank');
    await expect(mapa).toHaveAttribute('rel', 'noopener noreferrer');
    // A visita recebe a primeira resposta, como numa visita de verdade: a suíte não
    // deixa uma visita aberta e vazia na lista que os demais testes leem.
    await dialogo.getByRole('button', 'Preencher ou corrigir item').tap();
    const resposta = screen.getByRole('dialog', 'Responder item do checklist');
    await resposta.getByRole('combobox', 'Resultado').selectOption('Conforme');
    await resposta.getByRole('button', 'Salvar resposta').tap();
    await expect(resposta).toBeHidden();
  });

  test('o Jev vê a rotina programada com o modelo, o horário e os dias', { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, screen, agent, browser }) => {
    const id = unico(), modelo = `Checklist de fechamento ${id}`, nome = `Rotina de fechamento ${id}`;
    await app.open('/portal/#routines');
    await expect(screen.getByRole('heading', 'Rotinas e check-ins')).toBeVisible();
    const roteiroId = await modeloPublicado(browser, modelo);
    await programar(browser, { unidadeId: await unidadeLocal(browser), roteiroId, nome, horarios: [{ turno: 'NOITE', inicio: '22:00' }], dias: [1, 2, 3, 4, 5], toleranciaMin: 30, ativa: true });
    await app.open(`/portal/?r=${Date.now()}#routines`);
    const linha = screen.getByRole('region', 'Rotinas da equipe').getByRole('row').filter({ hasText: nome });
    await expect(linha).toBeVisible();
    await linha.scrollIntoView();
    await agent.assert(`na tabela "Rotinas da equipe" há uma linha "${nome}" com "Tolerância de 30 min" logo abaixo do nome, o modelo "${modelo}" e, na coluna "QUANDO", "Noite 22:00" com "Seg a Sex" abaixo`, { vision: 'only' });
  });
});

// A equipe da cozinha lê as rotinas das unidades em que lê visitas, sem programar.
// Nada entra como rt pelo formulário nem encerra a sessão rt: a cozinha entra só
// neste navegador (cookies trocados).
describe('rotinas da equipe: equipe da cozinha', { tags: ['portal', 'rotinas'], session: 'rt' }, () => {
  test('a equipe com visitas vê a rotina e não tem como programar nem editar', async ({ app, screen, browser }) => {
    const id = unico(), modelo = `Checklist do almoço ${id}`, nome = `Conferência do almoço ${id}`, pessoa = `Rita Rotina ${id}`;
    await app.open('/portal/#routines');
    await expect(screen.getByRole('heading', 'Rotinas e check-ins')).toBeVisible();
    const unidade = await unidadeLocal(browser);
    const roteiroId = await modeloPublicado(browser, modelo);
    await programar(browser, { unidadeId: unidade, roteiroId, nome, horarios: [{ turno: 'MANHA', inicio: '11:00' }], dias: [1, 2, 3, 4, 5, 6, 7], toleranciaMin: 30, ativa: true });
    const email = `${pessoa.toLowerCase().replace(/[^a-z0-9]+/g, '.')}@example.invalid`;
    await browser.evaluate(async ([n, e, s, u]: string[]) => (window as any).SaniflowPortalApi.createMember({ operacaoId: crypto.randomUUID(), nome: n, email: e, senha: s,
      perfil: 'equipeCozinha', unidades: [{ unidadeId: u, modulos: ['visitas'] }] }), [pessoa, email, SENHA, unidade]);
    await lembrarDeDesativar(browser, email);
    await liberarSenhaProvisoria(email, SENHA);

    await virarCozinha(browser, email, SENHA);
    await app.open(`/portal/?r=${Date.now()}#routines`);
    const cartao = screen.getByRole('region', 'Rotinas da equipe');
    await expect(cartao.getByRole('row').filter({ hasText: nome })).toBeVisible();
    await expect(cartao.getByRole('button', 'Programar rotina')).toHaveCount(0);
    await expect(cartao.getByRole('button', `Editar ${nome}`)).toHaveCount(0);
  });
});
