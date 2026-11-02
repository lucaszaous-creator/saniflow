import { afterEach, describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { readFile } from 'node:fs/promises';
import { desativarEquipeTemporaria, lembrarDeDesativar } from './apoio/equipe-temporaria.ts';

// Auditoria pré-liberação de cadastros (01/11/2026), pelo caminho real: não há
// autocadastro público. (a) O visitante pede a avaliação na landing
// ("Solicitar acesso", #contato). (b) A gestão (sessão rt) cadastra um membro
// em "Equipe e membros" (POST /v1/portal/membros) e esse membro entra pela
// primeira vez, chega à unidade liberada e vê só os módulos dele. Negativos:
// e-mail já cadastrado, senha fraca e CNPJ inválido no cadastro de unidade.
// O Jev confere um fato visível por tela; os campos são passos `screen`
// exatos (o Jev não digita).
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const comJev = { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY: o Jev confere a tela' } : {}) };
const ESTADO = 'tmp/localhost/e2e-state.json';
const SENHA_INICIAL = 'Inicial-Cozinha!2026';
const SENHA_NOVA = 'Minha-Senha-Caio!2026';

const alvo = async (browser: any) => ((await browser.evaluate(() => window.innerWidth)) > 900 ? 'desktop' : 'celular');
const unico = () => Math.random().toString(36).slice(2, 7);
const contasNoServidor = async () => (JSON.parse(await readFile(ESTADO, 'utf8')).users ?? []).length as number;

// Quem o teste cadastrou sai da equipe ao fim (vaga do plano compartilhada pela suíte).
afterEach(desativarEquipeTemporaria);

describe('auditoria de cadastro', { tags: ['portal', 'site'] }, () => {
  test('visitante: "Solicitar acesso" leva ao formulário, que envia e mostra a confirmação', comJev, async ({ app, screen, agent, browser }) => {
    await browser.emulateMedia({ reducedMotion: 'reduce' });
    await app.open('/');
    if ((await alvo(browser)) === 'celular') {
      await screen.getByRole('button', 'Abrir menu').tap();
      await screen.getByRole('navigation', 'Navegação móvel').getByRole('link', 'Solicitar acesso').tap();
    } else {
      await screen.getByRole('banner').getByRole('link', 'Solicitar acesso').tap();
    }
    await expect(browser).toHaveURL(/#contato$/);
    // O título é conferido exato; o Jev fica só na confirmação, o fato novo da tela
    // (na landing do celular cada pergunta ao Jev leva ~85 s e duas estouravam o tempo do teste).
    await expect(screen.getByText('Solicitar acesso de avaliação', { exact: true })).toBeVisible();

    const antes = await contasNoServidor();
    const emailVisitante = `visitante.${unico()}@example.invalid`;
    await screen.getByRole('textbox', 'Nome').fill('Visitante Auditoria');
    await screen.getByRole('textbox', 'E-mail profissional').fill(emailVisitante);
    await screen.getByRole('textbox', 'Empresa ou consultoria').fill('Cozinha Auditoria');
    await screen.getByRole('button', 'Solicitar acesso de avaliação').tap();
    // B2: o pedido vai para a API (POST /v1/web/pedido-acesso), que guarda e avisa
    // por e-mail; nenhuma conta nasce do pedido.
    const enviado = browser.locator('#contact-form .form-sent[role="status"]');
    await expect(enviado).toContainText('Recebemos o seu pedido.');
    await expect(screen.getByRole('alert')).toBeHidden();
    const pedidos = JSON.parse(await readFile(ESTADO, 'utf8')).pedidosDeAcesso ?? [];
    expect(JSON.stringify(pedidos).includes(emailVisitante), 'o pedido chegou ao servidor').toBe(true);
    expect(await contasNoServidor()).toBe(antes);
    await enviado.scrollIntoView();
    await agent.assert('aparece a mensagem "Recebemos o seu pedido."');
  });

  test('a gestão cadastra um membro da cozinha, que entra pela primeira vez na unidade certa e vê só o módulo dele', { ...comJev, session: 'rt' }, async ({ app, screen, agent, browser }) => {
    // 1. Cadastro do membro (Equipe e membros).
    await app.open(`/portal/?r=${Date.now()}#team`);
    const onde = await alvo(browser);
    const sufixo = `${onde}.${unico()}`;
    const nome = `Caio Auditoria ${sufixo}`;
    const email = `caio.${sufixo}@example.invalid`;
    await screen.getByRole('button', 'Cadastrar membro').tap();
    const cadastro = screen.getByRole('dialog', 'Cadastrar membro');
    await cadastro.getByRole('textbox', 'Nome completo').fill(nome);
    await expect(cadastro.getByRole('combobox', 'Perfil')).toHaveValue('equipeCozinha');
    const unidade = await browser.evaluate(() => [...document.querySelectorAll('dialog[open] .member-unit-label')]
      .map((n) => (n.textContent ?? '').trim()).find((t) => t.startsWith('Cozinha local de teste')) ?? '');
    expect(unidade, 'a unidade local de teste aparece no cadastro').not.toBe('');
    const grupo = browser.locator('dialog[open] [data-member-unit]').filter({ hasText: unidade });
    await grupo.getByRole('checkbox', unidade).check();
    // Só Temperaturas: tira os módulos que a tela marca sozinha.
    for (const modulo of ['Produção, produtos e validades', 'Visitas e checklists']) await grupo.getByRole('checkbox', modulo).uncheck();
    await expect(grupo.getByRole('checkbox', 'Temperaturas')).toBeChecked();
    const senha = cadastro.getByRole('textbox', 'Senha de teste · mínimo 12 caracteres');
    const criar = cadastro.getByRole('button', 'Criar login local');
    const erro = cadastro.getByRole('alert');

    // 1a. E-mail já cadastrado: o da própria conta da RT.
    await cadastro.getByRole('textbox', 'E-mail de acesso').fill('teste@example.invalid');
    await senha.fill(SENHA_INICIAL);
    await criar.tap();
    await expect(erro).toHaveText('Este e-mail já possui uma conta. Escolha outro e-mail.');
    await erro.scrollIntoView();
    await agent.assert('a janela "Cadastrar membro" mostra a mensagem "Este e-mail já possui uma conta. Escolha outro e-mail."');

    // 1b. Senha fraca (7 caracteres): o formulário não envia e o servidor também recusa.
    await cadastro.getByRole('textbox', 'E-mail de acesso').fill(email);
    await senha.fill('Curta1!');
    await criar.tap();
    await expect(cadastro).toBeVisible();
    expect(await browser.evaluate(() => (document.querySelector('dialog[open] input[name="senha"]') as HTMLInputElement).validity.tooShort)).toBe(true);
    const tentar = (e: string, s: string) => browser.evaluate(async ([em, se]: string[]) => {
      try { await (window as any).SaniflowPortalApi.createMember({ operacaoId: crypto.randomUUID(), nome: 'Senha Fraca', email: em, senha: se, perfil: 'responsavelTecnica', unidades: [] }); return 'aceita'; }
      catch (falha: any) { return `recusada: ${falha?.message ?? falha}`; }
    }, [e, s]);
    expect(await tentar(`curta.${sufixo}@example.invalid`, 'Curta1!')).toMatch(/^recusada/);
    // 12 caracteres só minúsculos: a política do Auth (infra/supabase/config.toml:39,
    // lower_upper_letters_digits_symbols) e a redefinição de senha recusam.
    const fracaEmail = `fraca.${sufixo}@example.invalid`;
    const fraca = await tentar(fracaEmail, 'aaaaaaaaaaaa');
    if (fraca === 'aceita') await lembrarDeDesativar(browser, fracaEmail);
    expect.soft(fraca, 'senha "aaaaaaaaaaaa" (só minúsculas) no cadastro de membro').toMatch(/^recusada/);

    // 1c. Cadastro válido.
    await senha.fill(SENHA_INICIAL);
    await criar.tap();
    await expect(cadastro).toBeHidden();
    await lembrarDeDesativar(browser, email);
    const cartao = screen.getByRole('main').getByRole('article').filter({ hasText: email });
    await expect(cartao).toBeVisible();
    await cartao.scrollIntoView();
    await agent.assert(`há um cartão de membro com o nome "${nome}" e a marca "Ativo"`);

    // 2. CNPJ inválido no cadastro de unidade (sem salvar: as unidades não se
    // apagam e o limite do plano é da suíte inteira).
    await app.open('/portal/#units');
    await screen.getByRole('button', 'Nova unidade').tap();
    const novaUnidade = screen.getByRole('dialog', 'Adicionar unidade à organização');
    await novaUnidade.getByRole('textbox', 'Nome da unidade').fill(`Cozinha Auditoria ${sufixo}`);
    await novaUnidade.getByRole('textbox', 'Município').fill('Campinas');
    await novaUnidade.getByRole('combobox', 'UF').selectOption('SP');
    await novaUnidade.getByRole('textbox', 'CNPJ (opcional)').fill('11.222.333/0001-80');
    await novaUnidade.getByRole('button', 'Salvar unidade').tap();
    const alertaCnpj = novaUnidade.getByRole('alert');
    await expect(alertaCnpj).toHaveText('CNPJ inválido: os dígitos verificadores não conferem. Confira o número ou deixe o campo vazio.');
    await alertaCnpj.scrollIntoView();
    await agent.assert('a janela "Adicionar unidade à organização" mostra a mensagem "CNPJ inválido: os dígitos verificadores não conferem"');
    // "Fica para depois" de 28/10: a UF "Não informada" barra o envio? (site/portal/portal.js:768)
    await novaUnidade.getByRole('combobox', 'UF').selectOption('Não informada');
    const ufBarrada = await browser.evaluate(() => (document.querySelector('dialog[open] select[name="state"]') as HTMLSelectElement).validity.valueMissing);
    expect.soft(ufBarrada, 'UF "Não informada" barra o envio do cadastro da unidade').toBe(false);
    await novaUnidade.getByRole('button', 'Cancelar').tap();
    await expect(novaUnidade).toBeHidden();

    // 3. Primeiro acesso do membro, no próprio navegador: sem a sessão da gestão
    // (só a cópia do navegador expira; a sessão da RT continua no servidor).
    await browser.setCookies((await browser.cookies()).map((c: any) => ({ name: c.name, value: '',
      // O Chromium só aceita, por CDP, um cookie Secure (__Host-) vindo de URL https; no localhost ele vale igual.
      url: c.secure ? 'https://localhost:4173/' : 'http://localhost:4173/', secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite, expires: 1 })));
    await app.open(`/portal/?r=${Date.now()}`);
    await expect(screen.getByRole('heading', 'Acesse sua operação')).toBeVisible();
    await screen.getByRole('textbox', 'E-mail').fill(email);
    await screen.getByRole('textbox', 'Senha').fill(SENHA_INICIAL);
    await screen.getByRole('button', 'Entrar na minha conta').tap();
    // 3'. Senha provisória (A3): antes do painel, a pessoa escolhe a própria senha.
    // Até trocar, o servidor recusa os dados (403 TROCA_DE_SENHA_OBRIGATORIA).
    const troca = screen.getByRole('dialog', 'Crie a sua senha');
    await expect(troca).toBeVisible();
    const antesDaTroca = await browser.evaluate(async () => {
      const r = await fetch('/v1/portal/snapshot', { credentials: 'include' });
      return { status: r.status, codigo: (await r.json().catch(() => ({}))).codigo };
    });
    expect(antesDaTroca).toEqual({ status: 403, codigo: 'TROCA_DE_SENHA_OBRIGATORIA' });
    await expect(screen.getByRole('navigation', 'Áreas do painel')).toBeHidden();
    await troca.getByLabel('Senha inicial').fill(SENHA_INICIAL);
    await troca.getByLabel('Nova senha').fill(SENHA_NOVA);
    await troca.getByLabel('Repita a nova senha').fill(SENHA_NOVA);
    await troca.getByRole('heading', 'Crie a sua senha').scrollIntoView();
    await agent.assert('há uma janela com o título "Crie a sua senha"');
    await troca.getByRole('button', 'Salvar e continuar').tap();
    await expect(troca).toBeHidden();
    await expect(screen.getByRole('navigation', 'Áreas do painel')).toBeAttached();
    await expect(screen.getByRole('heading', { level: 1 })).toContainText('Caio');
    // A senha nova chegou ao servidor: a provisória deixou de valer e a nova entra.
    const entrar = (senha: string) => browser.evaluate(async ([e, sn]: string[]) => (await fetch('/v1/web/acesso/entrar', {
      method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email: e, senha: sn }) })).status, [email, senha]);
    expect(await entrar(SENHA_INICIAL), 'a senha inicial depois da troca').toBe(401);
    expect(await entrar(SENHA_NOVA), 'a senha nova depois da troca').toBe(200);
    await agent.assert('o título grande da página é uma saudação para Caio');

    // 3a. Chega à unidade certa: só ela no seletor.
    await app.open('/portal/#temperatures');
    const foco = screen.getByRole('combobox', 'Unidade em foco');
    await expect(foco).toBeVisible();
    const opcoes = await browser.evaluate(() => [...document.querySelectorAll('select[data-unit-context] option')].map((o) => (o.textContent ?? '').trim()));
    expect(opcoes.length).toBe(2);
    expect(opcoes[1].startsWith(`${unidade} · `)).toBe(true);
    await foco.scrollIntoView();
    await agent.assert('o campo "Unidade em foco" mostra a opção "Todas as unidades autorizadas"');

    // 3b. Vê só o módulo dele: Temperaturas sim; Validades e lotes e Rotinas
    // e check-ins (visitas) não, porque não foram liberados.
    const menu = screen.getByRole('navigation', 'Áreas do painel');
    await expect(menu.getByRole('button', 'Temperaturas', { exact: false })).toBeAttached();
    expect.soft(await menu.getByRole('button', 'Validades e lotes', { exact: false }).count(), 'menu mostra "Validades e lotes" sem o módulo').toBe(0);
    expect.soft(await menu.getByRole('button', 'Rotinas e check-ins', { exact: false }).count(), 'menu mostra "Rotinas e check-ins" sem o módulo').toBe(0);
    // O servidor não manda os lotes (módulo validades) nem as visitas a quem não tem o módulo.
    const semModulo = await browser.evaluate(async () => {
      const d = (await (await fetch('/v1/portal/snapshot', { credentials: 'include' })).json()).dados ?? {};
      return { lotes: (d.lots ?? []).length, visitas: (d.routines ?? []).length };
    });
    expect(semModulo).toEqual({ lotes: 0, visitas: 0 });
    if ((await alvo(browser)) === 'celular') await screen.getByRole('button', 'Abrir navegação').tap();
    await menu.getByRole('button', 'Temperaturas', { exact: false }).scrollIntoView();
    await agent.assert('o menu lateral mostra o item "Temperaturas"');
  });
});
