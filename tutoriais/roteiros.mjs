// Roteiros dos vídeos "Como usar o Bopra" (portal > Treinamentos > Como usar o Bopra).
//
// Cada vídeo tem cerca de 50 s: abertura, cenas e um resumo. Cada cena diz:
// - fala: o que o locutor diz (frases curtas; cada frase vira uma legenda);
// - capitulo: quando presente, a cena abre um capítulo clicável no player;
// - preparar(page): o que fazer no portal de demonstração antes da captura;
// - foco(page): o controle que a câmera aproxima, com o contorno e o cursor;
// - balao: o texto curto que aparece ao lado do foco;
// - clique: o cursor clica no foco (o clique em si acontece no preparar da cena seguinte).
//
// As telas vêm do portal de demonstração (portal/index.html?demo=1), com dados
// fictícios, capturadas por capturar.mjs. Nada aqui é desenho: se a tela do
// portal mudar, basta rodar a produção de novo (README.md).

const abrir = (hash) => async (page) => {
  await page.evaluate((h) => { document.querySelector('dialog[open]')?.close(); location.hash = h; }, hash);
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  await page.waitForTimeout(700);
  await page.evaluate(() => window.scrollTo(0, 0));
};
const dialogo = (page) => page.locator('dialog[open]').first();
const noTopo = async (page) => { await page.evaluate(() => window.scrollTo(0, 0)); };

