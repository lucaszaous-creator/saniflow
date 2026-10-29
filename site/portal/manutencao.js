// Manutenção, chamados e calibração por equipamento (varredura G9, sem hardware).
// Abre de Temperaturas → Equipamentos da unidade e da leitura fora da faixa.
// A equipe que registra temperatura abre chamado; a gestão atende, resolve,
// mantém o plano preventivo e registra as calibrações. A API manda prazos e
// pendências prontos (api/src/manutencao.js, mesmas regras do núcleo); aqui só
// se desenha e se valida o óbvio antes de enviar.
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)));
  const hojeIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const dataBr = iso => { const [a, m, d] = String(iso || '').slice(0, 10).split('-'); return d ? `${d}/${m}/${a}` : ''; };
  const dataHora = ms => ms ? new Date(ms).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  const graus = v => Number.isFinite(Number(v)) ? `${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 })} °C` : '—';
  const numero = texto => { const t = String(texto ?? '').trim().replace(',', '.'); return t === '' || Number.isNaN(Number(t)) ? null : Number(t); };
  const PERIODOS = [['SEMANAL', 'Semanal'], ['QUINZENAL', 'Quinzenal'], ['MENSAL', 'Mensal'], ['BIMESTRAL', 'Bimestral'], ['TRIMESTRAL', 'Trimestral'], ['SEMESTRAL', 'Semestral'], ['ANUAL', 'Anual']];
  const URGENCIAS = [['BAIXA', 'Baixa'], ['MEDIA', 'Média'], ['ALTA', 'Alta']];
  const SITUACOES = { ABERTO: 'Aberto', EM_ATENDIMENTO: 'Em atendimento', RESOLVIDO: 'Resolvido' };
  const tomPrazo = codigo => ({ ATRASADO: 'status-danger', VENCE_EM_BREVE: 'status-warn', EM_DIA: 'status-good' })[codigo] || '';
  const tomUrgencia = codigo => ({ ALTA: 'status-danger', MEDIA: 'status-warn' })[codigo] || '';
  const tomSituacao = codigo => ({ ABERTO: 'status-warn', EM_ATENDIMENTO: 'status-info', RESOLVIDO: 'status-good' })[codigo] || '';
  const pill = (texto, tom = '') => `<span class="status-pill ${tom}">${esc(texto)}</span>`;
  const opcoes = (lista, atual) => lista.map(([v, r]) => `<option value="${esc(v)}" ${v === atual ? 'selected' : ''}>${esc(r)}</option>`).join('');
  const ABAS = [['chamados', 'Chamados'], ['plano', 'Plano preventivo'], ['calibracoes', 'Calibrações']];

  function create({ api, dialog, getAccount, getData, getActiveUnit, toast, onChanged }) {
    let dono = null, dados = null, carregando = null, falha = '';
    let tela = null; // { equipamentoId, aba, form: null | {...} }

    const conta = () => getAccount();
    const gestao = () => conta()?.canManageUnits === true;
    const equipamento = id => (getData()?.equipment || []).find(e => e.id === id) || null;
    const abreChamado = eq => Boolean(eq && conta()?.writeUnitsByModule?.temperaturas?.includes(eq.unitId));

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
      carregando = api.loadMaintenance()
        .then(lido => { if (pedido === dono) { dados = lido; falha = ''; } })
        .catch(error => { if (pedido === dono) falha = error.message || 'Não foi possível carregar a manutenção.'; })
        .finally(() => { if (pedido === dono) { carregando = null; if (dialog.open && tela) desenhar(); onChanged(); } });
      return carregando;
    }

    // ── Pendências do painel (só a gestão) ───────────────────────────────

    function pendencias() {
      reiniciarSeTrocouConta();
      if (!gestao()) return [];
      if (!dados && !carregando && !falha) void carregar();
      const foco = getActiveUnit?.() || 'all';
      const status = { CHAMADO_URGENTE: 'Urgência alta', CALIBRACAO_REPROVADA: 'Pendente: calibrar de novo', CALIBRACAO_VENCIDA: 'Calibração venceu', PREVENTIVA_ATRASADA: 'Preventiva venceu' };
      return (dados?.pendencias || []).map(p => ({ p, eq: equipamento(p.equipamentoId) }))
        .filter(({ eq }) => eq && (foco === 'all' || eq.unitId === foco))
        .map(({ p, eq }) => ({ kind: 'Manutenção', title: p.titulo, sub: p.detalhe, unit: eq.unit, person: '', status: status[p.tipo] || 'Atenção',
          action: ['Abrir manutenção', `maintenance:${p.equipamentoId}`] }));
    }

    // ── Diálogo por equipamento ──────────────────────────────────────────

    function abrir(equipamentoId, aba = 'chamados', form = null) {
      reiniciarSeTrocouConta();
      const eq = equipamento(equipamentoId);
      if (!eq) { toast('Equipamento não encontrado. Atualize a página.'); return; }
      tela = { equipamentoId, aba, form };
      if (dialog.open) dialog.close();
      dialog.classList.add('client-dialog', 'manut-dialog');
      dialog.addEventListener('close', () => { dialog.classList.remove('client-dialog', 'manut-dialog'); tela = null; }, { once: true });
      desenhar();
      dialog.showModal();
      void carregar(true);
    }

    /** "Abrir chamado" a partir de uma leitura fora da faixa, já ligada a ela. */
    function abrirChamado(medicaoId) {
      const leitura = (getData()?.temperatures || []).find(t => t._recordId === medicaoId);
      if (!leitura?._equipmentId || !equipamento(leitura._equipmentId)) { toast('O equipamento desta leitura não está mais cadastrado.'); return; }
      abrir(leitura._equipmentId, 'chamados', { tipo: 'chamado', id: uuid(), medicaoId });
    }

    function doEquipamento(lista) { return (lista || []).filter(x => x.equipamentoId === tela.equipamentoId); }

    function desenhar() {
      if (!tela) return;
      const eq = equipamento(tela.equipamentoId);
      if (!eq) { dialog.close(); return; }
      const foco = document.activeElement?.dataset?.manutFoco;
      const corpo = falha ? `<div class="callout" role="alert">${esc(falha)} <button class="button button-secondary button-small" type="button" data-manut-recarregar>Tentar de novo</button></div>`
        : !dados ? '<p class="dialog-hint" aria-busy="true">Carregando manutenção…</p>'
        : tela.aba === 'plano' ? abaPlano(eq) : tela.aba === 'calibracoes' ? abaCalibracoes(eq) : abaChamados(eq);
      const contagem = {
        chamados: doEquipamento(dados?.chamados).filter(c => c.situacao !== 'RESOLVIDO').length,
        plano: doEquipamento(dados?.planos).filter(p => p.ativo !== false).length,
        calibracoes: doEquipamento(dados?.calibracoes).length,
      };
      dialog.innerHTML = `<div class="dialog-head"><div><span>MANUTENÇÃO E CALIBRAÇÃO</span><h2 id="dialog-title">${esc(eq.name)}</h2><p class="dialog-hint">${esc(eq.unit)}</p></div><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Fechar">×</button></div>
        <div class="manut-corpo">
          <div class="manut-abas" role="tablist" aria-label="Seções da manutenção">${ABAS.map(([id, rotulo]) => `<button type="button" role="tab" id="manut-aba-${id}" aria-controls="manut-painel" aria-selected="${tela.aba === id}" tabindex="${tela.aba === id ? 0 : -1}" data-manut-aba="${id}" data-manut-foco="aba-${id}">${esc(rotulo)}${dados ? ` <small>${contagem[id]}</small>` : ''}</button>`).join('')}</div>
          <section id="manut-painel" role="tabpanel" aria-labelledby="manut-aba-${tela.aba}" class="manut-painel">${corpo}</section>
        </div>`;
      ligar();
      const alvo = foco && dialog.querySelector(`[data-manut-foco="${CSS.escape(foco)}"]`);
      (alvo || dialog.querySelector('[data-manut-inicio]') || dialog.querySelector('[role=tab][aria-selected=true]'))?.focus();
    }

    // Chamados ---------------------------------------------------------------

    function abaChamados(eq) {
      const chamados = doEquipamento(dados.chamados);
      const form = tela.form?.tipo === 'chamado' ? formularioDeChamado(eq) : '';
      const botao = abreChamado(eq) && !form ? '<button class="button button-primary button-small" type="button" data-manut-novo="chamado" data-manut-foco="novo-chamado">Abrir chamado</button>' : '';
      const aviso = abreChamado(eq) ? '' : '<p class="dialog-hint">Abrir chamado é de quem registra temperatura nesta unidade.</p>';
      const lista = chamados.map(c => {
        const resolver = tela.form?.tipo === 'resolver' && tela.form.id === c.id;
        const acoes = gestao() && c.situacao !== 'RESOLVIDO' && !resolver ? `<div class="manut-acoes">${c.situacao === 'ABERTO' ? `<button class="button button-secondary button-small" type="button" data-manut-atender="${esc(c.id)}">Iniciar atendimento</button>` : ''}<button class="button button-secondary button-small" type="button" data-manut-resolver="${esc(c.id)}" data-manut-foco="resolver-${esc(c.id)}">Resolver</button></div>` : '';
        return `<article class="manut-item" aria-label="Chamado: ${esc(c.descricao.slice(0, 80))}">
          <div class="manut-item-topo">${pill(c.situacaoRotulo || SITUACOES[c.situacao] || c.situacao, tomSituacao(c.situacao))}${pill(`Urgência ${String(c.urgenciaRotulo || c.urgencia).toLowerCase()}`, tomUrgencia(c.urgencia))}</div>
          <p class="manut-texto">${esc(c.descricao)}</p>
          ${c.medicaoId ? `<p class="manut-meta">Leitura fora da faixa: ${esc(graus(c.medicaoLeitura))}${c.medicaoEmMillis ? ` em ${esc(dataHora(c.medicaoEmMillis))}` : ''}</p>` : ''}
          <p class="manut-meta">Aberto por ${esc(c.abertoPorNome)} em ${esc(dataHora(c.abertoEmMillis))}${c.atendimentoPorNome ? ` · atendimento iniciado por ${esc(c.atendimentoPorNome)} em ${esc(dataHora(c.atendimentoEmMillis))}` : ''}</p>
          ${c.situacao === 'RESOLVIDO' ? `<p class="manut-resolucao">Resolução: ${esc(c.resolucao)}<small>${esc(c.resolvidoPorNome || '')} · ${esc(dataHora(c.resolvidoEmMillis))}</small></p>` : ''}
          ${resolver ? formularioDeResolucao(c) : acoes}
        </article>`;
      }).join('');
      const vazio = '<div class="empty-state"><b>Nenhum chamado para este equipamento</b><span>Quando algo der defeito (porta que não veda, ruído, gelo acumulado), abra um chamado. A gestão acompanha até resolver.</span></div>';
      return `<div class="manut-cabeca"><p class="dialog-hint">Defeitos e consertos, do registro à solução.</p>${botao}</div>${aviso}${form}<div class="manut-lista">${lista || (form ? '' : vazio)}</div>`;
    }

    function formularioDeChamado(eq) {
      const leituras = (getData()?.temperatures || []).filter(t => t._equipmentId === eq.id && t.status === 'Acompanhar' && t._recordId);
      const atual = tela.form.medicaoId || '';
      return `<form class="manut-form" data-manut-form="chamado" novalidate aria-label="Abrir chamado">
        <h3>Abrir chamado</h3>
        <label class="field-label">O que está acontecendo?<textarea name="descricao" rows="3" maxlength="1000" required data-manut-inicio data-manut-foco="descricao" placeholder="Ex.: a porta não veda e a temperatura sobe à tarde"></textarea></label>
        <div class="grid-two"><label class="field-label">Urgência<select name="urgencia">${opcoes(URGENCIAS, 'MEDIA')}</select></label>
        <label class="field-label">Leitura fora da faixa (opcional)<select name="medicaoId"><option value="">Nenhuma</option>${leituras.map(t => `<option value="${esc(t._recordId)}" ${t._recordId === atual ? 'selected' : ''}>${esc(graus(t.value))} · ${esc(t.date ? dataBr(t.date) : '')} ${esc(t.time || '')}</option>`).join('')}</select></label></div>
        <p class="dialog-hint">Quem abre e quando ficam registrados pela sua sessão. Alta é para o que põe alimento em risco agora.</p>
        <p class="field-error" role="alert" tabindex="-1" data-manut-erro hidden></p>
        <div class="dialog-actions"><button type="button" class="button button-secondary" data-manut-cancelar>Cancelar</button><button type="submit" class="button button-primary">Abrir chamado</button></div>
      </form>`;
    }

    function formularioDeResolucao(c) {
      return `<form class="manut-form" data-manut-form="resolver" novalidate aria-label="Resolver chamado">
        <label class="field-label">O que foi feito?<textarea name="resolucao" rows="3" maxlength="1000" required data-manut-inicio data-manut-foco="resolucao" placeholder="Ex.: técnico trocou a borracha da porta; temperatura conferida em 3 °C"></textarea></label>
        <p class="field-error" role="alert" tabindex="-1" data-manut-erro hidden></p>
        <div class="dialog-actions"><button type="button" class="button button-secondary" data-manut-cancelar>Cancelar</button><button type="submit" class="button button-primary">Marcar como resolvido</button></div>
      </form>`;
    }

    // Plano preventivo -----------------------------------------------------

    function abaPlano(eq) {
      const planos = doEquipamento(dados.planos);
      const editando = tela.form?.tipo === 'plano' ? tela.form : null;
      const botao = gestao() && !editando ? '<button class="button button-primary button-small" type="button" data-manut-novo="plano" data-manut-foco="novo-plano">Novo plano</button>' : '';
      const lista = planos.map(p => {
        const realizar = tela.form?.tipo === 'realizacao' && tela.form.id === p.id;
        if (editando && editando.id === p.id) return formularioDePlano(p);
        const historico = (p.realizacoes || []).slice(0, 3).map(r => `<li>${esc(dataBr(r.feitaEm))} · ${esc(r.porNome)}${r.observacao ? ` · ${esc(r.observacao)}` : ''}</li>`).join('');
        return `<article class="manut-item${p.ativo === false ? ' is-muted' : ''}" aria-label="Plano: ${esc(p.titulo)}">
          <div class="manut-item-topo"><h3>${esc(p.titulo)}</h3>${p.ativo === false ? pill('Desativado') : p.prazo ? pill(p.prazo.texto, tomPrazo(p.prazo.codigo)) : ''}</div>
          <p class="manut-meta">${esc(p.periodicidadeRotulo || p.periodicidade)} · próxima em ${esc(dataBr(p.proximaEm))} · ${p.ultimaRealizacao ? `última em ${esc(dataBr(p.ultimaRealizacao))}` : 'ainda sem realização'}</p>
          ${p.observacoes ? `<p class="manut-texto">${esc(p.observacoes)}</p>` : ''}
          ${historico ? `<ul class="manut-historico" aria-label="Últimas realizações">${historico}</ul>` : ''}
          ${realizar ? formularioDeRealizacao() : gestao() ? `<div class="manut-acoes">${p.ativo === false ? '' : `<button class="button button-secondary button-small" type="button" data-manut-realizar="${esc(p.id)}" data-manut-foco="realizar-${esc(p.id)}">Registrar realização</button>`}<button class="inline-link" type="button" data-manut-editar-plano="${esc(p.id)}">Editar plano</button></div>` : ''}
        </article>`;
      }).join('');
      const novo = editando && !planos.some(p => p.id === editando.id) ? formularioDePlano(null) : '';
      const vazio = `<div class="empty-state"><b>Sem plano preventivo</b><span>${gestao() ? 'Cadastre o que precisa ser feito e de quanto em quanto tempo (ex.: limpeza do condensador, mensal). O Bopra avisa quando atrasar.' : 'A gestão cadastra o plano preventivo deste equipamento.'}</span></div>`;
      return `<div class="manut-cabeca"><p class="dialog-hint">A próxima data conta a partir da última realização.</p>${botao}</div>${novo}<div class="manut-lista">${lista || (novo ? '' : vazio)}</div>`;
    }

    function formularioDePlano(p) {
      return `<form class="manut-form" data-manut-form="plano" novalidate aria-label="${p ? 'Editar plano' : 'Novo plano'}">
        <h3>${p ? 'Editar plano' : 'Novo plano preventivo'}</h3>
        <label class="field-label">O que fazer<input name="titulo" maxlength="160" required value="${esc(p?.titulo || '')}" data-manut-inicio data-manut-foco="titulo" placeholder="Ex.: Limpeza do condensador"></label>
        <div class="grid-two"><label class="field-label">De quanto em quanto tempo<select name="periodicidade">${opcoes(PERIODOS, p?.periodicidade || 'MENSAL')}</select></label>
        <label class="field-label">Primeira realização<input name="inicio" type="date" required value="${esc(p?.inicio || hojeIso())}"></label></div>
        <label class="field-label">Observações (opcional)<textarea name="observacoes" rows="2" maxlength="500" placeholder="Ex.: empresa contratada, telefone">${esc(p?.observacoes || '')}</textarea></label>
        ${p ? `<label class="client-unit"><input type="checkbox" name="ativo" ${p.ativo !== false ? 'checked' : ''}> Plano ativo</label>` : ''}
        <p class="field-error" role="alert" tabindex="-1" data-manut-erro hidden></p>
        <div class="dialog-actions"><button type="button" class="button button-secondary" data-manut-cancelar>Cancelar</button><button type="submit" class="button button-primary">Salvar plano</button></div>
      </form>`;
    }

    function formularioDeRealizacao() {
      return `<form class="manut-form" data-manut-form="realizacao" novalidate aria-label="Registrar realização">
        <div class="grid-two"><label class="field-label">Feita em<input name="realizadaEm" type="date" required max="${esc(hojeIso())}" value="${esc(hojeIso())}" data-manut-inicio data-manut-foco="realizadaEm"></label>
        <label class="field-label">Observação (opcional)<input name="observacao" maxlength="300" placeholder="Ex.: técnico da Frio Sul"></label></div>
        <p class="field-error" role="alert" tabindex="-1" data-manut-erro hidden></p>
        <div class="dialog-actions"><button type="button" class="button button-secondary" data-manut-cancelar>Cancelar</button><button type="submit" class="button button-primary">Registrar realização</button></div>
      </form>`;
    }

    // Calibrações ------------------------------------------------------------

    function documentosDaUnidade(eq) {
      return (getData()?.documents || []).filter(d => d._unitId === eq.unitId && d._recordId && d.validity !== 'Versão anterior');
    }

    function abaCalibracoes(eq) {
      const calibracoes = doEquipamento(dados.calibracoes);
      const nova = tela.form?.tipo === 'calibracao' ? formularioDeCalibracao(eq) : '';
      const botao = gestao() && !nova ? '<button class="button button-primary button-small" type="button" data-manut-novo="calibracao" data-manut-foco="nova-calibracao">Registrar calibração</button>' : '';
      const lista = calibracoes.map(c => {
        const ligar = tela.form?.tipo === 'certificado' && tela.form.id === c.id;
        return `<article class="manut-item${c.vigente ? '' : ' is-muted'}" aria-label="Calibração de ${esc(dataBr(c.calibradoEm))}">
          <div class="manut-item-topo"><h3>${esc(dataBr(c.calibradoEm))}${c.instrumento ? ` · ${esc(c.instrumento)}` : ''}</h3>${c.aprovada ? pill('Dentro da tolerância', 'status-good') : pill('Fora da tolerância', 'status-danger')}${c.vigente && c.prazo ? pill(c.prazo.texto, tomPrazo(c.prazo.codigo)) : c.vigente ? '' : pill('Substituída')}</div>
          <p class="manut-meta">Desvio de ${esc(graus(c.desvioC))} para tolerância de ±${esc(graus(c.toleranciaC))} · padrão: ${esc(c.padraoDeReferencia)}</p>
          <p class="manut-meta">Próxima calibração em ${esc(dataBr(c.proximaEm))} (validade de ${esc(c.validadeMeses)} ${Number(c.validadeMeses) === 1 ? 'mês' : 'meses'}) · registrada por ${esc(c.registradaPorNome)}</p>
          <p class="manut-meta">Certificado: ${c.certificadoTitulo ? esc(c.certificadoTitulo) : 'não ligado'}</p>
          ${!c.aprovada && c.vigente ? '<p class="manut-alerta">Termômetro fora da tolerância: ajuste ou troque o instrumento e registre uma nova calibração. Leituras feitas com ele merecem conferência.</p>' : ''}
          ${ligar ? formularioDeCertificado(eq, c) : gestao() ? `<div class="manut-acoes"><button class="inline-link" type="button" data-manut-certificado="${esc(c.id)}" data-manut-foco="certificado-${esc(c.id)}">${c.certificadoDocumentoId ? 'Trocar certificado' : 'Ligar certificado'}</button></div>` : ''}
        </article>`;
      }).join('');
      const vazio = `<div class="empty-state"><b>Nenhuma calibração registrada</b><span>${gestao() ? 'Registre a calibração do termômetro deste equipamento contra um padrão rastreável. O Bopra calcula se ficou dentro da tolerância e avisa 30 dias antes de vencer.' : 'A gestão registra as calibrações do termômetro deste equipamento.'}</span></div>`;
      return `<div class="manut-cabeca"><p class="dialog-hint">A calibração mais recente é a que vale. Dados medidos não mudam depois de gravados.</p>${botao}</div>${nova}<div class="manut-lista">${lista || (nova ? '' : vazio)}</div>`;
    }

    function formularioDeCalibracao(eq) {
      const docs = documentosDaUnidade(eq);
      return `<form class="manut-form" data-manut-form="calibracao" novalidate aria-label="Registrar calibração">
        <h3>Registrar calibração</h3>
        <div class="grid-two"><label class="field-label">Data da calibração<input name="calibradoEm" type="date" required max="${esc(hojeIso())}" value="${esc(hojeIso())}" data-manut-inicio data-manut-foco="calibradoEm"></label>
        <label class="field-label">Instrumento (opcional)<input name="instrumento" maxlength="120" placeholder="Ex.: termômetro espeto TP-101"></label></div>
        <label class="field-label">Padrão de referência<input name="padraoDeReferencia" maxlength="160" required placeholder="Ex.: termômetro padrão RBC, certificado 4471"></label>
        <div class="grid-three"><label class="field-label">Desvio medido (°C)<input name="desvioC" inputmode="decimal" required placeholder="0,3"></label>
        <label class="field-label">Tolerância aceita (± °C)<input name="toleranciaC" inputmode="decimal" required value="1,0"></label>
        <label class="field-label">Validade (meses)<input name="validadeMeses" type="number" min="1" max="36" step="1" required value="12"></label></div>
        <label class="field-label">Certificado em Documentos (opcional)<select name="certificado"><option value="">Nenhum</option>${docs.map(d => `<option value="${esc(d._recordId)}">${esc(d.name)} · ${esc(d.version || '')}</option>`).join('')}</select></label>
        <p class="dialog-hint">Desvio é a diferença entre o instrumento e o padrão (use sinal de menos quando o instrumento marca abaixo). Depois de gravada, a calibração não muda; o certificado pode ser ligado depois.</p>
        <p class="field-error" role="alert" tabindex="-1" data-manut-erro hidden></p>
        <div class="dialog-actions"><button type="button" class="button button-secondary" data-manut-cancelar>Cancelar</button><button type="submit" class="button button-primary">Registrar calibração</button></div>
      </form>`;
    }

    function formularioDeCertificado(eq, c) {
      const docs = documentosDaUnidade(eq);
      return `<form class="manut-form" data-manut-form="certificado" novalidate aria-label="Ligar certificado">
        <label class="field-label">Certificado em Documentos<select name="certificado" data-manut-inicio data-manut-foco="certificado"><option value="">Nenhum</option>${docs.map(d => `<option value="${esc(d._recordId)}" ${d._recordId === c.certificadoDocumentoId ? 'selected' : ''}>${esc(d.name)} · ${esc(d.version || '')}</option>`).join('')}</select></label>
        ${docs.length ? '' : '<p class="dialog-hint">Envie o PDF do certificado em Documentos e volte aqui para ligar.</p>'}
        <p class="field-error" role="alert" tabindex="-1" data-manut-erro hidden></p>
        <div class="dialog-actions"><button type="button" class="button button-secondary" data-manut-cancelar>Cancelar</button><button type="submit" class="button button-primary">Salvar certificado</button></div>
      </form>`;
    }

    // ── Eventos ─────────────────────────────────────────────────────────

    function trocarForm(form, aba = tela.aba) { tela = { ...tela, aba, form }; desenhar(); }

    async function enviar(area, id, versaoBase, corpo, sucesso, botao, erro) {
      botao.disabled = true;
      try {
        await api.saveMaintenance(area, id, versaoBase, corpo);
        tela = { ...tela, form: null };
        await carregar(true);
        toast(sucesso);
      } catch (error) {
        erro.textContent = error.message || 'Não foi possível salvar.'; erro.hidden = false; erro.focus();
      } finally { botao.disabled = false; }
    }

    function ligar() {
      dialog.querySelector('[data-manut-recarregar]')?.addEventListener('click', () => { falha = ''; desenhar(); void carregar(true); });
      const abas = [...dialog.querySelectorAll('[data-manut-aba]')];
      abas.forEach((b, i) => {
        b.addEventListener('click', () => trocarForm(null, b.dataset.manutAba));
        b.addEventListener('keydown', e => {
          if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
          e.preventDefault();
          const j = e.key === 'Home' ? 0 : e.key === 'End' ? abas.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + abas.length) % abas.length;
          trocarForm(null, abas[j].dataset.manutAba);
          dialog.querySelector(`#manut-aba-${abas[j].dataset.manutAba}`)?.focus();
        });
      });
      dialog.querySelectorAll('[data-manut-cancelar]').forEach(b => b.addEventListener('click', () => trocarForm(null)));
      dialog.querySelector('[data-manut-novo]')?.addEventListener('click', e => trocarForm({ tipo: e.currentTarget.dataset.manutNovo, id: uuid() }));
      dialog.querySelectorAll('[data-manut-resolver]').forEach(b => b.addEventListener('click', () => trocarForm({ tipo: 'resolver', id: b.dataset.manutResolver })));
      dialog.querySelectorAll('[data-manut-realizar]').forEach(b => b.addEventListener('click', () => trocarForm({ tipo: 'realizacao', id: b.dataset.manutRealizar })));
      dialog.querySelectorAll('[data-manut-editar-plano]').forEach(b => b.addEventListener('click', () => trocarForm({ tipo: 'plano', id: b.dataset.manutEditarPlano })));
      dialog.querySelectorAll('[data-manut-certificado]').forEach(b => b.addEventListener('click', () => trocarForm({ tipo: 'certificado', id: b.dataset.manutCertificado })));
      dialog.querySelectorAll('[data-manut-atender]').forEach(b => b.addEventListener('click', async () => {
        const c = doEquipamento(dados.chamados).find(x => x.id === b.dataset.manutAtender);
        b.disabled = true;
        try { await api.saveMaintenance('chamados', c.id, c.versao, { situacao: 'EM_ATENDIMENTO' }); await carregar(true); toast('Atendimento iniciado.'); }
        catch (error) { toast(error.message || 'Não foi possível iniciar o atendimento.'); b.disabled = false; }
      }));
      const form = dialog.querySelector('[data-manut-form]');
      if (!form) return;
      const erro = form.querySelector('[data-manut-erro]');
      const mostrar = m => { erro.textContent = m; erro.hidden = false; erro.focus(); };
      form.addEventListener('submit', event => {
        event.preventDefault(); erro.hidden = true;
        const botao = form.querySelector('[type=submit]'), f = form.elements, tipo = form.dataset.manutForm;
        if (tipo === 'chamado') {
          const descricao = f.descricao.value.trim();
          if (descricao.length < 10) return mostrar('Descreva o problema com pelo menos 10 caracteres.');
          return enviar('chamados', tela.form.id, 0, { equipamentoId: tela.equipamentoId, descricao, urgencia: f.urgencia.value, medicaoId: f.medicaoId.value || null },
            f.urgencia.value === 'ALTA' ? 'Chamado urgente aberto. Ele aparece nas pendências da gestão.' : 'Chamado aberto. A gestão acompanha por aqui.', botao, erro);
        }
        if (tipo === 'resolver') {
          const c = doEquipamento(dados.chamados).find(x => x.id === tela.form.id), resolucao = f.resolucao.value.trim();
          if (resolucao.length < 10) return mostrar('Conte o que foi feito para resolver (pelo menos 10 caracteres).');
          return enviar('chamados', c.id, c.versao, { situacao: 'RESOLVIDO', resolucao }, 'Chamado resolvido.', botao, erro);
        }
        if (tipo === 'plano') {
          const atual = doEquipamento(dados.planos).find(p => p.id === tela.form.id), titulo = f.titulo.value.trim();
          if (titulo.length < 2) return mostrar('Diga o que a preventiva faz (2 a 160 caracteres).');
          if (!f.inicio.value) return mostrar('Informe a data da primeira realização.');
          const corpo = { titulo, periodicidade: f.periodicidade.value, inicio: f.inicio.value, observacoes: f.observacoes.value, ...(atual ? { ativo: f.ativo.checked } : { equipamentoId: tela.equipamentoId }) };
          return enviar('planos', tela.form.id, atual?.versao || 0, corpo, atual ? 'Plano atualizado.' : 'Plano preventivo cadastrado.', botao, erro);
        }
        if (tipo === 'realizacao') {
          const p = doEquipamento(dados.planos).find(x => x.id === tela.form.id);
          if (!f.realizadaEm.value || f.realizadaEm.value > hojeIso()) return mostrar('A data da realização vai até hoje.');
          return enviar('planos', p.id, p.versao, { realizadaEm: f.realizadaEm.value, observacaoDaRealizacao: f.observacao.value }, 'Realização registrada.', botao, erro);
        }
        if (tipo === 'calibracao') {
          const desvioC = numero(f.desvioC.value), toleranciaC = numero(f.toleranciaC.value), validadeMeses = Number(f.validadeMeses.value);
          if (!f.calibradoEm.value || f.calibradoEm.value > hojeIso()) return mostrar('Informe a data da calibração: até hoje e nos últimos 5 anos.');
          if (f.padraoDeReferencia.value.trim().length < 2) return mostrar('Informe o padrão de referência usado na calibração.');
          if (desvioC === null || desvioC < -10 || desvioC > 10) return mostrar('Informe o desvio medido, entre -10 e 10 °C.');
          if (toleranciaC === null || toleranciaC < 0.1 || toleranciaC > 5) return mostrar('Informe a tolerância aceita, entre 0,1 e 5 °C.');
          if (!Number.isInteger(validadeMeses) || validadeMeses < 1 || validadeMeses > 36) return mostrar('A validade da calibração vai de 1 a 36 meses.');
          const corpo = { equipamentoId: tela.equipamentoId, calibradoEm: f.calibradoEm.value, instrumento: f.instrumento.value.trim(), padraoDeReferencia: f.padraoDeReferencia.value.trim(),
            desvioC, toleranciaC, validadeMeses, certificadoDocumentoId: f.certificado.value || null };
          const sucesso = Math.abs(Math.round(desvioC * 100)) <= Math.round(toleranciaC * 100) ? 'Calibração registrada: dentro da tolerância.' : 'Calibração registrada: fora da tolerância. Ajuste ou troque o termômetro.';
          return enviar('calibracoes', tela.form.id, 0, corpo, sucesso, botao, erro);
        }
        if (tipo === 'certificado') {
          const c = doEquipamento(dados.calibracoes).find(x => x.id === tela.form.id);
          return enviar('calibracoes', c.id, c.versao, { certificadoDocumentoId: f.certificado.value || null }, 'Certificado salvo.', botao, erro);
        }
      });
    }

    return { abrir, abrirChamado, pendencias, recarregar: () => carregar(true) };
  }

  Object.defineProperty(window, 'BopraManutencao', { value: Object.freeze({ create }), writable: false, configurable: false });
})();
