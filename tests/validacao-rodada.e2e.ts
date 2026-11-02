import { describe, test } from '@e2e-dev/web';
import { credentials, expect } from 'e2e';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { liberarSenhaProvisoria } from './apoio/troca-de-senha.ts';

// Validação, no navegador, dos achados da rodada de testes de 28/10/2026
// (docs/rodada-de-testes-2026-10-28.md) que o portal mostra. Cada caso
// reproduz o achado como uma pessoa faria e grava em
// .e2e/validacao-rodada.json se ele foi "confirmado" (o problema aparece) ou
// "não reproduzido" (não aparece, ou não aparece mais depois da correção). Os testes passam nos dois casos: o que eles
// garantem é que a observação foi feita; o veredito fica no arquivo e no MD.
// O que só o banco de verdade mostra está em tests-infra/validacao-rodada.e2e.ts.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const comJev = { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY: o Jev confere a tela' } : {}) };
const ARQUIVO = '.e2e/validacao-rodada.json';

type Caso = { teste: number; achado: string; situacao: 'confirmado' | 'não reproduzido'; evidencia: string };
async function registrar(id: string, caso: Caso) {
  await mkdir('.e2e', { recursive: true });
  let atual: Record<string, Caso> = {};
  try { atual = JSON.parse(await readFile(ARQUIVO, 'utf8')); } catch { /* primeira entrada */ }
  atual[id] = caso;
  await writeFile(ARQUIVO, JSON.stringify(atual, null, 2));
}

const alvo = async (browser: { evaluate<T>(fn: () => T): Promise<T> }) =>
  (await browser.evaluate(() => window.innerWidth)) > 900 ? 'desktop' : 'celular';

async function novoEquipamento(screen: any, browser: any, nome: string, minimo: string, maximo: string) {
  await screen.getByRole('button', 'Cadastrar equipamento').tap();
  const dialogo = screen.getByRole('dialog', 'Cadastrar equipamento');
  const unidade = await browser.evaluate(() => [...document.querySelectorAll('dialog[open] select[name="unit"] option')]
    .map((o) => o.textContent?.trim() ?? '').find((t) => t.startsWith('Cozinha local de teste')) ?? '');
  if (unidade) await dialogo.getByRole('combobox', 'Unidade').selectOption(unidade);
  await dialogo.getByRole('textbox', 'Nome').fill(nome);
  await dialogo.getByRole('spinbutton', 'Mínimo (°C)').fill(minimo);
  await dialogo.getByRole('spinbutton', 'Máximo (°C)').fill(maximo);
  await dialogo.getByRole('checkbox', 'Manhã').check();
  await dialogo.getByRole('button', 'Salvar equipamento').tap();
  await expect(dialogo).toBeHidden();
}
async function abrirMedicao(screen: any, browser: any, equipamento: string, valor: string) {
  await screen.getByRole('button', 'Nova medição').tap();
  const dialogo = screen.getByRole('dialog', 'Registrar medição');
  const opcao = await browser.evaluate((nome: string) => [...document.querySelectorAll('dialog[open] select[name="equipment"] option')]
    .map((o) => o.textContent?.trim() ?? '').find((t) => t.startsWith(`${nome} ·`)) ?? '', equipamento);
  expect(opcao, 'opção do equipamento').not.toBe('');
  await dialogo.getByRole('combobox', 'Equipamento').selectOption(opcao);
  await dialogo.getByRole('spinbutton', 'Temperatura (°C)').fill(valor);
  return dialogo;
}

