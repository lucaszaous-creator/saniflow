import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

// Mapa do espaço demonstrativo: o que uma cliente consegue fazer sem conta,
// área por área, antes de uma reunião em que ela mesma mexe no portal. Em cada
// área do menu o teste entra na demonstração, registra o título, as ações da
// tela, o que a primeira ação de criar ou registrar abre e qualquer aviso de
// que algo só funciona na conta. O resultado vai para
// .e2e/mapa-demonstracao.json e para o log (linha MAPA-DEMO). O Jev confere
// que a área mostra dados de exemplo.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const ARQUIVO = '.e2e/mapa-demonstracao.json';

const AREAS: Array<[rota: string, menu: string]> = [
  ['dashboard', 'Visão geral'],
  ['routines', 'Rotinas e check-ins'],
  ['issues', 'Não conformidades'],
  ['actions', 'Plano de ação'],
  ['agenda', 'Agenda'],
  ['reports', 'Relatórios'],
  ['lots', 'Validades e lotes'],
  ['temperatures', 'Temperaturas'],
  ['documents', 'Documentos e POPs'],
  ['manual', 'Manual e POPs'],
  ['appcc', 'Plano APPCC'],
  ['alergenos', 'Alérgenos'],
  ['products', 'Fichas técnicas'],
  ['units', 'Unidades'],
  ['team', 'Equipe e membros'],
  ['mural', 'Mural'],
  ['trainings', 'Treinamentos'],
  ['ocorrencias', 'Ocorrências'],
  ['clients', 'Clientes e contratos'],
  ['suppliers', 'Fornecedores'],
  ['legislation', 'Legislação'],
  ['settings', 'Configurações'],
];

// Botões que criam ou registram algo; a primeira ação desse tipo é aberta.
const CRIAR = /^\+?\s*(Nov[oa]|Registrar|Adicionar|Cadastrar|Lançar|Criar|Agendar|Programar|Publicar|Enviar)\b/i;
// Frases com que a tela avisa que algo depende da conta real.
const LIMITE = /(exige (a |o )?(conta|backend|API)|depende(m)? da API|só (na|com a) conta|indispon[ií]vel|não (está )?disponível|não cria contas|não envia)/i;

async function registrar(rota: string, alvo: string, achado: unknown) {
  await mkdir('.e2e', { recursive: true });
  let atual: Record<string, unknown> = {};
  try { atual = JSON.parse(await readFile(ARQUIVO, 'utf8')); } catch { /* primeira área */ }
  atual[`${rota}@${alvo}`] = achado;
  await writeFile(ARQUIVO, JSON.stringify(atual, null, 2));
  console.log(`MAPA-DEMO ${JSON.stringify({ rota, alvo, ...(achado as object) })}`);
}

