(() => {
  'use strict';
  const script = document.currentScript;
  const surface = document.querySelector('#portal-screen') ? 'portal' : 'landing';
  const asset = new URL('bopra-mascot.png', script.src).href;
  const celebrateAsset = new URL('bopra-mascot-celebrate.png', script.src).href;
  const celebrationPreload = new Image(); celebrationPreload.src = celebrateAsset;
  const storage = { get(key) { try { return localStorage.getItem(key); } catch { return null; } }, set(key, value) { try { localStorage.setItem(key, value); } catch {} } };
  const preference = `bopra-broto:${surface}:v1`;
  // Só a landing tem versão em espanhol; o portal segue em português.
  const es = surface === 'landing' && /^es\b/i.test(document.documentElement.lang || '');
  const ui = es ? { aside: 'Consejos de Broto', kicker: 'BROTO · COMPAÑERO DE BOPRA', closeTips: 'Cerrar consejos de Broto', openTips: 'Abrir consejos de Broto', prefs: 'Consejos de navegación', drag: 'Haz clic para abrir consejos o arrastra a Broto a otra esquina', hello: 'Saludar', helloBack: '¡Hola! Aquí estoy cuando me necesites.', pause: 'Pausar movimiento', resume: 'Activar movimiento' }
    : { aside: 'Dicas do Broto', kicker: 'BROTO · COMPANHEIRO DO BOPRA', closeTips: 'Fechar dicas do Broto', openTips: 'Abrir dicas do Broto', prefs: 'Dicas de navegação', drag: 'Clique para abrir dicas ou arraste o Broto para outro canto', hello: 'Mandar um oi', helloBack: 'Oi! Quando precisar, estou por aqui.', pause: 'Pausar movimento', resume: 'Ativar movimento' };
  let context = { surface, route: surface === 'portal' ? 'login' : location.hash.slice(1), availableRoutes: [], active: surface !== 'portal' };
  let automaticTimer, reactionTimer, tuckFrame = 0;
  const unavailable = () => widget.hidden || widget.classList.contains('is-obstructed');
  const widget = document.createElement('aside'); widget.className = 'broto-widget'; widget.setAttribute('aria-label', ui.aside);
  widget.innerHTML = `<section class="broto-panel" id="broto-panel" hidden role="dialog" aria-labelledby="broto-title" aria-describedby="broto-copy"><div class="broto-panel-head"><div><p class="broto-kicker">${ui.kicker}</p><h2 class="broto-title" id="broto-title"></h2></div><button class="broto-close" type="button" aria-label="${ui.closeTips}">×</button></div><p class="broto-copy" id="broto-copy"></p><div class="broto-actions"></div><p class="broto-feedback" role="status" aria-live="polite"></p><div class="broto-preferences"><span>${ui.prefs}</span><button class="broto-pause" type="button"></button></div></section><button class="broto-launcher" type="button" aria-label="${ui.openTips}" aria-expanded="false" aria-controls="broto-panel"><img class="broto-sprite" src="${asset}" alt="" width="76" height="76" draggable="false"><span class="broto-name">Broto</span></button>`;
  document.body.append(widget); document.body.classList.add(`broto-surface-${surface}`);
  const panel = widget.querySelector('.broto-panel'), launcher = widget.querySelector('.broto-launcher'), sprite = widget.querySelector('.broto-sprite'), close = widget.querySelector('.broto-close'), title = widget.querySelector('.broto-title'), copy = widget.querySelector('.broto-copy'), actions = widget.querySelector('.broto-actions'), feedback = widget.querySelector('.broto-feedback'), pause = widget.querySelector('.broto-pause');
  launcher.title = ui.drag;
  const hints = {
    dashboard: ['Um bom começo para o dia', 'Abra uma área para conferir os registros da unidade. Seu acesso acompanha as permissões da sua conta.', ['routines', 'temperatures', 'lots']],
    routines: ['Uma visita, passo a passo', 'Confira a unidade e a visita antes de continuar o checklist. Use as observações para dar contexto a cada resposta.', ['issues', 'agenda']],
    issues: ['Dê contexto ao que encontrou', 'Consulte a ocorrência e seu histórico para acompanhar o próximo passo.', ['actions', 'routines']],
    actions: ['Do apontamento ao desfecho', 'Acompanhe a etapa, o responsável e o prazo de cada ação.', ['issues', 'agenda']],
    agenda: ['Deixe o próximo passo à vista', 'Confira data, horário e unidade antes de organizar uma atividade.', ['routines', 'units']],
    reports: ['Um recorte que faça sentido', 'Use os filtros de período e unidade para consultar os registros disponíveis.', ['routines', 'issues']],
    lots: ['O prazo acompanha o preparo', 'Confira conservação, preparo e validade antes de usar um lote. Registre baixas com o motivo correto.', ['products', 'temperatures']],
    temperatures: ['Cada leitura no seu equipamento', 'Confira o equipamento e sua faixa cadastrada. O histórico ajuda a acompanhar os desvios.', ['lots', 'actions']],
    documents: ['Documentos fáceis de encontrar', 'Consulte a versão e o vencimento. A disponibilidade de anexos aparece na própria área.', ['units', 'agenda']],
    units: ['Tudo começa pela unidade', 'O contexto selecionado acompanha os registros. Revise os acessos ao organizar sua equipe.', ['team', 'dashboard']],
    products: ['Uma ficha com contexto', 'Confira rendimento, ingredientes e versão antes de consultar uma preparação.', ['lots', 'units']],
    team: ['Cada pessoa, com seu acesso', 'Cadastre membros e escolha perfil, unidades e módulos. Os limites disponíveis aparecem nesta área.', ['units', 'dashboard']]
  };
  const labels = { dashboard: 'Ver visão geral', routines: 'Abrir visitas', issues: 'Ver ocorrências', actions: 'Abrir plano de ação', agenda: 'Abrir agenda', reports: 'Ver relatórios', lots: 'Consultar validades', temperatures: 'Ver temperaturas', documents: 'Abrir documentos', units: 'Ver unidades', products: 'Ver fichas técnicas', team: 'Abrir equipe' };
  function action(label, destination, portalRoute = false) {
    const node = document.createElement(portalRoute ? 'button' : 'a'); node.className = 'broto-action'; node.textContent = label;
    if (portalRoute) { node.type = 'button'; node.addEventListener('click', () => { dismiss(false); window.dispatchEvent(new CustomEvent('bopra:navigate', { detail: { route: destination } })); }); }
    else { node.href = destination; node.addEventListener('click', () => dismiss(false)); }
    actions.append(node);
  }
  function render() {
    actions.replaceChildren(); feedback.textContent = '';
    if (surface === 'landing') {
      if (es) {
        title.textContent = context.route === 'planos' ? 'Encuentra tu punto de partida' : 'Tu rutina, con más claridad';
        copy.textContent = 'Soy Broto. Te muestro los planes y cómo sumarte al acceso anticipado de Bopra en español. Empieza por lo que tenga sentido para tu operación.';
        action('Ver los planes', '#planos'); action('Unirme al acceso anticipado', '#contato');
      } else {
      title.textContent = context.route === 'planos' ? 'Encontre seu ponto de partida' : 'Sua rotina, com mais clareza';
      copy.textContent = 'Sou o Broto. Posso te mostrar os planos e o caminho para conhecer o Bopra. Comece pelo que faz sentido para sua operação.';
      action('Conhecer os planos', '#planos'); action('Entrar no portal', 'portal/index.html');
      }
      } else if (!context.active) {
        const demoOnly = window.BopraDeployment?.demoOnly === true;
        title.textContent = demoOnly ? 'Conheça o Bopra por dentro' : 'Vamos entrar no Bopra?';
        copy.textContent = demoOnly ? 'Sou o Broto. Entre na demonstração e explore sua próxima rotina com dados fictícios, sem cadastro.' : 'Sou o Broto. Use seu e-mail e senha para entrar. Se precisar, a recuperação está aqui no portal.';
        action(demoOnly ? 'Entrar na demonstração' : 'Recuperar minha senha', demoOnly ? 'demo' : 'recovery', true); action('Conhecer os planos', '../index.html#planos');
    } else {
      const hint = hints[context.route] || hints.dashboard; title.textContent = hint[0]; copy.textContent = hint[1];
      hint[2].filter(route => context.availableRoutes.includes(route)).slice(0, 2).forEach(route => action(labels[route], route, true));
    }
    const greeting = document.createElement('button'); greeting.type = 'button'; greeting.className = 'broto-action'; greeting.textContent = ui.hello;
    greeting.addEventListener('click', () => { react('is-success'); feedback.textContent = ui.helloBack; }); actions.append(greeting);
    updatePause();
    if (!panel.hidden) positionPanel();
  }
  function updatePause() { const paused = storage.get(preference + ':paused') === 'true'; widget.classList.toggle('is-paused', paused); pause.textContent = paused ? ui.resume : ui.pause; pause.setAttribute('aria-pressed', String(paused)); }
  function react(kind) { clearTimeout(reactionTimer); widget.classList.remove('is-reacting', 'is-success'); sprite.src = kind === 'is-success' ? celebrateAsset : asset; void launcher.offsetWidth; widget.classList.add(kind); reactionTimer = setTimeout(() => { widget.classList.remove(kind); sprite.src = asset; }, 900); }
  function positionPanel() {
    if (panel.hidden || unavailable()) return;
    const viewport = window.visualViewport, left = viewport?.offsetLeft || 0, top = viewport?.offsetTop || 0, width = viewport?.width || innerWidth, height = viewport?.height || innerHeight;
    const button = launcher.getBoundingClientRect(), panelWidth = Math.min(innerWidth <= 600 ? 320 : 330, width - 28);
    panel.style.width = `${panelWidth}px`; panel.style.right = 'auto'; panel.style.bottom = 'auto';
    panel.style.left = `${Math.max(left + 14, Math.min(button.right - panelWidth, left + width - panelWidth - 14))}px`;
    const above = button.top - top - 28, below = top + height - button.bottom - 28, openAbove = above >= below;
    panel.style.maxHeight = `${Math.max(80, Math.min(480, openAbove ? above : below))}px`;
    // Measure after constraining width/height; the panel is anchored independently
    // of the draggable button, including at the middle and corners of the screen.
    const panelHeight = panel.getBoundingClientRect().height;
    const desiredTop = openAbove ? button.top - panelHeight - 14 : button.bottom + 14;
    panel.style.top = `${Math.max(top + 14, Math.min(desiredTop, top + height - panelHeight - 14))}px`;
  }
  function open(manual = true) { clearTimeout(automaticTimer); widget.classList.remove('is-tucked', 'is-away'); render(); panel.hidden = false; positionPanel(); launcher.setAttribute('aria-expanded', 'true'); launcher.setAttribute('aria-label', ui.closeTips); if (manual) close.focus({ preventScroll: true }); }
  function dismiss(restoreFocus = true) { clearTimeout(automaticTimer); panel.hidden = true; launcher.setAttribute('aria-expanded', 'false'); launcher.setAttribute('aria-label', ui.openTips); storage.set(preference + ':dismissed', 'true'); scheduleTuck(); if (restoreFocus) launcher.focus({ preventScroll: true }); }
  let drag = null, suppressClick = false, movedPosition = null;
  function place(left, top) {
    const viewport = window.visualViewport, bounds = widget.getBoundingClientRect();
    const safeLeft = viewport?.offsetLeft || 0, safeTop = viewport?.offsetTop || 0, width = viewport?.width || innerWidth, height = viewport?.height || innerHeight;
    const x = Math.max(safeLeft + 12, Math.min(left, safeLeft + width - bounds.width - 12)), y = Math.max(safeTop + 12, Math.min(top, safeTop + height - bounds.height - 12));
    widget.style.right = `${Math.max(12, innerWidth - x - bounds.width)}px`; widget.style.bottom = `${Math.max(12, innerHeight - y - bounds.height)}px`;
    movedPosition = { x: x / innerWidth, y: y / innerHeight };
    positionPanel();
  }
  launcher.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    const bounds = widget.getBoundingClientRect(); drag = { id: event.pointerId, startX: event.clientX, startY: event.clientY, left: bounds.left, top: bounds.top, moved: false }; launcher.setPointerCapture(event.pointerId);
  });
  launcher.addEventListener('pointermove', event => {
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.startX, dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 8) return;
    if (!drag.moved) { drag.moved = true; if (!panel.hidden) dismiss(false); widget.classList.remove('is-tucked', 'is-away'); widget.classList.add('is-walking'); }
    place(drag.left + dx, drag.top + dy);
  });
  function endDrag(event) {
    if (!drag || event.pointerId !== drag.id) return;
    if (drag.moved) { suppressClick = true; storage.set(preference + ':position', JSON.stringify(movedPosition)); setTimeout(() => { suppressClick = false; }, 300); }
    widget.classList.remove('is-walking'); if (launcher.hasPointerCapture(event.pointerId)) launcher.releasePointerCapture(event.pointerId); drag = null; scheduleTuck();
  }
  launcher.addEventListener('pointerup', endDrag); launcher.addEventListener('pointercancel', endDrag);
  launcher.addEventListener('click', event => { if (suppressClick && event.detail !== 0) return; react('is-reacting'); if (panel.hidden) open(); else dismiss(); });
  document.querySelectorAll('[data-broto-open]').forEach(button => button.addEventListener('click', () => { react('is-reacting'); open(); }));
  close.addEventListener('click', () => dismiss()); pause.addEventListener('click', () => { storage.set(preference + ':paused', String(storage.get(preference + ':paused') !== 'true')); updatePause(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && !panel.hidden && !unavailable()) { event.preventDefault(); dismiss(); } });
  document.addEventListener('pointerdown', event => { if (!panel.hidden && !widget.contains(event.target)) dismiss(false); });
  window.addEventListener('bopra:context', event => { const value = event.detail; if (!value || value.surface !== surface) return; context = { ...context, ...value }; if (!panel.hidden) render(); });
  window.addEventListener('hashchange', () => { if (surface !== 'landing') return; context.route = location.hash.slice(1); if (!panel.hidden) render(); });
  window.addEventListener('bopra:success', event => { if (surface !== 'portal' || !context.active || unavailable()) return; react('is-success'); if (!panel.hidden && typeof event.detail?.message === 'string') feedback.textContent = event.detail.message.slice(0, 240); });
  function obstruction() {
    const keyboard = window.visualViewport && window.visualViewport.height < window.innerHeight * .72;
    const blocked = Boolean(document.querySelector('dialog[open]')) || document.body.classList.contains('menu-open') || keyboard;
    // Classe própria: o atributo hidden fica para quem usa a página esconder o Broto.
    widget.classList.toggle('is-obstructed', Boolean(blocked)); if (blocked && !panel.hidden) dismiss(false);
    scheduleTuck();
  }
  // O Broto não cobre texto: sobre área livre fica inteiro; com texto embaixo, recolhe-se numa aba na borda;
  // se até a aba tocaria texto, sai de vista (segue no Tab). Volta inteiro com o mouse, o foco ou as dicas abertas.
  const media = 'img,svg,canvas,video,iframe,input,select,textarea';
  const meets = (a, b) => a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
  function textUnder(area) {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, { acceptNode(node) {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      if (node === widget || node.hidden) return NodeFilter.FILTER_REJECT;
      const box = node.getBoundingClientRect();
      if (box.width && box.height && !meets(box, area)) return NodeFilter.FILTER_REJECT;
      return node.matches(media) && box.width && box.height ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    } });
    const range = document.createRange();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType === Node.ELEMENT_NODE) return true;
      // Texto não renderizado (resposta de <details> fechado, visibility:hidden) não conta.
      if (node.parentElement.checkVisibility ? !node.parentElement.checkVisibility({ visibilityProperty: true }) : getComputedStyle(node.parentElement).visibility === 'hidden') continue;
      range.selectNodeContents(node);
      if ([...range.getClientRects()].some(box => meets(box, area))) return true;
    }
    return false;
  }
  function updateTuck() {
    tuckFrame = 0; if (unavailable()) return;
    const box = widget.getBoundingClientRect(), left = box.left + box.width / 2 < innerWidth / 2;
    // Mesma geometria do CSS: translateX(±64%) scale(.6), recortada pela janela.
    const center = box.left + box.width / 2 + (left ? -.64 : .64) * box.width, middle = box.top + box.height / 2;
    const tab = { left: Math.max(0, center - box.width * .3), right: Math.min(innerWidth, center + box.width * .3), top: middle - box.height * .3, bottom: middle + box.height * .3 };
    const free = !panel.hidden || drag || !textUnder(box), tucked = !free, away = tucked && textUnder(tab);
    widget.classList.toggle('is-tuck-left', left); widget.classList.toggle('is-tucked', tucked); widget.classList.toggle('is-away', away);
  }
  function scheduleTuck() { if (!tuckFrame) tuckFrame = requestAnimationFrame(updateTuck); }
  // A troca de área no portal anima a entrada do conteúdo; confere de novo quando ele assenta.
  function scheduleTuckAfterRender() { scheduleTuck(); setTimeout(scheduleTuck, 450); }
  document.addEventListener('scroll', scheduleTuck, { capture: true, passive: true });
  window.addEventListener('hashchange', scheduleTuckAfterRender); window.addEventListener('bopra:context', scheduleTuckAfterRender); window.addEventListener('load', scheduleTuck);
  new MutationObserver(obstruction).observe(document.body, { attributes: true, subtree: true, attributeFilter: ['open', 'class'] });
  window.visualViewport?.addEventListener('resize', () => { obstruction(); positionPanel(); }); obstruction(); render();
  try { const saved = JSON.parse(storage.get(preference + ':position')); if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y) && saved.x >= 0 && saved.x <= 1 && saved.y >= 0 && saved.y <= 1) place(saved.x * innerWidth, saved.y * innerHeight); } catch {}
  window.addEventListener('resize', () => { if (movedPosition && !unavailable()) place(movedPosition.x * innerWidth, movedPosition.y * innerHeight); positionPanel(); scheduleTuck(); });
  // Abertura automática só no site em tela larga: no celular e no login o painel cobria o conteúdo principal.
  const roomy = window.matchMedia('(min-width: 720px)').matches;
  if (surface === 'landing' && roomy && storage.get(preference + ':seen') !== 'true' && storage.get(preference + ':dismissed') !== 'true') {
    storage.set(preference + ':seen', 'true');
    automaticTimer = setTimeout(() => { if (!unavailable()) { open(false); automaticTimer = setTimeout(() => dismiss(false), 10000); } }, 2400);
  }
})();
