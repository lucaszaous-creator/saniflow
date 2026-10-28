// Converte o <main> de uma página do site em Markdown, para assistentes de IA
// lerem o conteúdo sem o layout (padrão llms.txt: cada página em `.md`).
// Feito para o HTML deste site, que é escrito à mão ou gerado aqui: títulos,
// parágrafos, listas, tabelas, links, ênfase, details/summary.

const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»' };
const decodificar = texto => texto.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (inteiro, codigo) => {
  if (codigo[0] === '#') return String.fromCodePoint(codigo[1].toLowerCase() === 'x' ? parseInt(codigo.slice(2), 16) : Number(codigo.slice(1)));
  return ENTIDADES[codigo.toLowerCase()] ?? inteiro;
});

// Partes que não são conteúdo: scripts, ícones, formulários, navegação, o que é só decorativo.
const DESCARTAR = /<(script|style|svg|noscript|iframe|form|nav|button|template|select)\b[\s\S]*?<\/\1>/gi;
const BLOCO = new Set(['p', 'div', 'section', 'article', 'header', 'footer', 'figure', 'figcaption', 'details', 'aside', 'dl', 'dd', 'ul', 'ol', 'table', 'blockquote']);

// Fora do texto: o que é só decorativo e a navegação dentro do conteúdo (trilha, troca de idioma).
const SEM_CONTEUDO = /<([a-z0-9]+)\b[^>]*(?:\baria-hidden="true"|\bclass="[^"]*\b(?:breadcrumb|lang-switch|skip-link)\b[^"]*")[^>]*>/i;

function semDecorativos(html) {
  // Remove esses elementos com seu conteúdo, contando aninhamento da mesma tag.
  let saida = html;
  for (;;) {
    const abre = saida.match(SEM_CONTEUDO);
    if (!abre) return saida;
    const tag = abre[1].toLowerCase(), inicio = abre.index;
    if (/^(img|br|hr|input|span\/)$/.test(tag) || abre[0].endsWith('/>')) { saida = saida.slice(0, inicio) + saida.slice(inicio + abre[0].length); continue; }
    const padrao = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
    padrao.lastIndex = inicio + abre[0].length;
    let profundidade = 1, fim = saida.length;
    for (let m; (m = padrao.exec(saida));) {
      profundidade += m[1] ? -1 : 1;
      if (profundidade === 0) { fim = m.index + m[0].length; break; }
    }
    saida = saida.slice(0, inicio) + saida.slice(fim);
  }
}

export function markdownDeHtml(html, urlDaPagina) {
  const principal = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? html;
  let fonte = semDecorativos(principal.replace(/<!--[\s\S]*?-->/g, ''));
  for (let antes; antes !== fonte;) { antes = fonte; fonte = fonte.replace(DESCARTAR, ''); }

  let saida = '';
  const links = [], listas = [], celulas = [];
  let linha = null, linhaTemCabecalho = false, tabelaComCabecalho = false;
  const bloco = () => { saida = saida.replace(/[ \t]+$/, ''); if (!/\n\n$/.test(saida) && saida) saida += saida.endsWith('\n') ? '\n' : '\n\n'; };

  for (const [, fecha, nome, atributos, texto] of fonte.matchAll(/<(\/?)([a-zA-Z0-9]+)([^>]*)>|([^<]+)/g)) {
    if (texto !== undefined) {
      const limpo = decodificar(texto).replace(/\s+/g, ' ');
      if (limpo.trim() || (saida && !/[\s(\[]$/.test(saida))) saida += limpo;
      continue;
    }
    const tag = nome.toLowerCase();
    if (/^h[1-6]$/.test(tag)) {
      bloco();
      if (!fecha) saida += '#'.repeat(Number(tag[1])) + ' ';
      continue;
    }
    if (tag === 'br') { saida += '\n'; continue; }
    // Trechos inline vizinhos (a assinatura é feita de <span>s) não se colam.
    if (tag === 'span' && !fecha && saida && !/[\s(\[]$/.test(saida)) { saida += ' · '; continue; }
    if (tag === 'strong' || tag === 'b') { saida += '**'; continue; }
    if (tag === 'em') { saida += '_'; continue; }
    // Termo de glossário (<dt>) vira subtítulo, para a definição ser citável sozinha.
    if (tag === 'dt') { bloco(); if (!fecha) saida += '### '; continue; }
    if (tag === 'summary') { if (fecha) saida += '**'; else { bloco(); saida += '**'; } continue; }
    if (tag === 'a') {
      if (!fecha) {
        if (saida && /[^\s(\[]$/.test(saida)) saida += ' · ';
        links.push({ inicio: saida.length, href: atributos.match(/\bhref="([^"]*)"/)?.[1] });
      }
      else {
        const link = links.pop();
        if (!link) continue;
        const rotulo = saida.slice(link.inicio).trim();
        if (link.href && rotulo && !link.href.startsWith('#')) {
          let destino = decodificar(link.href);
          try { destino = new URL(destino, urlDaPagina).href; } catch {}
          saida = saida.slice(0, link.inicio) + `[${rotulo}](${destino})`;
        }
      }
      continue;
    }
    if (tag === 'ul' || tag === 'ol') {
      if (!fecha) { if (!listas.length) bloco(); listas.push({ ordenada: tag === 'ol', n: 0 }); }
      else { listas.pop(); if (!listas.length) bloco(); }
      continue;
    }
    if (tag === 'li') {
      if (!fecha && listas.length) {
        const lista = listas.at(-1);
        saida = saida.replace(/[ \t]+$/, '');
        saida += (saida.endsWith('\n') || !saida ? '' : '\n') + '  '.repeat(listas.length - 1) + (lista.ordenada ? `${++lista.n}. ` : '- ');
      }
      continue;
    }
    if (tag === 'tr') {
      if (!fecha) { linha = []; linhaTemCabecalho = false; }
      else if (linha) {
        const celulasDaLinha = linha.map(c => c.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim());
        saida += `| ${celulasDaLinha.join(' | ')} |\n`;
        if (linhaTemCabecalho && !tabelaComCabecalho) { saida += `| ${celulasDaLinha.map(() => '---').join(' | ')} |\n`; tabelaComCabecalho = true; }
        linha = null;
      }
      continue;
    }
    if (tag === 'td' || tag === 'th') {
      if (!fecha) { celulas.push(saida.length); if (tag === 'th') linhaTemCabecalho = true; }
      else { const inicio = celulas.pop() ?? saida.length; linha?.push(saida.slice(inicio)); saida = saida.slice(0, inicio); }
      continue;
    }
    if (tag === 'table') { bloco(); tabelaComCabecalho = false; continue; }
    if (tag === 'caption') { if (fecha) saida += '\n\n'; else bloco(); continue; }
    if (BLOCO.has(tag)) { bloco(); continue; }
  }
  return saida
    .split('\n').map(l => l.replace(/[ \t]+$/, '').replace(/^\s+(?=[^-\d\s|])/, '')).join('\n')
    .replace(/\*\*\s*\*\*/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim() + '\n';
}