describe('validação da rodada de testes (portal)', { tags: ['validacao', 'portal'], session: 'rt' }, () => {
  test('Teste 2, bug 2: o CSV de temperaturas não altera leitura negativa', async ({ app, screen, browser }) => {
    await app.open('/portal/#temperatures');
    const onde = await alvo(browser);
    const nome = `Congelador ${onde} ${Date.now().toString(36).slice(-4)}`;
    await novoEquipamento(screen, browser, nome, '-25', '-15');
    const dialogo = await abrirMedicao(screen, browser, nome, '-18.5');
    await dialogo.getByRole('button', 'Salvar medição').tap();
    await expect(dialogo).toBeHidden();
    const arquivo = await browser.waitForDownload(() => screen.getByRole('button', 'Exportar este recorte').tap());
    const linha = (await readFile(arquivo.absolutePath, 'utf8')).split(/\r?\n/).find((l) => l.includes(nome)) ?? '';
    expect(linha, 'linha do congelador no CSV').not.toBe('');
    const celula = linha.split(';').find((c) => /18[.,]5/.test(c)) ?? '';
    await registrar(`t2-b2-csv-negativo@${onde}`, {
      teste: 2, achado: 'CSV de temperaturas transforma -18.5 em \'-18.5',
      situacao: celula.includes("'-") ? 'confirmado' : 'não reproduzido', evidencia: `célula da leitura no CSV: ${celula}`,
    });
  });

  test('Teste 5, C1: salvar de novo depois de perder a resposta não duplica a medição', async ({ app, screen, browser }) => {
    await app.open('/portal/#temperatures');
    const onde = await alvo(browser);
    const nome = `Câmara C1 ${onde} ${Date.now().toString(36).slice(-4)}`;
    await novoEquipamento(screen, browser, nome, '0', '5');
    // A primeira gravação chega ao servidor, mas a resposta "se perde" no caminho:
    // o fetch da página espera o servidor responder e então falha, como numa queda de rede.
    await browser.evaluate(() => {
      const original = window.fetch.bind(window);
      let perdida = false;
      window.fetch = async (url: RequestInfo | URL, init?: RequestInit) => {
        const resposta = await original(url, init);
        if (!perdida && String(url).includes('/v1/portal/alteracao') && init?.method === 'POST') {
          perdida = true;
          throw new TypeError('Failed to fetch');
        }
        return resposta;
      };
    });
    const dialogo = await abrirMedicao(screen, browser, nome, '3.3');
    await dialogo.getByRole('button', 'Salvar medição').tap();
    await expect(dialogo.getByRole('alert')).toContainText('Não foi possível conectar');
    await dialogo.getByRole('button', 'Salvar medição').tap();
    await expect(dialogo).toBeHidden();
    await app.open(`/portal/?r=${Date.now()}#temperatures`);
    const linhas = screen.getByRole('row').filter({ hasText: nome }).filter({ hasText: '3,3' });
    await expect(linhas.first()).toBeVisible();
    const quantas = await linhas.count();
    await registrar(`t5-c1-resposta-perdida@${onde}`, {
      teste: 5, achado: 'reenviar a medição depois de perder a resposta cria um registro duplicado',
      situacao: quantas > 1 ? 'confirmado' : 'não reproduzido', evidencia: `${quantas} leitura(s) de 3,3 °C de "${nome}" depois de dois cliques em Salvar`,
    });
  });

  test('o Jev confere a medição do caso C1 na tela', comJev, async ({ app, agent, browser }) => {
    await app.open(`/portal/?r=${Date.now()}#temperatures`);
    const nome = `Câmara C1 ${await alvo(browser)}`;
    const registro = JSON.parse(await readFile(ARQUIVO, 'utf8'))[`t5-c1-resposta-perdida@${await alvo(browser)}`] as Caso | undefined;
    expect(registro, 'o caso C1 rodou antes').toBeTruthy();
    await app.open(`/portal/?r=${Date.now()}#temperatures`);
    await browser.evaluate((n: string) => [...document.querySelectorAll('tr')].find((tr) => tr.textContent?.includes(n))?.scrollIntoView({ block: 'center' }), nome);
    const quantas = registro!.situacao === 'confirmado' ? 'duas leituras' : 'uma leitura só';
    await agent.assert(`a lista de temperaturas mostra ${quantas} de 3,3 °C do equipamento cujo nome começa com "${nome}"`, { vision: true });
  });

  test('Teste 4: o duplo clique na assinatura manda um pedido só, e sem Idempotency-Key', async ({ app, screen, browser }) => {
    const pedidos: Array<{ plano: string; quantos: number; comChave: boolean }> = [];
    let onde = '';
    // Troca para o Profissional e volta ao Rede: os outros testes contam com o limite do Rede.
    for (const plano of ['profissional', 'rede']) {
      await app.open(`/portal/index.html?plano=${plano}#dashboard`);
      onde = await alvo(browser);
      await browser.evaluate(() => {
        const original = window.fetch.bind(window);
        (window as any).__pedidosAssinatura = [];
        window.fetch = async (url: RequestInfo | URL, init?: RequestInit) => {
          if (String(url).includes('/v1/portal/assinatura/checkout')) {
            (window as any).__pedidosAssinatura.push(new Headers(init?.headers).has('Idempotency-Key'));
          }
          return original(url, init);
        };
      });
      const assinatura = screen.getByRole('dialog');
      await assinatura.getByRole('checkbox', { name: /ativação é simulada/ }).check();
      await expect(assinatura.getByRole('button', 'Confirmar troca simulada')).toBeEnabled();
      // Dois cliques no mesmo instante, como um duplo clique nervoso.
      await browser.evaluate(() => {
        const botao = [...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent?.trim() === 'Confirmar troca simulada') as HTMLButtonElement;
        botao.click(); botao.click();
      });
      await expect(assinatura).toContainText('Nenhuma cobrança');
      const vistos = await browser.evaluate(() => (window as any).__pedidosAssinatura as boolean[]);
      pedidos.push({ plano, quantos: vistos.length, comChave: vistos.some(Boolean) });
      await assinatura.getByRole('button', 'Fechar', { exact: false }).first().tap();
    }
    const duplicou = pedidos.some((p) => p.quantos > 1);
    await registrar(`t4-duplo-clique-assinatura@${onde}`, {
      teste: 4, achado: 'o duplo clique em assinar dispara dois pedidos',
      situacao: duplicou ? 'confirmado' : 'não reproduzido', evidencia: pedidos.map((p) => `${p.plano}: ${p.quantos} pedido(s)`).join('; '),
    });
    await registrar(`t4-idempotency-key@${onde}`, {
      teste: 4, achado: 'o portal não manda Idempotency-Key no checkout',
      situacao: pedidos.every((p) => !p.comChave) ? 'confirmado' : 'não reproduzido',
      evidencia: pedidos.map((p) => `${p.plano}: ${p.comChave ? 'com' : 'sem'} Idempotency-Key`).join('; '),
    });
  });

  test('Teste 3, O2: CNPJ com dígito verificador errado é recusado na unidade; o válido é aceito', async ({ app, screen, browser }) => {
    await app.open(`/portal/?r=${Date.now()}#units`);
    const onde = await alvo(browser);
    const cartao = () => screen.getByRole('main').getByRole('article').filter({ hasText: 'Cozinha local de teste' }).first();
    await cartao().getByRole('button', 'Editar cadastro').tap();
    const dialogo = screen.getByRole('dialog', 'Editar cadastro da unidade');
    // A UF é obrigatória no formulário (o select "Não informada" barra o envio).
    await dialogo.getByRole('textbox', 'Município').fill('São Paulo');
    await dialogo.getByRole('combobox', 'UF').selectOption('SP');
    // 11.222.333/0001-81 é válido; com o último dígito trocado para 0, não.
    await dialogo.getByRole('textbox', 'CNPJ (opcional)').fill('11.222.333/0001-80');
    await dialogo.getByRole('button', 'Salvar unidade').tap();
    const alerta = dialogo.getByRole('alert');
    await expect(alerta).toBeVisible();
    const noPortal = ((await alerta.textContent()) ?? '').trim();
    // O servidor confere sozinho: o mesmo pedido, mandado direto pela API do
    // portal (sem a checagem da tela), também é recusado.
    const noServidor = await browser.evaluate(async () => {
      const r = await fetch('/v1/portal/snapshot', { credentials: 'include' });
      const unidade = ((await r.json()).dados?.units ?? []).find((u: any) => String(u.name).startsWith('Cozinha local de teste'));
      try {
        await (window as any).SaniflowPortalApi.saveUnit({ id: unidade.id, operacaoId: crypto.randomUUID(), versaoBase: unidade._version,
          dados: { nome: unidade.name, segmento: unidade.segment, fuso: unidade.timeZone, cnpj: '11222333000180' } });
        return 'aceito';
      } catch (erro: any) { return `recusado: ${erro?.message ?? erro}`; }
    });
    await registrar(`t3-o2-cnpj-digito@${onde}`, {
      teste: 3, achado: 'O2: CNPJ sem checagem do dígito verificador (portal e servidor)',
      situacao: noPortal.includes('CNPJ inválido') && noServidor.startsWith('recusado') ? 'não reproduzido' : 'confirmado',
      evidencia: `11.222.333/0001-80 no formulário: "${noPortal}"; direto na API: ${noServidor}`,
    });
    expect(noPortal).toContain('CNPJ inválido: os dígitos verificadores não conferem');
    expect(noServidor).toContain('CNPJ inválido');
    await expect(dialogo).toBeVisible();
    // Com o dígito certo, salva.
    await dialogo.getByRole('textbox', 'CNPJ (opcional)').fill('11.222.333/0001-81');
    await dialogo.getByRole('button', 'Salvar unidade').tap();
    await expect(dialogo).toBeHidden();
    await cartao().getByRole('button', 'Editar cadastro').tap();
    const reaberto = screen.getByRole('dialog', 'Editar cadastro da unidade');
    await expect(reaberto.getByRole('textbox', 'CNPJ (opcional)')).toHaveValue('11222333000181');
    await reaberto.getByRole('button', 'Cancelar').tap();
  });

  test('o Jev confere a mensagem de CNPJ inválido no formulário da unidade', comJev, async ({ app, screen, agent, browser }) => {
    await app.open(`/portal/?r=${Date.now()}#units`);
    const registro = JSON.parse(await readFile(ARQUIVO, 'utf8'))[`t3-o2-cnpj-digito@${await alvo(browser)}`] as Caso | undefined;
    expect(registro, 'o caso O2 rodou antes').toBeTruthy();
    await screen.getByRole('main').getByRole('article').filter({ hasText: 'Cozinha local de teste' }).first().getByRole('button', 'Editar cadastro').tap();
    const dialogo = screen.getByRole('dialog', 'Editar cadastro da unidade');
    await dialogo.getByRole('combobox', 'UF').selectOption('SP');
    await dialogo.getByRole('textbox', 'CNPJ (opcional)').fill('11.222.333/0001-80');
    await dialogo.getByRole('button', 'Salvar unidade').tap();
    await expect(dialogo.getByRole('alert')).toContainText('CNPJ inválido');
    await dialogo.getByRole('alert').scrollIntoView();
    await agent.assert('o formulário "Editar cadastro da unidade" está aberto e mostra a mensagem de erro "CNPJ inválido: os dígitos verificadores não conferem"', { vision: true });
    await dialogo.getByRole('button', 'Cancelar').tap();
  });
});

