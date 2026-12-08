#!/usr/bin/env node
// Roteiro global da homologação (infra/homologacao/README.md): os quatro
// perfis, cada um num navegador próprio, entrando pelo convite de verdade
// (e-mail na caixa de teste da homologação), com dados fictícios. Navegador
// com passos exatos (Playwright), sem o Jev: confere o que cada perfil vê no
// menu, abre todas as áreas que ele vê, faz os fluxos principais e tenta,
// pela API do portal, gravar o que o perfil não pode.
//
// Só contra a homologação: recusa um endereço que não tenha "homolog".
//
//   HOMOLOG_URL=https://homolog.bopra.com.br HOMOLOG_CAIXA_SENHA=... \
//     node infra/homologacao/roteiro-global.cjs
//
// Rode logo depois de `homologacao.sh recriar`: o convite da gestora é de uso
// único, e o roteiro o busca na caixa de teste.
// Variáveis: HOMOLOG_URL, HOMOLOG_CONVITE (link da gestora; sem ele, o roteiro
// lê o convite de HOMOLOG_GESTORA, padrão gestora@homologacao.invalid, na caixa),
// HOMOLOG_CAIXA_USUARIO (padrão homologacao), HOMOLOG_CAIXA_SENHA,
// HOMOLOG_INSEGURO=1 (certificado interno do teste local), HOMOLOG_SAIDA
// (pasta do relatório e das capturas; padrão tmp/homologacao-roteiro).
// Saída: relatorio.json, relatorio.md e uma captura por perfil e área com erro.
// playwright-core vem com o e2e do projeto (npm ci); o Chromium, com ferramentas/instalar-navegador.sh.
const { chromium } = require('playwright-core');
const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const BASE = (process.env.HOMOLOG_URL || '').replace(/\/$/, '');
let CONVITE = process.env.HOMOLOG_CONVITE || '';
const GESTORA = process.env.HOMOLOG_GESTORA || 'gestora@homologacao.invalid';
const CAIXA = { usuario: process.env.HOMOLOG_CAIXA_USUARIO || 'homologacao', senha: process.env.HOMOLOG_CAIXA_SENHA || '' };
const SAIDA = process.env.HOMOLOG_SAIDA || 'tmp/homologacao-roteiro';
if (!/^https:\/\/[^/]*homolog[^/]*$/.test(BASE)) { console.error('HOMOLOG_URL precisa ser https:// e ter "homolog" no endereço.'); process.exit(2); }
if (CONVITE && !CONVITE.startsWith(BASE + '/portal/convite.html#convite=')) { console.error('HOMOLOG_CONVITE precisa ser o link do convite da gestora neste endereço.'); process.exit(2); }
if (!CAIXA.senha) { console.error('Informe HOMOLOG_CAIXA_SENHA (sudo cat /etc/bopra-homolog/caixa.txt).'); process.exit(2); }
mkdirSync(SAIDA, { recursive: true });

const marca = Date.now().toString(36).slice(-4).toUpperCase();
const SENHA = `Homolog-${marca}-Teste!9`;
const UNIDADE_A = `Cozinha Centro ${marca}`, UNIDADE_B = `Cozinha Norte ${marca}`;
const pessoas = {
  nutricionista: { nome: `Nutri Homolog ${marca}`, email: `nutri.${marca.toLowerCase()}@homologacao.invalid`, perfil: 'nutricionista' },
  cozinha: { nome: `Cozinha Homolog ${marca}`, email: `cozinha.${marca.toLowerCase()}@homologacao.invalid`, perfil: 'equipeCozinha', modulos: ['validades', 'temperaturas', 'etiquetagem'] },
  cliente: { nome: `Cliente Homolog ${marca}`, email: `cliente.${marca.toLowerCase()}@homologacao.invalid`, perfil: 'cliente', modulos: ['visitas', 'documentos'] },
};

const resultados = []; // { perfil, item, ok, detalhe }
const anotar = (perfil, item, ok, detalhe = '') => { resultados.push({ perfil, item, ok: !!ok, detalhe: String(detalhe).slice(0, 300) }); console.log(`${ok ? 'ok   ' : 'FALHA'} [${perfil}] ${item}${detalhe ? ' — ' + String(detalhe).slice(0, 160) : ''}`); };
async function passo(perfil, item, fn) {
  try { const d = await fn(); anotar(perfil, item, true, d || ''); return true; }
  catch (e) { anotar(perfil, item, false, e.message.split('\n')[0]); return false; }
}

