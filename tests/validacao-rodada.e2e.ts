import { describe, test } from '@e2e-dev/web';
import { credentials, expect } from 'e2e';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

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
