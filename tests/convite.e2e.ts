import { afterEach, describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { copyFile, mkdir } from 'node:fs/promises';
import { desativarEquipeTemporaria, lembrarDeDesativar } from './apoio/equipe-temporaria.ts';
import { convidar, convidarPelaTela, linkDoConvite, tokenDoLink, vencerConvite } from './apoio/convite.ts';

// Cadastro só por convite (02/11/2026). A gestão convida em "Equipe e
// membros", o convite aparece em "Convites pendentes", o link chega pela caixa
// local (a mesma da porta 8291), a pessoa abre site/portal/convite.html,
// escolhe a própria senha e entra no portal já logada. Reenviar troca o link e
// o anterior para de valer; cancelar e vencer mostram o estado certo na página.
// O Jev confere um fato visível por tela principal (lista de pendentes, página
// do convite, primeira tela da pessoa nova, estado expirado), com o elemento
// rolado para a janela; os campos são passos `screen` exatos.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const comJev = { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY: o Jev confere a tela' } : {}) };
const ORGANIZACAO = 'Empresa fictícia local';
const SENHA = 'Senha-Do-Convite!2026';
// Capturas para a revisão (desktop e celular): CONVITE_CAPTURAS=<pasta>.
const pastaDeCapturas = process.env.CONVITE_CAPTURAS || '';

const alvo = async (browser: any) => ((await browser.evaluate(() => window.innerWidth)) > 900 ? 'desktop' : 'celular');
const unico = () => Math.random().toString(36).slice(2, 7);
async function capturar(app: any, nome: string) {
  if (!pastaDeCapturas) return;
  await mkdir(pastaDeCapturas, { recursive: true });
  await copyFile(await app.screenshot(nome), `${pastaDeCapturas}/${nome}.png`);
}
/** Tira só a cópia do navegador dos cookies (a sessão rt continua no servidor para os outros testes). */
async function esquecerCookies(browser: any) {
  await browser.setCookies((await browser.cookies()).map((c: any) => ({ name: c.name, value: '',
    url: c.secure ? 'https://localhost:4173/' : 'http://localhost:4173/', secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite, expires: 1 })));
}
const paginaDoConvite = (token: string, lang = '') => `/portal/convite.html${lang ? `?lang=${lang}` : ''}#convite=${token}`;

// Quem o teste convidou sai da equipe ao fim; convite pendente é cancelado (vaga do plano compartilhada pela suíte).
afterEach(desativarEquipeTemporaria);

describe('convite de membro', { tags: ['portal', 'convite'] }, () => {
  test('a gestão convida, a pessoa abre o link, cria a senha e entra no portal já logada', { ...comJev, session: 'rt' }, async ({ app, screen, agent, browser }) => {
    await browser.emulateMedia({ reducedMotion: 'reduce' });
    await app.open(`/portal/?r=${Date.now()}#team`);
    const onde = await alvo(browser);
    const primeiro = `Lia${unico()}`;
    const nome = `${primeiro} Convidada`;
    const email = `lia.convite.${onde}.${unico()}@example.invalid`;

    // 1. Convite pela tela: o diálogo não tem campo de senha.
    await screen.getByRole('button', 'Convidar pessoa').tap();
    expect(await browser.evaluate(() => document.querySelectorAll('dialog[open] input[type="password"]').length), 'sem campo de senha no convite').toBe(0);
    await screen.getByRole('dialog', 'Convidar pessoa').getByRole('button', 'Voltar').tap();
    await convidarPelaTela(screen, { nome, email });
    await lembrarDeDesativar(browser, email);

    // 2. Convites pendentes: o cartão com o selo de estado e a validade.
    const pendente = screen.getByRole('region', 'Convites pendentes').getByRole('listitem').filter({ hasText: email });
    await expect(pendente).toContainText('Aguardando aceite');
    await expect(pendente).toContainText(/Vale até \d{2}\/\d{2} às \d{2}:\d{2}/);
    await expect(pendente.getByRole('button', `Reenviar convite para ${nome}`)).toBeVisible();
    await pendente.scrollIntoView();
    await capturar(app, `pendentes-${onde}`);
    await agent.assert(`na lista "Convites pendentes" há um cartão de "${nome}" com o selo "Aguardando aceite"`);

    // 3. A página do convite, sem a sessão da gestão.
    const token = tokenDoLink(await linkDoConvite(email));
    await esquecerCookies(browser);
    await app.open(paginaDoConvite(token));
    const titulo = screen.getByRole('heading', { level: 1 });
    await expect(titulo).toHaveText(`Entre na equipe de ${ORGANIZACAO}`);
    // O token sai da barra de endereço (fica só na aba).
    expect(await browser.evaluate(() => location.hash), 'o token não fica na barra de endereço').toBe('');
    await expect(screen.getByText(email, { exact: true })).toBeVisible();
    await expect(screen.getByText('Equipe da cozinha', { exact: true })).toBeVisible();
    await expect(screen.getByText(/^Vale até \d{2}\/\d{2} às \d{2}:\d{2}$/)).toBeVisible();
    const regras = screen.getByRole('list', 'Regras da senha');
    await expect(regras.getByRole('listitem')).toHaveCount(5);
    await titulo.scrollIntoView();
    await capturar(app, `convite-${onde}`);
    await agent.assert(`o título grande diz "Entre na equipe de ${ORGANIZACAO}"`);

    // 3a. Senha fraca: a página explica e não envia.
    const senha = screen.getByLabel('Crie a sua senha');
    const repetir = screen.getByLabel('Repita a senha');
    await senha.fill('curta');
    await repetir.fill('curta');
    await screen.getByRole('button', 'Aceitar convite e entrar').tap();
    await expect(screen.getByRole('alert')).toHaveText('A senha ainda não cumpre todas as regras da lista.');
    // As cinco regras marcam sozinhas quando a senha forte é digitada (medido no código).
    await senha.fill(SENHA);
    expect(await browser.evaluate(() => [...document.querySelectorAll('#convite-regras li')].every((li) => (li as HTMLElement).dataset.ok === 'true'))).toBe(true);
    await repetir.fill(SENHA);

    // 4. Aceitar: a conta nasce com a senha dela e o portal abre logado.
    await screen.getByRole('button', 'Aceitar convite e entrar').tap();
    await expect(screen.getByRole('navigation', 'Áreas do painel')).toBeAttached();
    await expect(browser).toHaveURL(/\/portal\/(#dashboard)?$/);
    await expect(screen.getByRole('dialog', 'Crie a sua senha')).toHaveCount(0);
    const saudacao = screen.getByRole('heading', { level: 1 });
    await expect(saudacao).toContainText(primeiro);
    await saudacao.scrollIntoView();
    await capturar(app, `primeira-tela-${onde}`);
    await agent.assert(`o título grande da página é uma saudação para ${primeiro}`);

    // 5. O mesmo link de novo: já usado, com a entrada a um clique e o e-mail preenchido.
    await app.open(paginaDoConvite(token));
    await expect(screen.getByRole('heading', { level: 1 })).toHaveText('Este convite já foi usado');
    await esquecerCookies(browser);
    await app.open(paginaDoConvite(token));
    await screen.getByRole('button', 'Ir para a tela de entrada').tap();
    await expect(screen.getByRole('heading', 'Acesse sua operação')).toBeVisible();
    await expect(screen.getByRole('textbox', 'E-mail')).toHaveValue(email);
  });

  test('reenviar invalida o link anterior; cancelado e expirado mostram o estado certo, também em espanhol', { ...comJev, session: 'rt' }, async ({ app, screen, agent, browser }) => {
    await browser.emulateMedia({ reducedMotion: 'reduce' });
    await app.open(`/portal/?r=${Date.now()}#team`);
    const onde = await alvo(browser);
    const nome = `Rui Reenvio ${onde} ${unico()}`;
    const email = `rui.reenvio.${onde}.${unico()}@example.invalid`;
    await convidarPelaTela(screen, { nome, email });
    await lembrarDeDesativar(browser, email);
    const antigo = tokenDoLink(await linkDoConvite(email));

    // Reenviar: link novo, o anterior deixa de valer.
    const cartao = screen.getByRole('region', 'Convites pendentes').getByRole('listitem').filter({ hasText: email });
    await cartao.getByRole('button', `Reenviar convite para ${nome}`).tap();
    await expect(screen.getByRole('status').filter({ hasText: 'Convite reenviado' }).first()).toBeVisible();
    let novo = antigo;
    for (let i = 0; i < 25 && novo === antigo; i++) novo = tokenDoLink(await linkDoConvite(email));
    expect(novo, 'o reenvio gera outro link').not.toBe(antigo);
    await app.open(paginaDoConvite(antigo));
    await expect(screen.getByRole('heading', { level: 1 })).toHaveText('Este link foi substituído');

    // Cancelar: o link novo também para de valer.
    await app.open(`/portal/?r=${Date.now()}#team`);
    await screen.getByRole('region', 'Convites pendentes').getByRole('listitem').filter({ hasText: email })
      .getByRole('button', `Cancelar convite de ${nome}`).tap();
    const confirmar = screen.getByRole('dialog', 'Cancelar convite');
    await confirmar.getByRole('button', 'Cancelar convite').tap();
    await expect(confirmar).toBeHidden();
    await expect(screen.getByRole('region', 'Convites pendentes').getByRole('listitem').filter({ hasText: email })).toHaveCount(0);
    await app.open(paginaDoConvite(novo));
    const cancelado = screen.getByRole('heading', { level: 1 });
    await expect(cancelado).toHaveText('Este convite foi cancelado');
    await cancelado.scrollIntoView();
    await agent.assert('o título grande diz "Este convite foi cancelado"');

    // Expirado (o operador local vence o convite), com a página em espanhol.
    await app.open(`/portal/?r=${Date.now()}#team`);
    const unidade = await browser.evaluate(async () => ((await (await fetch('/v1/portal/snapshot', { credentials: 'include' })).json()).dados?.units ?? [])
      .find((u: any) => String(u.name).startsWith('Cozinha local de teste'))?.id as string);
    const vencido = `vera.vencido.${onde}.${unico()}@example.invalid`;
    await convidar(browser, { nome: `Vera Vencido ${onde}`, email: vencido, perfil: 'equipeCozinha', unidades: [{ unidadeId: unidade, modulos: ['temperaturas'] }] });
    await lembrarDeDesativar(browser, vencido);
    await vencerConvite(vencido);
    const tokenVencido = tokenDoLink(await linkDoConvite(vencido));
    await app.open(paginaDoConvite(tokenVencido));
    const expirou = screen.getByRole('heading', { level: 1 });
    await expect(expirou).toHaveText('Este convite expirou');
    await expect(screen.getByText('Convite expirado', { exact: true })).toBeVisible();
    await expirou.scrollIntoView();
    await capturar(app, `expirado-${onde}`);
    await agent.assert('o título grande diz "Este convite expirou" e há um selo "Convite expirado"');
    await app.open(paginaDoConvite(tokenVencido, 'es'));
    await expect(screen.getByRole('heading', { level: 1 })).toHaveText('Esta invitación venció');
    await expect(screen.getByRole('button', 'ES')).toHaveAttribute('aria-pressed', 'true');
    // Link que não existe: inválido, sem dizer nada de ninguém.
    await app.open(paginaDoConvite('x'.repeat(43)));
    await expect(screen.getByRole('heading', { level: 1 })).toHaveText('Link de convite inválido');
  });
});
