// Legislação: catálogo curado de normas sanitárias, com o que cada uma exige na
// prática, a situação conferida e o link oficial (docs/plano-ondas-1-4.md,
// item 8). Área própria, fora do portal.js: o portal só registra a área e chama
// render/bind. O conteúdo vem de dados/legislacao.json, o mesmo arquivo que o
// app Android empacota (api/test/legislacao.test.js confere o formato).
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ARQUIVO = 'dados/legislacao.json?v=20261030-3';
  const ESFERAS = { federal: 'Federal', estadual: 'Estadual', municipal: 'Municipal' };
  // Só módulos que existem no portal. A ligação vira link quando o perfil pode abrir a área.
  const MODULOS = {
    temperaturas: { view: 'temperatures', nome: 'Temperaturas', faz: 'registros de temperatura dos equipamentos' },
    validades: { view: 'lots', nome: 'Validades e lotes', faz: 'lotes produzidos e prazos de validade' },
    documentos: { view: 'documents', nome: 'Documentos e POPs', faz: 'Manual de Boas Práticas, POPs e laudos com vencimento' },
    visitas: { view: 'routines', nome: 'Rotinas e check-ins', faz: 'visitas técnicas com checklist e evidência' },
    fichas: { view: 'products', nome: 'Fichas técnicas', faz: 'ingredientes e modo de preparo de cada preparação' }
  };
  const normalizar = texto => String(texto || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const compacto = texto => normalizar(texto).replace(/[^a-z0-9]/g, '');
  const hojeIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const dataBr = iso => iso ? iso.split('-').reverse().join('/') : '';
  const diaAnterior = iso => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };

  /*
   * Situação no dia de hoje, a partir da situação conferida e da mudança
   * programada. Depois da data, o texto acompanha (CVS 3/2026 passa a
   * "Vigente desde 01/02/2027") em vez de seguir dizendo "passa a valer".
   * A mesma regra está em dados/Legislacao.kt, no app.
   */
  function situacaoEm(norma, hoje) {
    const m = norma.mudanca, passou = Boolean(m && m.data <= hoje);
    if (norma.situacao === 'revogada') return { chave: 'revogada', vigente: false, rotulo: 'Revogada' };
    if (m?.tipo === 'deixa-de-valer') return passou ? { chave: 'revogada', vigente: false, rotulo: `Revogada desde ${dataBr(m.data)}` } : { chave: 'mudanca', vigente: true, rotulo: `Vigente até ${dataBr(diaAnterior(m.data))}` };
    if (m?.tipo === 'entra-em-vigor') return passou ? { chave: 'vigente', vigente: true, rotulo: `Vigente desde ${dataBr(m.data)}` } : { chave: 'mudanca', vigente: false, rotulo: `Passa a valer em ${dataBr(m.data)}` };
    return { chave: 'vigente', vigente: true, rotulo: norma.alteradaPor.length ? 'Vigente, com alterações' : 'Vigente' };
  }
  const classeDa = s => s.chave === 'revogada' ? 'legal-status-off' : s.chave === 'mudanca' ? 'status-warn' : 'status-good';
  const lugar = n => [ESFERAS[n.esfera], n.municipio ? `${n.municipio} (${n.uf})` : n.uf, n.orgao].filter(Boolean).join(' · ');

  function create({ podeAbrir, abrirArea, onChanged }) {
    let catalogo = null, carregando = false, falha = '', escolhida = null;
    const filtros = { busca: '', esfera: 'todas', tema: 'todos', situacao: 'todas' };

    async function carregar() {
      if (catalogo || carregando) return;
      carregando = true; falha = '';
      try {
        const resposta = await fetch(ARQUIVO, { credentials: 'same-origin' });
        if (!resposta.ok) throw new Error();
        catalogo = await resposta.json();
      } catch { falha = 'Não foi possível carregar a biblioteca de legislação.'; }
      finally { carregando = false; onChanged(); }
    }

    const nomeDoTema = id => catalogo.temas.find(t => t.id === id)?.nome || id;
    function textoDeBusca(n) {
      return [n.sigla, n.titulo, n.orgao, n.uf, n.municipio, n.resumo, n.paraQuem, ...n.temas.map(nomeDoTema), ...n.pontosChave.map(p => p.texto)].join(' ');
    }
    function filtradas() {
      const hoje = hojeIso(), termo = normalizar(filtros.busca).trim(), termoCompacto = compacto(filtros.busca);
      return catalogo.normas
        .map(n => ({ n, s: situacaoEm(n, hoje) }))
        .filter(({ n, s }) => {
          if (filtros.esfera !== 'todas' && n.esfera !== filtros.esfera) return false;
          if (filtros.tema !== 'todos' && !n.temas.includes(filtros.tema)) return false;
          if (filtros.situacao === 'vigente' && !s.vigente) return false;
          if (filtros.situacao === 'mudanca' && s.chave !== 'mudanca') return false;
          if (filtros.situacao === 'revogada' && s.chave !== 'revogada') return false;
          if (!termo) return true;
          const alvo = textoDeBusca(n);
          // "rdc216" e "RDC 216" acham a mesma norma.
          return normalizar(alvo).includes(termo) || (termoCompacto.length >= 3 && compacto(`${n.sigla} ${n.titulo}`).includes(termoCompacto));
        })
        // Revogadas por último: ficam para quem procura, sem ocupar o topo.
        .sort((a, b) => (a.s.chave === 'revogada') - (b.s.chave === 'revogada'));
    }

    function proximas() {
      const hoje = hojeIso();
      return catalogo.normas.filter(n => n.mudanca && n.mudanca.data > hoje && n.situacao !== 'revogada')
        .sort((a, b) => a.mudanca.data.localeCompare(b.mudanca.data) || (a.mudanca.tipo === 'entra-em-vigor' ? -1 : 1));
    }

    function listaHtml(itens) {
      if (!itens.length) return '<li class="legal-empty">Nenhuma norma com esses filtros. Limpe a busca ou escolha outra esfera, tema ou situação.</li>';
      return itens.map(({ n, s }) => `<li><button class="legal-item${n.id === escolhida ? ' is-selected' : ''}" type="button" data-legal-open="${esc(n.id)}"${n.id === escolhida ? ' aria-current="true"' : ''}>
          <span class="legal-item-top"><b>${esc(n.sigla)}</b><span class="status-pill ${classeDa(s)}">${esc(s.rotulo)}</span></span>
          <span class="legal-item-title">${esc(n.titulo)}</span>
          <small>${esc(lugar(n))}</small></button></li>`).join('');
    }

    function detalheHtml(n) {
      if (!n) return '<p class="legal-detail-empty">Escolha uma norma na lista para ver o que ela exige.</p>';
      const s = situacaoEm(n, hojeIso());
      const modulos = n.modulos.map(id => MODULOS[id]).filter(Boolean);
      const relacoes = [
        n.alteradaPor.length ? ['Alterada por', n.alteradaPor.join(', ')] : null,
        n.substituidaPor ? ['Substituída por', n.substituidaPor] : null,
        n.revogadaPor ? ['Revogada por', n.revogadaPor] : null,
        n.vigenciaDesde && s.chave !== 'mudanca' ? ['Em vigor desde', dataBr(n.vigenciaDesde)] : null
      ].filter(Boolean);
      return `<header class="legal-detail-head">
          <p class="legal-detail-where">${esc(lugar(n))}</p>
          <h2 id="legal-detail-title" tabindex="-1">${esc(n.sigla)}</h2>
          <p class="legal-detail-title">${esc(n.titulo)}</p>
          <span class="status-pill ${classeDa(s)}">${esc(s.rotulo)}</span>
        </header>
        ${s.chave === 'mudanca' ? `<p class="legal-change" role="note"><b>${esc(dataBr(n.mudanca.data))}</b> ${esc(n.mudanca.texto)}</p>` : ''}
        <p class="legal-summary">${esc(n.resumo)}</p>
        <dl class="legal-facts"><div><dt>Para quem</dt><dd>${esc(n.paraQuem)}</dd></div>${relacoes.map(([r, v]) => `<div><dt>${esc(r)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
        <h3>O que exige na prática</h3>
        <ul class="legal-points">${n.pontosChave.map(p => `<li>${esc(p.texto)}${p.referencia ? ` <span class="legal-ref">(${esc(p.referencia)})</span>` : ''}</li>`).join('')}</ul>
        ${modulos.length ? `<h3>Onde o Bopra ajuda</h3><ul class="legal-modules">${modulos.map(m => `<li>${podeAbrir(m.view) ? `<button class="inline-link" type="button" data-legal-area="${esc(m.view)}">${esc(m.nome)}</button>` : `<b>${esc(m.nome)}</b>`}<span>${esc(m.faz)}</span></li>`).join('')}</ul>` : ''}
        ${n.conferir ? `<p class="legal-check"><b>A conferir.</b> ${esc(n.conferir)}</p>` : ''}
        ${n.observacao ? `<p class="legal-note">${esc(n.observacao)}</p>` : ''}
        <h3>Texto oficial</h3>
        <ul class="legal-sources">${n.fontes.map(f => `<li><a href="${esc(f.url)}" target="_blank" rel="noopener noreferrer">${esc(f.rotulo)}<span class="visually-hidden"> (abre em nova aba)</span> <span aria-hidden="true">↗</span></a></li>`).join('')}</ul>
        <p class="legal-checked">Situação conferida em ${esc(dataBr(n.conferidaEm))}.</p>`;
    }

    function render() {
      if (!catalogo && !falha) void carregar();
      const cabecalho = `<header class="page-header"><div class="page-header-copy"><span class="eyebrow-page">CONSULTA</span><h1 tabindex="-1">Legislação</h1><p>As normas sanitárias que a operação precisa seguir, com o que cada uma exige na prática e o link para o texto oficial.</p></div></header>`;
      if (falha) return `${cabecalho}<div class="callout" role="alert">${esc(falha)} <button class="button button-secondary button-small" type="button" data-legal-retry>Tentar de novo</button></div>`;
      if (!catalogo) return `${cabecalho}<section class="card card-pad" aria-busy="true"><p>Carregando a legislação…</p></section>`;
      const itens = filtradas();
      if (!itens.some(i => i.n.id === escolhida)) escolhida = itens[0]?.n.id ?? null;
      const mudancas = proximas();
      const opcao = (valor, rotulo, atual) => `<option value="${esc(valor)}"${valor === atual ? ' selected' : ''}>${esc(rotulo)}</option>`;
      return `${cabecalho}<div class="legal-area" data-legal-root>
        ${mudancas.length ? `<section class="legal-upcoming" aria-labelledby="legal-upcoming-title">
          <h2 id="legal-upcoming-title">Mudança programada</h2>
          <ul>${mudancas.map(n => `<li><span class="legal-upcoming-date">${esc(dataBr(n.mudanca.data))}</span><span><b>${esc(n.sigla)}${n.uf ? ` (${esc(n.uf)})` : ''}</b> ${esc(n.mudanca.texto)}</span><button class="inline-link" type="button" data-legal-open="${esc(n.id)}">Ver norma</button></li>`).join('')}</ul>
        </section>` : ''}
        <section class="card card-pad legal-library" aria-label="Biblioteca de legislação">
          <form class="toolbar legal-filters" role="search" aria-label="Filtrar normas" data-legal-filters>
            <label class="field-label legal-search">Buscar norma<input type="search" name="busca" value="${esc(filtros.busca)}" placeholder="Ex.: RDC 216, alergênicos, água" autocomplete="off"></label>
            <label class="field-label">Esfera<select name="esfera">${opcao('todas', 'Todas', filtros.esfera)}${Object.entries(ESFERAS).map(([v, r]) => opcao(v, r, filtros.esfera)).join('')}</select></label>
            <label class="field-label">Tema<select name="tema">${opcao('todos', 'Todos', filtros.tema)}${catalogo.temas.map(t => opcao(t.id, t.nome, filtros.tema)).join('')}</select></label>
            <label class="field-label">Situação<select name="situacao">${opcao('todas', 'Todas', filtros.situacao)}${opcao('vigente', 'Vigentes', filtros.situacao)}${opcao('mudanca', 'Com mudança programada', filtros.situacao)}${opcao('revogada', 'Revogadas', filtros.situacao)}</select></label>
          </form>
          <p class="legal-count" role="status" data-legal-count>${contagem(itens.length)}</p>
          <div class="legal-layout">
            <ul class="legal-list" aria-label="Normas" data-legal-list>${listaHtml(itens)}</ul>
            <article class="legal-detail" aria-labelledby="legal-detail-title" data-legal-detail>${detalheHtml(catalogo.normas.find(n => n.id === escolhida))}</article>
          </div>
          <p class="legal-foot">${esc(catalogo.aviso)} Situação conferida em ${esc(dataBr(catalogo.conferidaEm))}.</p>
        </section></div>`;
    }

    const contagem = total => total === 1 ? '1 norma' : `${total} normas`;

    // Filtro e escolha trocam só a lista e o detalhe: o foco fica na busca enquanto a pessoa digita.
    function atualizar(root, { focarDetalhe = false } = {}) {
      const itens = filtradas();
      if (!itens.some(i => i.n.id === escolhida)) escolhida = itens[0]?.n.id ?? null;
      const lista = root.querySelector('[data-legal-list]'), detalhe = root.querySelector('[data-legal-detail]'), total = root.querySelector('[data-legal-count]');
      if (!lista || !detalhe) return;
      lista.innerHTML = listaHtml(itens);
      detalhe.innerHTML = detalheHtml(catalogo.normas.find(n => n.id === escolhida));
      if (total) total.textContent = contagem(itens.length);
      if (focarDetalhe) {
        const titulo = detalhe.querySelector('h2');
        titulo?.focus({ preventScroll: true });
        // No celular o detalhe fica abaixo da lista; no computador, ao lado.
        if (window.matchMedia('(max-width: 900px)').matches) detalhe.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }
    }

    function bind(vista) {
      vista.querySelector('[data-legal-retry]')?.addEventListener('click', () => { falha = ''; onChanged(); });
      // Os ouvintes ficam no bloco da área, que nasce a cada render; a raiz do portal é a mesma sempre.
      const root = vista.querySelector('[data-legal-root]'), form = root?.querySelector('[data-legal-filters]');
      if (!form) return;
      form.addEventListener('submit', event => event.preventDefault());
      form.addEventListener('input', event => {
        const campo = event.target;
        if (!(campo.name in filtros)) return;
        filtros[campo.name] = campo.value;
        atualizar(root);
      });
      root.addEventListener('click', event => {
        const abrir = event.target.closest('[data-legal-open]');
        if (abrir && root.contains(abrir)) {
          const id = abrir.dataset.legalOpen;
          // A norma de um aviso de mudança pode estar fora do filtro: os filtros abrem para mostrá-la.
          if (!filtradas().some(i => i.n.id === id)) {
            Object.assign(filtros, { busca: '', esfera: 'todas', tema: 'todos', situacao: 'todas' });
            for (const [nome, valor] of Object.entries(filtros)) form.elements[nome].value = valor;
          }
          escolhida = id;
          atualizar(root, { focarDetalhe: true });
          return;
        }
        const area = event.target.closest('[data-legal-area]');
        if (area && root.contains(area)) abrirArea(area.dataset.legalArea);
      });
    }

    return { render, bind, situacaoEm };
  }

  Object.defineProperty(window, 'BopraLegislacao', { value: Object.freeze({ create }), writable: false, configurable: false });
})();