// Sair encerra a sessão no servidor: este caso entra com uma sessão própria
// para não derrubar a sessão "rt" que os outros arquivos reaproveitam.
describe('validação da rodada de testes (sair da conta)', { tags: ['validacao', 'portal'] }, () => {
  test('Teste 2, bug 10 e Teste 1, F1: sair encerra a sessão e não deixa os dados na página', async ({ app, screen, browser }) => {
    const rt = credentials.user('rt');
    await app.open('/portal/');
    const onde = await alvo(browser);
    await screen.getByRole('textbox', 'E-mail').fill(rt.username);
    await screen.getByRole('textbox', 'Senha').fill(rt.password);
    await screen.getByRole('button', 'Entrar na minha conta').tap();
    await expect(screen.getByRole('navigation', 'Áreas do painel')).toBeVisible();
    await app.open('/portal/#units');
    const unidade = await browser.evaluate(async () => {
      const r = await fetch('/v1/portal/snapshot', { credentials: 'include' });
      return r.ok ? ((await r.json()).dados?.units?.[0]?.name as string | undefined) ?? '' : '';
    });
    await expect(screen.getByRole('main').getByText(unidade).first()).toBeVisible();
    expect(unidade, 'unidade da conta na tela').not.toBe('');
    if (onde === 'celular') await screen.getByRole('button', 'Abrir navegação').tap();
    await screen.getByRole('button', 'Sair da conta').tap();
    await expect(screen.getByRole('button', 'Entrar na minha conta')).toBeVisible();
    const sobra = await browser.evaluate((nome: string) => (document.getElementById('portal-screen')?.textContent ?? '').includes(nome), unidade);
    await registrar(`t2-b10-dados-apos-sair@${onde}`, {
      teste: 2, achado: 'sair da conta deixa os dados da organização na página',
      situacao: sobra ? 'confirmado' : 'não reproduzido', evidencia: `"${unidade}" ${sobra ? 'continua' : 'não está mais'} no HTML do portal escondido depois de sair`,
    });
    // F1: a sessão acabou no servidor, então recarregar pede o login de novo.
    await app.open(`/portal/?r=${Date.now()}`);
    await expect(screen.getByRole('button', 'Entrar na minha conta')).toBeVisible();
    const sessao = await browser.evaluate(async () => (await fetch('/v1/web/acesso/sessao', { credentials: 'include' })).status);
    await registrar(`t1-f1-sair@${onde}`, {
      teste: 1, achado: 'F1: a sessão continua valendo depois de sair',
      situacao: sessao === 401 ? 'não reproduzido' : 'confirmado', evidencia: `GET /v1/web/acesso/sessao depois de sair: ${sessao}`,
    });
  });
});

// ---------------------------------------------------------------------------
// Teste 2, "Bugs encontrados na leitura" do site/portal/portal.js: os que o
// portal mostra no navegador (o bug 1 é código morto e fica de fora; os bugs 2
// e 10 estão acima).

// Data local do navegador, como o portal calcula (toLocalIso), daqui a `dias`.
const dataLocal = (browser: any, dias = 0): Promise<string> => browser.evaluate((n: number) => {
  const d = new Date(); d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}, dias);

// Valor de um cartão de indicador (metric-card) da área aberta.
const metrica = (browser: any, rotulo: string): Promise<string> => browser.evaluate((r: string) => [...document.querySelectorAll('#view-root .metric-card')]
  .find((c) => c.querySelector('.metric-top span')?.textContent?.trim() === r)?.querySelector('.metric-value')?.textContent?.trim() ?? '', rotulo);

async function irPara(screen: any, browser: any, area: string) {
  if ((await browser.evaluate(() => window.innerWidth)) <= 900) await screen.getByRole('button', 'Abrir navegação').tap();
  await screen.getByRole('navigation', 'Áreas do painel').getByRole('button', area, { exact: false }).tap();
}

// Escolhe, num combobox do diálogo aberto, a opção cujo texto começa com `inicio`.
async function escolherNoDialogo(browser: any, campo: string, inicio: string) {
  const rotulo = await browser.evaluate(([nome, prefixo]: string[]) => [...document.querySelectorAll(`dialog[open] select[name="${nome}"] option`)]
    .map((o) => o.textContent?.trim() ?? '').find((t) => t.startsWith(prefixo)) ?? '', [campo, inicio]);
  expect(rotulo, `opção "${inicio}" em ${campo}`).not.toBe('');
  await browser.locator(`dialog[open] select[name="${campo}"]`).selectOption({ label: rotulo });
}

async function novaUnidade(app: any, screen: any, nome: string) {
  await app.open('/portal/#units');
  await screen.getByRole('button', 'Nova unidade').tap();
  const dialogo = screen.getByRole('dialog', 'Adicionar unidade à organização');
  await dialogo.getByRole('textbox', 'Nome da unidade').fill(nome);
  await dialogo.getByRole('textbox', 'Município').fill('Campinas');
  await dialogo.getByRole('combobox', 'UF').selectOption('SP');
  await dialogo.getByRole('button', 'Salvar unidade').tap();
  await expect(dialogo).toBeHidden();
}

async function novoProduto(app: any, screen: any, browser: any, nome: string, unidade: string) {
  await app.open('/portal/#products');
  await screen.getByRole('button', 'Novo produto').tap();
  const dialogo = screen.getByRole('dialog', 'Adicionar produto');
  await dialogo.getByRole('textbox', 'Nome do produto').fill(nome);
  await escolherNoDialogo(browser, 'unit', unidade);
  await dialogo.getByRole('textbox', 'Categoria').fill('Molhos');
  await dialogo.getByRole('button', 'Salvar produto').tap();
  await expect(dialogo).toBeHidden();
}

