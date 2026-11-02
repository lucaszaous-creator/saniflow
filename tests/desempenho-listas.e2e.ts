import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

// Listas longas do portal (otimização de 02/11/2026).
// - Temperaturas, Lotes, Rotinas e as pendências da Visão geral mostram 100
//   linhas e o botão "Mostrar mais".
// - O portal abre a janela de 90 dias do snapshot (?dias=90), com o aviso em
//   Temperaturas, e busca o histórico por período em /v1/portal/registros.
// - Com muitos registros (20 mil), a primeira tela cresce com o volume de
//   forma proporcional, não ao quadrado. A comparação é com uma referência medida
//   no mesmo navegador e na mesma máquina, nunca com um tempo absoluto.
//
// O volume não vai para o servidor: o estado do e2e é compartilhado pela suíte
// inteira. O teste lê o snapshot real da conta e devolve ao portal uma cópia
// com N medições e N/2 lotes, pela rota interceptada no navegador.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const jev = semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {};
const DIA = 86_400_000;

/** O snapshot real da conta (com a janela de 90 dias), lido pela sessão da página. */
async function snapshotReal(browser: any): Promise<any> {
  return browser.evaluate(async () => (await fetch('/v1/portal/snapshot?dias=90', { credentials: 'include' })).json());
}

const isoSp = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));

/** Cópia do snapshot com `n` medições (uma em cada três fora da faixa) e n/2 lotes (um em cada quatro vencido). */
function comVolume(base: any, n: number): any {
  const snap = structuredClone(base);
  const dados = snap.dados;
  const unidade = dados.units[0];
  const equipamento = dados.equipment[0] ?? { id: crypto.randomUUID(), name: 'Geladeira de preparo', minimum: 0, maximum: 4 };
  const agora = Date.now();
  dados.temperatures = Array.from({ length: n }, (_, i) => {
    const ms = agora - Math.floor((i / n) * 80 * DIA) - i * 1000;
    const fora = i % 3 === 0;
    return {
      date: isoSp(ms), time: new Date(ms).toISOString().slice(11, 16), equipment: equipamento.name, unit: unidade.name,
      value: fora ? 7.5 : 3.1, minimum: equipamento.minimum ?? 0, maximum: equipamento.maximum ?? 4, person: 'Profissional',
      status: fora ? 'Acompanhar' : 'Dentro da faixa', correction: '', decision: null,
      _unitId: unidade.id, _recordId: crypto.randomUUID(), _version: 1, _equipmentId: equipamento.id,
    };
  });
  dados.lots = Array.from({ length: Math.floor(n / 2) }, (_, i) => {
    const vencido = i % 4 === 0, preparo = isoSp(agora - (i % 60) * DIA);
    return {
      id: `L-${String(i).padStart(5, '0')}`, product: 'Arroz cozido', unit: unidade.name, prepared: preparo, expires: preparo,
      status: vencido ? 'Vencido' : 'No prazo', owner: 'Profissional', validityOrigin: 'ORIGEM_INDISPONIVEL',
      _unitId: unidade.id, _recordId: crypto.randomUUID(), _version: 1, _quantidade: 1, _baixaMotivo: null,
    };
  });
  return snap;
}

/** Linhas desenhadas no corpo de uma lista do portal. */
const linhas = (browser: any, lista: string) =>
  browser.evaluate((nome: string) => document.querySelector(`[data-list="${nome}"] tbody`)?.rows.length ?? -1, lista);

