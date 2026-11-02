import { afterEach, describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { desativarEquipeTemporaria, lembrarDeDesativar } from './apoio/equipe-temporaria.ts';
import { liberarSenhaProvisoria } from './apoio/troca-de-senha.ts';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';
import { noServidor } from './apoio/estado.ts';

// Treinamentos (docs/plano-ondas-1-4.md, item 12): a gestão atribui cursos e vê
// quem está em dia; a pessoa da cozinha lê as lições, responde o questionário,
// erra, refaz e passa; a gestão baixa o registro em PDF dessa pessoa, que sai
// com o curso, a data, a nota, a validade e a assinatura.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const comJev = { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY: o Jev confere a tela' } : {}) };
// Desktop e celular rodam no mesmo servidor e o arquivo é lido a cada teste:
// cada teste cria a própria pessoa (nome único) e não depende de outro teste.
const unico = () => Math.random().toString(36).slice(2, 7).toUpperCase();
const SENHA = 'Equipe-Treino!123';
// O e2e roda na raiz do repositório (e2e.config.ts).
const conteudo = JSON.parse(readFileSync('site/portal/dados/treinamentos.json', 'utf8'));
const TEMPERATURAS = conteudo.cursos.find((c: any) => c.id === 'temperaturas-seguras');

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
  await liberarSenhaProvisoria(nova.email, nova.senha);
  return nova;
}

// Quem o teste cadastrou sai da equipe ao fim (vaga do plano compartilhada pela suíte).
afterEach(desativarEquipeTemporaria);

/** Atribui um curso à pessoa pela API do portal (a tela de atribuir tem teste próprio). */
async function atribuirPelaApi(browser: any, nome: string, cursoId: string) {
  return browser.evaluate(async ([n, c]: string[]) => {
    const api = (window as any).SaniflowPortalApi;
    const pessoa = (await api.loadTrainings()).pessoas.find((p: any) => p.nome === n);
    await api.saveTrainingAssignment(crypto.randomUUID(), 0, { cursoId: c, pessoaId: pessoa.id, unidadeId: null, prazo: null });
  }, [nome, cursoId]);
}

/**
 * Troca o MESMO navegador para a conta da cozinha: o login web pela página
 * grava os cookies novos por cima dos da RT só neste teste. Não sai da conta
 * da RT (sair revogaria as sessões dela no servidor) e não usa o formulário
 * com a RT (o servidor limita os logins por conta).
 */
async function virarCozinha(app: any, screen: any, browser: any, email: string, senha: string) {
  const status = await browser.evaluate(async ([e, s]: string[]) => (await fetch('/v1/web/acesso/entrar', {
    method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: e, senha: s }) })).status, [email, senha]);
  expect(status).toBe(200);
  await app.open(`/portal/?r=${Date.now()}#trainings`);
  await expect(screen.getByRole('navigation', 'Áreas do painel')).toBeVisible();
}

// Do Node, pela mesma porta do portal (e2e.config.ts): entra com a conta NOVA da
// cozinha e envia as tentativas, como o portal faria.
const PORTAL = 'http://localhost:4173';
async function tentativaPeloServidor(email: string, senha: string, curso: any, certo: boolean) {
  const login = await fetch(`${PORTAL}/v1/web/acesso/entrar`, { method: 'POST', headers: { origin: PORTAL, 'content-type': 'application/json' }, body: JSON.stringify({ email, senha }) });
  expect(login.status).toBe(200);
  const cookie = login.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  const csrf = (await login.json()).csrfToken as string;
  const respostas = Object.fromEntries(curso.questionario.perguntas.map((q: any) => [q.id, certo ? q.correta : (q.correta + 1) % q.alternativas.length]));
  const envio = await fetch(`${PORTAL}/v1/portal/treinamentos/tentativas`, { method: 'POST', headers: { origin: PORTAL, cookie, 'x-csrf-token': csrf, 'content-type': 'application/json' },
    body: JSON.stringify({ id: crypto.randomUUID(), cursoId: curso.id, cursoVersao: curso.versao, respostas }) });
  expect(envio.status).toBe(200);
  return (await envio.json()).resultado;
}

