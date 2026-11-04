import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

// Matriz de funções do portal, rodando (CLAUDE.md: "mapear é rodar"). Com a
// sessão `rt`, cada área do menu abre pela rota e o teste registra o que a tela
// mostra: título, abas, botões (criar, editar, arquivar, excluir, exportar,
// imprimir), tabelas e, para cada botão de criar ou editar, o diálogo que ele
// abre, com os campos. O resultado vai para .e2e/matriz-funcoes-<alvo>.json e
// é cruzado com os testes de cada área. O Jev confere um fato por área: o
// título que o teste leu está no topo da tela.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);

const AREAS: Array<[rota: string, menu: string]> = [
  ['dashboard', 'Visão geral'], ['etiquetar', 'Etiquetar'], ['routines', 'Rotinas e check-ins'], ['issues', 'Não conformidades'],
  ['actions', 'Plano de ação'], ['ocorrencias', 'Ocorrências'], ['agenda', 'Agenda'], ['reports', 'Relatórios'],
  ['lots', 'Validades e lotes'], ['temperatures', 'Temperaturas'], ['documents', 'Documentos e POPs'],
  ['appcc', 'Plano APPCC'], ['alergenos', 'Alérgenos'], ['manual', 'Manual e POPs'], ['legislation', 'Legislação'],
  ['suppliers', 'Fornecedores'], ['units', 'Unidades'], ['products', 'Fichas técnicas'], ['team', 'Equipe e membros'],
  ['mural', 'Mural'], ['trainings', 'Treinamentos'], ['clients', 'Clientes e contratos'], ['settings', 'Configurações'],
];

// Botões que só abrem um formulário (nada grava até o envio): o teste abre,
// lê o diálogo e fecha. Os demais só são listados.
const ABRE_FORMULARIO = /^(?!Criar link)(Nov[oa]|Cadastrar|Registrar|Adicionar|Criar|Agendar|Importar|Editar|Planejar|Definir|Lançar|Programar|Abrir|Ver)\b/i;

const arquivo = (alvo: string) => `.e2e/matriz-funcoes-${alvo}.json`;
const alvoDe = async (browser: any) => ((await browser.evaluate(() => window.innerWidth)) > 900 ? 'desktop' : 'celular');

async function gravar(alvo: string, chave: string, valor: unknown) {
  await mkdir('.e2e', { recursive: true });
  let atual: Record<string, unknown> = {};
  try { atual = JSON.parse(await readFile(arquivo(alvo), 'utf8')); } catch { /* primeira área da rodada */ }
  atual[chave] = valor;
  await writeFile(arquivo(alvo), JSON.stringify(atual, null, 1));
}

// Roda na página: o que a área mostra agora.
const lerArea = () => {
  const visivel = (el: Element) => { const r = (el as HTMLElement).getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const nome = (el: Element) => (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const raiz = document.getElementById('view-root')!;
  const botoes = [...raiz.querySelectorAll('button, a[href], [role="tab"]')].filter(visivel).map(nome).filter(Boolean);
  return {
    hash: location.hash,
    titulo: raiz.querySelector('h1')?.textContent?.trim() ?? '',
    abas: [...raiz.querySelectorAll('[role="tab"]')].map(nome),
    botoes: [...new Set(botoes)],
    tabelas: [...raiz.querySelectorAll('table')].map((t) => ({
      cabecalhos: [...t.querySelectorAll('thead th')].map((th) => th.textContent?.trim() ?? ''),
      linhas: t.querySelectorAll('tbody tr').length,
    })),
  };
};

describe('matriz de funções do portal', { tags: ['portal', 'mapa'], session: 'rt' }, () => {
  test('menu: registra as áreas que a navegação mostra', async ({ app, screen, browser }) => {
    await app.open('/portal/#dashboard');
    const menu = screen.getByRole('navigation', 'Áreas do painel');
    await expect(menu).toBeAttached();
    const itens = await browser.evaluate(() => [...document.querySelectorAll('nav[aria-label="Áreas do painel"] [data-view]')]
      .map((b) => ({ rota: b.getAttribute('data-view'), menu: b.querySelector('span:not(.nav-icon)')?.textContent?.trim(), oculto: (b as HTMLElement).hidden })));
    const assinatura = await browser.evaluate(() => !(document.querySelector('[data-action="billing"]') as HTMLElement | null)?.hidden);
    await gravar(await alvoDe(browser), '_menu', { itens, assinatura });
    // A lista abaixo é a que os testes da matriz percorrem: área nova no menu entra nela.
    expect(itens.filter((i) => !i.oculto).map((i) => i.rota).sort()).toEqual(AREAS.map(([r]) => r).sort());
  });

  for (const [rota, menu] of AREAS) {
    test(`${menu}: registra título, ações e formulários`, { ...(semJev ? {} : { tags: ['jev'] }) }, async ({ app, screen, agent, browser }) => {
      await app.open(`/portal/#${rota}`);
      await expect.poll(() => browser.evaluate(() => location.hash)).toBe(`#${rota}`);
      const titulo = screen.getByRole('main').getByRole('heading', { level: 1 });
      await expect(titulo).toBeVisible();
      const area = await browser.evaluate(lerArea);
      expect(area.titulo, `${menu} sem título`).not.toBe('');

      // Cada botão de formulário, uma vez por nome: abre, lê, fecha.
      const formularios: Record<string, unknown> = {};
      for (const botao of area.botoes.filter((b) => ABRE_FORMULARIO.test(b))) {
        const aberto = await browser.evaluate((nomeDoBotao: string) => {
          const visivel = (el: Element) => { const r = (el as HTMLElement).getBoundingClientRect(); return r.width > 0 && r.height > 0; };
          const alvo = [...document.querySelectorAll<HTMLElement>('#view-root button, #view-root [role="tab"]')]
            .find((b) => visivel(b) && (b.getAttribute('aria-label') || b.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80) === nomeDoBotao);
          if (!alvo) return null;
          alvo.click();
          const d = document.querySelector<HTMLDialogElement>('dialog[open]');
          if (!d) return { dialogo: null, hash: location.hash };
          const campos = [...d.querySelectorAll('input, select, textarea')].filter((c) => (c as HTMLInputElement).type !== 'hidden').map((c) => {
            const rotulo = c.getAttribute('aria-label') || c.closest('label')?.childNodes[0]?.textContent?.trim() || (c.id && d.querySelector(`label[for="${c.id}"]`)?.textContent?.trim()) || c.getAttribute('name') || '';
            return `${c.tagName.toLowerCase()}${(c as HTMLInputElement).type ? ':' + (c as HTMLInputElement).type : ''} ${rotulo}`.trim();
          });
          const resposta = { dialogo: d.querySelector('h2')?.textContent?.trim() ?? d.getAttribute('aria-label') ?? '', campos, acoes: [...d.querySelectorAll('button')].map((b) => (b.getAttribute('aria-label') || b.textContent || '').trim()).filter(Boolean) };
          d.close();
          return resposta;
        }, botao);
        if (aberto) formularios[botao] = aberto;
        // Um botão que troca de área (ex.: "Ver todas") volta para a área mapeada.
        if (await browser.evaluate(() => location.hash) !== `#${rota}`) await app.open(`/portal/#${rota}`);
      }
      await gravar(await alvoDe(browser), rota, { menu, ...area, formularios });

      if (!semJev) {
        await browser.evaluate(() => document.querySelector('#view-root h1')?.scrollIntoView({ block: 'center' }));
        await agent.assert(`o título "${area.titulo}" aparece na tela`, { vision: 'only' });
      }
    });
  }
});