async function novoLote(app: any, screen: any, browser: any, produto: string, preparo: string, validade: string) {
  await app.open('/portal/#lots');
  await screen.getByRole('button', 'Novo lote').tap();
  const dialogo = screen.getByRole('dialog', 'Registrar lote de produção');
  await escolherNoDialogo(browser, 'product', `${produto} ·`);
  await dialogo.getByRole('textbox', 'Data de preparo').fill(preparo);
  await dialogo.getByRole('textbox', 'Validade').fill(validade);
  await dialogo.getByRole('button', 'Salvar lote').tap();
  await expect(dialogo).toBeHidden();
}

// O relógio da página começa às 23:59 de hoje e avança quando o teste manda
// (window.__relogio, em ms), sem recarregar: é a aba que ficou aberta de um dia para o outro.
async function relogioDas2359(browser: any) {
  await browser.addInitScript(() => {
    const Real = Date;
    const agora = new Real();
    (window as any).__relogio = new Real(agora.getFullYear(), agora.getMonth(), agora.getDate(), 23, 59, 0).getTime() - agora.getTime();
    const desvio = () => (window as any).__relogio as number;
    function Relogio(this: any, ...args: any[]) {
      if (!new.target) return new Real(Real.now() + desvio()).toString();
      return args.length ? new (Real as any)(...args) : new Real(Real.now() + desvio());
    }
    Relogio.prototype = Real.prototype;
    Relogio.now = () => Real.now() + desvio();
    Relogio.parse = Real.parse;
    Relogio.UTC = Real.UTC;
    (window as any).Date = Relogio;
  });
}

// Os dois alvos dividem o servidor; cada um usa uma data de preparo própria,
// para que o contador de códigos de lote comece do 01 em cada unidade.
const preparoB3 = (onde: string) => (onde === 'desktop' ? '2026-08-11' : '2026-08-12');