/** Responde o questionário aberto: certo (gabarito do arquivo) ou tudo errado. */
async function responder(dialogo: any, curso: any, certo: boolean) {
  for (const q of curso.questionario.perguntas) {
    const escolha = certo ? q.correta : (q.correta + 1) % q.alternativas.length;
    await dialogo.getByRole('group').filter({ hasText: q.enunciado }).getByRole('radio', { name: q.alternativas[escolha], exact: true }).check();
  }
  await dialogo.getByRole('button', 'Enviar respostas').or(dialogo.getByRole('button', 'Enviar de novo')).tap();
}

// Texto das páginas do PDF, sem biblioteca (mesma leitura de relatorios-pdf.e2e.ts).
function lerPdf(bytes: Buffer) {
  const bruto = bytes.toString('latin1');
  const textos: string[] = [];
  for (const m of bruto.matchAll(/stream\r?\n/g)) {
    const inicio = m.index! + m[0].length;
    const fim = bruto.indexOf('endstream', inicio);
    let trecho: string;
    try { trecho = inflateSync(bytes.subarray(inicio, fim)).toString('latin1'); } catch { trecho = bruto.slice(inicio, fim); }
    for (const t of trecho.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) textos.push(Buffer.from(t[1], 'hex').toString('latin1'));
    for (const t of trecho.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)) textos.push(t[1]);
  }
  const titulo = bruto.match(/\/Title\s*<FEFF([0-9A-Fa-f]+)>/);
  return { cabecalho: bruto.slice(0, 5), titulo: titulo ? Buffer.from(titulo[1], 'hex').swap16().toString('utf16le') : '', texto: textos.join(' ').replace(/\s+/g, ' ') };
}

describe('treinamentos: gestão', { tags: ['portal', 'treinamentos'], session: 'rt' }, () => {
  test('a gestão atribui um curso à pessoa e a tabela mostra "Pendente"', async ({ app, screen, browser }) => {
    const pessoa = `Bia Treino ${unico()}`;
    await app.open('/portal/#trainings');
    await expect(screen.getByRole('heading', 'Treinamentos')).toBeVisible();
    await equipeNova(browser, pessoa);
    await app.open(`/portal/?r=${Date.now()}#trainings`);
    await expect(screen.getByRole('row').filter({ hasText: pessoa })).toBeVisible();
    await screen.getByRole('button', 'Atribuir curso').tap();
    const dialogo = screen.getByRole('dialog', 'Atribuir curso');
    await dialogo.getByRole('combobox', 'Curso').selectOption('Alergênicos');
    await dialogo.getByRole('combobox', 'Para quem').selectOption(pessoa);
    await dialogo.getByRole('button', 'Salvar').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Curso atribuído.' }).first()).toBeVisible();

    // Recarregar mostra o que o servidor guardou.
    await app.open(`/portal/?r=${Date.now()}#trainings`);
    const linha = screen.getByRole('row').filter({ hasText: pessoa });
    await expect(linha.getByText('Pendente', { exact: true })).toBeVisible();
    await expect(linha.getByRole('button', 'Registro em PDF')).toBeVisible();
    const atribuicao = screen.getByRole('listitem').filter({ hasText: pessoa }).filter({ hasText: 'Alergênicos' });
    await expect(atribuicao.getByText(/sem prazo/)).toBeVisible();
    // A tabela larga rola dentro do cartão; a página não rola para o lado (celular inclusive).
    const sobra = await browser.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(sobra, 'a área Treinamentos rola para o lado').toBeLessThanOrEqual(0);

    // O mesmo curso para a mesma pessoa de novo é explicado, sem duplicar.
    await screen.getByRole('button', 'Atribuir curso').tap();
    await dialogo.getByRole('combobox', 'Curso').selectOption('Alergênicos');
    await dialogo.getByRole('combobox', 'Para quem').selectOption(pessoa);
    await dialogo.getByRole('button', 'Salvar').tap();
    await expect(dialogo.getByRole('alert').filter({ hasText: 'Este curso já está atribuído a esse destino.' })).toBeVisible();
    await dialogo.getByRole('button', 'Cancelar').tap();
  });

  test('o Jev vê a tabela da equipe por curso e a primeira lição de um curso', { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, screen, agent, browser }) => {
    const pessoa = `Duda Treino ${unico()}`;
    await app.open('/portal/#trainings');
    await expect(screen.getByRole('heading', 'Treinamentos')).toBeVisible();
    await equipeNova(browser, pessoa);
    await atribuirPelaApi(browser, pessoa, 'higiene-das-maos');
    await app.open(`/portal/?r=${Date.now()}#trainings`);
    const linha = screen.getByRole('row').filter({ hasText: pessoa });
    await expect(linha.getByText('Pendente', { exact: true })).toBeVisible();
    await linha.scrollIntoView();
    await agent.assert(`há uma tabela com a coluna "PESSOA" e colunas com nomes de cursos, como "Higiene pessoal e das mãos"; uma das linhas tem o nome "${pessoa}" e, nessa linha, um selo "Pendente"`, { vision: 'only' });
    await screen.getByRole('article').filter({ hasText: 'Temperaturas seguras' }).getByRole('button', 'Ver o curso').tap();
    const dialogo = screen.getByRole('dialog', 'Temperaturas seguras');
    await expect(dialogo.getByText(`Lição 1 de ${TEMPERATURAS.licoes.length}`)).toBeVisible();
    await agent.assert(`há uma janela com o título "Temperaturas seguras", o texto "Lição 1 de ${TEMPERATURAS.licoes.length}", o título de lição "A zona de perigo", parágrafos de texto e um botão "Próxima lição"`, { vision: 'only' });
    await dialogo.getByRole('button', 'Fechar').tap();
  });
});

