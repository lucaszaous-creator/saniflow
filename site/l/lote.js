// Lote pelo QR da etiqueta: /l/<id do lote>.
// Sem login, só o que a etiqueta já imprime (GET /v1/publico/lote/:id). Com a
// sessão do portal e acesso aos lotes da unidade, quem gerou cada etiqueta, os
// descongelamentos e o histórico (GET /v1/portal/lote/:id/historico).
(() => {
  'use strict';
  const area = document.getElementById('area');
  const titulo = document.getElementById('titulo');
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  function idDoLote() {
    const doCaminho = decodeURIComponent(location.pathname.replace(/^\/l\/?/, '').split('/')[0] || '');
    const candidato = doCaminho || location.hash.replace(/^#/, '') || new URLSearchParams(location.search).get('id') || '';
    return UUID.test(candidato) ? candidato.toLowerCase() : '';
  }

  const CONSERVACOES = { CONGELADO: 'Congelado, -18 °C ou menos', RESFRIADO: 'Resfriado, 0 a 5 °C', AMBIENTE: 'Temperatura ambiente', DESCONGELAMENTO: 'Em descongelamento, 0 a 5 °C' };
  const MOVIMENTOS = { ETIQUETA_EMITIDA: 'Etiqueta emitida', REIMPRESSAO: 'Etiqueta reimpressa', DESCONGELAMENTO_INICIADO: 'Descongelamento iniciado',
    DESCONGELAMENTO_CONCLUIDO: 'Descongelamento concluído', ARMAZENADO: 'Armazenado', TEMPERATURA_CONFERIDA: 'Temperatura conferida', TRANSFERIDO: 'Transferido',
    RESFRIAMENTO_INICIADO: 'Resfriamento iniciado', RESFRIAMENTO_CONCLUIDO: 'Resfriamento concluído', BAIXA: 'Baixa' };

  /** `04/11/2026 · 14:20`; validade às 23:59 é dia cheio e sai só a data, como na etiqueta. */
  function dataHora(iso, fimDoDia) {
    const t = String(iso || '').trim();
    const d = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/);
    if (!d) return t || '—';
    const data = `${d[3]}/${d[2]}/${d[1]}`;
    if (!d[4] || (fimDoDia && d[4] === '23' && d[5] === '59')) return data;
    return `${data} · ${d[4]}:${d[5]}`;
  }
  function quando(ms) {
    if (typeof ms !== 'number') return '';
    return new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(ms)).replace(',', ' ·');
  }
  /** Agora na unidade, no mesmo formato ISO local do lote, para comparar com a validade. */
  function agoraLocal(fuso) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: fuso || 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date()).map(x => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}T${p.hour === '24' ? '00' : p.hour}:${p.minute}`;
  }
  function situacao(l) {
    if (l.baixado) return ['Baixado', 'atencao'];
    const vence = String(l.venceEmIso || '');
    const comparavel = vence.length === 10 ? `${vence}T23:59` : vence.slice(0, 16);
    if (comparavel && comparavel < agoraLocal(l.timeZone)) return ['Vencido', 'critico'];
    return ['Dentro da validade', 'ok'];
  }

  function mostrarErro(texto) {
    titulo.textContent = 'Lote não encontrado';
    area.innerHTML = `<p class="estado">${esc(texto)}</p>`;
    document.title = 'Lote não encontrado | Bopra';
  }

  function resumo(l) {
    const [rotuloDaSituacao, tom] = situacao(l);
    const descongelando = l.conservacao === 'DESCONGELAMENTO';
    const campos = [
      [l.conservacao === 'CONGELADO' ? 'Congelado em' : descongelando ? 'Início do descongelamento' : 'Manipulação', dataHora(l.manipuladoEmIso, false)],
      [descongelando ? 'Consumir até' : 'Validade', dataHora(l.venceEmIso, true)],
      ['Lote', l.codigo || '—'],
      ['Unidade', l.unidade || '—', 'texto'],
      ...(l.congeladoEmIso ? [['Congelado em', dataHora(l.congeladoEmIso, true).split(' ·')[0]]] : []),
    ];
    const avisos = l.conservacao === 'CONGELADO' || descongelando ? '<span class="selo info">Não recongelar</span>' : '';
    return `<section class="cartao" aria-labelledby="titulo">
      <p class="selos"><span class="selo ${tom}">${esc(rotuloDaSituacao)}</span>${l.conservacao ? `<span class="selo info">${esc(CONSERVACOES[l.conservacao] || l.conservacao)}</span>` : ''}${avisos}</p>
      <div class="dados">${campos.map(([r, v, tipo]) => `<div><span class="rotulo">${esc(r)}</span><span class="valor${tipo ? ` ${tipo}` : ''}">${esc(v)}</span></div>`).join('')}</div>
    </section>`;
  }

  function historico(h) {
    const emissoes = (h.movimentos || []).filter(m => m.tipo === 'ETIQUETA_EMITIDA' || m.tipo === 'REIMPRESSAO');
    const outros = (h.movimentos || []).filter(m => !emissoes.includes(m));
    const item = (titulo, detalhe, autor, ms) => `<li><b>${esc(titulo)}</b>${detalhe ? `<span>${esc(detalhe)}</span>` : ''}<span class="quando">${esc([autor, quando(ms)].filter(Boolean).join(' · '))}</span></li>`;
    const derivados = (h.derivados || []).map(d => item(`Lote ${d.codigo || ''} em descongelamento`, `Consumir até ${dataHora(d.venceEmIso, true)}`, d.autorNome, null));
    return `<section class="cartao escuro" aria-labelledby="quem-etiquetou">
        <h2 id="quem-etiquetou">Quem etiquetou</h2>
        ${emissoes.length ? `<ul class="historico">${emissoes.map(m => item(MOVIMENTOS[m.tipo] || m.tipo, m.detalhe, m.autorNome, m.emMillis)).join('')}</ul>` : '<p class="apoio">Nenhuma etiqueta registrada para este lote.</p>'}
      </section>
      <section class="cartao" aria-labelledby="historico-do-lote">
        <h2 id="historico-do-lote">Histórico do lote</h2>
        <ul class="historico">
          ${item('Lote registrado', [h.quantidade != null ? `Quantidade ${String(h.quantidade).replace('.', ',')}` : '', h.origem ? `Descongelado do lote ${h.origem.codigo || ''}` : ''].filter(Boolean).join(' · '), h.autorNome, h.criadoEmMillis)}
          ${outros.map(m => item(MOVIMENTOS[m.tipo] || m.tipo, m.detalhe, m.autorNome, m.emMillis)).join('')}
          ${derivados.join('')}
          ${h.baixaMotivo ? item('Lote baixado', '', '', h.baixaEmMillis) : ''}
        </ul>
      </section>`;
  }

  const paraEntrar = `<section class="cartao" aria-labelledby="entrar-titulo">
      <h2 id="entrar-titulo">É da equipe?</h2>
      <p class="apoio">Entre no portal com a sua conta para ver quem gerou cada etiqueta, os descongelamentos e o histórico do lote.</p>
      <a class="botao" href="/portal/">Entrar no portal</a>
    </section>`;

  async function carregar() {
    const id = idDoLote();
    if (!id) { mostrarErro('O endereço desta etiqueta está incompleto. Leia o QR de novo ou peça as informações à equipe.'); return; }
    let lote;
    try {
      const r = await fetch(`/v1/publico/lote/${id}`, { headers: { Accept: 'application/json' }, cache: 'no-store' });
      const corpo = await r.json().catch(() => ({}));
      if (!r.ok) { mostrarErro(corpo.erro || 'Consulta indisponível agora. Tente de novo em instantes.'); return; }
      lote = corpo;
    } catch { mostrarErro('Sem conexão com o Bopra. Tente de novo quando houver sinal.'); return; }
    titulo.textContent = lote.produto || 'Produto';
    document.title = `${lote.produto || 'Lote'} · ${lote.codigo || ''} | Bopra`;
    area.innerHTML = resumo(lote) + '<p class="estado" data-historico>Conferindo se você tem acesso ao histórico…</p>';
    const vaga = area.querySelector('[data-historico]');
    try {
      const r = await fetch(`/v1/portal/lote/${id}/historico`, { headers: { Accept: 'application/json' }, credentials: 'include', cache: 'no-store', referrerPolicy: 'strict-origin-when-cross-origin' });
      if (r.ok) { vaga.outerHTML = historico(await r.json()); return; }
      if (r.status === 404) { vaga.outerHTML = '<p class="estado">Sua conta não tem acesso aos lotes desta unidade.</p>'; return; }
      vaga.outerHTML = paraEntrar;
    } catch { vaga.outerHTML = paraEntrar; }
  }
  void carregar();
})();
