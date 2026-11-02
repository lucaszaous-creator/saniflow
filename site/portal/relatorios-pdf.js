// Relatórios do portal em PDF e em versão de impressão.
// O mesmo documento (título, cabeçalho e tabelas) vira PDF (pdf-lib, carregado
// só quando alguém pede) ou HTML de impressão. Nada sai do navegador: os dados
// são os que o portal já mostrou à pessoa logada.
(function () {
  'use strict';
  const A4 = [595.28, 841.89];
  const M = { esq: 40, dir: 40, topo: 44, base: 52 };
  const COR = { tinta: [11, 19, 36], cinza: [85, 96, 122], linha: [227, 228, 234], fundo: [246, 245, 240], cobalto: [29, 78, 216], alerta: [180, 35, 24] };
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
  const BASE_SCRIPT = document.currentScript?.src || '';

  const rgb = (PDFLib, c) => PDFLib.rgb(c[0] / 255, c[1] / 255, c[2] / 255);

  // As fontes padrão do PDF usam WinAnsi: cobrem os acentos do português e do
  // espanhol e o sinal de grau. O que não couber vira um equivalente simples.
  const TROCAS = { '→': '->', '←': '<-', '↗': '', '≤': '<=', '≥': '>=', '✓': 'ok', '•': '-', '–': '-', '—': '-', ' ': ' ', ' ': ' ' };
  function limpar(fonte, texto) {
    let saida = '';
    for (const ch of String(texto ?? '')) {
      const troca = TROCAS[ch];
      if (troca !== undefined) { saida += troca; continue; }
      try { fonte.encodeText(ch); saida += ch; } catch { saida += '?'; }
    }
    return saida.replace(/\s+/g, ' ').trim();
  }
  function quebrar(fonte, texto, tamanho, largura) {
    const palavras = String(texto).split(' ');
    const linhas = []; let atual = '';
    for (const p of palavras) {
      const tentativa = atual ? atual + ' ' + p : p;
      if (fonte.widthOfTextAtSize(tentativa, tamanho) <= largura || !atual) { atual = tentativa; continue; }
      linhas.push(atual); atual = p;
    }
    if (atual) linhas.push(atual);
    // Palavra maior que a coluna: corta por caracteres.
    return linhas.flatMap((l) => {
      if (fonte.widthOfTextAtSize(l, tamanho) <= largura) return [l];
      const partes = []; let pedaco = '';
      for (const ch of l) { if (fonte.widthOfTextAtSize(pedaco + ch, tamanho) > largura && pedaco) { partes.push(pedaco); pedaco = ch; } else pedaco += ch; }
      if (pedaco) partes.push(pedaco);
      return partes;
    });
  }

  async function gerarPdf(doc) {
    const PDFLib = await carregarPdfLib();
    const pdf = await PDFLib.PDFDocument.create();
    const normal = await pdf.embedFont(PDFLib.StandardFonts.Helvetica);
    const negrito = await pdf.embedFont(PDFLib.StandardFonts.HelveticaBold);
    pdf.setTitle(limpar(normal, doc.titulo));
    pdf.setSubject(limpar(normal, doc.subtitulo || doc.titulo));
    pdf.setAuthor(limpar(normal, doc.organizacao || 'Bopra'));
    pdf.setCreator('Bopra');
    pdf.setProducer('Bopra');
    pdf.setLanguage('pt-BR');
    pdf.setKeywords(['Bopra', 'boas práticas', doc.tipo || 'relatório'].map((k) => limpar(normal, k)));
    let marca = null;
    try {
      const resposta = await fetch(new URL('../brand/bopra-mark.png', BASE_SCRIPT || location.href));
      if (resposta.ok) marca = await pdf.embedPng(await resposta.arrayBuffer());
    } catch { /* sem o símbolo, o cabeçalho fica só com o nome */ }

    // Identidade da consultoria (Configurações): quando existe, o cabeçalho é
    // dela, e o Bopra aparece só no rodapé. Logo inválido não impede o PDF.
    const identidade = doc.identidade && doc.identidade.nomeDeExibicao ? doc.identidade : null;
    let logo = null;
    if (identidade && doc.logo?.bytes) {
      try { logo = doc.logo.mime === 'image/png' ? await pdf.embedPng(doc.logo.bytes) : await pdf.embedJpg(doc.logo.bytes); }
      catch { logo = null; }
    }
    const largura = A4[0] - M.esq - M.dir;
    let pagina; let y;
    const paginas = [];
    function cabecalho() {
      pagina = pdf.addPage(A4); paginas.push(pagina);
      y = A4[1] - M.topo;
      if (identidade) {
        let x = M.esq;
        if (logo) {
          const escala = Math.min(30 / logo.height, 110 / logo.width);
          const w = logo.width * escala, h = logo.height * escala;
          pagina.drawImage(logo, { x, y: y - 26 + (26 - h) / 2, width: w, height: h });
          x += w + 10;
        }
        pagina.drawText(limpar(negrito, identidade.nomeDeExibicao), { x, y: y - 11, size: 11.5, font: negrito, color: rgb(PDFLib, COR.tinta) });
        const linha = limpar(normal, [identidade.registro, identidade.contato].filter(Boolean).join(' · '));
        if (linha) pagina.drawText(linha, { x, y: y - 24, size: 8.5, font: normal, color: rgb(PDFLib, COR.cinza) });
        y -= 34;
      } else {
        if (marca) pagina.drawImage(marca, { x: M.esq, y: y - 20, width: 22, height: 22 });
        pagina.drawText('bopra', { x: M.esq + (marca ? 28 : 0), y: y - 16, size: 17, font: negrito, color: rgb(PDFLib, COR.tinta) });
        const org = limpar(normal, doc.organizacao || '');
        if (org) pagina.drawText(org, { x: A4[0] - M.dir - normal.widthOfTextAtSize(org, 9), y: y - 12, size: 9, font: normal, color: rgb(PDFLib, COR.cinza) });
        y -= 30;
      }
      pagina.drawLine({ start: { x: M.esq, y }, end: { x: A4[0] - M.dir, y }, thickness: 0.8, color: rgb(PDFLib, COR.linha) });
      y -= 22;
    }
    function espaco(altura) { if (y - altura < M.base) cabecalho(); }

    cabecalho();
    for (const l of quebrar(negrito, limpar(negrito, doc.titulo), 18, largura)) { pagina.drawText(l, { x: M.esq, y, size: 18, font: negrito, color: rgb(PDFLib, COR.tinta) }); y -= 22; }
    for (const [rotulo, valor] of doc.cabecalho || []) {
      const r = limpar(negrito, rotulo + ':'); const v = limpar(normal, valor);
      pagina.drawText(r, { x: M.esq, y, size: 9.5, font: negrito, color: rgb(PDFLib, COR.cinza) });
      pagina.drawText(v, { x: M.esq + negrito.widthOfTextAtSize(r, 9.5) + 5, y, size: 9.5, font: normal, color: rgb(PDFLib, COR.tinta) });
      y -= 14;
    }
    y -= 8;

    for (const secao of doc.secoes || []) {
      espaco(60);
      pagina.drawText(limpar(negrito, secao.titulo), { x: M.esq, y, size: 12.5, font: negrito, color: rgb(PDFLib, COR.tinta) }); y -= 8;
      if (secao.nota) { y -= 8; for (const l of quebrar(normal, limpar(normal, secao.nota), 8.5, largura)) { pagina.drawText(l, { x: M.esq, y, size: 8.5, font: normal, color: rgb(PDFLib, COR.cinza) }); y -= 11; } y += 3; }
      y -= 6;
      // Seção de texto corrido (cláusulas de proposta ou contrato): parágrafos em vez de tabela.
      if (Array.isArray(secao.paragrafos)) {
        y -= 6;
        for (const p of secao.paragrafos) {
          for (const l of quebrar(normal, limpar(normal, p), 9.5, largura)) { espaco(16); pagina.drawText(l, { x: M.esq, y, size: 9.5, font: normal, color: rgb(PDFLib, COR.tinta) }); y -= 13; }
          y -= 6;
        }
        y -= 10;
        continue;
      }
      const soma = secao.colunas.reduce((s, c) => s + (c.largura || 1), 0);
      const larguras = secao.colunas.map((c) => ((c.largura || 1) / soma) * largura);
      const linhaTabela = (celulas, { titulo = false, destaque = false } = {}) => {
        const fonte = titulo ? negrito : normal; const tam = titulo ? 7.5 : 8.5;
        const quebradas = celulas.map((c, i) => quebrar(fonte, limpar(fonte, titulo ? String(c).toUpperCase() : c), tam, larguras[i] - 8));
        const altura = Math.max(...quebradas.map((q) => q.length)) * (tam + 3) + 8;
        if (!titulo) espaco(altura);
        if (titulo) pagina.drawRectangle({ x: M.esq, y: y - altura + 4, width: largura, height: altura, color: rgb(PDFLib, COR.fundo) });
        let x = M.esq;
        quebradas.forEach((linhas, i) => {
          linhas.forEach((l, j) => pagina.drawText(l, { x: x + 4, y: y - 6 - j * (tam + 3), size: tam, font: fonte,
            color: rgb(PDFLib, destaque && secao.colunaDestaque === i ? COR.alerta : titulo ? COR.cinza : COR.tinta) }));
          x += larguras[i];
        });
        y -= altura;
        pagina.drawLine({ start: { x: M.esq, y: y + 4 }, end: { x: M.esq + largura, y: y + 4 }, thickness: 0.5, color: rgb(PDFLib, COR.linha) });
      };
      espaco(40);
      linhaTabela(secao.colunas.map((c) => c.titulo), { titulo: true });
      if (!secao.linhas.length) {
        pagina.drawText(limpar(normal, secao.vazio || 'Nenhum registro no período.'), { x: M.esq + 4, y: y - 8, size: 8.5, font: normal, color: rgb(PDFLib, COR.cinza) }); y -= 20;
      }
      for (const linha of secao.linhas) {
        const pagAntes = pagina;
        linhaTabela(linha.celulas || linha, { destaque: Boolean(linha.destaque) });
        if (pagina !== pagAntes) { /* quebra de página já repetiu o cabeçalho do documento */ }
      }
      y -= 16;
    }

    // Assinatura (registro de treinamento): declaração, linha e quem assina.
    if (doc.assinatura?.nome) {
      const a = doc.assinatura;
      const declaracao = a.declaracao ? quebrar(normal, limpar(normal, a.declaracao), 9.5, largura) : [];
      espaco(declaracao.length * 13 + 78);
      for (const l of declaracao) { pagina.drawText(l, { x: M.esq, y, size: 9.5, font: normal, color: rgb(PDFLib, COR.tinta) }); y -= 13; }
      y -= 40;
      pagina.drawLine({ start: { x: M.esq, y }, end: { x: M.esq + 240, y }, thickness: 0.8, color: rgb(PDFLib, COR.tinta) });
      y -= 13;
      pagina.drawText(limpar(negrito, a.nome), { x: M.esq, y, size: 10, font: negrito, color: rgb(PDFLib, COR.tinta) });
      const apoio = limpar(normal, [a.papel, a.registro].filter(Boolean).join(' · '));
      if (apoio) { y -= 12; pagina.drawText(apoio, { x: M.esq, y, size: 8.5, font: normal, color: rgb(PDFLib, COR.cinza) }); }
      y -= 16;
    }

    // Duas assinaturas lado a lado (proposta e contrato): linha, nome e papel.
    if (Array.isArray(doc.assinaturas) && doc.assinaturas.length) {
      espaco(110);
      y -= 46;
      const col = (largura - 30) / 2;
      doc.assinaturas.slice(0, 2).forEach((a, i) => {
        const x = M.esq + i * (col + 30);
        pagina.drawLine({ start: { x, y }, end: { x: x + col, y }, thickness: 0.8, color: rgb(PDFLib, COR.tinta) });
        const nomes = quebrar(negrito, limpar(negrito, a.nome || ''), 10, col).slice(0, 2);
        nomes.forEach((l, j) => pagina.drawText(l, { x, y: y - 13 - j * 12, size: 10, font: negrito, color: rgb(PDFLib, COR.tinta) }));
        const papel = limpar(normal, a.papel || '');
        if (papel) pagina.drawText(papel, { x, y: y - 13 - nomes.length * 12, size: 8.5, font: normal, color: rgb(PDFLib, COR.cinza) });
      });
      y -= 50;
    }

    const total = paginas.length;
    const rodape = limpar(normal, `Emitido em ${doc.emitidoEm || ''}${doc.emitidoPor ? ' por ' + doc.emitidoPor : ''} pelo Bopra`);
    const rodapeProprio = identidade?.rodape ? limpar(normal, identidade.rodape) : '';
    paginas.forEach((p, i) => {
      if (rodapeProprio) p.drawText(rodapeProprio, { x: M.esq, y: 40, size: 8, font: normal, color: rgb(PDFLib, COR.tinta) });
      p.drawText(rodape, { x: M.esq, y: 28, size: 8, font: normal, color: rgb(PDFLib, COR.cinza) });
      const num = `Página ${i + 1} de ${total}`;
      p.drawText(num, { x: A4[0] - M.dir - normal.widthOfTextAtSize(num, 8), y: 28, size: 8, font: normal, color: rgb(PDFLib, COR.cinza) });
    });
    return pdf.save({ useObjectStreams: false });
  }

  async function baixarPdf(doc, nomeArquivo) {
    const bytes = await gerarPdf(doc);
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    const a = document.createElement('a');
    a.href = url; a.download = nomeArquivo; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  function htmlImpressao(doc) {
    const id = doc.identidade && doc.identidade.nomeDeExibicao ? doc.identidade : null;
    const logoUrl = id && doc.logo?.dataUrl && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(doc.logo.dataUrl) ? doc.logo.dataUrl : '';
    const cabeca = id
      ? `<header class="print-head print-head-identidade">${logoUrl ? `<img src="${logoUrl}" alt="" height="30">` : ''}<span><b>${esc(id.nomeDeExibicao)}</b>${[id.registro, id.contato].filter(Boolean).length ? `<small>${esc([id.registro, id.contato].filter(Boolean).join(' · '))}</small>` : ''}</span></header>`
      : `<header class="print-head"><img src="../brand/bopra-logotipo.svg" alt="Bopra" height="24"><span>${esc(doc.organizacao || '')}</span></header>`;
    return `<article class="print-doc" lang="pt-BR">
      ${cabeca}
      <h1>${esc(doc.titulo)}</h1>
      <dl class="print-meta">${(doc.cabecalho || []).map(([r, v]) => `<div><dt>${esc(r)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      ${(doc.secoes || []).map((s) => Array.isArray(s.paragrafos) ? `<section class="print-section"><h2>${esc(s.titulo)}</h2>${s.paragrafos.map((p) => `<p>${esc(p)}</p>`).join('')}</section>` : `<section class="print-section"><h2>${esc(s.titulo)}</h2>${s.nota ? `<p class="print-note">${esc(s.nota)}</p>` : ''}
        <table><thead><tr>${s.colunas.map((c) => `<th>${esc(c.titulo)}</th>`).join('')}</tr></thead>
        <tbody>${s.linhas.length ? s.linhas.map((l) => `<tr${l.destaque ? ' class="print-alert"' : ''}>${(l.celulas || l).map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${s.colunas.length}">${esc(s.vazio || 'Nenhum registro no período.')}</td></tr>`}</tbody></table></section>`).join('')}
      ${doc.assinatura?.nome ? `<section class="print-sign">${doc.assinatura.declaracao ? `<p>${esc(doc.assinatura.declaracao)}</p>` : ''}<div><b>${esc(doc.assinatura.nome)}</b><small>${esc([doc.assinatura.papel, doc.assinatura.registro].filter(Boolean).join(' · '))}</small></div></section>` : ''}
      <footer class="print-foot">${id?.rodape ? `<span>${esc(id.rodape)}</span>` : ''}Emitido em ${esc(doc.emitidoEm || '')}${doc.emitidoPor ? ` por ${esc(doc.emitidoPor)}` : ''} pelo Bopra</footer>
    </article>`;
  }
  // A versão de impressão fica em #print-root até a próxima tela do portal;
  // o CSS de impressão mostra só ela enquanto tiver conteúdo.
  function imprimir(doc) {
    let raiz = document.getElementById('print-root');
    if (!raiz) { raiz = document.createElement('div'); raiz.id = 'print-root'; document.body.append(raiz); }
    raiz.innerHTML = htmlImpressao(doc);
    window.print();
  }
  function limparImpressao() { const raiz = document.getElementById('print-root'); if (raiz) raiz.innerHTML = ''; }

  window.BopraRelatorios = { gerarPdf, baixarPdf, imprimir, limparImpressao, htmlImpressao };
})();
