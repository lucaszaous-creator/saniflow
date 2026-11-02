// Treinamentos > Como usar o Bopra: vídeos de cerca de 50 s que ensinam a usar
// o portal, área por área.
//
// O catálogo vem de dados/tutoriais.json, escrito pela produção dos vídeos
// (tutoriais/renderizar.mjs): título, trilha, área do portal, duração,
// capítulos e os arquivos (mp4, capa e legendas em WebVTT). Cada pessoa vê só
// os vídeos das áreas que o perfil dela abre.
//
// O player abre na janela do portal, com legenda ligada, capítulos clicáveis e
// "Fazer agora", que leva à área do vídeo e mostra o guia passo a passo dela
// (guia.js). O "assistido" é uma conveniência deste navegador (localStorage por
// pessoa); não é registro de capacitação, que continua na aba Cursos da equipe.
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ARQUIVO = 'dados/tutoriais.json?v=20261102-1';
  const minutos = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const duracao = s => s < 60 ? `${Math.round(s)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
  const ICONE_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z"/></svg>';

  function create({ dialog, podeVer, abrirArea, pessoa, onChanged }) {
    let catalogo = null, carregando = false, falha = '';

    const chave = () => `bopra:tutoriais-assistidos:${pessoa()}`;
    function assistidos() { try { return JSON.parse(localStorage.getItem(chave()) || '{}') || {}; } catch { return {}; } }
    function marcarAssistido(id) {
      try { const a = assistidos(); if (a[id]) return; a[id] = new Date().toISOString(); localStorage.setItem(chave(), JSON.stringify(a)); }
      catch { /* armazenamento bloqueado: o selo some ao recarregar, o vídeo continua */ }
    }

    async function carregar() {
      if (carregando || catalogo) return;
      carregando = true;
      try {
        const r = await fetch(ARQUIVO, { credentials: 'same-origin' });
        if (!r.ok) throw new Error('Não foi possível carregar os vídeos.');
        catalogo = await r.json(); falha = '';
      } catch (error) { falha = error.message || 'Não foi possível carregar os vídeos.'; }
      finally { carregando = false; onChanged(); }
    }

    const visiveis = () => (catalogo?.videos || []).filter(v => podeVer(v.area));

    function render() {
      if (falha) return `<div class="callout" role="alert">${esc(falha)} <button class="button button-secondary button-small" type="button" data-tutorial-retry>Tentar de novo</button></div>`;
      if (!catalogo) { void carregar(); return '<section class="card card-pad" aria-busy="true"><p>Carregando vídeos…</p></section>'; }
      const videos = visiveis();
      if (!videos.length) return '<section class="card card-pad"><p>Ainda não há vídeos para as áreas do seu perfil.</p></section>';
      const vistos = assistidos();
      const feitos = videos.filter(v => vistos[v.id]).length;
      const proximo = videos.find(v => !vistos[v.id]) || videos[0];
      const destaque = `<section class="tutorial-hero" aria-labelledby="tutorial-hero-title">
        <button class="tutorial-hero-capa" type="button" data-tutorial-play="${esc(proximo.id)}" aria-label="Assistir: ${esc(proximo.titulo)}">
          <img src="${esc(proximo.capa)}" alt="" width="480" height="270" loading="lazy"><span class="tutorial-play">${ICONE_PLAY}</span></button>
        <div class="tutorial-hero-texto">
          <p class="tutorial-hero-apoio">${feitos === videos.length ? 'Você viu todos os vídeos. Reveja quando quiser.' : feitos ? 'Continue de onde parou' : 'Comece por aqui'}</p>
          <h2 id="tutorial-hero-title">${esc(proximo.titulo)}</h2>
          <p>${esc(proximo.resumo)}</p>
          <div class="tutorial-hero-acoes"><button class="button button-primary" type="button" data-tutorial-play="${esc(proximo.id)}">Assistir · ${duracao(proximo.duracao)}</button></div>
          <div class="tutorial-progresso"><span>${feitos} de ${videos.length} ${videos.length === 1 ? 'vídeo assistido' : 'vídeos assistidos'}</span>
            <span class="tutorial-trilho" aria-hidden="true"><i style="width:${Math.round((feitos / videos.length) * 100)}%"></i></span></div>
        </div></section>`;
      const trilhas = (catalogo.trilhas || []).map(t => {
        const lista = videos.filter(v => v.trilha === t.id);
        if (!lista.length) return '';
        return `<section class="tutorial-trilha" aria-labelledby="trilha-${esc(t.id)}"><h2 id="trilha-${esc(t.id)}">${esc(t.titulo)}</h2>
          <div class="tutorial-grade">${lista.map(v => cartao(v, vistos[v.id])).join('')}</div></section>`;
      }).join('');
      return destaque + trilhas + '<p class="field-hint training-foot">Vídeos com dados de demonstração. As telas podem mudar um pouco conforme o seu perfil e as unidades da sua organização.</p>';
    }

    function cartao(v, visto) {
      return `<article class="tutorial-card" data-tutorial="${esc(v.id)}">
        <button class="tutorial-capa" type="button" data-tutorial-play="${esc(v.id)}" aria-label="Assistir: ${esc(v.titulo)}, ${duracao(v.duracao)}">
          <img src="${esc(v.capa)}" alt="" width="480" height="270" loading="lazy"><span class="tutorial-play">${ICONE_PLAY}</span><span class="tutorial-tempo">${minutos(v.duracao)}</span></button>
        <div class="tutorial-card-texto"><h3>${esc(v.titulo)}</h3><p>${esc(v.resumo)}</p>
          <p class="tutorial-card-rodape">${visto ? '<span class="status-pill status-good">Assistido</span>' : '<span class="status-pill status-info">Novo</span>'}<span>${v.capitulos.length - 2} passos</span></p></div>
      </article>`;
    }

    function tocar(id) {
      const lista = visiveis();
      const v = lista.find(x => x.id === id); if (!v) return;
      const seguinte = lista[lista.indexOf(v) + 1];
      // "Próximo" troca o vídeo na mesma janela: fechar e reabrir faria o evento
      // close (que chega depois) pausar o vídeo novo.
      const trocando = dialog.open && dialog.classList.contains('tutorial-dialog');
      if (trocando) dialog.querySelector('video')?.pause();
      else {
        if (dialog.open) dialog.close();
        dialog.classList.add('tutorial-dialog');
        dialog.addEventListener('close', () => { dialog.classList.remove('tutorial-dialog'); dialog.querySelector('video')?.pause(); onChanged(); }, { once: true });
      }
      dialog.innerHTML = `<div class="dialog-head"><div><h2 id="dialog-title" tabindex="-1">${esc(v.titulo)}</h2><p class="field-hint">Como usar o Bopra · ${duracao(v.duracao)} · ${v.capitulos.length - 2} passos</p></div>
          <button type="button" class="dialog-close" data-action="close-dialog" aria-label="Fechar">×</button></div>
        <div class="tutorial-player">
          <video controls playsinline preload="metadata" poster="${esc(v.capa)}" data-tutorial-video>
            ${v.webm ? `<source src="${esc(v.webm)}" type="video/webm">` : ''}<source src="${esc(v.video)}" type="video/mp4">
            <track kind="captions" src="${esc(v.legendas)}" srclang="pt-BR" label="Português" default>
          </video>
          <nav class="tutorial-capitulos" aria-label="Capítulos do vídeo"><ol>${v.capitulos.map((c, i) => `<li><button type="button" data-tutorial-seek="${c.inicio}" data-capitulo="${i}"><span class="tutorial-capitulo-tempo">${minutos(c.inicio)}</span>${esc(c.titulo)}</button></li>`).join('')}</ol></nav>
        </div>
        <div class="tutorial-fazer" data-tutorial-fazer>
          <div><b>Agora é com você</b><p data-tutorial-fim>Repita no portal: o guia aponta cada controle, um de cada vez.</p></div>
          <div class="tutorial-fazer-acoes">${seguinte ? `<button type="button" class="button button-secondary" data-tutorial-next="${esc(seguinte.id)}">Próximo: ${esc(seguinte.titulo)}</button>` : ''}
            <button type="button" class="button button-primary" data-tutorial-do="${esc(v.area)}">Fazer agora: ${esc(v.acao.replace(/^Abrir /, 'abrir '))}</button></div>
        </div>`;
      const video = dialog.querySelector('[data-tutorial-video]');
      const botoes = [...dialog.querySelectorAll('[data-tutorial-seek]')];
      const marcar = () => {
        const t = video.currentTime; let atual = 0;
        v.capitulos.forEach((c, i) => { if (t + 0.05 >= c.inicio) atual = i; });
        botoes.forEach((b, i) => b.toggleAttribute('aria-current', i === atual));
        if (video.duration && t / video.duration >= 0.9) marcarAssistido(v.id);
      };
      // Legenda ligada por padrão: quem assiste no trabalho, sem som, acompanha.
      video.textTracks[0] && (video.textTracks[0].mode = 'showing');
      video.addEventListener('timeupdate', marcar);
      video.addEventListener('ended', () => {
        marcarAssistido(v.id);
        dialog.querySelector('[data-tutorial-fazer]').classList.add('is-fim');
        dialog.querySelector('[data-tutorial-fim]').textContent = 'Pronto. Abra a área e repita os passos com o guia.';
        dialog.querySelector('[data-tutorial-do]').focus();
      });
      botoes.forEach(b => b.addEventListener('click', () => { video.currentTime = Number(b.dataset.tutorialSeek) + 0.01; marcar(); void video.play().catch(() => {}); }));
      dialog.querySelector('[data-tutorial-do]').addEventListener('click', () => { dialog.close(); abrirArea(v.area); });
      dialog.querySelector('[data-tutorial-next]')?.addEventListener('click', e => tocar(e.currentTarget.dataset.tutorialNext));
      marcar();
      if (!trocando) dialog.showModal();
      if (trocando) void video.play().catch(() => {});
      dialog.querySelector(trocando ? '#dialog-title' : '.dialog-close')?.focus();
    }

    function bind(root) {
      root.querySelector('[data-tutorial-retry]')?.addEventListener('click', () => { falha = ''; void carregar(); onChanged(); });
      root.querySelectorAll('[data-tutorial-play]').forEach(b => b.addEventListener('click', () => tocar(b.dataset.tutorialPlay)));
    }

    return { render, bind, tocar };
  }

  Object.defineProperty(window, 'BopraTutoriais', { value: Object.freeze({ create }), writable: false, configurable: false });
})();
