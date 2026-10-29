// Exportação CSV de todos os registros (docs/plano-ondas-1-4.md, item 4).
// A pessoa escolhe a área (ou "Tudo do período"), a unidade e o período, e
// baixa uma planilha CSV ou um .zip com uma planilha por área e um LEIA-ME.
// Usa só o que o portal já carregou para a conta (o mesmo recorte de perfil e
// unidade das telas); os resfriamentos vêm de GET /v1/portal/resfriamentos,
// com o mesmo recorte do snapshot. Área própria, como avisos.js: o portal só
// chama renderCard() e open().
//
// As regras do arquivo repetem core/.../relatorio/ExportacaoCsv.kt; os casos de
// core/src/test/resources/exportacao-csv-casos.json conferem os dois lados.
(() => {
  'use strict';
  const FUSO = 'America/Sao_Paulo';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---- Regras do arquivo (iguais a PlanilhaCsv no núcleo) ----
  const NUMERO = /^-?\d+(?:[.,]\d+)?$/;
  const FORMULA = /^[\s ]*[=+@-]/;
  const CONTROLE_INICIAL = /^[\t\r]/;
  // Mesma proteção do downloadCsv do portal, mais tabulação e retorno de carro no início.
  function celula(valor) {
    let texto = valor == null ? '' : String(valor);
    if (!NUMERO.test(texto) && (FORMULA.test(texto) || CONTROLE_INICIAL.test(texto))) texto = `'${texto}`;
    return `"${texto.replace(/"/g, '""')}"`;
  }
  const linha = celulas => celulas.map(celula).join(';');
  const arquivoCsv = (cabecalho, linhas) => `﻿${[cabecalho, ...linhas].map(l => `${linha(l)}\r\n`).join('')}`;
  function numero(valor, casas = 1) {
    if (valor == null || valor === '' || !Number.isFinite(Number(valor))) return '';
    const texto = Number(valor).toFixed(casas).replace('.', ',');
    return /^-0(,0+)?$/.test(texto) ? texto.slice(1) : texto;
  }
  const partesSp = new Intl.DateTimeFormat('en-GB', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  function partes(ms) {
    const data = new Date(Number(ms));
    if (ms == null || ms === '' || !Number.isFinite(data.getTime())) return null;
    return Object.fromEntries(partesSp.formatToParts(data).map(p => [p.type, p.value]));
  }
  function dataHoraDeMillis(ms) { const p = partes(ms); return p ? `${p.day}/${p.month}/${p.year} ${p.hour === '24' ? '00' : p.hour}:${p.minute}` : ''; }
  function isoDeMillis(ms) { const p = partes(ms); return p ? `${p.year}-${p.month}-${p.day}` : ''; }
  function dataDeIso(iso) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; }
  function dataHoraDeTexto(iso, hora) { const dia = dataDeIso(iso); return dia && /^\d{2}:\d{2}$/.test(String(hora || '')) ? `${dia} ${hora}` : dia; }
  const simOuNao = v => (v ? 'Sim' : 'Não');

  // ---- Áreas, na mesma ordem e com as mesmas colunas do núcleo (AreaDaExportacao) ----
  const COLUNAS = {
    temperaturas: ['Registro', 'Unidade', 'Id da unidade', 'Equipamento', 'Id do equipamento', 'Data e hora', 'Leitura (°C)', 'Mínimo (°C)', 'Máximo (°C)', 'Resultado', 'Responsável pela leitura', 'Ação corretiva', 'Responsável pela ação', 'Ação registrada em'],
    resfriamentos: ['Registro', 'Unidade', 'Id da unidade', 'Produto', 'Lote', 'Id do lote', 'Início', 'Temperatura inicial (°C)', 'Temperatura alvo (°C)', 'Limite (h)', 'Última temperatura (°C)', 'Concluído em', 'Situação', 'Responsável', 'Leituras'],
    lotes: ['Registro', 'Código do lote', 'Unidade', 'Id da unidade', 'Produto', 'Preparo', 'Validade', 'Quantidade', 'Responsável', 'Situação', 'Baixa em', 'Motivo da baixa', 'Conta como perda', 'Quantidade baixada', 'Medida', 'Responsável pela baixa', 'Observação da baixa'],
    visitas: ['Registro', 'Unidade', 'Id da unidade', 'Modelo', 'Iniciada em', 'Responsável', 'Situação', 'Nota (%)', 'Itens respondidos', 'Não conformes'],
    naoConformidades: ['Registro', 'Unidade', 'Id da unidade', 'Descrição', 'Seção', 'Gravidade', 'Aberta em', 'Responsável', 'Prazo', 'Situação', 'Ação corretiva', 'Execução', 'Execução registrada em', 'Resultado da eficácia', 'Verificação', 'Verificação registrada em', 'Por quê (causa raiz)', 'Onde', 'Como', 'Custo estimado (R$)', 'Visita de origem'],
    documentos: ['Registro', 'Unidade', 'Id da unidade', 'Título', 'Tipo', 'Versão', 'Emitido em', 'Vence em', 'Situação', 'Substitui o registro', 'Arquivo PDF'],
    agenda: ['Registro', 'Unidade', 'Id da unidade', 'Data e hora', 'Duração (min)', 'Tipo', 'Compromisso', 'Profissional', 'Situação'],
  };
  const COLUNA_DE_CUSTO = 'Custo registrado (R$)';
  const COLUNAS_DA_ACAO = ['Ação corretiva', 'Execução', 'Execução registrada em', 'Resultado da eficácia', 'Verificação', 'Verificação registrada em', 'Por quê (causa raiz)', 'Onde', 'Como', 'Custo estimado (R$)'];
  // Custo estimado da ação (G17): campo financeiro, some para quem não vê custo.
  const COLUNA_CUSTO_DA_ACAO = 'Custo estimado (R$)';
  // [chave, arquivo no .zip, nome na tela, tela do portal que dá acesso, segue o período?]
  const AREAS = [
    ['temperaturas', 'temperaturas.csv', 'Temperaturas', 'temperatures', true],
    ['resfriamentos', 'resfriamentos.csv', 'Resfriamentos', 'temperatures', true],
    ['lotes', 'lotes-e-baixas.csv', 'Lotes e baixas', 'lots', true],
    ['visitas', 'visitas.csv', 'Visitas', 'routines', true],
    ['naoConformidades', 'nao-conformidades.csv', 'Não conformidades e ações corretivas', 'issues', true],
    ['documentos', 'documentos.csv', 'Documentos', 'documents', false],
    ['agenda', 'agenda.csv', 'Agenda', 'agenda', true],
  ];

  // Situação do resfriamento: a mesma regra e os mesmos rótulos de AnaliseDeResfriamento (núcleo).
  function situacaoDoResfriamento(r, agora) {
    const limite = Number(r.startedAt) + Number(r.limitHours) * 3600000;
    if (r.concludedAt) return r.concludedAt <= limite ? 'Concluído no prazo' : 'Concluído fora do prazo';
    return agora > limite ? 'Limite de tempo estourado' : 'Resfriamento ativo';
  }

  // ---- ZIP sem compressão, montado no navegador ----
  const TABELA_CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(bytes) { let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = TABELA_CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
  function zip(arquivos, quando = new Date()) {
    const utf8 = new TextEncoder();
    const hora = (quando.getHours() << 11) | (quando.getMinutes() << 5) | Math.floor(quando.getSeconds() / 2);
    const dia = ((quando.getFullYear() - 1980) << 9) | ((quando.getMonth() + 1) << 5) | quando.getDate();
    const locais = [], centrais = [];
    let deslocamento = 0;
    for (const { nome, bytes } of arquivos) {
      const n = utf8.encode(nome), crc = crc32(bytes);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true); local.setUint16(8, 0, true);
      local.setUint16(10, hora, true); local.setUint16(12, dia, true); local.setUint32(14, crc, true);
      local.setUint32(18, bytes.length, true); local.setUint32(22, bytes.length, true); local.setUint16(26, n.length, true); local.setUint16(28, 0, true);
      const central = new DataView(new ArrayBuffer(46));
      central.setUint32(0, 0x02014b50, true); central.setUint16(4, 20, true); central.setUint16(6, 20, true); central.setUint16(8, 0x0800, true); central.setUint16(10, 0, true);
      central.setUint16(12, hora, true); central.setUint16(14, dia, true); central.setUint32(16, crc, true);
      central.setUint32(20, bytes.length, true); central.setUint32(24, bytes.length, true); central.setUint16(28, n.length, true);
      central.setUint32(42, deslocamento, true);
      locais.push(new Uint8Array(local.buffer), n, bytes);
      centrais.push(new Uint8Array(central.buffer), n);
      deslocamento += 30 + n.length + bytes.length;
    }
    const tamanhoCentral = centrais.reduce((s, b) => s + b.length, 0);
    const fim = new DataView(new ArrayBuffer(22));
    fim.setUint32(0, 0x06054b50, true); fim.setUint16(8, arquivos.length, true); fim.setUint16(10, arquivos.length, true);
    fim.setUint32(12, tamanhoCentral, true); fim.setUint32(16, deslocamento, true);
    return new Blob([...locais, ...centrais, new Uint8Array(fim.buffer)], { type: 'application/zip' });
  }

  // ---- Período ----
  const PERIODOS = [['7', 'Últimos 7 dias'], ['30', 'Últimos 30 dias'], ['90', 'Últimos 90 dias'], ['mes', 'Este mês'], ['mes-passado', 'Mês passado'], ['datas', 'Escolher datas']];
  function somarDias(iso, dias) { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + dias); return d.toISOString().slice(0, 10); }
  function periodo(escolha, de, ate, hoje = isoDeMillis(Date.now())) {
    if (/^\d+$/.test(escolha)) return { de: somarDias(hoje, 1 - Number(escolha)), ate: hoje };
    if (escolha === 'mes') return { de: `${hoje.slice(0, 8)}01`, ate: hoje };
    if (escolha === 'mes-passado') { const ultimo = somarDias(`${hoje.slice(0, 8)}01`, -1); return { de: `${ultimo.slice(0, 8)}01`, ate: ultimo }; }
    return { de: de || '', ate: ate || '' };
  }
  const slug = texto => String(texto || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'unidade';

  // Resfriamentos de exemplo para a prévia comercial (horários relativos a agora).
  function resfriamentosDeExemplo(agora = Date.now()) {
    const h = 3600000;
    return [
      { id: 'demo-resfriamento-1', unitName: 'Cozinha Central', product: 'Arroz cozido', lotCode: 'SF-0925-02', lotId: '', startedAt: agora - 26 * h, initial: 68, target: 10, limitHours: 2, readings: [{ at: agora - 25.5 * h, temperature: 31.4 }, { at: agora - 25 * h, temperature: 9.6 }], concludedAt: agora - 25 * h, person: 'Ana Nogueira' },
      { id: 'demo-resfriamento-2', unitName: 'Restaurante Sabor', product: 'Molho bechamel', lotCode: 'L-0924-07', lotId: '', startedAt: agora - 50 * h, initial: 72, target: 10, limitHours: 2, readings: [{ at: agora - 49 * h, temperature: 24.8 }, { at: agora - 47.5 * h, temperature: 9.8 }], concludedAt: agora - 47.5 * h, person: 'Marina Costa' },
    ];
  }

  function create({ api, dialog, toast, getAccount, getData, getUnits, getActiveUnit, podeVer, pessoa, organizacao }) {
    let resfriamentos = null, carregandoResfriamentos = null, falhaResfriamentos = '', dono = null;
    const demo = () => !getAccount();
    // Só as áreas cujas telas a pessoa já abre; sem o plano de ação, a NC sai sem as colunas da ação.
    const areasVisiveis = () => AREAS.filter(([, , , tela]) => podeVer(tela))
      .map(area => (area[0] === 'naoConformidades' && !podeVer('actions') ? [area[0], area[1], 'Não conformidades', area[3], area[4]] : area));
    const veAcoes = () => podeVer('actions');
    const veCusto = () => getAccount()?.canSeeCosts === true;

    function reiniciarSeTrocouConta() {
      const atual = getAccount()?.id || 'demo';
      if (dono === atual) return;
      dono = atual; resfriamentos = null; carregandoResfriamentos = null; falhaResfriamentos = '';
    }
    function carregarResfriamentos() {
      reiniciarSeTrocouConta();
      if (demo()) { resfriamentos = resfriamentosDeExemplo(); return Promise.resolve(resfriamentos); }
      if (resfriamentos) return Promise.resolve(resfriamentos);
      if (carregandoResfriamentos) return carregandoResfriamentos;
      const pedido = dono;
      carregandoResfriamentos = Promise.resolve().then(() => api.loadCoolings())
        .then(lista => { if (pedido === dono) { resfriamentos = Array.isArray(lista) ? lista : []; falhaResfriamentos = ''; } return resfriamentos; })
        .catch(erro => { if (pedido === dono) falhaResfriamentos = erro?.message || 'Não foi possível buscar os resfriamentos.'; throw erro; })
        .finally(() => { if (pedido === dono) carregandoResfriamentos = null; });
      return carregandoResfriamentos;
    }

    // Unidades que a pessoa já vê no portal (a conta traz só as autorizadas).
    function unidades() { return (getUnits() || []).map(u => ({ id: String(u.id), nome: u.name })); }
    function idDaUnidade(item) {
      if (!demo()) return String(item._unitId || item.unitId || '');
      return unidades().find(u => u.nome === (item.unit || item.unitName))?.id || '';
    }

    // ---- Linhas por área: cada uma devolve {quando (ISO do período), ordem, celulas} ----
    function linhasDe(chave, agora) {
      const data = getData(), conta = !demo(), hoje = isoDeMillis(agora), ontem = somarDias(hoje, -1);
      const nomeDaUnidade = item => item.unit || item.unitName || '';
      if (chave === 'temperaturas') {
        return (data.temperatures || []).map((t, i) => {
          let dia = t.date, hora = t.time;
          if (!conta) { const m = /(\d{2}:\d{2})/.exec(String(t.time || '')); hora = m ? m[1] : ''; dia = /^ontem/i.test(String(t.time || '')) ? ontem : hoje; }
          const resultado = t.status === 'Acompanhar' ? 'Fora da faixa' : (t.status || 'Sem avaliação');
          return { item: t, quando: dia, ordem: `${dia} ${hora}`, celulas: [t._recordId || `demo-temperatura-${i + 1}`, nomeDaUnidade(t), idDaUnidade(t), t.equipment, t._equipmentId || '', dataHoraDeTexto(dia, hora),
            numero(t.value), numero(t.minimum), numero(t.maximum), resultado, t.person, t.correction || '', t.correctionBy || '', t.correctionAt ? dataHoraDeMillis(t.correctionAt) : ''] };
        });
      }
      if (chave === 'resfriamentos') {
        return (resfriamentos || []).map(r => {
          const leituras = (r.readings || []).filter(l => l && l.at != null && l.temperature != null).sort((a, b) => a.at - b.at);
          const ultima = leituras.length ? leituras[leituras.length - 1].temperature : r.initial;
          const item = { ...r, unit: r.unit || r.unitName, _unitId: r.unitId };
          return { item, quando: isoDeMillis(r.startedAt), ordem: String(r.startedAt).padStart(15, '0'), celulas: [r.id, nomeDaUnidade(item), idDaUnidade(item), r.product, r.lotCode || '', r.lotId || '', dataHoraDeMillis(r.startedAt),
            numero(r.initial), numero(r.target), numero(r.limitHours, 0), numero(ultima), r.concludedAt ? dataHoraDeMillis(r.concludedAt) : '', situacaoDoResfriamento(r, agora), r.person || '',
            leituras.map(l => `${dataHoraDeMillis(l.at)} ${numero(l.temperature)} °C`).join(' | ')] };
        });
      }
      if (chave === 'lotes') {
        const baixas = data.disposals || [];
        const custo = veCusto();
        return (data.lots || []).map(l => {
          const b = conta ? baixas.find(d => d.id && d.id === l._recordId) : baixas.find(d => d.lot === l.id && d.unit === l.unit);
          const datas = [l.prepared, b?.date].filter(Boolean);
          const celulas = [l._recordId || l.id, l.id, nomeDaUnidade(l), idDaUnidade(l), l.product, dataDeIso(l.prepared), dataDeIso(l.expires), numero(l._quantidade, 2), l.owner || l.person || '', l.status || '',
            b ? dataDeIso(b.date) : '', b?.reason || '', b ? simOuNao(b.isLoss ?? /descarte|vencid|dano|contamina/i.test(b.reason || '')) : '', b ? numero(b.quantity, 2) : '', b?.measure || '', b?.person || '', b?.notes || ''];
          if (custo) celulas.push(b ? numero(b.cost, 2) : '');
          return { item: l, quando: datas, ordem: l.prepared || '', celulas };
        });
      }
      if (chave === 'visitas') {
        return (data.routines || []).map((v, i) => {
          const dia = conta ? v._date : hoje;
          const respostas = Array.isArray(v.answers) ? v.answers : [];
          const naoConformes = conta ? respostas.filter(a => a.response === 'Não conforme').length : '';
          return { item: v, quando: dia, ordem: `${dia} ${v.time || ''}`, celulas: [v._recordId || `demo-visita-${i + 1}`, nomeDaUnidade(v), idDaUnidade(v), v.name, dataHoraDeTexto(dia, v.time), v.person || '', v.status || '',
            Number.isFinite(v.score) ? numero(v.score, 0) : '', numero(v.done || 0, 0), naoConformes === '' ? '' : numero(naoConformes, 0)] };
        });
      }
      if (chave === 'naoConformidades') {
        const acoes = data.actions || [];
        const comAcao = veAcoes();
        return (data.issues || []).map(nc => {
          const acao = conta ? null : acoes.find(a => a.source === `NC #${nc.id}`);
          const celulas = [nc._recordId || nc.id, nomeDaUnidade(nc), idDaUnidade(nc), nc.title, nc.section || '', nc.severity || '', dataDeIso(nc.date), nc.person || '', dataDeIso(nc.due || acao?.due), nc.status || ''];
          if (comAcao) {
            if (conta) celulas.push(nc._actionText || '', nc._execution || '', nc._executionAt ? dataHoraDeMillis(nc._executionAt) : '', ({ EFICAZ: 'Eficaz', NAO_EFICAZ: 'Não eficaz' })[nc._efficacy] || nc._efficacy || '', nc._verification || '', nc._verificationAt ? dataHoraDeMillis(nc._verificationAt) : '', nc._porQue || '', nc._onde || '', nc._como || '');
            else celulas.push(acao?.title || '', '', '', '', '', '', '', '', '');
            if (veCusto()) celulas.push(conta && Number.isInteger(nc._custoCentavos) ? numero(nc._custoCentavos / 100, 2) : '');
          }
          celulas.push(nc._visitId || '');
          return { item: nc, quando: nc.date, ordem: nc.date || '', celulas };
        });
      }
      if (chave === 'documentos') {
        return (data.documents || []).map((d, i) => ({ item: d, quando: null, ordem: d.name || '', celulas: [d._recordId || `demo-documento-${i + 1}`, nomeDaUnidade(d), idDaUnidade(d), d.name, d.kind || '',
          conta ? numero(d.documentVersion, 0) : String(d.version || '').replace(/^v\.\s*/, ''), dataDeIso(d.issued), dataDeIso(d.review), d.validity || '', d.replaces || '', conta ? (d.hasFile ? d.fileName : 'Sem arquivo') : 'Sem arquivo'] }));
      }
      if (chave === 'agenda') {
        return (data.appointments || []).map(a => ({ item: a, quando: a.date, ordem: `${a.date} ${a.time}`, celulas: [a._recordId || a.id, nomeDaUnidade(a), idDaUnidade(a), dataHoraDeTexto(a.date, a.time),
          a.duration ? numero(a.duration, 0) : '', a.type || '', a.title || '', a.person || '', a.status || (a.date < hoje ? 'Concluído' : 'Programado')] }));
      }
      return [];
    }

    function cabecalhoDe(chave) {
      let colunas = COLUNAS[chave];
      if (chave === 'naoConformidades' && !veAcoes()) colunas = colunas.filter(c => !COLUNAS_DA_ACAO.includes(c));
      if (chave === 'naoConformidades' && !veCusto()) colunas = colunas.filter(c => c !== COLUNA_CUSTO_DA_ACAO);
      if (chave === 'lotes' && veCusto()) colunas = [...colunas, COLUNA_DE_CUSTO];
      return colunas;
    }

    // Filtro de unidade e de período. Na prévia comercial não há período: saem todos os exemplos.
    function selecionar(chave, filtros, agora) {
      const area = AREAS.find(a => a[0] === chave);
      const autorizadas = new Set(unidades().map(u => u.id));
      return linhasDe(chave, agora).filter(({ item, quando }) => {
        // "Todas" quer dizer todas as unidades que a pessoa vê, nunca um registro de fora delas.
        const unidade = idDaUnidade(item);
        if (!autorizadas.has(unidade) || (filtros.unidade !== 'all' && unidade !== filtros.unidade)) return false;
        if (demo() || !area[4]) return true;
        const dias = (Array.isArray(quando) ? quando : [quando]).filter(Boolean);
        return dias.some(dia => dia >= filtros.de && dia <= filtros.ate);
      }).sort((a, b) => String(a.ordem).localeCompare(String(b.ordem)));
    }

    function renderCard() {
      const areas = areasVisiveis();
      if (!areas.length) return '';
      instalarEstilo();
      const nomes =areas.map(a => a[2].toLocaleLowerCase('pt-BR'));
      const lista = nomes.length > 1 ? `${nomes.slice(0, -1).join(', ')} e ${nomes[nomes.length - 1]}` : nomes[0];
      return `<section class="card card-pad export-card" aria-labelledby="export-card-title"><div><h2 id="export-card-title">Exportar todos os registros</h2>
        <p>Planilhas CSV por período e unidade, com ${esc(lista)}. Abrem direto no Excel.${demo() ? ' Na demonstração, os dados são ilustrativos.' : ''}</p></div>
        <button class="button button-primary button-small" type="button" data-action="export-data">Exportar dados</button></section>`;
    }

    function open() {
      reiniciarSeTrocouConta();
      instalarEstilo();
      const areas = areasVisiveis();
      if (!areas.length) { toast('Seu perfil não tem registros para exportar.'); return; }
      const lista = unidades();
      const ativa = demo() ? 'all' : getActiveUnit();
      const unidadeInicial = lista.some(u => u.id === ativa) ? ativa : 'all';
      dialog.innerHTML = `<div class="dialog-head"><div><h2 id="dialog-title">Exportar dados</h2></div><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Fechar">×</button></div>
        <form class="dialog-form export-form" data-export-form novalidate>
          <p class="export-intro">Escolha o que exportar. O arquivo é gerado neste navegador, só com os registros que você já vê no portal.</p>
          ${demo() ? '<p class="callout export-demo"><b>Dados ilustrativos.</b> Na demonstração, o arquivo traz todos os registros de exemplo, sem filtro de período. Não são registros reais.</p>' : ''}
          <label class="field-label">O que exportar<select name="area" data-export-area>
            <option value="tudo">Tudo do período, em um .zip com uma planilha por área</option>
            ${areas.map(([chave, , nome]) => `<option value="${chave}" data-nome="${esc(nome)}">${esc(nome)}</option>`).join('')}
          </select></label>
          <label class="field-label">Unidade<select name="unidade">
            <option value="all"${unidadeInicial === 'all' ? ' selected' : ''}>Todas as unidades autorizadas (${lista.length})</option>
            ${lista.map(u => `<option value="${esc(u.id)}"${u.id === unidadeInicial ? ' selected' : ''}>${esc(u.nome)}</option>`).join('')}
          </select></label>
          ${demo() ? '' : `<label class="field-label">Período<select name="periodo" data-export-periodo>${PERIODOS.map(([v, r]) => `<option value="${v}"${v === '30' ? ' selected' : ''}>${r}</option>`).join('')}</select></label>
          <div class="export-dates" data-export-dates hidden><label class="field-label">De<input type="date" name="de"></label><label class="field-label">Até<input type="date" name="ate"></label></div>`}
          <p class="export-summary" data-export-summary aria-live="polite"></p>
          <p class="dialog-hint">Datas no horário de Brasília. Documentos saem todos, com emissão e validade; as outras áreas trazem os registros do período.</p>
          <p class="login-error" role="alert" data-export-error hidden></p>
          <div class="dialog-actions"><button class="button button-secondary button-small" type="button" data-action="close-dialog">Cancelar</button><button class="button button-primary button-small" type="submit" data-export-submit>Baixar arquivo</button></div>
        </form>`;
      const form = dialog.querySelector('[data-export-form]');
      const erro = form.querySelector('[data-export-error]');
      const resumo = form.querySelector('[data-export-summary]');
      const datas = form.querySelector('[data-export-dates]');

      function filtros() {
        const f = form.elements;
        const escolha = f.periodo?.value || '30';
        const p = demo() ? { de: '', ate: '' } : periodo(escolha, f.de?.value, f.ate?.value);
        return { area: f.area.value, unidade: f.unidade.value, escolha, ...p };
      }
      function chavesDe(area) { return area === 'tudo' ? areas.map(a => a[0]) : [area]; }

      function atualizar() {
        const f = filtros();
        if (datas) datas.hidden = f.escolha !== 'datas';
        const agora = Date.now();
        const contagens = new Map(areas.map(([chave]) => [chave, chave === 'resfriamentos' && !resfriamentos ? null : selecionar(chave, f, agora).length]));
        // O número de registros aparece em cada opção, para a pessoa saber o que vai baixar.
        for (const option of form.elements.area.options) {
          if (option.value === 'tudo') continue;
          const total = contagens.get(option.value);
          option.textContent = `${option.dataset.nome} (${total == null ? (falhaResfriamentos ? 'indisponível agora' : 'carregando…') : total})`;
        }
        const invalido = !demo() && (!f.de || !f.ate || f.de > f.ate);
        const quando = demo() ? 'todos os registros de exemplo' : invalido ? 'escolha as duas datas, com a final igual ou depois da inicial' : `de ${dataDeIso(f.de)} a ${dataDeIso(f.ate)}`;
        const chaves = chavesDe(f.area);
        const conhecidos = chaves.map(c => contagens.get(c)).filter(n => n != null);
        const total = conhecidos.reduce((s, n) => s + n, 0);
        const pendente = chaves.some(c => contagens.get(c) == null);
        const formato = f.area === 'tudo' ? `Um .zip com ${chaves.length} planilhas CSV e um LEIA-ME` : 'Uma planilha CSV';
        resumo.textContent = `${formato}, ${quando}${invalido ? '' : `: ${total} ${total === 1 ? 'registro' : 'registros'}${pendente ? ' até agora' : ''}`}.`;
      }

      form.addEventListener('change', () => { erro.hidden = true; atualizar(); });
      form.addEventListener('input', event => { if (event.target.type === 'date') { erro.hidden = true; atualizar(); } });
      form.addEventListener('submit', async event => {
        event.preventDefault();
        erro.hidden = true;
        const f = filtros();
        if (!demo() && (!f.de || !f.ate || f.de > f.ate)) { mostrarErro('Escolha as duas datas, com a final igual ou depois da inicial.'); return; }
        const botao = form.querySelector('[data-export-submit]');
        botao.disabled = true; botao.textContent = 'Preparando…';
        try {
          const chaves = chavesDe(f.area);
          if (chaves.includes('resfriamentos') && !resfriamentos) {
            try { await carregarResfriamentos(); }
            catch { throw new Error(`Não foi possível buscar os resfriamentos no servidor. Tente de novo${f.area === 'tudo' ? ' ou escolha uma área de cada vez' : ''}.`); }
          }
          const nome = baixar(chaves, f, f.area === 'tudo');
          dialog.close();
          toast(`Arquivo baixado: ${nome}.`);
        } catch (falha) { mostrarErro(falha.message || 'Não foi possível gerar o arquivo.'); }
        finally { botao.disabled = false; botao.textContent = 'Baixar arquivo'; }
      });
      function mostrarErro(texto) { erro.textContent = texto; erro.hidden = false; }

      dialog.showModal();
      atualizar();
      if (areas.some(a => a[0] === 'resfriamentos') && !resfriamentos) carregarResfriamentos().catch(() => {}).finally(() => { if (dialog.open && dialog.contains(form)) atualizar(); });
    }

    // Monta o arquivo sem tocar na página (o teste da API chama direto).
    function montar(chaves, f, pacote, agora = Date.now()) {
      const planilhas = chaves.map(chave => {
        const linhas = selecionar(chave, f, agora);
        return { chave, linhas, texto: arquivoCsv(cabecalhoDe(chave), linhas.map(l => l.celulas)) };
      });
      const total = planilhas.reduce((s, p) => s + p.linhas.length, 0);
      const nomeArea = chave => areasVisiveis().find(a => a[0] === chave)[2];
      if (!total) throw new Error(pacote ? 'Nenhum registro nessa unidade e nesse período.' : `Nenhum registro de ${nomeArea(chaves[0]).toLocaleLowerCase('pt-BR')} nessa unidade e nesse período.`);
      const unidade = f.unidade === 'all' ? null : unidades().find(u => u.id === f.unidade);
      const sufixo = `${unidade ? slug(unidade.nome) : 'todas-as-unidades'}${demo() ? '' : `-${f.de}-a-${f.ate}`}`;
      const prefixo = demo() ? 'bopra-demonstracao' : 'bopra';
      const utf8 = new TextEncoder();
      let blob, nome;
      if (pacote) {
        const leia = leiaMe({ unidade, f, planilhas, agora });
        blob = zip([...planilhas.map(p => ({ nome: AREAS.find(a => a[0] === p.chave)[1], bytes: utf8.encode(p.texto) })), { nome: 'LEIA-ME.txt', bytes: utf8.encode(leia) }]);
        nome = `${prefixo}-registros-${sufixo}.zip`;
      } else {
        blob = new Blob([planilhas[0].texto], { type: 'text/csv;charset=utf-8' });
        nome = `${prefixo}-${AREAS.find(a => a[0] === chaves[0])[1].replace(/\.csv$/, '')}-${sufixo}.csv`;
      }
      return { nome, blob, planilhas };
    }

    function baixar(chaves, f, pacote) {
      const { nome, blob } = montar(chaves, f, pacote);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = nome; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return nome;
    }

    // Mesmo texto do LEIA-ME do app (PacoteDeExportacao.leiaMe, no núcleo).
    function leiaMe({ unidade, f, planilhas, agora }) {
      const fim = '\r\n';
      const linhas = ['Exportação de registros do Bopra'];
      if (demo()) linhas.push('DADOS ILUSTRATIVOS DA DEMONSTRAÇÃO. Não são registros reais.');
      linhas.push('', `Organização: ${organizacao()}`, `Unidade: ${unidade ? unidade.nome : `Todas as unidades autorizadas (${unidades().length})`}`,
        `Período: ${demo() ? 'todos os registros de exemplo' : `${dataDeIso(f.de)} a ${dataDeIso(f.ate)}`}`, `Gerado em: ${dataHoraDeMillis(agora)} por ${pessoa()?.name || 'Bopra'}`, '', 'Arquivos:');
      for (const p of planilhas) { const [, arquivo, titulo] = areasVisiveis().find(a => a[0] === p.chave); linhas.push(`- ${arquivo}: ${titulo}, ${p.linhas.length} ${p.linhas.length === 1 ? 'registro' : 'registros'}`); }
      linhas.push('', 'Como ler:',
        '- Separador ponto e vírgula e codificação UTF-8: abre direto no Excel e no Google Planilhas.',
        '- Datas e horas no horário de Brasília (America/Sao_Paulo), no formato dd/mm/aaaa hh:mm.',
        '- Números com vírgula decimal. Temperaturas em °C.',
        '- A coluna "Registro" é o identificador do registro no Bopra; use-a para achar o registro original.',
        '- Documentos saem todos, com emissão e validade. Os outros arquivos trazem os registros do período.',
        '- Texto que começa com =, +, - ou @ ganha um apóstrofo na frente, para a planilha não executar fórmula.');
      return `﻿${linhas.map(l => l + fim).join('')}`;
    }

    // `montar` e `carregarResfriamentos` ficam expostos para o teste das regras (api/test/exportacao.test.js).
    return { renderCard, open, montar, carregarResfriamentos, areas: () => areasVisiveis().map(a => a[0]) };
  }

  // Estilo da área, instalado uma vez (o portal.css tem versão no index.html).
  function instalarEstilo() {
    if (document.getElementById('bopra-exportacao-estilo')) return;
    const estilo = document.createElement('style');
    estilo.id = 'bopra-exportacao-estilo';
    estilo.textContent = `
      .export-card{margin-top:14px;display:flex;align-items:center;justify-content:space-between;gap:16px}
      .export-card h2{font-size:14px;letter-spacing:-.025em;margin:0 0 4px}
      .export-card p{margin:0;color:var(--sf-tinta2);font-size:12.5px;line-height:1.6;max-width:62ch}
      .export-card .button{flex:none}
      .export-form{display:grid;gap:12px}
      .export-form .field-label select,.export-form .field-label input{width:100%;min-width:0}
      .export-intro{margin:0;color:var(--sf-tinta2);font-size:12.5px;line-height:1.6}
      .export-demo{margin:0}
      .export-dates{display:grid;grid-template-columns:1fr 1fr;gap:10px}
      .export-dates[hidden]{display:none}
      .export-summary{margin:0;padding:10px 12px;border-radius:var(--sf-raio2);background:var(--sf-papel2);color:var(--sf-tinta);font-size:12.5px;font-weight:600;line-height:1.5}
      @media(max-width:680px){.export-card{flex-direction:column;align-items:stretch}.export-card .button{width:100%}}`;
    document.head.append(estilo);
  }

  window.BopraExportacao = {
    create,
    // Regras puras, para o teste que confere o portal com o núcleo.
    regras: { celula, arquivoCsv, numero, dataHoraDeMillis, dataDeIso, isoDeMillis, periodo, situacaoDoResfriamento, zip, crc32, COLUNAS, COLUNAS_DA_ACAO, COLUNA_DE_CUSTO, COLUNA_CUSTO_DA_ACAO, AREAS },
  };
})();