export const VIDEOS = [
  {
    id: 'tour-do-painel',
    titulo: 'Tour do painel',
    resumo: 'O menu, as pendências do dia, a busca e o guia de cada área.',
    area: 'dashboard',
    acao: 'Abrir a Visão geral',
    trilha: 'primeiros-passos',
    cenas: [
      {
        capitulo: 'A Visão geral',
        fala: 'Esta é a Visão geral do Bopra. Logo cedo, ela mostra o que precisa da sua atenção em todas as unidades.',
        preparar: abrir('#dashboard'),
        foco: (page) => page.locator('#view-root .page-header'),
        balao: 'O dia da operação numa tela',
      },
      {
        fala: 'Os cartões contam as pendências críticas, o que pede atenção e as visitas do dia.',
        preparar: noTopo,
        foco: (page) => page.locator('#view-root .metric-grid, #view-root .kpi-grid, #view-root [class*="metric"]').first(),
        balao: 'Números do dia',
      },
      {
        capitulo: 'Pendências',
        fala: 'Em Pendências, o mais urgente vem primeiro. Cada linha já traz a ação: dar baixa, registrar ação ou abrir temperaturas.',
        preparar: async (page) => { await page.getByRole('heading', { name: 'Pendências' }).scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, 330)); await page.waitForTimeout(400); },
        foco: (page) => page.getByRole('button', { name: 'Dar baixa →' }).first(),
        balao: 'A ação já vem na linha',
      },
      {
        capitulo: 'Menu',
        fala: 'No menu à esquerda ficam todas as áreas, separadas por assunto.',
        preparar: noTopo,
        foco: (page) => page.locator('.sidebar nav, nav.sidebar-nav, .portal-nav').first(),
        balao: 'Todas as áreas, por assunto',
      },
      {
        capitulo: 'Busca',
        fala: 'Para achar uma unidade, um lote ou um registro, use a busca, ou o atalho Control K.',
        preparar: async (page) => { await page.locator('#global-search').fill('molho'); await page.waitForTimeout(600); },
        foco: (page) => page.locator('.global-search'),
        balao: 'Busca em todas as áreas',
      },
      {
        capitulo: 'Guia da área',
        fala: 'E, em qualquer área, o botão de ajuda mostra o guia passo a passo daquela tela.',
        preparar: async (page) => { await page.locator('#global-search').fill(''); await page.keyboard.press('Escape'); await page.waitForTimeout(300); },
        foco: (page) => page.locator('[data-guia-rever]').first(),
        balao: 'Rever o guia desta área',
        clique: true,
      },
    ],
    resumoFinal: {
      fala: 'Resumindo: comece o dia pela Visão geral, resolva as pendências pela própria linha e use a busca para chegar rápido.',
      itens: ['Comece o dia pela Visão geral', 'Resolva a pendência pela própria linha', 'Busca com Ctrl K e guia em cada área'],
    },
  },
  {
    id: 'validades-e-lotes',
    titulo: 'Validades e lotes',
    resumo: 'Registrar um lote, acompanhar o semáforo e dar baixa com motivo.',
    area: 'lots',
    acao: 'Abrir Validades e lotes',
    trilha: 'seguranca-alimentar',
    cenas: [
      {
        capitulo: 'O semáforo',
        fala: 'Vencimento perdido é comida no lixo e risco na fiscalização. Aqui, o semáforo mostra o que venceu, o que vence hoje e o que está no prazo.',
        preparar: abrir('#lots'),
        foco: (page) => page.locator('#view-root [class*="metric"]').first(),
        balao: 'Vencidos, vencem hoje, no prazo',
      },
      {
        capitulo: 'Novo lote',
        fala: 'Para registrar uma produção, toque em Novo lote.',
        preparar: noTopo,
        foco: (page) => page.getByRole('button', { name: 'Novo lote' }),
        balao: 'Registre cada produção',
        clique: true,
      },
      {
        fala: 'Escolha o produto, a unidade e o responsável. Confira a data de preparo e a validade, e salve.',
        preparar: async (page) => {
          await page.getByRole('button', { name: 'Novo lote' }).click();
          const d = dialogo(page);
          await d.waitFor();
          await d.getByLabel('Produto').selectOption({ index: 1 });
          await d.getByLabel('Unidade').selectOption({ index: 1 });
          await d.getByLabel('Responsável').selectOption({ index: 1 });
          await page.waitForTimeout(300);
        },
        foco: dialogo,
        balao: 'Produto, preparo e validade',
      },
      {
        capitulo: 'A lista de lotes',
        fala: 'O lote entra na lista com o código, a validade e a situação, em cores fáceis de ler.',
        preparar: async (page) => { await page.evaluate(() => document.querySelector('dialog[open]')?.close()); await page.locator('#view-root table').first().scrollIntoViewIfNeeded(); await page.waitForTimeout(400); },
        foco: (page) => page.locator('#view-root table').first(),
        balao: 'Código, validade e situação',
      },
      {
        capitulo: 'Etiqueta e rastreio',
        fala: 'Na própria linha, você gera a etiqueta em PDF e rastreia de onde o lote veio e para onde foi.',
        preparar: async () => {},
        foco: (page) => page.locator('#view-root tbody tr').first().locator('td').last(),
        balao: 'Etiqueta em PDF e rastreio',
      },
      {
        capitulo: 'Dar baixa',
        fala: 'Um lote vencido não pode ser usado. Toque em Dar baixa e registre o motivo da perda.',
        preparar: async (page) => {
          await page.locator('#view-root tbody tr').filter({ hasText: 'Vencido' }).getByRole('button', { name: /Dar baixa/ }).click();
          await dialogo(page).waitFor(); await page.waitForTimeout(300);
        },
        foco: dialogo,
        balao: 'Baixa sempre com motivo',
      },
    ],
    resumoFinal: {
      fala: 'Resumindo: registre cada lote, acompanhe o semáforo todos os dias e dê baixa sempre com o motivo.',
      itens: ['Registre cada lote produzido', 'Acompanhe o semáforo todo dia', 'Dê baixa sempre com o motivo'],
    },
  },
  {
    id: 'temperaturas',
    titulo: 'Temperaturas',
    resumo: 'Ler as medições, entender as cores e registrar uma nova leitura.',
    area: 'temperatures',
    acao: 'Abrir Temperaturas',
    trilha: 'seguranca-alimentar',
    cenas: [
      {
        capitulo: 'As medições',
        fala: 'Temperatura fora da faixa é risco direto para quem come. Em Temperaturas, você vê cada medição por equipamento, unidade e responsável.',
        preparar: abrir('#temperatures'),
        foco: (page) => page.locator('#view-root table').first(),
        balao: 'Cada leitura, com quem mediu',
      },
      {
        fala: 'Os cartões resumem quantas leituras estão dentro da faixa e quantas pedem acompanhamento.',
        preparar: noTopo,
        foco: (page) => page.locator('#view-root [class*="metric"]').first(),
        balao: 'Dentro da faixa ou acompanhar',
      },
      {
        capitulo: 'As cores',
        fala: 'A barra fala por si: azul está dentro da faixa, e âmbar pede acompanhamento.',
        preparar: async () => {},
        foco: (page) => page.locator('#view-root tbody tr').filter({ hasText: 'Acompanhar' }).first(),
        balao: 'Âmbar: perto do limite',
      },
      {
        capitulo: 'Nova medição',
        fala: 'Para registrar uma leitura, toque em Nova medição.',
        preparar: noTopo,
        foco: (page) => page.getByRole('button', { name: 'Nova medição' }),
        balao: 'Registre a leitura',
        clique: true,
      },
      {
        fala: 'Escolha o equipamento, a unidade e o responsável, digite a temperatura que o termômetro mostrou e salve.',
        preparar: async (page) => {
          await page.getByRole('button', { name: 'Nova medição' }).click();
          const d = dialogo(page);
          await d.waitFor();
          await d.getByLabel('Equipamento').selectOption({ index: 1 });
          await d.getByLabel('Temperatura (°C)').fill('4');
          await page.waitForTimeout(300);
        },
        foco: dialogo,
        balao: 'Equipamento e temperatura',
      },
      {
        capitulo: 'Fora da faixa',
        fala: 'Leitura que pede atenção também aparece nas pendências da Visão geral, até alguém registrar a ação.',
        preparar: async (page) => {
          await abrir('#dashboard')(page);
          await page.getByRole('heading', { name: 'Pendências' }).scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, 330)); await page.waitForTimeout(400);
        },
        foco: (page) => page.getByRole('button', { name: /Abrir temperaturas/ }).first(),
        balao: 'Vira pendência até a ação',
      },
    ],
    resumoFinal: {
      fala: 'Resumindo: faça a medição nos horários combinados, registre na hora e trate toda leitura fora da faixa.',
      itens: ['Medição nos horários combinados', 'Registre a leitura na hora', 'Fora da faixa pede ação corretiva'],
    },
  },
];

export const TRILHAS = [
  { id: 'primeiros-passos', titulo: 'Primeiros passos' },
  { id: 'seguranca-alimentar', titulo: 'Segurança alimentar' },
];
