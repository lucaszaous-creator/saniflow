// Guia de primeiro acesso do portal.
//
// Na primeira vez que a pessoa abre uma área principal, um balão aponta os
// controles mais importantes dela, um de cada vez, com Próximo, Voltar e
// Pular guia. Visto ou pulado, não volta sozinho para aquela pessoa naquela
// área (chave no localStorage com o id da pessoa e a área). O botão "Rever o
// guia desta área", na barra do alto, mostra de novo.
//
// O portal chama BopraGuia.aoDesenhar(area, pessoa) depois de desenhar uma
// área já carregada (portal.js, render). Os passos cujo controle não está na
// tela (perfil sem permissão, área sem dados) ficam de fora.
//
// O balão é um diálogo não modal: o foco vai para ele, Esc fecha (= pular) e,
// ao fechar, o foco volta ao controle apontado. No computador ele fica ao lado
// do controle, com a seta; no celular vira um cartão fixo no rodapé e o
// controle ganha o contorno de destaque.
//
// Os textos são em português; i18n.js troca pelo espanhol (i18n-es.js).
// `window.BopraGuiaAutomatico === false` desliga só a abertura automática
// (a suíte do e2e faz isso em e2e.config.ts); o "Rever o guia" segue valendo.
(() => {
  'use strict';
  const v = (seletor) => `#view-root ${seletor}`;
  const GUIAS = {
    dashboard: [
      { alvo: v('[data-unit-context]'), titulo: 'Filtre por unidade', texto: 'Escolha uma unidade para ver só os registros dela. A escolha vale para todas as áreas.' },
      { alvo: v('.page-header [data-action="go:agenda"]'), titulo: 'Abra a agenda do dia', texto: 'Visitas, rotinas e retornos marcados para a equipe.' },
      { alvo: v('.onboarding-card [data-action]'), titulo: 'Comece por estes passos', texto: 'Cadastre a equipe, os equipamentos e as rotinas para deixar a operação pronta.' },
      { alvo: '[data-guia-rever]', titulo: 'Reveja o guia quando quiser', texto: 'Este botão mostra de novo o guia da área em que você está.' },
    ],
    routines: [
      { alvo: v('[data-action="new-checkin"]'), titulo: 'Abra um check-in aqui', texto: 'Escolha o modelo de visita e a unidade. O roteiro pode ser preenchido aqui ou no app.' },
      { alvo: v('[data-action="routine-new"]'), titulo: 'Programe as rotinas', texto: 'Defina o que se repete, em que unidade e com que frequência.' },
      { alvo: v('[data-filter="routine-unit"]'), titulo: 'Filtre por unidade e situação', texto: 'Veja só o que está programado, em andamento ou concluído em cada unidade.' },
    ],
    agenda: [
      { alvo: v('[data-action="new-appointment"]'), titulo: 'Marque um compromisso', texto: 'Visita técnica, reinspeção ou treinamento, com unidade, responsável e horário.' },
      { alvo: v('[data-filter="agenda-unit"]'), titulo: 'Filtre por unidade e tipo', texto: 'Mostre só os compromissos de uma unidade ou de um tipo.' },
    ],
    reports: [
      { alvo: v('[data-filter="report-range"]'), titulo: 'Escolha o período', texto: 'Os números e os relatórios abaixo seguem a unidade, o período e o modelo escolhidos.' },
      { alvo: v('[data-action="export:report"]'), titulo: 'Exporte o resumo', texto: 'Uma planilha CSV com os números do recorte escolhido.' },
      { alvo: v('[data-action^="report-pdf:"]'), titulo: 'Baixe o relatório em PDF', texto: 'Pronto para enviar ao cliente ou guardar como evidência.' },
    ],
    lots: [
      { alvo: v('[data-action="new-lot"]'), titulo: 'Registre cada lote aqui', texto: 'Produto, preparo e validade. O código do lote é gerado na hora.' },
      { alvo: v('[data-action="go:recall"]'), titulo: 'Recolha um lote', texto: 'Se um lote tiver problema, o recolhimento mostra para onde ele foi.' },
    ],
    temperatures: [
      { alvo: v('[data-action="new-temperature"]'), titulo: 'Registre a leitura aqui', texto: 'Escolha o equipamento e informe a temperatura. O portal compara com a faixa cadastrada.' },
      { alvo: v('[data-action="new-equipment"]'), titulo: 'Cadastre os equipamentos', texto: 'Geladeira, freezer ou estufa, cada um com a sua faixa de temperatura.' },
      { alvo: v('[data-temperature-filter]'), titulo: 'Filtre as leituras', texto: 'Por equipamento, período ou só as leituras fora da faixa.' },
    ],
    documents: [
      { alvo: v('[data-action="new-document"]'), titulo: 'Cadastre documentos e POPs', texto: 'Guarde a versão vigente com a data de revisão.' },
      { alvo: v('[data-action="documents-tab:all"]'), titulo: 'Alterne entre documentos e checklists', texto: 'Mostre tudo, só os documentos ou só os modelos de checklist.' },
    ],
    units: [
      { alvo: v('[data-action="new-unit"]'), titulo: 'Cadastre uma unidade', texto: 'Cada cozinha ou loja atendida é uma unidade, com a sua equipe e os seus registros.' },
      { alvo: v('[data-filter="unit-search"]'), titulo: 'Busque e filtre as unidades', texto: 'Pelo nome ou pela situação de cada unidade.' },
      { alvo: v('[data-action^="open-unit:"]'), titulo: 'Abra a unidade', texto: 'Veja as rotinas, os registros e as pendências só dela.' },
    ],
    products: [
      { alvo: v('[data-action="new-product"]'), titulo: 'Cadastre um produto', texto: 'O produto leva a ficha técnica, a validade e os alérgenos para as etiquetas.' },
      { alvo: v('[data-action="new-insumo"]'), titulo: 'Cadastre os insumos', texto: 'Os ingredientes que entram nas fichas técnicas.' },
      { alvo: v('[data-action^="product-detail:"]'), titulo: 'Abra a ficha técnica', texto: 'Ingredientes, modo de preparo e conservação de cada produto.' },
    ],
    team: [
      { alvo: v('[data-action="members:new"]'), titulo: 'Traga quem trabalha com você', texto: 'Cada pessoa recebe o acesso no próprio e-mail e só vê as unidades e áreas liberadas.' },
      { alvo: v('[data-members-filter]'), titulo: 'Filtre por situação', texto: 'Mostre as pessoas ativas ou as que tiveram o acesso desativado.' },
      { alvo: v('[data-action^="members:edit:"]'), titulo: 'Ajuste o acesso de cada pessoa', texto: 'Função, unidades e áreas que a pessoa pode ver e editar.' },
    ],
  };

  const CHAVE = 'bopra-guia-visto';
  const chave = (pessoa, area) => `${CHAVE}:${pessoa}:${area}`;
  function visto(pessoa, area) { try { return localStorage.getItem(chave(pessoa, area)) !== null; } catch { return false; } }
  function marcar(pessoa, area) { try { localStorage.setItem(chave(pessoa, area), new Date().toISOString()); } catch { /* armazenamento bloqueado: o guia volta na próxima visita */ } }

  const celular = window.matchMedia('(max-width: 640px)');
  let atual = { area: '', pessoa: '' };
  let aberto = null; // { area, pessoa, passos, indice, alvo }
  let espera = 0;
  let balao = null;
  let observador = null;

  function visivel(el) {
    if (!el || el.closest('[hidden]')) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  }
  const passosDa = (area) => (GUIAS[area] || []).filter((passo) => visivel(document.querySelector(passo.alvo)));
  // Pronto para abrir: área desenhada, sem janela aberta e sem o menu do celular por cima.
  const livre = () => !document.getElementById('portal-screen')?.hidden
    && !document.querySelector('#view-root [data-area-carregando]')
    && !document.querySelector('dialog[open]')
    && !document.body.classList.contains('menu-open');

  function criarBalao() {
    const el = document.createElement('div');
    el.className = 'guia-balao';
    el.id = 'guia-balao';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'false');
    el.setAttribute('aria-labelledby', 'guia-titulo');
    el.setAttribute('aria-describedby', 'guia-texto');
    el.tabIndex = -1;
    el.innerHTML = '<span class="guia-seta" aria-hidden="true"></span>'
      + '<div class="guia-cabeca"><span class="guia-icone" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.2a2.6 2.6 0 0 1 5 .9c0 1.7-2.5 2.3-2.5 3.9M12 17h.01"/></svg></span>'
      + '<span class="guia-nome">Guia desta área</span><span class="guia-passo" data-guia-passo></span></div>'
      + '<div class="guia-corpo"><h2 id="guia-titulo" class="guia-titulo"></h2><p id="guia-texto" class="guia-texto"></p></div>'
      + '<div class="guia-acoes"><button type="button" class="guia-pular" data-guia="pular">Pular guia</button>'
      + '<span class="guia-navegacao"><button type="button" class="button button-secondary" data-guia="voltar">Voltar</button>'
      + '<button type="button" class="button button-primary" data-guia="proximo">Próximo</button></span></div>';
    el.addEventListener('click', (evento) => {
      const acao = evento.target.closest('[data-guia]')?.dataset.guia;
      if (acao === 'pular') fechar();
      else if (acao === 'voltar') mostrar(aberto.indice - 1);
      else if (acao === 'proximo') aberto.indice + 1 < aberto.passos.length ? mostrar(aberto.indice + 1) : fechar();
    });
    document.body.append(el);
    return el;
  }

  // O controle apontado ganha o contorno e é descrito pelo texto do passo.
  function descrever(el, ligar) {
    const ids = (el.getAttribute('aria-describedby') || '').split(/\s+/).filter((id) => id && id !== 'guia-texto');
    if (ligar) ids.push('guia-texto');
    if (ids.length) el.setAttribute('aria-describedby', ids.join(' ')); else el.removeAttribute('aria-describedby');
  }
  function limparAlvo() { document.querySelectorAll('.guia-alvo').forEach((el) => { el.classList.remove('guia-alvo'); descrever(el, false); }); }

  function mostrar(indice, focar = true) {
    if (!aberto) return;
    const passo = aberto.passos[indice];
    const alvo = passo && document.querySelector(passo.alvo);
    if (!visivel(alvo)) {
      // O controle sumiu (a área redesenhou sem ele): segue para o próximo ou fecha.
      aberto.passos.splice(indice, 1);
      if (indice < aberto.passos.length) mostrar(indice, focar); else fechar();
      return;
    }
    aberto.indice = indice;
    aberto.alvo = alvo;
    balao ||= criarBalao();
    balao.hidden = false;
    balao.dataset.area = aberto.area;
    balao.querySelector('#guia-titulo').textContent = passo.titulo;
    balao.querySelector('#guia-texto').textContent = passo.texto;
    balao.querySelector('[data-guia-passo]').textContent = `Passo ${indice + 1} de ${aberto.passos.length}`;
    balao.querySelector('[data-guia="voltar"]').hidden = indice === 0;
    balao.querySelector('[data-guia="proximo"]').textContent = indice + 1 < aberto.passos.length ? 'Próximo' : 'Concluir';
    limparAlvo();
    alvo.classList.add('guia-alvo');
    descrever(alvo, true);
    alvo.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    posicionar();
    if (focar) balao.focus({ preventScroll: true });
  }

  // Ao lado do controle no computador; cartão fixo no rodapé no celular.
  function posicionar() {
    if (!aberto || !balao || balao.hidden) return;
    const alvo = aberto.alvo;
    balao.classList.toggle('guia-rodape', celular.matches);
    balao.style.left = balao.style.top = '';
    document.body.classList.toggle('guia-com-rodape', celular.matches);
    if (celular.matches) {
      // O controle precisa ficar acima do cartão: sobe a página se ele ficou atrás.
      // A folga no fim da página deixa rolar mesmo o último controle da área.
      document.body.style.setProperty('--guia-folga', `${balao.offsetHeight + 24}px`);
      const limite = window.innerHeight - balao.offsetHeight - 24;
      const r = alvo.getBoundingClientRect();
      if (r.bottom > limite) window.scrollBy({ top: r.bottom - limite + 12, behavior: 'instant' });
      return;
    }
    const r = alvo.getBoundingClientRect();
    const largura = balao.offsetWidth, altura = balao.offsetHeight, margem = 16, distancia = 18;
    const abaixo = r.bottom + distancia + altura <= window.innerHeight - margem || r.top - distancia - altura < margem;
    const centro = r.left + r.width / 2;
    const esquerda = Math.min(Math.max(centro - largura / 2, margem), document.documentElement.clientWidth - largura - margem);
    const topo = abaixo ? r.bottom + distancia : r.top - distancia - altura;
    balao.dataset.lado = abaixo ? 'abaixo' : 'acima';
    balao.style.left = `${Math.round(esquerda + window.scrollX)}px`;
    balao.style.top = `${Math.round(topo + window.scrollY)}px`;
    balao.style.setProperty('--guia-seta-x', `${Math.round(Math.min(Math.max(centro - esquerda, 28), largura - 28))}px`);
  }

  function abrir(area, pessoa, { forcar = false } = {}) {
    clearTimeout(espera);
    const passos = passosDa(area);
    if (!passos.length) { if (forcar) fechar({ marcarVisto: false }); return; }
    if (aberto) fechar({ marcarVisto: false, devolverFoco: false });
    aberto = { area, pessoa, passos, indice: 0, alvo: null, forcado: forcar };
    document.body.dataset.guia = 'aberto';
    document.addEventListener('keydown', teclado, true);
    // Banner, fonte ou lista que chega depois mexem no layout: o balão acompanha o controle.
    observador ||= typeof ResizeObserver === 'function' ? new ResizeObserver(() => posicionar()) : null;
    observador?.observe(document.body);
    const raiz = document.getElementById('view-root');
    if (raiz) observador?.observe(raiz);
    mostrar(0);
  }

  function fechar({ marcarVisto = true, devolverFoco = true } = {}) {
    if (!aberto) return;
    const { area, pessoa, alvo } = aberto;
    if (marcarVisto) marcar(pessoa, area);
    aberto = null;
    document.body.dataset.guia = marcarVisto ? 'visto' : 'fechado';
    document.removeEventListener('keydown', teclado, true);
    observador?.disconnect();
    if (balao) balao.hidden = true;
    document.body.classList.remove('guia-com-rodape');
    limparAlvo();
    if (devolverFoco && alvo?.isConnected) alvo.focus({ preventScroll: true });
  }

  function teclado(evento) {
    if (evento.key === 'Escape' && aberto) { evento.preventDefault(); evento.stopPropagation(); fechar(); }
  }

  // Abertura automática: espera o portal ficar livre (janela do plano, menu do
  // celular) por alguns segundos, e desiste se a pessoa trocar de área.
  function agendar(area, pessoa, tentativas = 20) {
    clearTimeout(espera);
    espera = setTimeout(() => {
      if (atual.area !== area || aberto) return;
      if (!livre()) { if (tentativas > 0) agendar(area, pessoa, tentativas - 1); return; }
      if (!visto(pessoa, area)) abrir(area, pessoa);
    }, 350);
  }

  function botaoRever() {
    let botao = document.querySelector('[data-guia-rever]');
    if (!botao) {
      const lugar = document.querySelector('.topbar-actions');
      if (!lugar) return null;
      botao = document.createElement('button');
      botao.type = 'button';
      botao.className = 'topbar-guia';
      botao.dataset.guiaRever = '';
      botao.setAttribute('aria-label', 'Rever o guia desta área');
      botao.title = 'Rever o guia desta área';
      botao.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.2a2.6 2.6 0 0 1 5 .9c0 1.7-2.5 2.3-2.5 3.9M12 17h.01"/></svg>';
      botao.addEventListener('click', () => rever());
      lugar.insertBefore(botao, lugar.querySelector('.topbar-profile'));
    }
    return botao;
  }

  function rever() {
    if (!atual.area || !GUIAS[atual.area]) return;
    abrir(atual.area, atual.pessoa, { forcar: true });
  }

  function aoDesenhar(area, pessoa) {
    const mudou = area !== atual.area || pessoa !== atual.pessoa;
    atual = { area, pessoa: String(pessoa || 'anonimo') };
    const botao = botaoRever();
    if (botao) botao.hidden = !GUIAS[area];
    if (aberto && mudou) fechar({ marcarVisto: false, devolverFoco: false });
    if (aberto) {
      // A mesma área redesenhou (dados novos, idioma): aponta de novo para o controle novo.
      aberto.passos = passosDa(area).length ? passosDa(area) : aberto.passos;
      mostrar(Math.min(aberto.indice, aberto.passos.length - 1), false);
      return;
    }
    // Estado em <body data-guia>, para quem precisa saber por que o balão não abriu (o e2e).
    const estado = !GUIAS[area] ? 'sem-guia' : window.BopraGuiaAutomatico === false ? 'desligado' : visto(atual.pessoa, area) ? 'visto' : 'agendado';
    document.body.dataset.guia = estado;
    if (estado === 'agendado') agendar(area, atual.pessoa);
  }

  window.addEventListener('resize', () => { if (aberto) mostrar(aberto.indice, false); });
  celular.addEventListener?.('change', () => { if (aberto) mostrar(aberto.indice, false); });

  window.BopraGuia = { aoDesenhar, rever, fechar: () => fechar(), areas: Object.keys(GUIAS) };
})();
