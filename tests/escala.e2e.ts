import { afterEach, describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { desativarEquipeTemporaria, lembrarDeDesativar } from './apoio/equipe-temporaria.ts';

// Escala de turnos e presença (docs/plano-ondas-1-4.md, item 13): a gestão
// monta a semana da unidade; a pessoa escalada confirma "Estou no turno" no
// dia e na janela do turno. Não é registro de ponto, e a tela diz isso.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
// Desktop e celular rodam no mesmo servidor e o arquivo é lido a cada teste:
// cada teste cria a própria pessoa e o próprio turno.
const unico = () => Math.random().toString(36).slice(2, 7).toUpperCase();
const SENHA = 'Equipe-Turno!123';
const agoraSp = () => {
  const d = new Date();
  const dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
  const hora = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hourCycle: 'h23' }).format(d));
  return { dia, hora, diaMes: `${dia.slice(8, 10)}/${dia.slice(5, 7)}`, turno: hora < 12 ? 'MANHA' : hora < 18 ? 'TARDE' : 'NOITE', rotulo: hora < 12 ? 'manhã' : hora < 18 ? 'tarde' : 'noite' };
};

/** Cadastra, com a sessão de gestão aberta, uma pessoa da equipe com acesso à unidade local. */
async function equipeNova(browser: any, nome: string): Promise<{ email: string; senha: string; unidadeId: string; unidadeNome: string }> {
  const nova = await browser.evaluate(async ([n, senha]: string[]) => {
    const r = await fetch('/v1/portal/snapshot', { credentials: 'include' });
    const unidade = ((await r.json()).dados?.units ?? []).find((u: any) => String(u.name).startsWith('Cozinha local de teste'));
    const email = `${n.toLowerCase().replace(/[^a-z0-9]+/g, '.')}@example.invalid`;
    await (window as any).SaniflowPortalApi.createMember({ operacaoId: crypto.randomUUID(), nome: n, email, senha, perfil: 'equipeCozinha',
      unidades: [{ unidadeId: unidade.id, modulos: ['temperaturas'] }] });
    return { email, senha, unidadeId: unidade.id, unidadeNome: unidade.name };
  }, [nome, SENHA]);
  await lembrarDeDesativar(browser, nova.email);
  return nova;
}

// Quem o teste cadastrou sai da equipe ao fim (vaga do plano compartilhada pela suíte).
afterEach(desativarEquipeTemporaria);

/** Escala a pessoa hoje, no turno aberto agora, pela API do portal. */
async function escalarHoje(browser: any, unidadeId: string, nome: string, turno: string, dia: string, funcao = 'Cozinheira') {
  return browser.evaluate(async ([u, n, t, d, f]: string[]) => {
    const api = (window as any).SaniflowPortalApi;
    const semana = await api.loadShiftWeek(u, d);
    const pessoa = semana.pessoas.find((p: any) => p.nome === n);
    const id = crypto.randomUUID();
    await api.saveShift(id, 0, { unidadeId: u, pessoaId: pessoa.id, data: d, turno: t, funcao: f });
    return id;
  }, [unidadeId, nome, turno, dia, funcao]) as Promise<string>;
}

// Servidor local: o portal e a API respondem pela mesma origem (proxy em 4173).
const BASE = 'http://localhost:4173';

/** Na página aberta com a sessão rt: troca os cookies DESTE navegador pela conta da cozinha (sem encerrar a sessão rt no servidor). */
async function virarCozinha(browser: any, email: string, senha: string) {
  const status = await browser.evaluate(async ([e, s]: string[]) => (await fetch('/v1/web/acesso/entrar', {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ email: e, senha: s }) })).status, [email, senha]);
  expect(status, 'entrada da conta da cozinha').toBe(200);
}

