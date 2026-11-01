// Idioma do portal (fase 1 do espanhol).
//
// De onde vem o idioma:
// - com a conta aberta, do servidor: a escolha da pessoa ou, sem ela, o padrão
//   da empresa (api/src/paises.js). Vale em qualquer computador ou celular;
// - antes de entrar e na demonstração: ?lang, a última escolha neste
//   navegador ('bopra-idioma', a mesma da tela de entrada) ou o do navegador.
// O idioma só muda os textos. O que fica liberado vem do país da empresa.
//
// Como traduz: o portal monta as telas em português, e esta camada troca os
// textos fixos da interface pelo espanhol do dicionário (i18n-es.js), nos nós
// de texto e nos atributos placeholder, aria-label e title. Um observador
// acompanha o que as telas redesenham, as janelas e os avisos. O que a pessoa
// digitou (campos de formulário) nunca é tocado, e só entra a frase inteira do
// dicionário ou um dos formatos fixos de padroes: nome de unidade, produto ou
// pessoa não é tradução de nada.
(function () {
  'use strict';
  const CHAVE = 'bopra-idioma';
  const ATRIBUTOS = ['placeholder', 'aria-label', 'title'];
  const PULAR = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'CODE', 'PRE']);
  let idioma = 'pt-BR';
  const ouvintes = new Set();
  // Texto original em português de cada nó traduzido, para voltar a ele.
  const originalDoNo = new WeakMap();
  const originalDoAtributo = new WeakMap();

  const normalizar = (v) => (v === 'es' ? 'es' : 'pt-BR');
  const curto = (v) => (v === 'es' ? 'es' : 'pt');

  function dicionario() {
    const d = window.BopraI18nEs;
    if (!d) return null;
    // O dicionário vem em vários arquivos (i18n-es*.js), que juntam as frases
    // em BopraI18nEs.textos: o índice sem maiúsculas é refeito quando cresce.
    const total = Object.keys(d.textos).length;
    if (!d._minusculas || d._total !== total) {
      d._minusculas = new Map(Object.entries(d.textos).map(([pt, es]) => [pt.toLocaleLowerCase('pt-BR'), es]));
      d._total = total;
    }
    return d;
  }

  // Tradução de uma frase inteira; null quando não há.
  function traduzir(texto) {
    if (idioma !== 'es') return null;
    const d = dicionario();
    if (!d) return null;
    const limpo = texto.trim();
    if (!limpo) return null;
    let es = Object.hasOwn(d.textos, limpo) ? d.textos[limpo] : null;
    if (es === null) {
      // Cabeçalhos de tabela vêm em maiúsculas pelo CSS ou pelo texto.
      const minusculo = d._minusculas.get(limpo.toLocaleLowerCase('pt-BR'));
      if (minusculo !== undefined) es = limpo === limpo.toLocaleUpperCase('pt-BR') && /\p{L}/u.test(limpo) ? minusculo.toLocaleUpperCase('es') : minusculo;
    }
    if (es === null) {
      for (const [padrao, troca] of d.padroes) {
        if (padrao.test(limpo)) { es = limpo.replace(padrao, troca); break; }
      }
    }
    if (es === null || es === limpo) return null;
    // Mantém os espaços em volta (o HTML junta nós de texto com eles).
    return texto.replace(limpo, es);
  }

  function traduzirNoDeTexto(no) {
    const pai = no.parentElement;
    if (!pai || PULAR.has(pai.tagName) || pai.closest('[data-sem-traducao],#login-screen')) return;
    const salvo = originalDoNo.get(no);
    // O texto mudou desde a última tradução: a tela redesenhou este nó.
    const original = salvo && (no.nodeValue === salvo.es || no.nodeValue === salvo.pt) ? salvo.pt : no.nodeValue;
    if (idioma !== 'es') {
      if (salvo && no.nodeValue === salvo.es) no.nodeValue = salvo.pt;
      originalDoNo.delete(no);
      return;
    }
    const es = traduzir(original);
    if (es === null) { originalDoNo.delete(no); return; }
    originalDoNo.set(no, { pt: original, es });
    if (no.nodeValue !== es) no.nodeValue = es;
  }

  function traduzirAtributos(el) {
    if (el.closest('[data-sem-traducao],#login-screen')) return;
    let salvos = originalDoAtributo.get(el);
    for (const nome of ATRIBUTOS) {
      if (!el.hasAttribute(nome)) continue;
      const atual = el.getAttribute(nome);
      const salvo = salvos?.[nome];
      const original = salvo && (atual === salvo.es || atual === salvo.pt) ? salvo.pt : atual;
      if (idioma !== 'es') { if (salvo && atual === salvo.es) el.setAttribute(nome, salvo.pt); continue; }
      const es = traduzir(original);
      if (es === null) continue;
      salvos ??= {};
      salvos[nome] = { pt: original, es };
      if (atual !== es) el.setAttribute(nome, es);
    }
    if (salvos) originalDoAtributo.set(el, salvos);
  }

  function traduzirArvore(raiz) {
    if (!raiz) return;
    if (raiz.nodeType === Node.TEXT_NODE) { traduzirNoDeTexto(raiz); return; }
    if (raiz.nodeType !== Node.ELEMENT_NODE) return;
    if (PULAR.has(raiz.tagName)) { traduzirAtributos(raiz); return; }
    traduzirAtributos(raiz);
    const caminhante = document.createTreeWalker(raiz, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let no = caminhante.nextNode(); no; no = caminhante.nextNode()) {
      if (no.nodeType === Node.TEXT_NODE) traduzirNoDeTexto(no);
      else traduzirAtributos(no);
    }
  }

  let observador = null;
  function observar() {
    if (observador || !document.body) return;
    observador = new MutationObserver((mudancas) => {
      if (idioma !== 'es') return;
      for (const m of mudancas) {
        if (m.type === 'childList') m.addedNodes.forEach(traduzirArvore);
        else if (m.type === 'characterData') traduzirNoDeTexto(m.target);
        else if (m.type === 'attributes' && ATRIBUTOS.includes(m.attributeName)) traduzirAtributos(m.target);
      }
    });
    observador.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATRIBUTOS });
  }

  function lerSalvo() {
    try { return localStorage.getItem(CHAVE); } catch { return null; }
  }
  function salvarLocal(v) {
    try { localStorage.setItem(CHAVE, curto(v)); } catch { /* navegador sem armazenamento: vale só nesta página */ }
  }

  function definir(novo, { lembrar = true } = {}) {
    const anterior = idioma;
    idioma = normalizar(novo === 'pt' ? 'pt-BR' : novo);
    if (lembrar) salvarLocal(idioma);
    document.documentElement.lang = idioma === 'es' ? 'es' : 'pt-BR';
    document.querySelectorAll('[data-portal-idioma]').forEach((b) => b.setAttribute('aria-pressed', String(normalizar(b.dataset.portalIdioma) === idioma)));
    traduzirArvore(document.getElementById('portal-screen'));
    traduzirArvore(document.getElementById('form-dialog'));
    if (anterior !== idioma) ouvintes.forEach((fn) => { try { fn(idioma); } catch { /* um ouvinte com erro não impede os outros */ } });
    return idioma;
  }

  // Idioma de antes de entrar: ?lang, a escolha salva ou o do navegador.
  function inicial() {
    const pedido = new URLSearchParams(location.search).get('lang');
    const salvo = lerSalvo();
    return normalizar(pedido || salvo || ((navigator.language || '').toLowerCase().startsWith('es') ? 'es' : 'pt-BR'));
  }

  // Frase avulsa montada no JavaScript (avisos, mensagens de erro).
  function t(texto) {
    return traduzir(String(texto)) ?? String(texto);
  }

  window.BopraI18n = Object.freeze({
    idioma: () => idioma,
    // Locale dos formatos de data e número.
    locale: () => (idioma === 'es' ? 'es' : 'pt-BR'),
    inicial,
    definir,
    t,
    traduzirArvore,
    aoMudar: (fn) => { ouvintes.add(fn); return () => ouvintes.delete(fn); },
    iniciar() { observar(); return definir(inicial(), { lembrar: false }); },
  });
})();
