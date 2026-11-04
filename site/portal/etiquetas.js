// Etiquetas com registro, sem impressora integrada (docs/plano-ondas-1-4.md, item 14).
// Em "Validades e lotes", cada lote ativo tem "Etiqueta (PDF)": a pessoa escolhe
// o formato (etiqueta avulsa 60 × 40 ou 100 × 50 mm, ou folha A4 de 21 ou 14),
// as cópias e, se o lote já teve etiqueta, o motivo da reimpressão. Sai um PDF
// (pdf-lib, carregado só quando alguém pede) ou a versão de impressão do
// navegador. Cada emissão fica no lote: um movimento com motivo e cópias e o
// total de etiquetas impressas (etiquetasImpressas), pelo mesmo caminho de
// gravação das outras alterações do portal.
//
// As regras do conteúdo repetem core/.../etiqueta/EtiquetaEmPdf.kt; os casos de
// core/src/test/resources/etiqueta-casos.json conferem os dois lados.
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---- Regras do conteúdo (iguais a EtiquetaEmPdf no núcleo) ----
  const FORMATOS = Object.freeze({
    ETIQUETA_60X40: { rotulo: 'Etiqueta 60 × 40 mm', larguraMm: 60, alturaMm: 40, colunas: 1, linhas: 1, limiteDoTitulo: 24, limiteDaLinha: 30 },
    ETIQUETA_100X50: { rotulo: 'Etiqueta 100 × 50 mm', larguraMm: 100, alturaMm: 50, colunas: 1, linhas: 1, limiteDoTitulo: 38, limiteDaLinha: 48 },
    A4_21: { rotulo: 'Folha A4 · 21 etiquetas (63,5 × 38,1 mm)', larguraMm: 63.5, alturaMm: 38.1, colunas: 3, linhas: 7, margemSuperiorMm: 15.15, margemEsquerdaMm: 7.21, passoHorizontalMm: 66.04, passoVerticalMm: 38.1, limiteDoTitulo: 24, limiteDaLinha: 30 },
    A4_14: { rotulo: 'Folha A4 · 14 etiquetas (99,1 × 38,1 mm)', larguraMm: 99.1, alturaMm: 38.1, colunas: 2, linhas: 7, margemSuperiorMm: 15.15, margemEsquerdaMm: 4.65, passoHorizontalMm: 101.6, passoVerticalMm: 38.1, limiteDoTitulo: 38, limiteDaLinha: 48 },
  });
  const porFolha = f => f.colunas * f.linhas;
  const ROTULOS = Object.freeze({ manipulacao: 'MANIPULAÇÃO', validade: 'VALIDADE', conservacao: 'CONSERVAÇÃO', lote: 'LOTE', responsavel: 'RESPONSÁVEL',
    congeladoEm: 'CONGELADO EM', descongelamento: 'INÍCIO DESCONG.', consumirAte: 'CONSUMIR ATÉ' });
  const AVISO_NAO_RECONGELAR = 'NÃO RECONGELAR.';
  const RETICENCIAS = '…';
  const CONSERVACOES = Object.freeze({
    CONGELADO: 'CONGELADO -18 °C OU MENOS',
    RESFRIADO: 'RESFRIADO 0 A 5 °C',
    AMBIENTE: 'TEMPERATURA AMBIENTE',
    DESCONGELAMENTO: 'EM DESCONGELAMENTO 0 A 5 °C',
  });
  // Mesma lista de core/.../ficha/Nutricao.kt (Alergenico): rótulo e se contém glúten.
  const ALERGENICOS = Object.freeze({
    TRIGO: ['trigo', true], CENTEIO: ['centeio', true], CEVADA: ['cevada', true], AVEIA: ['aveia', true], TRITICALE: ['triticale', true],
    CRUSTACEOS: ['crustáceos'], OVOS: ['ovos'], PEIXES: ['peixes'], AMENDOIM: ['amendoim'], SOJA: ['soja'], LEITE: ['leite'],
    AMENDOA: ['amêndoa'], AVELA: ['avelã'], CASTANHA_DE_CAJU: ['castanha-de-caju'], CASTANHA_DO_BRASIL: ['castanha-do-brasil'],
    MACADAMIA: ['macadâmia'], NOZES: ['nozes'], PECA: ['pecã'], PISTACHE: ['pistache'], PINOLI: ['pinoli'], CASTANHAS: ['castanhas'],
    LATEX_NATURAL: ['látex natural'],
  });
  const NORMA_FEDERAL = 'RDC 216/2004';
  const NORMAS_ESTADUAIS = Object.freeze({ SP: 'CVS 5/2013' });
  const normasPara = uf => { const e = NORMAS_ESTADUAIS[String(uf || '').trim().toUpperCase()]; return e ? `${NORMA_FEDERAL} · ${e}` : NORMA_FEDERAL; };
  // Ordem por unidade de código, como String.compareTo no Kotlin.
  const comparar = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

  function cortar(texto, limite) {
    const t = String(texto ?? '').trim();
    if (t.length <= limite) return t;
    return t.slice(0, limite - 1).trimEnd() + RETICENCIAS;
  }
  function quebrar(texto, limite, maximoDeLinhas) {
    const palavras = String(texto ?? '').trim().split(/\s+/).filter(Boolean);
    if (!palavras.length) return [];
    const linhas = []; let atual = '';
    for (const palavra of palavras) {
      let resto = palavra;
      while (resto) {
        const candidato = atual ? `${atual} ${resto}` : resto;
        if (candidato.length <= limite) { atual = candidato; resto = ''; }
        else if (!atual) { linhas.push(resto.slice(0, limite)); resto = resto.slice(limite); }
        else { linhas.push(atual); atual = ''; }
      }
    }
    if (atual) linhas.push(atual);
    if (linhas.length <= maximoDeLinhas) return linhas;
    const mantidas = linhas.slice(0, maximoDeLinhas);
    const ultima = mantidas[mantidas.length - 1];
    mantidas[mantidas.length - 1] = ultima.length < limite ? ultima + RETICENCIAS : cortar(ultima + RETICENCIAS, limite);
    return mantidas;
  }
  function dataHora(iso, fimDoDiaSemHora) {
    const texto = String(iso ?? '').trim();
    const data = texto.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!data) return texto;
    const dataBr = `${data[3]}/${data[2]}/${data[1]}`;
    const hora = texto.match(/^\d{4}-\d{2}-\d{2}T(\d{2}):(\d{2})/);
    if (!hora) return dataBr;
    if (fimDoDiaSemHora && hora[1] === '23' && hora[2] === '59') return dataBr;
    return `${dataBr} · ${hora[1]}:${hora[2]}`;
  }
  function rotuloDoResponsavel(nome, registro) {
    const partes = String(nome ?? '').trim().split(/\s+/).filter(Boolean);
    const abreviado = !partes.length ? '' : partes.length === 1 ? partes[0].toUpperCase() : `${partes[0][0].toUpperCase()}. ${partes[partes.length - 1].toUpperCase()}`;
    const reg = String(registro ?? '').trim();
    return reg && abreviado ? `${abreviado} · ${reg}` : abreviado;
  }
  function frasesDeAlergicos(contem = [], podeConter = []) {
    const conhecido = codigo => ALERGENICOS[String(codigo).trim().toUpperCase()] || null;
    const nomes = codigos => [...new Set(codigos.map(c => (conhecido(c)?.[0] ?? String(c).trim()).toUpperCase()).filter(Boolean))].sort(comparar);
    const lista = n => (n.length === 1 ? n[0] : `${n.slice(0, -1).join(', ')} E ${n[n.length - 1]}`);
    const c = nomes(contem);
    const p = nomes(podeConter).filter(n => !c.includes(n));
    const contemGluten = contem.some(x => conhecido(x)?.[1] === true);
    const podeConterGluten = podeConter.some(x => conhecido(x)?.[1] === true);
    return [
      c.length ? `ALÉRGICOS: CONTÉM ${lista(c)}.` : null,
      p.length ? `ALÉRGICOS: PODE CONTER ${lista(p)}.` : null,
      contemGluten ? 'CONTÉM GLÚTEN.' : podeConterGluten ? 'PODE CONTER GLÚTEN.' : null,
    ].filter(Boolean);
  }
  function conteudo(dados, chaveDoFormato) {
    const formato = FORMATOS[chaveDoFormato];
    if (!formato) throw new Error('Formato de etiqueta desconhecido.');
    const limite = formato.limiteDaLinha;
    const conservacao = String(dados.conservacao || '').toUpperCase();
    // Congelado e descongelamento têm etiqueta própria; a segunda linha é sempre a validade.
    const [inicio, validade] = conservacao === 'CONGELADO' ? [ROTULOS.congeladoEm, ROTULOS.validade]
      : conservacao === 'DESCONGELAMENTO' ? [ROTULOS.descongelamento, ROTULOS.consumirAte] : [ROTULOS.manipulacao, ROTULOS.validade];
    return {
      cabecalho: cortar(String(dados.nomeDaUnidade || '').trim().toUpperCase(), limite),
      titulo: quebrar(String(dados.nomeDoProduto || '').trim().toUpperCase(), formato.limiteDoTitulo, 2),
      campos: [
        [inicio, dataHora(dados.manipuladoEmIso, false)],
        [validade, dataHora(dados.venceEmIso, true)],
        [ROTULOS.conservacao, cortar(CONSERVACOES[conservacao] || conservacao, limite)],
        [ROTULOS.lote, cortar(String(dados.codigoDoLote || '').trim(), limite)],
        [ROTULOS.responsavel, cortar(rotuloDoResponsavel(dados.responsavelNome, dados.responsavelRegistro), limite)],
      ],
      alergicos: frasesDeAlergicos(dados.alergenicos || [], dados.podeConter || []).flatMap(f => quebrar(f, limite, Infinity)),
      rodape: cortar(dados.normas || NORMA_FEDERAL, limite),
      avisos: avisos(conservacao, dados.aposDescongelar, dados.congeladoEmIso).flatMap(f => quebrar(f, limite, Infinity)),
    };
  }
  /** `72 H`, `1 DIA`, `3 DIAS`. */
  const prazo = p => (String(p.unidade).toUpperCase() === 'HORAS' ? `${p.quantidade} H` : p.quantidade === 1 ? '1 DIA' : `${p.quantidade} DIAS`);
  /** Congelado: o prazo depois de descongelar e não recongelar. Descongelamento: não recongelar e quando congelou. */
  function avisos(conservacao, aposDescongelar, congeladoEmIso) {
    const c = String(conservacao || '').toUpperCase();
    if (c === 'CONGELADO') return [aposDescongelar && aposDescongelar.quantidade > 0 ? `APÓS DESCONGELAR: ${prazo(aposDescongelar)} EM 0 A 5 °C.` : null, AVISO_NAO_RECONGELAR].filter(Boolean);
    if (c === 'DESCONGELAMENTO') return [AVISO_NAO_RECONGELAR, String(congeladoEmIso || '').trim() ? `CONGELADO EM ${dataHora(congeladoEmIso, true).split(' ·')[0]}.` : null].filter(Boolean);
    return [];
  }
  /** Prazo da regra DESCONGELAMENTO do produto, como sai em "após descongelar". */
  function aposDescongelarDoProduto(regras) {
    const r = regras?.DESCONGELAMENTO;
    const quantidade = Number(r?.quantidade);
    return Number.isInteger(quantidade) && quantidade > 0 && ['HORAS', 'DIAS'].includes(String(r.unidade).toUpperCase()) ? { quantidade, unidade: String(r.unidade).toUpperCase() } : null;
  }
  /** Alérgicos das fichas vigentes do produto (sem ficha, nenhum). */
  function alergicosDoProduto(fichas, insumosPorId) {
    const substituidas = new Set(fichas.map(f => f.substituiVersao).filter(Boolean));
    const usados = fichas.filter(f => !substituidas.has(f.id)).flatMap(f => f.insumoIds).map(id => insumosPorId.get(id)).filter(Boolean);
    const contem = [...new Set(usados.flatMap(i => i.alergenicos || []).map(c => String(c).toUpperCase()))].sort(comparar);
    const podeConter = [...new Set(usados.flatMap(i => i.podeConter || []).map(c => String(c).toUpperCase()))].filter(c => !contem.includes(c)).sort(comparar);
    return { alergenicos: contem, podeConter };
  }

  // ---- Data local do lote ----
  // Registro com fuso (Z ou ±hh:mm) vira a hora local da unidade; sem fuso, já é local.
  function isoLocal(valor, fuso) {
    const texto = String(valor ?? '').trim();
    if (!/(?:[Zz]|[+-]\d{2}:\d{2})$/.test(texto)) return texto;
    const data = new Date(texto);
    if (!Number.isFinite(data.getTime())) return texto;
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: fuso || 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(data).map(x => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}T${p.hour === '24' ? '00' : p.hour}:${p.minute}`;
  }

  // ---- PDF ----
  const PT_POR_MM = 72 / 25.4;
  const BASE_SCRIPT = (typeof document !== 'undefined' && document.currentScript?.src) || '';
  let carregando = null;
  function carregarPdfLib() {
    if (window.PDFLib) return Promise.resolve(window.PDFLib);
    if (carregando) return carregando;
    carregando = new Promise((ok, falha) => {
      const s = document.createElement('script');
      s.src = new URL('vendor/pdf-lib.min.js?v=0f9a5cad07', BASE_SCRIPT || location.href).href;
      s.onload = () => (window.PDFLib ? ok(window.PDFLib) : falha(new Error('Gerador de PDF indisponível.')));
      s.onerror = () => { carregando = null; falha(new Error('Não foi possível carregar o gerador de PDF.')); };
      document.head.append(s);
    });
    return carregando;
  }
  function limpar(fonte, texto) {
    let saida = '';
    for (const ch of String(texto ?? '')) { try { fonte.encodeText(ch); saida += ch; } catch { saida += ch === '−' ? '-' : '?'; } }
    return saida;
  }

  /**
   * Tamanhos de letra, em pontos, para uma etiqueta de altura h. O mesmo desenho
   * do app (pdf/EtiquetaEmPdf.kt): tudo diminui junto quando o conteúdo não cabe.
   */
  function medidas(c, largura, altura, larga) {
    const base = { cab: 6, tit: larga ? 12 : 10, rot: 5.5, val: 7.5, lote: 9, ale: 6, rod: 5 };
    const pad = Math.min(largura, altura) * 0.065;
    const necessario = base.cab * 1.4 + c.titulo.length * base.tit * 1.15 + 3 + 4 * base.val * 1.35 + base.lote * 1.35
      + c.alergicos.length * base.ale * 1.2 + (c.alergicos.length ? 2 : 0) + (c.avisos?.length || 0) * base.ale * 1.2 + (c.avisos?.length ? 1 : 0) + base.rod * 1.4;
    const escala = Math.max(0.55, Math.min(1, (altura - 2 * pad) / necessario));
    return { pad, ...Object.fromEntries(Object.entries(base).map(([k, v]) => [k, v * escala])) };
  }

  /** Lado do QR na etiqueta, em pontos: um terço da altura útil, nunca menos de 11 mm (leitura pelo celular). */
  const ladoDoQr = (largura, altura) => Math.max(11 * PT_POR_MM, Math.min(largura * 0.3, (altura - 2 * Math.min(largura, altura) * 0.065) * 0.45));

  function desenhar(PDFLib, pagina, fontes, c, x, y, largura, altura, larga, qr = null) {
    const { normal, negrito } = fontes;
    const tinta = PDFLib.rgb(0, 0, 0), cinza = PDFLib.rgb(0.3, 0.3, 0.3);
    const m = medidas(c, largura, altura, larga);
    // O QR fica no canto de baixo à direita; o texto usa a largura que sobra.
    const lado = qr ? ladoDoQr(largura, altura) : 0;
    const esquerda = x + m.pad, util = largura - 2 * m.pad - (qr ? lado + 1.5 * PT_POR_MM : 0);
    if (qr) {
      const n = qr.length, modulo = lado / n, base = x + largura - m.pad - lado, chao = y + m.pad;
      qr.forEach((linha, i) => linha.forEach((escuro, j) => {
        if (escuro) pagina.drawRectangle({ x: base + j * modulo, y: chao + (n - 1 - i) * modulo, width: modulo, height: modulo, color: tinta });
      }));
    }
    let topo = y + altura - m.pad;
    const texto = (t, fonte, tam, cor, dx = 0) => {
      const limpo = limpar(fonte, t);
      const largo = fonte.widthOfTextAtSize(limpo, tam);
      const cabe = largo > util - dx ? tam * (util - dx) / largo : tam;
      pagina.drawText(limpo, { x: esquerda + dx, y: topo - cabe, size: cabe, font: fonte, color: cor });
    };
    texto(c.cabecalho, negrito, m.cab, cinza); topo -= m.cab * 1.4;
    for (const l of c.titulo) { texto(l, negrito, m.tit, tinta); topo -= m.tit * 1.15; }
    topo -= 1;
    pagina.drawLine({ start: { x: esquerda, y: topo }, end: { x: esquerda + util, y: topo }, thickness: 0.5, color: cinza });
    topo -= 2;
    const coluna = Math.max(...c.campos.map(([r]) => negrito.widthOfTextAtSize(limpar(negrito, r), m.rot))) + 4;
    c.campos.forEach(([rotulo, valor], i) => {
      const lote = rotulo === ROTULOS.lote, destaque = lote || i === 1;
      const tam = lote ? m.lote : m.val;
      const altLinha = tam * 1.35;
      pagina.drawText(limpar(negrito, rotulo), { x: esquerda, y: topo - altLinha + (altLinha - m.rot) / 2 - 0.5, size: m.rot, font: negrito, color: cinza });
      texto(valor, destaque ? negrito : normal, tam, tinta, coluna);
      topo -= altLinha;
    });
    if (c.avisos.length) { topo -= 1; for (const l of c.avisos) { texto(l, negrito, m.ale, tinta); topo -= m.ale * 1.2; } }
    if (c.alergicos.length) { topo -= 2; for (const l of c.alergicos) { texto(l, negrito, m.ale, tinta); topo -= m.ale * 1.2; } }
    const rodape = limpar(normal, c.rodape);
    pagina.drawText(rodape, { x: esquerda, y: y + m.pad, size: m.rod, font: normal, color: cinza });
  }

  /** PDF com as cópias: etiqueta avulsa = uma página por cópia; folha A4 = grade a partir da posição livre. */
  async function gerarPdf(conteudoDaEtiqueta, chaveDoFormato, copias, { posicaoInicial = 1, titulo = 'Etiqueta', urlDoQr = null } = {}) {
    return gerarPdfDeVarias([{ conteudo: conteudoDaEtiqueta, copias, urlDoQr }], chaveDoFormato, { posicaoInicial, titulo });
  }

  /**
   * Um PDF só com as etiquetas de vários lotes, na ordem pedida (Etiquetar e
   * reimpressão em lote): no rolo, uma página por etiqueta; na folha A4, a
   * grade continua de um lote para o outro.
   */
  async function gerarPdfDeVarias(itens, chaveDoFormato, { posicaoInicial = 1, titulo = 'Etiquetas' } = {}) {
    const formato = FORMATOS[chaveDoFormato];
    const PDFLib = await carregarPdfLib();
    const pdf = await PDFLib.PDFDocument.create();
    const fontes = { normal: await pdf.embedFont(PDFLib.StandardFonts.Helvetica), negrito: await pdf.embedFont(PDFLib.StandardFonts.HelveticaBold) };
    pdf.setTitle(limpar(fontes.normal, titulo)); pdf.setCreator('Bopra'); pdf.setProducer('Bopra'); pdf.setLanguage('pt-BR');
    const w = formato.larguraMm * PT_POR_MM, h = formato.alturaMm * PT_POR_MM, larga = formato.limiteDaLinha > 30;
    const etiquetas = itens.flatMap(item => {
      const qr = item.urlDoQr && window.BopraQr ? window.BopraQr.matriz(item.urlDoQr) : null;
      return Array.from({ length: item.copias }, () => ({ conteudo: item.conteudo, qr }));
    });
    if (porFolha(formato) === 1) {
      for (const e of etiquetas) desenhar(PDFLib, pdf.addPage([w, h]), fontes, e.conteudo, 0, 0, w, h, larga, e.qr);
    } else {
      const A4 = [210 * PT_POR_MM, 297 * PT_POR_MM];
      let pagina = null;
      etiquetas.forEach((e, i) => {
        const posicao = (posicaoInicial - 1 + i) % porFolha(formato);
        if (!pagina || posicao === 0) pagina = pdf.addPage(A4);
        const col = posicao % formato.colunas, lin = Math.floor(posicao / formato.colunas);
        const x = (formato.margemEsquerdaMm + col * formato.passoHorizontalMm) * PT_POR_MM;
        const topoMm = formato.margemSuperiorMm + lin * formato.passoVerticalMm;
        desenhar(PDFLib, pagina, fontes, e.conteudo, x, A4[1] - (topoMm + formato.alturaMm) * PT_POR_MM, w, h, larga, e.qr);
      });
    }
    return pdf.save({ useObjectStreams: false });
  }

  // ---- Visual (prévia e impressão) ----
  function etiquetaHtml(c, urlDoQr = null) {
    const qr = urlDoQr && window.BopraQr ? `<div class="label-pdf-qr">${window.BopraQr.svg(urlDoQr, { rotulo: 'QR do lote', margem: 0 })}</div>` : '';
    return `${qr}<div class="label-pdf-cab">${esc(c.cabecalho)}</div>${c.titulo.map(l => `<div class="label-pdf-tit">${esc(l)}</div>`).join('')}<hr>
      <dl>${c.campos.map(([r, v], i) => `<div class="${r === ROTULOS.lote ? 'is-lote' : i === 1 ? 'is-val' : ''}"><dt>${esc(r)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      ${c.avisos?.length ? `<p class="label-pdf-ale">${c.avisos.map(esc).join(' ')}</p>` : ''}${c.alergicos.length ? `<p class="label-pdf-ale">${c.alergicos.map(esc).join(' ')}</p>` : ''}<div class="label-pdf-rod">${esc(c.rodape)}</div>`;
  }
  const CSS_ETIQUETA = '.label-pdf{box-sizing:border-box;overflow:hidden;background:#fff;color:#000;font-family:Arial,Helvetica,sans-serif;line-height:1.15;display:flex;flex-direction:column}'
    + '.label-pdf hr{border:0;border-top:.2mm solid #555;margin:.6mm 0}.label-pdf dl{margin:0}.label-pdf dl>div{display:flex;gap:1.2mm;align-items:baseline}'
    + '.label-pdf dt{font-weight:700;color:#444;flex:none;min-width:15mm;white-space:nowrap}.label-pdf dd{margin:0;min-width:0;overflow-wrap:anywhere}.label-pdf .is-lote dd,.label-pdf .is-val dd{font-weight:700}'
    + '.label-pdf{position:relative}.label-pdf-qr{position:absolute;right:var(--label-pad);bottom:var(--label-pad);width:var(--label-qr);height:var(--label-qr)}.label-pdf-qr svg{display:block;width:100%;height:100%}'
    + '.label-pdf.com-qr>:not(.label-pdf-qr){margin-right:calc(var(--label-qr) + 1.5mm)}'
    + '.label-pdf-cab{font-weight:700;color:#444}.label-pdf-tit{font-weight:700}.label-pdf-ale{font-weight:700;margin:.6mm 0 0}.label-pdf-rod{margin-top:auto;color:#444}';
  function estiloDoFormato(f, seletor) {
    // Etiqueta estreita divide a largura com o QR: a letra diminui um pouco, como no PDF, para nada ser cortado.
    const larga = f.limiteDaLinha > 30, k = (f.alturaMm < 39 ? 0.92 : 1) * (larga ? 1 : 0.86);
    const pad = Math.min(f.larguraMm, f.alturaMm) * 0.065, qr = Math.max(11, Math.min(f.larguraMm * 0.3, (f.alturaMm - 2 * pad) * 0.45));
    return `${seletor}{width:${f.larguraMm}mm;height:${f.alturaMm}mm;padding:${pad.toFixed(2)}mm;font-size:${(7.5 * k).toFixed(2)}pt;--label-pad:${pad.toFixed(2)}mm;--label-qr:${qr.toFixed(2)}mm}`
      + `${seletor} .label-pdf-cab{font-size:${(6 * k).toFixed(2)}pt}${seletor} .label-pdf-tit{font-size:${((larga ? 12 : 10) * k).toFixed(2)}pt}`
      + `${seletor} dt{font-size:${(5.5 * k).toFixed(2)}pt}${seletor} .is-lote dd{font-size:${(9 * k).toFixed(2)}pt}${seletor} .label-pdf-ale{font-size:${(6 * k).toFixed(2)}pt}${seletor} .label-pdf-rod{font-size:${(5 * k).toFixed(2)}pt}`;
  }

  function imprimirHtml(c, chaveDoFormato, copias, posicaoInicial = 1, urlDoQr = null) {
    imprimirHtmlDeVarias([{ conteudo: c, copias, urlDoQr }], chaveDoFormato, posicaoInicial);
  }

  /** Versão de impressão do navegador com as etiquetas de vários lotes, na ordem pedida. */
  function imprimirHtmlDeVarias(itens, chaveDoFormato, posicaoInicial = 1) {
    const etiquetas = itens.flatMap(item => Array.from({ length: item.copias }, () => item));
    const classe = item => (item.urlDoQr && window.BopraQr ? 'label-pdf com-qr' : 'label-pdf');
    const f = FORMATOS[chaveDoFormato];
    document.getElementById('label-print-style')?.remove();
    const estilo = document.createElement('style'); estilo.id = 'label-print-style';
    const avulsa = porFolha(f) === 1;
    estilo.textContent = `${CSS_ETIQUETA}${estiloDoFormato(f, '#print-root .label-pdf')}`
      + '#print-root .label-sheet{position:relative;break-after:page;overflow:hidden}#print-root .label-sheet:last-child{break-after:auto}'
      + (avulsa ? `#print-root .label-sheet{width:${f.larguraMm}mm;height:${f.alturaMm}mm}@media print{@page{size:${f.larguraMm}mm ${f.alturaMm}mm;margin:0}}`
        : `#print-root .label-sheet{width:210mm;height:297mm}#print-root .label-sheet .label-pdf{position:absolute}@media print{@page{size:A4;margin:0}}`);
    document.head.append(estilo);
    let raiz = document.getElementById('print-root');
    if (!raiz) { raiz = document.createElement('div'); raiz.id = 'print-root'; document.body.append(raiz); }
    const folhas = [];
    if (avulsa) for (const e of etiquetas) folhas.push(`<div class="label-sheet"><div class="${classe(e)}">${etiquetaHtml(e.conteudo, e.urlDoQr)}</div></div>`);
    else {
      let atual = null;
      etiquetas.forEach((e, i) => {
        const pos = (posicaoInicial - 1 + i) % porFolha(f);
        if (!atual || pos === 0) { atual = []; folhas.push(atual); }
        const col = pos % f.colunas, lin = Math.floor(pos / f.colunas);
        atual.push(`<div class="${classe(e)}" style="left:${(f.margemEsquerdaMm + col * f.passoHorizontalMm).toFixed(2)}mm;top:${(f.margemSuperiorMm + lin * f.passoVerticalMm).toFixed(2)}mm">${etiquetaHtml(e.conteudo, e.urlDoQr)}</div>`);
      });
      for (let i = 0; i < folhas.length; i++) folhas[i] = `<div class="label-sheet">${folhas[i].join('')}</div>`;
    }
    raiz.innerHTML = `<div class="label-print" lang="pt-BR">${folhas.join('')}</div>`;
    const limparEstilo = () => { estilo.remove(); window.removeEventListener('afterprint', limparEstilo); };
    window.addEventListener('afterprint', limparEstilo);
    window.print();
  }

  // ---- Integração com o portal ----
  const MOTIVOS_DE_REIMPRESSAO = Object.freeze([
    { value: 'ETIQUETA_DANIFICADA', label: 'Etiqueta danificada' },
    { value: 'ETIQUETA_DESCOLOU', label: 'Etiqueta descolou' },
    { value: 'FRACIONAMENTO', label: 'Fracionamento do lote' },
    { value: 'ERRO_DE_IMPRESSAO', label: 'Falha na impressão' },
    { value: 'OUTRO', label: 'Outro' },
  ]);
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)));
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

  function create({ api, dialog, getAccount, getData, saveChange, toast }) {
    const demo = () => !getAccount();
    const chaveDoLote = lote => lote._recordId || lote.id;

    /** Só lote ativo tem etiqueta; na conta, só quem grava validades na unidade. */
    function pode(lote) {
      if (!lote || lote.status === 'Baixado') return false;
      if (demo()) return true;
      const conta = getAccount();
      return Boolean(lote._recordId && conta.writeModules?.validades === true
        && (!conta.writeUnitsByModule?.validades || conta.writeUnitsByModule.validades.includes(lote._unitId)));
    }

    /** O que a etiqueta precisa, a partir do snapshot do portal. */
    function dadosDoLote(lote) {
      const data = getData();
      const unidade = (data.units || []).find(u => u.id === lote._unitId || u.name === lote.unit);
      const produto = (data.products || []).find(p => p._recordId && p._recordId === lote._produtoId);
      const fichas = (data.fichas || []).filter(f => f._unitId === lote._unitId && lote._produtoId
        && (f._produtoId === lote._produtoId || (produto && produto._fichaId === f.id)) && !f.archived)
        .map(f => ({ id: f.id, substituiVersao: f.replaces || null, insumoIds: (f.ingredients || []).map(i => i.insumoId).filter(Boolean) }));
      const insumos = new Map((data.insumos || []).map(i => [i._recordId || i.id, { alergenicos: i.allergens || [], podeConter: i.mayContain || [] }]));
      const fuso = lote.timeZone || unidade?.timeZone || 'America/Sao_Paulo';
      return {
        nomeDaUnidade: lote.unit || unidade?.name || '',
        nomeDoProduto: lote.product || '',
        codigoDoLote: lote.id || '',
        manipuladoEmIso: isoLocal(lote._manipuladoEmIso || lote.prepared, fuso),
        venceEmIso: isoLocal(lote._venceEmIso || lote.expires, fuso),
        conservacao: lote._conservacao || 'RESFRIADO',
        responsavelNome: lote.owner && lote.owner !== '—' ? lote.owner : '',
        responsavelRegistro: lote._autorRegistro || null,
        ...alergicosDoProduto(fichas, insumos),
        normas: normasPara(unidade?.stateCode),
        aposDescongelar: aposDescongelarDoProduto(produto?._regras),
        congeladoEmIso: lote._congeladoEmIso ? isoLocal(lote._congeladoEmIso, fuso) : null,
      };
    }

    function abrir(chave) {
      const lote = (getData().lots || []).find(l => chaveDoLote(l) === chave);
      if (!pode(lote)) { toast('Este lote não está disponível para etiqueta.'); return; }
      const dados = dadosDoLote(lote);
      // QR do lote (/l/<id>, site/l/): sem login mostra o que a etiqueta imprime; com login, quem etiquetou.
      const urlDoQr = lote._recordId ? `${location.origin}/l/${lote._recordId}` : null;
      const jaImpressas = Number(lote._etiquetas) || 0;
      const reimpressao = jaImpressas > 0;
      // C1: o id do movimento nasce quando o formulário abre; repetir não duplica o registro.
      const movimentoId = uuid(); let movimentoGravado = false; let em = null;
      if (dialog.open) dialog.close();
      dialog.classList.add('label-dialog'); dialog.addEventListener('close', () => dialog.classList.remove('label-dialog'), { once: true });
      const opcoes = Object.entries(FORMATOS).map(([k, f]) => `<option value="${k}">${esc(f.rotulo)}</option>`).join('');
      dialog.innerHTML = `<div class="dialog-head"><div><span>LOTE ${esc(lote.id)}</span><h2 id="dialog-title">Etiqueta do lote</h2></div><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Fechar">×</button></div>
        <form class="dialog-form" data-label-form novalidate>
          <p class="label-dialog-lead"><b>${esc(lote.product)}</b> · ${esc(lote.unit)}${reimpressao ? ` · ${plural(jaImpressas, 'etiqueta já impressa', 'etiquetas já impressas')}` : ''}</p>
          <div class="grid-two"><label class="field-label">Formato<select name="formato">${opcoes}</select></label>
          <label class="field-label">Cópias<input name="copias" type="number" min="1" max="200" step="1" value="1" required></label></div>
          <label class="field-label" data-label-posicao hidden>Primeira posição livre na folha<input name="posicao" type="number" min="1" step="1" value="1"></label>
          ${reimpressao ? `<label class="field-label">Motivo da reimpressão<select name="motivo" required><option value="">Selecione o motivo</option>${MOTIVOS_DE_REIMPRESSAO.map(m => `<option value="${m.value}">${esc(m.label)}</option>`).join('')}</select></label>` : ''}
          <div class="label-dialog-preview" aria-label="Prévia da etiqueta"><div class="label-pdf" data-label-preview role="img"></div></div>
          <p class="field-hint">${demo() ? 'Na prévia a emissão não é gravada.' : 'Cada PDF baixado ou impressão aberta fica no histórico do lote, com quem emitiu, quando e quantas cópias.'} A etiqueta sai em qualquer impressora que este computador já usa. O QR abre o lote no celular: sem login, o que a etiqueta imprime; com login da equipe, quem etiquetou.</p>
          <p class="field-error" role="alert" tabindex="-1" data-label-error hidden></p>
          <div class="dialog-actions"><button type="button" class="button button-secondary" data-action="close-dialog">Cancelar</button><button type="button" class="button button-secondary" data-label-print>Imprimir</button><button type="submit" class="button button-primary">Baixar PDF</button></div>
        </form>`;
      const form = dialog.querySelector('[data-label-form]'), erro = dialog.querySelector('[data-label-error]');
      const previa = dialog.querySelector('[data-label-preview]'), campoPosicao = dialog.querySelector('[data-label-posicao]');
      let estiloPrevia = document.getElementById('label-preview-style');
      if (!estiloPrevia) { estiloPrevia = document.createElement('style'); estiloPrevia.id = 'label-preview-style'; document.head.append(estiloPrevia); }
      const atualizar = () => {
        const chaveF = form.elements.formato.value, f = FORMATOS[chaveF];
        const c = conteudo(dados, chaveF);
        estiloPrevia.textContent = CSS_ETIQUETA + estiloDoFormato(f, '.label-dialog-preview .label-pdf');
        previa.innerHTML = etiquetaHtml(c, urlDoQr);
        previa.classList.toggle('com-qr', Boolean(urlDoQr && window.BopraQr));
        previa.setAttribute('aria-label', `Prévia: ${[...c.titulo, ...c.campos.map(([r, v]) => `${r} ${v}`), ...c.avisos, ...c.alergicos].join(', ')}`);
        campoPosicao.hidden = porFolha(f) === 1;
        form.elements.posicao.max = String(porFolha(f));
        if (porFolha(f) > 1 && Number(form.elements.copias.value) === 1 && form.dataset.copiasTocadas !== 'sim') form.elements.copias.value = String(porFolha(f));
        if (porFolha(f) === 1 && form.dataset.copiasTocadas !== 'sim') form.elements.copias.value = '1';
        return c;
      };
      form.elements.formato.addEventListener('change', atualizar);
      form.elements.copias.addEventListener('input', () => { form.dataset.copiasTocadas = 'sim'; });
      atualizar();
      const mostrar = m => { erro.textContent = m; erro.hidden = false; erro.focus(); };

      function lerEscolha() {
        const chaveF = form.elements.formato.value, f = FORMATOS[chaveF];
        const copias = Number(form.elements.copias.value);
        if (!Number.isInteger(copias) || copias < 1 || copias > 200) throw new Error('Informe de 1 a 200 cópias.');
        const posicao = porFolha(f) > 1 ? Number(form.elements.posicao.value) : 1;
        if (!Number.isInteger(posicao) || posicao < 1 || posicao > porFolha(f)) throw new Error(`A posição livre vai de 1 a ${porFolha(f)}.`);
        const motivo = reimpressao ? form.elements.motivo.value : '';
        if (reimpressao && !motivo) throw new Error('Escolha o motivo da reimpressão.');
        return { chaveF, f, copias, posicao, motivo };
      }

      async function registrar({ f, copias, motivo }) {
        if (demo()) return;
        const conta = getAccount();
        em ??= Date.now();
        const motivoTexto = MOTIVOS_DE_REIMPRESSAO.find(m => m.value === motivo)?.label;
        const detalhe = [motivoTexto || 'Etiqueta em PDF', plural(copias, 'cópia', 'cópias'), f.rotulo].join(' · ');
        if (!movimentoGravado) {
          const corpo = { id: movimentoId, loteId: lote._recordId, unidadeId: lote._unitId, tipo: reimpressao ? 'REIMPRESSAO' : 'ETIQUETA_EMITIDA', detalhe,
            temperatura: null, autorId: conta.id, autorNome: conta.name, emMillis: em, latitude: null, longitude: null };
          const changeId = uuid();
          const r = await api.saveChange({ id: changeId, entidade: 'movimento_de_lote', registroId: movimentoId, tipo: 'criacao', corpo: JSON.stringify(corpo), criadaEmMillis: em, versaoBase: 0 });
          const aceito = Array.isArray(r?.aceitos) && r.aceitos.includes(changeId);
          if (!aceito) throw new Error('O PDF saiu, mas o registro da emissão não foi aceito. Tente de novo.');
          movimentoGravado = true;
        }
        await saveChange({ entity: 'lote', recordId: lote._recordId, type: 'atualizacao', version: lote._version,
          body: { unidadeId: lote._unitId, etiquetasImpressas: jaImpressas + copias },
          success: `${plural(copias, 'etiqueta registrada', 'etiquetas registradas')} no lote ${lote.id}.` });
      }

      async function emitir(comoImpressao) {
        erro.hidden = true;
        let escolha; try { escolha = lerEscolha(); } catch (e) { mostrar(e.message); return; }
        const botoes = [...form.querySelectorAll('button')]; botoes.forEach(b => { b.disabled = true; });
        try {
          const c = conteudo(dados, escolha.chaveF);
          if (comoImpressao) { dialog.close(); imprimirHtml(c, escolha.chaveF, escolha.copias, escolha.posicao, urlDoQr); }
          else {
            const bytes = await gerarPdf(c, escolha.chaveF, escolha.copias, { posicaoInicial: escolha.posicao, titulo: `Etiqueta ${lote.id}`, urlDoQr });
            const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
            const a = document.createElement('a'); a.href = url; a.download = `etiqueta-${String(lote.id).replace(/[^\w-]+/g, '')}-${escolha.chaveF.toLowerCase()}.pdf`;
            document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10_000);
          }
          await registrar(escolha);
          if (dialog.open) dialog.close();
          if (demo()) toast(comoImpressao ? 'Impressão aberta. Na prévia a emissão não é gravada.' : 'PDF da etiqueta pronto. Na prévia a emissão não é gravada.');
        } catch (e) {
          if (!dialog.open) { toast(e.message || 'Não foi possível registrar a etiqueta.', 'error'); return; }
          mostrar(e.message || 'Não foi possível gerar a etiqueta.');
        } finally { botoes.forEach(b => { b.disabled = false; }); }
      }
      form.addEventListener('submit', e => { e.preventDefault(); void emitir(false); });
      dialog.querySelector('[data-label-print]').addEventListener('click', () => void emitir(true));
      dialog.showModal(); form.elements.formato.focus();
    }

    /**
     * Registra a emissão de um lote sem recarregar o portal (Etiquetar e
     * reimpressão em lote): movimento com motivo e cópias e o total de
     * etiquetasImpressas. Quem chama recarrega uma vez no fim.
     */
    async function registrarEmissao(lote, { copias, rotuloDoFormato, motivo = '' }) {
      const conta = getAccount();
      if (!conta) return;
      const jaImpressas = Number(lote._etiquetas) || 0, reimpressao = jaImpressas > 0, em = Date.now();
      if (reimpressao && !motivo) throw new Error(`Escolha o motivo da reimpressão do lote ${lote.id}.`);
      const motivoTexto = MOTIVOS_DE_REIMPRESSAO.find(m => m.value === motivo)?.label;
      const detalhe = [motivoTexto || 'Etiqueta em PDF', plural(copias, 'cópia', 'cópias'), rotuloDoFormato].join(' · ');
      const movimentoId = uuid(), mudanca = uuid();
      const corpo = { id: movimentoId, loteId: lote._recordId, unidadeId: lote._unitId, tipo: reimpressao ? 'REIMPRESSAO' : 'ETIQUETA_EMITIDA', detalhe,
        temperatura: null, autorId: conta.id, autorNome: conta.name, emMillis: em, latitude: null, longitude: null };
      let r = await api.saveChange({ id: mudanca, entidade: 'movimento_de_lote', registroId: movimentoId, tipo: 'criacao', corpo: JSON.stringify(corpo), criadaEmMillis: em, versaoBase: 0 });
      if (!(Array.isArray(r?.aceitos) && r.aceitos.includes(mudanca))) throw new Error(`O registro da etiqueta do lote ${lote.id} não foi aceito.`);
      const total = uuid();
      r = await api.saveChange({ id: total, entidade: 'lote', registroId: lote._recordId, tipo: 'atualizacao', versaoBase: lote._version, criadaEmMillis: em,
        corpo: JSON.stringify({ unidadeId: lote._unitId, etiquetasImpressas: jaImpressas + copias }) });
      if (!(Array.isArray(r?.aceitos) && r.aceitos.includes(total))) throw new Error(`A contagem de etiquetas do lote ${lote.id} não foi aceita.`);
    }

    /** URL do QR do lote (/l/<id>, site/l/). */
    const urlDoQr = lote => (lote._recordId ? `${location.origin}/l/${lote._recordId}` : null);

    return { pode, abrir, dadosDoLote, registrarEmissao, urlDoQr };
  }

  window.BopraEtiquetas = Object.freeze({
    create, gerarPdf, gerarPdfDeVarias, imprimirHtml, imprimirHtmlDeVarias, MOTIVOS_DE_REIMPRESSAO,
    regras: Object.freeze({ FORMATOS, ROTULOS, CONSERVACOES, ALERGENICOS, cortar, quebrar, dataHora, rotuloDoResponsavel, frasesDeAlergicos, conteudo, avisos, aposDescongelarDoProduto, alergicosDoProduto, normasPara, isoLocal }),
  });
})();
