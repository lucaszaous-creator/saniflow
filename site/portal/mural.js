// Mural de avisos (docs/plano-ondas-1-4.md, item 11).
// Área própria, fora do portal.js: o portal registra a área e chama render/bind.
// A gestão publica para uma unidade ou para todas e vê quem leu; a equipe da
// cozinha e o cliente veem os avisos em vigor da unidade deles e confirmam
// "Li e entendi". Mudar o título ou o texto pede nova confirmação de todos.
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hojeIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const dataBr = iso => { const [a, m, d] = String(iso || '').slice(0, 10).split('-'); return d ? `${d}/${m}/${a}` : ''; };
  const quando = iso => { if (!iso) return ''; const d = new Date(iso); return `${d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })} às ${d.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' })}`; };
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)));
  const GESTAO = ['Responsável técnica', 'Nutricionista'];

  function exemplo(units, gestao) {
    const agora = Date.now(), iso = ms => new Date(ms).toISOString();
    const u = units[0] || { id: null, name: 'Unidade' };
    const pessoas = [['Bruna Alves', 'equipeCozinha', iso(agora - 3 * 3600_000)], ['Caio Lima', 'equipeCozinha', null], ['Rede Sabor Bom (cliente)', 'cliente', iso(agora - 26 * 3600_000)]];
    const leitura = pessoas.map(([nome, perfil, lidoEm]) => ({ pessoaId: uuid(), nome, perfil, lidoEm }));
    const base = { autorNome: 'Ana Nogueira', encerradoEm: null, expirado: false, versao: 1 };
    const avisos = [
      { ...base, id: uuid(), unidadeId: u.id, unidadeNome: u.name, titulo: 'Troca do óleo da fritadeira 2', texto: 'Na quarta, antes do almoço, a fritadeira 2 recebe óleo novo. Registre a troca no app, em Produção.', importante: true, validoAte: null, publicadoEm: iso(agora - 30 * 3600_000), alteradoEm: iso(agora - 30 * 3600_000), lidoEm: gestao ? null : iso(agora - 3 * 3600_000), leitura },
      { ...base, id: uuid(), unidadeId: null, unidadeNome: null, titulo: 'Visita técnica na sexta', texto: 'A nutricionista passa às 9h. Deixe as planilhas de temperatura da semana à mão.', importante: false, validoAte: hojeIso(), publicadoEm: iso(agora - 50 * 3600_000), alteradoEm: iso(agora - 50 * 3600_000), lidoEm: null, leitura: leitura.map(p => ({ ...p, lidoEm: null })) },
    ];
    return { gestao, avisos: gestao ? avisos : avisos.map(({ leitura: _, ...a }) => a) };
  }

  function create({ api, dialog, getAccount, getUnits, pessoa, toast, onChanged }) {
    let dono = null, m = null, carregando = false, falha = '';
    const demo = () => !getAccount();
    const unidades = () => getUnits() || [];
    const ehGestao = () => (m ? m.gestao : demo() ? GESTAO.includes(pessoa()?.role) : getAccount()?.canManageUnits === true);

    function reiniciarSeTrocouConta() {
      const atual = getAccount()?.id || `demo:${pessoa()?.role || ''}`;
      if (dono === atual) return;
      dono = atual; m = null; falha = ''; carregando = false;
      if (demo()) m = exemplo(unidades(), GESTAO.includes(pessoa()?.role));
    }

    async function carregar(forcar = false) {
      reiniciarSeTrocouConta();
      if (demo() || carregando || (m && !forcar)) return;
      carregando = true; const pedido = dono;
      try { const lido = await api.loadNotices(); if (pedido === dono) { m = lido; falha = ''; } }
      catch (error) { if (pedido === dono) falha = error.message || 'Não foi possível carregar o mural.'; }
      finally { if (pedido === dono) { carregando = false; onChanged(); } }
    }

    const emVigor = a => !a.encerradoEm && !a.expirado;
    const paraQuem = a => a.unidadeId ? (a.unidadeNome || 'Unidade') : 'Todas as unidades';

    function leituraDoAviso(a) {
      const lista = a.leitura || [];
      const lidos = lista.filter(p => p.lidoEm), faltam = lista.filter(p => !p.lidoEm);
      if (!lista.length) return `<p class="mural-reading"><span>Ninguém recebe este aviso ainda: nenhuma pessoa da equipe ou cliente tem acesso ${a.unidadeId ? 'a esta unidade' : 'a uma unidade'}.</span></p>`;
      const pct = Math.round((lidos.length / lista.length) * 100);
      const nomes = arr => arr.map(p => `<li>${esc(p.nome)}${p.perfil === 'cliente' ? ' <small>(cliente)</small>' : ''}${p.lidoEm ? ` <small>· ${esc(quando(p.lidoEm))}</small>` : ''}</li>`).join('');
      return `<div class="mural-reading"><span><b>${lidos.length} de ${lista.length}</b> ${lista.length === 1 ? 'pessoa confirmou' : 'pessoas confirmaram'} a leitura</span>
        <span class="client-bar" aria-hidden="true"><i style="width:${pct}%"></i></span>
        <details><summary>Quem leu e quem falta</summary><div class="mural-people">
          <div><h3>Ainda não leram (${faltam.length})</h3>${faltam.length ? `<ul>${nomes(faltam)}</ul>` : '<p class="field-hint">Todos leram.</p>'}</div>
          <div><h3>Leram (${lidos.length})</h3>${lidos.length ? `<ul>${nomes(lidos)}</ul>` : '<p class="field-hint">Ninguém confirmou ainda.</p>'}</div>
        </div></details></div>`;
    }

    function cartao(a, gestao) {
      const situacao = a.encerradoEm ? '<span class="status-pill">Encerrado</span>' : a.expirado ? '<span class="status-pill">Vencido</span>' : a.importante ? '<span class="status-pill status-warn">Importante</span>' : '';
      const meta = [paraQuem(a), `publicado em ${quando(a.publicadoEm)}${a.autorNome ? ` por ${a.autorNome}` : ''}`,
        a.validoAte ? `válido até ${dataBr(a.validoAte)}` : '', a.alteradoEm && a.alteradoEm !== a.publicadoEm ? `texto alterado em ${quando(a.alteradoEm)}` : ''].filter(Boolean).map(esc).join(' · ');
      const rodape = gestao
        ? (emVigor(a) ? `<div class="record-card-foot"><span></span><span class="mural-actions"><button class="inline-link" type="button" data-mural-edit="${esc(a.id)}">Editar</button><button class="inline-link mural-close" type="button" data-mural-archive="${esc(a.id)}">Encerrar aviso</button></span></div>` : '')
        : (a.lidoEm ? `<p class="mural-done">Você confirmou a leitura em ${esc(quando(a.lidoEm))}.</p>`
          : `<div class="record-card-foot"><span class="field-hint">Confirme depois de ler. A gestão vê quem já leu.</span><button class="button button-primary button-small" type="button" data-mural-read="${esc(a.id)}">Li e entendi</button></div>`);
      return `<article class="record-card mural-card${a.importante && emVigor(a) ? ' is-important' : ''}${emVigor(a) ? '' : ' is-muted'}${!gestao && !a.lidoEm ? ' is-unread' : ''}" aria-labelledby="aviso-${esc(a.id)}">
        <div class="record-card-head"><h2 id="aviso-${esc(a.id)}">${esc(a.titulo)}</h2>${situacao}</div>
        <p class="mural-meta">${meta}</p>
        <p class="mural-text">${esc(a.texto)}</p>
        ${gestao ? leituraDoAviso(a) : ''}${rodape}</article>`;
    }

    function render() {
      reiniciarSeTrocouConta();
      if (!m && !falha) void carregar();
      const gestao = ehGestao();
      const acoes = gestao ? '<div class="page-header-actions"><button class="button button-primary" type="button" data-mural-new>Novo aviso</button></div>' : '';
      const cabecalho = `<header class="page-header"><div class="page-header-copy"><span class="eyebrow-page">EQUIPE</span><h1 tabindex="-1">Mural</h1><p>${gestao ? 'Avisos para a equipe da cozinha e para os clientes, com confirmação de leitura.' : 'Avisos da consultoria para a sua unidade. Confirme quando tiver lido.'}</p></div>${acoes}</header>`;
      if (falha) return `${cabecalho}<div class="callout" role="alert">${esc(falha)} <button class="button button-secondary button-small" type="button" data-mural-retry>Tentar de novo</button></div>`;
      if (!m) return `${cabecalho}<section class="card card-pad" aria-busy="true"><p>Carregando o mural…</p></section>`;
      const vigentes = m.avisos.filter(emVigor), antigos = m.avisos.filter(a => !emVigor(a));
      const nota = demo() ? '<p class="field-hint">Na prévia os avisos são de exemplo.</p>' : '';
      if (!gestao) {
        const ordenados = [...vigentes].sort((a, b) => Number(Boolean(a.lidoEm)) - Number(Boolean(b.lidoEm)));
        const pendentes = ordenados.filter(a => !a.lidoEm).length;
        const resumo = ordenados.length ? `<p class="client-summary"><span><b>${pendentes}</b> ${pendentes === 1 ? 'aviso para confirmar' : 'avisos para confirmar'}</span><span><b>${ordenados.length - pendentes}</b> já ${ordenados.length - pendentes === 1 ? 'lido' : 'lidos'}</span></p>` : '';
        return `${cabecalho}${resumo}<div class="mural-list">${ordenados.map(a => cartao(a, false)).join('') || '<div class="empty-state"><b>Nenhum aviso em vigor</b>Quando a consultoria publicar um aviso para a sua unidade, ele aparece aqui.</div>'}</div>${nota}`;
      }
      const faltam = vigentes.reduce((s, a) => s + (a.leitura || []).filter(p => !p.lidoEm).length, 0);
      const resumo = vigentes.length ? `<p class="client-summary"><span><b>${vigentes.length}</b> ${vigentes.length === 1 ? 'aviso em vigor' : 'avisos em vigor'}</span><span class="${faltam ? 'is-danger' : ''}"><b>${faltam}</b> ${faltam === 1 ? 'confirmação pendente' : 'confirmações pendentes'}</span></p>` : '';
      const lista = vigentes.map(a => cartao(a, true)).join('') || '<div class="empty-state"><b>Nenhum aviso em vigor</b>Publique um aviso para uma unidade ou para todas. A equipe da cozinha e os clientes confirmam a leitura no app ou aqui no portal.</div>';
      const historico = antigos.length ? `<h2 class="mural-h2">Encerrados e vencidos</h2><div class="mural-list">${antigos.map(a => cartao(a, true)).join('')}</div>` : '';
      return `${cabecalho}${resumo}<div class="mural-list">${lista}</div>${historico}${nota}`;
    }

    function editar(aviso) {
      const a = aviso || { id: uuid(), versao: 0, unidadeId: null, importante: false, validoAte: null };
      if (dialog.open) dialog.close();
      dialog.classList.add('client-dialog'); dialog.addEventListener('close', () => dialog.classList.remove('client-dialog'), { once: true });
      const opcoes = `<option value="">Todas as unidades</option>${unidades().map(u => `<option value="${esc(u.id)}" ${u.id === a.unidadeId ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}`;
      dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${aviso ? 'Editar aviso' : 'Novo aviso'}</h2><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Fechar">×</button></div>
        <form class="dialog-form" data-mural-form novalidate>
          <label class="field-label">Título<input name="titulo" value="${esc(a.titulo || '')}" required minlength="2" maxlength="120" placeholder="Ex.: Troca do óleo da fritadeira 2"></label>
          <label class="field-label">Texto<textarea name="texto" rows="5" maxlength="2000" required>${esc(a.texto || '')}</textarea></label>
          <div class="grid-two"><label class="field-label">Para quem<select name="unidadeId">${opcoes}</select></label>
          <label class="field-label">Válido até (opcional)<input name="validoAte" type="date" min="${hojeIso()}" value="${esc(a.validoAte || '')}" aria-describedby="dica-validade"></label></div>
          <p class="field-hint" id="dica-validade">Recebem a equipe da cozinha e os clientes com acesso à unidade escolhida. Sem data, o aviso fica até você encerrar.</p>
          <label class="client-unit"><input type="checkbox" name="importante" ${a.importante ? 'checked' : ''}> Importante: aparece primeiro e destacado</label>
          ${aviso ? '<p class="field-hint">Mudar o título ou o texto pede nova confirmação de leitura de todos.</p>' : ''}
          <p class="field-error" role="alert" tabindex="-1" data-mural-error hidden></p>
          <div class="dialog-actions"><button type="button" class="button button-secondary" data-action="close-dialog">Cancelar</button><button type="submit" class="button button-primary">${aviso ? 'Salvar' : 'Publicar'}</button></div>
        </form>`;
      const form = dialog.querySelector('[data-mural-form]'), erro = dialog.querySelector('[data-mural-error]');
      const mostrar = msg => { erro.textContent = msg; erro.hidden = false; erro.focus(); };
      form.addEventListener('submit', async event => {
        event.preventDefault(); erro.hidden = true;
        const titulo = form.elements.titulo.value.trim(), texto = form.elements.texto.value.trim();
        if (titulo.length < 2) return mostrar('Dê um título ao aviso (2 a 120 caracteres).');
        if (!texto) return mostrar('Escreva o texto do aviso.');
        const validoAte = form.elements.validoAte.value || null;
        if (validoAte && validoAte < hojeIso()) return mostrar('A data de validade já passou. Escolha hoje ou uma data futura.');
        const dados = { titulo, texto, unidadeId: form.elements.unidadeId.value || null, validoAte, importante: form.elements.importante.checked };
        const botao = form.querySelector('[type=submit]'); botao.disabled = true;
        try {
          if (demo()) {
            const u = unidades().find(x => x.id === dados.unidadeId), agora = new Date().toISOString(), mudou = aviso && (aviso.titulo !== titulo || aviso.texto !== texto);
            const novo = { ...a, ...dados, unidadeNome: u?.name || null, versao: a.versao + 1, autorNome: a.autorNome || 'Ana Nogueira', publicadoEm: a.publicadoEm || agora,
              alteradoEm: !aviso || mudou ? agora : a.alteradoEm, encerradoEm: null, expirado: false, lidoEm: null,
              leitura: (a.leitura || exemplo(unidades(), true).avisos[0].leitura).map(p => ({ ...p, lidoEm: !aviso || mudou ? null : p.lidoEm })) };
            const i = m.avisos.findIndex(x => x.id === a.id); if (i >= 0) m.avisos[i] = novo; else m.avisos.unshift(novo);
          } else { await api.saveNotice(a.id, a.versao, dados); await carregar(true); }
          dialog.close(); toast(aviso ? 'Aviso atualizado.' : 'Aviso publicado.'); onChanged();
        } catch (error) { mostrar(error.message || 'Não foi possível salvar.'); }
        finally { botao.disabled = false; }
      });
      dialog.showModal(); form.elements.titulo.focus();
    }

    async function encerrar(a) {
      if (!window.confirm(`Encerrar "${a.titulo}"? O aviso sai do mural de quem recebe; você continua vendo quem leu.`)) return;
      try {
        if (demo()) Object.assign(a, { encerradoEm: new Date().toISOString(), versao: a.versao + 1 });
        else { await api.archiveNotice(a.id, a.versao); await carregar(true); }
        toast('Aviso encerrado.'); onChanged();
      } catch (error) { toast(error.message || 'Não foi possível encerrar o aviso.', 'error'); }
    }

    async function confirmar(a, botao) {
      botao.disabled = true;
      try {
        if (demo()) a.lidoEm = new Date().toISOString();
        else { await api.confirmNotice(a.id, a.versao); await carregar(true); }
        toast('Leitura confirmada.'); onChanged();
      } catch (error) {
        botao.disabled = false;
        toast(error.message || 'Não foi possível confirmar a leitura.', 'error');
        if (!demo()) await carregar(true);
      }
    }

    function bind(root) {
      const achar = id => m?.avisos.find(a => a.id === id);
      root.querySelector('[data-mural-retry]')?.addEventListener('click', () => { falha = ''; m = null; onChanged(); });
      root.querySelector('[data-mural-new]')?.addEventListener('click', () => m && editar(null));
      root.querySelectorAll('[data-mural-edit]').forEach(b => b.addEventListener('click', () => editar(achar(b.dataset.muralEdit))));
      root.querySelectorAll('[data-mural-archive]').forEach(b => b.addEventListener('click', () => { const a = achar(b.dataset.muralArchive); if (a) void encerrar(a); }));
      root.querySelectorAll('[data-mural-read]').forEach(b => b.addEventListener('click', () => { const a = achar(b.dataset.muralRead); if (a) void confirmar(a, b); }));
    }

    /** Avisos em vigor que a pessoa ainda não confirmou (para o contador do menu). */
    const pendentes = () => (m && !m.gestao ? m.avisos.filter(a => emVigor(a) && !a.lidoEm).length : 0);

    return { render, bind, pendentes };
  }

  Object.defineProperty(window, 'BopraMural', { value: Object.freeze({ create }), writable: false, configurable: false });
})();
