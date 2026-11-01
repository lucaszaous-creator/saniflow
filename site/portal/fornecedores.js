// Fornecedores com documentos e validade (docs/plano-ondas-1-4.md, item 7).
// A gestão cadastra e edita; a equipe consulta os ativos (é com essa lista que
// a cozinha confere quem entregou). Documento vencido aparece primeiro.
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hojeIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const diasAte = iso => Math.round((Date.parse(iso + 'T12:00:00Z') - Date.parse(hojeIso() + 'T12:00:00Z')) / 86_400_000);
  const dataBr = iso => { const [a, m, d] = String(iso || '').split('-'); return d ? `${d}/${m}/${a}` : ''; };
  const cnpjBr = v => String(v || '').replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)));
  const AVISO_DIAS = 30;

  /** Situação de um documento: vencido, vence em breve, em dia ou sem validade. */
  function situacao(doc) {
    if (!doc.validade) return { ordem: 3, texto: 'Sem validade', tom: '' };
    const d = diasAte(doc.validade);
    if (d < 0) return { ordem: 0, texto: `Vencido em ${dataBr(doc.validade)}`, tom: 'status-danger' };
    if (d <= AVISO_DIAS) return { ordem: 1, texto: d === 0 ? 'Vence hoje' : `Vence em ${d} ${d === 1 ? 'dia' : 'dias'}`, tom: 'status-warn' };
    return { ordem: 2, texto: `Válido até ${dataBr(doc.validade)}`, tom: 'status-good' };
  }
  const piorDocumento = f => (f.documentos || []).map(situacao).sort((a, b) => a.ordem - b.ordem)[0] || null;

  function exemplo() {
    const daqui = n => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    return [
      { id: uuid(), nome: 'Laticínios Serra Azul', cnpj: '11222333000144', contato: '(11) 3000-2000 · pedidos@serraazul.example', categorias: ['Laticínios', 'Refrigerados'], documentos: [{ tipo: 'Licença sanitária', numero: 'LS-2231', validade: daqui(18) }, { tipo: 'Laudo de potabilidade da água', numero: '', validade: daqui(140) }], observacoes: '', ativo: true, versao: 1 },
      { id: uuid(), nome: 'Hortifruti Vale Verde', cnpj: '', contato: '(11) 98888-0000', categorias: ['Hortifruti'], documentos: [{ tipo: 'Alvará de funcionamento', numero: '8812', validade: daqui(-4) }], observacoes: '', ativo: true, versao: 1 },
      { id: uuid(), nome: 'Carnes Bom Corte', cnpj: '44555666000177', contato: 'vendas@bomcorte.example', categorias: ['Carnes', 'Congelados'], documentos: [{ tipo: 'Registro SIF', numero: 'SIF 1234', validade: null }], observacoes: '', ativo: true, versao: 1 },
    ];
  }

  function create({ api, dialog, getAccount, toast, onChanged }) {
    // CNPJ só existe para empresas no Brasil (api/src/paises.js).
    const temCnpj = () => { const r = getAccount()?.region; return !r || r.servicos?.includes('cnpj') === true; };
    let dono = null, lista = null, carregando = false, falha = '', busca = '', categoria = 'todas';
    const demo = () => !getAccount();
    const gestao = () => demo() || getAccount()?.canManageUnits === true;

    function reiniciarSeTrocouConta() {
      const atual = getAccount()?.id || 'demo';
      if (dono === atual) return;
      dono = atual; lista = null; falha = ''; carregando = false;
      if (demo()) lista = exemplo();
    }

    async function carregar(forcar = false) {
      reiniciarSeTrocouConta();
      if (demo() || carregando || (lista && !forcar)) return;
      carregando = true; const pedido = dono;
      try { const lido = gestao() ? (await api.loadManagement()).fornecedores : await api.loadSuppliers(); if (pedido === dono) { lista = lido; falha = ''; } }
      catch (error) { if (pedido === dono) falha = error.message || 'Não foi possível carregar os fornecedores.'; }
      finally { if (pedido === dono) { carregando = false; onChanged(); } }
    }

    function render() {
      reiniciarSeTrocouConta();
      if (!lista && !falha) void carregar();
      const cabecalho = `<header class="page-header"><div class="page-header-copy"><span class="eyebrow-page">SEGURANÇA ALIMENTAR</span><h1 tabindex="-1">Fornecedores</h1><p>Quem entrega para as unidades e se os documentos estão em dia.</p></div>${gestao() ? '<div class="page-header-actions"><button class="button button-primary" type="button" data-supplier-new>Novo fornecedor</button></div>' : ''}</header>`;
      if (falha) return `${cabecalho}<div class="callout" role="alert">${esc(falha)} <button class="button button-secondary button-small" type="button" data-supplier-retry>Tentar de novo</button></div>`;
      if (!lista) return `${cabecalho}<section class="card card-pad" aria-busy="true"><p>Carregando fornecedores…</p></section>`;
      const categorias = [...new Set(lista.flatMap(f => f.categorias || []))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
      const termo = busca.trim().toLowerCase();
      const visiveis = lista.filter(f => (categoria === 'todas' || (f.categorias || []).includes(categoria))
        && (!termo || [f.nome, f.cnpj, f.contato, ...(f.categorias || [])].join(' ').toLowerCase().includes(termo)))
        .sort((a, b) => Number(b.ativo) - Number(a.ativo) || (piorDocumento(a)?.ordem ?? 4) - (piorDocumento(b)?.ordem ?? 4) || a.nome.localeCompare(b.nome, 'pt-BR'));
      const docs = lista.filter(f => f.ativo).flatMap(f => f.documentos || []).map(situacao);
      const vencidos = docs.filter(s => s.ordem === 0).length, proximos = docs.filter(s => s.ordem === 1).length;
      const resumo = `<p class="client-summary"><span><b>${lista.filter(f => f.ativo).length}</b> fornecedores ativos</span><span class="${vencidos ? 'is-danger' : ''}"><b>${vencidos}</b> ${vencidos === 1 ? 'documento vencido' : 'documentos vencidos'}</span><span><b>${proximos}</b> ${proximos === 1 ? 'vence' : 'vencem'} em até ${AVISO_DIAS} dias</span></p>`;
      const filtros = `<div class="toolbar"><label class="field-label">Buscar<input type="search" data-supplier-search value="${esc(busca)}" placeholder="Nome, CNPJ ou categoria"></label>
        <label class="field-label">Categoria<select data-supplier-category><option value="todas">Todas</option>${categorias.map(c => `<option ${c === categoria ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label></div>`;
      const cartoes = visiveis.map(f => {
        const docsHtml = (f.documentos || []).length
          ? `<ul class="supplier-docs">${f.documentos.map(d => { const s = situacao(d); return `<li><span>${esc(d.tipo)}${d.numero ? ` · ${esc(d.numero)}` : ''}</span><span class="status-pill ${s.tom}">${esc(s.texto)}</span></li>`; }).join('')}</ul>`
          : '<p class="field-hint">Nenhum documento cadastrado.</p>';
        return `<article class="record-card supplier-card${f.ativo ? '' : ' is-muted'}"><div class="record-card-head"><h2>${esc(f.nome)}</h2>${f.ativo ? '' : '<span class="status-pill">Inativo</span>'}</div>
          <p>${[f.cnpj ? `CNPJ ${cnpjBr(f.cnpj)}` : '', f.contato].filter(Boolean).map(esc).join(' · ') || 'Sem contato cadastrado'}</p>
          ${(f.categorias || []).length ? `<p class="supplier-cats">${f.categorias.map(esc).join(' · ')}</p>` : ''}
          ${docsHtml}
          ${gestao() ? `<div class="record-card-foot"><span></span><button class="inline-link" type="button" data-supplier-edit="${esc(f.id)}">Editar →</button></div>` : ''}</article>`;
      }).join('');
      const vazio = lista.length
        ? '<div class="empty-state"><b>Nenhum fornecedor com esse filtro</b>Limpe a busca ou escolha outra categoria.</div>'
        : `<div class="empty-state"><b>Nenhum fornecedor cadastrado</b>${gestao() ? 'Cadastre quem entrega para as unidades e os documentos com validade (licença sanitária, laudos, SIF). O Bopra avisa quando um vencer.' : 'A gestão da consultoria ainda não cadastrou fornecedores.'}</div>`;
      return `${cabecalho}${resumo}${filtros}<div class="record-grid supplier-grid">${cartoes || vazio}</div>${demo() ? '<p class="field-hint">Na prévia os fornecedores são de exemplo.</p>' : ''}`;
    }

    function linhaDeDocumento(d = {}) {
      return `<div class="supplier-doc-row" data-doc-row><label class="field-label">Documento<input name="docTipo" value="${esc(d.tipo || '')}" maxlength="60" placeholder="Ex.: Licença sanitária"></label>
        <label class="field-label">Número<input name="docNumero" value="${esc(d.numero || '')}" maxlength="60"></label>
        <label class="field-label">Validade<input name="docValidade" type="date" value="${esc(d.validade || '')}"></label>
        <button type="button" class="button button-secondary button-small" data-doc-remove aria-label="Remover documento">Remover</button></div>`;
    }

    function editar(fornecedor) {
      const f = fornecedor || { id: uuid(), versao: 0, ativo: true, categorias: [], documentos: [] };
      if (dialog.open) dialog.close();
      dialog.classList.add('client-dialog'); dialog.addEventListener('close', () => dialog.classList.remove('client-dialog'), { once: true });
      dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${fornecedor ? 'Editar fornecedor' : 'Novo fornecedor'}</h2><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Fechar">×</button></div>
        <form class="dialog-form" data-supplier-form novalidate>
          <label class="field-label">Nome<input name="nome" value="${esc(f.nome || '')}" required minlength="2" maxlength="160"></label>
          <div class="grid-two">${temCnpj() ? `<label class="field-label">CNPJ (opcional)<input name="cnpj" value="${esc(cnpjBr(f.cnpj || ''))}" maxlength="18" inputmode="numeric"></label>` : ''}
          <label class="field-label">Contato<input name="contato" value="${esc(f.contato || '')}" maxlength="160" placeholder="Telefone, e-mail ou representante"></label></div>
          <label class="field-label">Categorias<input name="categorias" value="${esc((f.categorias || []).join(', '))}" maxlength="400" aria-describedby="dica-categorias"></label>
          <p class="field-hint" id="dica-categorias">Separe por vírgula, como: Laticínios, Refrigerados.</p>
          <fieldset class="client-units"><legend>Documentos</legend><div data-doc-list>${(f.documentos || []).map(linhaDeDocumento).join('')}</div>
            <button type="button" class="button button-secondary button-small" data-doc-add>Adicionar documento</button>
            <p class="field-hint">Deixe a validade vazia para documento sem vencimento. A lista avisa ${AVISO_DIAS} dias antes de vencer.</p></fieldset>
          <label class="field-label">Observações internas<textarea name="observacoes" maxlength="1000" rows="3">${esc(f.observacoes || '')}</textarea></label>
          ${fornecedor ? `<label class="client-unit"><input type="checkbox" name="ativo" ${f.ativo ? 'checked' : ''}> Fornecedor ativo</label>` : ''}
          <p class="field-error" role="alert" tabindex="-1" data-supplier-error hidden></p>
          <div class="dialog-actions">${fornecedor ? '<button type="button" class="button button-danger client-delete" data-supplier-delete>Excluir</button>' : ''}<button type="button" class="button button-secondary" data-action="close-dialog">Cancelar</button><button type="submit" class="button button-primary">Salvar</button></div>
        </form>`;
      const form = dialog.querySelector('[data-supplier-form]'), erro = dialog.querySelector('[data-supplier-error]');
      const lista_ = dialog.querySelector('[data-doc-list]');
      dialog.querySelector('[data-doc-add]').addEventListener('click', () => { lista_.insertAdjacentHTML('beforeend', linhaDeDocumento()); lista_.lastElementChild.querySelector('input').focus(); });
      lista_.addEventListener('click', e => { if (e.target.closest('[data-doc-remove]')) e.target.closest('[data-doc-row]').remove(); });
      const mostrar = m => { erro.textContent = m; erro.hidden = false; erro.focus(); };
      form.addEventListener('submit', async event => {
        event.preventDefault(); erro.hidden = true;
        const nome = form.elements.nome.value.trim();
        if (nome.length < 2) return mostrar('Informe o nome do fornecedor (2 a 160 caracteres).');
        const cnpj = form.elements.cnpj ? form.elements.cnpj.value.replace(/\D/g, '') : '';
        if (cnpj && cnpj.length !== 14) return mostrar('O CNPJ tem 14 dígitos.');
        const categorias = [...new Set(form.elements.categorias.value.split(',').map(s => s.trim()).filter(Boolean))];
        if (categorias.length > 10) return mostrar('Use até 10 categorias.');
        const documentos = [...lista_.querySelectorAll('[data-doc-row]')].map(r => ({ tipo: r.querySelector('[name=docTipo]').value.trim(), numero: r.querySelector('[name=docNumero]').value.trim(), validade: r.querySelector('[name=docValidade]').value || null }))
          .filter(d => d.tipo || d.numero || d.validade);
        if (documentos.some(d => d.tipo.length < 2)) return mostrar('Cada documento precisa do nome (ex.: Licença sanitária).');
        const dados = { nome, cnpj, contato: form.elements.contato.value, categorias, documentos, observacoes: form.elements.observacoes.value, ativo: fornecedor ? form.elements.ativo.checked : true };
        const botao = form.querySelector('[type=submit]'); botao.disabled = true;
        try {
          if (demo()) { const novo = { ...f, ...dados, versao: f.versao + 1 }; const i = lista.findIndex(x => x.id === f.id); if (i >= 0) lista[i] = novo; else lista.push(novo); }
          else { await api.saveManagement('fornecedores', f.id, f.versao, dados); await carregar(true); }
          dialog.close(); toast(fornecedor ? 'Fornecedor atualizado.' : 'Fornecedor cadastrado.'); onChanged();
        } catch (error) { mostrar(error.message || 'Não foi possível salvar.'); }
        finally { botao.disabled = false; }
      });
      dialog.querySelector('[data-supplier-delete]')?.addEventListener('click', async () => {
        if (!window.confirm(`Excluir ${f.nome}? Para manter o histórico, prefira marcar como inativo.`)) return;
        try {
          if (demo()) lista = lista.filter(x => x.id !== f.id); else { await api.deleteManagement('fornecedor', f.id, f.versao); await carregar(true); }
          dialog.close(); toast('Fornecedor excluído.'); onChanged();
        } catch (error) { mostrar(error.message); }
      });
      dialog.showModal(); form.elements.nome.focus();
    }

    function bind(root) {
      root.querySelector('[data-supplier-retry]')?.addEventListener('click', () => { falha = ''; lista = null; onChanged(); });
      root.querySelector('[data-supplier-new]')?.addEventListener('click', () => lista && editar(null));
      root.querySelectorAll('[data-supplier-edit]').forEach(b => b.addEventListener('click', () => editar(lista.find(f => f.id === b.dataset.supplierEdit))));
      const campoBusca = root.querySelector('[data-supplier-search]');
      campoBusca?.addEventListener('input', () => { busca = campoBusca.value; const pos = campoBusca.selectionStart; onChanged(); const novo = document.querySelector('[data-supplier-search]'); if (novo) { novo.focus(); novo.setSelectionRange(pos, pos); } });
      root.querySelector('[data-supplier-category]')?.addEventListener('change', e => { categoria = e.target.value; onChanged(); });
    }

    return { render, bind, situacao };
  }

  Object.defineProperty(window, 'BopraFornecedores', { value: Object.freeze({ create }), writable: false, configurable: false });
})();