describe('validação da rodada de testes (portal.js, conta)', { tags: ['validacao', 'portal'], session: 'rt' }, () => {
  test('Teste 2, bug 3: a baixa de um lote com código repetido abre outro lote', async ({ app, screen, browser }) => {
    await app.open('/portal/#dashboard');
    const onde = await alvo(browser);
    const filial = `Filial B3 ${onde}`, matriz = `Molho B3 ${onde} matriz`, daFilial = `Molho B3 ${onde} filial`;
    await novaUnidade(app, screen, filial);
    await novoProduto(app, screen, browser, matriz, 'Cozinha local de teste');
    await novoProduto(app, screen, browser, daFilial, filial);
    const validade = await dataLocal(browser, 20);
    await novoLote(app, screen, browser, matriz, preparoB3(onde), validade);
    await novoLote(app, screen, browser, daFilial, preparoB3(onde), validade);
    await app.open(`/portal/?r=${Date.now()}#lots`);
    const linhaMatriz = screen.getByRole('row').filter({ hasText: matriz }).first();
    const linhaFilial = screen.getByRole('row').filter({ hasText: daFilial }).first();
    await expect(linhaFilial).toBeVisible();
    const codigoMatriz = ((await linhaMatriz.getByRole('cell').first().textContent()) ?? '').trim();
    const codigoFilial = ((await linhaFilial.getByRole('cell').first().textContent()) ?? '').trim();
    await linhaFilial.getByRole('button', 'Dar baixa', { exact: false }).tap();
    const dialogo = screen.getByRole('dialog', 'Registrar baixa de lote');
    await expect(dialogo).toBeVisible();
    const mostra = ((await dialogo.textContent()) ?? '');
    const abriuOutro = mostra.includes(matriz) && !mostra.includes(daFilial);
    await dialogo.getByRole('button', 'Fechar').tap();
    await registrar(`t2-b3-baixa-lote-errado@${onde}`, {
      teste: 2, achado: 'a baixa de lote pode cair no lote errado: o código do lote não é único entre unidades',
      situacao: abriuOutro ? 'confirmado' : 'não reproduzido',
      evidencia: `lote de "${matriz}" (Cozinha local de teste) = ${codigoMatriz}; lote de "${daFilial}" (${filial}) = ${codigoFilial}; ` +
        `"Dar baixa" na linha de "${daFilial}" abriu o diálogo do lote de "${abriuOutro ? matriz : daFilial}"`,
    });
  });

  test('o Jev confere o diálogo de baixa do bug 3', comJev, async ({ app, screen, agent, browser }) => {
    await app.open(`/portal/?r=${Date.now()}#lots`);
    const onde = await alvo(browser);
    const registro = JSON.parse(await readFile(ARQUIVO, 'utf8'))[`t2-b3-baixa-lote-errado@${onde}`] as Caso | undefined;
    expect(registro, 'o caso do bug 3 rodou antes').toBeTruthy();
    const linha = screen.getByRole('row').filter({ hasText: `Molho B3 ${onde} filial` }).first();
    await linha.scrollIntoView();
    await linha.getByRole('button', 'Dar baixa', { exact: false }).tap();
    await expect(screen.getByRole('dialog', 'Registrar baixa de lote')).toBeVisible();
    const produto = registro!.situacao === 'confirmado' ? `Molho B3 ${onde} matriz` : `Molho B3 ${onde} filial`;
    await agent.assert(`o diálogo "Registrar baixa de lote" mostra o produto "${produto}"`, { vision: true });
  });

  test('Teste 2, bug 4: "Revisões próximas" conta o documento que vence em 10 dias', async ({ app, screen, browser }) => {
    await app.open('/portal/#documents');
    const onde = await alvo(browser);
    const titulo = `POP de recebimento B4 ${onde} ${Date.now().toString(36).slice(-4)}`;
    await screen.getByRole('button', 'Cadastrar documento').tap();
    const dialogo = screen.getByRole('dialog', 'Cadastrar documento');
    await dialogo.getByRole('textbox', 'Título').fill(titulo);
    await dialogo.getByRole('textbox', 'Data de emissão').fill(await dataLocal(browser));
    await dialogo.getByRole('textbox', 'Vencimento (opcional)').fill(await dataLocal(browser, 10));
    await dialogo.getByRole('button', 'Salvar documento').tap();
    await expect(dialogo).toBeHidden();
    await app.open(`/portal/?r=${Date.now()}#documents`);
    const cartao = screen.getByRole('main').getByRole('article').filter({ hasText: titulo }).first();
    await expect(cartao).toBeVisible();
    const situacao = await browser.evaluate((t: string) => [...document.querySelectorAll('#view-root article.record-card')]
      .find((a) => a.querySelector('h2')?.textContent?.trim() === t)?.querySelectorAll('.status-pill')[1]?.textContent?.trim() ?? '', titulo);
    const revisoes = await metrica(browser, 'Revisões próximas');
    const noServidor = await browser.evaluate(async () => (((await (await fetch('/v1/portal/snapshot', { credentials: 'include' })).json()).dados?.documents ?? []) as any[])
      .map((d) => `${d.name}: ${d.validity}`).join('; '));
    await registrar(`t2-b4-revisoes-proximas@${onde}`, {
      teste: 2, achado: '"Revisões próximas" é sempre 0 com conta: o servidor nunca manda o status Renovar…',
      situacao: Number(revisoes) === 0 ? 'confirmado' : 'não reproduzido',
      evidencia: `documento com vencimento em 10 dias aparece como "${situacao}"; "Revisões próximas" = ${revisoes}; status no snapshot: ${noServidor}`,
    });
  });

  test('o Jev confere o indicador "Revisões próximas" do bug 4', comJev, async ({ app, agent, browser }) => {
    await app.open(`/portal/?r=${Date.now()}#documents`);
    const onde = await alvo(browser);
    const registro = JSON.parse(await readFile(ARQUIVO, 'utf8'))[`t2-b4-revisoes-proximas@${onde}`] as Caso | undefined;
    expect(registro, 'o caso do bug 4 rodou antes').toBeTruthy();
    // Quantos documentos o servidor marca "Renovar…": é o número que o indicador deve mostrar.
    const aRenovar = await browser.evaluate(async () => (((await (await fetch('/v1/portal/snapshot', { credentials: 'include' })).json()).dados?.documents ?? []) as any[])
      .filter((d) => String(d.validity ?? '').startsWith('Renovar')).length);
    expect(aRenovar, 'documentos a renovar no servidor').toBeGreaterThan(0);
    // O Jev olha a tela parada: a contagem animada dos indicadores já terminou.
    await expect(browser.locator('#view-root .metric-value[data-count]')).toHaveCount(0);
    await browser.evaluate(() => document.querySelector('#view-root .metrics-row')?.scrollIntoView({ block: 'center' }));
    await agent.assert(`o indicador "Revisões próximas" mostra o número ${aRenovar}`, { vision: true });
  });

  test('Teste 2, bug 5: "Registre a primeira temperatura" fica concluído só com lotes', async ({ app, screen, browser }) => {
    await app.open('/portal/#dashboard');
    const onde = await alvo(browser);
    const unidade = `Filial B5 ${onde}`, produto = `Caldo B5 ${onde}`;
    await novaUnidade(app, screen, unidade);
    await novoProduto(app, screen, browser, produto, unidade);
    await novoLote(app, screen, browser, produto, await dataLocal(browser), await dataLocal(browser, 3));
    await app.open(`/portal/?r=${Date.now()}#dashboard`);
    const foco = await browser.evaluate((nome: string) => [...document.querySelectorAll('select[data-unit-context] option')]
      .map((o) => o.textContent?.trim() ?? '').find((t) => t.startsWith(`${nome} ·`)) ?? '', unidade);
    await screen.getByRole('combobox', 'Unidade em foco').selectOption({ label: foco });
    const passos = screen.getByRole('region', 'Deixe sua operação pronta em poucos minutos');
    await expect(passos).toBeVisible();
    const passo = passos.getByRole('listitem').filter({ hasText: 'Registre a primeira temperatura' });
    const concluido = ((await passo.textContent()) ?? '').includes('Concluído');
    const contagem = await browser.evaluate(async (nome: string) => {
      const d = (await (await fetch('/v1/portal/snapshot', { credentials: 'include' })).json()).dados ?? {};
      return { leituras: (d.temperatures ?? []).filter((t: any) => t.unit === nome).length, lotes: (d.lots ?? []).filter((l: any) => l.unit === nome).length };
    }, unidade);
    await screen.getByRole('combobox', 'Unidade em foco').selectOption({ value: 'all' });
    await registrar(`t2-b5-primeira-temperatura@${onde}`, {
      teste: 2, achado: 'Primeiros passos: "Registre a primeira temperatura" fica concluído se houver lotes',
      situacao: concluido && contagem.leituras === 0 ? 'confirmado' : 'não reproduzido',
      evidencia: `unidade em foco "${unidade}" com ${contagem.lotes} lote(s) e ${contagem.leituras} leitura(s); o passo aparece ${concluido ? '"Concluído"' : 'pendente ("Começar →")'}`,
    });
  });

  test('o Jev confere o passo de temperatura do bug 5', comJev, async ({ app, screen, agent, browser }) => {
    await app.open(`/portal/?r=${Date.now()}#dashboard`);
    const onde = await alvo(browser);
    const registro = JSON.parse(await readFile(ARQUIVO, 'utf8'))[`t2-b5-primeira-temperatura@${onde}`] as Caso | undefined;
    expect(registro, 'o caso do bug 5 rodou antes').toBeTruthy();
    const foco = await browser.evaluate((nome: string) => [...document.querySelectorAll('select[data-unit-context] option')]
      .map((o) => o.textContent?.trim() ?? '').find((t) => t.startsWith(`${nome} ·`)) ?? '', `Filial B5 ${onde}`);
    await screen.getByRole('combobox', 'Unidade em foco').selectOption({ label: foco });
    const passo = screen.getByRole('listitem').filter({ hasText: 'Registre a primeira temperatura' });
    await passo.scrollIntoView();
    const como = registro!.situacao === 'confirmado' ? 'marcado como "Concluído"' : 'com o botão "Começar →"';
    await agent.assert(`nos primeiros passos, o passo "Registre a primeira temperatura" aparece ${como}`, { vision: true });
    await screen.getByRole('combobox', 'Unidade em foco').selectOption({ value: 'all' });
  });

  test('Teste 2, bug 8: com a aba aberta, depois da meia-noite o portal continua no dia anterior', async ({ app, screen, browser }) => {
    await relogioDas2359(browser);
    await app.open('/portal/#agenda');
    const onde = await alvo(browser);
    await expect(screen.getByRole('button', 'Novo compromisso')).toBeVisible();
    const antes = await dataLocal(browser);
    const cabecalhoAntes = await browser.evaluate(() => document.getElementById('today-date')?.textContent ?? '');
    await browser.evaluate(() => { (window as any).__relogio += 2 * 60_000; });
    const depois = await dataLocal(browser);
    expect(depois, 'o relógio da página passou da meia-noite').not.toBe(antes);
    await screen.getByRole('button', 'Novo compromisso').tap();
    const dialogo = screen.getByRole('dialog', 'Adicionar compromisso');
    await expect(dialogo).toBeVisible();
    const padrao = await dialogo.getByRole('textbox', 'Data').inputValue();
    const cabecalho = await browser.evaluate(() => document.getElementById('today-date')?.textContent ?? '');
    await dialogo.getByRole('button', 'Fechar').tap();
    await registrar(`t2-b8-today-fixo@${onde}`, {
      teste: 2, achado: '`today` fixado no carregamento: aba aberta depois da meia-noite mostra datas de ontem',
      situacao: padrao === antes ? 'confirmado' : 'não reproduzido',
      evidencia: `página carregada às 23:59 de ${antes} (relógio da página trocado antes do carregamento, com addInitScript) e avançada para 00:01 de ${depois} sem recarregar: ` +
        `o "Novo compromisso" sugere a data ${padrao}; o topo diz "${cabecalho}" (antes: "${cabecalhoAntes}")`,
    });
  });

  test('o Jev confere a data sugerida depois da meia-noite do bug 8', comJev, async ({ app, screen, agent, browser }) => {
    await relogioDas2359(browser);
    await app.open('/portal/#agenda');
    const onde = await alvo(browser);
    const registro = JSON.parse(await readFile(ARQUIVO, 'utf8'))[`t2-b8-today-fixo@${onde}`] as Caso | undefined;
    expect(registro, 'o caso do bug 8 rodou antes').toBeTruthy();
    await expect(screen.getByRole('button', 'Novo compromisso')).toBeVisible();
    const antes = await dataLocal(browser);
    await browser.evaluate(() => { (window as any).__relogio += 2 * 60_000; });
    const depois = await dataLocal(browser);
    expect(depois, 'o relógio da página passou da meia-noite').not.toBe(antes);
    await screen.getByRole('button', 'Novo compromisso').tap();
    const dialogo = screen.getByRole('dialog', 'Adicionar compromisso');
    await expect(dialogo).toBeVisible();
    const campo = dialogo.getByRole('textbox', 'Data');
    await campo.scrollIntoView();
    // O Jev lê o campo de data pelo valor (AAAA-MM-DD), não pelo formato que o navegador desenha.
    const dia = registro!.situacao === 'confirmado' ? antes : depois;
    await agent.assert(`o campo "Data" do diálogo "Adicionar compromisso" tem o valor "${dia}"`, { vision: true });
    await dialogo.getByRole('button', 'Fechar').tap();
  });

  test('Teste 2, bug 11: mudar um filtro do relatório monta a tela duas vezes', async ({ app, screen, browser }) => {
    await app.open('/portal/#reports');
    const onde = await alvo(browser);
    const periodo = screen.getByRole('combobox', 'Período');
    await expect(periodo).toBeVisible();
    await browser.evaluate(() => {
      (window as any).__montagens = 0;
      new MutationObserver((registros) => { (window as any).__montagens += registros.filter((r) => r.addedNodes.length > 0).length; })
        .observe(document.getElementById('view-root')!, { childList: true });
    });
    await periodo.selectOption('Últimos 7 dias');
    await expect(screen.getByRole('combobox', 'Período')).toHaveValue('Últimos 7 dias');
    const montagens = await browser.evaluate(() => (window as any).__montagens as number);
    await registrar(`t2-b11-filtro-duas-vezes@${onde}`, {
      teste: 2, achado: 'os filtros rodam duas vezes (eventos input e change), com dois render no relatório',
      situacao: montagens > 1 ? 'confirmado' : 'não reproduzido',
      evidencia: `uma escolha em "Período" (Últimos 7 dias) remontou a área do relatório ${montagens} vez(es)`,
    });
  });

  test('Teste 2, bug 12: a folha de produção de uma ficha sem modo de preparo nem utensílios', async ({ app, screen, browser }) => {
    await app.open('/portal/#products');
    const onde = await alvo(browser);
    const sufixo = Date.now().toString(36).slice(-4);
    const insumo = `Tomate B12 ${onde} ${sufixo}`, ficha = `Molho simples B12 ${onde} ${sufixo}`;
    await screen.getByRole('button', 'Cadastrar insumo').tap();
    const cadastro = screen.getByRole('dialog', 'Cadastrar insumo');
    await cadastro.getByRole('textbox', 'Nome do insumo').fill(insumo);
    await escolherNoDialogo(browser, 'unit', 'Cozinha local de teste');
    await cadastro.getByRole('spinbutton', 'Preço pago (R$)').fill('8.50');
    await cadastro.getByRole('spinbutton', 'Quantidade comprada').fill('1');
    await cadastro.getByRole('combobox', 'Unidade de compra').selectOption('Quilo (kg)');
    await cadastro.getByRole('button', 'Salvar e sincronizar').tap();
    await expect(cadastro).toBeHidden();

    await screen.getByRole('button', 'Nova ficha').tap();
    const editor = screen.getByRole('dialog', 'Criar ficha técnica');
    await editor.getByRole('textbox', 'Nome da ficha').fill(ficha);
    await escolherNoDialogo(browser, 'unit', 'Cozinha local de teste');
    await editor.getByRole('spinbutton', 'Rendimento final').fill('1000');
    await escolherNoDialogo(browser, 'recipeInsumo0', `${insumo} ·`);
    await editor.getByRole('spinbutton', 'Quantidade bruta').fill('500');
    // Modo de preparo e utensílios ficam em branco.
    await editor.getByRole('button', 'Salvar e sincronizar').tap();
    await expect(editor).toBeHidden();

    await app.open(`/portal/?r=${Date.now()}#products`);
    await browser.evaluate(() => {
      (window as any).__erros = [];
      window.addEventListener('error', (e) => (window as any).__erros.push(String(e.message)));
    });
    const cartao = screen.getByRole('main').getByRole('article').filter({ hasText: ficha }).first();
    await cartao.scrollIntoView();
    await cartao.getByRole('button', 'Folha de produção').tap();
    const folha = screen.getByRole('dialog', 'Planejar preparo');
    let abriu = true;
    try { await expect(folha).toBeVisible(); } catch { abriu = false; }
    const texto = abriu ? ((await folha.textContent()) ?? '') : '';
    const erros = await browser.evaluate(() => (window as any).__erros as string[]);
    if (abriu) await folha.getByRole('button', 'Fechar').tap();
    const semPreparo = texto.includes('Modo de preparo não cadastrado.'), semUtensilios = texto.includes('Não cadastrados.');
    await registrar(`t2-b12-folha-sem-etapas@${onde}`, {
      teste: 2, achado: 'a folha de produção quebra se a ficha não tiver etapas ou utensílios',
      situacao: abriu && semPreparo && semUtensilios && erros.length === 0 ? 'não reproduzido' : 'confirmado',
      evidencia: abriu
        ? `ficha "${ficha}" salva sem modo de preparo e sem utensílios; a folha abriu com "${semPreparo ? 'Modo de preparo não cadastrado.' : '?'}" e utensílios "${semUtensilios ? 'Não cadastrados.' : '?'}"; erros de script: ${erros.length}`
        : `a folha de produção não abriu; erros de script: ${erros.join(' | ') || 'nenhum'}`,
    });
  });
});

