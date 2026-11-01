// Clientes e contratos, com horas e financeiro (docs/plano-ondas-1-4.md, itens 5 e 6).
// Área própria, fora do portal.js: o portal registra a área e chama render/bind.
// Só a gestão vê. Horas de visita vêm das visitas encerradas (a API soma por
// cliente e mês); horas fora da visita são lançadas aqui.
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const TIPOS = [['remoto', 'Atendimento remoto'], ['deslocamento', 'Deslocamento'], ['documentacao', 'Documentação e laudos'], ['treinamento', 'Treinamento da equipe'], ['reuniao', 'Reunião'], ['outro', 'Outro']];
  const reais = cents => (Number(cents || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const horas = min => { const h = Math.floor(min / 60), m = Math.round(min % 60); return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`; };
  const dataBr = iso => { const [a, m, d] = String(iso || '').split('-'); return d ? `${d}/${m}/${a}` : '—'; };
  const hojeIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const diasAte = iso => Math.round((Date.parse(iso + 'T12:00:00Z') - Date.parse(hojeIso() + 'T12:00:00Z')) / 86_400_000);
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)));
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const rotuloDoMes = ym => { const [a, m] = ym.split('-'); return `${MES[Number(m) - 1]}/${a.slice(2)}`; };

  function exemplo(units) {
    const c1 = uuid(), c2 = uuid(), mes = hojeIso().slice(0, 7);
    const u = units.map(x => x.id);
    return {
      clientes: [
        { id: c1, nome: 'Rede Sabor Bom', documento: '12345678000190', contatoNome: 'Marta Lima', contatoEmail: 'compras@saborbom.example', contatoTelefone: '(11) 3000-1000', observacoes: '', ativo: true, versao: 1, unidades: u.slice(0, 2) },
        { id: c2, nome: 'Hospital Vida', documento: '', contatoNome: 'Paulo Reis', contatoEmail: '', contatoTelefone: '', observacoes: '', ativo: true, versao: 1, unidades: u.slice(2, 3) },
      ],
      contratos: [
        { id: uuid(), clienteId: c1, titulo: 'Assessoria mensal', inicio: '2026-01-01', fim: '2026-12-31', valorMensalCentavos: 420000, visitasPorMes: 4, horasPorMes: 16, renovacaoAutomatica: true, observacoes: '', ativo: true, versao: 1 },
        { id: uuid(), clienteId: c2, titulo: 'Responsabilidade técnica', inicio: '2025-11-15', fim: null, valorMensalCentavos: 280000, visitasPorMes: 2, horasPorMes: 8, renovacaoAutomatica: false, observacoes: '', ativo: true, versao: 1 },
      ],
      horas: [{ id: uuid(), clienteId: c1, unidadeId: null, data: hojeIso(), minutos: 90, tipo: 'documentacao', descricao: 'Revisão do manual de boas práticas', versao: 1 }],
      visitasPorMes: [{ clienteId: c1, mes, visitas: 3, minutos: 610 }, { clienteId: c2, mes, visitas: 1, minutos: 150 }],
      fornecedores: [],
    };
  }

  function create({ api, dialog, getAccount, getUnits, toast, onChanged, paraRelatorio }) {
    let dono = null, g = null, carregando = false, falha = '', ultimoCliente = null, aba = 'clientes';
    const demo = () => !getAccount();
    // CPF e CNPJ só existem para empresas no Brasil (api/src/paises.js).
    const temCnpj = () => { const r = getAccount()?.region; return !r || r.servicos?.includes('cnpj') === true; };
    const unidades = () => getUnits() || [];
    const nomeDaUnidade = id => unidades().find(u => u.id === id)?.name || 'Unidade';
    // Aba Financeiro (financeiro.js, varredura G13): cobranças, despesas, margem e proposta/contrato em PDF.
    const financeiro = window.BopraFinanceiro?.create({ api, dialog, toast, onChanged, getAccount, demo, gestao: () => g, nomeDaUnidade,
      paraRelatorio: paraRelatorio || (async () => ({})), organizacao: () => (getAccount() ? (getAccount().organization?.nome || getAccount().organization?.name || 'Consultoria') : 'Consultoria Nutri+ (prévia)') });
    const abas = () => (financeiro ? `<div class="client-tabs" role="tablist" aria-label="Clientes e contratos">${[['clientes', 'Clientes'], ['financeiro', 'Financeiro']].map(([v, r]) => `<button type="button" role="tab" class="client-tab" data-client-tab="${v}" aria-selected="${aba === v}" tabindex="${aba === v ? 0 : -1}">${r}</button>`).join('')}</div>` : '');

    function reiniciarSeTrocouConta() {
      const atual = getAccount()?.id || 'demo';
      if (dono === atual) return;
      dono = atual; g = null; falha = ''; carregando = false;
      if (demo()) g = { ...exemplo(unidades()), etapas: [] };
    }

    async function carregar(forcar = false) {
      reiniciarSeTrocouConta();
      if (demo() || carregando || (g && !forcar)) return;
      carregando = true; const pedido = dono;
      try {
        const [lido, etapas] = await Promise.all([api.loadManagement(), api.loadImplementation().catch(() => [])]);
        if (pedido === dono) { g = { ...lido, etapas }; falha = ''; }
      }
      catch (error) { if (pedido === dono) falha = error.message || 'Não foi possível carregar os clientes.'; }
      finally { if (pedido === dono) { carregando = false; onChanged(); } }
    }

    // Contrato que vale hoje para o cliente (o mais recente entre os vigentes).
    function contratoVigente(clienteId) {
      const hoje = hojeIso();
      return g.contratos.filter(k => k.clienteId === clienteId && k.ativo && k.inicio <= hoje && (!k.fim || k.fim >= hoje))
        .sort((a, b) => b.inicio.localeCompare(a.inicio))[0] || null;
    }

    // Números de um cliente num mês: visitas e minutos (visitas + lançamentos).
    function doMes(clienteId, mes) {
      const v = g.visitasPorMes.find(x => x.clienteId === clienteId && x.mes === mes) || { visitas: 0, minutos: 0 };
      const lancados = g.horas.filter(h => h.clienteId === clienteId && h.data.startsWith(mes)).reduce((s, h) => s + h.minutos, 0);
      return { visitas: v.visitas, minutosDeVisita: v.minutos, minutosLancados: lancados, minutos: v.minutos + lancados };
    }

    function situacaoDoContrato(clienteId) {
      const k = contratoVigente(clienteId);
      if (!k) {
        const ultimo = g.contratos.filter(x => x.clienteId === clienteId).sort((a, b) => (b.fim || '9999').localeCompare(a.fim || '9999'))[0];
        return ultimo && ultimo.fim && ultimo.fim < hojeIso() ? { texto: `Encerrado em ${dataBr(ultimo.fim)}`, tom: 'status-danger' } : { texto: 'Sem contrato vigente', tom: 'status-warn' };
      }
      if (!k.fim) return { texto: 'Vigente, sem data de fim', tom: 'status-good' };
      const dias = diasAte(k.fim);
      if (dias <= 60) return { texto: k.renovacaoAutomatica ? `Renova em ${dias} ${dias === 1 ? 'dia' : 'dias'}` : `Vence em ${dias} ${dias === 1 ? 'dia' : 'dias'}`, tom: k.renovacaoAutomatica ? 'status-info' : 'status-warn' };
      return { texto: `Vigente até ${dataBr(k.fim)}`, tom: 'status-good' };
    }

    const barra = (feito, previsto) => {
      if (!previsto) return '';
      const p = Math.min(100, Math.round((feito / previsto) * 100));
      return `<span class="client-bar${feito > previsto ? ' is-over' : ''}" aria-hidden="true"><i style="width:${p}%"></i></span>`;
    };

    function render() {
      reiniciarSeTrocouConta();
      if (!g && !falha) void carregar();
      const acoes = aba === 'financeiro' && financeiro ? financeiro.acoes() : `<div class="page-header-actions"><button class="button button-secondary" type="button" data-client-new-hours ${g?.clientes?.length ? '' : 'disabled'}>Lançar horas</button><button class="button button-secondary" type="button" data-client-new-contract ${g?.clientes?.length ? '' : 'disabled'}>Novo contrato</button><button class="button button-primary" type="button" data-client-new>Novo cliente</button></div>`;
      const cabecalho = `<header class="page-header"><div class="page-header-copy"><span class="eyebrow-page">GESTÃO</span><h1 tabindex="-1">Clientes e contratos</h1><p>Quem paga, o que foi combinado e quanto do combinado já foi entregue no mês.</p></div>${acoes}</header>${abas()}`;
      if (falha) return `${cabecalho}<div class="callout" role="alert">${esc(falha)} <button class="button button-secondary button-small" type="button" data-client-retry>Tentar de novo</button></div>`;
      if (!g) return `${cabecalho}<section class="card card-pad" aria-busy="true"><p>Carregando clientes…</p></section>`;
      if (aba === 'financeiro' && financeiro) return `${cabecalho}${financeiro.render()}`;
      const mes = hojeIso().slice(0, 7);
      const ativos = g.clientes.filter(c => c.ativo);
      const vigentes = ativos.map(c => contratoVigente(c.id)).filter(Boolean);
      const receita = vigentes.reduce((s, k) => s + Number(k.valorMensalCentavos || 0), 0);
      const minutosMes = ativos.reduce((s, c) => s + doMes(c.id, mes).minutos, 0);
      const vencendo = vigentes.filter(k => k.fim && diasAte(k.fim) <= 60 && !k.renovacaoAutomatica).length;
      const semCliente = unidades().filter(u => !g.clientes.some(c => c.unidades.includes(u.id))).length;
      const resumo = `<p class="client-summary"><span><b>${reais(receita)}</b> contratados por mês</span><span><b>${horas(minutosMes)}</b> trabalhadas em ${MES[Number(mes.slice(5)) - 1]}</span><span><b>${vencendo}</b> ${vencendo === 1 ? 'contrato vence' : 'contratos vencem'} em 60 dias sem renovação automática</span>${semCliente ? `<span><b>${semCliente}</b> ${semCliente === 1 ? 'unidade sem cliente' : 'unidades sem cliente'}</span>` : ''}</p>`;
      const linhas = g.clientes.map(c => {
        const k = contratoVigente(c.id), m = doMes(c.id, mes), s = situacaoDoContrato(c.id);
        const valorHora = k && m.minutos ? reais(Math.round(Number(k.valorMensalCentavos) / (m.minutos / 60))) : '—';
        const imp = implantacao(c.id);
        return `<tr${c.ativo ? '' : ' class="is-muted"'}><td><b>${esc(c.nome)}</b><small>${c.unidades.length ? esc(c.unidades.map(nomeDaUnidade).join(', ')) : 'Nenhuma unidade vinculada'}</small>${imp ? `<small class="client-impl${imp.atrasadas ? ' is-late' : ''}">Implantação: ${imp.feitas} de ${imp.total}${imp.atrasadas ? ` · ${imp.atrasadas} ${imp.atrasadas === 1 ? 'etapa atrasada' : 'etapas atrasadas'}` : ''}</small>` : ''}</td>
          <td><span class="status-pill ${s.tom}">${esc(s.texto)}</span>${k ? `<small>${esc(k.titulo)} · ${reais(k.valorMensalCentavos)}/mês</small>` : ''}</td>
          <td><span class="client-metric">${m.visitas}${k?.visitasPorMes ? ` de ${k.visitasPorMes}` : ''}</span>${barra(m.visitas, k?.visitasPorMes)}</td>
          <td><span class="client-metric">${horas(m.minutos)}${k && Number(k.horasPorMes) ? ` de ${horas(Number(k.horasPorMes) * 60)}` : ''}</span>${barra(m.minutos, k ? Number(k.horasPorMes) * 60 : 0)}</td>
          <td class="cell-mono">${valorHora}</td>
          <td><button class="inline-link" type="button" data-client-open="${esc(c.id)}">Detalhes →</button></td></tr>`;
      }).join('');
      const vazio = `<tr><td colspan="6"><div class="empty-state"><b>Nenhum cliente cadastrado</b>Cadastre quem contrata a consultoria e vincule as unidades. Contratos, horas e valor por hora aparecem a partir daí.</div></td></tr>`;
      return `${cabecalho}${g.clientes.length ? resumo : ''}
        <section class="card"><div class="table-wrap"><table class="client-table"><caption class="visually-hidden">Clientes e o mês atual</caption>
          <thead><tr><th>CLIENTE</th><th>CONTRATO</th><th>VISITAS NO MÊS</th><th>HORAS NO MÊS</th><th>VALOR POR HORA</th><th><span class="visually-hidden">Ação</span></th></tr></thead>
          <tbody>${linhas || vazio}</tbody></table></div></section>
        <p class="field-hint client-foot">Horas no mês somam o tempo das visitas encerradas (do início ao encerramento) e os lançamentos manuais. Valor por hora é o valor do contrato dividido pelas horas do mês.${demo() ? ' Na prévia os números são de exemplo.' : ''}</p>`;
    }

    // ── Diálogos ───────────────────────────────────────────────────────────

    function abrir(titulo, corpo, aoSalvar, extras = '') {
      if (dialog.open) dialog.close();
      dialog.classList.add('client-dialog'); dialog.addEventListener('close', () => dialog.classList.remove('client-dialog'), { once: true });
      dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${esc(titulo)}</h2><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Fechar">×</button></div>
        <form class="dialog-form" data-client-form novalidate>${corpo}<p class="field-error" role="alert" tabindex="-1" data-client-error hidden></p>
        <div class="dialog-actions">${extras}<button type="button" class="button button-secondary" data-action="close-dialog">Cancelar</button><button type="submit" class="button button-primary">Salvar</button></div></form>`;
      const form = dialog.querySelector('[data-client-form]');
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const erro = dialog.querySelector('[data-client-error]'), botao = form.querySelector('[type=submit]');
        erro.hidden = true; botao.disabled = true;
        try { await aoSalvar(new FormData(form), form); dialog.close(); }
        catch (error) { erro.textContent = error.message || 'Não foi possível salvar.'; erro.hidden = false; erro.focus(); }
        finally { botao.disabled = false; }
      });
      dialog.showModal();
      form.querySelector('input,select,textarea')?.focus();
      return form;
    }

    const campo = (rotulo, nome, valor = '', extra = '') => `<label class="field-label">${esc(rotulo)}<input name="${nome}" value="${esc(valor)}" ${extra}></label>`;

    async function gravar(tipo, registro, versao, dados) {
      if (demo()) {
        const lista = { clientes: g.clientes, contratos: g.contratos, horas: g.horas }[tipo];
        const novo = { ...registro, ...dados, id: registro.id, versao: versao + 1 };
        const i = lista.findIndex(r => r.id === registro.id); if (i >= 0) lista[i] = novo; else lista.push(novo);
        return novo;
      }
      const salvo = await api.saveManagement(tipo, registro.id, versao, dados);
      await carregar(true);
      return salvo;
    }

    function formCliente(cliente) {
      const c = cliente || { id: uuid(), versao: 0, ativo: true, unidades: [] };
      const marcadas = new Set(c.unidades || []);
      const donoDe = id => g.clientes.find(x => x.id !== c.id && x.unidades.includes(id));
      const caixas = unidades().map(u => { const outro = donoDe(u.id); return `<label class="client-unit"><input type="checkbox" name="unidades" value="${esc(u.id)}" ${marcadas.has(u.id) ? 'checked' : ''}> ${esc(u.name)}${outro ? ` <small>(hoje com ${esc(outro.nome)})</small>` : ''}</label>`; }).join('');
      abrir(cliente ? 'Editar cliente' : 'Novo cliente', `
        ${campo('Nome do cliente', 'nome', c.nome, 'required minlength="2" maxlength="160" autocomplete="organization"')}
        <div class="grid-two">${temCnpj() ? campo('CPF ou CNPJ (opcional)', 'documento', c.documento, 'maxlength="18" inputmode="numeric"') : ''}${campo('Pessoa de contato', 'contatoNome', c.contatoNome, 'maxlength="120"')}</div>
        <div class="grid-two">${campo('E-mail', 'contatoEmail', c.contatoEmail, 'type="email" maxlength="160"')}${campo('Telefone', 'contatoTelefone', c.contatoTelefone, 'maxlength="40" inputmode="tel"')}</div>
        <fieldset class="client-units"><legend>Unidades deste cliente</legend>${caixas || '<p class="field-hint">Cadastre unidades em Unidades para vinculá-las aqui.</p>'}<p class="field-hint">Cada unidade pertence a um cliente só. Marcar uma unidade de outro cliente a transfere para este.</p></fieldset>
        <label class="field-label">Observações internas<textarea name="observacoes" maxlength="1000" rows="3">${esc(c.observacoes || '')}</textarea></label>
        ${cliente ? `<label class="client-unit"><input type="checkbox" name="ativo" ${c.ativo ? 'checked' : ''}> Cliente ativo</label>` : ''}`,
      async f => {
        const nome = String(f.get('nome') || '').trim();
        if (nome.length < 2) throw new Error('Informe o nome do cliente (2 a 160 caracteres).');
        const documento = temCnpj() ? String(f.get('documento') || '').replace(/\D/g, '') : '';
        if (documento && ![11, 14].includes(documento.length)) throw new Error('CPF tem 11 dígitos e CNPJ, 14.');
        const dados = { nome, documento, contatoNome: f.get('contatoNome') || '', contatoEmail: f.get('contatoEmail') || '', contatoTelefone: f.get('contatoTelefone') || '',
          observacoes: f.get('observacoes') || '', ativo: cliente ? f.get('ativo') === 'on' : true, unidades: f.getAll('unidades').map(String) };
        if (demo()) for (const x of g.clientes) if (x.id !== c.id) x.unidades = x.unidades.filter(u => !dados.unidades.includes(u));
        await gravar('clientes', c, c.versao, dados);
        ultimoCliente = c.id;
        toast(cliente ? 'Cliente atualizado.' : 'Cliente cadastrado.'); onChanged();
      },
      cliente ? '<button type="button" class="button button-danger client-delete" data-client-delete>Excluir cliente</button>' : '');
      dialog.querySelector('[data-client-delete]')?.addEventListener('click', async () => {
        const erro = dialog.querySelector('[data-client-error]');
        if (!window.confirm(`Excluir ${c.nome}? Só é possível quando o cliente não tem contrato nem horas.`)) return;
        try {
          if (demo()) { if (g.contratos.some(k => k.clienteId === c.id) || g.horas.some(h => h.clienteId === c.id)) throw new Error('Este cliente tem contrato ou horas. Marque como inativo em vez de excluir.'); g.clientes = g.clientes.filter(x => x.id !== c.id); }
          else { await api.deleteManagement('cliente', c.id, c.versao); await carregar(true); }
          dialog.close(); toast('Cliente excluído.'); onChanged();
        } catch (error) { erro.textContent = error.message; erro.hidden = false; }
      });
    }

    // O cliente que a pessoa acabou de salvar ou abrir vem escolhido nos formulários.
    const padrao = () => (g.clientes.some(c => c.id === ultimoCliente && c.ativo) ? ultimoCliente : g.clientes.find(c => c.ativo)?.id);

    function formContrato(contrato, clienteId) {
      const k = contrato || { id: uuid(), versao: 0, clienteId: clienteId || padrao(), ativo: true, inicio: hojeIso(), fim: null, valorMensalCentavos: 0, visitasPorMes: 0, horasPorMes: 0, renovacaoAutomatica: false };
      const opcoes = g.clientes.map(c => `<option value="${esc(c.id)}" ${c.id === k.clienteId ? 'selected' : ''}>${esc(c.nome)}</option>`).join('');
      abrir(contrato ? 'Editar contrato' : 'Novo contrato', `
        <label class="field-label">Cliente<select name="clienteId" required>${opcoes}</select></label>
        ${campo('Título', 'titulo', k.titulo, 'required minlength="2" maxlength="160" placeholder="Ex.: Assessoria mensal"')}
        <div class="grid-two">${campo('Início', 'inicio', k.inicio, 'type="date" required')}${campo('Fim (vazio = sem prazo)', 'fim', k.fim || '', 'type="date"')}</div>
        <div class="grid-three">${campo('Valor mensal (R$)', 'valor', (Number(k.valorMensalCentavos || 0) / 100).toFixed(2).replace('.', ','), 'inputmode="decimal"')}${campo('Visitas por mês', 'visitasPorMes', k.visitasPorMes, 'type="number" min="0" max="60"')}${campo('Horas por mês', 'horasPorMes', String(k.horasPorMes ?? 0).replace('.', ','), 'inputmode="decimal"')}</div>
        <label class="client-unit"><input type="checkbox" name="renovacaoAutomatica" ${k.renovacaoAutomatica ? 'checked' : ''}> Renova automaticamente no fim</label>
        <label class="field-label">Observações<textarea name="observacoes" maxlength="1000" rows="3">${esc(k.observacoes || '')}</textarea></label>
        ${contrato ? `<label class="client-unit"><input type="checkbox" name="ativo" ${k.ativo ? 'checked' : ''}> Contrato ativo</label>` : ''}`,
      async f => {
        const num = (v, nome) => { const n = Number(String(v || '0').replace(/\./g, '').replace(',', '.')); if (!Number.isFinite(n) || n < 0) throw new Error(`Revise ${nome}.`); return n; };
        const titulo = String(f.get('titulo') || '').trim(); if (titulo.length < 2) throw new Error('Dê um título ao contrato.');
        const inicio = String(f.get('inicio') || ''); if (!inicio) throw new Error('Informe o início do contrato.');
        const fim = String(f.get('fim') || '') || null; if (fim && fim < inicio) throw new Error('O fim do contrato vem antes do início.');
        const dados = { clienteId: String(f.get('clienteId')), titulo, inicio, fim, valorMensalCentavos: Math.round(num(f.get('valor'), 'o valor mensal') * 100),
          visitasPorMes: Math.round(num(f.get('visitasPorMes'), 'as visitas por mês')), horasPorMes: num(f.get('horasPorMes'), 'as horas por mês'),
          renovacaoAutomatica: f.get('renovacaoAutomatica') === 'on', observacoes: f.get('observacoes') || '', ativo: contrato ? f.get('ativo') === 'on' : true };
        await gravar('contratos', k, k.versao, dados);
        toast(contrato ? 'Contrato atualizado.' : 'Contrato cadastrado.'); onChanged();
      });
    }

    function formHoras(clienteId) {
      const c0 = clienteId || padrao();
      const opcoes = g.clientes.filter(c => c.ativo).map(c => `<option value="${esc(c.id)}" ${c.id === c0 ? 'selected' : ''}>${esc(c.nome)}</option>`).join('');
      const unidadesDo = id => (g.clientes.find(c => c.id === id)?.unidades || []).map(u => `<option value="${esc(u)}">${esc(nomeDaUnidade(u))}</option>`).join('');
      const form = abrir('Lançar horas', `
        <label class="field-label">Cliente<select name="clienteId" required data-hours-client>${opcoes}</select></label>
        <label class="field-label">Unidade (opcional)<select name="unidadeId" data-hours-unit><option value="">Sem unidade específica</option>${unidadesDo(c0)}</select></label>
        <div class="grid-three">${campo('Data', 'data', hojeIso(), 'type="date" required')}${campo('Duração', 'duracao', '1:00', 'required pattern="\\d{1,2}(:\\d{2})?" inputmode="numeric" aria-describedby="dica-duracao"')}<label class="field-label">Tipo<select name="tipo">${TIPOS.map(([v, r]) => `<option value="${v}">${r}</option>`).join('')}</select></label></div>
        <p class="field-hint" id="dica-duracao">Em horas e minutos, como 1:30. Visitas não precisam ser lançadas: o tempo delas já entra sozinho.</p>
        ${campo('O que foi feito', 'descricao', '', 'maxlength="300" placeholder="Ex.: revisão do manual de boas práticas"')}`,
      async f => {
        const [h, m = '0'] = String(f.get('duracao') || '').split(':');
        const minutos = Number(h) * 60 + Number(m);
        if (!Number.isFinite(minutos) || minutos < 1 || minutos > 1440 || Number(m) > 59) throw new Error('Informe a duração como 1:30 (até 24 horas).');
        const dados = { clienteId: String(f.get('clienteId')), unidadeId: String(f.get('unidadeId') || '') || null, data: String(f.get('data')), minutos, tipo: String(f.get('tipo')), descricao: f.get('descricao') || '' };
        if (dados.data > hojeIso()) throw new Error('Lance horas de hoje ou de dias anteriores.');
        await gravar('horas', { id: uuid() }, 0, dados);
        toast(`${horas(minutos)} lançadas.`); onChanged();
      });
      form.querySelector('[data-hours-client]').addEventListener('change', e => { form.querySelector('[data-hours-unit]').innerHTML = `<option value="">Sem unidade específica</option>${unidadesDo(e.target.value)}`; });
    }

    function detalhes(id) {
      const c = g.clientes.find(x => x.id === id); if (!c) return;
      ultimoCliente = c.id;
      if (dialog.open) dialog.close();
      const meses = Array.from({ length: 6 }, (_, i) => { const d = new Date(Date.parse(hojeIso().slice(0, 7) + '-15T12:00:00Z')); d.setUTCMonth(d.getUTCMonth() - i); return d.toISOString().slice(0, 7); });
      const k = contratoVigente(c.id);
      const linhas = meses.map(mes => { const m = doMes(c.id, mes); return `<tr><td>${rotuloDoMes(mes)}</td><td>${m.visitas}</td><td>${horas(m.minutosDeVisita)}</td><td>${horas(m.minutosLancados)}</td><td>${k && m.minutos ? reais(Math.round(Number(k.valorMensalCentavos) / (m.minutos / 60))) : '—'}</td></tr>`; }).join('');
      const contratos = g.contratos.filter(x => x.clienteId === c.id).map(x => `<li><b>${esc(x.titulo)}</b> · ${dataBr(x.inicio)} a ${x.fim ? dataBr(x.fim) : 'sem prazo'} · ${reais(x.valorMensalCentavos)}/mês · ${x.visitasPorMes} visitas e ${String(x.horasPorMes).replace('.', ',')} h por mês${x.ativo ? '' : ' · inativo'} <button class="inline-link" type="button" data-client-edit-contract="${esc(x.id)}">Editar</button></li>`).join('');
      const lancamentos = g.horas.filter(h => h.clienteId === c.id).slice(0, 8).map(h => `<li>${dataBr(h.data)} · ${horas(h.minutos)} · ${esc(TIPOS.find(t => t[0] === h.tipo)?.[1] || h.tipo)}${h.descricao ? ` · ${esc(h.descricao)}` : ''}</li>`).join('');
      dialog.classList.add('client-dialog'); dialog.addEventListener('close', () => dialog.classList.remove('client-dialog'), { once: true });
      dialog.innerHTML = `<div class="dialog-head"><div><h2 id="dialog-title">${esc(c.nome)}</h2><p class="field-hint">${[c.contatoNome, c.contatoEmail, c.contatoTelefone].filter(Boolean).map(esc).join(' · ') || 'Sem contato cadastrado'}</p></div><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Fechar">×</button></div>
        <div class="dialog-form">
          <h3 class="client-h3">Últimos seis meses</h3>
          <div class="table-wrap"><table><thead><tr><th>MÊS</th><th>VISITAS</th><th>HORAS DE VISITA</th><th>HORAS LANÇADAS</th><th>VALOR POR HORA</th></tr></thead><tbody>${linhas}</tbody></table></div>
          ${secaoDeImplantacao(c)}
          <h3 class="client-h3">Contratos</h3>${contratos ? `<ul class="client-list">${contratos}</ul>` : '<p class="field-hint">Nenhum contrato cadastrado.</p>'}
          <h3 class="client-h3">Últimos lançamentos de horas</h3>${lancamentos ? `<ul class="client-list">${lancamentos}</ul>` : '<p class="field-hint">Nenhum lançamento.</p>'}
          <div class="dialog-actions"><button type="button" class="button button-secondary" data-client-edit="${esc(c.id)}">Editar cliente</button><button type="button" class="button button-secondary" data-client-add-contract="${esc(c.id)}">Novo contrato</button>${financeiro ? `<button type="button" class="button button-secondary" data-client-document="${esc(c.id)}">Proposta ou contrato (PDF)</button>` : ''}<button type="button" class="button button-primary" data-client-add-hours="${esc(c.id)}">Lançar horas</button></div>
        </div>`;
      dialog.querySelector('[data-client-edit]').addEventListener('click', () => formCliente(c));
      dialog.querySelector('[data-client-add-contract]').addEventListener('click', () => formContrato(null, c.id));
      dialog.querySelector('[data-client-add-hours]').addEventListener('click', () => formHoras(c.id));
      dialog.querySelectorAll('[data-client-edit-contract]').forEach(b => b.addEventListener('click', () => formContrato(g.contratos.find(x => x.id === b.dataset.clientEditContract))));
      dialog.querySelector('[data-client-document]')?.addEventListener('click', () => financeiro.abrirDocumento(c.id));
      ligarImplantacao(c);
      dialog.showModal();
    }

    // ── Cronograma de implantação (varredura G4) ───────────────────────────

    const PADRAO = [['DIAGNOSTICO', 'Diagnóstico inicial da unidade', 15], ['MANUAL', 'Manual de Boas Práticas', 45], ['POPS', 'POPs obrigatórios (RDC 216)', 60],
      ['LAUDOS', 'Laudos de água e controle de pragas', 60], ['TREINAMENTO', 'Treinamento da equipe', 75], ['ADEQUACOES', 'Adequações estruturais', 90], ['APPCC', 'Plano APPCC validado', 120]];
    const etapasDo = id => (g.etapas || []).filter(e => e.clienteId === id).sort((a, b) => a.ordem - b.ordem || String(a.prazo || '').localeCompare(String(b.prazo || '')));

    function implantacao(id) {
      const etapas = etapasDo(id); if (!etapas.length) return null;
      const hoje = hojeIso();
      return { total: etapas.length, feitas: etapas.filter(e => e.concluidaEmMillis).length, atrasadas: etapas.filter(e => !e.concluidaEmMillis && e.prazo && e.prazo < hoje).length };
    }

    function secaoDeImplantacao(c) {
      const etapas = etapasDo(c.id), hoje = hojeIso();
      if (!etapas.length) return `<h3 class="client-h3">Implantação</h3><p class="field-hint">Sem cronograma. O padrão traz diagnóstico, Manual de Boas Práticas, POPs, laudos, treinamento, adequações e APPCC, com prazos a partir do início do contrato.</p>
        <div><button type="button" class="button button-secondary button-small" data-impl-template>Montar cronograma padrão</button></div>`;
      const linhas = etapas.map(e => {
        const atrasada = !e.concluidaEmMillis && e.prazo && e.prazo < hoje;
        const estado = e.concluidaEmMillis ? `Concluída em ${new Date(e.concluidaEmMillis).toLocaleDateString('pt-BR')}${e.concluidaPorNome ? ` por ${esc(e.concluidaPorNome)}` : ''}`
          : e.prazo ? `${atrasada ? 'Atrasada · prazo' : 'Prazo'} ${dataBr(e.prazo)}` : 'Sem prazo';
        return `<li class="impl-step${e.concluidaEmMillis ? ' is-done' : ''}${atrasada ? ' is-late' : ''}"><label><input type="checkbox" data-impl-done="${esc(e.id)}" ${e.concluidaEmMillis ? 'checked' : ''}> <b>${esc(e.titulo)}</b></label>
          <small>${estado}</small>${e.sugestao ? `<small class="impl-hint">${esc(e.sugestao)}: pode marcar como concluída.</small>` : ''}</li>`;
      }).join('');
      const p = implantacao(c.id);
      return `<h3 class="client-h3">Implantação · ${p.feitas} de ${p.total}</h3><ul class="impl-list">${linhas}</ul>
        <div class="impl-add"><label class="field-label">Nova etapa<input data-impl-title maxlength="160" placeholder="Ex.: Reforma da área de higienização"></label><label class="field-label">Prazo<input type="date" data-impl-due></label><button type="button" class="button button-secondary button-small" data-impl-add>Adicionar</button></div>
        <p class="field-error" role="alert" data-impl-error hidden></p>`;
    }

    async function gravarEtapa(id, versao, dados) {
      if (demo()) {
        const atual = g.etapas.find(e => e.id === id), concluida = 'concluida' in dados ? dados.concluida : Boolean(atual?.concluidaEmMillis);
        const nova = { ...atual, ...dados, id, versao: versao + 1, concluidaEmMillis: concluida ? (atual?.concluidaEmMillis || Date.now()) : null, concluidaPorNome: concluida ? 'Você' : null, sugestao: null };
        delete nova.concluida; g.etapas = [...g.etapas.filter(e => e.id !== id), nova]; return;
      }
      await api.saveImplementation(id, versao, dados);
      g = { ...g, etapas: await api.loadImplementation() };
    }

    function ligarImplantacao(c) {
      const erro = () => dialog.querySelector('[data-impl-error]');
      const falhar = m => { const e = erro(); if (e) { e.textContent = m; e.hidden = false; } else toast(m, 'error'); };
      const reabrir = () => { onChanged(); detalhes(c.id); };
      dialog.querySelector('[data-impl-template]')?.addEventListener('click', async e => {
        e.currentTarget.disabled = true;
        const k = contratoVigente(c.id), base = Date.parse((k?.inicio || hojeIso()) + 'T12:00:00Z');
        try {
          for (const [i, [codigo, titulo, dias]] of PADRAO.entries())
            await gravarEtapa(uuid(), 0, { clienteId: c.id, codigo, titulo, prazo: new Date(base + dias * 86_400_000).toISOString().slice(0, 10), ordem: i + 1 });
          toast('Cronograma montado. Ajuste os prazos se precisar.'); reabrir();
        } catch (error) { falhar(error.message || 'Não foi possível montar o cronograma.'); }
      });
      dialog.querySelectorAll('[data-impl-done]').forEach(caixa => caixa.addEventListener('change', async () => {
        const etapa = g.etapas.find(e => e.id === caixa.dataset.implDone);
        try { await gravarEtapa(etapa.id, etapa.versao, { concluida: caixa.checked }); toast(caixa.checked ? 'Etapa concluída.' : 'Etapa reaberta.'); reabrir(); }
        catch (error) { caixa.checked = !caixa.checked; falhar(error.message || 'Não foi possível salvar.'); }
      }));
      dialog.querySelector('[data-impl-add]')?.addEventListener('click', async () => {
        const titulo = dialog.querySelector('[data-impl-title]').value.trim(), prazo = dialog.querySelector('[data-impl-due]').value || null;
        if (titulo.length < 2) return falhar('Dê um nome à etapa.');
        try { await gravarEtapa(uuid(), 0, { clienteId: c.id, titulo, prazo, ordem: etapasDo(c.id).length + 1 }); toast('Etapa adicionada.'); reabrir(); }
        catch (error) { falhar(error.message || 'Não foi possível adicionar.'); }
      });
    }

    function bind(root) {
      root.querySelector('[data-client-retry]')?.addEventListener('click', () => { falha = ''; g = null; onChanged(); });
      root.querySelector('[data-client-new]')?.addEventListener('click', () => g && formCliente(null));
      root.querySelector('[data-client-new-contract]')?.addEventListener('click', () => g && formContrato(null));
      root.querySelector('[data-client-new-hours]')?.addEventListener('click', () => g && formHoras(null));
      root.querySelectorAll('[data-client-open]').forEach(b => b.addEventListener('click', () => detalhes(b.dataset.clientOpen)));
      const trocarAba = v => { if (aba === v) return; aba = v; if (v === 'financeiro') void financeiro.recarregar(); onChanged(); root.querySelector(`[data-client-tab="${v}"]`)?.focus(); };
      root.querySelectorAll('[data-client-tab]').forEach(b => {
        b.addEventListener('click', () => trocarAba(b.dataset.clientTab));
        b.addEventListener('keydown', e => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); trocarAba(aba === 'clientes' ? 'financeiro' : 'clientes'); } });
      });
      if (aba === 'financeiro') financeiro?.bind(root);
    }

    // Leitura para outras áreas (fornecedores usa a mesma carga quando é gestão).
    async function dados() { reiniciarSeTrocouConta(); if (!g) await carregar(); return g; }

    return { render, bind, dados, recarregar: () => carregar(true) };
  }

  Object.defineProperty(window, 'BopraClientes', { value: Object.freeze({ create }), writable: false, configurable: false });
})();