/** Atribuições do curso para a pessoa como o servidor guardou (tmp/localhost/e2e-state.json). */
async function atribuicoesNoServidor(browser: any, nome: string, cursoId: string) {
  const pessoaId = await browser.evaluate(async (n: string) => (await (window as any).SaniflowPortalApi.loadTrainings()).pessoas.find((p: any) => p.nome === n)?.id, nome);
  expect(pessoaId, `${nome} na equipe`).toBeTruthy();
  const vistas = await noServidor((o) => o.cursoId === cursoId && o.pessoaId === pessoaId && 'prazo' in o);
  // Uma linha por atribuição: a de versão mais nova de cada id.
  const porId = new Map<string, any>();
  for (const a of vistas) if (!porId.has(a.id) || Number(a.versao) > Number(porId.get(a.id).versao)) porId.set(a.id, a);
  return [...porId.values()];
}
const daquiA = (dias: number) => new Date(Date.now() + dias * 86_400_000).toISOString().slice(0, 10);
const br = (iso: string) => iso.split('-').reverse().join('/');

// Mudar o prazo e remover pela lista "Atribuições". A atribuição nasce pela API
// (a tela de atribuir tem teste próprio acima); a mudança sai pelos botões da
// lista e é conferida no servidor e na tela recarregada.
describe('treinamentos: prazo e remoção de atribuição', { tags: ['portal', 'treinamentos'], session: 'rt' }, () => {
  test('a gestão muda o prazo de uma atribuição pelo botão "Mudar prazo"', comJev, async ({ app, screen, agent, browser }) => {
    const pessoa = `Lia Prazo ${unico()}`, prazo = daquiA(20);
    await app.open('/portal/#trainings');
    await expect(screen.getByRole('heading', 'Treinamentos')).toBeVisible();
    await equipeNova(browser, pessoa);
    await atribuirPelaApi(browser, pessoa, 'alergenicos');

    await app.open(`/portal/?r=${Date.now()}#trainings`);
    const item = screen.getByRole('listitem').filter({ hasText: pessoa }).filter({ hasText: 'Alergênicos' });
    await expect(item.getByText(/sem prazo/)).toBeVisible();
    await item.getByRole('button', 'Mudar prazo').tap();
    const dialogo = screen.getByRole('dialog', 'Mudar prazo');
    await dialogo.getByRole('textbox', 'Prazo (vazio = sem prazo)').fill(prazo);
    await dialogo.getByRole('button', 'Salvar').tap();
    await expect(dialogo).toBeHidden();
    await expect(screen.getByRole('status').filter({ hasText: 'Prazo atualizado.' }).first()).toBeVisible();

    const gravadas = await atribuicoesNoServidor(browser, pessoa, 'alergenicos');
    expect(gravadas.map((a) => a.prazo)).toEqual([prazo]);

    await app.open(`/portal/?r=${Date.now()}#trainings`);
    const depois = screen.getByRole('listitem').filter({ hasText: pessoa }).filter({ hasText: 'Alergênicos' });
    await expect(depois.getByText(`${pessoa} · prazo ${br(prazo)}`, { exact: true })).toBeVisible();
    await expect(screen.getByRole('row').filter({ hasText: pessoa }).getByText(`prazo ${br(prazo)}`, { exact: true })).toBeAttached();
    await depois.scrollIntoView();
    await agent.assert(`na lista "Atribuições", o curso "Alergênicos" para "${pessoa}" mostra "prazo ${br(prazo)}"`, { vision: 'only' });
  });

  test('a gestão remove uma atribuição pelo botão "Remover"', comJev, async ({ app, screen, agent, browser }) => {
    const pessoa = `Téo Remove ${unico()}`;
    await app.open('/portal/#trainings');
    await expect(screen.getByRole('heading', 'Treinamentos')).toBeVisible();
    await equipeNova(browser, pessoa);
    await atribuirPelaApi(browser, pessoa, 'alergenicos');
    await atribuirPelaApi(browser, pessoa, 'higiene-das-maos');

    await app.open(`/portal/?r=${Date.now()}#trainings`);
    const daPessoa = () => screen.getByRole('listitem').filter({ hasText: pessoa });
    await expect(daPessoa()).toHaveCount(2);
    await browser.evaluate(() => {
      (window as any).__pergunta = '';
      window.confirm = (m?: string) => { (window as any).__pergunta = String(m ?? ''); return true; };
    });
    await daPessoa().filter({ hasText: 'Alergênicos' }).getByRole('button', 'Remover').tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Atribuição removida.' }).first()).toBeVisible();
    expect(await browser.evaluate(() => (window as any).__pergunta)).toBe('Remover a atribuição de Alergênicos? As conclusões já registradas continuam valendo.');

    // No servidor (treinamentos.atribuicoes) a de Alergênicos saiu; a outra continua.
    expect(await atribuicoesNoServidor(browser, pessoa, 'alergenicos'), 'atribuição de Alergênicos no servidor').toEqual([]);
    expect(await atribuicoesNoServidor(browser, pessoa, 'higiene-das-maos')).toHaveLength(1);

    await app.open(`/portal/?r=${Date.now()}#trainings`);
    await expect(daPessoa()).toHaveCount(1);
    const restante = daPessoa().filter({ hasText: 'Higiene pessoal e das mãos' });
    await expect(restante).toBeVisible();
    await expect(screen.getByRole('row').filter({ hasText: pessoa }).getByText('Pendente', { exact: true })).toHaveCount(1);
    await restante.scrollIntoView();
    await agent.assert(`na lista "Atribuições", o curso "Higiene pessoal e das mãos" aparece para "${pessoa}"`, { vision: 'only' });
  });
});