// Bug 6 precisa de um perfil que não é gestor: a RT (sessão "rt") cria um login
// de equipe da cozinha e o teste entra com ele no mesmo navegador. O servidor
// aceita 5 entradas por IP a cada 15 minutos e a suíte já usa 4 (o setup e o
// caso do bug 10, nos dois alvos), então o login do membro acontece uma vez só:
// o primeiro alvo entra e guarda os cookies; o segundo reaproveita essa sessão
// se o membro existe neste servidor (o estado é apagado a cada execução).
const SESSAO_B6 = '.e2e/validacao-b6-membro.json';
// Tira os cookies da RT só deste navegador (sem "Sair", que encerraria a sessão no servidor).
async function esquecerCookies(browser: any) {
  const atuais = await browser.cookies();
  if (atuais.length) await browser.setCookies(atuais.map((c: any) => ({ ...c, expires: 1 })));
}
describe('validação da rodada de testes (portal.js, perfil da equipe)', { tags: ['validacao', 'portal'], session: 'rt' }, () => {
  test('Teste 2, bug 6: duas regras para mostrar "Novo check-in"', async ({ app, screen, browser }) => {
    await app.open('/portal/#team');
    const onde = await alvo(browser);
    let salvo: { email: string; nome: string; cookies: any[] } | undefined;
    try { salvo = JSON.parse(await readFile(SESSAO_B6, 'utf8')); } catch { /* primeiro alvo */ }
    const existe = salvo ? await browser.evaluate(async (email: string) => {
      const r = await fetch('/v1/portal/membros', { credentials: 'include' });
      return r.ok && ((await r.json()).membros ?? []).some((m: any) => m.email === email);
    }, salvo.email) : false;
    let como: string;
    if (existe && salvo) {
      await esquecerCookies(browser);
      await browser.setCookies(salvo.cookies);
      como = `sessão de "${salvo.nome}" aberta no outro alvo`;
    } else {
      const nome = `Rita Campos B6 ${onde}`, email = `rita.b6.${onde}.${Date.now()}@example.invalid`, senha = 'Cozinha-Teste-2026';
      await screen.getByRole('button', 'Cadastrar membro').tap();
      const novo = screen.getByRole('dialog', 'Cadastrar membro');
      await novo.getByRole('textbox', 'Nome completo').fill(nome);
      await novo.getByRole('textbox', 'E-mail de acesso').fill(email);
      await novo.getByLabel('Senha de teste · mínimo 12 caracteres').fill(senha);
      await expect(novo.getByRole('combobox', 'Perfil')).toHaveValue('equipeCozinha');
      await novo.getByRole('checkbox', 'Cozinha local de teste').check();
      await novo.getByRole('button', 'Criar login local').tap();
      await expect(novo).toBeHidden();
      await liberarSenhaProvisoria(email, senha);
      // Entrar com o membro troca os cookies deste navegador; a sessão "rt"
      // continua valendo no servidor para os outros testes.
      await esquecerCookies(browser);
      await app.open(`/portal/?r=${Date.now()}`);
      await screen.getByRole('textbox', 'E-mail').fill(email);
      await screen.getByRole('textbox', 'Senha').fill(senha);
      await screen.getByRole('button', 'Entrar na minha conta').tap();
      await expect(screen.getByRole('navigation', 'Áreas do painel')).toBeVisible();
      await mkdir('.e2e', { recursive: true });
      await writeFile(SESSAO_B6, JSON.stringify({ email, nome, cookies: await browser.cookies() }));
      como = `login de "${nome}" criado pela RT neste alvo`;
    }
    await app.open(`/portal/?r=${Date.now()}#routines`);
    await expect(screen.getByRole('heading', 'Rotinas e check-ins')).toBeVisible();
    const visto = await browser.evaluate(async () => {
      const d = (await (await fetch('/v1/portal/snapshot', { credentials: 'include' })).json()).dados ?? {};
      const botao = document.querySelector('#view-root [data-action="new-checkin"]') as HTMLElement | null;
      return { canWriteVisits: d.canWriteVisits === true, visitas: d.writeModules?.visitas === true, gestor: d.canManageUnits === true, noHtml: Boolean(botao), escondido: Boolean(botao?.hidden) };
    });
    expect(visto.gestor, 'a tela é do membro da equipe, não da RT').toBe(false);
    const botaoVisivel = await screen.getByRole('button', 'Novo check-in').isVisible();
    // Linha 247 põe o botão no HTML por canWriteVisits; linha 456 o esconde se não for gestor.
    const divergem = visto.noHtml && visto.escondido;
    await registrar(`t2-b6-novo-checkin@${onde}`, {
      teste: 2, achado: 'duas regras diferentes para mostrar "Novo check-in" (247 e 456)',
      situacao: divergem ? 'confirmado' : 'não reproduzido',
      evidencia: `perfil Equipe da cozinha com "Visitas e checklists" (${como}): snapshot canWriteVisits=${visto.canWriteVisits}, writeModules.visitas=${visto.visitas}, canManageUnits=${visto.gestor}; ` +
        `o botão "Novo check-in" ${visto.noHtml ? 'está no HTML' : 'não está no HTML'}${visto.noHtml ? (visto.escondido ? ' mas escondido' : ' e à mostra') : ''} (visível na tela: ${botaoVisivel ? 'sim' : 'não'})`,
    });
  });

  // Sem login novo: reaproveita a sessão do membro que o caso acima guardou.
  test('o Jev confere o botão "Novo check-in" do membro do bug 6', comJev, async ({ app, screen, agent, browser }) => {
    await app.open('/portal/#team');
    const onde = await alvo(browser);
    const registro = JSON.parse(await readFile(ARQUIVO, 'utf8'))[`t2-b6-novo-checkin@${onde}`] as Caso | undefined;
    expect(registro, 'o caso do bug 6 rodou antes').toBeTruthy();
    const salvo = JSON.parse(await readFile(SESSAO_B6, 'utf8')) as { email: string; nome: string; cookies: any[] };
    await esquecerCookies(browser);
    await browser.setCookies(salvo.cookies);
    await app.open(`/portal/?r=${Date.now()}#routines`);
    await expect(screen.getByRole('heading', 'Rotinas e check-ins')).toBeVisible();
    const gestor = await browser.evaluate(async () => ((await (await fetch('/v1/portal/snapshot', { credentials: 'include' })).json()).dados?.canManageUnits === true));
    expect(gestor, 'a tela é do membro da equipe, não da RT').toBe(false);
    await screen.getByRole('heading', 'Rotinas e check-ins').scrollIntoView();
    await agent.assert(registro!.situacao === 'confirmado'
      ? 'abaixo do título "Rotinas e check-ins" e da sua descrição aparecem direto os indicadores, sem botão de ação no cabeçalho'
      : 'o cabeçalho da área "Rotinas e check-ins" mostra o botão "Novo check-in"', { vision: true });
  });
});

