// QR Code sem dependência de rede (varredura G11: cartaz de alérgenos).
//
// Codificador próprio, modo byte, correção M, versões 1 a 10 (até 213 bytes:
// o link público tem cerca de 90). Segue a norma ISO/IEC 18004 na mesma
// estrutura do "QR Code generator library" de Project Nayuki (MIT), que é a
// referência mais testada: blocos Reed-Solomon em GF(256) com polinômio 0x11D,
// padrões de função, bits de formato com BCH 0x537 e máscara 0x5412, bits de
// versão com 0x1F25, e escolha da máscara pela menor penalidade (N1 a N4).
// A saída foi conferida decodificando com a ZXing (a mesma biblioteca de
// leitura do app Android) para vários tamanhos de link.
(() => {
  'use strict';
  // Correção M, índice = versão.
  const ECC_POR_BLOCO = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
  const BLOCOS = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
  const FORMATO_M = 0;

  const bit = (x, i) => ((x >>> i) & 1) !== 0;

  function modulosDeDados(versao) {
    let r = (16 * versao + 128) * versao + 64;
    if (versao >= 2) {
      const n = Math.floor(versao / 7) + 2;
      r -= (25 * n - 10) * n - 55;
      if (versao >= 7) r -= 36;
    }
    return r;
  }
  const palavrasDeDados = v => Math.floor(modulosDeDados(v) / 8) - ECC_POR_BLOCO[v] * BLOCOS[v];

  function multiplicar(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11d);
      z ^= ((y >>> i) & 1) * x;
    }
    return z & 0xff;
  }
  function divisor(grau) {
    const r = new Array(grau).fill(0);
    r[grau - 1] = 1;
    let raiz = 1;
    for (let i = 0; i < grau; i++) {
      for (let j = 0; j < r.length; j++) {
        r[j] = multiplicar(r[j], raiz);
        if (j + 1 < r.length) r[j] ^= r[j + 1];
      }
      raiz = multiplicar(raiz, 0x02);
    }
    return r;
  }
  function resto(dados, div) {
    const r = div.map(() => 0);
    for (const b of dados) {
      const fator = b ^ r.shift();
      r.push(0);
      div.forEach((coef, i) => { r[i] ^= multiplicar(coef, fator); });
    }
    return r;
  }

  function comCorrecao(dados, versao) {
    const nBlocos = BLOCOS[versao], eccLen = ECC_POR_BLOCO[versao];
    const brutas = Math.floor(modulosDeDados(versao) / 8);
    const curtos = nBlocos - (brutas % nBlocos);
    const tamCurto = Math.floor(brutas / nBlocos);
    const div = divisor(eccLen);
    const blocos = [];
    for (let i = 0, k = 0; i < nBlocos; i++) {
      const dat = dados.slice(k, k + tamCurto - eccLen + (i < curtos ? 0 : 1));
      k += dat.length;
      const ecc = resto(dat, div);
      if (i < curtos) dat.push(0);
      blocos.push(dat.concat(ecc));
    }
    const saida = [];
    for (let i = 0; i < blocos[0].length; i++) {
      blocos.forEach((b, j) => { if (i !== tamCurto - eccLen || j >= curtos) saida.push(b[i]); });
    }
    return saida;
  }

  function codificar(texto) {
    const bytes = Array.from(new TextEncoder().encode(String(texto)));
    let versao = 0;
    for (let v = 1; v <= 10; v++) {
      const bitsDoContador = v <= 9 ? 8 : 16;
      if (bytes.length < (1 << bitsDoContador) && 4 + bitsDoContador + bytes.length * 8 <= palavrasDeDados(v) * 8) { versao = v; break; }
    }
    if (!versao) throw new Error('Texto longo demais para o QR do cartaz.');
    const bits = [];
    const anexar = (valor, n) => { for (let i = n - 1; i >= 0; i--) bits.push((valor >>> i) & 1); };
    anexar(0b0100, 4);
    anexar(bytes.length, versao <= 9 ? 8 : 16);
    bytes.forEach(b => anexar(b, 8));
    const capacidade = palavrasDeDados(versao) * 8;
    anexar(0, Math.min(4, capacidade - bits.length));
    anexar(0, (8 - (bits.length % 8)) % 8);
    for (let pad = 0xec; bits.length < capacidade; pad ^= 0xec ^ 0x11) anexar(pad, 8);
    const dados = [];
    for (let i = 0; i < bits.length; i += 8) dados.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
    return { versao, palavras: comCorrecao(dados, versao) };
  }

  function alinhamentos(versao, tamanho) {
    if (versao === 1) return [];
    const n = Math.floor(versao / 7) + 2;
    const passo = Math.floor((versao * 8 + n * 3 + 5) / (n * 4 - 4)) * 2;
    const r = [6];
    for (let pos = tamanho - 7; r.length < n; pos -= passo) r.splice(1, 0, pos);
    return r;
  }

  function montar(versao, palavras, mascara) {
    const tamanho = versao * 4 + 17;
    const m = Array.from({ length: tamanho }, () => new Array(tamanho).fill(false));
    const funcao = Array.from({ length: tamanho }, () => new Array(tamanho).fill(false));
    const marcar = (x, y, escuro) => { m[y][x] = escuro; funcao[y][x] = true; };

    for (let i = 0; i < tamanho; i++) { marcar(6, i, i % 2 === 0); marcar(i, 6, i % 2 === 0); }
    for (const [cx, cy] of [[3, 3], [tamanho - 4, 3], [3, tamanho - 4]]) {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy)), x = cx + dx, y = cy + dy;
        if (x >= 0 && x < tamanho && y >= 0 && y < tamanho) marcar(x, y, d !== 2 && d !== 4);
      }
    }
    const pos = alinhamentos(versao, tamanho);
    for (let i = 0; i < pos.length; i++) for (let j = 0; j < pos.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === pos.length - 1) || (i === pos.length - 1 && j === 0)) continue;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) marcar(pos[i] + dx, pos[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
    const formato = mascaraDeFormato => {
      const dado = (FORMATO_M << 3) | mascaraDeFormato;
      let r = dado;
      for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
      const b = ((dado << 10) | r) ^ 0x5412;
      for (let i = 0; i <= 5; i++) marcar(8, i, bit(b, i));
      marcar(8, 7, bit(b, 6)); marcar(8, 8, bit(b, 7)); marcar(7, 8, bit(b, 8));
      for (let i = 9; i < 15; i++) marcar(14 - i, 8, bit(b, i));
      for (let i = 0; i < 8; i++) marcar(tamanho - 1 - i, 8, bit(b, i));
      for (let i = 8; i < 15; i++) marcar(8, tamanho - 15 + i, bit(b, i));
      marcar(8, tamanho - 8, true);
    };
    formato(0);
    if (versao >= 7) {
      let r = versao;
      for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
      const b = (versao << 12) | r;
      for (let i = 0; i < 18; i++) {
        const a = tamanho - 11 + (i % 3), c = Math.floor(i / 3);
        marcar(a, c, bit(b, i)); marcar(c, a, bit(b, i));
      }
    }
    // Dados em zigue-zague, de baixo para cima, colunas de dois módulos.
    let i = 0;
    for (let direita = tamanho - 1; direita >= 1; direita -= 2) {
      if (direita === 6) direita = 5;
      for (let v = 0; v < tamanho; v++) for (let j = 0; j < 2; j++) {
        const x = direita - j, subindo = ((direita + 1) & 2) === 0, y = subindo ? tamanho - 1 - v : v;
        if (!funcao[y][x] && i < palavras.length * 8) { m[y][x] = bit(palavras[i >>> 3], 7 - (i & 7)); i++; }
      }
    }
    const inverter = [
      (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, x => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
      (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
      (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
    ][mascara];
    for (let y = 0; y < tamanho; y++) for (let x = 0; x < tamanho; x++) if (!funcao[y][x] && inverter(x, y)) m[y][x] = !m[y][x];
    formato(mascara);
    return m;
  }

  // Penalidades da norma: sequências (N1), blocos 2x2 (N2), padrão parecido
  // com o localizador (N3) e equilíbrio de escuros (N4).
  function penalidade(m) {
    const n = m.length;
    let total = 0, escuros = 0;
    const linhas = [];
    for (let y = 0; y < n; y++) { linhas.push(m[y]); linhas.push(m.map(l => l[y])); }
    const padroes = ['10111010000', '00001011101'];
    for (const linha of linhas) {
      let corrida = 1;
      for (let x = 1; x <= n; x++) {
        if (x < n && linha[x] === linha[x - 1]) corrida++;
        else { if (corrida >= 5) total += corrida - 2; corrida = 1; }
      }
      const texto = linha.map(v => (v ? '1' : '0')).join('');
      for (const p of padroes) for (let k = texto.indexOf(p); k >= 0; k = texto.indexOf(p, k + 1)) total += 40;
    }
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (m[y][x]) escuros++;
      if (x < n - 1 && y < n - 1 && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) total += 3;
    }
    const k = Math.ceil(Math.abs(escuros * 20 - n * n * 10) / (n * n)) - 1;
    return total + Math.max(0, k) * 10;
  }

  /** Matriz de módulos (true = escuro), sem a margem. */
  function matriz(texto) {
    const { versao, palavras } = codificar(texto);
    let melhor = null, menor = Infinity;
    for (let mascara = 0; mascara < 8; mascara++) {
      const m = montar(versao, palavras, mascara);
      const p = penalidade(m);
      if (p < menor) { menor = p; melhor = m; }
    }
    return melhor;
  }

  /** SVG com margem de 4 módulos; escala livre pelo viewBox. */
  function svg(texto, { rotulo = 'QR Code', margem = 4 } = {}) {
    const m = matriz(texto), n = m.length + margem * 2;
    let caminho = '';
    m.forEach((linha, y) => linha.forEach((escuro, x) => { if (escuro) caminho += `M${x + margem},${y + margem}h1v1h-1z`; }));
    const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="${esc(rotulo)}"><rect width="${n}" height="${n}" fill="#fff"/><path d="${caminho}" fill="#000"/></svg>`;
  }

  window.BopraQr = Object.freeze({ matriz, svg });
})();
