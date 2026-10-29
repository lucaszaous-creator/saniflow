// Nota do dia por unidade, semáforo da carteira e tendência de 30 dias
// (docs/plano-ondas-1-4.md, item 3). A conta vem pronta da API
// (api/src/nota-do-dia.js, o mesmo cálculo do app); aqui só se desenha.
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ROTULO = { VERDE: 'Em dia', AMARELO: 'Atenção', VERMELHO: 'Crítica' };
  const semaforo = valor => (valor < 70 ? 'VERMELHO' : valor < 85 ? 'AMARELO' : 'VERDE');

  // Prévia comercial: série estável derivada do nome, para a tela não mudar a cada visita.
  function exemplo(unit) {
    let h = 0; for (const c of String(unit.name || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const base = Number.isFinite(unit.score) ? unit.score : 82;
    const serie = Array.from({ length: 30 }, (_, i) => { h = (h * 1103515245 + 12345) >>> 0; return Math.max(40, Math.min(100, Math.round(base + ((h % 21) - 10) + (i - 15) / 5))); });
    const valor = serie[29], media = Math.round(serie.slice(22, 29).reduce((s, v) => s + v, 0) / 7);
    return { valor, semaforo: semaforo(valor), pior: valor < 100 ? 'Temperaturas' : null, variacao: valor - media, serie };
  }

  const dadosDe = (unit, demo) => unit.daily || (demo ? exemplo(unit) : null);

  function linha(serie) {
    if (!Array.isArray(serie) || serie.length < 2) return '';
    const w = 84, h = 22, n = serie.length;
    const pontos = serie.map((v, i) => `${(i * (w - 2) / (n - 1) + 1).toFixed(1)},${(h - 1 - (Math.max(0, Math.min(100, v)) / 100) * (h - 2)).toFixed(1)}`).join(' ');
    const ultimo = pontos.split(' ').pop().split(',');
    return `<svg class="daily-spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Tendência de 30 dias: de ${serie[0]} a ${serie[n - 1]}"><line x1="1" x2="${w - 1}" y1="${(h - 1 - 0.7 * (h - 2)).toFixed(1)}" y2="${(h - 1 - 0.7 * (h - 2)).toFixed(1)}" class="daily-spark-floor"/><polyline points="${pontos}"/><circle cx="${ultimo[0]}" cy="${ultimo[1]}" r="2.2"/></svg>`;
  }

  /** Célula da tabela "Situação por unidade". */
  function celula(unit, demo) {
    const d = dadosDe(unit, demo);
    if (!d) return '<span class="muted">—</span>';
    const variacao = d.variacao == null ? '' : d.variacao > 0 ? `+${d.variacao} na semana` : d.variacao < 0 ? `${d.variacao} na semana` : 'estável na semana';
    const detalhe = [d.pior && d.valor < 100 ? `pesa: ${d.pior.toLowerCase()}` : '', variacao].filter(Boolean).join(' · ');
    return `<div class="daily-cell daily-${d.semaforo.toLowerCase()}"><span class="daily-light" aria-hidden="true"></span><span class="daily-value"><b>${d.valor}</b><small>${esc(ROTULO[d.semaforo])}</small></span>${linha(d.serie)}${detalhe ? `<small class="daily-detail">${esc(detalhe)}</small>` : ''}</div>`;
  }

  /** Contagem do semáforo da carteira para o cabeçalho do cartão. */
  function resumo(units, demo) {
    const contagem = { VERMELHO: 0, AMARELO: 0, VERDE: 0 };
    for (const u of units) { const d = dadosDe(u, demo); if (d) contagem[d.semaforo] += 1; }
    const total = contagem.VERMELHO + contagem.AMARELO + contagem.VERDE;
    if (!total) return '';
    const parte = (chave, classe) => contagem[chave] ? `<span class="status-pill ${classe}">${contagem[chave]} ${ROTULO[chave].toLowerCase()}</span>` : '';
    return `${parte('VERMELHO', 'status-danger')}${parte('AMARELO', 'status-warn')}${parte('VERDE', 'status-good')}`;
  }

  Object.defineProperty(window, 'BopraNotaDoDia', { value: Object.freeze({ celula, resumo }), writable: false, configurable: false });
})();
