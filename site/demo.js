(() => {
  if (new URLSearchParams(location.search).get('embed') === '1') document.body.classList.add('embed-mode');
  const buttons = [...document.querySelectorAll('[data-view]')];
  const labels = {dashboard:'Visão geral',routines:'Rotinas e check-ins',issues:'Não conformidades',actions:'Plano de ação',agenda:'Agenda',reports:'Relatórios',units:'Unidades',checklists:'Modelos e documentos',labels:'Etiquetas'};
  function show(view, scrollToMain = true, moveFocus = true) {
    if (!Object.prototype.hasOwnProperty.call(labels, view)) return;
    buttons.forEach(button => {
      const active = button.dataset.view === view;
      button.classList.toggle('active', active);
      if (active) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    document.querySelectorAll('.view').forEach(section => {
      const active = section.id === `view-${view}`;
      section.hidden = !active;
      section.classList.toggle('active', active);
    });
    document.getElementById('crumb-current').textContent = labels[view];
    const heading = document.querySelector(`#view-${view} h1`);
    if (moveFocus && heading) { heading.tabIndex = -1; heading.focus({preventScroll:true}); }
    history.replaceState(null, '', `#${view}`);
    if (scrollToMain && window.innerWidth < 650) document.getElementById('demo-main').scrollIntoView({block:'start'});
  }
  buttons.forEach(button => button.addEventListener('click', () => show(button.dataset.view)));
  document.querySelectorAll('[data-jump]').forEach(button => button.addEventListener('click', () => show(button.dataset.jump)));
  const unitSearch = document.getElementById('unit-search');
  const unitStatus = document.getElementById('unit-status');
  function filterUnits() {
    const normalizeText = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
    const query = normalizeText(unitSearch.value.trim());
    let shown = 0;
    document.querySelectorAll('.unit-card').forEach(card => {
      const match = normalizeText(card.dataset.name).includes(query) && (unitStatus.value === 'all' || card.dataset.status === unitStatus.value);
      card.hidden = !match;
      if (match) shown++;
    });
    document.getElementById('unit-empty').hidden = shown > 0;
  }
  unitSearch.addEventListener('input', filterUnits);
  unitStatus.addEventListener('change', filterUnits);
  document.getElementById('action-filter').addEventListener('change', event => {
    document.querySelectorAll('.action-row').forEach(row => row.hidden = event.target.value !== 'all' && row.dataset.status !== event.target.value);
  });
  document.querySelectorAll('[data-library]').forEach(tab => tab.addEventListener('click', () => {
    document.querySelectorAll('[data-library]').forEach(item => {
      const selected = item === tab;
      item.classList.toggle('active', selected);
      item.setAttribute('aria-pressed', String(selected));
    });
    document.querySelectorAll('.library-card').forEach(card => card.hidden = tab.dataset.library !== 'all' && card.dataset.kind !== tab.dataset.library);
  }));
  const initial = location.hash.slice(1);
  if (Object.prototype.hasOwnProperty.call(labels, initial)) show(initial, false, false);
  window.addEventListener('hashchange', () => {
    const view = location.hash.slice(1);
    if (Object.prototype.hasOwnProperty.call(labels, view)) show(view, false, false);
    else show('dashboard', false, false);
  });
  document.getElementById('demo-print').addEventListener('click', () => window.print());
})();
