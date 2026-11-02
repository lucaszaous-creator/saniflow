// Treinamentos (docs/plano-ondas-1-4.md, item 12). Área própria, fora do
// portal.js: o portal registra a área e chama render/bind.
//
// O conteúdo dos cursos vem de dados/treinamentos.json, o mesmo arquivo que o
// app Android empacota. A nota não é calculada aqui: o portal manda as
// respostas e mostra o que o servidor devolveu (nota, aprovação, validade).
// A gestão vê a equipe por unidade, atribui cursos e baixa o registro em PDF
// de cada pessoa; a equipe da cozinha faz os cursos; o cliente só acompanha.
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ARQUIVO = 'dados/treinamentos.json?v=20261030-5';
  const hojeIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const dataBr = iso => { const [a, m, d] = String(iso || '').slice(0, 10).split('-'); return d ? `${d}/${m}/${a}` : '—'; };
  const diasAte = (iso, hoje) => Math.round((Date.parse(iso + 'T12:00:00Z') - Date.parse(hoje + 'T12:00:00Z')) / 86_400_000);
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)));
  const maisMeses = (iso, meses) => { const [a, m, d] = iso.split('-').map(Number); const alvo = new Date(Date.UTC(a, m - 1 + meses, 1)); const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate(); alvo.setUTCDate(Math.min(d, ultimo)); return alvo.toISOString().slice(0, 10); };
  const AVISO_DIAS = 30;

  /*
   * Rótulo da situação no dia. "em-dia" que vence em até 30 dias já avisa;
   * "pendente" com prazo passado vira "Prazo vencido". A situação em si vem do
   * servidor (a mesma conta do app); aqui só se escolhe a frase.
   */
  function rotulo(s, hoje) {
    if (!s || s.situacao === 'disponivel') return { texto: 'Não atribuído', curto: '—', tom: '' };
    if (s.situacao === 'em-dia') {
      const dias = diasAte(s.validoAte, hoje);
      return dias <= AVISO_DIAS ? { texto: dias === 0 ? 'Vence hoje' : `Vence em ${dias} ${dias === 1 ? 'dia' : 'dias'}`, curto: 'Vence logo', tom: 'status-warn', apoio: `até ${dataBr(s.validoAte)}` }
        : { texto: 'Em dia', curto: 'Em dia', tom: 'status-good', apoio: `até ${dataBr(s.validoAte)}` };
    }
    if (s.situacao === 'vencido') return { texto: 'Vencido', curto: 'Vencido', tom: 'status-danger', apoio: `desde ${dataBr(s.validoAte)}` };
    if (s.prazo && s.prazo < hoje) return { texto: 'Prazo vencido', curto: 'Prazo vencido', tom: 'status-danger', apoio: `prazo ${dataBr(s.prazo)}` };
    return { texto: 'Pendente', curto: 'Pendente', tom: 'status-warn', apoio: s.prazo ? `prazo ${dataBr(s.prazo)}` : 'sem prazo' };
  }

  // Prévia sem conta: pessoas e situações de exemplo, com o conteúdo de verdade.
  function exemplo(units, conteudo) {
    const hoje = hojeIso(), u = units.map(x => x.id);
    const pessoas = [
      { id: 'demo-julia', nome: 'Júlia Ramos', unidades: u.slice(0, 1) },
      { id: 'demo-carlos', nome: 'Carlos Mendes', unidades: u.slice(0, 1) },
      { id: 'demo-patricia', nome: 'Patrícia Alves', unidades: u.slice(1, 2) },
    ];
    const cursos = conteudo.cursos.map(c => ({ id: c.id, versao: c.versao, titulo: c.titulo, duracaoMinutos: c.duracaoMinutos, notaMinima: c.notaMinima, validadeMeses: c.validadeMeses, perguntas: c.questionario.perguntas.length }));
    const conclusao = (pessoaId, cursoId, diasAtras, nota = 100) => {
      const d = new Date(Date.parse(hoje + 'T12:00:00Z') - diasAtras * 86_400_000).toISOString().slice(0, 10);
      return { id: uuid(), pessoaId, cursoId, cursoVersao: 1, acertos: Math.round(nota / 20), total: 5, nota, aprovado: nota >= 80, concluidoEm: d + 'T13:00:00Z', validoAte: nota >= 80 ? maisMeses(d, 12) : null };
    };
    const conclusoes = [
      conclusao('demo-julia', 'higiene-das-maos', 40), conclusao('demo-julia', 'temperaturas-seguras', 350, 80),
      conclusao('demo-carlos', 'higiene-das-maos', 400), conclusao('demo-carlos', 'temperaturas-seguras', 3, 60),
      conclusao('demo-patricia', 'alergenicos', 10),
    ];
    const atribuicoes = [
      { id: uuid(), cursoId: 'higiene-das-maos', cursoVersao: 1, pessoaId: null, unidadeId: u[0] || null, prazo: null, versao: 1 },
      { id: uuid(), cursoId: 'temperaturas-seguras', cursoVersao: 1, pessoaId: null, unidadeId: u[0] || null, prazo: maisMeses(hoje, 1), versao: 1 },
      { id: uuid(), cursoId: 'alergenicos', cursoVersao: 1, pessoaId: 'demo-patricia', unidadeId: null, prazo: null, versao: 1 },
    ].filter(a => a.unidadeId || a.pessoaId);
    const g = { hoje, podeAtribuir: true, cursos, unidades: units.map(x => ({ id: x.id, nome: x.name })), pessoas, atribuicoes, conclusoes, situacoes: [] };
    g.situacoes = situacoesLocais(g, pessoas.map(p => p.id), false);
    return g;
  }

  // Mesma regra do servidor (app_private.training_status), só para a prévia.
  function situacoesLocais(g, pessoas, todos) {
    const linhas = [];
    for (const p of pessoas) for (const c of g.cursos) {
      const pessoa = g.pessoas?.find(x => x.id === p);
      const alvo = g.atribuicoes.filter(a => a.cursoId === c.id && (a.pessoaId === p || (a.unidadeId && pessoa?.unidades.includes(a.unidadeId))));
      const minhas = g.conclusoes.filter(x => x.pessoaId === p && x.cursoId === c.id);
      const ok = minhas.filter(x => x.aprovado).sort((a, b) => b.concluidoEm.localeCompare(a.concluidoEm))[0];
      if (!todos && !alvo.length && !minhas.length) continue;
      const prazos = alvo.map(a => a.prazo).filter(Boolean).sort();
      linhas.push({ pessoaId: p, cursoId: c.id, situacao: ok ? (ok.validoAte >= g.hoje ? 'em-dia' : 'vencido') : alvo.length ? 'pendente' : 'disponivel', atribuido: alvo.length > 0,
        prazo: prazos[0] || null, nota: ok?.nota ?? null, cursoVersao: ok?.cursoVersao ?? null, concluidoEm: ok?.concluidoEm ?? null, validoAte: ok?.validoAte ?? null });
    }
    return linhas;
  }

  function create({ api, dialog, getAccount, getUnits, getRole, paraRelatorio, toast, onChanged, tutoriais }) {
    let dono = null, conteudo = null, painel = null, meus = null, carregando = false, falha = '', filtroUnidade = 'all';
    // Abas da área: os cursos da equipe (registro de capacitação) e os vídeos
    // "Como usar o Bopra" (tutoriais.js), que ensinam a usar o portal.
    let aba = 'cursos';
    const demo = () => !getAccount();
    const modo = () => { const r = getRole(); return r === 'Equipe da cozinha' ? 'equipe' : r === 'Cliente' ? 'cliente' : 'gestao'; };
    const doConteudo = id => conteudo?.cursos.find(c => c.id === id);

    function reiniciarSeTrocouConta() {
      const atual = `${getAccount()?.id || 'demo'}:${getRole()}`;
      if (dono === atual) return;
      dono = atual; painel = null; meus = null; falha = ''; carregando = false;
    }

    async function carregar(forcar = false) {
      reiniciarSeTrocouConta();
      if (carregando || (!forcar && conteudo && (modo() === 'equipe' ? meus : painel))) return;
      carregando = true; const pedido = dono;
      try {
        if (!conteudo) {
          const resposta = await fetch(ARQUIVO, { credentials: 'same-origin' });
          if (!resposta.ok) throw new Error('Não foi possível carregar os cursos.');
          conteudo = await resposta.json();
        }
        if (demo()) {
          const g = exemplo(getUnits() || [], conteudo);
          if (pedido === dono) {
            painel = g;
            // Na prévia, a "pessoa da cozinha" é a Júlia.
            const minhas = situacoesLocais(g, ['demo-julia'], true);
            meus = meus || { hoje: g.hoje, cursos: g.cursos, situacoes: minhas, conclusoes: g.conclusoes.filter(c => c.pessoaId === 'demo-julia') };
          }
        } else if (modo() === 'equipe') {
          const lido = await api.loadMyTrainings();
          if (pedido === dono) meus = lido;
        } else {
          const lido = await api.loadTrainings();
          if (pedido === dono) painel = lido;
        }
        if (pedido === dono) falha = '';
      } catch (error) { if (pedido === dono) falha = error.message || 'Não foi possível carregar os treinamentos.'; }
      finally { if (pedido === dono) { carregando = false; onChanged(); } }
    }

    const cabecalho = (titulo, texto, acoes = '') => `<header class="page-header"><div class="page-header-copy"><h1 tabindex="-1">${esc(titulo)}</h1><p>${esc(texto)}</p></div>${acoes}</header>`;

    function abas(m) {
      const lista = [['cursos', m === 'equipe' ? 'Meus cursos' : 'Cursos da equipe'], ['como-usar', 'Como usar o Bopra']];
      return `<div class="client-tabs training-tabs" role="tablist" aria-label="Seções de treinamentos">${lista.map(([id, rotulo]) => `<button type="button" role="tab" class="client-tab" id="training-tab-${id}" aria-controls="training-panel" aria-selected="${aba === id}" tabindex="${aba === id ? 0 : -1}" data-training-tab="${id}">${rotulo}</button>`).join('')}</div>`;
    }

    function render() {
      reiniciarSeTrocouConta();
      const m = modo();
      if (aba === 'como-usar' && tutoriais) {
        const titulo = m === 'equipe' ? 'Meus treinamentos' : 'Treinamentos';
        return cabecalho(titulo, 'Vídeos curtos que mostram, passo a passo, como usar cada área do portal. Depois de assistir, o guia da área ajuda a repetir.')
          + abas(m) + `<div id="training-panel" role="tabpanel" aria-labelledby="training-tab-como-usar">${tutoriais.render()}</div>`;
      }
      return renderAbaCursos(m);
    }

    function renderAbaCursos(m) {
      const pronto = conteudo && (m === 'equipe' ? meus : painel);
      if (!pronto && !falha) void carregar();
      const titulo = m === 'equipe' ? 'Meus treinamentos' : 'Treinamentos';
      const texto = m === 'equipe' ? 'Cursos curtos de boas práticas. Leia as lições e responda o questionário: com a nota mínima, o curso fica em dia.'
        : 'Cursos curtos para a equipe da cozinha, com questionário. Cada aprovação fica registrada com data, nota e validade.';
      const acoes = m === 'gestao' && pronto ? `<div class="page-header-actions"><button class="button button-primary" type="button" data-training-assign>Atribuir curso</button></div>` : '';
      if (falha) return `${cabecalho(titulo, texto)}<div class="callout" role="alert">${esc(falha)} <button class="button button-secondary button-small" type="button" data-training-retry>Tentar de novo</button></div>`;
      if (!pronto) return `${cabecalho(titulo, texto)}<section class="card card-pad" aria-busy="true"><p>Carregando treinamentos…</p></section>`;
      return cabecalho(titulo, texto, acoes) + (tutoriais ? abas(m) : '') + `<div id="training-panel" role="tabpanel" aria-labelledby="training-tab-cursos">${m === 'equipe' ? renderEquipe() : renderPainel(m)}${rodape()}</div>`;
    }

    function rodape() {
      return `<p class="field-hint training-foot">${esc(conteudo.requisitoLegal.texto)}${demo() ? ' Na prévia, pessoas e resultados são de exemplo.' : ''}</p>`;
    }

    // ── Equipe da cozinha ──────────────────────────────────────────────────

    function renderEquipe() {
      const hoje = meus.hoje || hojeIso();
      const ordem = s => ({ vencido: 0, pendente: 1, disponivel: 3, 'em-dia': 2 }[s?.situacao] ?? 4);
      const cursos = [...meus.cursos].sort((a, b) => ordem(meus.situacoes.find(s => s.cursoId === a.id)) - ordem(meus.situacoes.find(s => s.cursoId === b.id)) || a.titulo.localeCompare(b.titulo, 'pt-BR'));
      const pendentes = meus.situacoes.filter(s => s.situacao === 'pendente' || s.situacao === 'vencido').length;
      const resumo = pendentes ? `<p class="callout training-callout"><b>${pendentes} ${pendentes === 1 ? 'curso pede' : 'cursos pedem'} sua atenção.</b> Comece pelos que estão no topo.</p>` : '';
      const cartoes = cursos.map(c => {
        const s = meus.situacoes.find(x => x.cursoId === c.id), r = rotulo(s, hoje), info = doConteudo(c.id);
        const ultima = meus.conclusoes.find(x => x.cursoId === c.id);
        const botao = !s || s.situacao === 'disponivel' || s.situacao === 'pendente' ? 'Começar' : s.situacao === 'vencido' ? 'Refazer' : 'Rever o curso';
        return `<article class="training-course" data-training-course="${esc(c.id)}">
          <div class="training-course-copy"><h2>${esc(c.titulo)}</h2><p>${esc(info?.resumo || '')}</p>
            <small>${c.duracaoMinutos} min · ${info?.licoes.length || 0} lições · nota mínima ${c.notaMinima}%${ultima && !ultima.aprovado && s?.situacao !== 'em-dia' ? ` · última tentativa: ${ultima.nota}%` : ''}</small></div>
          <div class="training-course-side">${r.tom ? `<span class="status-pill ${r.tom}">${esc(r.texto)}</span>` : '<span class="training-muted">Opcional</span>'}${r.apoio ? `<small>${esc(r.apoio)}</small>` : ''}
            <button class="button ${botao === 'Rever o curso' ? 'button-secondary' : 'button-primary'} button-small" type="button" data-training-open="${esc(c.id)}">${botao}</button></div>
        </article>`;
      }).join('');
      return `${resumo}<section class="training-list" aria-label="Cursos">${cartoes}</section>`;
    }

    // ── Gestão e cliente ───────────────────────────────────────────────────

    function pessoasDoFiltro() {
      return painel.pessoas.filter(p => filtroUnidade === 'all' || p.unidades.includes(filtroUnidade));
    }

    function renderPainel(m) {
      const hoje = painel.hoje || hojeIso(), gestao = m === 'gestao' && painel.podeAtribuir !== false;
      const pessoas = pessoasDoFiltro();
      const nomeDaUnidade = id => painel.unidades.find(u => u.id === id)?.nome || 'Unidade';
      const situacao = (p, c) => painel.situacoes.find(s => s.pessoaId === p && s.cursoId === c);
      const comVencido = pessoas.filter(p => painel.situacoes.some(s => s.pessoaId === p.id && (s.situacao === 'vencido' || (s.situacao === 'pendente' && s.prazo && s.prazo < hoje)))).length;
      const comPendente = pessoas.filter(p => painel.situacoes.some(s => s.pessoaId === p.id && s.situacao === 'pendente')).length;
      const filtro = painel.unidades.length > 1 ? `<div class="toolbar"><label class="field-label">Unidade<select data-training-unit><option value="all">Todas as unidades</option>${painel.unidades.map(u => `<option value="${esc(u.id)}" ${filtroUnidade === u.id ? 'selected' : ''}>${esc(u.nome)}</option>`).join('')}</select></label></div>` : '';
      const resumo = pessoas.length ? `<p class="client-summary"><span><b>${pessoas.length}</b> ${pessoas.length === 1 ? 'pessoa' : 'pessoas'} na equipe</span><span${comVencido ? ' class="is-danger"' : ''}><b>${comVencido}</b> com curso vencido ou fora do prazo</span><span><b>${comPendente}</b> com curso pendente</span></p>` : '';
      const colunas = painel.cursos.map(c => `<th scope="col">${esc(c.titulo)}</th>`).join('');
      const linhas = pessoas.map(p => `<tr data-training-person="${esc(p.nome)}"><th scope="row"><b>${esc(p.nome)}</b><small>${p.unidades.length ? esc(p.unidades.map(nomeDaUnidade).join(', ')) : 'Sem unidade'}</small></th>
        ${painel.cursos.map(c => { const r = rotulo(situacao(p.id, c.id), hoje); return `<td>${r.tom ? `<span class="status-pill ${r.tom}">${esc(r.curto)}</span>${r.apoio ? `<small>${esc(r.apoio)}</small>` : ''}` : '<span class="training-muted" aria-label="Não atribuído">—</span>'}</td>`; }).join('')}
        ${gestao ? `<td><button class="inline-link" type="button" data-training-pdf="${esc(p.id)}">Registro em PDF</button></td>` : ''}</tr>`).join('');
      const vazio = `<tr><td colspan="${painel.cursos.length + 2}"><div class="empty-state"><b>Ninguém da equipe da cozinha${filtroUnidade === 'all' ? '' : ' nesta unidade'}</b>${gestao ? 'Cadastre as pessoas em Equipe e membros, com o perfil Equipe da cozinha e acesso à unidade.' : 'A consultoria cadastra a equipe e atribui os cursos.'}</div></td></tr>`;
      const matriz = `<section class="card"><div class="table-wrap"><table class="training-matrix"><caption class="visually-hidden">Situação de cada pessoa em cada curso</caption>
        <thead><tr><th scope="col">PESSOA</th>${colunas}${gestao ? '<th scope="col"><span class="visually-hidden">Registro</span></th>' : ''}</tr></thead><tbody>${linhas || vazio}</tbody></table></div></section>`;
      return `${filtro}${resumo}${matriz}${gestao ? renderAtribuicoes(nomeDaUnidade) : ''}${renderCursos(gestao)}`;
    }

    function destino(a, nomeDaUnidade) {
      if (a.unidadeId) return `${nomeDaUnidade(a.unidadeId)} (toda a equipe da unidade)`;
      return painel.pessoas.find(p => p.id === a.pessoaId)?.nome || 'Pessoa sem acesso ativo';
    }

    function renderAtribuicoes(nomeDaUnidade) {
      const itens = painel.atribuicoes.filter(a => filtroUnidade === 'all' || a.unidadeId === filtroUnidade || painel.pessoas.find(p => p.id === a.pessoaId)?.unidades.includes(filtroUnidade))
        .map(a => `<li class="training-assignment" data-training-assignment="${esc(a.id)}"><div><b>${esc(painel.cursos.find(c => c.id === a.cursoId)?.titulo || a.cursoId)}</b><small>${esc(destino(a, nomeDaUnidade))} · ${a.prazo ? `prazo ${dataBr(a.prazo)}` : 'sem prazo'}</small></div>
          <div class="training-assignment-actions"><button class="inline-link" type="button" data-training-due="${esc(a.id)}">Mudar prazo</button><button class="inline-link training-remove" type="button" data-training-remove="${esc(a.id)}">Remover</button></div></li>`).join('');
      return `<h2 class="training-h2">Atribuições</h2><section class="card card-pad">${itens ? `<ul class="training-assignments">${itens}</ul>` : '<p class="field-hint">Nenhum curso atribuído ainda. Atribua à unidade inteira ou a uma pessoa; quem entrar depois na unidade já recebe os cursos dela.</p>'}</section>`;
    }

    function renderCursos(gestao) {
      const legislacao = id => ({ 'rdc-216-2004': 'RDC 216/2004', 'rdc-727-2022': 'RDC 727/2022', 'portaria-cvs-3-2026-sp': 'CVS 3/2026 (SP)', 'portaria-cvs-5-2013-sp': 'CVS 5/2013 (SP)', 'portaria-sms-2619-2011-sp': 'SMS 2.619/2011 (São Paulo)' }[id] || id);
      const cartoes = painel.cursos.map(c => { const info = doConteudo(c.id); return `<article class="training-course"><div class="training-course-copy"><h2>${esc(c.titulo)}</h2><p>${esc(info?.resumo || '')}</p>
        <small>${c.duracaoMinutos} min · ${info?.licoes.length || 0} lições · ${c.perguntas} perguntas · nota mínima ${c.notaMinima}% · vale ${c.validadeMeses} meses · versão ${c.versao}</small>
        ${info?.normas?.length ? `<small>Base: ${esc(info.normas.map(n => legislacao(n.id)).join(', '))}</small>` : ''}</div>
        <div class="training-course-side"><button class="button button-secondary button-small" type="button" data-training-open="${esc(c.id)}">Ver o curso</button>${gestao ? `<button class="inline-link" type="button" data-training-assign-course="${esc(c.id)}">Atribuir</button>` : ''}</div></article>`; }).join('');
      return `<h2 class="training-h2">Cursos</h2><section class="training-list" aria-label="Cursos disponíveis">${cartoes}</section>`;
    }

    // ── Diálogos da gestão ─────────────────────────────────────────────────

    function abrirForm(titulo, corpo, aoSalvar) {
      if (dialog.open) dialog.close();
      dialog.classList.add('client-dialog'); dialog.addEventListener('close', () => dialog.classList.remove('client-dialog'), { once: true });
      dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${esc(titulo)}</h2><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Fechar">×</button></div>
        <form class="dialog-form" data-training-form novalidate>${corpo}<p class="field-error" role="alert" tabindex="-1" data-training-error hidden></p>
        <div class="dialog-actions"><button type="button" class="button button-secondary" data-action="close-dialog">Cancelar</button><button type="submit" class="button button-primary">Salvar</button></div></form>`;
      const form = dialog.querySelector('[data-training-form]');
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const erro = dialog.querySelector('[data-training-error]'), botao = form.querySelector('[type=submit]');
        erro.hidden = true; botao.disabled = true;
        try { await aoSalvar(new FormData(form)); dialog.close(); }
        catch (error) { erro.textContent = error.message || 'Não foi possível salvar.'; erro.hidden = false; erro.focus(); }
        finally { botao.disabled = false; }
      });
      dialog.showModal();
      form.querySelector('select,input')?.focus();
      return form;
    }

    async function gravarAtribuicao(id, versao, dados) {
      if (demo()) {
        const atual = painel.atribuicoes.find(a => a.id === id);
        if (!atual && painel.atribuicoes.some(a => a.cursoId === dados.cursoId && ((dados.pessoaId && a.pessoaId === dados.pessoaId) || (dados.unidadeId && a.unidadeId === dados.unidadeId)))) throw new Error('Este curso já está atribuído a esse destino.');
        if (atual) { atual.prazo = dados.prazo; atual.versao += 1; } else painel.atribuicoes.push({ id, cursoVersao: 1, versao: 1, ...dados });
        painel.situacoes = situacoesLocais(painel, painel.pessoas.map(p => p.id), false);
        return;
      }
      await api.saveTrainingAssignment(id, versao, dados);
      await carregar(true);
    }

    function formAtribuir(cursoId) {
      const opcoesCurso = painel.cursos.map(c => `<option value="${esc(c.id)}" ${c.id === cursoId ? 'selected' : ''}>${esc(c.titulo)}</option>`).join('');
      const unidades = painel.unidades.map(u => `<option value="unidade:${esc(u.id)}" ${filtroUnidade === u.id ? 'selected' : ''}>${esc(u.nome)} · toda a equipe</option>`).join('');
      const pessoas = painel.pessoas.map(p => `<option value="pessoa:${esc(p.id)}">${esc(p.nome)}</option>`).join('');
      abrirForm('Atribuir curso', `
        <label class="field-label">Curso<select name="cursoId" required>${opcoesCurso}</select></label>
        <label class="field-label">Para quem<select name="destino" required>${unidades ? `<optgroup label="Unidade inteira">${unidades}</optgroup>` : ''}${pessoas ? `<optgroup label="Uma pessoa">${pessoas}</optgroup>` : ''}</select></label>
        <label class="field-label">Prazo (opcional)<input type="date" name="prazo" min="${hojeIso()}"></label>
        <p class="field-hint">Na unidade inteira, o curso vale para quem tem acesso a ela hoje e para quem entrar depois. A pessoa vê o curso como pendente no app e no portal.</p>`,
      async f => {
        const [tipo, alvo] = String(f.get('destino') || '').split(':');
        if (!alvo) throw new Error('Escolha uma unidade ou uma pessoa.');
        const prazo = String(f.get('prazo') || '') || null;
        if (prazo && prazo < hojeIso()) throw new Error('O prazo não pode ser uma data que já passou.');
        await gravarAtribuicao(uuid(), 0, { cursoId: String(f.get('cursoId')), pessoaId: tipo === 'pessoa' ? alvo : null, unidadeId: tipo === 'unidade' ? alvo : null, prazo });
        toast('Curso atribuído.'); onChanged();
      });
    }

    function formPrazo(id) {
      const a = painel.atribuicoes.find(x => x.id === id); if (!a) return;
      abrirForm('Mudar prazo', `<p class="field-hint">${esc(painel.cursos.find(c => c.id === a.cursoId)?.titulo || '')} · ${esc(destino(a, uid => painel.unidades.find(u => u.id === uid)?.nome || 'Unidade'))}</p>
        <label class="field-label">Prazo (vazio = sem prazo)<input type="date" name="prazo" value="${esc(a.prazo || '')}" min="${hojeIso()}"></label>`,
      async f => {
        const prazo = String(f.get('prazo') || '') || null;
        await gravarAtribuicao(a.id, a.versao, { cursoId: a.cursoId, pessoaId: a.pessoaId, unidadeId: a.unidadeId, prazo });
        toast('Prazo atualizado.'); onChanged();
      });
    }

    async function remover(id) {
      const a = painel.atribuicoes.find(x => x.id === id); if (!a) return;
      const curso = painel.cursos.find(c => c.id === a.cursoId)?.titulo || 'o curso';
      if (!window.confirm(`Remover a atribuição de ${curso}? As conclusões já registradas continuam valendo.`)) return;
      try {
        if (demo()) { painel.atribuicoes = painel.atribuicoes.filter(x => x.id !== id); painel.situacoes = situacoesLocais(painel, painel.pessoas.map(p => p.id), false); }
        else { await api.removeTrainingAssignment(a.id, a.versao); await carregar(true); }
        toast('Atribuição removida.'); onChanged();
      } catch (error) { toast(error.message || 'Não foi possível remover.', 'error'); }
    }

    // ── Curso: lições, questionário e resultado ────────────────────────────

    function paragrafos(lista) {
      let html = '', itens = [];
      const fechar = () => { if (itens.length) { html += `<ul>${itens.map(i => `<li>${esc(i)}</li>`).join('')}</ul>`; itens = []; } };
      for (const p of lista) {
        if (/^•\s/.test(p)) { p.split(/\s*•\s+/).filter(Boolean).forEach(i => itens.push(i)); continue; }
        fechar(); html += `<p>${esc(p)}</p>`;
      }
      fechar();
      return html;
    }

    function abrirCurso(cursoId) {
      const curso = doConteudo(cursoId); if (!curso) return;
      const daEquipe = modo() !== 'cliente';
      let passo = 0, tentativa = null, respostas = {};
      if (dialog.open) dialog.close();
      dialog.classList.add('training-dialog'); dialog.addEventListener('close', () => dialog.classList.remove('training-dialog'), { once: true });
      const total = curso.licoes.length;
      const moldura = (corpo, rodape) => {
        dialog.innerHTML = `<div class="dialog-head"><div><h2 id="dialog-title">${esc(curso.titulo)}</h2><p class="field-hint">${curso.duracaoMinutos} min · nota mínima ${curso.notaMinima}%</p></div><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Fechar">×</button></div>
          <div class="dialog-form training-reader">${corpo}<div class="dialog-actions">${rodape}</div></div>`;
        dialog.querySelector('.training-reader h3')?.focus();
      };
      const licao = () => {
        const l = curso.licoes[passo];
        moldura(`<p class="training-step">Lição ${passo + 1} de ${total}</p><span class="training-progress" aria-hidden="true"><i style="width:${Math.round(((passo + 1) / (total + 1)) * 100)}%"></i></span>
          <h3 tabindex="-1">${esc(l.titulo)}</h3><div class="training-text">${paragrafos(l.conteudo)}</div>`,
          `${passo > 0 ? '<button type="button" class="button button-secondary" data-step="-1">Voltar</button>' : ''}<button type="button" class="button button-primary" data-step="1">${passo + 1 < total ? 'Próxima lição' : daEquipe ? 'Ir para o questionário' : 'Ver as perguntas'}</button>`);
        dialog.querySelectorAll('[data-step]').forEach(b => b.addEventListener('click', () => { passo += Number(b.dataset.step); passo >= total ? questionario() : licao(); }));
      };
      const questionario = () => {
        // O id da tentativa nasce aqui: reenviar depois de uma falha de rede não duplica.
        if (!tentativa) tentativa = uuid();
        const perguntas = curso.questionario.perguntas.map((q, i) => `<fieldset class="training-question"><legend><span>${i + 1}.</span> ${esc(q.enunciado)}</legend>
          ${q.alternativas.map((a, j) => `<label class="training-option"><input type="radio" name="${esc(q.id)}" value="${j}" ${respostas[q.id] === j ? 'checked' : ''} ${daEquipe ? '' : 'disabled'}> <span>${esc(a)}</span></label>`).join('')}</fieldset>`).join('');
        moldura(`<p class="training-step">Questionário · ${curso.questionario.perguntas.length} perguntas</p><span class="training-progress" aria-hidden="true"><i style="width:100%"></i></span>
          <h3 tabindex="-1">Responda para concluir</h3><p class="field-hint">Para passar: ${curso.notaMinima}% de acerto. A nota é calculada pelo servidor do Bopra quando você envia.</p>
          <form data-training-quiz novalidate>${perguntas}<p class="field-error" role="alert" tabindex="-1" data-training-error hidden></p></form>`,
          `<button type="button" class="button button-secondary" data-back>Voltar às lições</button>${daEquipe ? '<button type="button" class="button button-primary" data-send>Enviar respostas</button>' : ''}`);
        const form = dialog.querySelector('[data-training-quiz]');
        form.addEventListener('change', e => { if (e.target.name) respostas[e.target.name] = Number(e.target.value); });
        dialog.querySelector('[data-back]').addEventListener('click', () => { passo = 0; licao(); });
        dialog.querySelector('[data-send]')?.addEventListener('click', async () => {
          const erro = dialog.querySelector('[data-training-error]'), botao = dialog.querySelector('[data-send]');
          const faltam = curso.questionario.perguntas.filter(q => respostas[q.id] === undefined);
          if (faltam.length) { erro.textContent = faltam.length === 1 ? 'Falta responder 1 pergunta.' : `Faltam ${faltam.length} perguntas.`; erro.hidden = false; erro.focus(); return; }
          erro.hidden = true; botao.disabled = true; botao.textContent = 'Enviando…';
          try {
            const r = demo() ? corrigirNaPrevia(curso, tentativa, respostas) : await api.submitTraining({ id: tentativa, cursoId: curso.id, cursoVersao: curso.versao, respostas });
            resultado(r);
            if (!demo()) void carregar(true); else onChanged();
          } catch (error) {
            erro.textContent = `${error.message || 'Não foi possível enviar.'} Suas respostas continuam aqui; tente enviar de novo.`; erro.hidden = false; erro.focus();
            botao.disabled = false; botao.textContent = 'Enviar de novo';
          }
        });
      };
      const resultado = r => {
        const erradas = curso.questionario.perguntas.filter(q => r.erradas.includes(q.id));
        const revisar = erradas.length ? `<h4 class="training-h4">Reveja ${erradas.length === 1 ? 'esta pergunta' : 'estas perguntas'}</h4><ul class="training-review">${erradas.map(q => `<li><b>${esc(q.enunciado)}</b><span>${esc(q.explicacao)}</span></li>`).join('')}</ul>` : '';
        moldura(`<div class="training-result ${r.aprovado ? 'is-ok' : 'is-retry'}" role="status"><h3 tabindex="-1">${r.aprovado ? 'Curso concluído' : 'Ainda não foi desta vez'}</h3>
            <p>Você acertou <b>${r.acertos} de ${r.total}</b> (${r.nota}%). ${r.aprovado ? `Registro válido até <b>${dataBr(r.validoAte)}</b>.` : `A nota mínima é ${r.notaMinima}%. Releia as lições e tente de novo.`}</p></div>${revisar}`,
          `${r.aprovado ? '' : '<button type="button" class="button button-secondary" data-review>Reler as lições</button><button type="button" class="button button-primary" data-retry>Refazer o questionário</button>'}${r.aprovado ? '<button type="button" class="button button-primary" data-action="close-dialog">Fechar</button>' : ''}`);
        dialog.querySelector('[data-retry]')?.addEventListener('click', () => { tentativa = null; respostas = {}; questionario(); });
        dialog.querySelector('[data-review]')?.addEventListener('click', () => { tentativa = null; respostas = {}; passo = 0; licao(); });
        toast(r.aprovado ? `${curso.titulo}: concluído com ${r.nota}%.` : `${curso.titulo}: ${r.nota}%, abaixo da nota mínima.`);
      };
      licao();
      dialog.showModal();
    }

    // Prévia sem conta: corrige com o gabarito do arquivo, só para mostrar o fluxo.
    function corrigirNaPrevia(curso, id, respostas) {
      const erradas = curso.questionario.perguntas.filter(q => respostas[q.id] !== q.correta).map(q => q.id);
      const total = curso.questionario.perguntas.length, acertos = total - erradas.length, nota = Math.round((100 * acertos) / total), aprovado = nota >= curso.notaMinima;
      const hoje = hojeIso();
      const x = { id, pessoaId: 'demo-julia', cursoId: curso.id, cursoVersao: curso.versao, acertos, total, nota, aprovado, notaMinima: curso.notaMinima, concluidoEm: new Date().toISOString(), validoAte: aprovado ? maisMeses(hoje, curso.validadeMeses) : null, erradas };
      for (const g of [painel, meus]) if (g) g.conclusoes.unshift(x);
      if (painel) painel.situacoes = situacoesLocais(painel, painel.pessoas.map(p => p.id), false);
      if (meus) meus.situacoes = situacoesLocais({ ...meus, pessoas: painel?.pessoas || [], atribuicoes: painel?.atribuicoes || [] }, ['demo-julia'], true);
      return x;
    }

    // ── Registro em PDF ────────────────────────────────────────────────────

    async function registroEmPdf(pessoaId) {
      const pessoa = painel.pessoas.find(p => p.id === pessoaId);
      if (!pessoa || !window.BopraRelatorios) { toast('Gerador de PDF indisponível. Recarregue a página.', 'error'); return; }
      const conta = getAccount(), hoje = painel.hoje || hojeIso();
      const nomeDaUnidade = id => painel.unidades.find(u => u.id === id)?.nome || 'Unidade';
      const tentativas = painel.conclusoes.filter(c => c.pessoaId === pessoaId);
      const aprovadas = painel.cursos.map(c => tentativas.filter(t => t.cursoId === c.id && t.aprovado).sort((a, b) => b.concluidoEm.localeCompare(a.concluidoEm))[0]).filter(Boolean);
      const organizacao = conta ? (conta.organization?.nome || conta.organization?.name || 'Organização') : 'Consultoria Nutri+ (prévia)';
      const assinante = conta ? { nome: conta.name, registro: conta.registration || '', papel: getRole() } : { nome: 'Ana Nogueira', registro: 'CRN-3 00000 (prévia)', papel: 'Responsável técnica' };
      const titulo = id => painel.cursos.find(c => c.id === id)?.titulo || id;
      const linhas = aprovadas.map(t => {
        const info = doConteudo(t.cursoId), vencido = t.validoAte < hoje;
        return { celulas: [`${titulo(t.cursoId)} (versão ${t.cursoVersao})`, (info?.licoes || []).map(l => l.titulo).join('; '), `${info?.duracaoMinutos ?? '—'} min`, dataBr(t.concluidoEm), `${t.nota}% (${t.acertos} de ${t.total})`, dataBr(t.validoAte), vencido ? 'Vencido' : 'Em dia'], destaque: vencido };
      });
      const historico = tentativas.map(t => [dataBr(t.concluidoEm), titulo(t.cursoId), `${t.nota}%`, t.aprovado ? 'Aprovado' : 'Abaixo da nota mínima']);
      const minima = [...new Set(painel.cursos.map(c => c.notaMinima))].join('% ou ') + '%';
      const doc = {
        tipo: 'treinamento', titulo: 'Registro de treinamento', subtitulo: `Registro de treinamento de ${pessoa.nome}`, organizacao,
        emitidoEm: new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }), emitidoPor: assinante.nome,
        cabecalho: [['Pessoa', pessoa.nome], ['Unidade', pessoa.unidades.map(nomeDaUnidade).join(', ') || '—'], ['Organização', organizacao], ['Situação em', dataBr(hoje)]],
        secoes: [
          { titulo: 'Cursos concluídos', colunaDestaque: 6,
            nota: `Cursos curtos de boas práticas do Bopra, com conteúdo baseado na RDC 216/2004. Cada questionário foi corrigido pelo servidor, com aprovação a partir de ${minima} de acerto; a validade de cada curso é definida pela consultoria. Este registro não substitui a carga horária mínima de capacitação exigida pela norma estadual ou municipal.`,
            colunas: [{ titulo: 'Curso', largura: 1.6 }, { titulo: 'Conteúdo', largura: 2.6 }, { titulo: 'Duração', largura: .7 }, { titulo: 'Concluído em', largura: .9 }, { titulo: 'Nota', largura: .9 }, { titulo: 'Válido até', largura: .9 }, { titulo: 'Situação', largura: .8 }],
            linhas, vazio: 'Nenhum curso concluído até esta data.' },
          { titulo: 'Histórico de tentativas', colunas: [{ titulo: 'Data', largura: .9 }, { titulo: 'Curso', largura: 2.2 }, { titulo: 'Nota', largura: .7 }, { titulo: 'Resultado', largura: 1.4 }], linhas: historico, vazio: 'Nenhuma tentativa registrada.' },
        ],
        assinatura: { nome: assinante.nome, registro: assinante.registro, papel: assinante.papel,
          declaracao: `Declaro que ${pessoa.nome} concluiu, na data indicada, os cursos listados acima, com a nota e a validade registradas.` },
      };
      const extra = await paraRelatorio().catch(() => ({}));
      const slug = pessoa.nome.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const nome = `bopra-treinamento-${slug}-${hoje}.pdf`;
      toast('Gerando o PDF…');
      try { await window.BopraRelatorios.baixarPdf({ ...doc, ...extra }, nome); toast(`PDF pronto: ${nome}`); }
      catch (error) { toast(error.message || 'Não foi possível gerar o PDF.', 'error'); }
    }

    function bind(root) {
      const botoesAba = [...root.querySelectorAll('[data-training-tab]')];
      const irPara = (id, foco) => { if (aba === id) return; aba = id; onChanged(); if (foco) document.getElementById(`training-tab-${id}`)?.focus(); };
      botoesAba.forEach((b, i) => {
        b.addEventListener('click', () => irPara(b.dataset.trainingTab, true));
        b.addEventListener('keydown', e => {
          if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
          e.preventDefault();
          irPara(botoesAba[(i + (e.key === 'ArrowRight' ? 1 : botoesAba.length - 1)) % botoesAba.length].dataset.trainingTab, true);
        });
      });
      if (aba === 'como-usar') { tutoriais?.bind(root); return; }
      root.querySelector('[data-training-retry]')?.addEventListener('click', () => { falha = ''; onChanged(); });
      root.querySelector('[data-training-unit]')?.addEventListener('change', e => { filtroUnidade = e.target.value; onChanged(); });
      root.querySelector('[data-training-assign]')?.addEventListener('click', () => painel && formAtribuir(null));
      root.querySelectorAll('[data-training-assign-course]').forEach(b => b.addEventListener('click', () => formAtribuir(b.dataset.trainingAssignCourse)));
      root.querySelectorAll('[data-training-due]').forEach(b => b.addEventListener('click', () => formPrazo(b.dataset.trainingDue)));
      root.querySelectorAll('[data-training-remove]').forEach(b => b.addEventListener('click', () => remover(b.dataset.trainingRemove)));
      root.querySelectorAll('[data-training-open]').forEach(b => b.addEventListener('click', () => abrirCurso(b.dataset.trainingOpen)));
      root.querySelectorAll('[data-training-pdf]').forEach(b => b.addEventListener('click', () => registroEmPdf(b.dataset.trainingPdf)));
    }

    return { render, bind, recarregar: () => carregar(true) };
  }

  Object.defineProperty(window, 'BopraTreinamentos', { value: Object.freeze({ create }), writable: false, configurable: false });
})();
