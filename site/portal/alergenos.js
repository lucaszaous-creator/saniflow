// Alérgenos para o salão (docs/varredura-concorrentes-2026-10-28.md, G11).
//
// Matriz preparação × grupos de alérgenos da RDC 727/2022, com a linha do
// glúten, montada das fichas técnicas vigentes e dos insumos da unidade (os
// mesmos dados da rotulagem e da etiqueta). Filtro "sem glúten", "sem
// leite"…, PDF e impressão com a identidade da consultoria, e a página pública
// por QR: a gestão cria e revoga um link por unidade; o endereço completo só
// aparece quando é gerado (o servidor guarda só o hash do segredo).
//
// A regra repete core/.../alergenos/MatrizDeAlergenos.kt e api/src/alergenos.js;
// os casos de core/src/test/resources/alergenos-casos.json conferem os três.
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const comparar = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

  // ---- Regra (igual a MatrizDeAlergenos no núcleo) ----
  const GLUTEN = 'GLUTEN';
  const ALERGENICOS = [
    ['TRIGO', 'trigo', true], ['CENTEIO', 'centeio', true], ['CEVADA', 'cevada', true], ['AVEIA', 'aveia', true], ['TRITICALE', 'triticale', true],
    ['CRUSTACEOS', 'crustáceos'], ['OVOS', 'ovos'], ['PEIXES', 'peixes'], ['AMENDOIM', 'amendoim'], ['SOJA', 'soja'], ['LEITE', 'leite'],
    ['AMENDOA', 'amêndoa'], ['AVELA', 'avelã'], ['CASTANHA_DE_CAJU', 'castanha-de-caju'], ['CASTANHA_DO_BRASIL', 'castanha-do-brasil'],
    ['MACADAMIA', 'macadâmia'], ['NOZES', 'nozes'], ['PECA', 'pecã'], ['PISTACHE', 'pistache'], ['PINOLI', 'pinoli'], ['CASTANHAS', 'castanhas'],
    ['LATEX_NATURAL', 'látex natural'],
  ];
  const primeiraMaiuscula = t => t.charAt(0).toUpperCase() + t.slice(1);
  const GRUPOS = Object.freeze([{ codigo: GLUTEN, rotulo: 'Glúten' }, ...ALERGENICOS.map(([codigo, rotulo]) => ({ codigo, rotulo: primeiraMaiuscula(rotulo) }))]);
  const conhecidos = new Map(ALERGENICOS.map(([codigo, , gluten]) => [codigo, gluten === true]));
  const normalizar = codigo => String(codigo ?? '').trim().toUpperCase();
  const chave = nome => String(nome ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().trim().replace(/\s+/g, ' ');

  function marca(linha, grupo) {
    if (linha.contem.includes(grupo)) return 'CONTEM';
    if (linha.podeConter.includes(grupo)) return 'PODE_CONTER';
    return 'NADA';
  }
  function montar(fichas = [], insumos = []) {
    const porId = new Map(insumos.map(i => [String(i.id), i]));
    const substituidas = new Set(fichas.map(f => f.substituiVersao).filter(s => typeof s === 'string' && s.trim()));
    const vigentes = fichas.filter(f => !substituidas.has(f.id) && f.arquivada !== true);
    const extras = new Set();
    const codigos = lista => (Array.isArray(lista) ? lista : []).map(normalizar).filter(c => c && c !== GLUTEN);
    const brutas = vigentes.map(f => {
      const ids = Array.isArray(f.insumoIds) ? f.insumoIds : [];
      const usados = ids.map(id => (typeof id === 'string' && id.trim() ? porId.get(id) : null)).filter(Boolean);
      const incompleta = ids.length === 0 || usados.length < ids.length;
      const contem = new Set(usados.flatMap(i => codigos(i.alergenicos)));
      const pode = new Set(usados.flatMap(i => codigos(i.podeConter)).filter(c => !contem.has(c)));
      for (const c of [...contem, ...pode]) if (!conhecidos.has(c)) extras.add(c);
      return { f, contem, pode, incompleta };
    });
    const grupos = [...GRUPOS, ...[...extras].sort(comparar).map(c => ({ codigo: c, rotulo: primeiraMaiuscula(c.toLowerCase()) }))];
    const ordem = new Map(grupos.map((g, i) => [g.codigo, i]));
    const ordenar = lista => [...lista].sort((a, b) => ordem.get(a) - ordem.get(b));
    const linhas = brutas.map(({ f, contem, pode, incompleta }) => {
      const glutenContem = [...contem].some(c => conhecidos.get(c) === true);
      const glutenPode = !glutenContem && [...pode].some(c => conhecidos.get(c) === true);
      return {
        nome: String(f.nome ?? '').trim().replace(/\s+/g, ' '),
        versao: Number(f.versao) || 1,
        contem: ordenar([...contem, ...(glutenContem ? [GLUTEN] : [])]),
        podeConter: ordenar([...pode, ...(glutenPode ? [GLUTEN] : [])]),
        incompleta,
      };
    }).sort((a, b) => comparar(chave(a.nome), chave(b.nome)) || a.versao - b.versao);
    const gruposComOcorrencia = grupos.map(g => g.codigo).filter(g => linhas.some(l => marca(l, g) !== 'NADA'));
    return { grupos, linhas, gruposComOcorrencia };
  }
  const sem = (matriz, grupos = []) => matriz.linhas.filter(l => !l.incompleta && grupos.every(g => marca(l, g) === 'NADA'));

  // ---- Textos ----
  const AVISO = 'Informação conforme fichas técnicas cadastradas; em caso de alergia grave, confirme com a equipe.';
  const SEMPRE_NO_FILTRO = ['GLUTEN', 'LEITE', 'OVOS', 'SOJA', 'AMENDOIM', 'PEIXES', 'CRUSTACEOS', 'CASTANHAS'];
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
  const juntarE = l => (l.length <= 1 ? l.join('') : `${l.slice(0, -1).join(', ')} e ${l[l.length - 1]}`);
  const dataHoraBr = ms => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(ms)).replace(',', ' às');
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)));

  // ---- Prévia ----
  const EXEMPLO = {
    unidade: { id: 'exemplo-alergenos', name: 'Cozinha Central (prévia)' },
    insumos: [
      { id: 'farinha', alergenicos: ['TRIGO'], podeConter: ['SOJA'] }, { id: 'leite', alergenicos: ['LEITE'], podeConter: [] },
      { id: 'ovo', alergenicos: ['OVOS'], podeConter: [] }, { id: 'tomate', alergenicos: [], podeConter: [] },
      { id: 'arroz', alergenicos: [], podeConter: [] }, { id: 'granola', alergenicos: ['CASTANHA_DE_CAJU'], podeConter: ['AVEIA', 'AMENDOIM'] },
    ],
    fichas: [
      { id: 'f1', nome: 'Molho bechamel', insumoIds: ['leite', 'farinha'] }, { id: 'f2', nome: 'Arroz branco', insumoIds: ['arroz'] },
      { id: 'f3', nome: 'Molho de tomate', insumoIds: ['tomate'] }, { id: 'f4', nome: 'Panqueca', insumoIds: ['farinha', 'leite', 'ovo'] },
      { id: 'f5', nome: 'Iogurte com granola', insumoIds: ['leite', 'granola'] },
    ],
  };

  function create({ api, dialog, getAccount, getData, getUnits, getActiveUnitId, organizacao, paraRelatorio, toast, onChanged }) {
    const demo = () => !getAccount();
    const gestao = () => !demo() && getAccount()?.canManageUnits === true;
    let dono = null, unidadeId = '', filtro = new Set(), links = null, carregandoLinks = false, falhaLinks = '', gravando = false;
    const criados = new Map(); // unidadeId → { url, link }: o endereço só existe nesta sessão do navegador.

    function reiniciarSeTrocouConta() {
      const atual = getAccount()?.id || 'demo';
      if (dono === atual) return;
      dono = atual; unidadeId = ''; filtro = new Set(); links = null; falhaLinks = ''; criados.clear();
    }
    function unidades() { return demo() ? [EXEMPLO.unidade] : (getUnits() || []).filter(u => u.id); }
    function unidadeAtual() {
      const lista = unidades();
      if (!lista.some(u => u.id === unidadeId)) {
        const ativa = getActiveUnitId?.();
        unidadeId = (lista.find(u => u.id === ativa) || lista[0])?.id || '';
      }
      return lista.find(u => u.id === unidadeId) || null;
    }

    /** Fichas e insumos da unidade no formato da regra, a partir do snapshot. */
    function registros(uid) {
      if (demo()) return { fichas: EXEMPLO.fichas, insumos: EXEMPLO.insumos };
      const data = getData();
      const insumos = (data.insumos || []).filter(i => (i._unitId || i.unitId) === uid)
        .map(i => ({ id: i._recordId || i.id, alergenicos: i.allergens || [], podeConter: i.mayContain || [] }));
      const fichas = (data.fichas || []).filter(f => (f._unitId || f.unitId) === uid)
        .map(f => ({ id: f.id, nome: f.name, versao: Number(f.recipeVersion) || 1, substituiVersao: f.replaces || null, arquivada: f.archived === true,
          insumoIds: (f.ingredients || []).map(x => (x.insumoId ? String(x.insumoId) : null)) }));
      return { fichas, insumos };
    }

    async function carregarLinks(forcar = false) {
      if (!gestao() || carregandoLinks || (links && !forcar)) return;
      carregandoLinks = true; const pedido = dono;
      try { const lido = await api.loadAllergenLinks(); if (pedido === dono) { links = lido || []; falhaLinks = ''; } }
      catch (error) { if (pedido === dono) falhaLinks = error.message || 'Não foi possível carregar os links públicos.'; }
      finally { if (pedido === dono) { carregandoLinks = false; onChanged(); } }
    }

    const rotulos = (matriz, codigos) => codigos.map(c => matriz.grupos.find(g => g.codigo === c)?.rotulo || c);
    function celula(l, g) {
      const m = marca(l, g);
      if (m === 'CONTEM') return '<td class="allergen-cell"><span class="allergen-mark is-contains">Contém</span></td>';
      if (m === 'PODE_CONTER') return '<td class="allergen-cell"><span class="allergen-mark is-may">Pode conter</span></td>';
      return '<td class="allergen-cell"><span class="allergen-none" aria-label="Não declarado">—</span></td>';
    }

    function blocoPublico(unidade) {
      if (demo()) return `<section class="card card-pad allergen-public" aria-labelledby="allergen-public-title"><h2 id="allergen-public-title">Página pública por QR</h2>
        <p>Com a conta, a gestão gera um QR por unidade para o salão consultar esta matriz no celular, sem login. Na prévia nada é publicado.</p></section>`;
      if (!gestao()) return '';
      if (!links && !falhaLinks) void carregarLinks();
      const ativo = (links || []).find(l => l.unidadeId === unidade.id);
      const criado = criados.get(unidade.id);
      const corpo = falhaLinks ? `<div class="callout" role="alert">${esc(falhaLinks)} <button class="button button-secondary button-small" type="button" data-allergen-retry>Tentar de novo</button></div>`
        : !links ? '<p aria-busy="true">Carregando…</p>'
        : criado && ativo && criado.link.id === ativo.id ? `<div class="allergen-qr-grid"><div class="allergen-qr" data-allergen-qr>${window.BopraQr ? window.BopraQr.svg(criado.url, { rotulo: `QR da página de alérgenos de ${ativo.nomePublico}` }) : ''}</div>
            <div><p class="allergen-public-ok" role="status">Link criado para <b>${esc(ativo.nomePublico)}</b>.</p>
            <label class="field-label">Endereço da página<input type="text" readonly value="${esc(criado.url)}" data-allergen-url></label>
            <p class="field-hint">Guarde ou imprima agora: por segurança, o Bopra não mostra este endereço de novo. Se perder, gere outro; o anterior deixa de funcionar.</p>
            <div class="dialog-actions allergen-actions"><button class="button button-primary button-small" type="button" data-allergen-poster>Imprimir cartaz</button><button class="button button-secondary button-small" type="button" data-allergen-copy>Copiar link</button><button class="button button-secondary button-small" type="button" data-allergen-svg>Baixar QR (SVG)</button><a class="button button-secondary button-small" href="${esc(criado.url)}" target="_blank" rel="noopener noreferrer">Abrir página pública</a></div></div></div>`
        : ativo ? `<p>Link ativo para <b>${esc(ativo.nomePublico)}</b> desde ${esc(dataHoraBr(ativo.criadoEmMillis))}${ativo.criadoPorNome ? `, criado por ${esc(ativo.criadoPorNome)}` : ''}.</p>
            <p class="field-hint">O endereço completo só aparece quando é gerado. Para um cartaz novo, gere outro link: o QR anterior deixa de funcionar.</p>`
        : `<p>Nenhum link público para esta unidade. O salão consulta a matriz pelo QR, sem login; só aparecem nomes de preparação e alérgenos.</p>`;
      const acoes = links ? `<div class="allergen-public-form">${ativo ? '' : `<label class="field-label">Nome no cartaz<input type="text" maxlength="120" data-allergen-name value="${esc(unidade.name || '')}" placeholder="${esc(unidade.name || '')}"></label>`}
          <div class="dialog-actions allergen-actions"><button class="button ${ativo ? 'button-secondary' : 'button-primary'} button-small" type="button" data-allergen-create ${gravando ? 'disabled' : ''}>${ativo ? 'Gerar novo link' : 'Criar link público'}</button>${ativo ? `<button class="button button-secondary button-small" type="button" data-allergen-revoke="${esc(ativo.id)}" ${gravando ? 'disabled' : ''}>Revogar link</button>` : ''}</div></div>` : '';
      return `<section class="card card-pad allergen-public" aria-labelledby="allergen-public-title"><h2 id="allergen-public-title">Página pública por QR</h2>${corpo}${acoes}</section>`;
    }

    function render() {
      reiniciarSeTrocouConta();
      // O endereço público só fica na tela logo depois de criado: quem sai da área
      // (a tela atual não é a de alérgenos) volta sem ele.
      if (typeof document !== 'undefined' && !document.querySelector('.allergen-toolbar')) criados.clear();
      const unidade = unidadeAtual();
      const cabecalho = `<header class="page-header"><div class="page-header-copy"><span class="eyebrow-page">SEGURANÇA ALIMENTAR · SALÃO</span><h1 tabindex="-1">Alérgenos</h1><p>Matriz das preparações vigentes por grupo de alérgenos (RDC 727/2022), montada das fichas técnicas e dos insumos. Imprima para o salão ou publique a consulta por QR.</p></div>
        <div class="page-header-actions"><button class="button button-secondary button-small" type="button" data-allergen-report="print" ${unidade ? '' : 'disabled'}>Imprimir</button><button class="button button-primary button-small" type="button" data-allergen-report="pdf" ${unidade ? '' : 'disabled'}>Matriz (PDF)</button></div></header>`;
      if (!unidade) return `${cabecalho}<div class="empty-state"><b>Nenhuma unidade disponível</b>A matriz é montada por unidade. Cadastre ou libere uma unidade para ver os alérgenos.</div>`;
      const { fichas, insumos } = registros(unidade.id);
      const matriz = montar(fichas, insumos);
      const ativos = [...filtro];
      const visiveis = ativos.length ? sem(matriz, ativos) : matriz.linhas;
      const colunas = matriz.gruposComOcorrencia;
      const opcoesFiltro = matriz.grupos.filter(g => SEMPRE_NO_FILTRO.includes(g.codigo) || colunas.includes(g.codigo));
      const incompletas = matriz.linhas.filter(l => l.incompleta).length;
      const seletor = unidades().length > 1 ? `<label class="field-label">Unidade<select data-allergen-unit>${unidades().map(u => `<option value="${esc(u.id)}" ${u.id === unidade.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>` : `<p class="allergen-unit"><b>${esc(unidade.name)}</b></p>`;
      const filtros = `<fieldset class="allergen-filters"><legend>Mostrar só preparações sem</legend>${opcoesFiltro.map(g => `<button type="button" class="allergen-chip" data-allergen-filter="${esc(g.codigo)}" aria-pressed="${filtro.has(g.codigo)}">${esc(g.rotulo.toLowerCase())}</button>`).join('')}${ativos.length ? '<button type="button" class="inline-link" data-allergen-clear>Limpar filtro</button>' : ''}</fieldset>`;
      const resumo = `<p class="allergen-summary" role="status">${matriz.linhas.length ? (ativos.length
        ? `${plural(visiveis.length, 'preparação', 'preparações')} sem ${esc(juntarE(rotulos(matriz, ativos).map(r => r.toLowerCase())))}, de ${matriz.linhas.length}.`
        : `${plural(matriz.linhas.length, 'preparação vigente', 'preparações vigentes')}${incompletas ? `; ${plural(incompletas, 'ficha incompleta', 'fichas incompletas')} (fica fora dos filtros)` : ''}.`) : 'Nenhuma ficha técnica vigente nesta unidade.'}</p>`;
      let corpo;
      if (!matriz.linhas.length) corpo = '<div class="empty-state"><b>Sem fichas técnicas</b>Cadastre as fichas com os insumos em Fichas técnicas; os alérgenos vêm do cadastro de cada insumo.</div>';
      else if (!visiveis.length) corpo = '<div class="empty-state"><b>Nenhuma preparação atende ao filtro</b>Ficha incompleta não entra no filtro, porque não dá para afirmar a ausência.</div>';
      else {
        const tabela = `<div class="table-wrap allergen-table-wrap"><table class="allergen-table"><caption class="allergen-sr">Matriz de alérgenos de ${esc(unidade.name)}</caption><thead><tr><th scope="col">PREPARAÇÃO</th>${colunas.map(c => `<th scope="col">${esc(rotulos(matriz, [c])[0].toUpperCase())}</th>`).join('')}</tr></thead>
          <tbody>${visiveis.map(l => `<tr data-allergen-row="${esc(l.nome)}"><th scope="row">${esc(l.nome)}${l.incompleta ? ' <span class="status-pill status-warn">Ficha incompleta</span>' : ''}${!l.contem.length && !l.podeConter.length && !l.incompleta ? '<small>Nenhum alérgeno declarado</small>' : ''}</th>${colunas.map(c => celula(l, c)).join('')}</tr>`).join('')}</tbody></table></div>`;
        const cartoes = `<ul class="allergen-cards">${visiveis.map(l => `<li class="allergen-card" data-allergen-card="${esc(l.nome)}"><h3>${esc(l.nome)}</h3>${l.incompleta ? '<p><span class="status-pill status-warn">Ficha incompleta</span></p>' : ''}
          ${l.contem.length ? `<p><b>Contém:</b> ${esc(rotulos(matriz, l.contem).join(', '))}</p>` : ''}${l.podeConter.length ? `<p><b>Pode conter:</b> ${esc(rotulos(matriz, l.podeConter).join(', '))}</p>` : ''}
          ${!l.contem.length && !l.podeConter.length ? `<p class="muted">${l.incompleta ? 'Há ingrediente sem insumo cadastrado: confirme antes de servir.' : 'Nenhum alérgeno declarado nos insumos.'}</p>` : ''}</li>`).join('')}</ul>`;
        corpo = `${colunas.length ? '' : '<p class="callout">Nenhum insumo destas fichas declara alérgeno. Confira o cadastro dos insumos se esperava ver algum.</p>'}${tabela}${cartoes}`;
      }
      return `${cabecalho}<section class="card card-pad allergen-toolbar">${seletor}${filtros}${resumo}</section>
        <section class="card allergen-matrix" aria-label="Matriz de alérgenos">${corpo}<p class="card-pad allergen-note">${esc(AVISO)} Ficha incompleta tem ingrediente sem insumo cadastrado.</p></section>
        ${blocoPublico(unidade)}`;
    }

    function bind(root) {
      root.querySelector('[data-allergen-unit]')?.addEventListener('change', e => { unidadeId = e.target.value; criados.clear(); onChanged(); });
      root.querySelectorAll('[data-allergen-filter]').forEach(b => b.addEventListener('click', () => {
        const g = b.dataset.allergenFilter; if (filtro.has(g)) filtro.delete(g); else filtro.add(g); onChanged();
        document.querySelector(`[data-allergen-filter="${g}"]`)?.focus();
      }));
      root.querySelector('[data-allergen-clear]')?.addEventListener('click', () => { filtro = new Set(); onChanged(); });
      root.querySelectorAll('[data-allergen-report]').forEach(b => b.addEventListener('click', () => void relatorio(b.dataset.allergenReport)));
      root.querySelector('[data-allergen-retry]')?.addEventListener('click', () => { falhaLinks = ''; void carregarLinks(true); onChanged(); });
      root.querySelector('[data-allergen-create]')?.addEventListener('click', confirmarCriacao);
      root.querySelector('[data-allergen-revoke]')?.addEventListener('click', e => confirmarRevogacao(e.currentTarget.dataset.allergenRevoke));
      root.querySelector('[data-allergen-copy]')?.addEventListener('click', copiar);
      root.querySelector('[data-allergen-svg]')?.addEventListener('click', baixarSvg);
      root.querySelector('[data-allergen-poster]')?.addEventListener('click', cartaz);
    }

    function abrirDialogo(titulo, texto, botao, aoConfirmar) {
      if (dialog.open) dialog.close();
      dialog.innerHTML = `<div class="dialog-head"><div><span>ALÉRGENOS</span><h2 id="dialog-title">${esc(titulo)}</h2></div><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Fechar">×</button></div>
        <div class="dialog-form"><p>${esc(texto)}</p><div class="dialog-actions"><button class="button button-secondary" type="button" data-action="close-dialog">Cancelar</button><button class="button button-primary" type="button" data-allergen-confirm>${esc(botao)}</button></div></div>`;
      dialog.querySelector('[data-allergen-confirm]').addEventListener('click', () => { dialog.close(); void aoConfirmar(); });
      dialog.showModal(); dialog.querySelector('[data-allergen-confirm]').focus();
    }

    function confirmarCriacao() {
      const unidade = unidadeAtual(); if (!unidade || gravando) return;
      const ativo = (links || []).find(l => l.unidadeId === unidade.id);
      const nome = document.querySelector('[data-allergen-name]')?.value.trim() || '';
      if (ativo) abrirDialogo('Gerar novo link?', `O QR atual de ${ativo.nomePublico} deixa de funcionar na hora. Imprima o cartaz novo em seguida.`, 'Gerar novo link', () => criar(unidade, ativo.nomePublico));
      else void criar(unidade, nome);
    }
    async function criar(unidade, nome) {
      gravando = true; onChanged();
      try {
        const r = await api.createAllergenLink(uuid(), unidade.id, nome && nome !== unidade.name ? nome : '');
        criados.set(unidade.id, { url: `${location.origin}/alergenos/#t=${r.token}`, link: r.link });
        links = [r.link, ...(links || []).filter(l => l.unidadeId !== unidade.id)];
        toast('Link público criado. Guarde ou imprima o QR agora.');
      } catch (error) { toast(error.message || 'Não foi possível criar o link.', 'error'); }
      finally { gravando = false; onChanged(); document.querySelector('[data-allergen-qr]')?.scrollIntoView?.({ block: 'nearest' }); }
    }
    function confirmarRevogacao(id) {
      const link = (links || []).find(l => l.id === id); if (!link) return;
      abrirDialogo('Revogar o link público?', `Quem abrir o QR de ${link.nomePublico} vai ver que a página não está disponível. Dá para gerar outro depois.`, 'Revogar link', async () => {
        gravando = true; onChanged();
        try { await api.revokeAllergenLink(id); links = (links || []).filter(l => l.id !== id); criados.delete(link.unidadeId); toast('Link revogado. O QR deixou de funcionar.'); }
        catch (error) { toast(error.message || 'Não foi possível revogar o link.', 'error'); await carregarLinks(true); }
        finally { gravando = false; onChanged(); }
      });
    }
    async function copiar() {
      const url = criados.get(unidadeId)?.url; if (!url) return;
      try { await navigator.clipboard.writeText(url); toast('Link copiado.'); }
      catch { document.querySelector('[data-allergen-url]')?.select(); toast('Selecione o endereço e copie com Ctrl+C.'); }
    }
    function baixarSvg() {
      const c = criados.get(unidadeId); if (!c || !window.BopraQr) return;
      const blob = new Blob([window.BopraQr.svg(c.url, { rotulo: `Alérgenos · ${c.link.nomePublico}` })], { type: 'image/svg+xml' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'bopra-alergenos-qr.svg';
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    }
    function cartaz() {
      const c = criados.get(unidadeId); if (!c || !window.BopraQr) return;
      const w = window.open('', '_blank');
      if (!w) { toast('O navegador bloqueou a janela de impressão. Permita pop-ups para este endereço.', 'error'); return; }
      w.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Alérgenos · ${esc(c.link.nomePublico)}</title><style>
        body{font-family:system-ui,Arial,sans-serif;text-align:center;margin:48px 32px;color:#0b1324}h1{font-size:30px;margin:0 0 6px}p{font-size:16px;margin:6px 0}
        .qr{width:300px;height:300px;margin:28px auto}.qr svg{width:100%;height:100%}.aviso{font-size:13px;color:#55607a;max-width:440px;margin:24px auto 0}</style></head>
        <body><h1>Alérgenos do cardápio</h1><p>${esc(c.link.nomePublico)}</p><div class="qr">${window.BopraQr.svg(c.url, { rotulo: 'QR da página de alérgenos' })}</div>
        <p>Aponte a câmera do celular para consultar o que cada preparação contém.</p><p class="aviso">${esc(AVISO)}</p></body></html>`);
      w.document.close(); w.focus(); w.print();
    }

    async function relatorio(tipo) {
      const unidade = unidadeAtual(); if (!unidade) return;
      if (!window.BopraRelatorios) { toast('Gerador de relatórios indisponível. Recarregue a página.', 'error'); return; }
      const matriz = montar(...Object.values(registros(unidade.id)));
      const ativos = [...filtro];
      const linhas = ativos.length ? sem(matriz, ativos) : matriz.linhas;
      const agora = Date.now();
      const doc = {
        tipo: 'alergenos', titulo: 'Matriz de alérgenos', subtitulo: unidade.name, organizacao: organizacao(),
        cabecalho: [['Unidade', unidade.name], ['Preparações', String(linhas.length)], ['Filtro', ativos.length ? `sem ${juntarE(rotulos(matriz, ativos).map(r => r.toLowerCase()))}` : 'nenhum'],
          ['Base', 'Fichas técnicas vigentes e insumos cadastrados (RDC 727/2022)']],
        secoes: [{ titulo: 'Preparações', nota: `${AVISO} Glúten conforme a Lei 10.674/2003.`, colunaDestaque: 3,
          colunas: [{ titulo: 'Preparação', largura: 2 }, { titulo: 'Contém', largura: 2 }, { titulo: 'Pode conter', largura: 2 }, { titulo: 'Observação', largura: 1.4 }],
          linhas: linhas.map(l => ({ celulas: [l.nome, rotulos(matriz, l.contem).join(', ') || '—', rotulos(matriz, l.podeConter).join(', ') || '—', l.incompleta ? 'Ficha incompleta: confirme' : ''], destaque: l.incompleta })),
          vazio: 'Nenhuma preparação vigente.' }],
        emitidoEm: dataHoraBr(agora), emitidoPor: getAccount()?.name || '',
      };
      const extra = await (paraRelatorio ? paraRelatorio().catch(() => ({})) : Promise.resolve({}));
      const final = { ...doc, ...extra };
      if (tipo === 'print') { window.BopraRelatorios.imprimir(final); return; }
      const nome = `bopra-alergenos-${chave(unidade.name).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'unidade'}.pdf`;
      try { await window.BopraRelatorios.baixarPdf(final, nome); toast(`PDF pronto: ${nome}`); }
      catch (error) { toast(error.message || 'Não foi possível gerar o PDF.', 'error'); }
    }

    return { render, bind };
  }

  window.BopraAlergenos = Object.freeze({ create, regras: Object.freeze({ GLUTEN, GRUPOS, AVISO, montar, sem, marca, chave, normalizar }) });
})();