describe('listas longas do portal', { tags: ['portal', 'desempenho'], session: 'rt' }, () => {
  test('Temperaturas mostra 100 linhas e o "Mostrar mais" traz as próximas 100', { ...jev }, async ({ app, screen, browser, agent }) => {
    await app.open('/portal/#dashboard');
    await expect(screen.getByRole('heading', 'Pendências')).toBeVisible();
    const volume = comVolume(await snapshotReal(browser), 250);
    await browser.route('**/v1/portal/snapshot**', (route: any) => route.fulfill({ json: volume }));
    try {
      await app.open(`/portal/?r=${Date.now()}#temperatures`);
      await expect(screen.getByRole('heading', { level: 1, name: 'Temperaturas' })).toBeVisible();
      await expect.poll(() => linhas(browser, 'temperatures'), { timeout: 15_000 }).toBe(100);
      await expect(screen.getByText('Mostrando 100 de 250')).toBeVisible();
      const mais = screen.getByRole('button', 'Mostrar mais');
      await mais.scrollIntoView();
      await agent.assert('abaixo da tabela de medições há um botão "Mostrar mais"');
      await mais.tap();
      await expect.poll(() => linhas(browser, 'temperatures'), { timeout: 15_000 }).toBe(200);
      await expect(screen.getByText('Mostrando 200 de 250')).toBeVisible();
      await mais.tap();
      await expect.poll(() => linhas(browser, 'temperatures'), { timeout: 15_000 }).toBe(250);
      await expect(screen.getByRole('button', 'Mostrar mais')).toHaveCount(0);
    } finally {
      await browser.unrouteAll();
    }
  });

  test('Lotes mostra 100 linhas e o "Mostrar mais" traz as próximas', async ({ app, screen, browser }) => {
    await app.open('/portal/#dashboard');
    await expect(screen.getByRole('heading', 'Pendências')).toBeVisible();
    const volume = comVolume(await snapshotReal(browser), 300);
    await browser.route('**/v1/portal/snapshot**', (route: any) => route.fulfill({ json: volume }));
    try {
      await app.open(`/portal/?r=${Date.now()}#lots`);
      await expect(screen.getByRole('heading', { level: 1, name: 'Validades e lotes' })).toBeVisible();
      await expect.poll(() => linhas(browser, 'lots'), { timeout: 15_000 }).toBe(100);
      await screen.getByRole('button', 'Mostrar mais').tap();
      await expect.poll(() => linhas(browser, 'lots'), { timeout: 15_000 }).toBe(150);
      await expect(screen.getByRole('button', 'Mostrar mais')).toHaveCount(0);
      // Quem pode dar baixa continua vendo o botão em cada lote vencido das linhas novas.
      const semBotao = await browser.evaluate(() => [...document.querySelectorAll('[data-list="lots"] tbody tr')]
        .filter((tr) => tr.textContent!.includes('Vencido') && !(tr.querySelector('[data-action^="dispose-lot:"]') as HTMLElement | null)?.checkVisibility()).length);
      expect(semBotao, 'lotes vencidos sem o botão "Dar baixa"').toBe(0);
    } finally {
      await browser.unrouteAll();
    }
  });

  test('Temperaturas avisa que mostra os últimos 90 dias', { ...jev }, async ({ app, screen, agent }) => {
    await app.open(`/portal/?r=${Date.now()}#temperatures`);
    await expect(screen.getByRole('heading', { level: 1, name: 'Temperaturas' })).toBeVisible();
    const aviso = screen.getByText('Mostrando os últimos 90 dias. Escolha um período para ver o histórico.');
    await expect(aviso).toBeVisible();
    await aviso.scrollIntoView();
    await agent.assert('aparece o aviso "Mostrando os últimos 90 dias. Escolha um período para ver o histórico."');
  });

  test('uma medição de 200 dias atrás aparece ao escolher o período', { ...jev }, async ({ app, screen, browser, agent }) => {
    await app.open(`/portal/?r=${Date.now()}#temperatures`);
    await expect(screen.getByRole('heading', { level: 1, name: 'Temperaturas' })).toBeVisible();
    // A medição antiga entra pelo servidor, como o app faria ao sincronizar um registro atrasado.
    // Um dia por alvo: desktop e celular gravam no mesmo servidor, e o período de cada um traz só a sua medição.
    const dias = (await browser.evaluate(() => window.innerWidth)) > 900 ? 200 : 215;
    const emMillis = Date.now() - dias * DIA, leitura = 2.7;
    const gravada = await browser.evaluate(async ([em, valor]: number[]) => {
      const api = (window as any).SaniflowPortalApi;
      const snap = await (await fetch('/v1/portal/snapshot?dias=90', { credentials: 'include' })).json();
      const eq = snap.dados.equipment.find((e: any) => e.active && Number.isFinite(e.minimum) && Number.isFinite(e.maximum));
      const id = crypto.randomUUID(), mudanca = crypto.randomUUID();
      const corpo = { id, unidadeId: eq.unitId, equipamentoId: eq.id, nomeDoEquipamento: eq.name, minimo: eq.minimum, maximo: eq.maximum, leitura: valor,
        turno: 'MANHA', emMillis: em, dentroDaFaixa: valor >= eq.minimum && valor <= eq.maximum, autorId: snap.usuario?.id, autorNome: snap.usuario?.nome };
      const r = await api.saveChange({ id: mudanca, entidade: 'medicao', registroId: id, tipo: 'criacao', corpo: JSON.stringify(corpo), criadaEmMillis: em, versaoBase: 0 });
      return { aceita: Array.isArray(r?.aceitos) && r.aceitos.includes(mudanca), id };
    }, [emMillis, leitura]);
    expect(gravada.aceita, 'o servidor aceitou a medição antiga').toBe(true);

    await app.open(`/portal/?r=${Date.now()}#temperatures`);
    await expect(screen.getByRole('heading', { level: 1, name: 'Temperaturas' })).toBeVisible();
    // A janela de 90 dias vale sobre a data da gravação (atualizadoEm): a medição recém-sincronizada ainda vem no
    // snapshot. O período antigo, porém, é buscado em /v1/portal/registros, pela data da medição (emMillis).
    const anterior = isoSp(emMillis - DIA), seguinte = isoSp(emMillis + DIA);
    await screen.getByLabel('Até').fill(seguinte);
    const historico = browser.waitForResponse('**/v1/portal/registros?*');
    await screen.getByLabel('De').fill(anterior);
    const resposta = await historico;
    expect(resposta.status, 'GET /v1/portal/registros').toBe(200);
    expect(((await resposta.json()).itens as any[]).some((m) => m._recordId === gravada.id), 'a rota do histórico devolve a medição antiga').toBe(true);
    await expect(screen.getByText(/^Histórico de .* buscado no servidor\.$/)).toBeVisible();
    await expect.poll(() => browser.evaluate(() => [...document.querySelectorAll('[data-list="temperatures"] tbody tr')].filter((tr) => tr.textContent!.includes('2,7 °C')).length)).toBe(1);
    const linha = screen.getByRole('row').filter({ hasText: '2,7 °C' });
    await linha.scrollIntoView();
    await agent.assert('a tabela de medições mostra uma linha com a leitura 2,7 °C');
  });

  test('a Visão geral abre com 20 mil registros sem crescer ao quadrado', { ...jev }, async ({ app, screen, browser, agent }) => {
    await app.open('/portal/#dashboard');
    await expect(screen.getByRole('heading', 'Pendências')).toBeVisible();
    const base = await snapshotReal(browser);
    const cargas: Record<string, any> = { pouco: comVolume(base, 100), muito: comVolume(base, 20000) };
    let atual = 'pouco';
    await browser.route('**/v1/portal/snapshot**', (route: any) => route.fulfill({ json: cargas[atual] }));
    // Marca o instante em que a Visão geral aparece com o título: da navegação ao h1 no #view-root.
    await browser.addInitScript(() => {
      new MutationObserver((_, obs) => {
        const portal = document.getElementById('portal-screen'), raiz = document.getElementById('view-root');
        if (portal && !portal.hidden && raiz?.querySelector('h1') && raiz.querySelector('[data-list="pending"]')) {
          (window as any).__primeiraTela = performance.now(); obs.disconnect();
        }
      }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] });
    });
    const medir = async (carga: string) => {
      atual = carga;
      await app.open(`/portal/?r=${carga}${Date.now()}#dashboard`);
      await expect.poll(() => browser.evaluate(() => (window as any).__primeiraTela ?? 0), { timeout: 60_000 }).toBeGreaterThan(0);
      return browser.evaluate(() => (window as any).__primeiraTela as number);
    };
    try {
      await medir('pouco'); // aquece o cache dos scripts
      const pouco: number[] = [], muito: number[] = [];
      // Medições alternadas, e vale a menor de cada lado: carga na máquina (outro
      // processo, GC) só acrescenta tempo, nunca tira, então o mínimo é o tempo do
      // código e a mediana de 3 ainda carregava o ruído (razões de 7,8 e 10,7 com a
      // máquina ocupada, 4 a 6 com ela livre, para o mesmo código).
      for (let i = 0; i < 5; i++) { pouco.push(await medir('pouco')); muito.push(await medir('muito')); }
      const menor = (v: number[]) => Math.min(...v);
      const razao = menor(muito) / menor(pouco);
      console.log(`primeira tela: 100 registros ${pouco.map((t) => t.toFixed(0)).join('/')} ms, 20 mil ${muito.map((t) => t.toFixed(0)).join('/')} ms, razão dos mínimos ${razao.toFixed(2)}`);
      // Medido em 02/11/2026 com estes mesmos dados: antes da otimização (find por botão, lista inteira no DOM)
      // a razão era 10,2; depois, de 2,8 a 4,7. O JSON 200 vezes maior ainda pesa na leitura; o limite de 7
      // separa os dois com folga para a variação da máquina.
      expect(razao, `20 mil registros levaram ${razao.toFixed(2)}x o tempo de 100`).toBeLessThanOrEqual(7);
      expect(await linhas(browser, 'pending')).toBe(100);
      const mais = screen.getByRole('button', 'Mostrar mais');
      await mais.scrollIntoView();
      await agent.assert('abaixo da lista de pendências há um botão "Mostrar mais"');
    } finally {
      await browser.unrouteAll();
    }
  });
});
