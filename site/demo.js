(() => {
  const buttons = [...document.querySelectorAll('[data-view]')];
  const labels = {dashboard:'Visão geral',routines:'Rotinas e check-ins',issues:'Não conformidades',reports:'Relatórios',labels:'Etiquetas'};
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
  const initial = location.hash.slice(1);
  if (labels[initial]) show(initial, false);
  document.getElementById('demo-print').addEventListener('click', () => window.print());
})();
