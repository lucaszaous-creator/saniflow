// Recolhimento (recall): do insumo ou do lote ao que foi produzido com ele
// (docs/plano-ondas-1-4.md, item 15). Abre por "Recolhimento" em Validades e
// lotes e em Fichas técnicas, ou por "Rastrear" num lote.
//
// O caminho nos registros é lote → produto → ficha técnica → insumos. O lote
// não guarda a versão da ficha usada, então todas as versões da ficha do
// produto contam: na dúvida, o lote aparece e a responsável técnica decide.
// O insumo é achado pelo nome, sem acento nem caixa, em todas as unidades
// autorizadas. "Iniciar recolhimento" dá baixa com motivo RECOLHIMENTO nos
// lotes marcados, pelo mesmo caminho de gravação do portal, e o relatório em
// PDF diz o quê, quais lotes, onde, quem decidiu e quando.
//
// A regra repete core/.../recall/Recall.kt; os casos de
// core/src/test/resources/recall-casos.json conferem os dois lados.
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const comparar = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

  // ---- Regra (igual a Recall no núcleo) ----
  const MOTIVO = 'RECOLHIMENTO';
  const SITUACOES = Object.freeze({
    ATIVO: { rotulo: 'Ativo', selecionavel: true, tom: 'status-good' },
    VENCIDO: { rotulo: 'Vencido, sem baixa', selecionavel: true, tom: 'status-danger' },
    BAIXADO: { rotulo: 'Baixado', selecionavel: false, tom: '' },
    RECOLHIDO: { rotulo: 'Recolhido', selecionavel: false, tom: 'status-warn' },
  });
  const chave = nome => String(nome ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().trim().replace(/\s+/g, ' ');
  const nomeLimpo = nome => String(nome ?? '').trim().replace(/\s+/g, ' ');
  function situacao(lote, hoje) {
    if (lote.baixaMotivo === MOTIVO) return 'RECOLHIDO';
    if (lote.baixaMotivo) return 'BAIXADO';
    if (lote.venceEm < hoje) return 'VENCIDO';
    return 'ATIVO';
  }
  const rotuloDaFicha = f => `${f.nome} · v${f.versao}`;
  const unicos = lista => [...new Set(lista)];
  const porChaveUnica = nomes => { const vistos = new Set(); return nomes.filter(n => { const k = chave(n); if (vistos.has(k)) return false; vistos.add(k); return true; }); };

  function porInsumo(nomeDoInsumo, de, ate, lotes, fichas, insumos, hoje) {
    const alvo = chave(nomeDoInsumo);
    if (!alvo) return [];
    const ids = new Set(insumos.filter(i => chave(i.nome) === alvo).map(i => `${i.unidadeId}|${i.id}`));
    const usam = fichas.filter(f => f.produtoId && f.insumoIds.some(id => ids.has(`${f.unidadeId}|${id}`)));
    return lotes
      .filter(l => (!de || l.manipuladoEm >= de) && (!ate || l.manipuladoEm <= ate))
      .map(lote => {
        const ligadas = usam.filter(f => f.unidadeId === lote.unidadeId && f.produtoId === lote.produtoId);
        return ligadas.length ? { lote, situacao: situacao(lote, hoje), fichas: unicos([...ligadas].sort((a, b) => a.versao - b.versao).map(rotuloDaFicha)) } : null;
      })
      .filter(Boolean)
      .sort((a, b) => comparar(b.lote.manipuladoEm, a.lote.manipuladoEm) || comparar(a.lote.nomeDaUnidade, b.lote.nomeDaUnidade) || comparar(a.lote.codigo, b.lote.codigo));
  }
  function composicao(lote, fichas, insumos) {
    const ligadas = fichas.filter(f => f.unidadeId === lote.unidadeId && f.produtoId === lote.produtoId).sort((a, b) => a.versao - b.versao);
    const porId = new Map(insumos.filter(i => i.unidadeId === lote.unidadeId).map(i => [i.id, i]));
    const nomes = porChaveUnica(ligadas.flatMap(f => f.insumoIds).map(id => porId.get(id)).filter(Boolean).map(i => nomeLimpo(i.nome)))
      .sort((a, b) => comparar(chave(a), chave(b)));
    return { fichas: unicos(ligadas.map(rotuloDaFicha)), insumos: nomes };
  }
  function insumosRastreaveis(fichas, insumos) {
    const usados = new Set(fichas.filter(f => f.produtoId).flatMap(f => f.insumoIds.map(id => `${f.unidadeId}|${id}`)));
    return porChaveUnica(insumos.filter(i => usados.has(`${i.unidadeId}|${i.id}`)).map(i => nomeLimpo(i.nome))).sort((a, b) => comparar(chave(a), chave(b)));
  }
  function observacaoDaBaixa(referencia, insumo, fornecedor, motivo) {
    return [`Recolhimento ${referencia}`, `Insumo: ${String(insumo).trim()}`, String(fornecedor || '').trim() ? `Fornecedor: ${String(fornecedor).trim()}` : null, String(motivo || '').trim() || null]
      .filter(Boolean).join(' · ').slice(0, 2000);
  }
  const doisDigitos = n => String(n).padStart(2, '0');
  const referencia = (diaIso, hora, minuto) => `R-${diaIso.replace(/-/g, '')}-${doisDigitos(hora)}${doisDigitos(minuto)}`;

  // ---- Datas ----
  const FUSO = 'America/Sao_Paulo';
  const hojeIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: FUSO }).format(new Date());
  const somarDias = (iso, dias) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + dias); return d.toISOString().slice(0, 10); };
  const dataBr = iso => { const [a, m, d] = String(iso || '').slice(0, 10).split('-'); return d ? `${d}/${m}/${a}` : '—'; };
  const agoraBr = ms => new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(ms)).replace(',', ' às');
  const horaMinuto = ms => Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: FUSO, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).map(p => [p.type, Number(p.value)]));
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)));
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

  // ---- Prévia: fichas de exemplo ligadas aos lotes da demonstração ----
  const FICHAS_DE_EXEMPLO = {
    'Creme de baunilha': ['Leite integral', 'Ovos', 'Açúcar refinado'],
    'Purê de batata': ['Batata inglesa', 'Leite integral', 'Manteiga'],
    'Molho bechamel': ['Leite integral', 'Farinha de trigo', 'Manteiga'],
    'Molho de tomate': ['Tomate', 'Cebola', 'Azeite de oliva'],
  };

  const RECUSAS = {
    BAIXA_JA_REGISTRADA: 'o lote já tinha baixa', VERSAO_CONFLITANTE: 'o lote mudou enquanto você decidia; atualize e tente de novo',
    SEM_PERMISSAO: 'seu perfil não grava validades nesta unidade', BAIXA_INVALIDA: 'o servidor recusou a baixa',
    ASSINATURA_NECESSARIA: 'a assinatura precisa estar vigente',
  };

  function create({ api, dialog, getAccount, getData, pessoa, organizacao, paraRelatorio, recarregar, toast, onChanged }) {
    const demo = () => !getAccount();
    let dono = null, criterio, origem = null, desmarcados = new Set(), motivo = '', ultimo = null, fornecedores = null, gravando = false, recolhidosNaPrevia = new Set();

    function reiniciarSeTrocouConta() {
      const atual = getAccount()?.id || 'demo';
      if (dono === atual) return;
      dono = atual; origem = null; desmarcados = new Set(); motivo = ''; ultimo = null; fornecedores = null; recolhidosNaPrevia = new Set();
      criterio = { insumo: '', fornecedor: '', loteFornecedor: '', de: demo() ? '' : somarDias(hojeIso(), -30), ate: '' };
    }

    function podeRecolher() {
      if (demo()) return true;
      const c = getAccount();
      return c.canManageUnits === true && c.writeModules?.validades === true;
    }

    /** Lotes, fichas e insumos no formato da regra, a partir do snapshot (ou da prévia). */
    function registros() {
      const data = getData();
      if (demo()) {
        const insumos = [], fichas = [];
        for (const lote of data.lots || []) {
          const nomes = FICHAS_DE_EXEMPLO[lote.product]; if (!nomes || fichas.some(f => f.id === `${lote.unit}|${lote.product}`)) continue;
          nomes.forEach(n => insumos.push({ id: `${lote.unit}|${n}`, unidadeId: lote.unit, nome: n }));
          fichas.push({ id: `${lote.unit}|${lote.product}`, unidadeId: lote.unit, produtoId: lote.product, nome: lote.product, versao: 1, insumoIds: nomes.map(n => `${lote.unit}|${n}`) });
        }
        const lotes = (data.lots || []).map(l => ({ id: l.id, unidadeId: l.unit, nomeDaUnidade: l.unit, produtoId: l.product, nomeDoProduto: l.product, codigo: l.id,
          manipuladoEm: l.prepared, venceEm: l.expires, baixaMotivo: recolhidosNaPrevia.has(l.id) ? MOTIVO : l.status === 'Baixado' ? 'BAIXA' : null, _lote: l }));
        return { lotes, fichas, insumos };
      }
      const produtoDaFicha = new Map((data.products || []).filter(p => p._fichaId && p._recordId).map(p => [p._fichaId, p._recordId]));
      const insumos = (data.insumos || []).map(i => ({ id: i._recordId || i.id, unidadeId: i._unitId || i.unitId, nome: i.name }));
      const fichas = (data.fichas || []).map(f => ({ id: f.id, unidadeId: f._unitId || f.unitId, produtoId: f._produtoId || produtoDaFicha.get(f.id) || null,
        nome: f.name, versao: Number(f.recipeVersion) || 1, insumoIds: (f.ingredients || []).map(x => x.insumoId).filter(Boolean) }));
      const lotes = (data.lots || []).filter(l => l._recordId).map(l => ({ id: l._recordId, unidadeId: l._unitId, nomeDaUnidade: l.unit, produtoId: l._produtoId, nomeDoProduto: l.product,
        codigo: l.id, manipuladoEm: l.prepared, venceEm: l.expires, baixaMotivo: l._baixaMotivo || (l.status === 'Baixado' ? 'BAIXA' : null), _lote: l }));
      return { lotes, fichas, insumos };
    }

    async function carregarFornecedores() {
      if (fornecedores || demo()) return;
      fornecedores = [];
      try { fornecedores = ((await api.loadSuppliers()) || []).filter(f => f.ativo !== false); } catch { fornecedores = []; }
      onChanged();
    }

    function abrirLote(chaveDoLote) {
      reiniciarSeTrocouConta();
      origem = chaveDoLote; desmarcados = new Set();
      const { lotes } = registros();
      const lote = lotes.find(l => l.id === chaveDoLote || l._lote?._recordId === chaveDoLote || l.codigo === chaveDoLote);
      if (lote?.manipuladoEm) { criterio.de = somarDias(lote.manipuladoEm, -7); criterio.ate = ''; }
    }

    function render() {
      reiniciarSeTrocouConta();
      if (!fornecedores && !demo()) void carregarFornecedores();
      const hoje = hojeIso();
      const { lotes, fichas, insumos } = registros();
      const rastreaveis = insumosRastreaveis(fichas, insumos);
      const cabecalho = `<header class="page-header"><div class="page-header-copy"><span class="eyebrow-page">PRODUÇÃO · RASTREABILIDADE</span><h1 tabindex="-1">Recolhimento</h1><p>Do insumo ou do lote ao que foi produzido com ele, em todas as unidades autorizadas. Marque os lotes que saem de uso e emita o relatório.</p></div><div class="page-header-actions"><button class="button button-secondary button-small" type="button" data-action="go:lots">Validades e lotes</button><button class="button button-secondary button-small" type="button" data-action="go:products">Fichas técnicas</button></div></header>`;

      let blocoOrigem = '';
      const loteOrigem = origem ? lotes.find(l => l.id === origem || l._lote?._recordId === origem || l.codigo === origem) : null;
      if (loteOrigem) {
        const comp = composicao(loteOrigem, fichas, insumos);
        blocoOrigem = `<section class="card card-pad recall-origin" aria-labelledby="recall-origin-title"><div class="card-heading"><div><h2 id="recall-origin-title">Lote ${esc(loteOrigem.codigo)} · ${esc(loteOrigem.nomeDoProduto)}</h2><p class="muted">${esc(loteOrigem.nomeDaUnidade)} · produzido em ${dataBr(loteOrigem.manipuladoEm)} · validade ${dataBr(loteOrigem.venceEm)}</p></div><button class="button button-secondary button-small" type="button" data-recall-close-origin>Fechar</button></div>
          ${comp.fichas.length ? `<p>Ficha técnica: ${comp.fichas.map(esc).join(', ')}.</p><p class="recall-ingredients-title">Ingredientes pela ficha. Escolha um para ver os outros lotes produzidos com ele:</p><div class="recall-ingredients">${comp.insumos.map(n => `<button type="button" class="button button-secondary button-small" data-recall-insumo="${esc(n)}" aria-pressed="${chave(n) === chave(criterio.insumo)}">${esc(n)}</button>`).join('')}</div>`
            : '<p>O produto deste lote não tem ficha técnica ligada, então os ingredientes não são conhecidos. Ligue uma ficha ao produto em Fichas técnicas para rastrear por insumo.</p>'}
          <p class="field-hint">O Bopra ainda não registra lote usado como ingrediente de outra produção: o rastreio segue pela ficha técnica do produto.</p></section>`;
      }

      const opcoesInsumo = `<option value="">Escolha o insumo</option>${rastreaveis.map(n => `<option ${chave(n) === chave(criterio.insumo) ? 'selected' : ''}>${esc(n)}</option>`).join('')}`;
      const listaFornecedores = demo() ? [{ id: 'ex-1', nome: 'Laticínios Serra Azul' }, { id: 'ex-2', nome: 'Hortifruti Vale Verde' }] : (fornecedores || []);
      const formulario = `<section class="card card-pad recall-form" aria-labelledby="recall-form-title"><h2 id="recall-form-title">O que está sendo recolhido</h2>
        ${rastreaveis.length ? '' : '<p class="callout">Nenhum insumo leva a lotes ainda: o recolhimento precisa de fichas técnicas com ingredientes ligadas aos produtos.</p>'}
        <div class="grid-two"><label class="field-label">Insumo<select data-recall-field="insumo">${opcoesInsumo}</select></label>
        <label class="field-label">Fornecedor (opcional)<select data-recall-field="fornecedor"><option value="">Não informado</option>${listaFornecedores.map(f => `<option ${f.nome === criterio.fornecedor ? 'selected' : ''}>${esc(f.nome)}</option>`).join('')}</select></label></div>
        <div class="grid-two"><label class="field-label">Lote do fornecedor (opcional)<input data-recall-field="loteFornecedor" value="${esc(criterio.loteFornecedor)}" maxlength="80" placeholder="Como está na embalagem"></label>
        <div class="grid-two"><label class="field-label">Produzidos de<input type="date" data-recall-field="de" value="${esc(criterio.de)}"></label><label class="field-label">até<input type="date" data-recall-field="ate" value="${esc(criterio.ate)}" max="${hoje}"></label></div></div>
        <p class="field-hint">Datas de produção dos lotes, inclusive. Sem data, todo o histórico carregado.</p></section>`;

      let resultado = '';
      if (criterio.insumo) {
        const atingidos = porInsumo(criterio.insumo, criterio.de || null, criterio.ate || null, lotes, fichas, insumos, hoje);
        const selecionaveis = atingidos.filter(a => SITUACOES[a.situacao].selecionavel);
        const marcados = selecionaveis.filter(a => !desmarcados.has(a.lote.id));
        const unidades = new Set(atingidos.map(a => a.lote.unidadeId)).size;
        const linhas = atingidos.map(a => {
          const s = SITUACOES[a.situacao];
          const caixa = s.selecionavel && podeRecolher()
            ? `<input type="checkbox" data-recall-lot="${esc(a.lote.id)}" ${desmarcados.has(a.lote.id) ? '' : 'checked'} aria-label="Recolher o lote ${esc(a.lote.codigo)}">` : '';
          return `<tr data-recall-row="${esc(a.lote.codigo)}"><td>${caixa}</td><td><b>${esc(a.lote.codigo)}</b></td><td>${esc(a.lote.nomeDoProduto)}</td><td>${esc(a.lote.nomeDaUnidade)}</td><td>${dataBr(a.lote.manipuladoEm)}</td><td>${dataBr(a.lote.venceEm)}</td><td>${a.fichas.map(esc).join('<br>')}</td><td><span class="status-pill ${s.tom}">${esc(s.rotulo)}</span></td></tr>`;
        }).join('');
        resultado = `<section class="card recall-result" aria-labelledby="recall-result-title"><div class="card-pad"><h2 id="recall-result-title">Lotes produzidos com ${esc(criterio.insumo)}</h2>
          <p class="recall-summary" role="status">${atingidos.length ? `${plural(atingidos.length, 'lote', 'lotes')} em ${plural(unidades, 'unidade', 'unidades')}; ${plural(selecionaveis.length, 'ainda sem baixa', 'ainda sem baixa')}.` : 'Nenhum lote produzido com este insumo no período.'}</p></div>
          ${atingidos.length ? `<div class="table-wrap"><table><thead><tr><th aria-label="Recolher"></th><th>LOTE</th><th>PRODUTO</th><th>UNIDADE</th><th>PRODUZIDO EM</th><th>VALIDADE</th><th>FICHA</th><th>SITUAÇÃO</th></tr></thead><tbody>${linhas}</tbody></table></div>` : ''}
          ${selecionaveis.length && podeRecolher() ? `<div class="card-pad recall-action"><label class="field-label">Motivo do recolhimento<textarea data-recall-motivo rows="2" maxlength="600" placeholder="Ex.: fabricante recolheu o lote 4471 do leite por contaminação">${esc(motivo)}</textarea></label>
            <p class="field-hint">Cada lote marcado recebe baixa com motivo Recolhimento, sai das validades e entra no relatório de perdas. A baixa não se desfaz.${demo() ? ' Na prévia nada é gravado.' : ''}</p>
            <button class="button button-primary" type="button" data-recall-start ${marcados.length && !gravando ? '' : 'disabled'}>${gravando ? 'Registrando…' : `Iniciar recolhimento (${plural(marcados.length, 'lote', 'lotes')})`}</button></div>`
            : selecionaveis.length ? '<p class="card-pad field-hint">Só a responsável técnica ou a nutricionista com acesso a validades inicia o recolhimento.</p>' : ''}</section>`;
      } else if (!loteOrigem) {
        resultado = '<div class="empty-state"><b>Escolha o insumo</b>Os lotes produzidos com ele aparecem aqui, com a situação de cada um.</div>';
      }

      let blocoUltimo = '';
      if (ultimo) {
        const falhas = ultimo.falhas.length;
        blocoUltimo = `<section class="card card-pad recall-last" aria-labelledby="recall-last-title"><h2 id="recall-last-title">Recolhimento ${esc(ultimo.referencia)}</h2>
          <p>${esc(ultimo.insumo)} · decidido por ${esc(ultimo.decididoPor)} em ${esc(agoraBr(ultimo.em))}: ${plural(ultimo.recolhidos.length, 'lote recolhido', 'lotes recolhidos')}${falhas ? `, ${plural(falhas, 'lote não gravado', 'lotes não gravados')}` : ''}.</p>
          ${falhas ? `<ul class="recall-failures">${ultimo.falhas.map(f => `<li>${esc(f.codigo)} · ${esc(f.nomeDaUnidade)}: ${esc(f.motivo)}</li>`).join('')}</ul>` : ''}
          <div class="dialog-actions"><button class="button button-primary button-small" type="button" data-recall-report="pdf">Relatório (PDF)</button><button class="button button-secondary button-small" type="button" data-recall-report="print">Imprimir relatório</button></div></section>`;
      }
      return `${cabecalho}${blocoUltimo}${blocoOrigem}${formulario}${resultado}`;
    }

    function bind(root) {
      root.querySelectorAll('[data-recall-field]').forEach(campo => {
        const evento = campo.tagName === 'INPUT' && campo.type !== 'date' ? 'input' : 'change';
        campo.addEventListener(evento, () => {
          const nome = campo.dataset.recallField;
          criterio[nome] = campo.value;
          if (nome === 'insumo') desmarcados = new Set();
          if (evento === 'change') onChanged();
        });
      });
      root.querySelectorAll('[data-recall-insumo]').forEach(b => b.addEventListener('click', () => { criterio.insumo = b.dataset.recallInsumo; desmarcados = new Set(); onChanged(); }));
      root.querySelector('[data-recall-close-origin]')?.addEventListener('click', () => { origem = null; onChanged(); });
      root.querySelectorAll('[data-recall-lot]').forEach(c => c.addEventListener('change', () => { if (c.checked) desmarcados.delete(c.dataset.recallLot); else desmarcados.add(c.dataset.recallLot); onChanged(); }));
      const campoMotivo = root.querySelector('[data-recall-motivo]');
      campoMotivo?.addEventListener('input', () => { motivo = campoMotivo.value; });
      root.querySelector('[data-recall-start]')?.addEventListener('click', confirmar);
      root.querySelectorAll('[data-recall-report]').forEach(b => b.addEventListener('click', () => void relatorio(b.dataset.recallReport)));
    }

    function confirmar() {
      const hoje = hojeIso();
      const { lotes, fichas, insumos } = registros();
      const marcados = porInsumo(criterio.insumo, criterio.de || null, criterio.ate || null, lotes, fichas, insumos, hoje)
        .filter(a => SITUACOES[a.situacao].selecionavel && !desmarcados.has(a.lote.id));
      if (!marcados.length) return;
      if (motivo.trim().length < 10) { toast('Descreva o motivo do recolhimento (pelo menos 10 caracteres).', 'error'); root()?.querySelector('[data-recall-motivo]')?.focus(); return; }
      const unidades = unicos(marcados.map(a => a.lote.nomeDaUnidade));
      if (dialog.open) dialog.close();
      dialog.innerHTML = `<div class="dialog-head"><div><span>RECOLHIMENTO</span><h2 id="dialog-title">Recolher ${plural(marcados.length, 'lote', 'lotes')}?</h2></div><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Fechar">×</button></div>
        <div class="dialog-form"><p><b>${esc(criterio.insumo)}</b>${criterio.fornecedor ? ` · ${esc(criterio.fornecedor)}` : ''}${criterio.loteFornecedor ? ` · lote ${esc(criterio.loteFornecedor)}` : ''}</p>
        <p>${unidades.map(esc).join(', ')}.</p><p>${esc(motivo.trim())}</p>
        <p class="dialog-hint">Cada lote recebe baixa com motivo Recolhimento, em seu nome e com a hora de agora. A baixa não se desfaz.</p>
        <div class="dialog-actions"><button class="button button-secondary" type="button" data-action="close-dialog">Cancelar</button><button class="button button-primary" type="button" data-recall-confirm>Recolher ${plural(marcados.length, 'lote', 'lotes')}</button></div></div>`;
      dialog.querySelector('[data-recall-confirm]').addEventListener('click', () => { dialog.close(); void recolher(marcados); });
      dialog.showModal(); dialog.querySelector('[data-recall-confirm]').focus();
    }
    const root = () => document.getElementById('view-root');

    async function recolher(marcados) {
      if (gravando) return;
      gravando = true; onChanged();
      const em = Date.now(), { hour, minute } = horaMinuto(em);
      const ref = referencia(hojeIso(), hour, minute);
      const quem = pessoa();
      const fornecedorTexto = [criterio.fornecedor, criterio.loteFornecedor ? `lote ${criterio.loteFornecedor.trim()}` : ''].filter(Boolean).join(', ');
      const observacao = observacaoDaBaixa(ref, criterio.insumo, fornecedorTexto, motivo);
      const resultado = { referencia: ref, em, insumo: criterio.insumo, fornecedor: criterio.fornecedor, loteFornecedor: criterio.loteFornecedor.trim(),
        de: criterio.de, ate: criterio.ate, motivo: motivo.trim(), decididoPor: quem.name, papel: quem.role, recolhidos: [], falhas: [], foraDeUso: [], naoMarcados: [] };
      const hoje = hojeIso();
      const { lotes, fichas, insumos } = registros();
      const todos = porInsumo(criterio.insumo, criterio.de || null, criterio.ate || null, lotes, fichas, insumos, hoje);
      const idsMarcados = new Set(marcados.map(a => a.lote.id));
      resultado.foraDeUso = todos.filter(a => !SITUACOES[a.situacao].selecionavel);
      resultado.naoMarcados = todos.filter(a => SITUACOES[a.situacao].selecionavel && !idsMarcados.has(a.lote.id));
      try {
        for (const a of marcados) {
          if (demo()) { recolhidosNaPrevia.add(a.lote.id); resultado.recolhidos.push(a); continue; }
          const l = a.lote._lote, conta = getAccount(), changeId = uuid();
          const corpo = { unidadeId: l._unitId, baixaMotivo: MOTIVO, baixaQuantidade: Number(l._quantidade) > 0 ? Number(l._quantidade) : 1, baixaObservacao: observacao,
            baixaEmMillis: em, autorId: conta.id, autorNome: conta.name };
          try {
            const r = await api.saveChange({ id: changeId, entidade: 'lote', registroId: l._recordId, tipo: 'atualizacao', corpo: JSON.stringify(corpo), criadaEmMillis: em, versaoBase: l._version });
            if (Array.isArray(r?.aceitos) && r.aceitos.includes(changeId)) resultado.recolhidos.push(a);
            else { const recusa = Array.isArray(r?.recusados) ? r.recusados.find(x => x.id === changeId)?.motivo : ''; resultado.falhas.push({ codigo: a.lote.codigo, nomeDaUnidade: a.lote.nomeDaUnidade, motivo: RECUSAS[recusa] || 'o servidor recusou a baixa' }); }
          } catch (error) { resultado.falhas.push({ codigo: a.lote.codigo, nomeDaUnidade: a.lote.nomeDaUnidade, motivo: error.message || 'sem resposta do servidor' }); }
        }
      } finally {
        gravando = false; ultimo = resultado; motivo = ''; desmarcados = new Set();
        if (!demo()) { try { await recarregar(); } catch { /* a lista atualiza na próxima leitura */ } }
        onChanged();
        const falhas = resultado.falhas.length;
        toast(falhas ? `${plural(resultado.recolhidos.length, 'lote recolhido', 'lotes recolhidos')}; ${plural(falhas, 'lote não foi gravado', 'lotes não foram gravados')}. Veja a lista.`
          : `${plural(resultado.recolhidos.length, 'lote recolhido', 'lotes recolhidos')}. O relatório está pronto.`, falhas ? 'error' : '');
      }
    }

    function documentoDoRelatorio(r) {
      const periodo = r.de || r.ate ? `${r.de ? dataBr(r.de) : 'início do histórico'} a ${r.ate ? dataBr(r.ate) : 'hoje'}` : 'todo o histórico';
      const linhaDoLote = a => [a.lote.codigo, a.lote.nomeDoProduto, a.lote.nomeDaUnidade, dataBr(a.lote.manipuladoEm), dataBr(a.lote.venceEm), a.fichas.join(', ')];
      const porUnidade = new Map();
      for (const a of r.recolhidos) porUnidade.set(a.lote.nomeDaUnidade, (porUnidade.get(a.lote.nomeDaUnidade) || 0) + 1);
      const colunasLote = [{ titulo: 'Lote', largura: 1 }, { titulo: 'Produto', largura: 1.6 }, { titulo: 'Unidade', largura: 1.4 }, { titulo: 'Produzido em', largura: 1 }, { titulo: 'Validade', largura: 1 }, { titulo: 'Ficha', largura: 1.4 }];
      const secoes = [
        { titulo: 'Lotes recolhidos', nota: 'Cada lote recebeu baixa com motivo Recolhimento nesta decisão.', colunas: colunasLote, linhas: r.recolhidos.map(linhaDoLote), vazio: 'Nenhum lote recolhido.' },
        { titulo: 'Unidades envolvidas', colunas: [{ titulo: 'Unidade', largura: 3 }, { titulo: 'Lotes recolhidos', largura: 1 }], linhas: [...porUnidade].map(([u, n]) => [u, String(n)]), vazio: 'Nenhuma unidade.' },
      ];
      if (r.falhas.length) secoes.push({ titulo: 'Lotes não gravados', nota: 'Estes lotes continuam sem baixa no sistema: confira na unidade e registre de novo.', colunas: [{ titulo: 'Lote' }, { titulo: 'Unidade' }, { titulo: 'Motivo', largura: 2 }], linhas: r.falhas.map(f => ({ celulas: [f.codigo, f.nomeDaUnidade, f.motivo], destaque: true })), colunaDestaque: 2 });
      if (r.naoMarcados.length) secoes.push({ titulo: 'Lotes atingidos que ficaram fora do recolhimento', nota: 'Produzidos com o insumo e sem baixa, mas desmarcados nesta decisão.', colunas: colunasLote, linhas: r.naoMarcados.map(a => ({ celulas: linhaDoLote(a), destaque: true })), colunaDestaque: 0 });
      if (r.foraDeUso.length) secoes.push({ titulo: 'Lotes que já estavam fora de uso', colunas: [{ titulo: 'Lote' }, { titulo: 'Produto', largura: 1.6 }, { titulo: 'Unidade', largura: 1.4 }, { titulo: 'Situação' }], linhas: r.foraDeUso.map(a => [a.lote.codigo, a.lote.nomeDoProduto, a.lote.nomeDaUnidade, SITUACOES[a.situacao].rotulo]) });
      return {
        tipo: 'recolhimento', titulo: 'Relatório de recolhimento', subtitulo: `Recolhimento ${r.referencia}`, organizacao: organizacao(),
        cabecalho: [['Referência', r.referencia], ['Insumo', r.insumo], ['Fornecedor', r.fornecedor || 'Não informado'], ['Lote do fornecedor', r.loteFornecedor || 'Não informado'],
          ['Produção considerada', periodo], ['Decidido por', [r.decididoPor, r.papel].filter(Boolean).join(' · ')], ['Decidido em', agoraBr(r.em)], ['Motivo', r.motivo]],
        secoes,
        assinatura: { nome: r.decididoPor, papel: r.papel, declaracao: 'Declaro que os lotes listados foram retirados de uso e segregados até a destinação definida, e que as unidades foram avisadas.' },
        emitidoEm: agoraBr(Date.now()), emitidoPor: r.decididoPor,
      };
    }

    async function relatorio(tipo) {
      if (!ultimo) return;
      if (!window.BopraRelatorios) { toast('Gerador de relatórios indisponível. Recarregue a página.', 'error'); return; }
      const extra = await (paraRelatorio ? paraRelatorio().catch(() => ({})) : Promise.resolve({}));
      const doc = { ...documentoDoRelatorio(ultimo), ...extra };
      if (tipo === 'print') { window.BopraRelatorios.imprimir(doc); return; }
      const nome = `bopra-recolhimento-${ultimo.referencia.toLowerCase()}.pdf`;
      try { await window.BopraRelatorios.baixarPdf(doc, nome); toast(`PDF pronto: ${nome}`); }
      catch (error) { toast(error.message || 'Não foi possível gerar o PDF.', 'error'); }
    }

    return { render, bind, abrirLote };
  }

  window.BopraRecall = Object.freeze({
    create,
    regras: Object.freeze({ MOTIVO, SITUACOES, chave, nomeLimpo, situacao, porInsumo, composicao, insumosRastreaveis, observacaoDaBaixa, referencia }),
  });
})();
