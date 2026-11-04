// Etiquetar (proposta aprovada em 04/11/2026): do produto à etiqueta, uma ou muitas.
// A pessoa escolhe os produtos por categoria ou busca, define quantas etiquetas de
// cada e a conservação; a validade sai da regra do produto. Um botão registra um
// lote por produto e gera todas as etiquetas num PDF só (rolo ou folha A4) ou na
// impressão do navegador. Cada emissão fica no lote, como na etiqueta avulsa.
//
// Área própria, fora do portal.js: o portal registra a área e chama render/bind.
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)));

  /** Categorias de partida (aprovadas em 04/11/2026); cada cozinha acrescenta as suas no cadastro. */
  const CATEGORIAS = Object.freeze(['Molhos', 'Carnes', 'Aves', 'Peixes', 'Guarnições', 'Sopas', 'Bases e caldos', 'Panificação', 'Sobremesas']);
  /** Conservações que a etiqueta de produção usa; descongelamento sai pelo "Descongelar" do lote. */
  const CONSERVACOES = Object.freeze([['RESFRIADO', 'Resfriado'], ['CONGELADO', 'Congelado'], ['AMBIENTE', 'Ambiente']]);
  const ROTULO = Object.fromEntries(CONSERVACOES);

  /** Agora na unidade, no ISO local dos lotes (AAAA-MM-DDTHH:MM). */
  function agora(fuso) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: fuso || 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date()).map(x => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}T${p.hour === '24' ? '00' : p.hour}:${p.minute}`;
  }
  /** Validade pela regra do produto: horas ou dias a partir da produção; "fim do dia" fecha às 23:59. */
  function validade(inicioIso, regra) {
    const passo = String(regra.unidade).toUpperCase() === 'HORAS' ? 3600e3 : 86400e3;
    const fim = new Date(Date.parse(`${inicioIso}:00Z`) + Number(regra.quantidade) * passo).toISOString().slice(0, 16);
    return regra.venceNoFimDoDia && String(regra.unidade).toUpperCase() === 'DIAS' ? `${fim.slice(0, 10)}T23:59` : fim;
  }
  const dataBr = iso => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}${iso.slice(11, 16) && iso.slice(11, 16) !== '23:59' ? ` · ${iso.slice(11, 16)}` : ''}` : '');
  const regraValida = r => r && Number.isInteger(Number(r.quantidade)) && Number(r.quantidade) > 0 && ['HORAS', 'DIAS'].includes(String(r.unidade).toUpperCase());

  function create({ api, getAccount, getData, inScope, getEtiquetas, recarregar, toast, onChanged }) {
    const itens = new Map(); // produtoId → { qtd, conservacao }
    let busca = '', filtro = 'mais', formato = 'ETIQUETA_60X40', ocupado = false, erro = '';
    const conta = () => getAccount();

    const conservacoesDe = p => CONSERVACOES.map(([k]) => k).filter(k => regraValida(p._regras?.[k]));
    function produtos() {
      const c = conta(), unidades = new Set(c?.writeUnitsByModule?.validades || []);
      return inScope(getData().products || []).filter(p => p._recordId && (!c || unidades.has(p._unitId)));
    }
    function usos() {
      const n = new Map();
      for (const l of getData().lots || []) if (l._produtoId) n.set(l._produtoId, (n.get(l._produtoId) || 0) + 1);
      return n;
    }
    function categoriasPresentes(lista) {
      const usadas = new Set(lista.map(p => p.category).filter(Boolean));
      return [...CATEGORIAS.filter(c => usadas.has(c)), ...[...usadas].filter(c => !CATEGORIAS.includes(c)).sort((a, b) => a.localeCompare(b, 'pt-BR'))];
    }
    function visiveis(lista) {
      const termo = busca.trim().toLocaleLowerCase('pt-BR');
      let saida = lista.filter(p => !termo || `${p.name} ${p.category}`.toLocaleLowerCase('pt-BR').includes(termo));
      if (!termo && filtro === 'mais') {
        const u = usos();
        const comUso = saida.filter(p => u.get(p._recordId)).sort((a, b) => u.get(b._recordId) - u.get(a._recordId));
        saida = comUso.length ? comUso.slice(0, 12) : saida;
      } else if (!termo && filtro !== 'todas') saida = saida.filter(p => p.category === filtro);
      return saida.sort((a, b) => (filtro === 'mais' && !termo ? 0 : a.name.localeCompare(b.name, 'pt-BR')));
    }
    const total = () => [...itens.values()].reduce((s, i) => s + i.qtd, 0);

    function cartao(p) {
      const item = itens.get(p._recordId), opcoes = conservacoesDe(p);
      const guarda = opcoes.length ? opcoes.map(k => ROTULO[k]).join(' · ') : 'sem prazo cadastrado';
      const rotuloMais = `Mais uma etiqueta de ${p.name}`, rotuloMenos = `Uma etiqueta a menos de ${p.name}`;
      return `<article class="et-card${item ? ' et-card-on' : ''}" data-et-produto="${esc(p._recordId)}">
        <b>${esc(p.name)}</b><span class="et-card-meta">${esc(p.category || 'Sem categoria')} · ${esc(guarda)}</span>
        ${!opcoes.length ? '<span class="et-card-aviso">Cadastre o prazo em Produtos para etiquetar.</span>'
          : item ? `<div class="et-stepper"><button type="button" data-et-menos="${esc(p._recordId)}" aria-label="${esc(rotuloMenos)}">−</button><output aria-live="polite">${item.qtd}</output><button type="button" class="et-mais" data-et-mais="${esc(p._recordId)}" aria-label="${esc(rotuloMais)}">+</button></div>`
          : `<button type="button" class="et-adicionar" data-et-mais="${esc(p._recordId)}" aria-label="Adicionar ${esc(p.name)}">Adicionar</button>`}
      </article>`;
    }

    function linhaDaLista(p, item) {
      const opcoes = conservacoesDe(p), fuso = (getData().units || []).find(u => u.id === p._unitId)?.timeZone;
      const vence = validade(agora(fuso), p._regras[item.conservacao]);
      return `<li class="et-linha"><div class="et-linha-topo"><b>${esc(p.name)}</b><span class="et-qtd">× ${item.qtd}</span></div>
        ${opcoes.length > 1 ? `<label class="et-conservacao">Conservação<select data-et-conservacao="${esc(p._recordId)}">${opcoes.map(k => `<option value="${k}"${k === item.conservacao ? ' selected' : ''}>${ROTULO[k]}</option>`).join('')}</select></label>` : `<span class="et-linha-meta">${ROTULO[item.conservacao]}</span>`}
        <span class="et-linha-meta">Validade <b>${esc(dataBr(vence))}</b></span></li>`;
    }

    function render() {
      const lista = produtos(), cats = categoriasPresentes(lista);
      const porId = new Map(lista.map(p => [p._recordId, p]));
      // O produto pode ter saído do catálogo ou perdido a regra da conservação escolhida
      // (cadastro editado em outra aba): o item cai para a primeira conservação válida ou sai da lista.
      for (const [id, item] of [...itens.entries()]) {
        const p = porId.get(id), opcoes = p ? conservacoesDe(p) : [];
        if (!opcoes.length) itens.delete(id);
        else if (!opcoes.includes(item.conservacao)) item.conservacao = opcoes[0];
      }
      // Categoria que ficou sem produto volta para "Mais usados", em vez de uma grade vazia sem chip marcado.
      if (filtro !== 'mais' && filtro !== 'todas' && !cats.includes(filtro)) filtro = 'mais';
      const filtros = [['mais', 'Mais usados'], ['todas', 'Todas'], ...cats.map(c => [c, c])];
      const vis = visiveis(lista), n = total(), formatos = window.BopraEtiquetas?.regras?.FORMATOS || {};
      const cabecalho = `<header class="page-header"><div class="page-header-copy"><h1 tabindex="-1">Etiquetar</h1><p>Escolha o que foi produzido. A validade sai da regra de cada produto, e todas as etiquetas saem de uma vez.</p></div></header>`;
      if (!conta()) return `${cabecalho}<section class="card card-pad"><p class="empty-state"><b>Entre com a sua conta para etiquetar</b>Na demonstração não há produtos cadastrados para gerar lotes.</p></section>`;
      if (!lista.length) return `${cabecalho}<section class="card card-pad"><p class="empty-state"><b>Nenhum produto para etiquetar</b>Cadastre os produtos da unidade em Produtos, com a categoria e o prazo de cada conservação.</p></section>`;
      return `${cabecalho}<div class="et-layout">
        <section class="et-catalogo" aria-label="Produtos">
          <label class="et-busca"><span class="sr-only">Buscar produto</span><input type="search" data-et-busca placeholder="Buscar produto ou categoria" value="${esc(busca)}"></label>
          <div class="et-filtros" role="group" aria-label="Filtrar por categoria">${filtros.map(([v, r]) => `<button type="button" class="et-chip" data-et-filtro="${esc(v)}" aria-pressed="${v === filtro && !busca}">${esc(r)}</button>`).join('')}</div>
          <div class="et-grade">${vis.map(cartao).join('') || '<p class="empty-state"><b>Nada encontrado</b>Tente outro nome ou outra categoria.</p>'}</div>
        </section>
        <aside class="et-lista" aria-label="Lista de etiquetas">
          <h2>Lista de etiquetas</h2>
          ${n ? `<ul>${[...itens.entries()].map(([id, item]) => linhaDaLista(porId.get(id), item)).join('')}</ul>` : '<p class="et-vazia">Toque em Adicionar nos produtos para montar a lista.</p>'}
          <label class="et-formato">Formato<select data-et-formato>${Object.entries(formatos).map(([k, f]) => `<option value="${k}"${k === formato ? ' selected' : ''}>${esc(f.rotulo)}</option>`).join('')}</select></label>
          ${erro ? `<p class="et-erro" role="alert">${esc(erro)}</p>` : ''}
          <div class="et-acoes">
            <button type="button" class="button button-primary" data-et-gerar ${!n || ocupado ? 'disabled' : ''}>${ocupado ? 'Gerando…' : n ? `Gerar ${n === 1 ? '1 etiqueta' : `${n} etiquetas`} (PDF)` : 'Gerar etiquetas (PDF)'}</button>
            <button type="button" class="button button-secondary" data-et-imprimir ${!n || ocupado ? 'disabled' : ''}>Imprimir pelo navegador</button>
            ${n ? `<button type="button" class="inline-link" data-et-limpar>Limpar a lista</button><p class="et-nota">Registra ${itens.size === 1 ? '1 lote' : `${itens.size} lotes`} e ${n === 1 ? 'a etiqueta' : `as ${n} etiquetas`} no histórico.</p>` : ''}
          </div>
        </aside>
      </div>`;
    }

    function mudar(fn) { fn(); erro = ''; onChanged(); }
    function bind(root) {
      root.querySelectorAll('[data-et-mais]').forEach(b => b.addEventListener('click', () => mudar(() => {
        const p = produtos().find(x => x._recordId === b.dataset.etMais); if (!p) return;
        const atual = itens.get(p._recordId);
        itens.set(p._recordId, { qtd: Math.min(200, (atual?.qtd || 0) + 1), conservacao: atual?.conservacao || conservacoesDe(p)[0] });
      })));
      root.querySelectorAll('[data-et-menos]').forEach(b => b.addEventListener('click', () => mudar(() => {
        const atual = itens.get(b.dataset.etMenos); if (!atual) return;
        if (atual.qtd <= 1) itens.delete(b.dataset.etMenos); else atual.qtd -= 1;
      })));
      root.querySelectorAll('[data-et-filtro]').forEach(b => b.addEventListener('click', () => mudar(() => { filtro = b.dataset.etFiltro; busca = ''; })));
      root.querySelectorAll('[data-et-conservacao]').forEach(s => s.addEventListener('change', () => mudar(() => { const i = itens.get(s.dataset.etConservacao); if (i) i.conservacao = s.value; })));
      root.querySelector('[data-et-formato]')?.addEventListener('change', e => { formato = e.target.value; });
      const campo = root.querySelector('[data-et-busca]');
      campo?.addEventListener('input', () => {
        busca = campo.value; const pos = campo.selectionStart; onChanged();
        const novo = document.querySelector('[data-et-busca]'); if (novo) { novo.focus(); novo.setSelectionRange(pos, pos); }
      });
      root.querySelector('[data-et-limpar]')?.addEventListener('click', () => mudar(() => itens.clear()));
      root.querySelector('[data-et-gerar]')?.addEventListener('click', () => void emitir(false));
      root.querySelector('[data-et-imprimir]')?.addEventListener('click', () => void emitir(true));
    }

    /** Um lote por produto da lista, com a validade da regra e o código da faixa reservada. */
    async function criarLote(p, item, c) {
      const unidade = (getData().units || []).find(u => u.id === p._unitId);
      const inicio = agora(unidade?.timeZone), regra = p._regras[item.conservacao];
      const reservado = await api.allocateLotCode({ accountId: c.id, unidadeId: p._unitId, data: inicio.slice(0, 10) });
      const id = uuid(), mudanca = uuid();
      const corpo = { id, unidadeId: p._unitId, produtoId: p._recordId, nomeDoProduto: p.name, codigo: reservado.codigo, reservaId: reservado.reservaId,
        manipuladoEmIso: inicio, venceEmIso: validade(inicio, regra), conservacao: item.conservacao,
        regra: { quantidade: Number(regra.quantidade), unidade: String(regra.unidade).toUpperCase(), base: regra.base || 'MANIPULACAO', venceNoFimDoDia: Boolean(regra.venceNoFimDoDia),
          ...(regra.normaReferencia ? { normaReferencia: regra.normaReferencia } : {}) },
        regraSugerida: false, quantidade: item.qtd, unidadeDeMedida: 'UNIDADE', autorId: c.id, autorNome: c.name, criadoEmMillis: Date.now(), etiquetasImpressas: 0 };
      const r = await api.saveChange({ id: mudanca, entidade: 'lote', registroId: id, tipo: 'criacao', corpo: JSON.stringify(corpo), criadaEmMillis: Date.now(), versaoBase: 0 });
      if (!(Array.isArray(r?.aceitos) && r.aceitos.includes(mudanca))) throw new Error(`O lote de ${p.name} não foi aceito pelo servidor. Confira a regra de validade do produto.`);
      return id;
    }

    async function emitir(comoImpressao) {
      const c = conta(); if (!c || ocupado || !itens.size) return;
      const etiquetas = getEtiquetas(), modulo = window.BopraEtiquetas;
      const porId = new Map(produtos().map(p => [p._recordId, p]));
      const pedidos = [...itens.entries()].map(([id, item]) => ({ p: porId.get(id), item })).filter(x => x.p);
      ocupado = true; erro = ''; onChanged();
      const criados = [];
      try {
        for (const { p, item } of pedidos) criados.push({ produtoId: p._recordId, loteId: await criarLote(p, item, c), copias: item.qtd });
        await recarregar();
        const lotes = criados.map(x => ({ ...x, lote: (getData().lots || []).find(l => l._recordId === x.loteId) }));
        if (lotes.some(x => !x.lote)) throw new Error('Os lotes foram criados, mas a lista não atualizou. Reimprima as etiquetas em Validades e lotes.');
        const conteudos = lotes.map(x => ({ conteudo: modulo.regras.conteudo(etiquetas.dadosDoLote(x.lote), formato), copias: x.copias, urlDoQr: etiquetas.urlDoQr(x.lote) }));
        const rotuloDoFormato = modulo.regras.FORMATOS[formato].rotulo;
        if (comoImpressao) modulo.imprimirHtmlDeVarias(conteudos, formato);
        else {
          const bytes = await modulo.gerarPdfDeVarias(conteudos, formato, { titulo: 'Etiquetas' });
          const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
          const a = document.createElement('a'); a.href = url; a.download = `etiquetas-${agora().slice(0, 10)}.pdf`;
          document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10_000);
        }
        for (const x of lotes) await etiquetas.registrarEmissao(x.lote, { copias: x.copias, rotuloDoFormato });
        const n = criados.reduce((s, x) => s + x.copias, 0);
        itens.clear();
        await recarregar();
        toast(`${n === 1 ? '1 etiqueta' : `${n} etiquetas`} de ${criados.length === 1 ? '1 lote' : `${criados.length} lotes`} registradas.`);
      } catch (e) {
        erro = criados.length && !e.message?.startsWith('Os lotes')
          ? `${e.message || 'Falhou no meio.'} ${criados.length === 1 ? '1 lote já foi criado' : `${criados.length} lotes já foram criados`}; reimprima as etiquetas em Validades e lotes.`
          : e.message || 'Não foi possível gerar as etiquetas.';
        // O que já virou lote sai da lista: tentar de novo não pode duplicar o lote.
        if (criados.length) { for (const x of criados) itens.delete(x.produtoId); await recarregar().catch(() => {}); }
      } finally {
        ocupado = false; onChanged();
      }
    }

    return { render, bind };
  }

  window.BopraEtiquetar = Object.freeze({ create, CATEGORIAS, CONSERVACOES, validade });
})();
