// Financeiro da consultoria (docs/varredura-concorrentes-2026-10-28.md, G13).
// Aba "Financeiro" de Clientes e contratos: cobranças por cliente e mês a partir
// dos contratos, recebimentos (inteiros ou em parte), despesas, custo da hora
// técnica e margem por cliente; e a proposta ou o contrato em PDF com a
// identidade da consultoria. Só a gestão vê. clientes.js cria e chama
// acoes/render/bind; a conta da margem é a mesma do banco
// (app_private.finance_margin) e segue core/src/test/resources/financeiro-casos.json.
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const CATEGORIAS = [['DESLOCAMENTO', 'Deslocamento'], ['MATERIAL', 'Material'], ['LABORATORIO', 'Laboratório e análises'], ['TERCEIROS', 'Serviços de terceiros'], ['IMPOSTOS', 'Impostos e taxas'], ['OUTRO', 'Outro']];
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const MES_LONGO = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const reais = cents => (Number(cents || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const horas = min => { const h = Math.floor(min / 60), m = Math.round(min % 60); return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`; };
  const dataBr = iso => { const [a, m, d] = String(iso || '').split('-'); return d ? `${d}/${m}/${a}` : '—'; };
  const hojeIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)));
  const rotuloDoMes = ym => { const [a, m] = ym.split('-'); return `${MES[Number(m) - 1]}/${a.slice(2)}`; };
  const mesPorExtenso = ym => { const [a, m] = ym.split('-'); return `${MES_LONGO[Number(m) - 1]} de ${a}`; };
  const emReais = cents => (Number(cents || 0) / 100).toFixed(2).replace('.', ',');
  // "3.500,00", "3500" ou "R$ 90,50" viram centavos; vazio é zero; o resto é NaN.
  const paraCentavos = texto => {
    const t = String(texto ?? '').replace(/R\$|\s/g, '');
    if (!t) return 0;
    if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+(,\d{1,2})?$/.test(t)) return NaN;
    return Math.round(Number(t.replace(/\./g, '').replace(',', '.')) * 100);
  };
  const documentoFormatado = d => (d?.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : d?.length === 11 ? d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') : '');
  const slug = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'cliente';

  // ── Regras (as mesmas do banco) ────────────────────────────────────────
  const custoDasHoras = (minutos, custoHoraCentavos) => Math.round((Number(minutos) || 0) * (Number(custoHoraCentavos) || 0) / 60);
  const margem = ({ previstoCentavos = 0, minutos = 0, custoHoraCentavos = 0, despesasCentavos = 0 }) =>
    previstoCentavos - custoDasHoras(minutos, custoHoraCentavos) - despesasCentavos;
  const situacao = c => (c.recebidoCentavos === 0 ? 'PREVISTA' : c.recebidoCentavos < c.previstoCentavos ? 'PARCIAL' : 'RECEBIDA');
  const fimDoMes = ym => { const [a, m] = ym.split('-').map(Number); return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10); };
  const mesesAte = (n, hoje) => { const [a, m] = hoje.split('-').map(Number); return Array.from({ length: n }, (_, i) => new Date(Date.UTC(a, m - 1 - (n - 1 - i), 1)).toISOString().slice(0, 7)); };
  const contratoValeNoMes = (k, mes) => k.inicio <= fimDoMes(mes) && (!k.fim || k.fim >= `${mes}-01`);

  // Na prévia (sem conta) o portal monta o financeiro aqui, do mesmo jeito que
  // consultancy_finance: cobranças de contrato sem registro saem PREVISTAS.
  function calcular(g, estado, meses) {
    const virtuais = g.contratos.filter(k => k.ativo && k.valorMensalCentavos > 0).flatMap(k => meses
      .filter(mes => contratoValeNoMes(k, mes) && !estado.cobrancas.some(c => c.contratoId === k.id && c.mes === mes))
      .map(mes => ({ id: `previa-${k.id}-${mes}`, clienteId: k.clienteId, contratoId: k.id, mes, previstoCentavos: k.valorMensalCentavos, recebidoCentavos: 0, recebidoEm: null, observacoes: '', origem: 'CONTRATO', ajustada: false, versao: 0 })));
    const cobrancas = [...estado.cobrancas.filter(c => meses.includes(c.mes)), ...virtuais].map(c => ({ ...c, situacao: situacao(c) }));
    const despesas = estado.despesas.filter(d => meses.includes(d.data.slice(0, 7))).sort((a, b) => b.data.localeCompare(a.data));
    const minutosDe = (id, mes) => (g.visitasPorMes.find(v => v.clienteId === id && v.mes === mes)?.minutos || 0) + g.horas.filter(h => h.clienteId === id && h.data.startsWith(mes)).reduce((s, h) => s + h.minutos, 0);
    const gasto = (id, mes) => despesas.filter(d => (d.clienteId || null) === id && d.data.startsWith(mes)).reduce((s, d) => s + d.valorCentavos, 0);
    const custo = estado.custoHoraCentavos;
    const porCliente = g.clientes.flatMap(c => meses.map(mes => {
      const doMes = cobrancas.filter(x => x.clienteId === c.id && x.mes === mes), minutos = minutosDe(c.id, mes), despesasCentavos = gasto(c.id, mes);
      const previstoCentavos = doMes.reduce((s, x) => s + x.previstoCentavos, 0);
      return { clienteId: c.id, mes, previstoCentavos, recebidoCentavos: doMes.reduce((s, x) => s + x.recebidoCentavos, 0),
        emAbertoCentavos: doMes.reduce((s, x) => s + Math.max(0, x.previstoCentavos - x.recebidoCentavos), 0), minutos,
        custoHorasCentavos: custoDasHoras(minutos, custo), despesasCentavos, margemCentavos: margem({ previstoCentavos, minutos, custoHoraCentavos: custo, despesasCentavos }) };
    }));
    return { meses, custoHoraCentavos: custo, ajustesVersao: estado.versao, porCliente, cobrancas: cobrancas.sort((a, b) => b.mes.localeCompare(a.mes)), despesas,
      despesasGerais: meses.map(mes => ({ mes, despesasCentavos: gasto(null, mes) })).filter(x => x.despesasCentavos) };
  }

  function exemplo(g) {
    const hoje = hojeIso(), passados = mesesAte(6, hoje).slice(0, -1), cobrancas = [];
    g.contratos.forEach((k, i) => passados.filter(mes => contratoValeNoMes(k, mes)).forEach((mes, j, lista) => {
      const parcial = i === 1 && j === lista.length - 1;
      cobrancas.push({ id: uuid(), clienteId: k.clienteId, contratoId: k.id, mes, previstoCentavos: k.valorMensalCentavos, recebidoCentavos: parcial ? Math.round(k.valorMensalCentavos / 2) : k.valorMensalCentavos,
        recebidoEm: `${mes}-10`, observacoes: parcial ? 'Restante combinado para o mês seguinte' : '', origem: 'CONTRATO', ajustada: false, versao: 1 });
    }));
    const c1 = g.clientes[0]?.id || null;
    return { custoHoraCentavos: 9000, versao: 1, cobrancas,
      despesas: [{ id: uuid(), clienteId: c1, data: hoje, categoria: 'LABORATORIO', valorCentavos: 18000, descricao: 'Análise de água', versao: 1 },
        { id: uuid(), clienteId: c1, data: hoje, categoria: 'DESLOCAMENTO', valorCentavos: 6400, descricao: 'Combustível das visitas', versao: 1 },
        { id: uuid(), clienteId: null, data: hoje, categoria: 'IMPOSTOS', valorCentavos: 21000, descricao: 'Simples Nacional', versao: 1 }] };
  }

  // ── Proposta e contrato ────────────────────────────────────────────────
  function modelo(tipo, { cliente, contrato: k, unidades, consultoria }) {
    const valor = k ? reais(k.valorMensalCentavos) : '[valor mensal]';
    const visitas = k ? `${k.visitasPorMes} ${k.visitasPorMes === 1 ? 'visita técnica' : 'visitas técnicas'}` : '[número de] visitas técnicas';
    const horasTxt = k ? `${String(k.horasPorMes).replace('.', ',')} horas` : '[número de] horas';
    const vigencia = k ? (k.fim ? `de ${dataBr(k.inicio)} a ${dataBr(k.fim)}` : `a partir de ${dataBr(k.inicio)}, por prazo indeterminado`) : '[início e fim da vigência]';
    const renovacao = k?.renovacaoAutomatica ? ', com renovação automática por igual período se nenhuma das partes avisar o contrário, por escrito, com [30] dias de antecedência' : '';
    const onde = unidades || '[unidades atendidas]';
    if (tipo === 'proposta') return [
      `Proposta de assessoria em segurança dos alimentos e boas práticas para ${cliente.nome}, nas unidades: ${onde}.`,
      `Escopo: ${visitas} por mês e até ${horasTxt} de trabalho técnico mensal, com diagnóstico, Manual de Boas Práticas, POPs, registros de controle, treinamento da equipe e atendimento remoto entre as visitas.`,
      'Registros e relatórios: visitas, checklists e ações corretivas ficam registrados em sistema digital, com relatório após cada visita e acesso da gestão da unidade.',
      `Investimento: ${valor} por mês, com vencimento no dia [dia de vencimento] e pagamento por [forma de pagamento].`,
      `Vigência proposta: ${vigencia}${renovacao}.`,
      'Validade desta proposta: [15] dias a partir da emissão.',
    ].join('\n\n');
    return [
      `1. Objeto. A CONTRATADA (${consultoria}) prestará à CONTRATANTE (${cliente.nome}) serviços de consultoria e assessoria técnica em nutrição e segurança dos alimentos nas unidades: ${onde}.`,
      `2. Escopo. ${visitas} por mês e até ${horasTxt} de trabalho técnico mensal, entre visitas, elaboração e revisão de documentos (Manual de Boas Práticas, POPs, registros), treinamento da equipe e atendimento remoto.`,
      `3. Valor e pagamento. A CONTRATANTE pagará ${valor} por mês, até o dia [dia de vencimento] de cada mês, por [forma de pagamento]. O atraso sujeita a [multa e juros].`,
      `4. Vigência. Este contrato vale ${vigencia}${renovacao}.`,
      '5. Obrigações da CONTRATANTE. Dar acesso às áreas, aos registros e à equipe nas visitas; executar as adequações combinadas; avisar sobre mudanças de cardápio, fornecedores, equipe e fiscalizações.',
      '6. Obrigações da CONTRATADA. Cumprir as visitas e as entregas combinadas, registrar as orientações dadas e manter sigilo sobre as informações da CONTRATANTE.',
      '7. Responsabilidades. A CONTRATADA orienta e registra; a execução diária das rotinas e das adequações na unidade cabe à CONTRATANTE.',
      '8. Dados pessoais. As partes tratam os dados pessoais trocados só para cumprir este contrato, conforme a Lei 13.709/2018 (LGPD).',
      '9. Rescisão. Qualquer das partes pode encerrar este contrato com aviso prévio de [30] dias, por escrito.',
      '10. Foro. Fica eleito o foro da comarca de [cidade/UF].',
      '[Cidade], ____ de ______________ de ______.',
    ].join('\n\n');
  }

  function documento(tipo, { cliente, contrato: k, unidades, consultoria, registro, texto }) {
    const proposta = tipo === 'proposta';
    const doc = documentoFormatado(cliente.documento);
    const vigencia = k ? (k.fim ? `${dataBr(k.inicio)} a ${dataBr(k.fim)}` : `A partir de ${dataBr(k.inicio)}, sem data de fim`) : '[a definir]';
    return {
      tipo: proposta ? 'proposta' : 'contrato',
      titulo: proposta ? 'Proposta de assessoria' : 'Contrato de prestação de serviços',
      subtitulo: cliente.nome,
      organizacao: consultoria,
      cabecalho: [[proposta ? 'Cliente' : 'Contratante', doc ? `${cliente.nome} · ${doc}` : cliente.nome],
        [proposta ? 'Consultoria' : 'Contratada', registro ? `${consultoria} · ${registro}` : consultoria],
        ['Data', new Date().toLocaleDateString('pt-BR')]],
      secoes: [
        { titulo: 'Resumo do serviço', colunas: [{ titulo: 'Item', largura: 1 }, { titulo: 'Combinado', largura: 2.6 }], linhas: [
          ['Vigência', vigencia], ['Valor mensal', k ? reais(k.valorMensalCentavos) : '[a definir]'],
          ['Visitas por mês', k ? String(k.visitasPorMes) : '[a definir]'], ['Horas técnicas por mês', k ? String(k.horasPorMes).replace('.', ',') : '[a definir]'],
          ['Unidades atendidas', unidades || '[a definir]'], ...(k ? [['Renovação automática', k.renovacaoAutomatica ? 'Sim' : 'Não']] : [])] },
        { titulo: proposta ? 'Condições' : 'Cláusulas', paragrafos: String(texto || '').split(/\n\s*\n/).map(p => p.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 60) },
      ],
      assinaturas: proposta ? [{ nome: consultoria, papel: 'Consultoria' }, { nome: cliente.nome, papel: 'De acordo do cliente' }]
        : [{ nome: cliente.nome, papel: 'CONTRATANTE' }, { nome: consultoria, papel: 'CONTRATADA' }],
      emitidoEm: new Date().toLocaleDateString('pt-BR'),
    };
  }

  function create({ api, dialog, toast, onChanged, getAccount, gestao, demo, nomeDaUnidade, paraRelatorio, organizacao }) {
    let dono = null, fin = null, carregando = false, falha = '', meses = 6, filtro = hojeIso().slice(0, 7), estadoDemo = null;

    function reiniciarSeTrocouConta() {
      const atual = getAccount()?.id || 'demo';
      if (dono === atual) return;
      dono = atual; fin = null; falha = ''; carregando = false; estadoDemo = null;
    }

    async function carregar(forcar = false) {
      reiniciarSeTrocouConta();
      if (demo()) { const g = gestao(); if (g) { estadoDemo ||= exemplo(g); fin = calcular(g, estadoDemo, mesesAte(meses, hojeIso())); } return; }
      if (carregando || (fin && !forcar)) return;
      carregando = true; const pedido = dono;
      try { const lido = await api.loadFinance(meses); if (pedido === dono) { fin = lido; falha = ''; } }
      catch (error) { if (pedido === dono) falha = error.message || 'Não foi possível carregar o financeiro.'; }
      finally { if (pedido === dono) { carregando = false; onChanged(); } }
    }

    const nomeDoCliente = id => gestao()?.clientes.find(c => c.id === id)?.nome || 'Cliente removido';
    const noFiltro = mes => filtro === 'periodo' || mes === filtro;
    const rotuloDoFiltro = () => (filtro === 'periodo' ? `últimos ${meses} meses` : mesPorExtenso(filtro));
    const pill = c => {
      if (c.situacao === 'RECEBIDA') return `<span class="status-pill status-good">Recebida em ${dataBr(c.recebidoEm)}</span>`;
      if (c.situacao === 'PARCIAL') return `<span class="status-pill status-warn">Recebida em parte · falta ${reais(c.previstoCentavos - c.recebidoCentavos)}</span>`;
      return c.mes < hojeIso().slice(0, 7) ? '<span class="status-pill status-danger">Em aberto</span>' : '<span class="status-pill status-info">Prevista</span>';
    };

    function acoes() {
      const pronto = Boolean(fin && gestao()?.clientes?.length);
      return `<div class="page-header-actions"><button class="button button-secondary" type="button" data-fin-expense ${pronto ? '' : 'disabled'}>Lançar despesa</button><button class="button button-secondary" type="button" data-fin-extra ${pronto ? '' : 'disabled'}>Cobrança avulsa</button><button class="button button-primary" type="button" data-fin-receive ${pronto ? '' : 'disabled'}>Registrar recebimento</button></div>`;
    }

    function render() {
      reiniciarSeTrocouConta();
      const g = gestao();
      if (!fin && !falha && g) void carregar();
      if (falha) return `<div class="callout" role="alert">${esc(falha)} <button class="button button-secondary button-small" type="button" data-fin-retry>Tentar de novo</button></div>`;
      if (!fin || !g) return '<section class="card card-pad" aria-busy="true"><p>Carregando o financeiro…</p></section>';
      if (filtro !== 'periodo' && !fin.meses.includes(filtro)) filtro = fin.meses.at(-1);
      const linhas = g.clientes.map(c => {
        const rs = fin.porCliente.filter(r => r.clienteId === c.id && noFiltro(r.mes));
        const s = k => rs.reduce((t, r) => t + Number(r[k] || 0), 0);
        return { c, previsto: s('previstoCentavos'), recebido: s('recebidoCentavos'), aberto: s('emAbertoCentavos'), despesas: s('despesasCentavos'), minutos: s('minutos'), margem: s('margemCentavos') };
      }).filter(l => l.c.ativo || l.previsto || l.recebido || l.despesas || l.minutos);
      const total = k => linhas.reduce((t, l) => t + l[k], 0);
      const gerais = fin.despesasGerais.filter(x => noFiltro(x.mes)).reduce((t, x) => t + x.despesasCentavos, 0);
      const previsto = total('previsto'), margemTotal = total('margem') - gerais;
      const pct = previsto ? Math.round((margemTotal / previsto) * 100) : null;
      const custoZero = !fin.custoHoraCentavos;
      const resumo = `<p class="client-summary fin-summary" data-fin-summary><span>Em ${esc(rotuloDoFiltro())}:</span><span><b>${reais(previsto)}</b> previstos</span><span><b>${reais(total('recebido'))}</b> recebidos</span><span${total('aberto') ? ' class="is-warn"' : ''}><b>${reais(total('aberto'))}</b> em aberto</span><span><b>${reais(total('despesas') + gerais)}</b> de despesas</span><span${margemTotal < 0 ? ' class="is-danger"' : ''}>margem <b>${reais(margemTotal)}</b>${pct === null ? '' : ` (${pct}%)`}</span></p>`;
      const opcoesDoMes = [...fin.meses].reverse().map(m => `<option value="${m}" ${m === filtro ? 'selected' : ''}>${esc(mesPorExtenso(m))}</option>`).join('') + `<option value="periodo" ${filtro === 'periodo' ? 'selected' : ''}>Todo o período</option>`;
      const barra = `<div class="toolbar fin-toolbar">
          <label class="field-label">Mês<select data-fin-filter>${opcoesDoMes}</select></label>
          <label class="field-label">Período<select data-fin-months>${[3, 6, 12].map(n => `<option value="${n}" ${n === meses ? 'selected' : ''}>Últimos ${n} meses</option>`).join('')}</select></label>
          <p class="fin-rate">Custo da hora técnica: <b>${custoZero ? 'não definido' : reais(fin.custoHoraCentavos)}</b> <button class="inline-link" type="button" data-fin-rate>${custoZero ? 'Definir' : 'Alterar'}</button></p>
        </div>${custoZero ? '<p class="field-hint fin-hint">Defina o custo da hora técnica para a margem descontar as horas trabalhadas.</p>' : ''}`;
      const num = v => `<td class="fin-num">${v}</td>`;
      const corpo = linhas.map(l => `<tr${l.c.ativo ? '' : ' class="is-muted"'}><td><b>${esc(l.c.nome)}</b></td>${num(reais(l.previsto))}${num(reais(l.recebido))}${num(l.aberto ? `<span class="fin-open">${reais(l.aberto)}</span>` : reais(0))}${num(reais(l.despesas))}${num(horas(l.minutos))}${num(`<span class="${l.margem < 0 ? 'fin-negative' : ''}">${reais(l.margem)}</span>`)}</tr>`).join('');
      const vazio = '<tr><td colspan="7"><div class="empty-state"><b>Nenhum cliente cadastrado</b>Cadastre clientes e contratos na aba Clientes. As cobranças do mês saem do valor mensal de cada contrato.</div></td></tr>';
      const rodape = linhas.length ? `<tfoot>${gerais ? `<tr><td>Despesas sem cliente</td>${num('')}${num('')}${num('')}${num(reais(gerais))}${num('')}${num(`<span class="fin-negative">${reais(-gerais)}</span>`)}</tr>` : ''}<tr><th scope="row">Total</th>${num(`<b>${reais(previsto)}</b>`)}${num(`<b>${reais(total('recebido'))}</b>`)}${num(`<b>${reais(total('aberto'))}</b>`)}${num(`<b>${reais(total('despesas') + gerais)}</b>`)}${num(`<b>${horas(total('minutos'))}</b>`)}${num(`<b class="${margemTotal < 0 ? 'fin-negative' : ''}">${reais(margemTotal)}</b>`)}</tr></tfoot>` : '';
      const tabela = `<section class="card fin-card"><div class="card-heading card-heading-bar"><h2>Por cliente · ${esc(rotuloDoFiltro())}</h2></div><div class="table-wrap"><table class="client-table fin-table" data-fin-clients><caption class="visually-hidden">Financeiro por cliente em ${esc(rotuloDoFiltro())}</caption>
          <thead><tr><th scope="col">CLIENTE</th><th scope="col" class="fin-num">PREVISTO</th><th scope="col" class="fin-num">RECEBIDO</th><th scope="col" class="fin-num">EM ABERTO</th><th scope="col" class="fin-num">DESPESAS</th><th scope="col" class="fin-num">HORAS</th><th scope="col" class="fin-num">MARGEM</th></tr></thead>
          <tbody>${corpo || vazio}</tbody>${rodape}</table></div></section>`;
      const contratos = g.contratos;
      const cobrancas = fin.cobrancas.filter(c => noFiltro(c.mes)).sort((a, b) => b.mes.localeCompare(a.mes) || nomeDoCliente(a.clienteId).localeCompare(nomeDoCliente(b.clienteId), 'pt-BR'));
      const linhasDeCobranca = cobrancas.map(c => {
        const k = contratos.find(x => x.id === c.contratoId);
        const origem = c.origem === 'MANUAL' ? 'Cobrança avulsa' : (k ? esc(k.titulo) : 'Contrato excluído');
        return `<tr data-fin-receivable="${esc(c.id)}"><td><b>${esc(nomeDoCliente(c.clienteId))}</b><small>${origem}${c.ajustada ? ' · valor ajustado' : ''}${c.observacoes ? ` · ${esc(c.observacoes)}` : ''}</small></td><td>${rotuloDoMes(c.mes)}</td>${num(reais(c.previstoCentavos))}${num(reais(c.recebidoCentavos))}<td>${pill(c)}</td>
          <td><button class="inline-link" type="button" data-fin-receive-one="${esc(c.id)}">${c.situacao === 'RECEBIDA' ? 'Editar' : 'Registrar recebimento'}</button></td></tr>`;
      }).join('');
      const secaoCobrancas = `<section class="card fin-card"><div class="card-heading card-heading-bar"><h2>Cobranças · ${esc(rotuloDoFiltro())}</h2></div><div class="table-wrap"><table class="client-table fin-table" data-fin-receivables><caption class="visually-hidden">Cobranças em ${esc(rotuloDoFiltro())}</caption>
          <thead><tr><th scope="col">CLIENTE</th><th scope="col">MÊS</th><th scope="col" class="fin-num">PREVISTO</th><th scope="col" class="fin-num">RECEBIDO</th><th scope="col">SITUAÇÃO</th><th scope="col"><span class="visually-hidden">Ação</span></th></tr></thead>
          <tbody>${linhasDeCobranca || '<tr><td colspan="6"><div class="empty-state"><b>Nenhuma cobrança</b>Contratos ativos com valor mensal geram a cobrança de cada mês. Para um serviço fora do contrato, use Cobrança avulsa.</div></td></tr>'}</tbody></table></div></section>`;
      const nomeDaCategoria = v => CATEGORIAS.find(c => c[0] === v)?.[1] || v;
      const despesas = fin.despesas.filter(d => noFiltro(d.data.slice(0, 7)));
      const linhasDeDespesa = despesas.map(d => `<tr data-fin-expense-row="${esc(d.id)}"><td>${dataBr(d.data)}</td><td><b>${esc(d.clienteId ? nomeDoCliente(d.clienteId) : 'Despesa geral')}</b>${d.descricao ? `<small>${esc(d.descricao)}</small>` : ''}</td><td>${esc(nomeDaCategoria(d.categoria))}</td>${num(reais(d.valorCentavos))}<td><button class="inline-link" type="button" data-fin-expense-edit="${esc(d.id)}">Editar</button></td></tr>`).join('');
      const secaoDespesas = `<section class="card fin-card"><div class="card-heading card-heading-bar"><h2>Despesas · ${esc(rotuloDoFiltro())}</h2></div><div class="table-wrap"><table class="client-table fin-table" data-fin-expenses><caption class="visually-hidden">Despesas em ${esc(rotuloDoFiltro())}</caption>
          <thead><tr><th scope="col">DATA</th><th scope="col">CLIENTE</th><th scope="col">CATEGORIA</th><th scope="col" class="fin-num">VALOR</th><th scope="col"><span class="visually-hidden">Ação</span></th></tr></thead>
          <tbody>${linhasDeDespesa || '<tr><td colspan="5"><div class="empty-state"><b>Nenhuma despesa</b>Lance deslocamento, análises de laboratório, material e serviços de terceiros por cliente, ou como despesa geral.</div></td></tr>'}</tbody></table></div></section>`;
      return `${barra}${resumo}${tabela}${secaoCobrancas}${secaoDespesas}
        <p class="field-hint client-foot">Previsto é o valor mensal de cada contrato ativo no mês (o mês inteiro, mesmo quando o contrato começa ou termina no meio dele) mais as cobranças avulsas. Horas somam visitas encerradas e horas lançadas. Margem é o previsto menos horas × custo da hora técnica menos as despesas do cliente; despesas sem cliente entram só no total.${demo() ? ' Na prévia os números são de exemplo.' : ''}</p>`;
    }

    // ── Diálogos ───────────────────────────────────────────────────────────

    function abrir(titulo, corpo, aoSalvar, { extras = '', rotulo = 'Salvar' } = {}) {
      if (dialog.open) dialog.close();
      dialog.classList.add('client-dialog'); dialog.addEventListener('close', () => dialog.classList.remove('client-dialog'), { once: true });
      dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${esc(titulo)}</h2><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Fechar">×</button></div>
        <form class="dialog-form" data-fin-form novalidate>${corpo}<p class="field-error" role="alert" tabindex="-1" data-fin-error hidden></p>
        <div class="dialog-actions">${extras}<button type="button" class="button button-secondary" data-action="close-dialog">Cancelar</button><button type="submit" class="button button-primary">${esc(rotulo)}</button></div></form>`;
      const form = dialog.querySelector('[data-fin-form]');
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const erro = dialog.querySelector('[data-fin-error]'), botao = form.querySelector('[type=submit]');
        erro.hidden = true; botao.disabled = true;
        try { if (await aoSalvar(new FormData(form), form) !== false) dialog.close(); }
        catch (error) { erro.textContent = error.message || 'Não foi possível salvar.'; erro.hidden = false; erro.focus(); }
        finally { botao.disabled = false; }
      });
      dialog.showModal();
      form.querySelector('input,select,textarea')?.focus();
      return form;
    }
    const falharNoDialogo = mensagem => { const e = dialog.querySelector('[data-fin-error]'); if (e) { e.textContent = mensagem; e.hidden = false; e.focus(); } else toast(mensagem, 'error'); };
    const campo = (rotulo, nome, valor = '', extra = '') => `<label class="field-label">${esc(rotulo)}<input name="${nome}" value="${esc(valor)}" ${extra}></label>`;
    const centavosDoCampo = (f, nome, rotulo, { obrigatorio = false } = {}) => {
      const v = paraCentavos(f.get(nome));
      if (!Number.isFinite(v)) throw new Error(`Revise ${rotulo}: use números, com vírgula nos centavos (ex.: 1.250,00).`);
      if (obrigatorio && v < 1) throw new Error(`Informe ${rotulo}.`);
      return v;
    };
    const amanha = () => new Date(Date.parse(hojeIso() + 'T12:00:00Z') + 86_400_000).toISOString().slice(0, 10);

    async function depoisDeGravar(mensagem) { if (!demo()) await carregar(true); else await carregar(); toast(mensagem); onChanged(); }

    // Grava na prévia (estado local) ou no servidor, com a versão que a tela leu.
    async function gravar(tipo, id, versao, dados) {
      if (!demo()) return api.saveManagement(tipo, id, versao, dados);
      const lista = tipo === 'cobrancas' ? estadoDemo.cobrancas : estadoDemo.despesas;
      const atual = lista.find(x => x.id === id) || fin.cobrancas.find(x => x.id === id) || {};
      const novo = { ...atual, ...dados, id, versao: versao + 1 };
      if (tipo === 'cobrancas') {
        novo.clienteId ||= atual.clienteId; novo.origem = atual.origem || (dados.contratoId ? 'CONTRATO' : 'MANUAL');
        if ('previstoCentavos' in dados && novo.origem === 'CONTRATO') novo.ajustada = dados.previstoCentavos !== gestao().contratos.find(k => k.id === novo.contratoId)?.valorMensalCentavos;
        novo.previstoCentavos ??= 0; novo.recebidoCentavos ??= 0; if (!novo.recebidoCentavos) novo.recebidoEm = null; delete novo.situacao;
      } else novo.clienteId ??= null;
      const i = lista.findIndex(x => x.id === id); if (i >= 0) lista[i] = novo; else lista.push(novo);
      return novo;
    }
    async function excluir(tipo, registro) {
      if (demo()) { const lista = tipo === 'cobranca' ? estadoDemo.cobrancas : estadoDemo.despesas; lista.splice(lista.findIndex(x => x.id === registro.id), 1); return; }
      await api.deleteFinance(tipo, registro.id, registro.versao);
    }

    function formRecebimento(id) {
      const ordem = (a, b) => b.mes.localeCompare(a.mes) || nomeDoCliente(a.clienteId).localeCompare(nomeDoCliente(b.clienteId), 'pt-BR');
      const opcoes = fin.cobrancas.filter(c => c.id === id || c.situacao !== 'RECEBIDA').sort(ordem);
      if (!opcoes.length) { toast('Nenhuma cobrança em aberto no período. Para um serviço fora do contrato, use Cobrança avulsa.'); return; }
      const escolhida = opcoes.find(c => c.id === id) || opcoes.find(c => noFiltro(c.mes)) || opcoes[0];
      const rotulo = c => `${nomeDoCliente(c.clienteId)} · ${rotuloDoMes(c.mes)} · ${reais(c.previstoCentavos)}${c.situacao === 'PARCIAL' ? ` (falta ${reais(c.previstoCentavos - c.recebidoCentavos)})` : ''}`;
      const form = abrir('Registrar recebimento', `
        <label class="field-label">Cobrança<select name="cobranca" data-fin-receivable-select>${opcoes.map(c => `<option value="${esc(c.id)}" ${c.id === escolhida.id ? 'selected' : ''}>${esc(rotulo(c))}</option>`).join('')}</select></label>
        <div class="grid-three">${campo('Valor previsto (R$)', 'previsto', '', 'inputmode="decimal" required')}${campo('Valor recebido (R$)', 'recebido', '', 'inputmode="decimal" required')}${campo('Data do recebimento', 'recebidoEm', hojeIso(), 'type="date" required')}</div>
        <p class="field-hint">Recebido menor que o previsto fica como recebido em parte; volte aqui quando chegar o restante e informe o total. Mudar o valor previsto vale só para este mês (reajuste, desconto, multa).</p>
        <label class="field-label">Observações (opcional)<textarea name="observacoes" maxlength="300" rows="2"></textarea></label>`,
      async f => {
        const c = opcoes.find(x => x.id === f.get('cobranca'));
        const previsto = centavosDoCampo(f, 'previsto', 'o valor previsto');
        const recebido = centavosDoCampo(f, 'recebido', 'o valor recebido', { obrigatorio: true });
        if (recebido > previsto) throw new Error('O valor recebido passa do previsto. Ajuste o valor previsto (reajuste, multa) antes.');
        const recebidoEm = String(f.get('recebidoEm') || '');
        if (!recebidoEm || recebidoEm > amanha()) throw new Error('Informe a data do recebimento, até hoje.');
        const dados = { mes: c.mes, recebidoCentavos: recebido, recebidoEm, observacoes: String(f.get('observacoes') || '').trim() };
        if (c.contratoId) dados.contratoId = c.contratoId; else dados.clienteId = c.clienteId;
        if (previsto !== c.previstoCentavos) dados.previstoCentavos = previsto;
        await gravar('cobrancas', c.id, c.versao, dados);
        await depoisDeGravar(recebido < previsto ? `Recebimento parcial registrado: faltam ${reais(previsto - recebido)}.` : 'Recebimento registrado.');
      }, { extras: '<button type="button" class="button button-danger client-delete" data-fin-undo hidden>Desfazer registro</button>' });
      const select = form.querySelector('[data-fin-receivable-select]'), desfazer = dialog.querySelector('[data-fin-undo]');
      const preencher = () => {
        const c = opcoes.find(x => x.id === select.value);
        form.elements.previsto.value = emReais(c.previstoCentavos);
        form.elements.recebido.value = emReais(c.situacao === 'PREVISTA' ? c.previstoCentavos : c.recebidoCentavos);
        form.elements.recebidoEm.value = c.recebidoEm || hojeIso();
        form.elements.observacoes.value = c.observacoes || '';
        desfazer.hidden = !(c.versao > 0);
        desfazer.textContent = c.origem === 'MANUAL' ? 'Excluir cobrança avulsa' : 'Desfazer registro';
      };
      select.addEventListener('change', preencher); preencher();
      desfazer.addEventListener('click', async () => {
        const c = opcoes.find(x => x.id === select.value);
        const pergunta = c.origem === 'MANUAL' ? `Excluir a cobrança avulsa de ${nomeDoCliente(c.clienteId)} (${rotuloDoMes(c.mes)})?` : `Desfazer o recebimento e o ajuste de ${nomeDoCliente(c.clienteId)} (${rotuloDoMes(c.mes)})? A cobrança volta ao valor do contrato, como prevista.`;
        if (!window.confirm(pergunta)) return;
        try { await excluir('cobranca', c); dialog.close(); await depoisDeGravar(c.origem === 'MANUAL' ? 'Cobrança avulsa excluída.' : 'Registro desfeito.'); }
        catch (error) { falharNoDialogo(error.message || 'Não foi possível desfazer.'); }
      });
    }

    function formAvulsa() {
      const g = gestao(), mes = filtro === 'periodo' ? hojeIso().slice(0, 7) : filtro;
      abrir('Cobrança avulsa', `
        <label class="field-label">Cliente<select name="clienteId" required>${g.clientes.filter(c => c.ativo).map(c => `<option value="${esc(c.id)}">${esc(c.nome)}</option>`).join('')}</select></label>
        <div class="grid-two">${campo('Mês', 'mes', mes, 'type="month" required')}${campo('Valor (R$)', 'valor', '', 'inputmode="decimal" required placeholder="Ex.: 800,00"')}</div>
        <label class="field-label">Descrição<textarea name="observacoes" maxlength="300" rows="2" placeholder="Ex.: treinamento extra da equipe"></textarea></label>
        <p class="field-hint">Para serviços fora do contrato mensal. As cobranças dos contratos já aparecem sozinhas em cada mês.</p>`,
      async f => {
        const valor = centavosDoCampo(f, 'valor', 'o valor', { obrigatorio: true });
        const mesEscolhido = String(f.get('mes') || '');
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mesEscolhido)) throw new Error('Escolha o mês da cobrança.');
        await gravar('cobrancas', uuid(), 0, { clienteId: String(f.get('clienteId')), mes: mesEscolhido, previstoCentavos: valor, observacoes: String(f.get('observacoes') || '').trim() });
        await depoisDeGravar(`Cobrança avulsa de ${reais(valor)} lançada.`);
      });
    }

    function formDespesa(id) {
      const g = gestao(), d = (id && fin.despesas.find(x => x.id === id)) || null;
      const atual = d || { id: uuid(), versao: 0, clienteId: null, data: hojeIso(), categoria: 'DESLOCAMENTO', valorCentavos: 0, descricao: '' };
      const clientes = g.clientes.filter(c => c.ativo || c.id === atual.clienteId);
      abrir(d ? 'Editar despesa' : 'Lançar despesa', `
        <label class="field-label">Cliente<select name="clienteId"><option value="">Despesa geral (sem cliente)</option>${clientes.map(c => `<option value="${esc(c.id)}" ${c.id === atual.clienteId ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></label>
        <div class="grid-three">${campo('Data', 'data', atual.data, 'type="date" required')}<label class="field-label">Categoria<select name="categoria">${CATEGORIAS.map(([v, r]) => `<option value="${v}" ${v === atual.categoria ? 'selected' : ''}>${r}</option>`).join('')}</select></label>${campo('Valor (R$)', 'valor', d ? emReais(d.valorCentavos) : '', 'inputmode="decimal" required placeholder="Ex.: 180,00"')}</div>
        ${campo('Descrição', 'descricao', atual.descricao, 'maxlength="300" placeholder="Ex.: análise de água da unidade Centro"')}
        <p class="field-hint">Despesa com cliente entra na margem dele. Despesa geral (aluguel, impostos, contador) entra só no total.</p>`,
      async f => {
        const valor = centavosDoCampo(f, 'valor', 'o valor', { obrigatorio: true });
        const data = String(f.get('data') || '');
        if (!data || data > amanha()) throw new Error('Informe a data da despesa, até hoje.');
        await gravar('despesas', atual.id, atual.versao, { clienteId: String(f.get('clienteId') || '') || null, data, categoria: String(f.get('categoria')), valorCentavos: valor, descricao: String(f.get('descricao') || '').trim() });
        await depoisDeGravar(d ? 'Despesa atualizada.' : `Despesa de ${reais(valor)} lançada.`);
      }, { extras: d ? '<button type="button" class="button button-danger client-delete" data-fin-expense-delete>Excluir despesa</button>' : '' });
      dialog.querySelector('[data-fin-expense-delete]')?.addEventListener('click', async () => {
        if (!window.confirm(`Excluir a despesa de ${reais(d.valorCentavos)} de ${dataBr(d.data)}?`)) return;
        try { await excluir('despesa', d); dialog.close(); await depoisDeGravar('Despesa excluída.'); }
        catch (error) { falharNoDialogo(error.message || 'Não foi possível excluir.'); }
      });
    }

    function formCustoDaHora() {
      abrir('Custo da hora técnica', `
        ${campo('Custo da hora técnica (R$)', 'custo', fin.custoHoraCentavos ? emReais(fin.custoHoraCentavos) : '', 'inputmode="decimal" required placeholder="Ex.: 85,00"')}
        <p class="field-hint">Quanto custa, em média, uma hora de trabalho da equipe técnica: remuneração, encargos e o que mais a consultoria considerar. Serve só para calcular a margem; não aparece para os clientes.</p>`,
      async f => {
        const custo = centavosDoCampo(f, 'custo', 'o custo da hora');
        if (custo > 100000000) throw new Error('Revise o custo da hora.');
        if (demo()) { estadoDemo.custoHoraCentavos = custo; estadoDemo.versao += 1; }
        else await api.saveFinanceSettings(fin.ajustesVersao, { custoHoraCentavos: custo });
        await depoisDeGravar(custo ? `Custo da hora técnica: ${reais(custo)}.` : 'Custo da hora técnica removido.');
      });
    }

    // Proposta ou contrato em PDF a partir do cliente e do contrato, com o
    // cabeçalho da consultoria (Configurações). O texto é um modelo editável.
    function abrirDocumento(clienteId) {
      const g = gestao(), cliente = g?.clientes.find(c => c.id === clienteId);
      if (!cliente) return;
      const hoje = hojeIso();
      const contratos = g.contratos.filter(k => k.clienteId === cliente.id)
        .sort((a, b) => Number(b.ativo && b.inicio <= hoje && (!b.fim || b.fim >= hoje)) - Number(a.ativo && a.inicio <= hoje && (!a.fim || a.fim >= hoje)) || b.inicio.localeCompare(a.inicio));
      const unidades = cliente.unidades.map(nomeDaUnidade).join(', ');
      const consultoriaPadrao = organizacao();
      const dados = tipo => ({ cliente, contrato: contratos.find(k => k.id === form?.elements.contrato?.value) || contratos[0] || null, unidades, consultoria: consultoriaPadrao, tipo });
      let form = null, editado = false;
      form = abrir('Proposta ou contrato em PDF', `
        <fieldset class="client-units fin-doc-kind"><legend>Documento</legend>
          <label class="client-unit"><input type="radio" name="tipo" value="proposta" checked> Proposta de assessoria</label>
          <label class="client-unit"><input type="radio" name="tipo" value="contrato"> Contrato de prestação de serviços</label></fieldset>
        ${contratos.length ? `<label class="field-label">Contrato com os valores<select name="contrato">${contratos.map(k => `<option value="${esc(k.id)}">${esc(k.titulo)} · ${reais(k.valorMensalCentavos)}/mês · desde ${dataBr(k.inicio)}</option>`).join('')}</select></label>`
          : '<p class="callout">Este cliente ainda não tem contrato cadastrado. Valor, visitas e vigência saem entre colchetes para você completar.</p>'}
        <div class="callout fin-doc-notice" role="note"><b>Modelo para revisão.</b> Confira o texto com a sua assessoria jurídica antes de enviar ou assinar. O Bopra não oferece orientação jurídica.</div>
        <label class="field-label">Texto do documento<textarea name="texto" rows="14" maxlength="12000" data-fin-doc-text aria-describedby="fin-doc-dica"></textarea></label>
        <p class="field-hint" id="fin-doc-dica">Cada parágrafo, separado por uma linha em branco, vira um parágrafo do PDF. Complete os trechos entre colchetes, como [dia de vencimento]. O cabeçalho usa o nome e o logo da consultoria em Configurações.</p>`,
      async f => {
        if (!window.BopraRelatorios) throw new Error('Gerador de PDF indisponível. Recarregue a página.');
        const tipo = String(f.get('tipo')), texto = String(f.get('texto') || '').trim();
        if (texto.length < 20) throw new Error('Escreva o texto do documento.');
        const extra = await paraRelatorio().catch(() => ({}));
        const consultoria = extra?.identidade?.nomeDeExibicao || consultoriaPadrao;
        const doc = { ...documento(tipo, { ...dados(tipo), consultoria, registro: extra?.identidade?.registro || '', texto }), ...extra };
        const nome = `${tipo === 'contrato' ? 'contrato' : 'proposta'}-${slug(cliente.nome)}.pdf`;
        await window.BopraRelatorios.baixarPdf(doc, nome);
        toast(`PDF pronto: ${nome}`);
        return false;
      }, { rotulo: 'Baixar PDF', extras: '<button type="button" class="button button-secondary client-delete" data-fin-doc-reset>Restaurar modelo</button>' });
      const area = form.querySelector('[data-fin-doc-text]');
      const tipoAtual = () => form.querySelector('input[name="tipo"]:checked').value;
      const preencher = () => { area.value = modelo(tipoAtual(), dados(tipoAtual())); editado = false; };
      area.addEventListener('input', () => { editado = true; });
      form.querySelectorAll('input[name="tipo"], select[name="contrato"]').forEach(el => el.addEventListener('change', () => {
        if (editado && !window.confirm('Trocar o modelo substitui o texto que você editou. Continuar?')) return;
        preencher();
      }));
      dialog.querySelector('[data-fin-doc-reset]').addEventListener('click', () => { if (!editado || window.confirm('Voltar ao texto do modelo e descartar suas edições?')) preencher(); });
      preencher();
    }

    function bind(root) {
      root.querySelector('[data-fin-retry]')?.addEventListener('click', () => { falha = ''; fin = null; onChanged(); });
      root.querySelector('[data-fin-filter]')?.addEventListener('change', e => { filtro = e.target.value; onChanged(); });
      root.querySelector('[data-fin-months]')?.addEventListener('change', e => { meses = Number(e.target.value) || 6; fin = null; if (!demo()) void carregar(true); onChanged(); });
      root.querySelector('[data-fin-rate]')?.addEventListener('click', () => fin && formCustoDaHora());
      root.querySelector('[data-fin-receive]')?.addEventListener('click', () => fin && formRecebimento(null));
      root.querySelector('[data-fin-extra]')?.addEventListener('click', () => fin && formAvulsa());
      root.querySelector('[data-fin-expense]')?.addEventListener('click', () => fin && formDespesa(null));
      root.querySelectorAll('[data-fin-receive-one]').forEach(b => b.addEventListener('click', () => formRecebimento(b.dataset.finReceiveOne)));
      root.querySelectorAll('[data-fin-expense-edit]').forEach(b => b.addEventListener('click', () => formDespesa(b.dataset.finExpenseEdit)));
    }

    return { acoes, render, bind, abrirDocumento, recarregar: () => carregar(true) };
  }

  Object.defineProperty(window, 'BopraFinanceiro', {
    value: Object.freeze({ create, regras: Object.freeze({ custoDasHoras, margem, situacao, paraCentavos, contratoValeNoMes, mesesAte, calcular, modelo, documento }) }),
    writable: false, configurable: false,
  });
})();