describe('mapa do espaço demonstrativo', { tags: ['portal', 'demonstracao', 'mapa'] }, () => {
  for (const [rota, menu] of AREAS) {
    test(`${menu}: o que a demonstração deixa fazer`, async ({ app, screen, browser }) => {
      await app.open('/portal/index.html?demo=1');
      await expect(screen.getByRole('button', 'Encerrar prévia')).toBeVisible();
      await browser.evaluate((r) => { location.hash = `#${r}`; }, rota);
      await expect.poll(() => browser.evaluate(() => location.hash)).toBe(`#${rota}`);
      // As áreas carregam o módulo delas ao abrir (o cartão "Carregando esta
      // área…" fica no lugar até lá) e algumas desenham depois de trocar a rota:
      // espera o conteúdo de verdade antes de ler a tela.
      const conteudo = () => browser.evaluate(() => document.querySelector('[data-area-carregando]') ? 0 : document.querySelectorAll('#portal-main tbody tr, #portal-main .card, #portal-main .record-card').length);
      await expect.poll(conteudo, { timeout: 5000 }).toBeGreaterThan(0).catch(() => {});
      const alvo = (await browser.evaluate(() => innerWidth)) > 900 ? 'desktop' : 'celular';

      const tela = await browser.evaluate((padroes) => {
        const criar = new RegExp(padroes.criar, 'i');
        const limite = new RegExp(padroes.limite, 'i');
        const main = document.querySelector('#portal-main') ?? document.body;
        const visivel = (el: Element) => (el as HTMLElement).checkVisibility?.() ?? true;
        // Só os botões da área: o menu lateral fica fora.
        const botoes = [...main.querySelectorAll('button')].filter((b) => !b.closest('nav, .sidebar, .portal-nav')).filter(visivel).map((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean);
        const avisos = [...main.querySelectorAll('p, .callout, .field-hint, .muted, small')].filter(visivel)
          .map((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim()).filter((t) => limite.test(t));
        return {
          titulo: (main.querySelector('.page-header h1, h1')?.textContent ?? '').trim(),
          linhas: main.querySelectorAll('tbody tr').length,
          cartoes: main.querySelectorAll('.card, .record-card').length,
          botoes: [...new Set(botoes)].slice(0, 25),
          criar: botoes.find((b) => criar.test(b)) ?? null,
          avisos: [...new Set(avisos)].slice(0, 6),
        };
      }, { criar: CRIAR.source, limite: LIMITE.source });

      let dialogo: { titulo: string; campos: string[]; avisos: string[] } | null = null;
      if (tela.criar) {
        // Clica no próprio botão achado acima: o nome acessível pode trazer ícone.
        await browser.evaluate((texto) => {
          const main = document.querySelector('#portal-main') ?? document.body;
          ([...main.querySelectorAll('button')].find((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim() === texto) as HTMLButtonElement | undefined)?.click();
        }, tela.criar);
        const abriu = await expect.poll(() => browser.evaluate(() => !!document.querySelector('dialog[open]')), { timeout: 3000 }).toBe(true).then(() => true, () => false);
        if (abriu) {
          dialogo = await browser.evaluate((limiteFonte) => {
            const limite = new RegExp(limiteFonte, 'i');
            const d = document.querySelector('dialog[open]')!;
            const limpo = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
            const campos = [...d.querySelectorAll('label')].map(limpo).filter(Boolean).slice(0, 20);
            const avisos = [...d.querySelectorAll('p, .field-hint, .callout, small')].map(limpo).filter((t) => limite.test(t));
            return { titulo: limpo(d.querySelector('h2, h3') ?? d).slice(0, 80), campos, avisos };
          }, LIMITE.source);
          await browser.keyboard.press('Escape');
        }
      }

      await registrar(rota, alvo, { menu, ...tela, dialogo });
      // A área abre com conteúdo, não vazia.
      expect(tela.linhas + tela.cartoes, `${menu} abre sem dados de exemplo`).toBeGreaterThan(0);
    });
  }

  test('o Jev vê dados de exemplo nas áreas do dia a dia', { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY' } : {}) }, async ({ app, screen, agent, browser }) => {
    await app.open('/portal/index.html?demo=1');
    for (const [rota, menu] of [['temperatures', 'Temperaturas'], ['lots', 'Validades e lotes'], ['issues', 'Não conformidades']] as const) {
      await browser.evaluate((r) => { location.hash = `#${r}`; }, rota);
      await expect.poll(() => browser.evaluate(() => location.hash)).toBe(`#${rota}`);
      // Sem o cartão "Carregando esta área…": o módulo da área já chegou e desenhou.
      await expect.poll(() => browser.evaluate(() => document.querySelector('[data-area-carregando]') ? 0 : document.querySelectorAll('#portal-main tbody tr, #portal-main .card, #portal-main .record-card').length)).toBeGreaterThan(0);
      // O Jev só vê a tela: a tabela (ou a lista de registros) vem antes dos
      // cartões de indicador, que no layout novo abrem a área.
      await browser.evaluate(() => (document.querySelector('#portal-main tbody tr') ?? document.querySelector('#portal-main .record-card') ?? document.querySelector('#portal-main .card'))?.scrollIntoView({ block: 'center' }));
      await agent.assert(`a área "${menu}" mostra uma tabela ou lista com registros de exemplo preenchidos`, { vision: 'only' });
    }
  });
});
