// Manual de Boas Práticas e POPs (varredura de concorrentes, G3). Área própria,
// fora do portal.js: o portal só registra a área e chama render/bind.
//
// O manual e os 4 POPs obrigatórios da RDC 216/2004 são montados aqui, no
// navegador, a partir do que o portal já carregou (unidade, equipamentos,
// fichas, insumos, documentos) e da lista de fornecedores, sobre os modelos de
// dados/boas-praticas.json — o mesmo arquivo que o núcleo Kotlin empacota para
// o app. `gerar` espelha core/boaspraticas/ManualDeBoasPraticas.kt passo a
// passo; os dois lados são conferidos com os mesmos casos
// (core/src/test/resources/boas-praticas-casos.json, lidos por
// api/test/boas-praticas.test.js e por ManualDeBoasPraticasTest.kt).
//
// A RT completa os campos de texto livre, valida e assina: cada documento vira
// um registro da unidade em Documentos e POPs (tipo MANUAL_BOAS_PRATICAS ou
// POP), com o PDF assinado anexado e o texto dela guardado no próprio registro.
(() => {
  'use strict';
  const ARQUIVO = 'dados/boas-praticas.json?v=20261030-7';

  // ── Gerador (mesmo algoritmo de ManualDeBoasPraticas.kt) ────────────────
  const normalizar = texto => String(texto ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const numero = v => Number.isInteger(v) ? String(v) : v.toFixed(1).replace('.', ',');
  function faixa(minimo, maximo, semFaixa) {
    if (minimo != null && maximo != null) return `${numero(minimo)} a ${numero(maximo)} °C`;
    if (minimo != null) return `mínimo ${numero(minimo)} °C`;
    if (maximo != null) return `máximo ${numero(maximo)} °C`;
    return semFaixa;
  }
  const dataBr = iso => String(iso || '').split('-').reverse().join('/');
  const juntarE = lista => lista.length <= 1 ? lista.join('') : `${lista.slice(0, -1).join(', ')} e ${lista[lista.length - 1]}`;
  const preencher = (texto, valores) => String(texto).replace(/\{([A-Za-z0-9]+)\}/g, (inteiro, nome) => Object.prototype.hasOwnProperty.call(valores, nome) ? valores[nome] : inteiro);
  const limpo = v => String(v ?? '').trim();
  function fnv1a(texto) {
    let h = 0x811c9dc5;
    for (const b of new TextEncoder().encode(texto)) { h ^= b; h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16).padStart(8, '0');
  }
  const cnpjBr = v => { const d = limpo(v).replace(/\D/g, ''); return d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : limpo(v); };
  // Comparação por código de caractere (não por idioma), como o compareTo do Kotlin.
  const comparar = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const ordenarDocs = docs => [...docs].sort((a, b) => (b.versao ?? 1) - (a.versao ?? 1) || comparar(String(b.emitidoEm || ''), String(a.emitidoEm || '')) || comparar(String(a.id), String(b.id)));

  function montar(cat, entrada, dataIso, neutro) {
    const un = entrada.unidade;
    const uf = limpo(un.uf).toUpperCase() || null;
    const municipio = limpo(un.municipio) || null;
    const sp = uf === 'SP';
    const capital = sp && normalizar(municipio) === 'sao paulo';
    const cvs5 = cat.normas.CVS5, cvs3 = cat.normas.CVS3;
    const flags = new Set(['FEDERAL', capital ? 'SP_CAPITAL' : 'FORA_DA_CAPITAL', sp ? 'SP' : 'FORA_SP']);
    if (sp && cvs5?.vigenteAte && dataIso <= cvs5.vigenteAte) flags.add('CVS5');
    if (sp && cvs3?.vigenteDe) flags.add(dataIso >= cvs3.vigenteDe ? 'CVS3' : 'CVS3_FUTURA');
    const V = cat.valores;
    const pendencias = [];
    const pendencia = (codigo, valores, alvoId) => {
      const m = cat.mensagens[codigo];
      pendencias.push({ codigo, tipo: m.tipo, texto: preencher(m.texto, { unidade: un.nome, ...valores }), alvoTipo: m.alvoTipo, alvoId: alvoId ?? null });
    };

    // Normas aplicáveis na UF, no município e na data.
    const normas = Object.entries(cat.normas).filter(([, n]) => n.ambito === 'federal'
      || (n.ambito === 'SP' && sp && (!n.vigenteAte || dataIso <= n.vigenteAte))
      || (n.ambito === 'SP_CAPITAL' && capital)).map(([id, n]) => ({
      id, rotulo: n.rotulo, url: n.url,
      situacao: n.vigenteDe && dataIso < n.vigenteDe ? `a partir de ${dataBr(n.vigenteDe)}` : n.vigenteAte ? `até ${dataBr(n.vigenteAte)}` : null
    }));
    const normaSp = !sp || !cvs3?.vigenteDe ? null
      : dataIso < cvs3.vigenteDe ? `Portaria CVS 5/2013, até ${cvs5?.vigenteAte ? dataBr(cvs5.vigenteAte) : ''}; a CVS 3/2026 passa a valer em ${dataBr(cvs3.vigenteDe)}`
        : `Portaria CVS 3/2026, desde ${dataBr(cvs3.vigenteDe)}`;

    // Turnos: os da escala, quando vierem; senão, os da medição dos equipamentos.
    const equipamentos = (entrada.equipamentos || []).filter(e => e.ativo !== false);
    const codigosDeTurno = (entrada.turnos || []).length ? entrada.turnos : equipamentos.flatMap(e => e.turnos || []);
    const ordemDosTurnos = Object.keys(cat.turnos);
    const turnosRotulo = t => cat.turnos[t] ?? String(t).toLowerCase();
    const turnos = juntarE([...ordemDosTurnos.filter(t => codigosDeTurno.includes(t)), ...new Set(codigosDeTurno.filter(t => !ordemDosTurnos.includes(t)))].map(turnosRotulo));

    // Documentos da unidade: o mais recente de cada tipo, sem as versões substituídas.
    const docs = (entrada.documentos || []).filter(d => d.substituido !== true);
    const ultimo = filtro => ordenarDocs(docs.filter(filtro))[0] || null;
    const situacaoDoc = venceEm => !venceEm ? V.situacaoSemVencimento : venceEm < dataIso ? preencher(V.situacaoVencida, { data: dataBr(venceEm) }) : preencher(V.situacaoVigente, { data: dataBr(venceEm) });
    const textoDoLaudo = (tipo, ausente, vencido) => {
      const d = ultimo(x => x.tipo === tipo);
      if (!d) { pendencia(ausente); return V.laudoAusente; }
      const valores = { nome: d.titulo, emitido: dataBr(d.emitidoEm), vence: dataBr(d.venceEm), data: dataBr(d.venceEm) };
      if (!d.venceEm) return preencher(V.laudoSemVencimento, valores);
      if (d.venceEm < dataIso) { pendencia(vencido, valores, d.id); return preencher(V.laudoVencido, valores); }
      return preencher(V.laudoVigente, valores);
    };

    const rt = neutro ? {} : (entrada.responsavelTecnica || {});
    const responsavelLocal = limpo(un.responsavelLocal);
    const cidadeUf = municipio && uf ? `${municipio}/${uf}` : municipio || uf || '';
    const dados = {
      unidade: un.nome, cnpj: cnpjBr(un.cnpj), endereco: [limpo(un.endereco), cidadeUf].filter(Boolean).join(', '),
      segmento: cat.segmentos[limpo(un.segmento).toUpperCase()] ?? limpo(un.segmento), responsavelLocal,
      rt: limpo(rt.nome), rtRegistro: limpo(rt.registro), consultoria: limpo(entrada.consultoria), turnos,
      cvs5Fim: cvs5?.vigenteAte ? dataBr(cvs5.vigenteAte) : '', cvs3Inicio: cvs3?.vigenteDe ? dataBr(cvs3.vigenteDe) : ''
    };
    const faltando = { cnpj: !dados.cnpj, endereco: !uf || !municipio, responsavelLocal: !responsavelLocal, rt: !dados.rt, rtRegistro: !dados.rtRegistro, turnos: !turnos };
    for (const [chave, f] of Object.entries(cat.faltas)) {
      if (!faltando[chave]) continue;
      pendencias.push({ codigo: f.codigo, tipo: f.tipo, texto: preencher(f.texto, { unidade: un.nome }), alvoTipo: f.alvoTipo, alvoId: f.alvoTipo === 'unidade' ? un.id : null });
      if (!dados[chave]) dados[chave] = f.marcador;
    }

    // Equipamentos, fornecedores e fichas viram as tabelas do manual.
    if (!equipamentos.length) pendencia('SEM_EQUIPAMENTOS');
    const linhasEquip = equipamentos.map(e => {
      if (e.minimo == null && e.maximo == null) pendencia('EQUIPAMENTO_SEM_FAIXA', { nome: e.nome }, e.id);
      const ts = (e.turnos || []);
      return [e.nome, faixa(e.minimo, e.maximo, V.semFaixa), ts.length ? juntarE([...ordemDosTurnos.filter(t => ts.includes(t)), ...ts.filter(t => !ordemDosTurnos.includes(t))].map(turnosRotulo)) : V.semTurno];
    });
    const fornecedores = (entrada.fornecedores || []).filter(f => f.ativo !== false);
    if (!fornecedores.length) pendencia('SEM_FORNECEDORES');
    const linhasForn = fornecedores.map(f => {
      const documentos = f.documentos || [];
      const vencidos = documentos.filter(d => d.validade && d.validade < dataIso);
      if (vencidos.length) pendencia('FORNECEDOR_DOCUMENTO_VENCIDO', { nome: f.nome, documentos: vencidos.map(d => d.tipo).join(', ') }, f.id);
      return [f.nome, (f.categorias || []).join(', ') || V.semCategoria, documentos.length ? documentos.map(d => `${d.tipo}: ${situacaoDoc(d.validade)}`).join('; ') : V.semDocumento];
    });
    const fichas = (entrada.fichas || []).filter(f => f.ativa !== false);
    if (!fichas.length) pendencia('SEM_FICHAS');
    const linhasFichas = fichas.map(f => [f.nome, cat.conservacoes[f.conservacao] ?? '-', (f.passosCriticos || []).length ? f.passosCriticos.join('; ') : V.semPassoCritico]);

    dados.qtdFichas = fichas.length === 0 ? 'nenhuma ficha' : fichas.length === 1 ? '1 ficha' : `${fichas.length} fichas`;
    const codigosAlerg = (entrada.insumos || []).flatMap(i => i.alergenicos || []);
    const conhecidos = Object.keys(cat.alergenicos).filter(k => codigosAlerg.includes(k)).map(k => cat.alergenicos[k]);
    const outros = [...new Set(codigosAlerg.filter(c => !(c in cat.alergenicos)))].map(c => c.toLowerCase());
    dados.alergenicos = conhecidos.length + outros.length ? juntarE([...conhecidos, ...outros]) : V.alergenicosNenhum;
    dados.limpezaReservatorio = textoDoLaudo('LAUDO_LIMPEZA_CAIXA', 'SEM_LIMPEZA_RESERVATORIO', 'LIMPEZA_RESERVATORIO_VENCIDA');
    dados.laudoPragas = textoDoLaudo('LAUDO_PRAGAS', 'SEM_LAUDO_PRAGAS', 'LAUDO_PRAGAS_VENCIDO');
    dados.laudoAgua = textoDoLaudo('LAUDO_AGUA', 'SEM_LAUDO_AGUA', 'LAUDO_AGUA_VENCIDO');
    const ehAppcc = d => d.tipo === 'OUTRO' && String(d.titulo || '').startsWith(cat.prefixoPlanoAppcc);
    const appcc = ultimo(d => ehAppcc(d) && (!d.venceEm || d.venceEm >= dataIso));
    if (!appcc) pendencia('SEM_PLANO_APPCC');
    dados.planoAppcc = appcc ? preencher(V.appccValidado, { emitido: dataBr(appcc.emitidoEm), versao: String(appcc.versao ?? 1) }) : V.appccAusente;
    dados.normasAplicaveis = juntarE(normas.map(n => n.situacao ? `${n.rotulo} ${n.situacao}` : n.rotulo));
    for (const [nome, opcoes] of Object.entries(cat.variaveis)) {
      dados[nome] = opcoes.filter(o => o.quando.every(f => flags.has(f))).map(o => preencher(o.texto, dados)).join(' ');
    }

    const linhasDocs = [...Object.entries(cat.tiposDeDocumento).map(([tipo, rotulo]) => {
      const d = ultimo(x => x.tipo === tipo);
      return d ? [d.titulo, rotulo, situacaoDoc(d.venceEm)] : ['-', rotulo, V.documentoAusente];
    }), (() => { const d = ultimo(ehAppcc); return d ? [d.titulo, cat.prefixoPlanoAppcc, situacaoDoc(d.venceEm)] : ['-', cat.prefixoPlanoAppcc, V.documentoAusente]; })()];
    const campos = cat.blocos.identificacao.campos;
    const linhasId = [[campos[0], dados.unidade], [campos[1], dados.cnpj], [campos[2], dados.endereco], [campos[3], dados.segmento || V.segmentoAusente],
      [campos[4], dados.responsavelLocal], [campos[5], faltando.rt ? dados.rt : faltando.rtRegistro ? dados.rt : `${dados.rt} (${dados.rtRegistro})`],
      ...(dados.consultoria ? [[campos[6], dados.consultoria]] : [])];
    const tabelas = { identificacao: linhasId, equipamentos: linhasEquip, fornecedores: linhasForn, preparacoes: linhasFichas, documentos: linhasDocs };
    const tabela = codigo => codigo ? { colunas: cat.blocos[codigo].colunas, linhas: tabelas[codigo], vazio: cat.blocos[codigo].vazio } : null;

    const paragrafos = lista => (lista || []).map(t => preencher(t, dados).trim()).filter(Boolean);
    const complementosDe = (docId, lista) => (lista || []).map(c => ({ id: c.id, chave: `${docId}.${c.id}`, rotulo: c.rotulo, ajuda: c.ajuda,
      valor: neutro ? null : (limpo((entrada.complementos || {})[`${docId}.${c.id}`]).slice(0, 2000) || null) }));
    const documentos = [];
    const m = cat.manual;
    documentos.push({ id: m.id, tipo: m.tipo, numero: 0, titulo: m.titulo, base: m.base,
      secoes: m.secoes.map(s => ({ id: s.id, titulo: s.titulo, paragrafos: paragrafos(s.paragrafos), numerada: false, tabela: tabela(s.bloco), complementos: complementosDe(m.id, s.complementos) })) });
    for (const pop of cat.pops) {
      const secoes = cat.secoesDoPop.map(s => ({ id: s.id, titulo: s.titulo,
        paragrafos: s.id === 'normas' ? paragrafos([preencher(V.baseLegal, { base: pop.base })]) : paragrafos(pop[s.id]),
        numerada: s.numerada === true, tabela: null, complementos: [] }));
      secoes.push({ id: 'complementos', titulo: V.tituloComplementos, paragrafos: [], numerada: false, tabela: null, complementos: complementosDe(pop.id, pop.complementos) });
      documentos.push({ id: pop.id, tipo: pop.tipo, numero: pop.numero, titulo: pop.titulo, base: pop.base, secoes });
    }
    for (const d of documentos) {
      const vazios = d.secoes.flatMap(s => s.complementos).filter(c => !c.valor);
      if (vazios.length) pendencia('COMPLEMENTO_VAZIO', { documento: d.titulo, campos: juntarE(vazios.map(c => `«${c.rotulo}»`)) }, d.id);
    }
    return { un, uf, municipio, normas, normaSp, documentos, pendencias };
  }

  // Texto que identifica o conteúdo vindo do cadastro: sem a RT e sem o que ela escreveu.
  const canonico = doc => doc.secoes.map(s => [s.titulo, ...s.paragrafos, ...(s.tabela ? s.tabela.linhas.map(l => l.join('|')) : [])].join('\n')).join('\n\n');

  function gerar(cat, entrada, dataIso) {
    const r = montar(cat, entrada, dataIso, false);
    const neutro = montar(cat, entrada, dataIso, true);
    const documentos = r.documentos.map((d, i) => ({ ...d, impressao: fnv1a(`${cat.versao}|${r.un.id}|${d.id}|${canonico(neutro.documentos[i])}`) }));
    return {
      catalogo: cat.versao, unidade: { id: r.un.id, nome: r.un.nome, uf: r.uf, municipio: r.municipio }, data: dataIso, normaSp: r.normaSp, normas: r.normas,
      documentos, pendencias: [...r.pendencias.filter(p => p.tipo === 'dado'), ...r.pendencias.filter(p => p.tipo === 'conferir')],
      avisos: cat.avisos, conferir: cat.conferir, fontes: cat.fontes, mesesDeValidade: cat.mesesDeValidade
    };
  }

  // Do snapshot do portal (api/src/server.js, portalData) ao formato do gerador.
  function entradaDoPortal(data, unitId, extras = {}) {
    const unit = (data.units || []).find(u => u.id === unitId);
    if (!unit) return null;
    const daUnidade = item => (item._unitId || item.unitId) === unitId;
    const todas = (data.fichas || []).filter(daUnidade);
    const substituidas = new Set(todas.map(f => f.replaces).filter(Boolean));
    const fichas = todas.filter(f => !substituidas.has(f._recordId || f.id)).map(f => ({
      id: f._recordId || f.id, nome: f.name, conservacao: f.production?.storage || null,
      passosCriticos: [...(f.production?.steps || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).filter(s => s.critical === true).map(s => String(s.description || '')),
      ativa: f.archived !== true
    }));
    const insumos = (data.insumos || []).filter(daUnidade).map(i => ({ id: i._recordId || i.id, nome: i.name, alergenicos: i.allergens || [] }));
    const equipamentos = (data.equipment || []).filter(daUnidade).map(e => ({ id: e.id, nome: e.name, minimo: e.minimum ?? null, maximo: e.maximum ?? null, turnos: e.shifts || [], ativo: e.active !== false }));
    const documentos = (data.documents || []).filter(d => d._unitId === unitId && !['MANUAL_BOAS_PRATICAS', 'POP'].includes(d.kind)).map(d => ({
      id: d._recordId, titulo: d.name, tipo: d.kind, versao: d.documentVersion || 1, emitidoEm: d.issued || null, venceEm: d.review || null, substituido: d.validity === 'Versão anterior'
    }));
    const fornecedores = (extras.fornecedores || []).map(f => ({ id: f.id, nome: f.nome, categorias: f.categorias || [], ativo: f.ativo !== false,
      documentos: (f.documentos || []).map(d => ({ tipo: d.tipo, validade: d.validade || null })) }));
    return {
      unidade: { id: unit.id, nome: unit.name, cnpj: unit.cnpj || null, endereco: null, municipio: unit.municipality || null, uf: unit.stateCode || null, segmento: unit.segment || null, responsavelLocal: unit.localResponsible || null },
      responsavelTecnica: extras.responsavelTecnica || null, consultoria: extras.consultoria || null,
      equipamentos, fornecedores, fichas, insumos, documentos, turnos: [], complementos: extras.complementos || {}
    };
  }

  // Prévia comercial (sem conta): uma cozinha de exemplo em São Paulo.
  const EXEMPLO = {
    unidade: { id: 'exemplo', nome: 'Restaurante Sabor (exemplo)', cnpj: '11222333000181', endereco: 'Rua das Flores, 120', municipio: 'Campinas', uf: 'SP', segmento: 'restaurante', responsavelLocal: 'Marcos Lima (gerente)' },
    responsavelTecnica: { nome: 'Ana Souza', registro: 'CRN-3 00000' }, consultoria: 'Consultoria Nutri+ (prévia)',
    equipamentos: [
      { id: 'e-camara', nome: 'Câmara fria', minimo: 0, maximo: 5, turnos: ['MANHA', 'TARDE'] },
      { id: 'e-freezer', nome: 'Freezer', minimo: -22, maximo: -18, turnos: ['MANHA'] },
      { id: 'e-balcao', nome: 'Balcão térmico', minimo: 65, maximo: 90, turnos: ['MANHA', 'TARDE'] }
    ],
    fornecedores: [
      { id: 'f-lat', nome: 'Laticínios Serra Azul', categorias: ['Laticínios'], documentos: [{ tipo: 'Licença sanitária', validade: '2027-06-30' }] },
      { id: 'f-hort', nome: 'Hortifruti Vale Verde', categorias: ['Hortifruti'], documentos: [] }
    ],
    fichas: [
      { id: 'f-frango', nome: 'Frango assado', conservacao: 'RESFRIADO', passosCriticos: ['Asse até o centro atingir 75 °C'] },
      { id: 'f-salada', nome: 'Salada verde', conservacao: 'RESFRIADO', passosCriticos: ['Higienize as folhas em solução clorada'] }
    ],
    insumos: [{ id: 'i-leite', nome: 'Leite', alergenicos: ['LEITE'] }],
    documentos: [{ id: 'd-caixa', titulo: 'Limpeza da caixa d’água', tipo: 'LAUDO_LIMPEZA_CAIXA', versao: 1, emitidoEm: '2026-08-10', venceEm: '2027-02-10' }],
    turnos: [], complementos: {}
  };

  // ── Área do portal ─────────────────────────────────────────────────────
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hojeIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const maisMeses = (iso, meses) => { const [a, m, d] = iso.split('-').map(Number); const alvo = new Date(Date.UTC(a, m - 1 + meses, 1)); const ultimoDia = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate(); alvo.setUTCDate(Math.min(d, ultimoDia)); return alvo.toISOString().slice(0, 10); };
  const slug = texto => normalizar(texto).replace(/ /g, '-').slice(0, 60) || 'documento';
  const tituloDoRegistro = (doc, unidade) => `${doc.titulo} · ${unidade}`.slice(0, 160);
  const MAX_COMPLEMENTO = 2000;

  function create({ api, getAccount, getData, getUnits, getActiveUnitId, getOrganization, paraRelatorio, saveChange, dialog, toast, onChanged }) {
    let catalogo = null, carregando = false, falha = '', unidadeEscolhida = null, docEscolhido = 'MANUAL', ocupado = false;
    let fornecedores = null, fornecedoresDe = null, identidade = null, identidadeDe = null;
    const rascunhos = new Map();
    const demo = () => !getAccount();
    const contaId = () => getAccount()?.id || 'demo';

    async function carregar() {
      if (catalogo || carregando) return;
      carregando = true;
      try {
        const resposta = await fetch(new URL(ARQUIVO, BASE).href, { credentials: 'same-origin' });
        if (!resposta.ok) throw new Error('modelos indisponíveis');
        catalogo = JSON.parse(await resposta.text());
        falha = '';
      } catch { falha = 'Não foi possível carregar os modelos do manual e dos POPs.'; }
      finally { carregando = false; onChanged(); }
    }
    // Fornecedores ativos e identidade da consultoria: lidos uma vez por conta; sem eles o manual sai com as pendências.
    function carregarApoio() {
      const dono = contaId();
      if (!demo() && fornecedoresDe !== dono) {
        fornecedoresDe = dono; fornecedores = null;
        Promise.resolve(api?.loadSuppliers?.()).then(lista => { if (fornecedoresDe === dono) { fornecedores = Array.isArray(lista) ? lista : []; onChanged(); } })
          .catch(() => { if (fornecedoresDe === dono) { fornecedores = []; onChanged(); } });
      }
      if (!demo() && identidadeDe !== dono) {
        identidadeDe = dono; identidade = null;
        Promise.resolve(paraRelatorio?.()).then(extra => { if (identidadeDe === dono) { identidade = extra?.identidade || {}; onChanged(); } })
          .catch(() => { if (identidadeDe === dono) { identidade = {}; onChanged(); } });
      }
    }

    function unidades() { return demo() ? [{ id: EXEMPLO.unidade.id, name: EXEMPLO.unidade.nome }] : (getUnits() || []).filter(u => u.id); }
    function unidadeAtual() {
      const lista = unidades();
      const ativa = getActiveUnitId?.();
      if (ativa && ativa !== 'all' && lista.some(u => u.id === ativa)) unidadeEscolhida = ativa;
      if (!lista.some(u => u.id === unidadeEscolhida)) unidadeEscolhida = lista[0]?.id || null;
      return lista.find(u => u.id === unidadeEscolhida) || null;
    }

    // Último documento validado: o mais recente do tipo e do título, que não foi substituído.
    function validado(unidadeId, doc, nomeDaUnidade) {
      if (demo()) return null;
      // Pelo começo do título: a unidade renomeada continua a mesma série de versões.
      const prefixo = `${doc.titulo} · `;
      const docs = (getData().documents || []).filter(d => d._unitId === unidadeId && d.kind === doc.tipo && String(d.name || '').startsWith(prefixo) && d.validity !== 'Versão anterior');
      return docs.sort((a, b) => (b.documentVersion || 0) - (a.documentVersion || 0))[0] || null;
    }
    function podeValidar(unidadeId) {
      const conta = getAccount();
      return Boolean(conta?.canManageUnits && conta.writeModules?.documentos && conta.writeUnitsByModule?.documentos?.includes(unidadeId));
    }
    const podeEditar = unidadeId => demo() || podeValidar(unidadeId);

    // Rascunho do texto da RT: no navegador (por conta e unidade); se não houver, parte do último documento validado.
    const chaveDoRascunho = unidadeId => `bopra.boas-praticas.${contaId()}.${unidadeId}`;
    function rascunho(unidade) {
      const chave = chaveDoRascunho(unidade.id);
      if (rascunhos.has(chave)) return rascunhos.get(chave);
      let lido = null;
      try { lido = JSON.parse(localStorage.getItem(chaveDoRascunho(unidade.id)) || 'null'); } catch { lido = null; }
      if (!lido || typeof lido !== 'object') {
        lido = {};
        if (!demo() && catalogo) for (const doc of [catalogo.manual, ...catalogo.pops]) {
          const v = validado(unidade.id, doc, unidade.name);
          for (const [id, texto] of Object.entries(v?.complements || {})) if (typeof texto === 'string') lido[`${doc.id}.${id}`] = texto;
        }
      }
      rascunhos.set(chave, lido);
      return lido;
    }
    function guardarRascunho(unidadeId, valores) {
      rascunhos.set(chaveDoRascunho(unidadeId), valores);
      try { localStorage.setItem(chaveDoRascunho(unidadeId), JSON.stringify(valores)); } catch { /* o rascunho fica só nesta aba */ }
    }

    function entradaAtual(unidade, assinatura) {
      if (demo()) return { ...EXEMPLO, complementos: rascunho(unidade), ...(assinatura ? { responsavelTecnica: assinatura } : {}) };
      const conta = getAccount();
      const rt = assinatura || { nome: conta?.name || '', registro: conta?.registration || '' };
      return entradaDoPortal(getData(), unidade.id, { fornecedores: fornecedores || [], responsavelTecnica: rt, consultoria: identidade?.nomeDeExibicao || getOrganization?.() || '', complementos: rascunho(unidade) });
    }
    function conjuntoAtual(assinatura) {
      const unidade = unidadeAtual();
      if (!catalogo || !unidade) return null;
      const entrada = entradaAtual(unidade, assinatura);
      return entrada ? gerar(catalogo, entrada, hojeIso()) : null;
    }

    function linkDaPendencia(p) {
      const conta = getAccount();
      if (demo()) return '';
      const botao = (rotulo, atributo) => `<button class="button button-secondary button-small" type="button" ${atributo}>${esc(rotulo)}</button>`;
      if (p.alvoTipo === 'unidade' && p.alvoId && conta?.canManageUnits) return botao('Editar unidade', `data-action="edit-unit:${esc(p.alvoId)}"`);
      if (p.alvoTipo === 'equipamento' && p.alvoId && conta?.canManageUnits) return botao('Editar equipamento', `data-action="edit-equipment:${esc(p.alvoId)}"`);
      if (p.alvoTipo === 'equipamento') return botao('Abrir Temperaturas', 'data-view="temperatures"');
      if (p.alvoTipo === 'fornecedor') return botao('Abrir Fornecedores', 'data-view="suppliers"');
      if (p.alvoTipo === 'ficha') return botao('Abrir Fichas técnicas', 'data-view="products"');
      if (p.alvoTipo === 'documento') return botao('Abrir Documentos', 'data-view="documents"');
      if (p.alvoTipo === 'appcc') return botao('Abrir Plano APPCC', 'data-view="appcc"');
      if (p.alvoTipo === 'identidade' && conta?.canManageUnits) return botao('Abrir Configurações', 'data-view="settings"');
      if (p.alvoTipo === 'complemento' && p.alvoId) return botao('Preencher', `data-bp-ir="${esc(p.alvoId)}"`);
      return '';
    }

    function situacaoDoDoc(doc, unidade) {
      const v = validado(unidade.id, doc, unidade.name);
      if (demo()) return { tom: 'pending', texto: 'Prévia' };
      if (!v) return { tom: 'pending', texto: 'Pendente de validação' };
      if (!v.hasFile) return { tom: 'danger', texto: 'Validação sem o PDF', v };
      const marca = v.fileName?.match(/-([0-9a-f]{8})\.pdf$/)?.[1] || null;
      if (marca && marca !== doc.impressao) return { tom: 'warn', texto: 'Cadastro mudou', v };
      return { tom: 'ok', texto: `Validado em ${dataBr(v.issued)}`, v };
    }

    function secaoHtml(s, doc, editavel) {
      const lista = s.paragrafos.length ? (s.numerada ? `<ol class="bp-steps">${s.paragrafos.map(p => `<li>${esc(p)}</li>`).join('')}</ol>` : s.paragrafos.map(p => `<p>${esc(p)}</p>`).join('')) : '';
      const t = s.tabela;
      const tabela = t ? (t.linhas.length ? `<div class="table-wrap bp-table-wrap"><table class="bp-table"><thead><tr>${t.colunas.map(c => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead><tbody>${t.linhas.map(l => `<tr>${l.map((c, i) => `<td data-label="${esc(t.colunas[i])}">${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : `<p class="bp-empty">${esc(t.vazio)}</p>`) : '';
      const idDo = c => `bp-c-${c.chave.replace(/[^A-Za-z0-9]/g, '-')}`;
      const complementos = s.complementos.map(c => editavel
        ? `<div class="field-label bp-field"><label for="${esc(idDo(c))}">${esc(c.rotulo)}</label><textarea id="${esc(idDo(c))}" aria-describedby="${esc(idDo(c))}-ajuda" data-bp-complemento="${esc(c.chave)}" rows="3" maxlength="${MAX_COMPLEMENTO}">${esc(c.valor || '')}</textarea><small class="field-hint" id="${esc(idDo(c))}-ajuda">${esc(c.ajuda)}</small></div>`
        : `<div class="bp-field-read"><b>${esc(c.rotulo)}</b><p${c.valor ? '' : ' class="bp-missing"'}>${esc(c.valor || catalogo.valores.complementoVazio)}</p></div>`).join('');
      if (!lista && !tabela && !complementos) return '';
      return `<section class="bp-section" aria-labelledby="bp-s-${esc(doc.id)}-${esc(s.id)}"><h3 id="bp-s-${esc(doc.id)}-${esc(s.id)}">${esc(s.titulo)}</h3>${lista}${tabela}${complementos ? `<div class="bp-fields">${complementos}</div>` : ''}</section>`;
    }

    function render() {
      if (!catalogo && !falha) void carregar();
      carregarApoio();
      const unidade = catalogo ? unidadeAtual() : null;
      const conjunto = catalogo ? conjuntoAtual() : null;
      const gestao = !demo() && unidade && podeValidar(unidade.id);
      const acoes = conjunto ? `<button class="button button-secondary button-small" type="button" data-bp-pdf ${ocupado ? 'disabled' : ''}>Baixar PDF</button>${gestao ? `<button class="button button-primary button-small" type="button" data-bp-validar ${ocupado ? 'disabled' : ''}>Validar e assinar</button>` : ''}` : '';
      const cabecalho = `<header class="page-header"><div class="page-header-copy"><span class="eyebrow-page">DOCUMENTAÇÃO</span><h1 tabindex="-1">Manual e POPs</h1><p>Manual de Boas Práticas e os 4 POPs obrigatórios da RDC 216/2004, montados com o cadastro da unidade. A responsável técnica completa, confere no local, valida e assina.</p></div><div class="page-header-actions">${acoes}</div></header>`;
      if (falha) return `${cabecalho}<div class="callout" role="alert">${esc(falha)} <button class="button button-secondary button-small" type="button" data-bp-retry>Tentar de novo</button></div>`;
      if (!catalogo) return `${cabecalho}<section class="card card-pad" aria-busy="true"><p>Carregando os modelos…</p></section>`;
      if (!unidade || !conjunto) return `${cabecalho}<p class="empty-state"><b>Nenhuma unidade disponível</b>Cadastre uma unidade para montar o manual e os POPs.</p>`;

      const lista = unidades();
      const seletor = !demo() && lista.length > 1 ? `<label class="field-label bp-unit">Unidade<select data-bp-unidade>${lista.map(u => `<option value="${esc(u.id)}" ${u.id === unidade.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>` : '';
      const aguardando = !demo() && (fornecedores === null || identidade === null);
      const aviso = demo() ? '<div class="callout bp-status" role="status"><b>Prévia com dados de exemplo.</b> Na conta, o texto sai do cadastro de cada unidade, e cada documento validado fica em Documentos e POPs com o PDF assinado.</div>' : '';
      const resumo = `<p class="bp-summary">${esc(unidade.name)}: ${conjunto.documentos.length} documentos. Normas aplicadas: ${esc(conjunto.normas.map(n => n.situacao ? `${n.rotulo} ${n.situacao}` : n.rotulo).join('; '))}.${aguardando ? ' Carregando fornecedores e identidade da consultoria…' : ''}</p>`;

      const dados = conjunto.pendencias.filter(p => p.tipo === 'dado'), conferir = conjunto.pendencias.filter(p => p.tipo === 'conferir');
      const linha = p => `<li class="bp-issue"><p>${esc(p.texto)}</p>${linkDaPendencia(p)}</li>`;
      const pendencias = conjunto.pendencias.length ? `<section class="card card-pad bp-block" aria-labelledby="bp-pendencias"><h2 id="bp-pendencias">O que falta preencher</h2>
        ${dados.length ? `<h3>Falta no cadastro</h3><ul class="bp-issues">${dados.map(linha).join('')}</ul>` : ''}
        ${conferir.length ? `<h3>Para a responsável técnica completar ou conferir</h3><ul class="bp-issues">${conferir.map(linha).join('')}</ul>` : ''}</section>` : '';

      if (!conjunto.documentos.some(d => d.id === docEscolhido)) docEscolhido = conjunto.documentos[0].id;
      const situacoes = new Map(conjunto.documentos.map(d => [d.id, situacaoDoDoc(d, unidade)]));
      const indice = `<nav class="bp-docs" aria-label="Documentos"><ul>${conjunto.documentos.map(d => { const s = situacoes.get(d.id); return `<li><button type="button" class="bp-doc${d.id === docEscolhido ? ' is-active' : ''}" data-bp-doc="${esc(d.id)}" ${d.id === docEscolhido ? 'aria-current="true"' : ''}><b>${esc(d.titulo)}</b><span class="bp-chip bp-chip-${s.tom}">${esc(s.texto)}</span></button></li>`; }).join('')}</ul></nav>`;
      const doc = conjunto.documentos.find(d => d.id === docEscolhido);
      const s = situacoes.get(doc.id);
      let estado = '';
      if (s.tom === 'ok') estado = `<div class="callout bp-status bp-status-ok" role="status"><b>${esc(s.texto)}</b> · versão ${esc(s.v.documentVersion)} · ${s.v.review ? `vale até ${esc(dataBr(s.v.review))}` : 'sem vencimento'}. O PDF assinado está em Documentos e POPs. <button class="button button-secondary button-small" type="button" data-view="documents">Abrir Documentos</button></div>`;
      else if (s.tom === 'warn') estado = `<div class="callout bp-status bp-status-pending" role="status"><b>O cadastro mudou depois da validação de ${esc(dataBr(s.v.issued))}.</b> Confira o texto abaixo e valide de novo.</div>`;
      else if (s.tom === 'danger') estado = `<div class="callout bp-status" role="alert"><b>Validação sem o PDF.</b> O documento foi criado, mas o arquivo assinado não chegou. ${gestao ? 'Valide de novo para gerar e enviar o PDF.' : 'Peça à responsável técnica para validar de novo.'}</div>`;
      else if (!demo()) estado = `<div class="callout bp-status bp-status-pending" role="status"><b>Pendente de validação.</b> Este texto é uma proposta: só vale depois de completado, conferido no local, datado e assinado.</div>`;
      const editavel = podeEditar(unidade.id);
      const previa = `<article class="card card-pad bp-preview" aria-labelledby="bp-doc-titulo" data-bp-preview="${esc(doc.id)}"><header class="bp-preview-head"><h2 id="bp-doc-titulo">${esc(doc.titulo)}</h2><p>${esc(unidade.name)} · ${esc(doc.base)}</p></header>${estado}
        ${editavel ? '<p class="bp-hint">Os campos de texto são da responsável técnica: o que você escrever entra no PDF, fica guardado neste navegador e, ao validar, no próprio documento em Documentos e POPs.</p>' : ''}
        ${doc.secoes.map(sec => secaoHtml(sec, doc, editavel)).join('')}</article>`;
      const rodape = `<section class="card card-pad bp-block" aria-labelledby="bp-fontes"><h2 id="bp-fontes">Avisos e fontes</h2><ul class="bp-list">${conjunto.avisos.map(a => `<li>${esc(a)}</li>`).join('')}</ul>
        <details class="bp-details"><summary>Pontos da norma a conferir</summary><ul class="bp-list">${conjunto.conferir.map(a => `<li>${esc(a)}</li>`).join('')}</ul></details>
        <details class="bp-details"><summary>Fontes</summary><ul class="bp-list">${conjunto.fontes.map(f => `<li><a href="${esc(f.url)}" target="_blank" rel="noopener noreferrer">${esc(f.rotulo)}</a></li>`).join('')}</ul></details></section>`;
      return `${cabecalho}${seletor}${aviso}${resumo}${pendencias}<div class="bp-layout">${indice}${previa}</div>${rodape}`;
    }

    // ── PDF ──────────────────────────────────────────────────────────────
    function documentoPdf(conjunto, doc, assinatura) {
      const conta = getAccount();
      const secoes = [];
      for (const s of doc.secoes) {
        const linhas = [];
        s.paragrafos.forEach((p, i) => linhas.push([s.numerada ? `${i + 1}. ${p}` : p]));
        s.complementos.forEach(c => linhas.push({ celulas: [`${c.rotulo}: ${c.valor || catalogo.valores.complementoVazio}`], destaque: !c.valor }));
        if (linhas.length || !s.tabela) secoes.push({ titulo: s.titulo, colunas: [{ titulo: 'Texto', largura: 1 }], colunaDestaque: 0, linhas, vazio: '-' });
        if (s.tabela) secoes.push({ titulo: linhas.length ? `${s.titulo} (tabela)` : s.titulo, colunas: s.tabela.colunas.map((c, i) => ({ titulo: c, largura: i === 0 ? 1.2 : 1 })), linhas: s.tabela.linhas, vazio: s.tabela.vazio || '-' });
      }
      const pendentesDoDoc = conjunto.pendencias.filter(p => p.alvoTipo !== 'complemento' || p.alvoId === doc.id);
      secoes.push({ titulo: 'Pendências na data da emissão', colunas: [{ titulo: 'Tipo', largura: 1 }, { titulo: 'O que falta', largura: 4 }],
        linhas: pendentesDoDoc.map(p => [p.tipo === 'dado' ? 'Falta no cadastro' : 'RT completa ou confere', p.texto]), vazio: 'Nenhuma pendência.' });
      secoes.push({ titulo: 'Avisos e fontes', colunas: [{ titulo: 'Texto', largura: 1 }], linhas: [...conjunto.avisos.map(a => [a]), ...conjunto.fontes.map(f => [`${f.rotulo}: ${f.url}`])] });
      const pendente = !assinatura;
      secoes.push({ titulo: 'Aprovação', nota: 'Declaro que conferi no local o conteúdo deste documento e que ele corresponde às operações da unidade.',
        colunas: [{ titulo: 'Campo', largura: 1 }, { titulo: 'Valor', largura: 3 }], colunaDestaque: 1,
        linhas: [
          { celulas: ['Situação', pendente ? 'Pendente de validação' : 'Validado'], destaque: pendente },
          ['Responsável técnica', assinatura?.nome || ''], ['Registro profissional', assinatura?.registro || ''],
          ['Data', assinatura ? dataBr(assinatura.data) : ''], ['Válido até', assinatura ? dataBr(assinatura.validoAte) : ''],
          ['Assinatura da responsável técnica', '______________________________________'],
          ['Responsável pelo estabelecimento', '______________________________________']
        ] });
      return {
        tipo: doc.tipo === 'POP' ? 'POP' : 'manual de boas práticas', titulo: `${doc.titulo} · ${conjunto.unidade.nome}`, subtitulo: doc.titulo,
        organizacao: getOrganization?.() || '',
        cabecalho: [['Unidade', [conjunto.unidade.nome, conjunto.unidade.municipio, conjunto.unidade.uf].filter(Boolean).join(' · ')], ['Data', dataBr(conjunto.data)],
          ['Situação', pendente ? 'Pendente de validação' : `Validado por ${assinatura.nome} em ${dataBr(assinatura.data)}`],
          ['Base legal', doc.base], ...(conjunto.normaSp ? [['Norma de SP', conjunto.normaSp]] : []), ['Conferência do conteúdo', doc.impressao]],
        secoes, emitidoEm: new Date().toLocaleString('pt-BR'), emitidoPor: conta?.name || ''
      };
    }
    async function pdfDe(conjunto, doc, assinatura) {
      if (!window.BopraRelatorios) throw new Error('Gerador de PDF indisponível. Recarregue a página.');
      const extra = await paraRelatorio().catch(() => ({}));
      return window.BopraRelatorios.gerarPdf({ ...documentoPdf(conjunto, doc, assinatura), ...extra });
    }

    async function baixar() {
      const conjunto = conjuntoAtual();
      const doc = conjunto?.documentos.find(d => d.id === docEscolhido);
      if (!doc || ocupado) return;
      ocupado = true; onChanged();
      try {
        toast('Gerando o PDF…');
        const bytes = await pdfDe(conjunto, doc, null);
        const nome = `${slug(doc.titulo)}-${slug(conjunto.unidade.nome)}-${conjunto.data}.pdf`;
        const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
        const a = document.createElement('a'); a.href = url; a.download = nome; document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
        toast(`PDF pronto: ${nome}`);
      } catch (error) { toast(error.message || 'Não foi possível gerar o PDF.', 'error'); }
      finally { ocupado = false; onChanged(); }
    }

    function abrirValidacao() {
      const conjunto = conjuntoAtual();
      if (!conjunto || !podeValidar(conjunto.unidade.id)) return;
      const unidade = unidadeAtual();
      const conta = getAccount(), hoje = hojeIso();
      const campo = (rotulo, nome, tipo, valor, extra = '') => `<label class="field-label"><span>${esc(rotulo)}</span><input name="${nome}" type="${tipo}" value="${esc(valor)}" ${extra}></label>`;
      const opcoes = conjunto.documentos.map(d => { const s = situacaoDoDoc(d, unidade); return `<label class="bp-check"><input type="checkbox" name="docs" value="${esc(d.id)}" ${d.id === docEscolhido ? 'checked' : ''}> <span>${esc(d.titulo)} <small>${esc(s.texto)}</small></span></label>`; }).join('');
      dialog.innerHTML = `<div class="dialog-head"><div><span>MANUAL E POPS</span><h2 id="dialog-title">Validar e assinar</h2></div><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Fechar">×</button></div>
        <form class="dialog-form" data-bp-form novalidate>
          <p>${esc(conjunto.unidade.nome)} · texto de ${esc(dataBr(conjunto.data))}</p>
          <fieldset class="bp-fieldset"><legend>Documentos</legend>${opcoes}</fieldset>
          ${conjunto.pendencias.length ? `<p class="callout" role="status">${conjunto.pendencias.length} ${conjunto.pendencias.length === 1 ? 'pendência continua' : 'pendências continuam'} e ${conjunto.pendencias.length === 1 ? 'sai' : 'saem'} no PDF.</p>` : ''}
          ${campo('Responsável técnica', 'nome', 'text', conta?.name || '', 'required minlength="3" maxlength="120" autocomplete="name"')}
          ${campo('Registro profissional', 'registro', 'text', conta?.registration || '', 'required minlength="3" maxlength="60" placeholder="Ex.: CRN-3 12345" autocomplete="off"')}
          <div class="grid-two">${campo('Data da validação', 'data', 'date', hoje, `required max="${hoje}"`)}${campo('Válido até', 'validoAte', 'date', maisMeses(hoje, conjunto.mesesDeValidade), `required min="${hoje}"`)}</div>
          <label class="appcc-confirm"><input type="checkbox" name="conferido" required> Conferi no local o conteúdo e completei os campos da responsável técnica.</label>
          <p class="login-error" role="alert" data-bp-erro hidden></p>
          <p class="dialog-hint">Cada documento vira um registro da unidade em Documentos e POPs, com o PDF assinado e o texto que você escreveu. Uma nova validação cria a versão seguinte e mantém a anterior.</p>
          <div class="dialog-actions"><button class="button button-secondary button-small" type="button" data-action="close-dialog">Cancelar</button><button class="button button-primary button-small" type="submit">Validar e guardar</button></div>
        </form>`;
      dialog.showModal();
      const form = dialog.querySelector('[data-bp-form]');
      const erro = form.querySelector('[data-bp-erro]');
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const botao = form.querySelector('[type=submit]');
        if (botao.disabled) return;
        const v = Object.fromEntries(['nome', 'registro', 'data', 'validoAte'].map(k => [k, String(form.elements[k].value || '').trim()]));
        const escolhidos = [...form.querySelectorAll('input[name="docs"]:checked')].map(i => i.value);
        const dataValida = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T12:00:00Z`).toISOString().slice(0, 10) === s;
        const problema = !escolhidos.length ? 'Escolha pelo menos um documento.'
          : v.nome.length < 3 ? 'Informe o nome da responsável técnica.'
            : v.registro.length < 3 ? 'Informe o registro profissional (ex.: CRN-3 12345).'
              : !dataValida(v.data) || v.data > hojeIso() ? 'A data da validação não pode ser futura.'
                : !dataValida(v.validoAte) || v.validoAte < v.data ? 'O vencimento não pode ser anterior à validação.'
                  : !form.elements.conferido.checked ? 'Confirme que conferiu o conteúdo no local.' : '';
        if (problema) { erro.textContent = problema; erro.hidden = false; return; }
        erro.hidden = true; botao.disabled = true; botao.textContent = 'Guardando…';
        const feitos = [];
        try {
          // O texto sai assinado por quem validou: o conjunto é montado de novo com o nome e o registro do formulário.
          const assinado = conjuntoAtual({ nome: v.nome, registro: v.registro });
          for (const id of escolhidos) {
            const doc = assinado.documentos.find(d => d.id === id);
            await validar(assinado, doc, unidade, v);
            feitos.push(doc.titulo);
          }
          dialog.close();
          toast(feitos.length === 1 ? `${feitos[0]} validado. O PDF assinado está em Documentos e POPs.` : `${feitos.length} documentos validados. Os PDFs assinados estão em Documentos e POPs.`);
        } catch (error) {
          erro.textContent = `${feitos.length ? `Validados: ${feitos.join(', ')}. ` : ''}${error.message || 'Não foi possível validar.'}`;
          erro.hidden = false; botao.disabled = false; botao.textContent = 'Validar e guardar';
        }
      });
    }

    // Documento novo (ou versão seguinte) → PDF assinado → anexo. Se o envio do
    // arquivo falhar, o documento fica sem PDF e a área pede nova validação.
    async function validar(conjunto, doc, unidade, assinatura) {
      const anterior = validado(unidade.id, doc, unidade.name);
      const id = globalThis.crypto?.randomUUID?.();
      if (!id) throw new Error('Este navegador precisa de conexão segura para validar.');
      const titulo = tituloDoRegistro(doc, unidade.name);
      const complementos = Object.fromEntries(doc.secoes.flatMap(s => s.complementos).filter(c => c.valor).map(c => [c.id, c.valor]));
      await saveChange({ entity: 'documento', recordId: id, body: { id, unidadeId: unidade.id, titulo, tipo: doc.tipo, versao: (anterior?.documentVersion || 0) + 1,
        emitidoEmIso: assinatura.data, venceEmIso: assinatura.validoAte, substituiVersao: anterior?._recordId || null, complementos }, success: `${doc.titulo} registrado em Documentos. Enviando o PDF assinado…` });
      const bytes = await pdfDe(conjunto, doc, assinatura);
      const nome = `${slug(doc.titulo)}-${assinatura.data}-${doc.impressao}.pdf`.slice(-160);
      let enviado;
      try { enviado = await api.uploadDocument(id, new File([bytes], nome, { type: 'application/pdf' })); }
      catch (error) { throw new Error(`${doc.titulo} foi registrado em Documentos, mas o PDF não foi enviado (${error.message || 'falha no envio'}). Valide de novo para tentar outra vez.`); }
      const registro = (getData().documents || []).find(d => d._recordId === id);
      if (!registro) throw new Error('O documento foi criado, mas a lista não atualizou. Recarregue a página e valide de novo para anexar o PDF.');
      await saveChange({ entity: 'documento', recordId: id, type: 'atualizacao', version: registro._version, body: { unidadeId: unidade.id, arquivoCaminho: enviado.caminho, arquivoNome: enviado.nome },
        success: `${doc.titulo} validado. O PDF assinado está em Documentos e POPs.` });
    }

    function bind(root) {
      root.querySelector('[data-bp-retry]')?.addEventListener('click', () => { falha = ''; onChanged(); });
      root.querySelector('[data-bp-unidade]')?.addEventListener('change', event => { unidadeEscolhida = event.target.value; onChanged(); });
      root.querySelector('[data-bp-pdf]')?.addEventListener('click', () => void baixar());
      root.querySelector('[data-bp-validar]')?.addEventListener('click', abrirValidacao);
      root.querySelectorAll('[data-bp-doc]').forEach(b => b.addEventListener('click', () => {
        docEscolhido = b.dataset.bpDoc; onChanged();
        document.querySelector('.bp-preview h2')?.focus?.();
      }));
      root.querySelectorAll('[data-bp-ir]').forEach(b => b.addEventListener('click', () => {
        docEscolhido = b.dataset.bpIr; onChanged();
        requestAnimationFrame(() => { const campos = [...document.querySelectorAll('.bp-preview textarea[data-bp-complemento]')]; const campo = campos.find(t => !t.value.trim()) || campos[0]; campo?.scrollIntoView({ block: 'center' }); campo?.focus(); });
      }));
      // Digitar não redesenha a área (o foco ficaria perdido): só guarda o rascunho.
      root.querySelectorAll('[data-bp-complemento]').forEach(campo => {
        campo.addEventListener('input', () => {
          const unidade = unidadeAtual();
          if (!unidade) return;
          const valores = { ...rascunho(unidade), [campo.dataset.bpComplemento]: campo.value.slice(0, MAX_COMPLEMENTO) };
          guardarRascunho(unidade.id, valores);
        });
        // Ao sair do campo, a área se atualiza (pendências e PDF) e devolve o foco e a rolagem a quem estava sendo editado.
        campo.addEventListener('change', () => setTimeout(() => {
          const ativo = document.activeElement?.dataset?.bpComplemento || null;
          const rolagem = window.scrollY;
          onChanged();
          window.scrollTo(0, rolagem);
          if (ativo) { const alvo = document.querySelector(`[data-bp-complemento="${CSS.escape(ativo)}"]`); alvo?.focus({ preventScroll: true }); alvo?.setSelectionRange?.(alvo.value.length, alvo.value.length); }
        }, 0));
      });
    }

    return { render, bind };
  }

  // Fora do navegador (api/test/boas-praticas.test.js) só o gerador é usado.
  const BASE = (typeof document !== 'undefined' && document.currentScript?.src) || (typeof location !== 'undefined' ? location.href : '');
  Object.defineProperty(window, 'BopraBoasPraticas', { value: Object.freeze({ create, gerar, entradaDoPortal, normalizar, fnv1a, preencher }), writable: false, configurable: false });
})();