// Bugs 7 e 9: só o modo demonstrativo, em /portal/ sem login.
async function abrirDemonstracao(app: any, screen: any) {
  await app.open('/portal/index.html?demo=1');
  await expect(screen.getByRole('button', 'Encerrar prévia')).toBeVisible();
}

async function loteDeAmanha(app: any, screen: any, browser: any) {
  await abrirDemonstracao(app, screen);
  await irPara(screen, browser, 'Validades e lotes');
  const antes = await metrica(browser, 'Vencem em breve');
  await screen.getByRole('button', 'Novo lote').tap();
  const dialogo = screen.getByRole('dialog', 'Registrar lote de produção');
  const produto = await dialogo.getByRole('combobox', 'Produto').inputValue();
  const hoje = await dataLocal(browser), amanha = await dataLocal(browser, 1);
  await dialogo.getByRole('textbox', 'Data de preparo').fill(hoje);
  await dialogo.getByRole('textbox', 'Validade').fill(amanha);
  await dialogo.getByRole('button', 'Salvar e atualizar prévia').tap();
  await expect(dialogo).toBeHidden();
  // O lote novo entra no topo da lista.
  const linha = screen.getByRole('table').getByRole('row').nth(1);
  await expect(linha).toContainText(produto);
  return { linha, produto, amanha, antes, depois: await metrica(browser, 'Vencem em breve') };
}

