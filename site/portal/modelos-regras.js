// Peso, item crítico e regras dos modelos de visita (G1 e G2 da varredura de
// concorrentes). O portal só registra os ganchos; o editor, os avisos das
// visitas e a seção do relatório moram aqui.
//
// As contas espelham o núcleo (core/.../checklist/CondicoesDoRoteiro.kt e
// Score.kt) e a API (api/src/nota-da-visita.js); api/test/nota-da-visita.test.js
// confere este arquivo contra as mesmas tabelas. Quem decide é o servidor: ele
// recusa o modelo com peso ou regra inválidos (ROTEIRO_INVALIDO) e calcula a
// nota das visitas que o portal mostra (`_nota` em cada visita do snapshot).
(() => {
  'use strict';
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const PESO_MINIMO = 1, PESO_MAXIMO = 5, MAXIMO_DE_SUBITENS = 50;
  const GATILHOS = ['NAO_CONFORME', 'CONFORME'];
  const INFORMATIVOS = ['texto', 'foto'];
  const chave = (id) => String(id ?? '').toLowerCase();
  const condicoesDe = (item) => (Array.isArray(item?.condicoes) ? item.condicoes : []);
  const mostrarDe = (c) => (Array.isArray(c?.entao?.mostrarItens) ? c.entao.mostrarItens : []);
  const ordenar = (itens) => [...(itens || [])].filter((i) => i && typeof i === 'object').sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0));
  const absent = (v) => v === undefined || v === null;

  // ── Regras puras (mesmas tabelas do núcleo) ──────────────────────────────
  const dispara = (c, r) => r != null && r === c?.quando?.resposta;

  function avaliarCondicoes(itens, respostas = {}) {
    const ordenados = ordenar(itens);
    const porChave = new Map(Object.entries(respostas || {}).map(([id, r]) => [chave(id), r]));
    const resposta = (item) => porChave.get(chave(item.id));
    const sub = new Set(ordenados.flatMap((i) => condicoesDe(i).flatMap(mostrarDe)).map(chave));
    const memo = new Map(), emCurso = new Set();
    const visivel = (item) => {
      const k = chave(item.id);
      if (memo.has(k)) return memo.get(k);
      if (!sub.has(k)) { memo.set(k, true); return true; }
      if (emCurso.has(k)) return false;
      emCurso.add(k);
      const aberto = ordenados.some((pai) => condicoesDe(pai).some((c) => mostrarDe(c).some((a) => chave(a) === k) && dispara(c, resposta(pai))) && visivel(pai));
      emCurso.delete(k); memo.set(k, aberto); return aberto;
    };
    const visiveis = ordenados.filter(visivel), ok = new Set(visiveis.map((i) => chave(i.id)));
    const exigencias = {}, abertoPor = {};
    for (const item of visiveis) {
      const disparadas = condicoesDe(item).filter((c) => dispara(c, resposta(item)));
      const e = { foto: disparadas.some((c) => c.entao?.exigirFoto === true), comentario: disparadas.some((c) => c.entao?.exigirComentario === true), acao: disparadas.some((c) => c.entao?.exigirAcao === true) };
      if (e.foto || e.comentario || e.acao) exigencias[item.id] = e;
      for (const alvo of disparadas.flatMap(mostrarDe)) {
        const destino = ordenados.find((o) => chave(o.id) === chave(alvo));
        if (!destino || !ok.has(chave(destino.id))) continue;
        (abertoPor[destino.id] ??= []);
        if (!abertoPor[destino.id].includes(item.id)) abertoPor[destino.id].push(item.id);
      }
    }
    return { visiveis: visiveis.map((i) => i.id), ocultos: ordenados.filter((i) => !ok.has(chave(i.id))).map((i) => i.id), exigencias, abertoPor };
  }

  // Meio ponto vai para o par, como no app (kotlin.math.round).
  function arredondar(n, d) { const q = Math.floor(n / d), r = n - q * d; return r * 2 > d ? q + 1 : r * 2 < d ? q : (q % 2 === 0 ? q : q + 1); }
  const faixaDe = (p) => (p < 70 ? 'CRITICA' : p < 85 ? 'ATENCAO' : p < 95 ? 'ADEQUADA' : 'EXCELENTE');

  function notaDaVisita(itens, respostas = {}) {
    const ocultos = new Set(avaliarCondicoes(itens, respostas).ocultos.map(chave));
    const porChave = new Map(Object.entries(respostas || {}).map(([id, r]) => [chave(id), r]));
    const n = { conformes: 0, naoConformes: 0, naoSeAplica: 0, naoRespondidos: 0, registrados: 0, ocultos: 0, pontosConformes: 0, pontosNaoConformes: 0, itensCriticosReprovados: [] };
    for (const item of ordenar(itens)) {
      if (ocultos.has(chave(item.id))) { n.ocultos++; continue; }
      const peso = Number.isInteger(item.peso) ? Math.min(PESO_MAXIMO, Math.max(PESO_MINIMO, item.peso)) : 1;
      switch (porChave.get(chave(item.id))) {
        case 'CONFORME': n.conformes++; n.pontosConformes += peso; break;
        case 'NAO_CONFORME': n.naoConformes++; n.pontosNaoConformes += peso; if (item.critico === true) n.itensCriticosReprovados.push({ id: item.id, titulo: item.titulo ?? '' }); break;
        case 'NAO_SE_APLICA': n.naoSeAplica++; break;
        case 'REGISTRADO': n.registrados++; break;
        default: n.naoRespondidos++;
      }
    }
    const pontos = n.pontosConformes + n.pontosNaoConformes;
    n.percentual = n.conformes + n.naoConformes === 0 || pontos === 0 ? 100 : arredondar(n.pontosConformes * 100, pontos);
    n.ponderado = n.pontosConformes !== n.conformes || n.pontosNaoConformes !== n.naoConformes;
    n.faixa = n.itensCriticosReprovados.length ? 'CRITICA' : faixaDe(n.percentual);
    return n;
  }

  function cicloDasRegras(itens) {
    const ordenados = ordenar(itens);
    const arestas = new Map(ordenados.map((i) => [chave(i.id), condicoesDe(i).flatMap(mostrarDe).map(chave).filter((k) => k !== chave(i.id))]));
    const estado = new Map(), pilha = [];
    const visitar = (no) => {
      estado.set(no, 1); pilha.push(no);
      for (const p of arestas.get(no) || []) {
        if (estado.get(p) === 1) return [...pilha.slice(pilha.indexOf(p)), p];
        if (!estado.has(p) && arestas.has(p)) { const achado = visitar(p); if (achado) return achado; }
      }
      pilha.pop(); estado.set(no, 2); return null;
    };
    for (const i of ordenados) { const k = chave(i.id); if (!estado.has(k)) { const achado = visitar(k); if (achado) return achado; } }
    return null;
  }

  const FRASES = {
    PESO_INVALIDO: 'o peso vai de 1 a 5.',
    REGRA_EM_ITEM_INFORMATIVO: 'itens de texto ou foto não têm regras.',
    REGRAS_DEMAIS: 'use uma regra para conforme e outra para não conforme.',
    GATILHO_INVALIDO: 'a regra vale para conforme ou não conforme.',
    GATILHO_REPETIDO: 'já existe uma regra para esta resposta.',
    REGRA_SEM_EFEITO: 'marque o que a regra exige ou os itens que ela mostra.',
    SUBITENS_DEMAIS: 'uma regra mostra até 50 itens.',
    SUBITEM_REPETIDO: 'o mesmo item aparece duas vezes na regra.',
    AUTORREFERENCIA: 'o item não pode mostrar a si mesmo.',
    ITEM_INEXISTENTE: 'a regra mostra um item que não está mais no modelo. Desmarque-o.'
  };

  /** Problemas com os códigos do núcleo e a frase para a tela. */
  function problemasDasRegras(itens) {
    const ordenados = ordenar(itens), ids = new Set(ordenados.map((i) => chave(i.id)));
    const nome = (i) => `Item ${i.ordem}${i.titulo ? ` (${String(i.titulo).slice(0, 40)})` : ''}`;
    const lista = [];
    const p = (item, codigo, frase) => { if (!lista.some((x) => x.itemId === item.id && x.codigo === codigo)) lista.push({ itemId: item.id, codigo, mensagem: frase || `${nome(item)}: ${FRASES[codigo]}` }); };
    for (const item of ordenados) {
      if (!absent(item.peso) && !(Number.isInteger(item.peso) && item.peso >= PESO_MINIMO && item.peso <= PESO_MAXIMO)) p(item, 'PESO_INVALIDO');
      const cs = condicoesDe(item);
      if (!cs.length) continue;
      if (INFORMATIVOS.includes(item.tipo ?? 'conformidade')) { p(item, 'REGRA_EM_ITEM_INFORMATIVO'); continue; }
      if (cs.length > GATILHOS.length) p(item, 'REGRAS_DEMAIS');
      if (cs.some((c) => !GATILHOS.includes(c?.quando?.resposta))) p(item, 'GATILHO_INVALIDO');
      if (new Set(cs.map((c) => c?.quando?.resposta)).size !== cs.length) p(item, 'GATILHO_REPETIDO');
      for (const c of cs) {
        const m = mostrarDe(c), e = c?.entao || {};
        if (e.exigirFoto !== true && e.exigirComentario !== true && e.exigirAcao !== true && !m.length) p(item, 'REGRA_SEM_EFEITO');
        if (m.length > MAXIMO_DE_SUBITENS) p(item, 'SUBITENS_DEMAIS');
        if (new Set(m.map(chave)).size !== m.length) p(item, 'SUBITEM_REPETIDO');
        if (m.some((id) => chave(id) === chave(item.id))) p(item, 'AUTORREFERENCIA');
        if (m.some((id) => !ids.has(chave(id)))) p(item, 'ITEM_INEXISTENTE');
      }
    }
    const ciclo = cicloDasRegras(ordenados);
    if (ciclo) {
      const porChave = new Map(ordenados.map((i) => [chave(i.id), i]));
      const caminho = ciclo.map((k) => porChave.get(k)).filter(Boolean).map(nome).join(' → ');
      p(porChave.get(ciclo[0]), 'CICLO', `As regras formam um ciclo: ${caminho}. Um sub-item não pode voltar a abrir o item que o abriu.`);
    }
    return lista;
  }

  // ── Frases ───────────────────────────────────────────────────────────────
  const juntar = (partes) => (partes.length <= 1 ? partes.join('') : `${partes.slice(0, -1).join(', ')} e ${partes[partes.length - 1]}`);
  const rotuloDasExigencias = (e) => juntar([e?.foto && 'foto', e?.comentario && 'comentário', e?.acao && 'apontamento'].filter(Boolean));
  const rotuloDoGatilho = (gatilho, tipo) => (tipo === 'numero'
    ? (gatilho === 'NAO_CONFORME' ? 'Se o valor ficar fora da faixa' : 'Se o valor ficar dentro da faixa')
    : (gatilho === 'NAO_CONFORME' ? 'Se a resposta for Não conforme' : 'Se a resposta for Conforme'));

  /** `Se a resposta for Não conforme: exige foto e comentário; mostra Termômetro calibrado.` */
  function descreverRegras(item, itens = []) {
    const porChave = new Map((itens || []).map((i) => [chave(i.id), i]));
    return condicoesDe(item).map((c) => {
      const e = c.entao || {}, partes = [];
      const exige = rotuloDasExigencias({ foto: e.exigirFoto, comentario: e.exigirComentario, acao: e.exigirAcao });
      if (exige) partes.push(`exige ${exige}`);
      const mostra = mostrarDe(c).map((id) => porChave.get(chave(id))?.titulo || 'item removido');
      if (mostra.length) partes.push(`mostra ${juntar(mostra)}`);
      return `${rotuloDoGatilho(c.quando?.resposta, item.tipo)}: ${partes.join('; ')}.`;
    });
  }

  // ── Editor do modelo ─────────────────────────────────────────────────────
  const SIGLA = { NAO_CONFORME: 'nc', CONFORME: 'c' };

  function explicacao() {
    return `<div class="callout model-rules-help" id="model-rules-help" data-model-rules-help><b>Peso, item crítico e regras.</b> O peso (1 a 5) diz quanto o item conta na nota: um item de peso 3 vale três itens comuns. Item crítico respondido como não conforme reprova a visita, qualquer que seja o percentual. As regras pedem evidência quando a resposta acontece e podem mostrar itens que ficam escondidos até lá; item escondido não entra na nota.</div>`;
  }

  function blocoDaRegra(index, gatilho, item) {
    const s = SIGLA[gatilho], regra = condicoesDe(item).find((c) => c?.quando?.resposta === gatilho), e = regra?.entao || {};
    const caixa = (campo, rotulo, marcado) => `<label class="model-rule-check"><input type="checkbox" name="rule${index}-${s}-${campo}" ${marcado ? 'checked' : ''}>${rotulo}</label>`;
    return `<fieldset class="model-rule" data-rule-gatilho="${gatilho}"><legend data-rule-legend>${esc(rotuloDoGatilho(gatilho, item.tipo))}</legend>
      <div class="model-rule-checks">${caixa('foto', 'Exigir foto', e.exigirFoto === true)}${caixa('comentario', 'Exigir comentário', e.exigirComentario === true)}${caixa('acao', 'Exigir apontamento (responsável e prazo)', e.exigirAcao === true)}</div>
      <div class="model-rule-targets"><span>Mostrar os itens</span><div data-rule-targets data-rule-index="${index}" data-rule-sigla="${s}" data-selected="${esc(mostrarDe(regra).join(','))}"><small class="muted">Os itens do modelo aparecem aqui.</small></div></div></fieldset>`;
  }

  /** Campos do item: peso, item crítico e o construtor de regras. */
  function camposDoItem(index, item = {}) {
    const peso = Number.isInteger(item.peso) ? item.peso : 1;
    const pesos = [1, 2, 3, 4, 5].map((v) => `<option value="${v}" ${v === peso ? 'selected' : ''}>${v === 1 ? '1 · padrão' : v === 5 ? '5 · máximo' : String(v)}</option>`).join('');
    const informativo = INFORMATIVOS.includes(item.tipo || 'conformidade');
    return `<div class="grid-two model-weight" data-model-weight><label class="field-label">Peso na nota<select name="weight${index}" aria-describedby="model-rules-help">${pesos}</select></label><div class="field-label model-critical"><label><input type="checkbox" name="critical${index}" aria-describedby="critical-help-${index}" ${item.critico === true ? 'checked' : ''}>Item crítico</label><small id="critical-help-${index}">Não conforme reprova a visita.</small></div></div>
      <details class="model-rules" data-rule-builder ${condicoesDe(item).length ? 'open' : ''} ${informativo ? 'hidden' : ''}><summary><span>Regras do item</span> <small data-rule-summary></small></summary>${GATILHOS.map((g) => blocoDaRegra(index, g, item)).join('')}</details>
      <p class="dialog-hint model-rules-off" data-rule-off ${informativo ? '' : 'hidden'}>Itens de texto e de foto não têm regras: eles não são conformes nem não conformes.</p>`;
  }

  // Lista de itens que a regra pode mostrar: todos os outros, com o que já
  // estava marcado. Item marcado que saiu do modelo aparece para ser desmarcado.
  // Só as regras abertas desenham a lista: um modelo de 48 itens não ganha
  // milhares de caixas escondidas (a escolha fica em data-selected).
  function atualizarAlvos(form) {
    const linhas = [...form.querySelectorAll('[data-template-row]')];
    const nome = (linha, posicao) => {
      const titulo = String(form.elements[`title${linha.dataset.templateRow}`]?.value || '').trim();
      return `Item ${posicao + 1}${titulo ? ` · ${titulo}` : ''}`;
    };
    linhas.forEach((linha) => {
      const aberta = linha.querySelector('[data-rule-builder]')?.open === true;
      linha.querySelectorAll('[data-rule-targets]').forEach((alvo) => {
        if (!aberta) { alvo.innerHTML = '<small class="muted">Os itens do modelo aparecem aqui.</small>'; return; }
        const marcados = new Set(String(alvo.dataset.selected || '').split(',').filter(Boolean).map(chave));
        const opcoes = linhas.map((outra, posicao) => ({ id: outra.dataset.itemId, rotulo: nome(outra, posicao), outra })).filter((o) => o.outra !== linha);
        const existentes = new Set(opcoes.map((o) => chave(o.id)));
        const sobras = [...marcados].filter((id) => !existentes.has(id));
        alvo.innerHTML = opcoes.length || sobras.length
          ? [...opcoes.map((o) => `<label class="model-rule-check"><input type="checkbox" value="${esc(o.id)}" data-rule-target ${marcados.has(chave(o.id)) ? 'checked' : ''}>${esc(o.rotulo)}</label>`),
            ...sobras.map((id) => `<label class="model-rule-check model-rule-missing"><input type="checkbox" value="${esc(id)}" data-rule-target checked>Item removido do modelo</label>`)].join('')
          : '<small class="muted">Adicione outro item ao modelo para mostrá-lo aqui.</small>';
      });
      resumir(form, linha);
    });
  }

  function regrasDaLinha(form, linha) {
    const index = linha.dataset.templateRow, regras = [];
    for (const gatilho of GATILHOS) {
      const s = SIGLA[gatilho], marcado = (campo) => form.elements[`rule${index}-${s}-${campo}`]?.checked === true;
      const alvo = linha.querySelector(`[data-rule-targets][data-rule-sigla="${s}"]`);
      const mostrarItens = String(alvo?.dataset.selected || '').split(',').filter(Boolean);
      const entao = {};
      if (marcado('foto')) entao.exigirFoto = true;
      if (marcado('comentario')) entao.exigirComentario = true;
      if (marcado('acao')) entao.exigirAcao = true;
      if (mostrarItens.length) entao.mostrarItens = mostrarItens;
      if (Object.keys(entao).length) regras.push({ quando: { resposta: gatilho }, entao });
    }
    return regras;
  }

  function resumir(form, linha) {
    const alvo = linha.querySelector('[data-rule-summary]');
    if (!alvo) return;
    const regras = regrasDaLinha(form, linha);
    alvo.textContent = regras.length ? `· ${regras.map((r) => {
      const e = r.entao, partes = [];
      const exige = rotuloDasExigencias({ foto: e.exigirFoto, comentario: e.exigirComentario, acao: e.exigirAcao });
      if (exige) partes.push(exige);
      if (e.mostrarItens?.length) partes.push(`mostra ${e.mostrarItens.length} ${e.mostrarItens.length === 1 ? 'item' : 'itens'}`);
      return `${r.quando.resposta === 'NAO_CONFORME' ? 'não conforme' : 'conforme'}: ${partes.join(', ')}`;
    }).join(' · ')}` : '· nenhuma';
  }

  /** Liga o construtor de regras ao formulário do editor. */
  function ligarEditor(form, lista) {
    if (!form || !lista) return;
    atualizarAlvos(form);
    lista.addEventListener('change', (event) => {
      const linha = event.target.closest('[data-template-row]');
      if (!linha) return;
      if (event.target.matches('[data-rule-target]')) {
        const alvo = event.target.closest('[data-rule-targets]');
        alvo.dataset.selected = [...alvo.querySelectorAll('[data-rule-target]:checked')].map((c) => c.value).join(',');
      }
      if (event.target.matches('[data-template-type]')) {
        const tipo = event.target.value, informativo = INFORMATIVOS.includes(tipo);
        linha.querySelector('[data-rule-builder]').hidden = informativo;
        linha.querySelector('[data-rule-off]').hidden = !informativo;
        linha.querySelectorAll('[data-rule-gatilho]').forEach((bloco) => { bloco.querySelector('[data-rule-legend]').textContent = rotuloDoGatilho(bloco.dataset.ruleGatilho, tipo); });
      }
      resumir(form, linha);
    });
    // Títulos, inclusão, remoção e ordem mudam a lista de itens que a regra pode mostrar.
    let espera = null;
    lista.addEventListener('input', (event) => { if (event.target.name?.startsWith('title')) { clearTimeout(espera); espera = setTimeout(() => atualizarAlvos(form), 250); } });
    new MutationObserver(() => atualizarAlvos(form)).observe(lista, { childList: true });
    // "toggle" não sobe pela árvore: escuta na captura para desenhar a lista ao abrir as regras.
    lista.addEventListener('toggle', (event) => { if (event.target.matches?.('[data-rule-builder]') && event.target.open) atualizarAlvos(form); }, true);
  }

  /** Lê peso, item crítico e regras de uma linha do editor para dentro do item. */
  function lerItem(form, index, item) {
    const linha = form.querySelector(`[data-template-row="${index}"]`);
    const peso = Number(form.elements[`weight${index}`]?.value || 1);
    if (peso !== 1) item.peso = peso;
    if (form.elements[`critical${index}`]?.checked) item.critico = true;
    if (linha && !INFORMATIVOS.includes(item.tipo)) {
      const regras = regrasDaLinha(form, linha);
      if (regras.length) item.condicoes = regras;
    }
    return item;
  }

  /** Confere o modelo inteiro antes de enviar; o servidor confere de novo. */
  function validarModelo(itens) {
    const problema = problemasDasRegras(itens)[0];
    if (problema) throw new Error(problema.mensagem);
  }

  /** Duplicar troca os ids: as regras passam a apontar para os itens novos. */
  function remapear(originais, copias) {
    const ordem = ordenar(originais), mapa = new Map(ordem.map((o, i) => [chave(o.id), copias[i]?.id]));
    copias.forEach((item) => {
      if (!condicoesDe(item).length) return;
      item.condicoes = condicoesDe(item).map((c) => ({ ...c, entao: { ...c.entao, ...(c.entao?.mostrarItens ? { mostrarItens: c.entao.mostrarItens.map((id) => mapa.get(chave(id)) || id) } : {}) } }));
    });
    return copias;
  }

  // ── Leitura do modelo e das visitas ──────────────────────────────────────
  /** Peso, crítico e regras na lista "Ver itens". */
  function resumoDoItem(item, itens) {
    const selos = [];
    if (Number.isInteger(item.peso) && item.peso !== 1) selos.push(`<span class="status-pill status-info">Peso ${item.peso}</span>`);
    if (item.critico === true) selos.push('<span class="status-pill status-danger" data-critical-item>Item crítico</span>');
    const regras = descreverRegras(item, itens);
    if (!selos.length && !regras.length) return '';
    return `<div class="model-item-rules">${selos.join('')}${regras.map((r) => `<small>${esc(r)}</small>`).join('')}</div>`;
  }

  const criticosDe = (visit) => (Array.isArray(visit?._nota?.criticos) ? visit._nota.criticos.filter(Boolean) : []);
  const motivo = (visit) => { const c = criticosDe(visit); return c.length ? `Reprovada por item crítico: ${c.join(', ')}` : ''; };

  /** Faixa no topo da visita: reprovação por item crítico e nota ponderada. */
  function faixaDaVisita(visit) {
    const nota = visit?._nota;
    if (!nota) return '';
    const partes = [];
    if (criticosDe(visit).length) partes.push(`<div class="callout model-critical" role="status" data-critical-failure><b>${esc(motivo(visit))}.</b> A visita fica na faixa Crítica, qualquer que seja o percentual.</div>`);
    if (nota.ponderado) partes.push(`<p class="dialog-hint" data-weighted-score>Nota ponderada pelo peso dos itens: ${esc(String(nota.percentual))}%.</p>`);
    return partes.join('');
  }

  function seloDaRotina(visit) {
    return criticosDe(visit).length ? ` <span class="status-pill status-danger" title="${esc(motivo(visit))}" data-critical-failure>Reprovada por item crítico</span>` : '';
  }

  /** Sub-itens que nenhuma regra abriu saem do preenchimento e da contagem de pendentes. */
  function semOcultos(visit, itens) {
    const ocultos = new Set((visit?._nota?.ocultos || []).map(chave));
    return ocultos.size ? itens.filter((i) => i.extra || !ocultos.has(chave(i.id))) : itens;
  }

  /** Aviso do item no preenchimento pelo portal. */
  function avisoDoItem(visit, itemId, itensDoModelo) {
    const item = (itensDoModelo || []).find((i) => chave(i.id) === chave(itemId));
    if (!item) return '';
    const linhas = [];
    if (item.critico === true) linhas.push('<b>Item crítico:</b> não conforme reprova a visita.');
    descreverRegras(item, itensDoModelo).forEach((r) => linhas.push(esc(r)));
    const exige = rotuloDasExigencias(visit?._nota?.exigencias?.[item.id]);
    if (exige) linhas.push(`<b>A resposta registrada exige ${esc(exige)}.</b> Foto e apontamento são registrados no aplicativo; a visita não encerra sem eles.`);
    return linhas.length ? `<div class="model-item-rules" data-item-rules>${linhas.map((l) => `<small>${l}</small>`).join('')}</div>` : '';
  }

  const reprovadas = (visits) => (visits || []).filter((v) => criticosDe(v).length);

  /** Cartão da tela de relatórios. */
  function cartaoDoRelatorio(visits) {
    const lista = reprovadas(visits);
    if (!lista.length) return '';
    return `<section class="card card-pad" style="margin-top:14px" data-critical-report><div class="card-heading"><div><span class="card-kicker">Itens críticos</span><h2>Visitas reprovadas por item crítico</h2></div><span class="status-pill status-danger">${lista.length}</span></div><div class="row-list">${lista.map((v) => `<div class="list-row"><i class="list-icon warn"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg></i><div><b>${esc(v.name)} · ${esc(v.unit)}</b><small>${esc(motivo(v))}${Number.isFinite(v.score) ? ` · nota ${esc(String(v.score))}%` : ''}</small></div></div>`).join('')}</div></section>`;
  }

  /** Seção do "Relatório da unidade" em PDF e impressão. */
  function secoesDoRelatorio(visits) {
    const lista = reprovadas(visits);
    if (!lista.length) return [];
    return [{
      titulo: `Visitas reprovadas por item crítico (${lista.length})`,
      nota: 'Item crítico não conforme reprova a visita, qualquer que seja o percentual.',
      colunas: [{ titulo: 'Data', largura: 1 }, { titulo: 'Unidade', largura: 1.5 }, { titulo: 'Modelo', largura: 1.6 }, { titulo: 'Nota', largura: 0.7 }, { titulo: 'Reprovada por item crítico', largura: 2.6 }],
      linhas: lista.map((v) => ({ celulas: [v._date ? v._date.split('-').reverse().join('/') : '', v.unit || '', v.name || '', Number.isFinite(v.score) ? `${v.score}%` : '—', criticosDe(v).join(', ')], destaque: true })),
      colunaDestaque: 4
    }];
  }

  Object.defineProperty(window, 'BopraModelosRegras', {
    value: Object.freeze({
      regras: Object.freeze({ avaliarCondicoes, notaDaVisita, problemasDasRegras, cicloDasRegras, descreverRegras }),
      explicacao, camposDoItem, ligarEditor, lerItem, validarModelo, remapear,
      resumoDoItem, faixaDaVisita, seloDaRotina, semOcultos, avisoDoItem, cartaoDoRelatorio, secoesDoRelatorio
    }),
    writable: false, configurable: false
  });
})();
