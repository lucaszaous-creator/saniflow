// Escala de turnos e presença (docs/plano-ondas-1-4.md, item 13).
// Área própria, fora do portal.js: o portal registra a área e chama render/bind.
// A gestão monta a semana de cada unidade e vê quem confirmou presença; a
// equipe da cozinha vê os próprios turnos e confirma "Estou no turno".
// Não é registro de ponto (Portaria MTP 671/2021): não há saída nem cálculo de
// horas. A confirmação grava a hora do servidor, no dia e na janela do turno.
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hojeIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const horaSp = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
  const somaDias = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
  const segunda = iso => somaDias(iso, -((new Date(iso + 'T12:00:00Z').getUTCDay() + 6) % 7));
  const diaMes = iso => { const [, m, d] = iso.split('-'); return `${d}/${m}`; };
  const horaDe = ts => new Date(ts).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)));
  const SEMANA = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];
  const TURNOS = [['MANHA', 'Manhã'], ['TARDE', 'Tarde'], ['NOITE', 'Noite']];
  const nomeDoTurno = t => TURNOS.find(x => x[0] === t)?.[1] || t;
  // Mesma janela do núcleo (PresencaNoTurno) e do servidor: abre 1 h antes, fecha no fim.
  const JANELA = { MANHA: [0, 12], TARDE: [11, 18], NOITE: [17, 24] };
  const GESTAO = ['Responsável técnica', 'Nutricionista'];
  const AVISO_PONTO = 'A presença no turno não é registro de ponto: não marca saída nem calcula horas. Serve para saber quem estava na cozinha em cada turno; o controle de jornada segue o sistema de ponto da empresa.';

  /** Situação de um turno escalado para quem olha agora (só para mostrar; o servidor decide). */
  function situacao(t, hoje = hojeIso(), hora = horaSp()) {
    if (t.presencaEm) return { tipo: 'confirmada', texto: `Presente desde ${horaDe(t.presencaEm)}`, tom: 'status-good' };
    const [abre, fecha] = JANELA[t.turno];
    if (t.data > hoje || (t.data === hoje && hora < abre)) return { tipo: 'futura', texto: t.data === hoje ? `Confirmação abre às ${String(abre).padStart(2, '0')}h` : '', tom: '' };
    if (t.data === hoje && hora < fecha) return { tipo: 'aberta', texto: 'Aguardando confirmação', tom: 'status-info' };
    return { tipo: 'passou', texto: 'Sem confirmação', tom: 'status-warn' };
  }

  function exemploSemana(unidade, inicio) {
    const pessoas = [{ id: 'p1', nome: 'Bruna Alves' }, { id: 'p2', nome: 'Caio Lima' }, { id: 'p3', nome: 'Denise Rocha' }];
    const hoje = hojeIso(), turnos = [];
    for (let i = 0; i < 6; i++) {
      const data = somaDias(inicio, i);
      turnos.push({ id: uuid(), unidadeId: unidade?.id, pessoaId: 'p1', pessoaNome: 'Bruna Alves', data, turno: 'MANHA', funcao: 'Cozinheira', versao: 1, presencaEm: data < hoje ? `${data}T09:58:00.000Z` : null });
      turnos.push({ id: uuid(), unidadeId: unidade?.id, pessoaId: i % 2 ? 'p2' : 'p3', pessoaNome: i % 2 ? 'Caio Lima' : 'Denise Rocha', data, turno: 'TARDE', funcao: 'Auxiliar de cozinha', versao: 1, presencaEm: data < hoje && i % 3 ? `${data}T14:52:00.000Z` : null });
    }
    return { unidadeId: unidade?.id, inicio, fim: somaDias(inicio, 6), hoje, gestao: true, pessoas, turnos };
  }

  function exemploMinha() {
    const hoje = hojeIso(), turno = horaSp() < 12 ? 'MANHA' : horaSp() < 18 ? 'TARDE' : 'NOITE';
    return { hoje, turnos: [0, 1, 2, 4].map(n => ({ id: uuid(), unidadeId: null, unidadeNome: 'Cozinha Central', pessoaId: 'eu', pessoaNome: 'Você', data: somaDias(hoje, n), turno, funcao: 'Cozinheira', versao: 1, presencaEm: null })) };
  }

  function create({ api, dialog, getAccount, getUnits, pessoa, toast, onChanged }) {
    let dono = null, carregando = false, falha = '', unidadeId = null, inicio = segunda(hojeIso());
    let semana = null, minha = null;
    const demo = () => !getAccount();
    const unidades = () => getUnits() || [];
    const ehGestao = () => (demo() ? GESTAO.includes(pessoa()?.role) : getAccount()?.canManageUnits === true);

    function reiniciarSeTrocouConta() {
      const atual = getAccount()?.id || `demo:${pessoa()?.role || ''}`;
      if (dono === atual) return;
      dono = atual; semana = null; minha = null; falha = ''; carregando = false; inicio = segunda(hojeIso());
      unidadeId = unidades()[0]?.id || null;
      if (demo()) { if (ehGestao()) semana = exemploSemana(unidades()[0], inicio); else minha = exemploMinha(); }
    }

    async function carregar(forcar = false) {
      reiniciarSeTrocouConta();
      if (demo() || carregando) return;
      const gestao = ehGestao();
      if (!forcar && (gestao ? semana && semana.unidadeId === unidadeId && semana.inicio === inicio : minha)) return;
      if (gestao && !unidadeId) unidadeId = unidades()[0]?.id || null;
      if (gestao && !unidadeId) return;
      carregando = true; const pedido = dono;
      try {
        if (gestao) { const lida = await api.loadShiftWeek(unidadeId, inicio); if (pedido === dono) { semana = lida; inicio = lida.inicio; } }
        else { const lida = await api.loadMyShifts(); if (pedido === dono) minha = lida; }
        if (pedido === dono) falha = '';
      } catch (error) { if (pedido === dono) falha = error.message || 'Não foi possível carregar a escala.'; }
      finally { if (pedido === dono) { carregando = false; onChanged(); } }
    }

    // ── Gestão: a semana da unidade ─────────────────────────────────────────

    function linhaDaPessoa(t) {
      const s = situacao(t, semana.hoje || hojeIso());
      return `<li><button class="shift-person" type="button" data-shift-edit="${esc(t.id)}" aria-label="${esc(`${t.pessoaNome}, ${nomeDoTurno(t.turno)} de ${diaMes(t.data)}${t.funcao ? `, ${t.funcao}` : ''}. ${s.texto || 'Turno futuro'}. Editar`)}">
        <b>${esc(t.pessoaNome)}</b>${t.funcao ? `<small>${esc(t.funcao)}</small>` : ''}${s.texto ? `<span class="shift-state ${s.tom}">${esc(s.texto)}</span>` : ''}</button></li>`;
    }

    function renderGestao(cabecalho) {
      if (!unidades().length) return `${cabecalho}<div class="empty-state"><b>Nenhuma unidade cadastrada</b>Cadastre uma unidade em Unidades para montar a escala.</div>`;
      const opcoes = unidades().map(u => `<option value="${esc(u.id)}" ${u.id === unidadeId ? 'selected' : ''}>${esc(u.name)}</option>`).join('');
      const fim = somaDias(inicio, 6);
      const barra = `<div class="toolbar shift-toolbar"><label class="field-label">Unidade<select data-shift-unit>${opcoes}</select></label>
        <div class="shift-week-nav" role="group" aria-label="Semana"><button class="button button-secondary button-small" type="button" data-shift-week="-7">← Anterior</button>
        <span class="shift-week-label" aria-live="polite">Semana de ${diaMes(inicio)} a ${diaMes(fim)}</span>
        <button class="button button-secondary button-small" type="button" data-shift-week="7">Próxima →</button>
        ${inicio !== segunda(hojeIso()) ? '<button class="inline-link" type="button" data-shift-week="0">Esta semana</button>' : ''}</div></div>`;
      if (!semana || semana.unidadeId !== unidadeId || semana.inicio !== inicio) return `${cabecalho}${barra}<section class="card card-pad" aria-busy="true"><p>Carregando a escala…</p></section>`;
      const dias = Array.from({ length: 7 }, (_, i) => somaDias(inicio, i));
      const hoje = semana.hoje || hojeIso();
      const cabeca = dias.map((d, i) => `<th scope="col"${d === hoje ? ' class="is-today" aria-current="date"' : ''}>${SEMANA[i].slice(0, 3).toUpperCase()} ${diaMes(d)}</th>`).join('');
      const linhas = TURNOS.map(([codigo, rotulo]) => `<tr><th scope="row">${rotulo}</th>${dias.map(d => {
        const daCelula = semana.turnos.filter(t => t.data === d && t.turno === codigo);
        return `<td${d === hoje ? ' class="is-today"' : ''}><ul class="shift-cell">${daCelula.map(linhaDaPessoa).join('')}</ul><button class="inline-link shift-add" type="button" data-shift-add="${d}|${codigo}" aria-label="Escalar alguém na ${rotulo.toLowerCase()} de ${SEMANA[dias.indexOf(d)].toLowerCase()}, ${diaMes(d)}">+ Escalar</button></td>`;
      }).join('')}</tr>`).join('');
      const confirmadas = semana.turnos.filter(t => t.presencaEm).length;
      const semConfirmar = semana.turnos.filter(t => situacao(t, hoje).tipo === 'passou').length;
      const resumo = `<p class="client-summary"><span><b>${semana.turnos.length}</b> ${semana.turnos.length === 1 ? 'turno escalado' : 'turnos escalados'}</span><span><b>${confirmadas}</b> com presença confirmada</span><span class="${semConfirmar ? 'is-danger' : ''}"><b>${semConfirmar}</b> ${semConfirmar === 1 ? 'turno passou' : 'turnos passaram'} sem confirmação</span></p>`;
      const semPessoas = semana.pessoas.length ? '' : '<div class="callout">Ninguém da equipe da cozinha tem acesso a esta unidade. Libere o acesso em <b>Equipe e membros</b> para escalar.</div>';
      return `${cabecalho}${barra}${semPessoas}${resumo}
        <section class="card"><div class="table-wrap"><table class="shift-table"><caption class="visually-hidden">Escala da semana de ${diaMes(inicio)} a ${diaMes(fim)}, por turno e dia</caption>
          <thead><tr><th scope="col"><span class="visually-hidden">Turno</span></th>${cabeca}</tr></thead><tbody>${linhas}</tbody></table></div></section>
        <p class="field-hint client-foot">${esc(AVISO_PONTO)} A confirmação abre uma hora antes do turno e fecha no fim dele.${demo() ? ' Na prévia a escala é de exemplo.' : ''}</p>`;
    }

    // ── Equipe: a própria escala ────────────────────────────────────────────

    function renderMinha(cabecalho) {
      if (!minha) return `${cabecalho}<section class="card card-pad" aria-busy="true"><p>Carregando a sua escala…</p></section>`;
      const hoje = minha.hoje || hojeIso();
      const proximos = minha.turnos.filter(t => t.data >= hoje), passados = minha.turnos.filter(t => t.data < hoje).reverse();
      const item = t => {
        const s = situacao(t, hoje), podeAgora = t.podeConfirmar ?? s.tipo === 'aberta';
        const dia = t.data === hoje ? 'Hoje' : t.data === somaDias(hoje, 1) ? 'Amanhã' : SEMANA[(new Date(t.data + 'T12:00:00Z').getUTCDay() + 6) % 7];
        return `<li class="shift-mine${t.data === hoje ? ' is-today' : ''}"><div><b>${esc(dia)}, ${diaMes(t.data)} · ${esc(nomeDoTurno(t.turno))}</b>
          <small>${esc([t.unidadeNome, t.funcao].filter(Boolean).join(' · '))}</small></div>
          ${podeAgora && !t.presencaEm ? `<button class="button button-primary button-small" type="button" data-shift-presence="${esc(t.id)}">Estou no turno</button>` : s.texto ? `<span class="status-pill ${s.tom}">${esc(s.texto)}</span>` : ''}</li>`;
      };
      const lista = proximos.length ? `<ul class="shift-mine-list">${proximos.map(item).join('')}</ul>` : '<div class="empty-state"><b>Nenhum turno nos próximos dias</b>Quando a gestão montar a escala da sua unidade, seus turnos aparecem aqui.</div>';
      const antes = passados.length ? `<h2 class="mural-h2">Últimos 7 dias</h2><ul class="shift-mine-list">${passados.map(item).join('')}</ul>` : '';
      return `${cabecalho}<section class="card card-pad">${lista}</section>${antes}<p class="field-hint client-foot">Toque em <b>Estou no turno</b> ao chegar. ${esc(AVISO_PONTO)}${demo() ? ' Na prévia a escala é de exemplo.' : ''}</p>`;
    }

    function render() {
      reiniciarSeTrocouConta();
      const gestao = ehGestao();
      if (!falha && (gestao ? !semana || semana.unidadeId !== unidadeId || semana.inicio !== inicio : !minha)) void carregar();
      const cabecalho = `<header class="page-header"><div class="page-header-copy"><span class="eyebrow-page">EQUIPE</span><h1 tabindex="-1">${gestao ? 'Escala de turnos' : 'Minha escala'}</h1><p>${gestao ? 'Quem trabalha em cada turno da semana e quem confirmou presença ao chegar.' : 'Seus turnos e a confirmação de presença.'}</p></div></header>`;
      if (falha) return `${cabecalho}<div class="callout" role="alert">${esc(falha)} <button class="button button-secondary button-small" type="button" data-shift-retry>Tentar de novo</button></div>`;
      return gestao ? renderGestao(cabecalho) : renderMinha(cabecalho);
    }

    // ── Diálogo de turno ────────────────────────────────────────────────────

    function editar(turno, dia, codigo) {
      const t = turno || { id: uuid(), versao: 0, unidadeId, pessoaId: semana.pessoas[0]?.id, data: dia, turno: codigo, funcao: '' };
      if (dialog.open) dialog.close();
      dialog.classList.add('client-dialog'); dialog.addEventListener('close', () => dialog.classList.remove('client-dialog'), { once: true });
      const dias = Array.from({ length: 7 }, (_, i) => somaDias(inicio, i));
      const pessoas = semana.pessoas.some(p => p.id === t.pessoaId) || !turno ? semana.pessoas : [...semana.pessoas, { id: t.pessoaId, nome: t.pessoaNome }];
      const travado = Boolean(turno?.presencaEm);
      const unidade = unidades().find(u => u.id === unidadeId)?.name || 'Unidade';
      dialog.innerHTML = `<div class="dialog-head"><div><h2 id="dialog-title">${turno ? 'Editar turno' : 'Escalar no turno'}</h2><p class="field-hint">${esc(unidade)}</p></div><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Fechar">×</button></div>
        <form class="dialog-form" data-shift-form novalidate>
          ${pessoas.length ? '' : '<p class="callout">Ninguém da equipe da cozinha tem acesso a esta unidade. Libere o acesso em Equipe e membros.</p>'}
          <label class="field-label">Pessoa<select name="pessoaId" ${travado ? 'disabled' : ''} required>${pessoas.map(p => `<option value="${esc(p.id)}" ${p.id === t.pessoaId ? 'selected' : ''}>${esc(p.nome)}</option>`).join('')}</select></label>
          <div class="grid-two"><label class="field-label">Dia<select name="data" ${travado ? 'disabled' : ''}>${dias.map((d, i) => `<option value="${d}" ${d === t.data ? 'selected' : ''}>${SEMANA[i]}, ${diaMes(d)}</option>`).join('')}</select></label>
          <label class="field-label">Turno<select name="turno" ${travado ? 'disabled' : ''}>${TURNOS.map(([v, r]) => `<option value="${v}" ${v === t.turno ? 'selected' : ''}>${r}</option>`).join('')}</select></label></div>
          <label class="field-label">Função (opcional)<input name="funcao" value="${esc(t.funcao || '')}" maxlength="60" placeholder="Ex.: Cozinheira, auxiliar, estoquista"></label>
          ${travado ? `<p class="field-hint">Presença confirmada às ${esc(horaDe(turno.presencaEm))}. Só a função pode mudar: o turno fica como registro de quem estava.</p>` : '<p class="field-hint">A pessoa vê o turno no app, em Minha escala, e confirma presença ao chegar.</p>'}
          <p class="field-error" role="alert" tabindex="-1" data-shift-error hidden></p>
          <div class="dialog-actions">${turno && !travado ? '<button type="button" class="button button-danger client-delete" data-shift-delete>Tirar da escala</button>' : ''}<button type="button" class="button button-secondary" data-action="close-dialog">Cancelar</button><button type="submit" class="button button-primary" ${pessoas.length ? '' : 'disabled'}>Salvar</button></div>
        </form>`;
      const form = dialog.querySelector('[data-shift-form]'), erro = dialog.querySelector('[data-shift-error]');
      const mostrar = msg => { erro.textContent = msg; erro.hidden = false; erro.focus(); };
      form.addEventListener('submit', async event => {
        event.preventDefault(); erro.hidden = true;
        const dados = travado ? { unidadeId: t.unidadeId, pessoaId: t.pessoaId, data: t.data, turno: t.turno, funcao: form.elements.funcao.value.trim() }
          : { unidadeId, pessoaId: form.elements.pessoaId.value, data: form.elements.data.value, turno: form.elements.turno.value, funcao: form.elements.funcao.value.trim() };
        if (!dados.pessoaId) return mostrar('Escolha a pessoa.');
        if (semana.turnos.some(x => x.id !== t.id && x.pessoaId === dados.pessoaId && x.data === dados.data && x.turno === dados.turno)) return mostrar('Esta pessoa já está escalada neste dia e turno.');
        const botao = form.querySelector('[type=submit]'); botao.disabled = true;
        try {
          if (demo()) {
            const novo = { ...t, ...dados, pessoaNome: semana.pessoas.find(p => p.id === dados.pessoaId)?.nome || t.pessoaNome, versao: t.versao + 1, presencaEm: t.presencaEm || null };
            const i = semana.turnos.findIndex(x => x.id === t.id); if (i >= 0) semana.turnos[i] = novo; else semana.turnos.push(novo);
          } else { await api.saveShift(t.id, t.versao, dados); await carregar(true); }
          dialog.close(); toast(turno ? 'Turno atualizado.' : 'Pessoa escalada.'); onChanged();
        } catch (error) { mostrar(error.message || 'Não foi possível salvar.'); }
        finally { botao.disabled = !pessoas.length; }
      });
      dialog.querySelector('[data-shift-delete]')?.addEventListener('click', async () => {
        if (!window.confirm(`Tirar ${t.pessoaNome} da ${nomeDoTurno(t.turno).toLowerCase()} de ${diaMes(t.data)}?`)) return;
        try {
          if (demo()) semana.turnos = semana.turnos.filter(x => x.id !== t.id);
          else { await api.deleteShift(t.id, t.versao); await carregar(true); }
          dialog.close(); toast('Turno tirado da escala.'); onChanged();
        } catch (error) { mostrar(error.message); }
      });
      dialog.showModal(); (travado ? form.elements.funcao : form.elements.pessoaId).focus();
    }

    async function presenca(id, botao) {
      const t = minha?.turnos.find(x => x.id === id); if (!t) return;
      botao.disabled = true;
      try {
        if (demo()) t.presencaEm = new Date().toISOString();
        else { const r = await api.confirmShift(id); t.presencaEm = r.presencaEm; await carregar(true); }
        toast(`Presença confirmada às ${horaDe(t.presencaEm)}.`); onChanged();
      } catch (error) { botao.disabled = false; toast(error.message || 'Não foi possível confirmar a presença.', 'error'); }
    }

    function bind(root) {
      root.querySelector('[data-shift-retry]')?.addEventListener('click', () => { falha = ''; semana = null; minha = null; onChanged(); });
      root.querySelector('[data-shift-unit]')?.addEventListener('change', e => {
        unidadeId = e.target.value;
        if (demo()) semana = exemploSemana(unidades().find(u => u.id === unidadeId), inicio);
        onChanged();
      });
      root.querySelectorAll('[data-shift-week]').forEach(b => b.addEventListener('click', () => {
        const passo = Number(b.dataset.shiftWeek);
        inicio = passo ? somaDias(inicio, passo) : segunda(hojeIso());
        if (demo()) semana = exemploSemana(unidades().find(u => u.id === unidadeId), inicio);
        onChanged();
      }));
      root.querySelectorAll('[data-shift-add]').forEach(b => b.addEventListener('click', () => { const [d, c] = b.dataset.shiftAdd.split('|'); if (semana) editar(null, d, c); }));
      root.querySelectorAll('[data-shift-edit]').forEach(b => b.addEventListener('click', () => { const t = semana?.turnos.find(x => x.id === b.dataset.shiftEdit); if (t) editar(t); }));
      root.querySelectorAll('[data-shift-presence]').forEach(b => b.addEventListener('click', () => void presenca(b.dataset.shiftPresence, b)));
    }

    return { render, bind, situacao };
  }

  Object.defineProperty(window, 'BopraEscala', { value: Object.freeze({ create }), writable: false, configurable: false });
})();
