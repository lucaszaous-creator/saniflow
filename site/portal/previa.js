// Prévia flutuante de lote, equipamento de temperatura e não conformidade.
//
// O nome do item nas listas (Visão geral, Validades e lotes, Temperaturas e
// Não conformidades) vira um botão. Tocar nele (ou Enter) abre um mini-cartão
// com os detalhes e as ações que a pessoa já pode fazer ali; no computador,
// passar o mouse ou chegar pelo teclado (Tab) mostra o cartão depois de
// 300 ms, sem tirar o foco do lugar. No celular o cartão fica fixo embaixo.
//
// Por que o nome: o mapeamento (tests/previa-flutuante.e2e.ts) mostrou que
// tocar na linha ou no nome não fazia nada, e que as ações da linha ("Dar
// baixa", "Registrar ação", "Acompanhar plano") já são botões próprios. O nome
// é o alvo livre e o maior da linha.
//
// Os dados vêm do que o portal já tem na memória: nada de rota nova. O item é
// procurado em Map, montado na primeira prévia depois de cada snapshot, e o
// cartão só é desenhado quando abre. As ações são os mesmos data-action do
// portal: o clique segue para o handleAction de sempre (mesmo diálogo, mesmas
// permissões e o mesmo modo demonstração).
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ATRASO_DO_MOUSE = 300, ATRASO_PARA_FECHAR = 200;
  const TITULO_ID = 'previa-flutuante-titulo';
  const TIPOS = Object.freeze({ lote: 'Lote', leitura: 'Equipamento', nc: 'Não conformidade' });

  function create(opcoes) {
    const { getData, getAccount, getView, lotByKey, equipmentById, leiturasExtras, statusClass, pill, readingBar, formatDate, numero, protegerAcoes, podeAbrir, podeRegistrarAcaoNaLeitura } = opcoes;
    const folha = window.matchMedia('(max-width: 650px)');
    let cartao = null, gatilhoAtual = null, fixada = false, abrirTimer = 0, fecharTimer = 0;

    // ---- Índices: montados uma vez por fonte de dados, só quando alguém abre uma prévia ----
    const indices = { fonte: null, extras: null, leituras: null, ultimaDoEquipamento: null, ncs: null, acaoDaNc: null };
    const chaveDaLeitura = t => t._recordId || `${t.equipment}|${t.unit}|${t.date || ''}|${t.time || ''}`;
    const chaveDoEquipamento = t => t._equipmentId || `${t.equipment}|${t.unit}`;
    const quando = t => `${t.date || ''} ${t.time || ''}`;
    function indexar() {
      const dados = getData(), extras = leiturasExtras?.() || [];
      if (indices.fonte === dados && indices.temps === dados.temperatures && indices.issues === dados.issues && indices.extras === extras) return;
      Object.assign(indices, { fonte: dados, temps: dados.temperatures, issues: dados.issues, extras, leituras: new Map(), ultimaDoEquipamento: new Map(), ncs: new Map(), acaoDaNc: new Map() });
      for (const t of [...(dados.temperatures || []), ...extras]) {
        const k = chaveDaLeitura(t);
        if (!indices.leituras.has(k)) indices.leituras.set(k, t);
        const e = chaveDoEquipamento(t), atual = indices.ultimaDoEquipamento.get(e);
        if (!atual || quando(t) > quando(atual)) indices.ultimaDoEquipamento.set(e, t);
      }
      for (const nc of dados.issues || []) if (!indices.ncs.has(String(nc.id))) indices.ncs.set(String(nc.id), nc);
      for (const a of dados.actions || []) {
        const id = /^NC #(.+)$/.exec(a.source || '')?.[1];
        if (id && !indices.acaoDaNc.has(id)) indices.acaoDaNc.set(id, a);
      }
    }

    /** Chave da NC ligada a uma ação corretiva ("NC #id"), ou ''. */
    const ncDaAcao = acao => /^NC #(.+)$/.exec(acao?.source || '')?.[1] || '';

    /** O nome do item como botão que abre a prévia. `html` já vem escapado. */
    function gatilho(tipo, chave, html) {
      if (!chave || !TIPOS[tipo]) return html;
      return `<button type="button" class="previa-gatilho" data-previa="${esc(tipo)}:${esc(chave)}" aria-haspopup="dialog" aria-expanded="false">${html}</button>`;
    }

    // ---- Conteúdo ----
    const linha = (rotulo, valor, mono = false) => `<div><dt>${esc(rotulo)}</dt><dd${mono ? ' class="previa-mono"' : ''}>${valor}</dd></div>`;
    const acao = (texto, action, primaria = false) => `<button class="button ${primaria ? 'button-primary' : 'button-secondary'} button-small" type="button" data-action="${esc(action)}">${esc(texto)}</button>`;
    const inteiro = v => Number(v).toLocaleString('pt-BR');
    const celsius = v => (Number.isFinite(Number(v)) && v !== null && v !== '' ? `${numero(Number(v))} °C` : '—');

    function conteudoDoLote(lote) {
      const view = getView();
      const acoes = [lote.status !== 'Baixado' ? acao('Dar baixa', `dispose-lot:${lote._recordId || lote.id}`, true) : '', view !== 'lots' && podeAbrir('lots') ? acao('Abrir validades', 'go:lots') : ''].join('');
      return {
        titulo: lote.product, selo: pill(lote.status),
        corpo: `<dl class="previa-dados">${linha('Código', esc(lote.id), true)}${linha('Unidade', esc(lote.unit || '—'))}${linha('Preparo', esc(formatDate(lote.prepared)))}${linha('Validade', esc(formatDate(lote.expires)))}${lote.owner ? linha('Responsável', esc(lote.owner)) : ''}</dl>`,
        acoes,
      };
    }

    function conteudoDaLeitura(leitura) {
      const equipamento = leitura._equipmentId ? equipmentById(leitura._equipmentId) : null;
      const ultima = indices.ultimaDoEquipamento.get(chaveDoEquipamento(leitura)) || leitura;
      const min = Number.isFinite(equipamento?.minimum) ? equipamento.minimum : Number.isFinite(leitura.minimum) ? leitura.minimum : null;
      const max = Number.isFinite(equipamento?.maximum) ? equipamento.maximum : Number.isFinite(leitura.maximum) ? leitura.maximum : null;
      const faixa = min === null && max === null ? (getAccount() ? 'Sem faixa cadastrada' : '0 a 5 °C') : `${min === null ? 'sem mínimo' : inteiro(min)} a ${max === null ? 'sem máximo' : `${inteiro(max)} °C`}`;
      const horario = `${ultima.date ? `${formatDate(ultima.date)} · ` : ''}${ultima.time || '—'}`;
      const view = getView();
      // A leitura da linha, se ainda pede ação; senão, a última do equipamento.
      const semAcao = t => t.status === 'Acompanhar' && !t.correction && t._recordId && podeRegistrarAcaoNaLeitura(t);
      const pedeAcao = semAcao(leitura) ? leitura : semAcao(ultima) ? ultima : null;
      const acoes = [
        acao('Registrar leitura', 'new-temperature', true),
        pedeAcao ? acao('Registrar ação', `temperature-action:${pedeAcao._recordId}`) : '',
        view !== 'temperatures' && podeAbrir('temperatures') ? acao('Abrir temperaturas', 'go:temperatures') : '',
      ].join('');
      return {
        titulo: leitura.equipment, selo: pill(ultima.status || 'Sem avaliação'),
        corpo: `<div class="previa-leitura"><span>Última leitura</span><b class="previa-mono previa-${esc(statusClass(ultima.status || '').replace('status-', '') || 'info')}">${esc(celsius(ultima.value))}</b>${readingBar(ultima, '')}</div><dl class="previa-dados">${linha('Faixa', esc(faixa))}${linha('Horário', esc(horario), true)}${linha('Unidade', esc(ultima.unit || '—'))}${ultima.person ? linha('Responsável', esc(ultima.person)) : ''}</dl>`,
        acoes, equipamento: equipamento?.id || leitura.equipment,
      };
    }

    function conteudoDaNc(nc) {
      const ligada = indices.acaoDaNc.get(String(nc.id));
      const prazo = nc.due || ligada?.due || '';
      const view = getView();
      const abrir = getAccount() ? (nc._recordId ? `action-transition:${nc._recordId}` : '') : `inspect-issue:${nc.id}`;
      const acoes = [abrir ? acao('Abrir', abrir, true) : '', view !== 'issues' && podeAbrir('issues') ? acao('Ver não conformidades', 'go:issues') : ''].join('');
      return {
        titulo: nc.title, selo: pill(nc.status),
        corpo: `<dl class="previa-dados">${linha('Unidade', esc(nc.unit || '—'))}${linha('Prazo', esc(prazo ? formatDate(prazo) : 'Sem prazo'))}${linha('Responsável', esc(nc.person || '—'))}${nc.severity ? linha('Gravidade', esc(nc.severity)) : ''}</dl>`,
        acoes,
      };
    }

    function montar(tipo, chave) {
      indexar();
      if (tipo === 'lote') { const lote = lotByKey(chave); return lote ? conteudoDoLote(lote) : null; }
      if (tipo === 'leitura') { const leitura = indices.leituras.get(chave); return leitura ? conteudoDaLeitura(leitura) : null; }
      if (tipo === 'nc') { const nc = indices.ncs.get(chave); return nc ? conteudoDaNc(nc) : null; }
      return null;
    }

    // ---- Cartão ----
    function garantirCartao() {
      if (cartao) return cartao;
      cartao = document.createElement('section');
      cartao.id = 'previa-flutuante';
      cartao.className = 'previa';
      cartao.setAttribute('role', 'dialog');
      cartao.setAttribute('aria-modal', 'false');
      cartao.setAttribute('aria-labelledby', TITULO_ID);
      cartao.hidden = true;
      cartao.addEventListener('pointerenter', () => clearTimeout(fecharTimer));
      cartao.addEventListener('pointerleave', event => { if (event.pointerType === 'mouse' && !fixada) agendarFechar(); });
      // A ação fecha a prévia antes de seguir para o handleAction do portal (o clique continua subindo até o body).
      cartao.addEventListener('click', event => {
        if (event.target.closest('[data-previa-fechar]')) { fechar({ devolverFoco: true }); return; }
        const botao = event.target.closest('[data-action]');
        if (!botao) return;
        const equipamento = botao.dataset.action === 'new-temperature' ? cartao.dataset.equipamento : '';
        const origem = gatilhoAtual;
        fechar({ devolverFoco: false });
        // Depois que o portal abrir o diálogo: "Registrar leitura" já vem com o equipamento da prévia,
        // e ao fechar o diálogo o foco volta ao nome do item, se ele ainda estiver na tela.
        setTimeout(() => {
          const dialogo = document.querySelector('dialog[open]');
          if (!dialogo) return;
          const campo = equipamento && dialogo.querySelector('select[name="equipment"]');
          if (campo) { const opcao = [...campo.options].find(o => o.value === equipamento); if (opcao) campo.value = opcao.value; }
          dialogo.addEventListener('close', () => { if (origem?.isConnected) origem.focus({ preventScroll: true }); }, { once: true });
        }, 0);
      });
      document.body.appendChild(cartao);
      return cartao;
    }

    function posicionar() {
      if (!cartao || cartao.hidden || !gatilhoAtual) return;
      if (!gatilhoAtual.isConnected) { fechar({ devolverFoco: false }); return; }
      const sheet = folha.matches;
      cartao.classList.toggle('previa-folha', sheet);
      if (sheet) { cartao.style.left = cartao.style.top = ''; return; }
      const r = gatilhoAtual.getBoundingClientRect(), vw = document.documentElement.clientWidth, vh = window.innerHeight;
      if (r.bottom < 0 || r.top > vh) { if (!fixada) fechar({ devolverFoco: false }); return; }
      const margem = 12, distancia = 8, w = cartao.offsetWidth, h = cartao.offsetHeight;
      let top = r.bottom + distancia;
      if (top + h > vh - margem) top = r.top - distancia - h >= margem ? r.top - distancia - h : Math.max(margem, vh - margem - h);
      const left = Math.min(Math.max(margem, r.left), vw - margem - w);
      cartao.style.left = `${Math.round(left)}px`;
      cartao.style.top = `${Math.round(top)}px`;
    }

    function abrir(botao, { fixar }) {
      clearTimeout(abrirTimer); clearTimeout(fecharTimer);
      const [tipo, ...resto] = botao.dataset.previa.split(':');
      const conteudo = montar(tipo, resto.join(':'));
      if (!conteudo) return;
      if (gatilhoAtual && gatilhoAtual !== botao) gatilhoAtual.setAttribute('aria-expanded', 'false');
      const c = garantirCartao();
      c.dataset.tipo = tipo;
      c.dataset.equipamento = conteudo.equipamento || '';
      c.innerHTML = `<div class="previa-topo"><div><span class="previa-tipo">${esc(TIPOS[tipo])}</span><h2 id="${TITULO_ID}" tabindex="-1">${esc(conteudo.titulo)}</h2></div><button type="button" class="previa-fechar" data-previa-fechar aria-label="Fechar prévia"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div><div class="previa-selo">${conteudo.selo}</div>${conteudo.corpo}${conteudo.acoes ? `<div class="previa-acoes">${conteudo.acoes}</div>` : ''}`;
      protegerAcoes(c);
      c.querySelector('.previa-acoes')?.toggleAttribute('hidden', ![...c.querySelectorAll('.previa-acoes [data-action]')].some(b => !b.hidden));
      gatilhoAtual = botao; fixada = fixar;
      botao.setAttribute('aria-expanded', 'true');
      botao.setAttribute('aria-controls', c.id);
      c.hidden = false;
      c.classList.remove('previa-entrando'); void c.offsetWidth; c.classList.add('previa-entrando');
      posicionar();
      if (fixar) c.querySelector(`#${TITULO_ID}`).focus({ preventScroll: true });
    }

    function fechar({ devolverFoco = false } = {}) {
      clearTimeout(abrirTimer); clearTimeout(fecharTimer);
      if (!cartao || cartao.hidden) return;
      const focoDentro = cartao.contains(document.activeElement);
      cartao.hidden = true; cartao.innerHTML = '';
      const origem = gatilhoAtual;
      gatilhoAtual = null; fixada = false;
      if (origem) origem.setAttribute('aria-expanded', 'false');
      if ((devolverFoco || focoDentro) && origem?.isConnected) origem.focus({ preventScroll: true });
    }
    const agendarFechar = () => { clearTimeout(fecharTimer); fecharTimer = setTimeout(() => fechar({ devolverFoco: false }), ATRASO_PARA_FECHAR); };

    // ---- Eventos (um ouvinte por tipo, no documento) ----
    const gatilhoDe = alvo => alvo?.closest?.('[data-previa]');
    document.addEventListener('click', event => {
      const botao = gatilhoDe(event.target);
      if (!botao) return;
      event.preventDefault();
      if (gatilhoAtual === botao && fixada) { fechar({ devolverFoco: true }); return; }
      abrir(botao, { fixar: true });
    });
    document.addEventListener('pointerover', event => {
      if (event.pointerType !== 'mouse' || folha.matches) return;
      const botao = gatilhoDe(event.target);
      if (!botao) return;
      clearTimeout(fecharTimer);
      if (gatilhoAtual === botao) return;
      clearTimeout(abrirTimer);
      if (fixada) return;
      abrirTimer = setTimeout(() => abrir(botao, { fixar: false }), ATRASO_DO_MOUSE);
    });
    document.addEventListener('pointerout', event => {
      if (event.pointerType !== 'mouse') return;
      const botao = gatilhoDe(event.target);
      if (!botao || botao.contains(event.relatedTarget)) return;
      clearTimeout(abrirTimer);
      if (gatilhoAtual === botao && !fixada && !cartao?.contains(event.relatedTarget)) agendarFechar();
    });
    document.addEventListener('focusin', event => {
      const botao = gatilhoDe(event.target);
      if (botao && !folha.matches && botao.matches(':focus-visible') && gatilhoAtual !== botao && !fixada) {
        clearTimeout(abrirTimer);
        abrirTimer = setTimeout(() => { if (document.activeElement === botao) abrir(botao, { fixar: false }); }, ATRASO_DO_MOUSE);
      }
    });
    document.addEventListener('focusout', event => {
      if (!cartao || cartao.hidden) return;
      const destino = event.relatedTarget;
      if (destino && (cartao.contains(destino) || destino === gatilhoAtual)) return;
      if (gatilhoDe(event.target) || cartao.contains(event.target)) {
        clearTimeout(abrirTimer);
        // Sem destino (clique em área sem foco): o toque fora decide.
        if (destino) fechar({ devolverFoco: false });
      }
    });
    document.addEventListener('pointerdown', event => {
      if (!cartao || cartao.hidden) return;
      if (cartao.contains(event.target) || gatilhoDe(event.target)) return;
      fechar({ devolverFoco: cartao.contains(document.activeElement) });
    });
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !cartao || cartao.hidden) return;
      if (document.querySelector('dialog[open]')) return;
      event.stopPropagation();
      fechar({ devolverFoco: true });
    }, true);
    window.addEventListener('scroll', () => posicionar(), { passive: true, capture: true });
    window.addEventListener('resize', () => posicionar());
    folha.addEventListener?.('change', () => posicionar());

    return {
      gatilho,
      chaveDaLeitura,
      ncDaAcao,
      /** O portal redesenhou a área: o cartão do item que saiu da tela fecha. */
      aoRedesenhar() { if (gatilhoAtual && !gatilhoAtual.isConnected) fechar({ devolverFoco: false }); },
      fechar,
    };
  }

  window.BopraPrevia = Object.freeze({ create });
})();
