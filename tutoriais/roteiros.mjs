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
// Rola até o bloco ficar no alto da janela, abaixo da barra do portal.
const rolar = (sel, folga = 140) => async (page) => {
  await page.evaluate(([s, f]) => { const e = document.querySelector(`#view-root ${s}`); if (e) window.scrollTo(0, e.getBoundingClientRect().top + window.scrollY - f); }, [sel, folga]);
  await page.waitForTimeout(350);
};
const bloco = (sel) => (page) => page.locator(`#view-root ${sel}`).first();
const botao = (nome) => (page) => page.locator('#view-root').getByRole('button', { name: nome, exact: true }).first();
// Clica no botão do cabeçalho e espera a janela abrir.
const clicar = (nome, preencher) => async (page) => {
  await noTopo(page);
  await botao(nome)(page).click();
  await dialogo(page).waitFor();
  if (preencher) await preencher(dialogo(page));
  await page.waitForTimeout(350);
};
const fechar = async (page) => { await page.evaluate(() => document.querySelector('dialog[open]')?.close()); };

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
  {
    id: 'rotinas-e-check-ins',
    titulo: 'Rotinas e check-ins',
    resumo: 'Acompanhar as rotinas do dia e iniciar um check-in.',
    area: 'routines',
    acao: 'Abrir Rotinas e check-ins',
    trilha: 'rotina-da-rt',
    cenas: [
      { capitulo: 'O dia da carteira', fala: 'Em Rotinas e check-ins, você vê o que está programado para hoje em cada unidade, o que já foi concluído e o que está em andamento.', preparar: abrir('#routines'), foco: bloco('.metrics-row'), balao: 'O dia de cada unidade' },
      { capitulo: 'A lista de rotinas', fala: 'Cada rotina mostra o horário, a unidade, quem faz e a situação.', preparar: rolar('section.card'), foco: bloco('section.card table'), balao: 'Horário, unidade e situação' },
      { fala: 'Use os filtros para ver só uma unidade ou só o que falta fazer.', preparar: async () => {}, foco: bloco('[data-filter="routine-unit"]'), balao: 'Filtre por unidade' },
      { capitulo: 'Novo check-in', fala: 'Para começar uma visita, toque em Novo check-in.', preparar: noTopo, foco: botao('Novo check-in'), balao: 'Comece a visita', clique: true },
      { fala: 'Escolha a rotina, a unidade, o responsável e o horário, e inicie. O roteiro pode ser preenchido aqui ou no aplicativo.', preparar: clicar('Novo check-in'), foco: dialogo, balao: 'Rotina, unidade e horário' },
    ],
    resumoFinal: { fala: 'Resumindo: confira as rotinas do dia, filtre pela unidade e inicie o check-in direto daqui.', itens: ['Confira as rotinas do dia', 'Filtre por unidade e situação', 'Inicie o check-in aqui ou no app'] },
  },
  {
    id: 'nao-conformidades',
    titulo: 'Não conformidades',
    resumo: 'Do achado da visita à ação corretiva e à verificação.',
    area: 'issues',
    acao: 'Abrir Não conformidades',
    trilha: 'rotina-da-rt',
    cenas: [
      { capitulo: 'O painel', fala: 'Achado sem ação vira problema repetido. Aqui, cada não conformidade segue até a ação corretiva e a verificação.', preparar: abrir('#issues'), foco: bloco('.metrics-row'), balao: 'Do achado à verificação' },
      { capitulo: 'As etapas', fala: 'Os achados ficam em colunas por etapa: pendente, em andamento, em verificação e concluída.', preparar: rolar('.action-board'), foco: bloco('.action-board'), balao: 'Uma coluna por etapa' },
      { fala: 'Cada cartão traz a severidade, a unidade e o botão Acompanhar, que abre a ação ligada a ele.', preparar: async () => {}, foco: (page) => page.locator('#view-root .action-board article').first(), balao: 'Severidade e acompanhamento' },
      { capitulo: 'Registrar', fala: 'Para lançar um achado novo, toque em Registrar ocorrência.', preparar: noTopo, foco: botao('Registrar ocorrência'), balao: 'Lance o achado', clique: true },
      { fala: 'Descreva o achado, escolha a unidade, a seção, a severidade e o responsável.', preparar: clicar('Registrar ocorrência'), foco: dialogo, balao: 'Achado, severidade e responsável' },
    ],
    resumoFinal: { fala: 'Resumindo: registre o achado na hora, acompanhe cada etapa e só encerre depois de verificar.', itens: ['Registre o achado na hora', 'Acompanhe cada etapa', 'Encerre só depois de verificar'] },
  },
  {
    id: 'plano-de-acao',
    titulo: 'Plano de ação',
    resumo: 'Ações corretivas com responsável, prazo e verificação.',
    area: 'actions',
    acao: 'Abrir Plano de ação',
    trilha: 'rotina-da-rt',
    cenas: [
      { capitulo: 'O resumo', fala: 'No Plano de ação, os cartões mostram o que está pendente, o que está em andamento e o que aguarda a verificação.', preparar: abrir('#actions'), foco: bloco('.metrics-row'), balao: 'Pendente até verificado' },
      { capitulo: 'A lista', fala: 'Cada ação vem ligada à não conformidade que a originou, com a unidade, o responsável e o prazo.', preparar: rolar('.toolbar'), foco: bloco('section.card table'), balao: 'Ocorrência, dono e prazo' },
      { fala: 'A etapa muda na própria linha, sem abrir outra tela.', preparar: async () => {}, foco: (page) => page.locator('#view-root tbody tr select').first(), balao: 'Mude a etapa na linha' },
      { capitulo: 'Nova ação', fala: 'Para criar uma ação, toque em Nova ação.', preparar: noTopo, foco: botao('Nova ação'), balao: 'Crie a ação', clique: true },
      { fala: 'Diga o que precisa ser feito, a unidade, o responsável e o prazo. A referência liga a ação à ocorrência.', preparar: clicar('Nova ação'), foco: dialogo, balao: 'O quê, quem e até quando' },
    ],
    resumoFinal: { fala: 'Resumindo: toda ação tem dono e prazo, a etapa anda na própria linha, e a verificação fecha o ciclo.', itens: ['Toda ação tem dono e prazo', 'A etapa muda na própria linha', 'A verificação fecha o ciclo'] },
  },
  {
    id: 'ocorrencias',
    titulo: 'Ocorrências e reclamações',
    resumo: 'Reclamações, suspeitas de DTA e falhas de energia ou água.',
    area: 'ocorrencias',
    acao: 'Abrir Ocorrências',
    trilha: 'rotina-da-rt',
    cenas: [
      { capitulo: 'O resumo', fala: 'Em Ocorrências ficam as reclamações de clientes, as suspeitas de doença transmitida por alimento, o corpo estranho e a falta de energia ou água.', preparar: abrir('#ocorrencias'), foco: bloco('.metrics-row'), balao: 'Abertas, em investigação, encerradas' },
      { capitulo: 'A lista', fala: 'A lista mostra quando aconteceu, a categoria, a gravidade, a unidade e quem registrou.', preparar: rolar('.ocorrencias-filtros'), foco: bloco('section.card table'), balao: 'Categoria e gravidade' },
      { fala: 'Filtre por unidade, categoria ou situação para achar o caso certo.', preparar: async () => {}, foco: bloco('.ocorrencias-filtros'), balao: 'Filtre os casos' },
      { capitulo: 'Registrar', fala: 'A equipe registra a ocorrência na hora, pelo botão Registrar ocorrência.', preparar: noTopo, foco: botao('Registrar ocorrência'), balao: 'Registre na hora', clique: true },
      { fala: 'Depois, a responsável técnica investiga e encerra com a conclusão.', preparar: clicar('Registrar ocorrência'), foco: dialogo, balao: 'Investigue e conclua' },
    ],
    resumoFinal: { fala: 'Resumindo: registre na hora, investigue cada caso e encerre sempre com a conclusão.', itens: ['Registre a ocorrência na hora', 'Investigue cada caso', 'Encerre com a conclusão'] },
  },
  {
    id: 'agenda',
    titulo: 'Agenda',
    resumo: 'Visitas, rotinas e retornos de toda a carteira.',
    area: 'agenda',
    acao: 'Abrir Agenda',
    trilha: 'rotina-da-rt',
    cenas: [
      { capitulo: 'O resumo', fala: 'Na Agenda ficam as visitas, as rotinas e os retornos de toda a carteira, por unidade e responsável.', preparar: abrir('#agenda'), foco: bloco('.metrics-row'), balao: 'Hoje, semana e retornos' },
      { capitulo: 'Os compromissos', fala: 'A lista mostra a data, o compromisso, a unidade, quem vai e a situação.', preparar: rolar('section.card'), foco: bloco('section.card table'), balao: 'Data, unidade e quem vai' },
      { fala: 'Filtre por unidade ou por tipo de compromisso.', preparar: async () => {}, foco: bloco('[data-filter="agenda-unit"]'), balao: 'Filtre por unidade e tipo' },
      { capitulo: 'Novo compromisso', fala: 'Para marcar uma visita ou um retorno, toque em Novo compromisso.', preparar: noTopo, foco: botao('Novo compromisso'), balao: 'Marque na agenda', clique: true },
      { fala: 'Dê um nome, escolha a unidade, o responsável, a data, o horário e o tipo, e adicione.', preparar: clicar('Novo compromisso'), foco: dialogo, balao: 'Quem, onde e quando' },
    ],
    resumoFinal: { fala: 'Resumindo: planeje a semana na agenda, filtre por unidade e marque cada compromisso com responsável.', itens: ['Planeje a semana da carteira', 'Filtre por unidade e tipo', 'Cada compromisso com responsável'] },
  },
  {
    id: 'relatorios',
    titulo: 'Relatórios',
    resumo: 'Indicadores da carteira, PDFs para a fiscalização e exportação.',
    area: 'reports',
    acao: 'Abrir Relatórios',
    trilha: 'rotina-da-rt',
    cenas: [
      { capitulo: 'O recorte', fala: 'Em Relatórios, comece pelo recorte: a unidade, o período e o modelo de visita.', preparar: abrir('#reports'), foco: bloco('.toolbar'), balao: 'Unidade, período e modelo' },
      { capitulo: 'Indicadores', fala: 'O gráfico mostra a evolução da conformidade, e os cartões ao lado resumem rotinas, visitas e ações com desfecho.', preparar: async () => {}, foco: bloco('.grid-two'), balao: 'Evolução da carteira' },
      { capitulo: 'Documentos', fala: 'Os documentos para a fiscalização saem em PDF, prontos para imprimir.', preparar: rolar('.report-docs'), foco: bloco('.report-docs'), balao: 'PDF para a fiscalização' },
      { capitulo: 'Exportar', fala: 'E todos os registros podem ser exportados em planilhas, por período.', preparar: rolar('.export-card', 300), foco: bloco('.export-card'), balao: 'Planilhas por período' },
    ],
    resumoFinal: { fala: 'Resumindo: escolha o recorte, acompanhe os indicadores e tire os documentos em PDF quando a fiscalização pedir.', itens: ['Escolha unidade e período', 'Acompanhe os indicadores', 'PDF e planilhas quando precisar'] },
  },
  {
    id: 'mural',
    titulo: 'Mural',
    resumo: 'Avisos para a equipe e os clientes, com confirmação de leitura.',
    area: 'mural',
    acao: 'Abrir Mural',
    trilha: 'rotina-da-rt',
    cenas: [
      { capitulo: 'Os avisos', fala: 'No Mural, você publica avisos para a equipe da cozinha e para os clientes.', preparar: abrir('#mural'), foco: bloco('.mural-list'), balao: 'Avisos em vigor' },
      { capitulo: 'Quem leu', fala: 'Cada aviso mostra quantas pessoas já confirmaram a leitura e quem ainda falta.', preparar: async () => {}, foco: (page) => page.locator('#view-root .mural-list > *').first(), balao: 'Confirmação de leitura' },
      { capitulo: 'Novo aviso', fala: 'Para publicar, toque em Novo aviso.', preparar: noTopo, foco: botao('Novo aviso'), balao: 'Publique um aviso', clique: true },
      { fala: 'Escreva o aviso, escolha para quem vai e até quando vale.', preparar: clicar('Novo aviso'), foco: dialogo, balao: 'Para quem e até quando' },
    ],
    resumoFinal: { fala: 'Resumindo: publique o aviso, acompanhe quem leu e cobre quem ainda falta.', itens: ['Publique o aviso no mural', 'Acompanhe quem leu', 'Cobre quem ainda falta'] },
  },
  {
    id: 'clientes-e-contratos',
    titulo: 'Clientes e contratos',
    resumo: 'Contratos, horas trabalhadas e o financeiro da consultoria.',
    area: 'clients',
    acao: 'Abrir Clientes e contratos',
    trilha: 'rotina-da-rt',
    cenas: [
      { capitulo: 'O mês', fala: 'Em Clientes e contratos, o resumo mostra quanto está contratado por mês e quantas horas já foram trabalhadas.', preparar: abrir('#clients'), foco: bloco('.client-summary'), balao: 'Contratado e trabalhado' },
      { capitulo: 'Os clientes', fala: 'Para cada cliente, você vê o contrato, as visitas e as horas do mês, e o valor por hora.', preparar: async () => {}, foco: bloco('section.card table'), balao: 'Visitas e horas do mês' },
      { capitulo: 'Lançar horas', fala: 'Horas fora das visitas entram pelo botão Lançar horas.', preparar: noTopo, foco: botao('Lançar horas'), balao: 'Horas avulsas', clique: true },
      { capitulo: 'Financeiro', fala: 'E a aba Financeiro reúne o que foi cobrado e o que falta receber.', preparar: async (page) => { await fechar(page); await page.locator('#view-root').getByRole('tab', { name: 'Financeiro' }).click(); await page.waitForTimeout(600); }, foco: (page) => page.locator('#view-root').getByRole('tab', { name: 'Financeiro' }), balao: 'Cobranças e recebimentos' },
    ],
    resumoFinal: { fala: 'Resumindo: acompanhe as horas de cada contrato, lance o trabalho avulso e confira o financeiro do mês.', itens: ['Horas por contrato', 'Lance o trabalho avulso', 'Confira o financeiro do mês'] },
  },
  {
    id: 'documentos-e-pops',
    titulo: 'Documentos e POPs',
    resumo: 'Procedimentos, laudos e checklists com vencimento à vista.',
    area: 'documents',
    acao: 'Abrir Documentos e POPs',
    trilha: 'seguranca-alimentar',
    cenas: [
      { capitulo: 'O acervo', fala: 'Em Documentos e POPs ficam os procedimentos, os laudos e os checklists de cada unidade.', preparar: abrir('#documents'), foco: bloco('.metrics-row'), balao: 'Acervo e vigência' },
      { capitulo: 'Vencimentos', fala: 'Cada documento mostra a versão, a unidade e quando vence. O selo avisa o que precisa ser renovado.', preparar: rolar('.record-grid'), foco: (page) => page.locator('#view-root .record-grid > *').nth(1), balao: 'Renovar antes de vencer' },
      { capitulo: 'Filtros', fala: 'Use os filtros do alto para ver só os documentos ou só os checklists.', preparar: noTopo, foco: (page) => page.locator('#view-root .page-header-actions'), balao: 'Documentos ou checklists' },
      { capitulo: 'Dossiê', fala: 'E o pacote de consulta junta tudo de um período, para mostrar na fiscalização.', preparar: rolar('section.card.card-pad'), foco: bloco('section.card.card-pad'), balao: 'Pacote para a fiscalização' },
    ],
    resumoFinal: { fala: 'Resumindo: mantenha o acervo em dia, renove o que o selo avisar e use o pacote na fiscalização.', itens: ['Acervo de cada unidade', 'Renove o que o selo avisar', 'Pacote pronto para a fiscalização'] },
  },
  {
    id: 'plano-appcc',
    titulo: 'Plano APPCC',
    resumo: 'Fluxos, perigos e pontos críticos montados a partir das fichas.',
    area: 'appcc',
    acao: 'Abrir Plano APPCC',
    trilha: 'seguranca-alimentar',
    cenas: [
      { capitulo: 'De onde vem', fala: 'O Plano APPCC é montado a partir das fichas técnicas, dos equipamentos e dos produtos da unidade.', preparar: abrir('#appcc'), foco: bloco('.appcc-summary'), balao: 'Montado com os seus dados' },
      { capitulo: 'Fluxos', fala: 'Os fluxos agrupam as preparações por família e marcam os pontos críticos de controle em cada etapa.', preparar: rolar('.appcc-section'), foco: bloco('.appcc-section'), balao: 'Pontos críticos por etapa' },
      { capitulo: 'Perigos e controles', fala: 'Para cada etapa, o plano traz o perigo, o limite, a monitorização e a ação corretiva.', preparar: rolar('.appcc-section:nth-of-type(2)'), foco: (page) => page.locator('#view-root .appcc-section').nth(1), balao: 'Perigo, limite e ação' },
      { capitulo: 'PDF', fala: 'A responsável técnica confere no local, valida, assina e baixa o PDF.', preparar: noTopo, foco: botao('Baixar PDF'), balao: 'Valide e baixe o PDF' },
    ],
    resumoFinal: { fala: 'Resumindo: mantenha as fichas em dia, confira os pontos críticos no local e valide o plano.', itens: ['Fichas técnicas em dia', 'Confira os pontos críticos', 'Valide, assine e baixe'] },
  },
  {
    id: 'alergenos',
    titulo: 'Alérgenos',
    resumo: 'A matriz de alérgenos das preparações, para o salão e o QR.',
    area: 'alergenos',
    acao: 'Abrir Alérgenos',
    trilha: 'seguranca-alimentar',
    cenas: [
      { capitulo: 'A matriz', fala: 'Em Alérgenos, a matriz cruza cada preparação com os grupos de alérgenos, a partir das fichas técnicas e dos insumos.', preparar: abrir('#alergenos'), foco: bloco('.allergen-matrix'), balao: 'Preparação por alérgeno' },
      { capitulo: 'Filtrar', fala: 'Toque num alérgeno para ver só as preparações sem ele. É a resposta para o cliente com alergia.', preparar: async (page) => { await page.locator('#view-root').getByRole('button', { name: 'leite', exact: true }).click(); await page.waitForTimeout(500); }, foco: bloco('.allergen-toolbar'), balao: 'Só o que não tem' },
      { capitulo: 'Imprimir', fala: 'A matriz sai em PDF ou impressa, para deixar no salão.', preparar: noTopo, foco: botao('Matriz (PDF)'), balao: 'Para o salão' },
      { capitulo: 'QR', fala: 'Com a conta, a gestão também publica uma página por QR para o cliente consultar.', preparar: rolar('.allergen-public'), foco: bloco('.allergen-public'), balao: 'Consulta por QR' },
    ],
    resumoFinal: { fala: 'Resumindo: mantenha os insumos completos, filtre pelo alérgeno do cliente e deixe a matriz à vista.', itens: ['Insumos completos nas fichas', 'Filtre pelo alérgeno', 'Matriz à vista do cliente'] },
  },
  {
    id: 'manual-e-pops',
    titulo: 'Manual e POPs',
    resumo: 'O Manual de Boas Práticas e os quatro POPs obrigatórios.',
    area: 'manual',
    acao: 'Abrir Manual e POPs',
    trilha: 'seguranca-alimentar',
    cenas: [
      { capitulo: 'O que falta', fala: 'Em Manual e POPs, o Bopra monta o Manual de Boas Práticas e os quatro POPs com o cadastro da unidade. O alto da tela lista o que ainda falta preencher.', preparar: abrir('#manual'), foco: bloco('.bp-block'), balao: 'O que falta preencher' },
      { capitulo: 'Os documentos', fala: 'Escolha o documento na lista para ver a prévia, seção por seção.', preparar: rolar('.bp-layout'), foco: bloco('.bp-layout'), balao: 'Manual e POPs' },
      { capitulo: 'PDF', fala: 'A responsável técnica completa, confere no local, valida e baixa o PDF.', preparar: noTopo, foco: botao('Baixar PDF'), balao: 'Valide e baixe o PDF' },
    ],
    resumoFinal: { fala: 'Resumindo: complete o cadastro, confira cada seção e valide os documentos.', itens: ['Complete o que falta', 'Confira cada seção', 'Valide e baixe o PDF'] },
  },
  {
    id: 'legislacao',
    titulo: 'Legislação',
    resumo: 'As normas que a operação segue, com o que cada uma exige.',
    area: 'legislation',
    acao: 'Abrir Legislação',
    trilha: 'seguranca-alimentar',
    cenas: [
      { capitulo: 'Mudanças', fala: 'Em Legislação, o alto da tela avisa as mudanças programadas, com a data em que passam a valer.', preparar: abrir('#legislation'), foco: (page) => page.locator('#view-root .legal-area > *').first(), balao: 'Mudanças com data' },
      { capitulo: 'Buscar', fala: 'Busque uma norma pelo nome ou pelo assunto, e filtre por esfera, tema e situação.', preparar: async () => {}, foco: (page) => page.locator('#view-root input[type="search"], #view-root input').first(), balao: 'Busque a norma' },
      { capitulo: 'A norma', fala: 'Cada norma mostra o que exige na prática, onde o Bopra ajuda e o link para o texto oficial.', preparar: async (page) => { await page.evaluate(() => window.scrollBy(0, 360)); await page.waitForTimeout(300); }, foco: (page) => page.getByRole('heading', { name: 'RDC 216/2004', level: 2 }).or(page.getByRole('heading', { name: 'RDC 216/2004', level: 3 })).first(), balao: 'O que exige na prática' },
    ],
    resumoFinal: { fala: 'Resumindo: fique de olho nas mudanças, busque a norma pelo assunto e vá direto ao que ela exige.', itens: ['Mudanças com data', 'Busque pelo assunto', 'O que a norma exige na prática'] },
  },
  {
    id: 'recolhimento',
    titulo: 'Recolhimento',
    resumo: 'Do insumo ao que foi produzido com ele, em todas as unidades.',
    area: 'recall',
    acao: 'Abrir Recolhimento',
    trilha: 'seguranca-alimentar',
    cenas: [
      { capitulo: 'O insumo', fala: 'Quando um fornecedor recolhe um insumo, comece aqui: escolha o insumo que está sendo recolhido.', preparar: abrir('#recall'), foco: bloco('.recall-form'), balao: 'Escolha o insumo' },
      { capitulo: 'Os lotes', fala: 'O Bopra mostra os lotes produzidos com ele, em todas as unidades, para tirar de uso na hora.', preparar: async (page) => { const s = page.locator('#view-root .recall-form select').first(); await s.selectOption({ index: 1 }); await page.waitForTimeout(800); await page.evaluate(() => window.scrollBy(0, 200)); }, foco: (page) => page.locator('#view-root .recall-form ~ *').first(), balao: 'Os lotes atingidos' },
      { capitulo: 'Atalhos', fala: 'Do recolhimento, você vai direto às validades e às fichas técnicas.', preparar: noTopo, foco: (page) => page.locator('#view-root .page-header-actions'), balao: 'Validades e fichas' },
    ],
    resumoFinal: { fala: 'Resumindo: escolha o insumo, veja os lotes atingidos e retire tudo de uso com o registro.', itens: ['Escolha o insumo recolhido', 'Veja os lotes atingidos', 'Retire de uso com registro'] },
  },
  {
    id: 'unidades',
    titulo: 'Unidades',
    resumo: 'As unidades da carteira, com conformidade e pendências.',
    area: 'units',
    acao: 'Abrir Unidades',
    trilha: 'primeiros-passos',
    cenas: [
      { capitulo: 'A carteira', fala: 'Em Unidades fica a sua carteira. Cada cartão mostra a conformidade, as rotinas do dia e as não conformidades abertas.', preparar: abrir('#units'), foco: (page) => page.locator('#view-root .record-grid > *').first(), balao: 'Conformidade e pendências' },
      { capitulo: 'Buscar', fala: 'Busque pelo nome ou pelo município, e filtre por situação.', preparar: async () => {}, foco: bloco('.toolbar'), balao: 'Busque a unidade' },
      { capitulo: 'Nova unidade', fala: 'Para cadastrar, toque em Nova unidade.', preparar: noTopo, foco: botao('Nova unidade'), balao: 'Cadastre a unidade', clique: true },
      { fala: 'Informe o nome, o município e a situação inicial. Depois, complete o cadastro na própria unidade.', preparar: clicar('Nova unidade'), foco: dialogo, balao: 'Nome, município e situação' },
    ],
    resumoFinal: { fala: 'Resumindo: cadastre cada unidade, acompanhe a conformidade pelo cartão e entre na unidade para ver os detalhes.', itens: ['Cadastre cada unidade', 'Acompanhe pelo cartão', 'Entre para ver os detalhes'] },
  },
  {
    id: 'equipe-e-acessos',
    titulo: 'Equipe e acessos',
    resumo: 'Convidar pessoas e definir o que cada perfil vê.',
    area: 'team',
    acao: 'Abrir Equipe e acessos',
    trilha: 'primeiros-passos',
    cenas: [
      { capitulo: 'A equipe', fala: 'Em Equipe e acessos, cada cartão mostra a pessoa, o perfil e as unidades a que ela tem acesso.', preparar: abrir('#team'), foco: (page) => page.locator('#view-root .record-grid > *').first(), balao: 'Perfil e unidades' },
      { capitulo: 'Perfis', fala: 'A tabela explica o que cada perfil vê: responsável técnica, nutricionista ou equipe da cozinha.', preparar: rolar('section.card'), foco: bloco('section.card table'), balao: 'O que cada perfil vê' },
      { capitulo: 'Convidar', fala: 'Para trazer alguém, toque em Convidar pessoa.', preparar: noTopo, foco: botao('Convidar pessoa'), balao: 'Convide a pessoa', clique: true },
      { fala: 'Informe o nome, o perfil e a unidade. A pessoa recebe o convite por e-mail e cria a própria senha.', preparar: clicar('Convidar pessoa'), foco: dialogo, balao: 'Nome, perfil e unidade' },
    ],
    resumoFinal: { fala: 'Resumindo: convide cada pessoa com o perfil certo e dê acesso só às unidades em que ela trabalha.', itens: ['Convide cada pessoa', 'Escolha o perfil certo', 'Acesso só às suas unidades'] },
  },
  {
    id: 'configuracoes',
    titulo: 'Configurações',
    resumo: 'A identidade nos relatórios e os avisos por e-mail.',
    area: 'settings',
    acao: 'Abrir Configurações',
    trilha: 'primeiros-passos',
    cenas: [
      { capitulo: 'Identidade', fala: 'Em Configurações, defina como a sua consultoria aparece nos relatórios: o nome, o registro, o contato e o logo.', preparar: abrir('#settings'), foco: bloco('.identity-settings'), balao: 'Seu nome nos relatórios' },
      { capitulo: 'Prévia', fala: 'A prévia ao lado mostra o cabeçalho do PDF enquanto você preenche.', preparar: async () => {}, foco: (page) => page.locator('#view-root .identity-settings').getByText('Prévia do cabeçalho do PDF').locator('xpath=..'), balao: 'Veja antes de salvar' },
      { capitulo: 'Avisos', fala: 'Logo abaixo, escolha o que chega no seu e-mail: vencimentos, temperaturas e pendências.', preparar: rolar('.alerts-settings'), foco: bloco('.alerts-settings'), balao: 'O que chega no e-mail' },
    ],
    resumoFinal: { fala: 'Resumindo: coloque a sua identidade nos relatórios e escolha os avisos que quer receber.', itens: ['Sua identidade nos relatórios', 'Confira a prévia do PDF', 'Escolha os avisos por e-mail'] },
  },
  {
    id: 'fichas-tecnicas',
    titulo: 'Fichas técnicas',
    resumo: 'Produtos, fichas com custo por porção e o cadastro de insumos.',
    area: 'products',
    acao: 'Abrir Fichas técnicas',
    trilha: 'producao-e-equipe',
    cenas: [
      { capitulo: 'Os produtos', fala: 'Em Fichas técnicas, cada produto mostra o custo total, o custo por porção e o preço sugerido.', preparar: abrir('#products'), foco: (page) => page.locator('#view-root .record-grid > *').first(), balao: 'Custo por porção' },
      { capitulo: 'Nova ficha', fala: 'Para cadastrar uma receita, toque em Nova ficha.', preparar: noTopo, foco: botao('Nova ficha'), balao: 'Cadastre a receita', clique: true },
      { fala: 'Informe as porções, o rendimento, a conservação e a validade, e acrescente os ingredientes com a quantidade e o fator de correção.', preparar: clicar('Nova ficha'), foco: dialogo, balao: 'Rendimento e ingredientes' },
      { capitulo: 'Insumos', fala: 'Os insumos guardam o preço de compra e os alérgenos, que alimentam o custo e a matriz de alérgenos.', preparar: async (page) => { await fechar(page); await rolar('section.card:nth-of-type(2)')(page); }, foco: (page) => page.locator('#view-root section.card').nth(1), balao: 'Preço e alérgenos' },
    ],
    resumoFinal: { fala: 'Resumindo: cadastre os insumos com preço, monte a ficha com o rendimento e acompanhe o custo por porção.', itens: ['Insumos com preço e alérgenos', 'Ficha com rendimento', 'Custo por porção na hora'] },
  },
  {
    id: 'fornecedores',
    titulo: 'Fornecedores',
    resumo: 'Quem entrega para as unidades e os documentos em dia.',
    area: 'suppliers',
    acao: 'Abrir Fornecedores',
    trilha: 'producao-e-equipe',
    cenas: [
      { capitulo: 'O resumo', fala: 'Em Fornecedores, o resumo do alto conta os fornecedores ativos e os documentos vencidos ou perto de vencer.', preparar: abrir('#suppliers'), foco: bloco('.client-summary'), balao: 'Documentos em dia' },
      { capitulo: 'Os documentos', fala: 'Cada cartão mostra o contato e os documentos, como alvará e licença sanitária, com a validade em cores.', preparar: async () => {}, foco: (page) => page.locator('#view-root .supplier-grid > *').first(), balao: 'Validade em cores' },
      { capitulo: 'Novo fornecedor', fala: 'Para cadastrar, toque em Novo fornecedor.', preparar: noTopo, foco: botao('Novo fornecedor'), balao: 'Cadastre o fornecedor', clique: true },
      { fala: 'Informe o nome, o contato e as categorias, e acrescente cada documento com a validade.', preparar: clicar('Novo fornecedor'), foco: dialogo, balao: 'Contato e documentos' },
    ],
    resumoFinal: { fala: 'Resumindo: cadastre quem entrega, guarde os documentos com a validade e renove antes de vencer.', itens: ['Cadastre quem entrega', 'Documentos com validade', 'Renove antes de vencer'] },
  },
  {
    id: 'cursos-da-equipe',
    titulo: 'Cursos da equipe',
    resumo: 'Atribuir cursos, acompanhar quem está em dia e o registro em PDF.',
    area: 'trainings',
    acao: 'Abrir Treinamentos',
    trilha: 'producao-e-equipe',
    cenas: [
      { capitulo: 'Quem está em dia', fala: 'Em Treinamentos, a aba Cursos da equipe mostra, pessoa por pessoa, os cursos em dia, pendentes ou vencidos.', preparar: abrir('#trainings'), foco: bloco('table'), balao: 'Situação por pessoa' },
      { capitulo: 'Atribuir', fala: 'Para pedir um curso, toque em Atribuir curso e escolha o curso, a pessoa ou a unidade e o prazo.', preparar: async (page) => { await noTopo(page); }, foco: botao('Atribuir curso'), balao: 'Atribua com prazo', clique: true },
      { capitulo: 'Os cursos', fala: 'Cada curso tem lições curtas e um questionário. Com a nota mínima, o curso fica em dia.', preparar: async (page) => { await page.locator('#view-root article').first().scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, 200)); await page.waitForTimeout(300); }, foco: (page) => page.locator('#view-root article').first(), balao: 'Lições e questionário' },
      { capitulo: 'Registro em PDF', fala: 'E o registro em PDF de cada pessoa sai com o curso, a data, a nota e a assinatura.', preparar: async (page) => { await page.locator('#view-root table').first().scrollIntoViewIfNeeded(); await page.waitForTimeout(300); }, foco: (page) => page.locator('#view-root').getByRole('button', { name: 'Registro em PDF' }).first(), balao: 'Comprovante da capacitação' },
    ],
    resumoFinal: { fala: 'Resumindo: atribua os cursos com prazo, acompanhe quem está em dia e guarde o registro em PDF.', itens: ['Atribua os cursos com prazo', 'Acompanhe quem está em dia', 'Guarde o registro em PDF'] },
  },
];

export const TRILHAS = [
  { id: 'primeiros-passos', titulo: 'Primeiros passos' },
  { id: 'rotina-da-rt', titulo: 'Rotina da responsável técnica' },
  { id: 'seguranca-alimentar', titulo: 'Segurança alimentar' },
  { id: 'producao-e-equipe', titulo: 'Produção e equipe' },
];
