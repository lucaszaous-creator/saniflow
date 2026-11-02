import { afterEach, describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { desativarEquipeTemporaria, lembrarDeDesativar } from './apoio/equipe-temporaria.ts';
import { liberarSenhaProvisoria } from './apoio/troca-de-senha.ts';
import { noServidor } from './apoio/estado.ts';

// Mural de avisos (docs/plano-ondas-1-4.md, item 11): a gestão publica um
// aviso e vê quem leu e quem falta; a equipe da cozinha confirma "Li e entendi".
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const comJev = { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY: o Jev confere a tela' } : {}) };
// Desktop e celular rodam no mesmo servidor e o arquivo é lido a cada teste:
// cada teste cria os próprios nomes e não depende de outro.
const unico = () => Math.random().toString(36).slice(2, 7).toUpperCase();
const SENHA = 'Equipe-Mural!123';

/** Cadastra, com a sessão de gestão aberta na página, uma pessoa da equipe com acesso à unidade local. */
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

/** Publica, pela API do portal na página da gestão, um aviso para todas as unidades; devolve o id (versão 1). */
async function publicar(browser: any, titulo: string, texto: string): Promise<string> {
  return browser.evaluate(async ([t, x]: string[]) => {
    const id = crypto.randomUUID();
    await (window as any).SaniflowPortalApi.saveNotice(id, 0, { titulo: t, texto: x, unidadeId: null, validoAte: null, importante: false });
    return id;
  }, [titulo, texto]);
}

describe('mural de avisos: gestão', { tags: ['portal', 'mural'], session: 'rt' }, () => {
  test('a gestão publica um aviso importante e vê quem ainda não leu', async ({ app, screen, browser }) => {
    const id = unico(), titulo = `Troca do óleo ${id}`, pessoa = `Bruna Mural ${id}`;
    await app.open('/portal/#mural');
    await expect(screen.getByRole('heading', 'Mural')).toBeVisible();
    await equipeNova(browser, pessoa);
    await screen.getByRole('button', 'Novo aviso').tap();
    const dialogo = screen.getByRole('dialog', 'Novo aviso');
    await dialogo.getByRole('textbox', 'Título').fill(titulo);
    await dialogo.getByRole('textbox', 'Texto').fill('A fritadeira 2 recebe óleo novo na quarta, antes do almoço.');
    await dialogo.getByRole('checkbox', { name: /Importante/ }).check();
    await dialogo.getByRole('button', 'Publicar').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Aviso publicado' }).first()).toBeVisible();

    // Recarregar mostra o que o servidor guardou.
    await app.open(`/portal/?r=${Date.now()}#mural`);
    const cartao = screen.getByRole('article').filter({ hasText: titulo });
    await expect(cartao).toBeVisible();
    await expect(cartao.getByText('Importante', { exact: true })).toBeVisible();
    await expect(cartao.getByText(/^Todas as unidades · publicado em /)).toBeVisible();
    await expect(cartao.getByText(/^0 de \d+$/)).toBeVisible();
    await cartao.getByText('Quem leu e quem falta').tap();
    await expect(cartao.getByText(pessoa, { exact: true })).toBeVisible();
  });

  test('título curto é explicado sem perder o texto digitado', async ({ app, screen }) => {
    await app.open('/portal/#mural');
    await screen.getByRole('button', 'Novo aviso').tap();
    const dialogo = screen.getByRole('dialog', 'Novo aviso');
    await dialogo.getByRole('textbox', 'Título').fill('A');
    await dialogo.getByRole('textbox', 'Texto').fill('Texto que não pode sumir.');
    await dialogo.getByRole('button', 'Publicar').tap();
    await expect(dialogo.getByRole('alert').filter({ hasText: 'Dê um título ao aviso (2 a 120 caracteres).' })).toBeVisible();
    await expect(dialogo.getByRole('textbox', 'Texto')).toHaveValue('Texto que não pode sumir.');
    await dialogo.getByRole('button', 'Cancelar').tap();
  });

  test('o Jev vê o aviso importante com a contagem de leitura', { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, screen, agent, browser }) => {
    const titulo = `Uniforme novo ${unico()}`;
    await app.open('/portal/#mural');
    await expect(screen.getByRole('heading', 'Mural')).toBeVisible();
    // O aviso precisa de público: o teste cadastra a própria pessoa da equipe em vez de contar com a de outro teste.
    await equipeNova(browser, `Eva Mural ${unico()}`);
    await browser.evaluate(async (t: string) => {
      await (window as any).SaniflowPortalApi.saveNotice(crypto.randomUUID(), 0, { titulo: t, texto: 'Retirar na administração até sexta.', unidadeId: null, validoAte: null, importante: true });
    }, titulo);
    await app.open(`/portal/?r=${Date.now()}#mural`);
    const cartao = screen.getByRole('article').filter({ hasText: titulo });
    await expect(cartao).toBeVisible();
    await cartao.scrollIntoView();
    await agent.assert(`há um aviso com o título "${titulo}", marcado como "Importante", e abaixo do texto uma linha dizendo quantas pessoas confirmaram a leitura, com o link "Quem leu e quem falta"`, { vision: 'only' });
  });
});

/** O aviso como o servidor guardou (tmp/localhost/e2e-state.json), pela versão mais nova. */
async function avisoNoServidor(id: string) {
  const achados = await noServidor((o) => o.id === id && typeof o.titulo === 'string' && 'versao' in o);
  return achados.sort((a, b) => Number(b.versao) - Number(a.versao))[0];
}

/** Aceita a próxima confirmação do navegador e guarda a pergunta para o teste conferir. */
const aceitarConfirmacao = (browser: any) => browser.evaluate(() => {
  (window as any).__pergunta = '';
  window.confirm = (m?: string) => { (window as any).__pergunta = String(m ?? ''); return true; };
});

// Editar e encerrar pelos botões do cartão. O aviso nasce pela API (a tela de
// publicar tem teste próprio acima); a mudança sai pelos controles da tela e
// é conferida no servidor e na tela recarregada.
describe('mural de avisos: editar e encerrar', { tags: ['portal', 'mural'], session: 'rt' }, () => {
  test('a gestão edita o título e o texto de um aviso pelo botão "Editar"', comJev, async ({ app, screen, agent, browser }) => {
    const id = unico(), antes = `Câmara fria ${id}`, depois = `Câmara 2 interditada ${id}`;
    const textoNovo = 'A câmara 2 fica interditada até a troca da borracha da porta.';
    await app.open('/portal/#mural');
    await expect(screen.getByRole('heading', 'Mural')).toBeVisible();
    const aviso = await publicar(browser, antes, 'A câmara 1 fica fechada na terça.');

    await app.open(`/portal/?r=${Date.now()}#mural`);
    await screen.getByRole('article').filter({ hasText: antes }).getByRole('button', 'Editar').tap();
    const dialogo = screen.getByRole('dialog', 'Editar aviso');
    await expect(dialogo.getByRole('textbox', 'Título')).toHaveValue(antes);
    await dialogo.getByRole('textbox', 'Título').fill(depois);
    await dialogo.getByRole('textbox', 'Texto').fill(textoNovo);
    await dialogo.getByRole('button', 'Salvar').tap();
    await expect(dialogo).toBeHidden();
    await expect(screen.getByRole('status').filter({ hasText: 'Aviso atualizado.' }).first()).toBeVisible();

    // O servidor guardou a versão nova do mesmo aviso.
    const gravado = await avisoNoServidor(aviso);
    expect([gravado?.titulo, gravado?.texto, gravado?.versao]).toEqual([depois, textoNovo, 2]);

    await app.open(`/portal/?r=${Date.now()}#mural`);
    const cartao = screen.getByRole('article').filter({ hasText: depois });
    await expect(cartao.getByRole('heading', depois)).toBeVisible();
    await expect(cartao.getByText(textoNovo, { exact: true })).toBeVisible();
    await expect(cartao.getByText(/ · texto alterado em \d{2}\/\d{2}\/\d{4}/)).toBeVisible();
    await expect(screen.getByRole('article').filter({ hasText: antes })).toHaveCount(0);
    await cartao.scrollIntoView();
    await agent.assert(`há um aviso com o título "${depois}" e, abaixo dele, o texto "${textoNovo}"`, { vision: 'only' });
  });

  test('a gestão encerra um aviso e ele passa para "Encerrados e vencidos"', comJev, async ({ app, screen, agent, browser }) => {
    const titulo = `Dedetização ${unico()}`;
    await app.open('/portal/#mural');
    await expect(screen.getByRole('heading', 'Mural')).toBeVisible();
    const aviso = await publicar(browser, titulo, 'A cozinha fecha às 15h na quinta para a dedetização.');

    await app.open(`/portal/?r=${Date.now()}#mural`);
    const vigente = screen.getByRole('article').filter({ hasText: titulo });
    await expect(vigente).toBeVisible();
    await aceitarConfirmacao(browser);
    await vigente.getByRole('button', 'Encerrar aviso').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Aviso encerrado.' }).first()).toBeVisible();
    expect(await browser.evaluate(() => (window as any).__pergunta)).toBe(`Encerrar "${titulo}"? O aviso sai do mural de quem recebe; você continua vendo quem leu.`);

    const gravado = await avisoNoServidor(aviso);
    expect(gravado?.encerradoEm, 'o servidor guardou o encerramento').toMatch(/^\d{4}-\d{2}-\d{2}T/);

    await app.open(`/portal/?r=${Date.now()}#mural`);
    await expect(screen.getByRole('heading', 'Encerrados e vencidos')).toBeVisible();
    const encerrado = screen.getByRole('article').filter({ hasText: titulo });
    await expect(encerrado.getByText('Encerrado', { exact: true })).toBeVisible();
    // Encerrado não se edita nem se encerra de novo.
    await expect(encerrado.getByRole('button', 'Editar')).toHaveCount(0);
    await expect(encerrado.getByRole('button', 'Encerrar aviso')).toHaveCount(0);
    await encerrado.scrollIntoView();
    await agent.assert(`o aviso com o título "${titulo}" tem o selo "Encerrado"`, { vision: 'only' });
  });
});

// A equipe confirma com a própria conta. Nada entra como rt pelo formulário nem
// encerra a sessão rt: a gestão age pela sessão salva e a cozinha entra só neste
// navegador (cookies trocados) ou pelo Node.
describe('mural de avisos: equipe da cozinha', { tags: ['portal', 'mural'], session: 'rt' }, () => {
  test('a equipe vê o aviso da unidade e confirma "Li e entendi"', async ({ app, screen, browser }) => {
    const id = unico(), titulo = `Recesso ${id}`, pessoa = `Caio Mural ${id}`;
    await app.open('/portal/#mural');
    await expect(screen.getByRole('heading', 'Mural')).toBeVisible();
    const cozinha = await equipeNova(browser, pessoa);
    await publicar(browser, titulo, 'Sem visita técnica na sexta-feira.');

    await virarCozinha(browser, cozinha.email, cozinha.senha);
    await app.open(`/portal/?r=${Date.now()}#mural`);
    await expect(screen.getByRole('heading', 'Mural')).toBeVisible();
    const cartao = screen.getByRole('article').filter({ hasText: titulo });
    await expect(cartao).toBeVisible();
    await expect(screen.getByRole('button', 'Novo aviso')).toHaveCount(0);
    await cartao.getByRole('button', 'Li e entendi').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Leitura confirmada' }).first()).toBeVisible();
    await app.open(`/portal/?r=${Date.now()}#mural`);
    const depois = screen.getByRole('article').filter({ hasText: titulo });
    await expect(depois.getByText(/^Você confirmou a leitura em \d{2}\/\d{2}\/\d{4} às \d{2}:\d{2}\.$/)).toBeVisible();
    await expect(depois.getByRole('button', 'Li e entendi')).toHaveCount(0);
  });

  test('depois que a equipe confirma, a gestão vê a leitura com data e hora', async ({ app, screen, browser }) => {
    const id = unico(), titulo = `Uniforme ${id}`, pessoa = `Dora Mural ${id}`;
    await app.open('/portal/#mural');
    await expect(screen.getByRole('heading', 'Mural')).toBeVisible();
    const cozinha = await equipeNova(browser, pessoa);
    const aviso = await publicar(browser, titulo, 'Retirar o uniforme novo na administração.');
    const postar = await sessaoNoNode(cozinha.email, cozinha.senha);
    const lido = await postar('/v1/portal/mural/lido', { id: aviso, versao: 1 });
    expect(lido.status, await lido.clone().text()).toBe(200);

    await app.open(`/portal/?r=${Date.now()}#mural`);
    const naGestao = screen.getByRole('article').filter({ hasText: titulo });
    await expect(naGestao).toBeVisible();
    await naGestao.getByText('Quem leu e quem falta').tap();
    await expect(naGestao.getByRole('listitem').filter({ hasText: pessoa })).toContainText(/\d{2}\/\d{2}\/\d{4} às \d{2}:\d{2}/);
  });
});
