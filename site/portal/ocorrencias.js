// Ocorrências e reclamações (G8, docs/varredura-concorrentes-2026-10-28.md).
//
// Reclamação de cliente, suspeita de DTA, corpo estranho, falta de energia ou
// de água. A equipe registra (no app, inclusive sem sinal, ou aqui); a
// responsável técnica ou a nutricionista investiga, liga os lotes envolvidos,
// define a ação corretiva e encerra com a conclusão.
//
// O servidor é a autoridade (infra/supabase/migrations/20261030120000_ocorrencias.sql):
// grafo ABERTA → EM_INVESTIGACAO → ENCERRADA, só a gestão muda a situação,
// encerrar exige conclusão, o registro não muda depois de feito e a linha do
// tempo sai com a autoria da sessão. Esta tela repete a regra para avisar antes
// (a mesma de core/.../ocorrencia/Ocorrencia.kt, conferida por
// core/src/test/resources/ocorrencias-casos.json).
//
// O id do registro nasce quando o formulário abre: se a resposta se perde e a
// pessoa salva de novo, o servidor reconhece a repetição (C1).
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---- Regra (igual ao núcleo) ----
  const CATEGORIAS = Object.freeze({
    RECLAMACAO_CLIENTE: { rotulo: 'Reclamação de cliente', ajuda: 'Sabor, temperatura, atendimento ou produto servido', grave: false },
    SUSPEITA_DTA: { rotulo: 'Suspeita de DTA', ajuda: 'Mal-estar depois de comer: doença transmitida por alimento', grave: true },
    CORPO_ESTRANHO: { rotulo: 'Corpo estranho', ajuda: 'Cabelo, plástico, metal ou outro objeto no alimento', grave: true },
    FALTA_ENERGIA_AGUA: { rotulo: 'Falta de energia ou água', ajuda: 'Queda de energia, água cortada ou sem pressão', grave: false },
    OUTRO: { rotulo: 'Outro', ajuda: 'O que não se encaixa nas anteriores', grave: false },
  });
  const SITUACOES = Object.freeze({
    ABERTA: { rotulo: 'Aberta', tom: 'status-warn' },
    EM_INVESTIGACAO: { rotulo: 'Em investigação', tom: 'status-info' },
    ENCERRADA: { rotulo: 'Encerrada', tom: 'status-good' },
  });
  const ORDEM = ['ABERTA', 'EM_INVESTIGACAO', 'ENCERRADA'];
  const TRANSICOES = new Set(['ABERTA>EM_INVESTIGACAO', 'EM_INVESTIGACAO>ABERTA', 'EM_INVESTIGACAO>ENCERRADA']);
  const MINIMO_DA_DESCRICAO = 10, MINIMO_DA_CONCLUSAO = 10, MAXIMO_DE_TEXTO = 2000, MAXIMO_DE_LOTES = 20, TOLERANCIA_DO_FUTURO_MS = 5 * 60 * 1000;
  const MENSAGENS = Object.freeze({
    OCORRENCIA_CATEGORIA_OBRIGATORIA: 'Escolha a categoria da ocorrência.',
    OCORRENCIA_DESCRICAO_CURTA: `Descreva o que aconteceu com pelo menos ${MINIMO_DA_DESCRICAO} caracteres.`,
    OCORRENCIA_DATA_NO_FUTURO: 'A data e a hora não podem estar no futuro.',
    OCORRENCIA_INVALIDA: 'Confira a categoria, a descrição e a data da ocorrência.',
    OCORRENCIA_LOTE_INVALIDO: 'Um dos lotes não é desta unidade ou foi excluído. Escolha de novo.',
    OCORRENCIA_TRANSICAO_INVALIDA: 'Essa mudança de situação não é permitida. A ocorrência só encerra depois da investigação.',
    OCORRENCIA_CONCLUSAO_OBRIGATORIA: `Escreva a conclusão da investigação, com pelo menos ${MINIMO_DA_CONCLUSAO} caracteres, para encerrar.`,
    OCORRENCIA_ENCERRADA: 'Esta ocorrência está encerrada e não muda mais.',
    OCORRENCIA_IMUTAVEL: 'O que foi registrado não muda. Acrescente uma nota com a correção.',
    SEM_PERMISSAO: 'Só a responsável técnica ou a nutricionista muda a situação, os lotes e a ação corretiva.',
    VERSAO_CONFLITANTE: 'A ocorrência mudou enquanto você editava. Atualize e tente de novo.',
    REGISTRO_JA_EXISTE: 'Já existe uma ocorrência com este registro e outro conteúdo. Abra o formulário de novo.',
    ASSINATURA_NECESSARIA: 'A assinatura da consultoria precisa estar em dia para registrar.',
  });
  const mensagem = motivo => MENSAGENS[motivo] || 'O servidor recusou a alteração. Atualize e tente de novo.';
  const proximas = (atual, gestao) => (gestao ? ORDEM.filter(s => TRANSICOES.has(`${atual}>${s}`)) : []);
  function erroNoRegistro(categoria, descricao, ocorridoEmMillis, agoraMillis, lotes = []) {
    const texto = String(descricao ?? '').trim();
    if (!Object.hasOwn(CATEGORIAS, categoria ?? '')) return 'OCORRENCIA_CATEGORIA_OBRIGATORIA';
    if (texto.length < MINIMO_DA_DESCRICAO || texto.length > MAXIMO_DE_TEXTO) return 'OCORRENCIA_DESCRICAO_CURTA';
    if (!(ocorridoEmMillis >= 0) || ocorridoEmMillis > agoraMillis + TOLERANCIA_DO_FUTURO_MS) return 'OCORRENCIA_DATA_NO_FUTURO';
    if (lotes.length > MAXIMO_DE_LOTES || new Set(lotes).size !== lotes.length) return 'OCORRENCIA_LOTE_INVALIDO';
    return null;
  }
  function erroNaMudanca(antes, depois, gestao, conclusao) {
    if (antes === 'ENCERRADA') return 'OCORRENCIA_ENCERRADA';
    if (antes === depois) return null;
    if (!gestao) return 'SEM_PERMISSAO';
    if (!TRANSICOES.has(`${antes}>${depois}`)) return 'OCORRENCIA_TRANSICAO_INVALIDA';
    if (depois === 'ENCERRADA' && String(conclusao ?? '').trim().length < MINIMO_DA_CONCLUSAO) return 'OCORRENCIA_CONCLUSAO_OBRIGATORIA';
    return null;
  }

  // ---- Datas (Brasília) ----
  const FUSO = 'America/Sao_Paulo';
  const dataHora = ms => (Number.isFinite(ms) ? new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(ms)).replace(',', ' às') : '—');
  const dataBr = iso => { const [a, m, d] = String(iso || '').slice(0, 10).split('-'); return d ? `${d}/${m}/${a}` : '—'; };
  const hojeIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: FUSO }).format(new Date());
  const paraCampoLocal = ms => { const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)));
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

  // ---- Prévia ----
  function exemplos(lotes, unidades) {
    const agora = Date.now(), unidade = unidades[0]?.name || 'Cozinha Central', outra = unidades[1]?.name || unidade;
    const lote = lotes.find(l => l.unit === unidade) || lotes[0];
    return [
      { id: 'demo-oc-1', _unitId: unidade, unit: unidade, categoria: 'CORPO_ESTRANHO', situacao: 'EM_INVESTIGACAO', descricao: 'Cliente encontrou um fio de cabelo no purê servido no almoço. Prato trocado na hora.',
        ocorridoEmMillis: agora - 26 * 3600000, registradoEmMillis: agora - 25.5 * 3600000, autorNome: 'Rita Souza', lotesIds: lote ? [lote.id] : [],
        lotes: lote ? [{ id: lote.id, codigo: lote.id, produto: lote.product }] : [], acaoCorretiva: 'Reforçar uso de touca na montagem dos pratos', acaoPrazoIso: hojeIso(),
        notas: [{ id: 'n1', emMillis: agora - 20 * 3600000, autorNome: 'Ana Lima', situacao: 'EM_INVESTIGACAO', situacaoAnterior: 'ABERTA', texto: 'Separar o lote do purê e conversar com a equipe do turno.' }] },
      { id: 'demo-oc-2', _unitId: outra, unit: outra, categoria: 'FALTA_ENERGIA_AGUA', situacao: 'ABERTA', descricao: 'Queda de energia das 14h às 15h20. Câmara fria ficou fechada o tempo todo.',
        ocorridoEmMillis: agora - 5 * 3600000, registradoEmMillis: agora - 3.8 * 3600000, autorNome: 'Carlos Mendes', lotesIds: [], lotes: [], notas: [] },
    ];
  }

  function create({ api, dialog, getAccount, getData, getUnits, getActiveUnit, pessoa, podeAbrir, abrirRecall, recarregar, toast, onChanged }) {
    const demo = () => !getAccount();
    let dono = null, selecionada = null, filtros = { unidade: 'all', categoria: 'all', situacao: 'abertas' }, previa = null, gravando = false, rascunho = null;

    function reiniciarSeTrocouConta() {
      const atual = getAccount()?.id || 'demo';
      if (dono === atual) return;
      dono = atual; selecionada = null; previa = null; rascunho = null;
      filtros = { unidade: 'all', categoria: 'all', situacao: 'abertas' };
    }
    const gestao = () => (demo() ? ['Responsável técnica', 'Nutricionista'].includes(pessoa()?.role) : getAccount()?.canManageUnits === true);
    const unidadesQueGravam = () => {
      const unidades = getUnits() || [];
      if (demo()) return pessoa()?.role === 'Cliente' ? [] : unidades;
      const ids = getAccount()?.writeUnitsByModule?.ocorrencias || [];
      return unidades.filter(u => ids.includes(u.id));
    };
    const podeGravar = unidadeId => unidadesQueGravam().some(u => (demo() ? u.name : u.id) === unidadeId);
    const lotesDaUnidade = unidadeId => (getData().lots || []).filter(l => (demo() ? l.unit === unidadeId : l._unitId === unidadeId) && (demo() || l._recordId));
    const chaveDoLote = l => (demo() ? l.id : l._recordId);

    function lista() {
      reiniciarSeTrocouConta();
      if (demo()) { previa ??= exemplos(getData().lots || [], getUnits() || []); return previa; }
      return getData().ocorrencias || [];
    }
    const abertas = () => lista().filter(o => o.situacao !== 'ENCERRADA');

    /** Pendências do painel: a gestão vê o que espera investigação ou encerramento. */
    function pendencias() {
      if (!gestao() || !podeAbrir('ocorrencias')) return [];
      const foco = getActiveUnit?.() || 'all';
      return abertas().filter(o => demo() || foco === 'all' || o._unitId === foco).map(o => ({
        kind: 'Ocorrência', title: `${CATEGORIAS[o.categoria]?.rotulo || 'Ocorrência'} · ${o.descricao.slice(0, 60)}${o.descricao.length > 60 ? '…' : ''}`,
        sub: `registrada por ${o.autorNome} em ${dataHora(o.registradoEmMillis)}`, unit: o.unit, person: o.autorNome,
        status: o.situacao === 'ABERTA' ? (CATEGORIAS[o.categoria]?.grave ? 'Pendente: investigar hoje' : 'Aguardando investigação') : 'Em investigação',
        action: ['Abrir ocorrência', `ocorrencia:${o.id}`],
      }));
    }

    function abrir(id) { reiniciarSeTrocouConta(); selecionada = id; }

    function filtradas() {
      const foco = !demo() && getActiveUnit?.() && getActiveUnit() !== 'all' ? getActiveUnit() : null;
      return lista().filter(o => (!foco || o._unitId === foco)
        && (filtros.unidade === 'all' || o._unitId === filtros.unidade)
        && (filtros.categoria === 'all' || o.categoria === filtros.categoria)
        && (filtros.situacao === 'all' || (filtros.situacao === 'abertas' ? o.situacao !== 'ENCERRADA' : o.situacao === filtros.situacao)));
    }

    function render() {
      reiniciarSeTrocouConta();
      const todas = lista(), itens = filtradas(), unidades = getUnits() || [];
      const conta = s => todas.filter(o => o.situacao === s).length;
      const podeRegistrar = unidadesQueGravam().length > 0;
      const cabecalho = `<header class="page-header"><div class="page-header-copy"><span class="eyebrow-page">QUALIDADE · OCORRÊNCIAS</span><h1 tabindex="-1">Ocorrências e reclamações</h1><p>Reclamações de clientes, suspeitas de DTA, corpo estranho e falta de energia ou água. A equipe registra; a responsável técnica investiga e encerra com a conclusão.</p></div><div class="page-header-actions">${podeRegistrar ? '<button class="button button-primary button-small" type="button" data-ocorrencia-nova>Registrar ocorrência</button>' : ''}</div></header>`;
      const resumo = `<div class="metrics-row ocorrencias-resumo">${['ABERTA', 'EM_INVESTIGACAO', 'ENCERRADA'].map(s => `<article class="card metric-card kpi${s === 'ABERTA' && conta(s) ? ' kpi-warn' : ''}"><div class="metric-top"><span>${SITUACOES[s].rotulo === 'Encerrada' ? 'Encerradas' : SITUACOES[s].rotulo === 'Aberta' ? 'Abertas' : 'Em investigação'}</span></div><strong class="metric-value">${conta(s)}</strong><div class="metric-foot">${s === 'ABERTA' ? 'esperam a investigação' : s === 'EM_INVESTIGACAO' ? 'com a responsável técnica' : 'com conclusão registrada'}</div></article>`).join('')}</div>`;
      const opcoesUnidade = `<option value="all">Todas as unidades</option>${unidades.map(u => { const v = demo() ? u.name : u.id; return `<option value="${esc(v)}" ${filtros.unidade === v ? 'selected' : ''}>${esc(u.name)}</option>`; }).join('')}`;
      const filtrosHtml = `<section class="card card-pad ocorrencias-filtros" aria-label="Filtros das ocorrências"><div class="grid-three">
        <label class="field-label">Unidade<select data-ocorrencia-filtro="unidade">${opcoesUnidade}</select></label>
        <label class="field-label">Categoria<select data-ocorrencia-filtro="categoria"><option value="all">Todas as categorias</option>${Object.entries(CATEGORIAS).map(([k, c]) => `<option value="${k}" ${filtros.categoria === k ? 'selected' : ''}>${esc(c.rotulo)}</option>`).join('')}</select></label>
        <label class="field-label">Situação<select data-ocorrencia-filtro="situacao"><option value="abertas" ${filtros.situacao === 'abertas' ? 'selected' : ''}>Sem encerramento</option><option value="all" ${filtros.situacao === 'all' ? 'selected' : ''}>Todas</option>${ORDEM.map(s => `<option value="${s}" ${filtros.situacao === s ? 'selected' : ''}>${SITUACOES[s].rotulo}</option>`).join('')}</select></label></div></section>`;
      const linhas = itens.map(o => {
        const c = CATEGORIAS[o.categoria] || CATEGORIAS.OUTRO, s = SITUACOES[o.situacao] || SITUACOES.ABERTA;
        return `<tr data-ocorrencia-row="${esc(o.id)}" class="${selecionada === o.id ? 'is-selected' : ''}"><td class="cell-mono">${esc(dataHora(o.ocorridoEmMillis))}</td><td><b>${esc(c.rotulo)}</b>${c.grave ? ' <span class="status-pill status-danger">Grave</span>' : ''}<small>${esc(o.descricao.slice(0, 90))}${o.descricao.length > 90 ? '…' : ''}</small></td><td>${esc(o.unit)}</td><td>${esc(o.autorNome)}</td><td><span class="status-pill ${s.tom}">${esc(s.rotulo)}</span></td><td><button class="inline-link" type="button" data-ocorrencia-abrir="${esc(o.id)}" aria-label="Abrir a ocorrência ${esc(c.rotulo)} de ${esc(dataHora(o.ocorridoEmMillis))}">Abrir →</button></td></tr>`;
      }).join('');
      const vazio = todas.length
        ? '<div class="empty-state"><b>Nenhuma ocorrência neste filtro</b>Mude a unidade, a categoria ou a situação para ver as outras.</div>'
        : `<div class="empty-state"><b>Nenhuma ocorrência registrada</b>${podeRegistrar ? 'Quando algo acontecer na cozinha, registre aqui ou pelo app, mesmo sem sinal.' : 'As ocorrências registradas pela equipe aparecem aqui.'}</div>`;
      const tabela = `<section class="card" aria-labelledby="ocorrencias-lista-titulo"><div class="card-heading card-heading-bar"><div><h2 id="ocorrencias-lista-titulo">Ocorrências</h2></div><div class="card-tags"><span class="status-pill">${plural(itens.length, 'ocorrência', 'ocorrências')}</span></div></div>
        ${itens.length ? `<div class="table-wrap"><table class="ocorrencias-tabela"><thead><tr><th>QUANDO</th><th>CATEGORIA</th><th>UNIDADE</th><th>REGISTRADA POR</th><th>SITUAÇÃO</th><th><span class="visually-hidden">Abrir</span></th></tr></thead><tbody>${linhas}</tbody></table></div>` : vazio}</section>`;
      const atual = selecionada ? todas.find(o => o.id === selecionada) : null;
      return `${cabecalho}${resumo}${filtrosHtml}${atual ? detalhe(atual) : ''}${tabela}${demo() ? '<div class="callout"><b>Prévia.</b> As ocorrências são ilustrativas e nada é gravado no servidor.</div>' : ''}`;
    }

    function linhaDoTempo(o) {
      const itens = [{ em: o.registradoEmMillis, quem: o.autorNome, titulo: 'Ocorrência registrada', texto: `Aconteceu em ${dataHora(o.ocorridoEmMillis)}.` }];
      for (const n of o.notas || []) {
        const partes = [];
        if (n.situacao) partes.push(n.situacao === 'ENCERRADA' ? 'Ocorrência encerrada' : n.situacao === 'EM_INVESTIGACAO' ? (n.situacaoAnterior === 'ABERTA' ? 'Investigação iniciada' : 'Em investigação') : 'Voltou para aberta');
        if (n.lotesIds) partes.push(n.lotesIds.length ? `Lotes envolvidos: ${plural(n.lotesIds.length, 'lote', 'lotes')}` : 'Lotes desligados');
        if (Object.hasOwn(n, 'acaoCorretiva')) partes.push(n.acaoCorretiva ? 'Ação corretiva definida' : 'Ação corretiva retirada');
        const detalhes = [n.texto, Object.hasOwn(n, 'acaoCorretiva') && n.acaoCorretiva ? `${n.acaoCorretiva}${n.acaoPrazoIso ? ` · prazo ${dataBr(n.acaoPrazoIso)}` : ''}` : null].filter(Boolean).join(' · ');
        itens.push({ em: n.emMillis, quem: n.autorNome, titulo: partes.join(' · ') || 'Nota', texto: detalhes });
      }
      return `<ol class="ocorrencia-linha-do-tempo">${itens.map(i => `<li><span class="ocorrencia-marco" aria-hidden="true"></span><div><b>${esc(i.titulo)}</b><small>${esc(i.quem || 'Equipe')} · ${esc(dataHora(i.em))}</small>${i.texto ? `<p>${esc(i.texto)}</p>` : ''}</div></li>`).join('')}</ol>`;
    }

    function detalhe(o) {
      const c = CATEGORIAS[o.categoria] || CATEGORIAS.OUTRO, s = SITUACOES[o.situacao] || SITUACOES.ABERTA, fechada = o.situacao === 'ENCERRADA';
      const ehGestao = gestao(), grava = podeGravar(o._unitId), proximasSituacoes = proximas(o.situacao, ehGestao);
      const botoesSituacao = proximasSituacoes.map(p => p === 'ENCERRADA'
        ? '<button class="button button-primary button-small" type="button" data-ocorrencia-encerrar>Encerrar ocorrência</button>'
        : `<button class="button ${p === 'EM_INVESTIGACAO' ? 'button-primary' : 'button-secondary'} button-small" type="button" data-ocorrencia-situacao="${p}">${p === 'EM_INVESTIGACAO' ? 'Iniciar investigação' : 'Voltar para aberta'}</button>`).join('');
      const lotes = (o.lotes || []).map(l => `<li><b>${esc(l.codigo)}</b>${l.produto ? ` · ${esc(l.produto)}` : ''}</li>`).join('');
      const rastrear = (o.lotes || []).length && podeAbrir('recall')
        ? `<div class="ocorrencia-rastreio">${(o.lotes || []).map(l => `<button class="button button-secondary button-small" type="button" data-ocorrencia-rastrear="${esc(l.id)}">Rastrear lotes envolvidos · ${esc(l.codigo)}</button>`).join('')}</div>` : '';
      return `<section class="card card-pad ocorrencia-detalhe" aria-labelledby="ocorrencia-detalhe-titulo" data-ocorrencia-detalhe="${esc(o.id)}">
        <div class="card-heading"><div><span class="card-kicker">${esc(o.unit)}</span><h2 id="ocorrencia-detalhe-titulo">${esc(c.rotulo)}</h2><p class="muted">Registrada por ${esc(o.autorNome)} em ${esc(dataHora(o.registradoEmMillis))}</p></div>
          <div class="ocorrencia-estado"><span class="status-pill ${s.tom}">${esc(s.rotulo)}</span>${c.grave && !fechada ? '<span class="status-pill status-danger">Grave</span>' : ''}<button class="button button-secondary button-small" type="button" data-ocorrencia-fechar-detalhe>Fechar</button></div></div>
        <p class="ocorrencia-descricao">${esc(o.descricao)}</p>
        ${fechada ? `<div class="callout ocorrencia-conclusao"><b>Conclusão.</b> ${esc(o.conclusao || '')}<br><small>Encerrada por ${esc(o.encerradaPorNome || 'gestão')} em ${esc(dataHora(o.encerradaEmMillis))}</small></div>` : ''}
        <div class="grid-two ocorrencia-blocos">
          <div><h3>Lotes envolvidos</h3>${lotes ? `<ul class="ocorrencia-lotes">${lotes}</ul>` : '<p class="muted">Nenhum lote ligado.</p>'}${rastrear}
            ${ehGestao && !fechada ? '<button class="inline-link" type="button" data-ocorrencia-lotes>Ligar ou desligar lotes →</button>' : ''}</div>
          <div><h3>Ação corretiva</h3>${o.acaoCorretiva ? `<p>${esc(o.acaoCorretiva)}</p><p class="muted">${o.acaoPrazoIso ? `Prazo ${esc(dataBr(o.acaoPrazoIso))}` : 'Sem prazo'}</p>` : '<p class="muted">Nenhuma ação definida.</p>'}
            ${ehGestao && !fechada ? `<button class="inline-link" type="button" data-ocorrencia-acao>${o.acaoCorretiva ? 'Alterar ação corretiva →' : 'Abrir ação corretiva →'}</button>` : ''}</div></div>
        <h3>Linha do tempo</h3>${linhaDoTempo(o)}
        ${!fechada && grava ? `<div class="ocorrencia-nota"><label class="field-label">Acrescentar nota<textarea data-ocorrencia-nota rows="2" maxlength="${MAXIMO_DE_TEXTO}" placeholder="O que foi apurado, conversado ou feito"></textarea></label><button class="button button-secondary button-small" type="button" data-ocorrencia-salvar-nota ${gravando ? 'disabled' : ''}>Salvar nota</button></div>` : ''}
        ${!fechada && !ehGestao ? '<p class="field-hint">A responsável técnica ou a nutricionista investiga e encerra esta ocorrência.</p>' : ''}
        ${botoesSituacao ? `<div class="dialog-actions ocorrencia-acoes">${botoesSituacao}</div>` : ''}
      </section>`;
    }

    function bind(root) {
      root.querySelectorAll('[data-ocorrencia-filtro]').forEach(campo => campo.addEventListener('change', () => { filtros[campo.dataset.ocorrenciaFiltro] = campo.value; onChanged(); }));
      root.querySelectorAll('[data-ocorrencia-abrir]').forEach(b => b.addEventListener('click', () => {
        selecionada = b.dataset.ocorrenciaAbrir; onChanged();
        const alvo = document.getElementById('ocorrencia-detalhe-titulo');
        if (alvo) { alvo.setAttribute('tabindex', '-1'); alvo.focus({ preventScroll: true }); alvo.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
      }));
      root.querySelector('[data-ocorrencia-nova]')?.addEventListener('click', () => formulario());
      root.querySelector('[data-ocorrencia-fechar-detalhe]')?.addEventListener('click', () => { selecionada = null; onChanged(); });
      root.querySelectorAll('[data-ocorrencia-situacao]').forEach(b => b.addEventListener('click', () => void mudarSituacao(b.dataset.ocorrenciaSituacao)));
      root.querySelector('[data-ocorrencia-encerrar]')?.addEventListener('click', () => encerrar());
      root.querySelector('[data-ocorrencia-salvar-nota]')?.addEventListener('click', () => void salvarNota());
      root.querySelector('[data-ocorrencia-acao]')?.addEventListener('click', () => acaoCorretiva());
      root.querySelector('[data-ocorrencia-lotes]')?.addEventListener('click', () => ligarLotes());
      root.querySelectorAll('[data-ocorrencia-rastrear]').forEach(b => b.addEventListener('click', () => abrirRecall(b.dataset.ocorrenciaRastrear)));
    }

    const atual = () => lista().find(o => o.id === selecionada) || null;

    /** Envia uma alteração; devolve true quando o servidor aceitou. */
    async function enviar({ registroId, tipo, corpo, versaoBase, sucesso }) {
      if (gravando) return false;
      gravando = true;
      try {
        const changeId = uuid();
        const r = await api.saveChange({ id: changeId, entidade: 'ocorrencia', registroId, tipo, corpo: JSON.stringify(corpo), criadaEmMillis: Date.now(), versaoBase });
        if (!(Array.isArray(r?.aceitos) && r.aceitos.includes(changeId))) {
          const motivo = Array.isArray(r?.recusados) ? r.recusados.find(x => x.id === changeId)?.motivo : null;
          throw new Error(mensagem(motivo));
        }
        try { await recarregar(); toast(sucesso); } catch { toast(`${sucesso} A lista não atualizou; recarregue a área.`, 'error'); }
        return true;
      } finally { gravando = false; }
    }

    // Prévia: o mesmo efeito, só na memória da página.
    function naPrevia(o, mudanca) {
      const quem = pessoa()?.name || 'Equipe', agora = Date.now(), nota = { id: uuid(), emMillis: agora, autorNome: quem };
      if (mudanca.novaNota) nota.texto = mudanca.novaNota.trim();
      if (mudanca.situacao && mudanca.situacao !== o.situacao) Object.assign(nota, { situacao: mudanca.situacao, situacaoAnterior: o.situacao });
      if (mudanca.lotesIds) nota.lotesIds = mudanca.lotesIds;
      if (Object.hasOwn(mudanca, 'acaoCorretiva')) Object.assign(nota, { acaoCorretiva: mudanca.acaoCorretiva, acaoPrazoIso: mudanca.acaoPrazoIso ?? null });
      const { novaNota, ...resto } = mudanca;
      Object.assign(o, resto, { notas: [...(o.notas || []), nota] });
      if (mudanca.lotesIds) o.lotes = mudanca.lotesIds.map(id => { const l = (getData().lots || []).find(x => x.id === id); return { id, codigo: id, produto: l?.product || '' }; });
      if (mudanca.situacao === 'ENCERRADA') Object.assign(o, { encerradaPorNome: quem, encerradaEmMillis: agora });
    }

    /** No diálogo o erro aparece no próprio formulário (`lancar`); fora dele, num aviso. */
    async function atualizar(mudanca, sucesso, { lancar = false } = {}) {
      const o = atual(); if (!o) return false;
      if (demo()) { naPrevia(o, mudanca); toast(`${sucesso} Na prévia nada é gravado no servidor.`); onChanged(); return true; }
      try { return await enviar({ registroId: o._recordId, tipo: 'atualizacao', corpo: { unidadeId: o._unitId, ...mudanca }, versaoBase: o._version, sucesso }); }
      catch (error) { if (lancar) throw error; toast(error.message, 'error'); onChanged(); return false; }
    }

    async function mudarSituacao(depois) {
      const o = atual(); if (!o) return;
      const problema = erroNaMudanca(o.situacao, depois, gestao(), null);
      if (problema) { toast(mensagem(problema), 'error'); return; }
      await atualizar({ situacao: depois }, depois === 'EM_INVESTIGACAO' ? 'Investigação iniciada.' : 'A ocorrência voltou para aberta.');
    }

    async function salvarNota() {
      const campo = document.querySelector('[data-ocorrencia-nota]'), texto = campo?.value || '';
      if (!texto.trim()) { toast('Escreva a nota antes de salvar.', 'error'); campo?.focus(); return; }
      await atualizar({ novaNota: texto.trim() }, 'Nota salva na linha do tempo.');
    }

    function abrirDialogo(kicker, titulo, corpo, enviarRotulo, aoEnviar) {
      if (dialog.open) dialog.close();
      dialog.innerHTML = `<div class="dialog-head"><div><span>${esc(kicker)}</span><h2 id="dialog-title">${esc(titulo)}</h2></div><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Fechar">×</button></div>
        <form class="dialog-form" data-ocorrencia-form novalidate>${corpo}<p class="login-error" role="alert" data-ocorrencia-erro hidden></p><div class="dialog-actions"><button class="button button-secondary" type="button" data-action="close-dialog">Cancelar</button><button class="button button-primary" type="submit">${esc(enviarRotulo)}</button></div></form>`;
      const form = dialog.querySelector('form'), erro = dialog.querySelector('[data-ocorrencia-erro]'), botao = form.querySelector('[type=submit]');
      form.addEventListener('submit', async event => {
        event.preventDefault(); if (botao.disabled) return;
        erro.hidden = true; botao.disabled = true; const rotulo = botao.textContent; botao.textContent = 'Salvando…';
        try {
          const problema = await aoEnviar(new FormData(form), form);
          if (problema) { erro.textContent = problema; erro.hidden = false; return; }
          dialog.close();
        } catch (error) { erro.textContent = error.message || 'Não foi possível salvar.'; erro.hidden = false; }
        finally { botao.disabled = false; botao.textContent = rotulo; }
      });
      dialog.showModal();
      form.querySelector('input:not([type=hidden]),select,textarea')?.focus();
    }

    function formulario() {
      const unidades = unidadesQueGravam();
      if (!unidades.length) { toast('Seu perfil não registra ocorrências nesta conta.', 'error'); return; }
      // O id nasce agora e fica com o rascunho até o servidor aceitar (C1).
      if (!rascunho || rascunho.dono !== dono) rascunho = { dono, id: uuid(), registradoEmMillis: Date.now(), unidade: (getActiveUnit?.() && getActiveUnit() !== 'all' && !demo() ? getActiveUnit() : (demo() ? unidades[0].name : unidades[0].id)), categoria: '', descricao: '', quando: paraCampoLocal(Date.now()), lotes: [] };
      const r = rascunho;
      const opcoesLotes = unidade => lotesDaUnidade(unidade).slice(0, 40).map(l => `<label class="check-row"><input type="checkbox" name="lotes" value="${esc(chaveDoLote(l))}" ${r.lotes.includes(chaveDoLote(l)) ? 'checked' : ''}> <span><b>${esc(l.id)}</b> · ${esc(l.product)} · produzido em ${esc(dataBr(l.prepared))}</span></label>`).join('') || '<p class="muted">Nenhum lote recente nesta unidade.</p>';
      const corpo = `<label class="field-label">Unidade<select name="unidade" required>${unidades.map(u => { const v = demo() ? u.name : u.id; return `<option value="${esc(v)}" ${r.unidade === v ? 'selected' : ''}>${esc(u.name)}</option>`; }).join('')}</select></label>
        <fieldset class="ocorrencia-categorias"><legend>Categoria</legend>${Object.entries(CATEGORIAS).map(([k, c]) => `<label class="ocorrencia-categoria"><input type="radio" name="categoria" value="${k}" ${r.categoria === k ? 'checked' : ''}><span><b>${esc(c.rotulo)}</b><small>${esc(c.ajuda)}</small></span></label>`).join('')}</fieldset>
        <label class="field-label">Quando aconteceu<input type="datetime-local" name="quando" value="${esc(r.quando)}" max="${esc(paraCampoLocal(Date.now() + TOLERANCIA_DO_FUTURO_MS))}" required></label>
        <label class="field-label">O que aconteceu<textarea name="descricao" rows="4" maxlength="${MAXIMO_DE_TEXTO}" required placeholder="Ex.: cliente achou um fio de cabelo na salada do almoço; prato trocado na hora">${esc(r.descricao)}</textarea></label>
        <p class="field-hint">Não escreva nome, telefone ou documento de quem reclamou: descreva o fato.</p>
        <fieldset class="ocorrencia-lotes-escolha"><legend>Lotes envolvidos (opcional)</legend><div data-ocorrencia-lotes-opcoes>${opcoesLotes(r.unidade)}</div></fieldset>`;
      abrirDialogo('NOVA OCORRÊNCIA', 'Registrar ocorrência', corpo, 'Registrar ocorrência', async dados => {
        Object.assign(r, { unidade: dados.get('unidade'), categoria: dados.get('categoria') || '', descricao: String(dados.get('descricao') || ''), quando: String(dados.get('quando') || ''), lotes: dados.getAll('lotes').map(String) });
        const ocorridoEmMillis = r.quando ? new Date(r.quando).getTime() : NaN;
        const problema = erroNoRegistro(r.categoria || null, r.descricao, Number.isFinite(ocorridoEmMillis) ? ocorridoEmMillis : -1, Date.now(), r.lotes);
        if (problema) return mensagem(problema);
        const corpoDoRegistro = { id: r.id, unidadeId: r.unidade, categoria: r.categoria, descricao: r.descricao.trim(), ocorridoEmMillis, registradoEmMillis: r.registradoEmMillis,
          situacao: 'ABERTA', lotesIds: r.lotes, autorId: getAccount()?.id || null, autorNome: getAccount()?.name || pessoa()?.name || null };
        if (demo()) {
          const unidade = (getUnits() || []).find(u => u.name === r.unidade);
          previa.unshift({ ...corpoDoRegistro, id: r.id, _unitId: r.unidade, unit: unidade?.name || r.unidade, autorNome: pessoa()?.name || 'Equipe', notas: [],
            lotes: r.lotes.map(id => { const l = (getData().lots || []).find(x => x.id === id); return { id, codigo: id, produto: l?.product || '' }; }) });
          selecionada = r.id; rascunho = null; toast('Ocorrência registrada. Na prévia nada é gravado no servidor.'); onChanged(); return null;
        }
        try {
          await enviar({ registroId: r.id, tipo: 'criacao', corpo: corpoDoRegistro, versaoBase: 0, sucesso: 'Ocorrência registrada. A gestão foi avisada pelas pendências.' });
        } catch (error) { return error.message; }
        selecionada = r.id; rascunho = null; onChanged(); return null;
      });
      dialog.querySelector('select[name=unidade]')?.addEventListener('change', event => {
        r.unidade = event.target.value; r.lotes = [];
        dialog.querySelector('[data-ocorrencia-lotes-opcoes]').innerHTML = opcoesLotes(r.unidade);
      });
    }

    function encerrar() {
      const o = atual(); if (!o) return;
      abrirDialogo('ENCERRAR OCORRÊNCIA', `Encerrar: ${CATEGORIAS[o.categoria]?.rotulo || 'Ocorrência'}`,
        `<p>${esc(o.descricao)}</p><label class="field-label">Conclusão da investigação<textarea name="conclusao" rows="4" maxlength="${MAXIMO_DE_TEXTO}" required placeholder="Causa encontrada, o que foi feito com os lotes e com a equipe"></textarea></label>
        <p class="dialog-hint">Encerrada, a ocorrência não muda mais. A conclusão sai em seu nome e com a hora do servidor.</p>`,
        'Encerrar ocorrência', async dados => {
          const conclusao = String(dados.get('conclusao') || '').trim();
          const problema = erroNaMudanca(o.situacao, 'ENCERRADA', gestao(), conclusao);
          if (problema) return mensagem(problema);
          await atualizar({ situacao: 'ENCERRADA', conclusao }, 'Ocorrência encerrada.', { lancar: true }); return null;
        });
    }

    function acaoCorretiva() {
      const o = atual(); if (!o) return;
      abrirDialogo('AÇÃO CORRETIVA', 'Ação corretiva da ocorrência',
        `<label class="field-label">O que será feito<textarea name="acao" rows="3" maxlength="${MAXIMO_DE_TEXTO}" required placeholder="Ex.: reforçar uso de touca na montagem e revisar o POP de paramentação">${esc(o.acaoCorretiva || '')}</textarea></label>
        <label class="field-label">Prazo<input type="date" name="prazo" value="${esc(o.acaoPrazoIso || '')}" min="${esc(hojeIso())}"></label>`,
        'Salvar ação corretiva', async dados => {
          const acao = String(dados.get('acao') || '').trim(), prazo = String(dados.get('prazo') || '') || null;
          if (!acao) return 'Descreva a ação corretiva.';
          await atualizar({ acaoCorretiva: acao, acaoPrazoIso: prazo }, 'Ação corretiva salva.', { lancar: true }); return null;
        });
    }

    function ligarLotes() {
      const o = atual(); if (!o) return;
      const ligados = new Set(o.lotesIds || []);
      const opcoes = lotesDaUnidade(o._unitId).slice(0, 60);
      const extras = (o.lotes || []).filter(l => !opcoes.some(x => chaveDoLote(x) === l.id));
      abrirDialogo('LOTES ENVOLVIDOS', 'Ligar ou desligar lotes',
        `<fieldset class="ocorrencia-lotes-escolha"><legend>Lotes da unidade ${esc(o.unit)}</legend>${[...extras.map(l => `<label class="check-row"><input type="checkbox" name="lotes" value="${esc(l.id)}" checked> <span><b>${esc(l.codigo)}</b> · ${esc(l.produto)}</span></label>`),
          ...opcoes.map(l => `<label class="check-row"><input type="checkbox" name="lotes" value="${esc(chaveDoLote(l))}" ${ligados.has(chaveDoLote(l)) ? 'checked' : ''}> <span><b>${esc(l.id)}</b> · ${esc(l.product)} · produzido em ${esc(dataBr(l.prepared))}</span></label>`)].join('') || '<p class="muted">Nenhum lote nesta unidade.</p>'}</fieldset>`,
        'Salvar lotes', async dados => {
          const lotes = dados.getAll('lotes').map(String);
          if (lotes.length > MAXIMO_DE_LOTES) return `Escolha até ${MAXIMO_DE_LOTES} lotes.`;
          await atualizar({ lotesIds: lotes }, 'Lotes envolvidos atualizados.', { lancar: true }); return null;
        });
    }

    return { render, bind, abrir, pendencias };
  }

  window.BopraOcorrencias = Object.freeze({
    create,
    regras: Object.freeze({ CATEGORIAS, SITUACOES, MENSAGENS, mensagem, proximas, erroNoRegistro, erroNaMudanca }),
  });
})();