/** Sessão web da conta da cozinha aberta direto do Node, para agir sem mexer no navegador da gestão. */
async function sessaoNoNode(email: string, senha: string) {
  const r = await fetch(`${BASE}/v1/web/acesso/entrar`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', origin: BASE }, body: JSON.stringify({ email, senha }) });
  expect(r.status, 'entrada da conta da cozinha pelo Node').toBe(200);
  const cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const csrf = (await r.json()).csrfToken as string;
  return (caminho: string, corpo: unknown) => fetch(`${BASE}${caminho}`, { method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', origin: BASE, cookie, 'x-csrf-token': csrf }, body: JSON.stringify(corpo) });
}

describe('escala de turnos: gestão', { tags: ['portal', 'escala'], session: 'rt' }, () => {
  test('a gestão escala uma pessoa na semana e a escala volta igual do servidor', async ({ app, screen, browser }) => {
    const pessoa = `Bruna Turno ${unico()}`, agora = agoraSp();
    await app.open('/portal/#escala');
    await expect(screen.getByRole('heading', 'Escala de turnos')).toBeVisible();
    const { unidadeNome } = await equipeNova(browser, pessoa);
    await app.open(`/portal/?r=${Date.now()}#escala`);
    await screen.getByRole('combobox', 'Unidade').selectOption(unidadeNome);
    await expect(screen.getByRole('table')).toBeVisible();
    await expect(screen.getByRole('rowheader', 'Manhã')).toBeVisible();
    await screen.getByRole('button', { name: new RegExp(`^Escalar alguém na manhã de .*, ${agora.diaMes}$`) }).tap();
    const dialogo = screen.getByRole('dialog', 'Escalar no turno');
    await dialogo.getByRole('combobox', 'Pessoa').selectOption(pessoa);
    await dialogo.getByRole('textbox', 'Função (opcional)').fill('Cozinheira');
    await dialogo.getByRole('button', 'Salvar').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Pessoa escalada' }).first()).toBeVisible();

    await app.open(`/portal/?r=${Date.now()}#escala`);
    await screen.getByRole('combobox', 'Unidade').selectOption(unidadeNome);
    const turno = screen.getByRole('button', { name: new RegExp(`^${pessoa}, Manhã de ${agora.diaMes}, Cozinheira\\.`) });
    await expect(turno).toBeVisible();
    await expect(screen.getByText(/A presença no turno não é registro de ponto/)).toBeVisible();
  });

  test('escalar a mesma pessoa duas vezes no mesmo turno é explicado', async ({ app, screen, browser }) => {
    const pessoa = `Caio Turno ${unico()}`, agora = agoraSp();
    await app.open('/portal/#escala');
    await expect(screen.getByRole('heading', 'Escala de turnos')).toBeVisible();
    const { unidadeId, unidadeNome } = await equipeNova(browser, pessoa);
    await escalarHoje(browser, unidadeId, pessoa, 'NOITE', agora.dia);
    await app.open(`/portal/?r=${Date.now()}#escala`);
    await screen.getByRole('combobox', 'Unidade').selectOption(unidadeNome);
    await screen.getByRole('button', { name: new RegExp(`^Escalar alguém na noite de .*, ${agora.diaMes}$`) }).tap();
    const dialogo = screen.getByRole('dialog', 'Escalar no turno');
    await dialogo.getByRole('combobox', 'Pessoa').selectOption(pessoa);
    await dialogo.getByRole('button', 'Salvar').tap();
    await expect(dialogo.getByRole('alert').filter({ hasText: 'Esta pessoa já está escalada neste dia e turno.' })).toBeVisible();
    await dialogo.getByRole('button', 'Cancelar').tap();
  });

  test('o Jev vê a grade da semana com a pessoa escalada', { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, screen, agent, browser }) => {
    const pessoa = `Denise Turno ${unico()}`, agora = agoraSp();
    await app.open('/portal/#escala');
    await expect(screen.getByRole('heading', 'Escala de turnos')).toBeVisible();
    const { unidadeId, unidadeNome } = await equipeNova(browser, pessoa);
    await escalarHoje(browser, unidadeId, pessoa, 'MANHA', agora.dia, 'Auxiliar de cozinha');
    await app.open(`/portal/?r=${Date.now()}#escala`);
    await screen.getByRole('combobox', 'Unidade').selectOption(unidadeNome);
    const turno = screen.getByRole('button', { name: new RegExp(`^${pessoa}, Manhã de ${agora.diaMes}`) });
    await expect(turno).toBeVisible();
    await turno.scrollIntoView();
    await agent.assert(`há uma tabela da semana com as linhas "Manhã", "Tarde" e "Noite" e uma coluna para cada dia; na linha "Manhã", na coluna de ${agora.diaMes}, aparece "${pessoa}" com a função "Auxiliar de cozinha"`, { vision: 'only' });
  });
});

// A pessoa escalada confirma com a própria conta. Nada entra como rt pelo
// formulário nem encerra a sessão rt: a gestão age pela sessão salva e a cozinha
// entra só neste navegador (cookies trocados) ou pelo Node.
describe('escala de turnos: equipe da cozinha', { tags: ['portal', 'escala'], session: 'rt' }, () => {
  test('a pessoa vê "Minha escala" e toca "Estou no turno"', async ({ app, screen, browser }) => {
    const pessoa = `Ana Turno ${unico()}`, agora = agoraSp();
    await app.open('/portal/#escala');
    await expect(screen.getByRole('heading', 'Escala de turnos')).toBeVisible();
    const cozinha = await equipeNova(browser, pessoa);
    await escalarHoje(browser, cozinha.unidadeId, pessoa, agora.turno, agora.dia);

    await virarCozinha(browser, cozinha.email, cozinha.senha);
    await app.open(`/portal/?r=${Date.now()}#escala`);
    await expect(screen.getByRole('heading', 'Minha escala')).toBeVisible();
    await expect(screen.getByText(/não é registro de ponto/).first()).toBeVisible();
    const hoje = screen.getByRole('listitem').filter({ hasText: `Hoje, ${agora.diaMes}` });
    await hoje.getByRole('button', 'Estou no turno').tap();
    await expect(screen.getByRole('status').filter({ hasText: /Presença confirmada às \d{2}:\d{2}/ }).first()).toBeVisible();
    await app.open(`/portal/?r=${Date.now()}#escala`);
    const depois = screen.getByRole('listitem').filter({ hasText: `Hoje, ${agora.diaMes}` });
    await expect(depois.getByText(/^Presente desde \d{2}:\d{2}$/)).toBeVisible();
    await expect(depois.getByRole('button', 'Estou no turno')).toHaveCount(0);
  });

  test('depois que a pessoa confirma, a gestão vê "Presente desde" na grade', async ({ app, screen, browser }) => {
    const pessoa = `Elisa Turno ${unico()}`, agora = agoraSp();
    await app.open('/portal/#escala');
    await expect(screen.getByRole('heading', 'Escala de turnos')).toBeVisible();
    const cozinha = await equipeNova(browser, pessoa);
    const turno = await escalarHoje(browser, cozinha.unidadeId, pessoa, agora.turno, agora.dia);
    const postar = await sessaoNoNode(cozinha.email, cozinha.senha);
    const presenca = await postar('/v1/portal/escala/presenca', { id: turno });
    expect(presenca.status, await presenca.clone().text()).toBe(200);

    await app.open(`/portal/?r=${Date.now()}#escala`);
    await screen.getByRole('combobox', 'Unidade').selectOption(cozinha.unidadeNome);
    await expect(screen.getByRole('button', { name: new RegExp(`^${pessoa}, .* de ${agora.diaMes}.*Presente desde \\d{2}:\\d{2}`) })).toBeVisible();
  });
});