// A pessoa da cozinha faz o curso com a própria conta, no mesmo navegador do
// teste (sessão "rt" restaurada a cada teste; nada sai da conta da RT).
describe('treinamentos: equipe da cozinha', { tags: ['portal', 'treinamentos'], session: 'rt' }, () => {
  test('a pessoa da cozinha erra, refaz o questionário e passa', async ({ app, screen, browser }) => {
    const pessoa = `Rita Treino ${unico()}`;
    await app.open('/portal/#trainings');
    await expect(screen.getByRole('heading', 'Treinamentos')).toBeVisible();
    const cozinha = await equipeNova(browser, pessoa);
    await atribuirPelaApi(browser, pessoa, TEMPERATURAS.id);

    await virarCozinha(app, screen, browser, cozinha.email, cozinha.senha);
    await expect(screen.getByRole('heading', 'Meus treinamentos')).toBeVisible();
    const cartao = screen.getByRole('article').filter({ hasText: TEMPERATURAS.titulo });
    await expect(cartao.getByText('Pendente', { exact: true })).toBeVisible();
    await cartao.getByRole('button', 'Começar').tap();
    const dialogo = screen.getByRole('dialog', TEMPERATURAS.titulo);
    for (const [i, licao] of TEMPERATURAS.licoes.entries()) {
      await expect(dialogo.getByRole('heading', licao.titulo)).toBeVisible();
      await dialogo.getByRole('button', i + 1 < TEMPERATURAS.licoes.length ? 'Próxima lição' : 'Ir para o questionário').tap();
    }
    await expect(dialogo.getByRole('heading', 'Responda para concluir')).toBeVisible();
    // Enviar sem responder tudo é explicado antes de ir ao servidor.
    await dialogo.getByRole('button', 'Enviar respostas').tap();
    await expect(dialogo.getByRole('alert').filter({ hasText: `Faltam ${TEMPERATURAS.questionario.perguntas.length} perguntas.` })).toBeVisible();

    await responder(dialogo, TEMPERATURAS, false);
    await expect(dialogo.getByRole('heading', 'Ainda não foi desta vez')).toBeVisible();
    await expect(dialogo.getByText(`Você acertou 0 de ${TEMPERATURAS.questionario.perguntas.length}`, { exact: false })).toBeVisible();
    await expect(dialogo.getByText(TEMPERATURAS.questionario.perguntas[0].explicacao)).toBeVisible();
    await dialogo.getByRole('button', 'Refazer o questionário').tap();
    await responder(dialogo, TEMPERATURAS, true);
    await expect(dialogo.getByRole('heading', 'Curso concluído')).toBeVisible();
    await expect(dialogo.getByText(/Registro válido até \d{2}\/\d{2}\/\d{4}/)).toBeVisible();
    await dialogo.getByRole('button', 'Fechar').last().tap();

    await app.open(`/portal/?r=${Date.now()}#trainings`);
    const depois = screen.getByRole('article').filter({ hasText: TEMPERATURAS.titulo });
    await expect(depois.getByText('Em dia', { exact: true })).toBeVisible();
    await expect(depois.getByText(/^até \d{2}\/\d{2}\/\d{4}$/)).toBeVisible();
  });

  test('a gestão vê "Em dia" e baixa o registro em PDF com o histórico', { tags: ['pdf'] }, async ({ app, screen, browser }) => {
    const pessoa = `Rui Treino ${unico()}`;
    await app.open('/portal/#trainings');
    await expect(screen.getByRole('heading', 'Treinamentos')).toBeVisible();
    const cozinha = await equipeNova(browser, pessoa);
    await atribuirPelaApi(browser, pessoa, TEMPERATURAS.id);
    // A pessoa erra e depois passa, pela API e com a conta dela.
    expect((await tentativaPeloServidor(cozinha.email, cozinha.senha, TEMPERATURAS, false)).aprovado).toBe(false);
    const aprovada = await tentativaPeloServidor(cozinha.email, cozinha.senha, TEMPERATURAS, true);
    expect([aprovada.nota, aprovada.aprovado]).toEqual([100, true]);

    await app.open(`/portal/?r=${Date.now()}#trainings`);
    const linha = screen.getByRole('row').filter({ hasText: pessoa });
    await expect(linha.getByText('Em dia', { exact: true })).toBeVisible();
    const arquivo = await browser.waitForDownload(() => linha.getByRole('button', 'Registro em PDF').tap());
    expect(arquivo.suggestedFilename).toMatch(/^bopra-treinamento-rui-treino-[a-z0-9]+-\d{4}-\d{2}-\d{2}\.pdf$/);
    const pdf = lerPdf(await readFile(arquivo.absolutePath));
    expect(pdf.cabecalho).toBe('%PDF-');
    expect(pdf.titulo).toBe('Registro de treinamento');
    for (const trecho of ['Registro de treinamento', pessoa, cozinha.unidadeNome, 'Cursos concluídos', 'Temperaturas seguras (versão 1)', 'A zona de perigo',
      '100% (5 de 5)', 'VÁLIDO ATÉ', 'Em dia', 'Histórico de tentativas', 'Abaixo da nota mínima', 'Aprovado', `Declaro que ${pessoa} concluiu`, 'RDC 216/2004']) {
      expect(pdf.texto, trecho).toContain(trecho);
    }
    expect(pdf.texto).toMatch(/Página 1 de \d+/);
  });
});
