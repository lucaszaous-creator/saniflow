// Rotinas da equipe com cobrança (varredura G18) e check-in da visita (G7).
// Em Rotinas e check-ins, o cartão "Rotinas da equipe" lista o que está
// programado por unidade e a situação de hoje; a gestão programa, edita e
// desativa. Rotina que não começou até o fim da tolerância entra nas pendências
// do painel da gestão. A API manda ocorrências e pendências prontas
// (api/src/rotinas.js, mesma regra do núcleo); aqui só se desenha e se valida o
// óbvio antes de enviar. A linha de check-in do detalhe da visita também vem
// pronta da API (api/src/checkin.js).
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)));
  const TURNOS = [['MANHA', 'Manhã', '07:00', 'até 11:59'], ['TARDE', 'Tarde', '12:00', '12:00 a 17:59'], ['NOITE', 'Noite', '18:00', 'a partir de 18:00']];
  const DIAS = [[1, 'Seg'], [2, 'Ter'], [3, 'Qua'], [4, 'Qui'], [5, 'Sex'], [6, 'Sáb'], [7, 'Dom']];
  const SITUACAO = { ATRASADA: ['Não iniciada', 'status-danger'], INICIADA: ['Iniciada', 'status-good'], PREVISTA: ['Prevista', 'status-info'] };
  const pill = (texto, tom = '') => `<span class="status-pill ${tom}">${esc(texto)}</span>`;
  const turnoDe = hora => hora < 12 ? 'MANHA' : hora < 18 ? 'TARDE' : 'NOITE';

  /** Linha de check-in e check-out do detalhe da visita (G7), com o link do mapa quando há ponto. */
  function localizacao(visita) {
    const l = visita?._localizacao;
    if (!l?.checkIn && !l?.checkOut) return '';
    const linha = item => item ? `<span data-checkin-linha>${esc(item.frase)}${item.mapa ? ` · <a class="inline-link" href="${esc(item.mapa)}" target="_blank" rel="noopener noreferrer">Ver no mapa<span class="visually-hidden"> (abre o OpenStreetMap em outra aba)</span></a>` : ''}</span>` : '';
    return `<p class="dialog-hint" data-visit-location aria-label="Check-in e check-out da visita">${[linha(l.checkIn), linha(l.checkOut)].filter(Boolean).join('<br>')}</p>`;
  }

  function create({ api, dialog, getAccount, getData, getUnits, getActiveUnit, toast, onChanged }) {
    let dono = null, dados = null, carregando = null, falha = '';

    const conta = () => getAccount();
    const gestao = () => conta()?.canManageUnits === true;
    const foco = () => getActiveUnit?.() || 'all';

    function reiniciarSeTrocouConta() {
      const atual = conta()?.id || null;
      if (dono === atual) return;
      dono = atual; dados = null; falha = ''; carregando = null;
    }

    function carregar(forcar = false) {
      reiniciarSeTrocouConta();
      if (!conta()) return Promise.resolve();
      if (carregando) return forcar ? carregando.then(() => carregar(true)) : carregando;
      if (dados && !forcar) return Promise.resolve();
      const pedido = dono;
      carregando = api.loadRoutines()
        .then(lido => { if (pedido === dono) { dados = lido; falha = ''; } })
        .catch(error => { if (pedido === dono) falha = error.message || 'Não foi possível carregar as rotinas.'; })
        .finally(() => { if (pedido === dono) { carregando = null; onChanged(); } });
      return carregando;
    }

    // ── Pendências do painel (só a gestão) ─────────────────────────────────
    function pendencias() {
      reiniciarSeTrocouConta();
      if (!gestao()) return [];
      if (!dados && !carregando && !falha) void carregar();
      return (dados?.pendencias || []).filter(p => foco() === 'all' || p.unidadeId === foco())
        .map(p => ({ kind: 'Rotina da equipe', title: p.titulo, sub: p.detalhe, unit: p.unidadeNome, person: '', status: 'Atrasada', action: ['Ver rotinas', 'go:routines'] }));
    }

    // ── Cartão em Rotinas e check-ins ──────────────────────────────────────
    function secao() {
      reiniciarSeTrocouConta();
      if (!conta()) return '';
      if (!dados && !carregando && !falha) void carregar();
      const botao = gestao() ? '<button class="button button-primary button-small" type="button" data-action="routine-new">Programar rotina</button>' : '';
      const cabeca = `<div class="card-heading"><div><span class="card-kicker">Programadas por unidade</span><h2>Rotinas da equipe</h2></div>${botao}</div>`;
      if (falha) return `<section class="card card-pad" aria-label="Rotinas da equipe">${cabeca}<div class="callout" role="alert">${esc(falha)} <button class="button button-secondary button-small" type="button" data-action="routine-reload">Tentar de novo</button></div></section>`;
      if (!dados) return `<section class="card card-pad" aria-label="Rotinas da equipe">${cabeca}<p class="dialog-hint" aria-busy="true">Carregando rotinas…</p></section>`;
      const rotinas = (dados.rotinas || []).filter(r => foco() === 'all' || r.unidadeId === foco());
      const hoje = id => (dados.ocorrencias || []).filter(o => o.rotinaId === id);
      const linhas = rotinas.map(r => {
        const situacoes = r.ativa === false ? pill('Desativada') : hoje(r.id).map(o => {
          const [rotulo, tom] = SITUACAO[o.situacao] || [o.situacao, ''];
          return `<span class="routine-today">${pill(rotulo, tom)} <small>${esc(o.detalhe)}</small></span>`;
        }).join('<br>') || '<small class="muted">Sem horário hoje</small>';
        return `<tr data-routine-row="${esc(r.id)}"><td><b>${esc(r.nome)}</b><small>Tolerância de ${esc(String(r.toleranciaMin))} min</small></td><td>${esc(r.unidadeNome)}</td><td>${esc(r.roteiroNome)}</td><td>${esc(r.horariosRotulo)}<small>${esc(r.diasRotulo)}</small></td><td>${situacoes}</td><td>${gestao() ? `<button class="inline-link" type="button" data-action="routine-edit:${esc(r.id)}" aria-label="Editar ${esc(r.nome)}">Editar</button>` : ''}</td></tr>`;
      }).join('');
      const vazio = `<tr><td colspan="6"><div class="empty-state"><b>Nenhuma rotina programada</b>${gestao()
        ? 'Programe a abertura, a limpeza ou o fechamento com um modelo de visita publicado. Se a rotina não começar no horário, ela aparece nas pendências.'
        : 'A responsável técnica ou a nutricionista programa as rotinas da equipe.'}</div></td></tr>`;
      return `<section class="card card-pad" aria-label="Rotinas da equipe">${cabeca}
        <p class="dialog-hint">A rotina começa quando uma visita com o modelo é iniciada na unidade. Sem início até o fim da tolerância, vira pendência. A nota do dia não muda.</p>
        <div class="table-wrap"><table data-table="team-routines"><thead><tr><th>ROTINA</th><th>UNIDADE</th><th>MODELO</th><th>QUANDO</th><th>HOJE</th><th></th></tr></thead><tbody>${linhas || vazio}</tbody></table></div></section>`;
    }

    // ── Formulário ────────────────────────────────────────────────────────
    function modelos() {
      return (getData()?.roteiros || []).filter(m => m?.corpo && m.vigente && m.corpo.situacao === 'publicado' && !m.corpo.doSistema);
    }

    function abrir(id = null) {
      reiniciarSeTrocouConta();
      if (!gestao()) { toast('Só a responsável técnica ou a nutricionista programa as rotinas.'); return; }
      const atual = id ? (dados?.rotinas || []).find(r => r.id === id) : null;
      if (id && !atual) { toast('Rotina não encontrada. Atualize a página.'); return; }
      const lista = modelos(), unidades = (getUnits?.() || []).filter(u => u.id);
      if (!atual && !lista.length) { toast('Publique um modelo de visita antes de programar uma rotina.'); return; }
      const roteiroAtual = atual ? (lista.find(m => (atual.roteiroIds || []).includes(m.id))?.id || atual.roteiroId) : lista[0]?.id;
      const horario = t => (atual?.horarios || []).find(h => h.turno === t);
      const dias = atual?.dias || [1, 2, 3, 4, 5, 6, 7];
      const opcoesModelo = (atual && !lista.some(m => m.id === roteiroAtual) ? [{ id: atual.roteiroId, corpo: { nome: atual.roteiroNome, versao: '' } }] : []).concat(lista)
        .map(m => `<option value="${esc(m.id)}" ${m.id === roteiroAtual ? 'selected' : ''}>${esc(m.corpo.nome)}${m.corpo.versao ? ` · v. ${esc(String(m.corpo.versao))}` : ''}</option>`).join('');
      if (dialog.open) dialog.close();
      dialog.innerHTML = `<div class="dialog-head"><div><span>ROTINAS DA EQUIPE</span><h2 id="dialog-title">${atual ? 'Editar rotina' : 'Programar rotina'}</h2></div><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Fechar">×</button></div>
        <form class="dialog-form" data-routine-form novalidate aria-labelledby="dialog-title">
          <label class="field-label">Nome da rotina<input name="nome" maxlength="80" required value="${esc(atual?.nome || '')}" placeholder="Ex.: Rotina de abertura" autocomplete="off"></label>
          <div class="grid-two">
            <label class="field-label">Unidade${atual ? `<input value="${esc(atual.unidadeNome)}" disabled aria-describedby="routine-unit-hint">` : `<select name="unidadeId" required>${unidades.map(u => `<option value="${esc(u.id)}" ${u.id === foco() ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select>`}</label>
            <label class="field-label">Modelo de visita<select name="roteiroId" required>${opcoesModelo}</select></label>
          </div>
          ${atual ? '<p class="dialog-hint" id="routine-unit-hint">A unidade não muda depois de criada. Para outra unidade, desative esta rotina e programe outra.</p>' : ''}
          <fieldset class="field-label routine-fieldset"><legend>Turnos e horário de início</legend>
            ${TURNOS.map(([t, rotulo, padrao, faixa]) => `<div class="routine-shift"><label><input type="checkbox" name="turno" value="${t}" ${horario(t) || (!atual && t === 'MANHA') ? 'checked' : ''}> ${rotulo}</label>
              <label>Início<input type="time" name="inicio-${t}" value="${esc(horario(t)?.inicio || padrao)}" aria-describedby="routine-faixa-${t}"></label><small id="routine-faixa-${t}">${faixa}</small></div>`).join('')}
          </fieldset>
          <fieldset class="field-label routine-fieldset"><legend>Dias da semana</legend>
            <div class="routine-days">${DIAS.map(([d, r]) => `<label><input type="checkbox" name="dia" value="${d}" ${dias.includes(d) ? 'checked' : ''}> ${r}</label>`).join('')}</div>
          </fieldset>
          <label class="field-label">Tolerância (minutos)<input name="toleranciaMin" type="number" inputmode="numeric" min="5" max="240" step="1" required value="${esc(String(atual?.toleranciaMin ?? 30))}" aria-describedby="routine-tol-hint"></label>
          <p class="dialog-hint" id="routine-tol-hint">Depois do horário de início, quanto tempo a equipe tem para começar antes de virar pendência. A visita pode começar até uma hora antes.</p>
          ${atual ? `<label class="client-unit"><input type="checkbox" name="ativa" ${atual.ativa !== false ? 'checked' : ''}> Rotina ativa</label>` : ''}
          <p class="dialog-hint">A rotina começa quando a responsável técnica ou a nutricionista inicia uma visita com este modelo na unidade, no app ou no portal. Quem programa e quando ficam registrados pela sua sessão.</p>
          <p class="field-error" role="alert" tabindex="-1" data-routine-erro hidden></p>
          <div class="dialog-actions"><button type="button" class="button button-secondary" data-action="close-dialog">Cancelar</button><button type="submit" class="button button-primary">${atual ? 'Salvar rotina' : 'Programar rotina'}</button></div>
        </form>`;
      dialog.showModal();
      const form = dialog.querySelector('[data-routine-form]'), erro = form.querySelector('[data-routine-erro]');
      form.querySelector('[name=nome]').focus();
      const id_ = atual?.id || uuid();
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const mostrar = texto => { erro.textContent = texto; erro.hidden = false; erro.focus(); };
        const f = new FormData(form), nome = String(f.get('nome') || '').trim();
        const horarios = f.getAll('turno').map(t => ({ turno: String(t), inicio: String(f.get(`inicio-${t}`) || '') }));
        const dias_ = f.getAll('dia').map(Number), toleranciaMin = Number(f.get('toleranciaMin'));
        if (nome.length < 2) return mostrar('Dê um nome à rotina, de 2 a 80 caracteres (por exemplo, "Rotina de abertura").');
        if (!horarios.length) return mostrar('Escolha ao menos um turno.');
        const fora = horarios.find(h => !/^\d\d:\d\d$/.test(h.inicio) || turnoDe(Number(h.inicio.slice(0, 2))) !== h.turno);
        if (fora) { const t = TURNOS.find(x => x[0] === fora.turno); return mostrar(`O horário do turno da ${t[1].toLowerCase()} precisa ser ${t[3]}.`); }
        if (!dias_.length) return mostrar('Escolha ao menos um dia da semana.');
        if (!Number.isInteger(toleranciaMin) || toleranciaMin < 5 || toleranciaMin > 240) return mostrar('A tolerância vai de 5 a 240 minutos.');
        const corpo = { nome, roteiroId: String(f.get('roteiroId') || ''), horarios, dias: dias_, toleranciaMin, ativa: atual ? f.get('ativa') === 'on' : true };
        if (!atual) corpo.unidadeId = String(f.get('unidadeId') || '');
        const botao = form.querySelector('[type=submit]');
        botao.disabled = true;
        try {
          await api.saveRoutine(id_, atual?.versao || 0, corpo);
          dialog.close();
          await carregar(true);
          toast(atual ? 'Rotina salva.' : 'Rotina programada. Ela aparece nas pendências se não começar no horário.');
        } catch (error) { mostrar(error.message || 'Não foi possível salvar a rotina.'); }
        finally { botao.disabled = false; }
      });
    }

    /** Ações do portal: `routine-new`, `routine-edit:<id>`, `routine-reload`. */
    function acao(action) {
      if (action === 'routine-new') return abrir(null);
      if (action === 'routine-reload') { falha = ''; onChanged(); return void carregar(true); }
      if (action.startsWith('routine-edit:')) return abrir(action.slice('routine-edit:'.length));
    }

    return { secao, pendencias, acao, recarregar: () => carregar(true) };
  }

  window.BopraRotinas = { create, localizacao };
})();
