(() => {
  const buttons = [...document.querySelectorAll('[data-view]')];
  const labels = {dashboard:'Visão geral',routines:'Rotinas e check-ins',issues:'Não conformidades',actions:'Plano de ação',agenda:'Agenda',reports:'Relatórios',units:'Unidades',checklists:'Modelos e documentos',labels:'Etiquetas'};
  function show(view, scrollToMain = true) {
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
    history.replaceState(null, '', `#${view}`);
    if (scrollToMain && window.innerWidth < 650) document.getElementById('demo-main').scrollIntoView({block:'start'});
  }
  buttons.forEach(button => button.addEventListener('click', () => show(button.dataset.view)));
  document.querySelectorAll('[data-jump]').forEach(button => button.addEventListener('click', () => show(button.dataset.jump)));
  const unitSearch = document.getElementById('unit-search');
  const unitStatus = document.getElementById('unit-status');
  function filterUnits() {
    const query = unitSearch.value.trim().toLocaleLowerCase('pt-BR');
    let shown = 0;
    document.querySelectorAll('.unit-card').forEach(card => {
      const match = card.dataset.name.includes(query) && (unitStatus.value === 'all' || card.dataset.status === unitStatus.value);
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
      item.setAttribute('aria-selected', String(selected));
    });
    document.querySelectorAll('.library-card').forEach(card => card.hidden = tab.dataset.library !== 'all' && card.dataset.kind !== tab.dataset.library);
  }));
  const libraryTabs = [...document.querySelectorAll('[data-library]')];
  libraryTabs.forEach((tab, index) => tab.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? libraryTabs.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + libraryTabs.length) % libraryTabs.length;
    libraryTabs[next].focus();
    libraryTabs[next].click();
  }));
  const initial = location.hash.slice(1);
  if (labels[initial]) show(initial, false);
  window.addEventListener('hashchange', () => {
    const view = location.hash.slice(1);
    if (labels[view]) show(view, false);
  });
  document.getElementById('demo-print').addEventListener('click', () => window.print());
})();