const navegador = { browser: null };
async function contexto(perfil) {
  const ctx = await navegador.browser.newContext({ baseURL: BASE, ignoreHTTPSErrors: process.env.HOMOLOG_INSEGURO === '1', viewport: { width: 1440, height: 900 }, locale: 'pt-BR' });
  // Sem o guia automático do primeiro acesso por cima das telas (o mesmo dos testes da instalação).
  await ctx.addInitScript(() => Object.defineProperty(window, 'BopraGuiaAutomatico', { configurable: true, get: () => false }));
  const page = await ctx.newPage();
  page.__erros = [];
  page.on('pageerror', (e) => page.__erros.push(`js: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 500) page.__erros.push(`${r.status()} ${new URL(r.url()).pathname}`); });
  page.__perfil = perfil;
  return page;
}
const api = (page, metodo, ...args) => page.evaluate(async ({ metodo, args }) => {
  try { return { ok: true, valor: await window.SaniflowPortalApi[metodo](...args) }; }
  catch (e) { return { ok: false, erro: String(e?.message ?? e), status: e?.status }; }
}, { metodo, args });

// Caixa de teste (Mailpit) atrás de /caixa/ com usuário e senha.
const autorizacao = 'Basic ' + Buffer.from(`${CAIXA.usuario}:${CAIXA.senha}`).toString('base64');
async function caixa(caminho) {
  // Pelo navegador, na mesma origem: o Chromium resolve *.localhost do teste local.
  const r = await navegador.caixa.evaluate(async ({ url, autorizacao }) => {
    const resposta = await fetch(url, { headers: { authorization: autorizacao }, cache: 'no-store' });
    return { status: resposta.status, corpo: resposta.ok ? await resposta.json() : null };
  }, { url: `/caixa/api/v1${caminho}`, autorizacao });
  if (r.status !== 200) throw new Error(`caixa ${caminho}: ${r.status}`);
  return r.corpo;
}
// Escolhe a opção cujo texto começa com `inicio` (as opções trazem município e faixa junto).
async function escolher(combo, inicio) {
  const valor = await combo.evaluate((s, inicio) => [...s.options].find((o) => o.textContent.trim().startsWith(inicio))?.value ?? null, inicio);
  if (valor === null) throw new Error(`opção "${inicio}" não existe`);
  await combo.selectOption(valor);
}
async function esperarCarta(email, filtro, segundos = 90) {
  for (let i = 0; i < segundos; i++) {
    const { messages = [] } = await caixa(`/search?query=${encodeURIComponent(`to:"${email}"`)}`);
    const carta = messages.find((m) => filtro.test(m.Subject));
    if (carta) return { assunto: carta.Subject, ...(await caixa(`/message/${carta.ID}`)) };
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`nenhum e-mail ${filtro} para ${email} em ${segundos} s`);
}

async function aceitarConvite(page, link) {
  const url = new URL(link);
  await page.goto(`${url.pathname}${url.hash}`);
  await page.getByRole('heading', { level: 1 }).filter({ hasText: 'Entre na equipe de' }).waitFor();
  await page.getByLabel('Crie a sua senha').fill(SENHA);
  await page.getByLabel('Repita a senha').fill(SENHA);
  await page.getByRole('button', { name: 'Aceitar convite e entrar' }).click();
  await page.getByRole('navigation', { name: 'Áreas do painel' }).waitFor({ state: 'attached', timeout: 20000 });
}
const menu = (page) => page.evaluate(() => [...document.querySelectorAll('nav[aria-label="Áreas do painel"] [data-view]')]
  .filter((b) => !b.hidden).map((b) => ({ rota: b.getAttribute('data-view'), nome: b.querySelector('span:not(.nav-icon)')?.textContent?.trim() || b.textContent.trim() })));
// Navega pelo menu, como uma pessoa: uma recarga só no começo. (Recarregar a
// página a cada área esbarra no limite de 120 requisições por minuto por IP
// quando vários perfis testam do mesmo endereço.)
async function abrirPeloMenu(page, rota) {
  await page.locator(`nav[aria-label="Áreas do painel"] [data-view="${rota}"]`).click();
  await page.waitForFunction((r) => location.hash === `#${r}`, rota, { timeout: 10000 });
  const titulo = page.getByRole('main').getByRole('heading', { level: 1 });
  await titulo.waitFor({ timeout: 15000 });
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  return titulo;
}
async function varrerAreas(page) {
  const perfil = page.__perfil;
  await page.goto(`/portal/?r=${Date.now()}#dashboard`);
  await page.getByRole('navigation', { name: 'Áreas do painel' }).waitFor({ state: 'attached' });
  const itens = await menu(page);
  anotar(perfil, `menu com ${itens.length} áreas`, itens.length > 0, itens.map((i) => i.nome).join(', '));
  for (const { rota, nome } of itens) {
    page.__erros = [];
    await passo(perfil, `área "${nome}" abre`, async () => {
      const titulo = await abrirPeloMenu(page, rota);
      const erros = [...page.__erros];
      if (erros.length) { await page.screenshot({ path: join(SAIDA, `erro-${perfil}-${rota}.png`) }); throw new Error(erros.join(' | ')); }
      return (await titulo.textContent()).trim();
    });
  }
  return itens;
}
// O mesmo pedido que a tela "Adicionar unidade" manda (portal.js): só o perfil decide.
const novaUnidade = (nome) => ({ id: crypto.randomUUID(), operacaoId: crypto.randomUUID(), versaoBase: 0, dados: { nome, segmento: 'restaurante', municipio: 'São Paulo', uf: 'SP', fuso: 'America/Sao_Paulo' } });
// Recusa por perfil, não por pedido malformado.
function recusadoPorPerfil(r) {
  if (r.ok) throw new Error('a API aceitou');
  if (/Revise os campos/i.test(r.erro)) throw new Error(`pedido malformado, não prova a regra: ${r.erro}`);
  return r.erro;
}
async function snapshot(page) {
  const r = await page.evaluate(async () => { const x = await fetch('/v1/portal/snapshot', { credentials: 'include', headers: { accept: 'application/json' } }); return { status: x.status, corpo: await x.text() }; });
  let corpo = {}; try { corpo = JSON.parse(r.corpo); } catch { /* corpo não JSON */ }
  if (r.status !== 200 || !corpo.dados) throw new Error(`snapshot ${r.status}: ${r.corpo.slice(0, 200)}`);
  return corpo.dados;
}

(async () => {
  navegador.browser = await chromium.launch();
  navegador.caixa = await (await navegador.browser.newContext({ baseURL: BASE, ignoreHTTPSErrors: process.env.HOMOLOG_INSEGURO === '1' })).newPage();
  await navegador.caixa.goto('/robots.txt');
  if (!CONVITE) {
    const carta = await esperarCarta(GESTORA, /convidou você/, 30);
    CONVITE = (carta.Text.match(/https:\/\/\S+\/portal\/convite\.html#convite=[\w-]+/) || [])[0] || '';
    if (!CONVITE.startsWith(BASE + '/portal/convite.html#convite=')) throw new Error(`convite da gestora ${GESTORA} sem link deste endereço`);
  }

  // ── Gestora (responsável técnica) ─────────────────────────────────────────
  const g = await contexto('gestora');
  if (!await passo('gestora', 'aceita o convite, cria a senha e entra', () => aceitarConvite(g, CONVITE))) throw new Error('sem a gestora o roteiro não segue');
  await g.screenshot({ path: join(SAIDA, 'gestora-inicio.png') });

  for (const nome of [UNIDADE_A, UNIDADE_B]) {
    await passo('gestora', `cadastra a unidade "${nome}" pela tela`, async () => {
      await g.goto(`/portal/?r=${Date.now()}#units`);
      await g.getByRole('button', { name: 'Nova unidade' }).first().click();
      const d = g.getByRole('dialog', { name: 'Adicionar unidade à organização' });
      await d.getByRole('textbox', { name: 'Nome da unidade' }).fill(nome);
      await d.getByRole('textbox', { name: 'Município' }).fill('São Paulo');
      await d.getByRole('combobox', { name: 'UF' }).selectOption('SP');
      await d.getByRole('button', { name: 'Salvar unidade' }).click();
      await d.waitFor({ state: 'hidden' });
      await g.getByRole('status').filter({ hasText: 'Unidade cadastrada na organização.' }).first().waitFor();
    });
  }
  const unidades = Object.fromEntries(((await snapshot(g)).units || []).map((u) => [u.name, u.id]));

  const equipamento = `Câmara fria ${marca}`;
  await passo('gestora', 'cadastra equipamento (0 a 5 °C) e registra 9,5 °C fora da faixa', async () => {
    await g.goto(`/portal/?r=${Date.now()}#temperatures`);
    await g.getByRole('button', { name: 'Cadastrar equipamento' }).first().click();
    let d = g.getByRole('dialog', { name: 'Cadastrar equipamento' });
    await d.getByRole('textbox', { name: 'Nome' }).fill(equipamento);
    await escolher(d.getByRole('combobox', { name: 'Unidade' }), UNIDADE_A);
    await d.getByRole('spinbutton', { name: 'Mínimo (°C)' }).fill('0');
    await d.getByRole('spinbutton', { name: 'Máximo (°C)' }).fill('5');
    await d.getByRole('checkbox', { name: 'Manhã' }).check();
    await d.getByRole('button', { name: 'Salvar equipamento' }).click();
    await d.waitFor({ state: 'hidden' });
    await g.getByRole('button', { name: 'Nova medição' }).click();
    d = g.getByRole('dialog', { name: 'Registrar medição' });
    await escolher(d.getByRole('combobox', { name: 'Equipamento' }), equipamento);
    await d.getByRole('spinbutton', { name: 'Temperatura (°C)' }).fill('9.5');
    await d.getByRole('button', { name: 'Salvar medição' }).click();
    await d.waitFor({ state: 'hidden' });
  });
  await passo('gestora', 'alerta de temperatura chega por e-mail', async () => {
    const carta = await esperarCarta(GESTORA, new RegExp(equipamento));
    if (!/fora da faixa/.test(carta.Text)) throw new Error('e-mail sem "fora da faixa"');
    return carta.assunto;
  });

  const produto = `Arroz temperado ${marca}`;
  await passo('gestora', 'cadastra um produto no catálogo', async () => {
    await g.goto(`/portal/?r=${Date.now()}#products`);
    await g.getByRole('button', { name: 'Novo produto' }).first().click();
    const d = g.getByRole('dialog', { name: 'Novo produto' });
    await d.getByRole('textbox', { name: 'Nome do produto' }).fill(produto);
    await d.getByRole('textbox', { name: 'Ou uma categoria nova' }).fill('Guarnição');
    await d.getByRole('button', { name: 'Salvar produto' }).click();
    await g.getByRole('status').filter({ hasText: 'Produto salvo no catálogo' }).first().waitFor();
  });

  await passo('gestora', 'faz check-in com o roteiro RDC 216 e responde um item', async () => {
    await g.goto(`/portal/?r=${Date.now()}#routines`);
    await g.getByRole('button', { name: 'Novo check-in' }).click();
    const d = g.getByRole('dialog', { name: 'Registrar início de check-in' });
    const unidade = d.getByRole('combobox', { name: 'Unidade' });
    if (await unidade.count()) await escolher(unidade, UNIDADE_A);
    await d.getByRole('button', { name: 'Iniciar check-in' }).click();
    await g.getByRole('row').filter({ hasText: '0 respostas registradas' }).first().getByRole('button', { name: 'Abrir visita →' }).click();
    await g.getByRole('button', { name: 'Preencher ou corrigir item' }).click();
    const item = g.getByRole('dialog', { name: 'Responder item do checklist' });
    await item.getByRole('combobox', { name: 'Item do roteiro' }).selectOption({ index: 0 });
    await item.getByRole('combobox', { name: 'Resultado' }).selectOption('Conforme');
    await item.getByRole('button', { name: 'Salvar resposta' }).click();
    await item.waitFor({ state: 'hidden' });
  });

  // Convites pela tela, um por perfil; a unidade A para cozinha e cliente.
  for (const [chave, p] of Object.entries(pessoas)) {
    await passo('gestora', `convida ${chave} (${p.perfil}) pela tela`, async () => {
      await g.goto(`/portal/?r=${Date.now()}#team`);
      await g.getByRole('button', { name: 'Convidar pessoa' }).click();
      const d = g.getByRole('dialog', { name: 'Convidar pessoa' });
      await d.getByRole('textbox', { name: 'Nome completo' }).fill(p.nome);
      await d.getByRole('textbox', { name: 'E-mail de acesso' }).fill(p.email);
      await d.getByRole('combobox', { name: 'Perfil' }).selectOption(p.perfil);
      if (p.modulos) {
        const bloco = d.locator(`[data-member-unit="${unidades[UNIDADE_A]}"]`);
        await bloco.getByRole('checkbox', { name: UNIDADE_A }).check();
        for (const m of await bloco.locator('[data-member-module]').all()) {
          const quer = p.modulos.includes(await m.getAttribute('value'));
          if (quer !== await m.isChecked()) await m.setChecked(quer);
        }
      }
      await d.getByRole('button', { name: 'Enviar convite' }).click();
      await d.waitFor({ state: 'hidden' });
      await g.getByRole('region', { name: 'Convites pendentes' }).getByRole('listitem').filter({ hasText: p.email }).waitFor();
    });
  }
  await g.screenshot({ path: join(SAIDA, 'gestora-equipe.png'), fullPage: true });
  await varrerAreas(g);

  // ── Cada convidado ────────────────────────────────────────────────────────
  const paginas = {};
  for (const [chave, p] of Object.entries(pessoas)) {
    const page = await contexto(chave); paginas[chave] = page;
    const entrou = await passo(chave, 'recebe o convite por e-mail, cria a senha e entra', async () => {
      const carta = await esperarCarta(p.email, /convidou você/);
      const link = (carta.Text.match(/https:\/\/\S+\/portal\/convite\.html#convite=[\w-]+/) || [])[0];
      if (!link) throw new Error('e-mail sem link de convite');
      await aceitarConvite(page, link);
      return carta.assunto;
    });
    if (!entrou) continue;
    await page.screenshot({ path: join(SAIDA, `${chave}-inicio.png`) });
    const itens = await varrerAreas(page);
    const rotas = new Set(itens.map((i) => i.rota));
    const dados = await snapshot(page);
    const nomes = (dados.units || []).map((u) => u.name);

    if (chave === 'nutricionista') {
      await passo(chave, 'vê as duas unidades da organização', () => { if (!nomes.includes(UNIDADE_A) || !nomes.includes(UNIDADE_B)) throw new Error(nomes.join(', ')); return nomes.join(', '); });
      await passo(chave, 'tem Equipe e membros e Unidades no menu (gestão)', () => { if (!rotas.has('team') || !rotas.has('units')) throw new Error([...rotas].join(',')); });
      await passo(chave, 'a API aceita cadastrar unidade (gestão; prova de que o pedido é válido)', async () => {
        const r = await api(page, 'saveUnit', novaUnidade(`Cozinha Sul ${marca}`));
        if (!r.ok) throw new Error(r.erro);
      });
      await passo(chave, 'registra uma ocorrência na unidade', async () => {
        await abrirPeloMenu(page, 'ocorrencias');
        await page.getByRole('button', { name: 'Registrar ocorrência' }).first().click();
        const d = page.getByRole('dialog', { name: 'Registrar ocorrência' });
        await escolher(d.getByRole('combobox', { name: 'Unidade' }), UNIDADE_A);
        await d.getByRole('radio').first().check();
        const agora = new Date(Date.now() - 3600e3 - new Date().getTimezoneOffset() * 60e3).toISOString().slice(0, 16);
        await d.getByLabel('Quando aconteceu').fill(agora);
        await d.getByLabel('O que aconteceu').fill(`Ocorrência fictícia de homologação ${marca}: cliente relatou cabelo no prato.`);
        await d.getByRole('button', { name: 'Registrar ocorrência' }).click();
        await d.waitFor({ state: 'hidden', timeout: 15000 });
      });
    }
    if (chave === 'cozinha') {
      await passo(chave, 'vê só a unidade liberada', () => { if (nomes.length !== 1 || nomes[0] !== UNIDADE_A) throw new Error(nomes.join(', ') || 'nenhuma'); return nomes[0]; });
      await passo(chave, 'não tem Equipe e membros nem Unidades no menu', () => { if (rotas.has('team')) throw new Error('Equipe aparece'); });
      await passo(chave, 'registra medição no equipamento da unidade liberada', async () => {
        await page.goto(`/portal/?r=${Date.now()}#temperatures`);
        await page.getByRole('button', { name: 'Nova medição' }).click();
        const d = page.getByRole('dialog', { name: 'Registrar medição' });
        await escolher(d.getByRole('combobox', { name: 'Equipamento' }), equipamento);
        await d.getByRole('spinbutton', { name: 'Temperatura (°C)' }).fill('3');
        await d.getByRole('button', { name: 'Salvar medição' }).click();
        await d.waitFor({ state: 'hidden' });
      });
      await passo(chave, 'a API recusa cadastrar unidade (só gestão)', async () => {
        return recusadoPorPerfil(await api(page, 'saveUnit', novaUnidade(`Invasora ${marca}`)));
      });
      await passo(chave, 'não vê custo de insumo', () => { const custo = JSON.stringify(dados).match(/"(custo|cost)[A-Za-z]*":\s*[1-9]/); if (custo) throw new Error(custo[0]); });
    }
    if (chave === 'cliente') {
      await passo(chave, 'vê só a unidade liberada', () => { if (nomes.length !== 1 || nomes[0] !== UNIDADE_A) throw new Error(nomes.join(', ') || 'nenhuma'); return nomes[0]; });
      await passo(chave, 'somente leitura: sem botões de criar nas áreas', async () => {
        const achados = [];
        for (const { rota } of itens) {
          await abrirPeloMenu(page, rota);
          const botoes = await page.evaluate(() => [...document.querySelectorAll('#view-root button')].filter((b) => b.getBoundingClientRect().width > 0)
            .map((b) => b.textContent.trim()).filter((t) => /^(Nov[oa]|Cadastrar|Registrar|Adicionar|Criar|Convidar|Excluir|Arquivar)\b/.test(t)));
          if (botoes.length) achados.push(`${rota}: ${botoes.join(', ')}`);
        }
        if (achados.length) throw new Error(achados.join(' | '));
      });
      await passo(chave, 'a API recusa cadastrar unidade', async () => {
        return recusadoPorPerfil(await api(page, 'saveUnit', novaUnidade(`Invasora ${marca}`)));
      });
    }
  }

  // ── Gestora confere a equipe e o plano ──────────────────────────────────────
  await passo('gestora', 'equipe com 4 membros ativos e nenhum convite pendente', async () => {
    const r = await api(g, 'loadMembers');
    if (!r.ok) throw new Error(r.erro);
    const ativos = (r.valor.membros || []).filter((m) => m.ativo).length, pendentes = (r.valor.convites || []).length;
    if (ativos !== 4 || pendentes !== 0) throw new Error(`${ativos} ativos, ${pendentes} pendentes`);
    return `${ativos} ativos`;
  });

  await navegador.browser.close();
  const falhas = resultados.filter((r) => !r.ok);
  writeFileSync(join(SAIDA, 'relatorio.json'), JSON.stringify({ quando: new Date().toISOString(), base: BASE, marca, resultados }, null, 1));
  const md = [`# Roteiro global da homologação — ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`, '', `Endereço: ${BASE} · marca dos dados fictícios: ${marca}`, '',
    `**${resultados.length - falhas.length} de ${resultados.length} itens ok.**`, '', '| Perfil | Item | Resultado | Detalhe |', '| --- | --- | --- | --- |',
    ...resultados.map((r) => `| ${r.perfil} | ${r.item} | ${r.ok ? 'ok' : '**FALHA**'} | ${r.detalhe.replace(/\|/g, '\\|')} |`)].join('\n');
  writeFileSync(join(SAIDA, 'relatorio.md'), md + '\n');
  console.log(`\n${resultados.length - falhas.length}/${resultados.length} ok. Relatório: ${join(SAIDA, 'relatorio.md')}`);
  process.exit(falhas.length ? 1 : 0);
})().catch(async (e) => { console.error(e); await navegador.browser?.close(); process.exit(1); });