// Bug 7: na demo, registra uma NC (que cria a ação "Definir ação: …"), cria
// uma ação avulsa logo depois e abre "Registrar →" na linha da ação da NC.
async function acaoDaNcAberta(app: any, screen: any, browser: any) {
  await abrirDemonstracao(app, screen);
  const onde = await alvo(browser);
  const achado = `Caixa térmica sem identificação B7 ${onde}`, avulsa = `Treinar recebimento de hortifruti B7 ${onde}`;
  await irPara(screen, browser, 'Não conformidades');
  await screen.getByRole('button', 'Registrar ocorrência').tap();
  const nc = screen.getByRole('dialog', 'Registrar não conformidade');
  await nc.getByRole('textbox', 'Descrição do achado').fill(achado);
  await nc.getByRole('button', 'Registrar ocorrência').tap();
  await expect(nc).toBeHidden();
  await irPara(screen, browser, 'Plano de ação');
  await screen.getByRole('button', 'Nova ação').tap();
  const acao = screen.getByRole('dialog', 'Criar ação corretiva');
  await acao.getByRole('textbox', 'O que precisa ser feito').fill(avulsa);
  await acao.getByRole('button', 'Criar ação').tap();
  await expect(acao).toBeHidden();
  const ids = await browser.evaluate(() => (JSON.parse(localStorage.getItem('saniflow-portal-preview-v1') ?? '{}').actions ?? [])
    .map((a: any) => `${a.id}=${a.title}`) as string[]);
  // A pessoa abre a ação que nasceu da NC para registrar a verificação.
  const linha = screen.getByRole('row').filter({ hasText: `Definir ação: ${achado}` }).first();
  await linha.scrollIntoView();
  await linha.getByRole('button', 'Registrar', { exact: false }).tap();
  const verificacao = screen.getByRole('dialog', 'Atualizar ação');
  await expect(verificacao).toBeVisible();
  return { onde, achado, avulsa, ids, verificacao };
}

describe('validação da rodada de testes (portal.js, demonstração)', { tags: ['validacao', 'portal'] }, () => {
  test('Teste 2, bug 7: na demo, a ação nova repete o id da ação da NC', async ({ app, screen, browser }) => {
    const { onde, achado, avulsa, ids, verificacao } = await acaoDaNcAberta(app, screen, browser);
    const aberta = await verificacao.getByRole('textbox', 'O que precisa ser feito').inputValue();
    await verificacao.getByRole('button', 'Fechar').tap();
    const daNc = ids.find((i) => i.endsWith(`Definir ação: ${achado}`))?.split('=')[0] ?? '?';
    const daAvulsa = ids.find((i) => i.endsWith(avulsa))?.split('=')[0] ?? '?';
    await registrar(`t2-b7-id-acao-colide@${onde}`, {
      teste: 2, achado: 'na demo, ids de ação e de NC podem colidir (A-046)',
      situacao: daNc === daAvulsa ? 'confirmado' : 'não reproduzido',
      evidencia: `ação da NC = ${daNc}, ação avulsa criada em seguida = ${daAvulsa}; "Registrar →" na linha da ação da NC abriu "${aberta}"`,
    });
  });

  test('o Jev confere a ação aberta pelo "Registrar →" do bug 7', comJev, async ({ app, screen, agent, browser }) => {
    const { onde, achado, ids, verificacao } = await acaoDaNcAberta(app, screen, browser);
    const registro = JSON.parse(await readFile(ARQUIVO, 'utf8'))[`t2-b7-id-acao-colide@${onde}`] as Caso | undefined;
    expect(registro, 'o caso do bug 7 rodou antes').toBeTruthy();
    // No celular o título da ação aparece cortado no campo; a referência cabe inteira
    // e diz de onde a ação veio: "NC #<número>" na ação da NC, "Ação avulsa" na outra.
    const daNc = ids.find((i: string) => i.endsWith(`Definir ação: ${achado}`))?.split('=')[0] ?? '?';
    const referencia = registro!.situacao === 'confirmado' ? 'Ação avulsa' : `NC #${daNc.replace(/^A-/, '')}`;
    await verificacao.getByRole('textbox', 'Referência da ocorrência').scrollIntoView();
    await agent.assert(`o campo "Referência da ocorrência" do diálogo "Atualizar ação" mostra "${referencia}"`, { vision: true });
    await verificacao.getByRole('button', 'Fechar').tap();
  });

  test('Teste 2, bug 9: na demo, o lote que vence amanhã não vira "Vence em 1 dia"', async ({ app, screen, browser }) => {
    const { linha, produto, amanha, antes, depois } = await loteDeAmanha(app, screen, browser);
    const onde = await alvo(browser);
    const situacao = ((await linha.getByRole('cell').nth(6).textContent()) ?? '').trim();
    await registrar(`t2-b9-vence-em-1-dia@${onde}`, {
      teste: 2, achado: 'status de lote da demo nunca gera "Vence em 1 dia"',
      situacao: situacao !== 'Vence em 1 dia' ? 'confirmado' : 'não reproduzido',
      evidencia: `lote novo de "${produto}" com validade ${amanha} (amanhã) aparece como "${situacao}"; "Vencem em breve" foi de ${antes} para ${depois}`,
    });
  });

  test('o Jev confere a situação do lote de amanhã do bug 9', comJev, async ({ app, screen, agent, browser }) => {
    const { linha, produto } = await loteDeAmanha(app, screen, browser);
    const registro = JSON.parse(await readFile(ARQUIVO, 'utf8'))[`t2-b9-vence-em-1-dia@${await alvo(browser)}`] as Caso | undefined;
    expect(registro, 'o caso do bug 9 rodou antes').toBeTruthy();
    const situacao = ((await linha.getByRole('cell').nth(6).textContent()) ?? '').trim();
    // O lote novo é a primeira linha (conferido no loteDeAmanha). No celular a
    // tabela rola para o lado e só a coluna da situação fica na tela com ela:
    // a pergunta fala só do que está visível.
    await linha.getByRole('cell').nth(6).scrollIntoView();
    expect(produto, 'o lote novo').not.toBe('');
    await agent.assert(`a primeira linha da tabela de lotes mostra a situação "${situacao}"`, { vision: true });
  });
});
