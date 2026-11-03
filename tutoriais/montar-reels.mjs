// Monta public/comercial/reels.json: casa cada frase da narração com um trecho
// da gravação de uso do portal (gravar-uso.mjs).
//   node tutoriais/montar-reels.mjs <palavras.json> <narração em public/>
// palavras.json: [{p, i, f}] com o tempo de cada palavra (faster-whisper).
import { readFile, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const [arqPalavras, narracao] = process.argv.slice(2);
const bruto = JSON.parse(await readFile(arqPalavras, 'utf8'));
const uso = JSON.parse(await readFile(join(aqui, 'public', 'comercial', 'uso', 'uso.json'), 'utf8'));

// Legenda: pontuação solta volta para a palavra anterior ("7" ",1" → "7,1")
// e o endereço do site sai escrito como se lê na tela.
const palavras = [];
for (const w of bruto) {
  if (/^[.,]/.test(w.p) && palavras.length) { const a = palavras.at(-1); a.p += w.p; a.f = w.f; } else palavras.push({ ...w });
}
for (const w of palavras) if (/^bopra.*(com|ponto)/i.test(w.p.replace(/\s/g, ''))) w.p = 'bopra.com.br.';
const norm = (p) => p.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
let cursor = 0;
const achar = (alvo) => {
  for (let i = cursor; i < palavras.length; i++) if (norm(palavras[i].p) === alvo) { cursor = i + 1; return palavras[i]; }
  throw new Error(`palavra não encontrada na narração: ${alvo}`);
};
const vencido = achar('vencido'), um = achar('um'), registrada = achar('registrada'), agora = achar('agora'), sete = palavras.find((w, i) => i >= cursor && /^(7|sete)/.test(norm(w.p)));
cursor = palavras.indexOf(sete) + 1;
const ela = achar('ela'), faixa = achar('faixa'), lote = achar('lote'), validade = achar('validade'), cada = achar('cada'), prova = achar('prova'), bopra = achar('bopra');
const fimFala = palavras.at(-1).f;

const m = uso.marcas, tq = uso.toques;
const toqueBaixa = tq.find((x) => x.t > m.vencido).t;
const cortes = [0.2, toqueBaixa - 0.15, m['baixa-ok'] + 0.2, m['digitou-temperatura'] + 0.3, m['temperatura-ok'] + 2.4, m['lote-ok'] + 0.4, m.fim];
const falas = [0, um.i - 0.05, agora.i - 0.05, ela.i - 0.05, lote.i - 0.05, cada.i - 0.05, bopra.i - 0.1];
const trechos = falas.slice(0, -1).map((ini, k) => ({ inicio: +ini.toFixed(2), fim: +falas[k + 1].toFixed(2), de: +cortes[k].toFixed(2), ate: +cortes[k + 1].toFixed(2) }));
for (const tr of trechos) console.log(`fala ${tr.inicio}–${tr.fim}  gravação ${tr.de}–${tr.ate}  velocidade ${((tr.ate - tr.de) / (tr.fim - tr.inicio)).toFixed(2)}x`);

const fimUso = falas.at(-1);
const roteiro = {
  legendaNoTopo: true, duracao: +(fimFala + 2.6).toFixed(2), narracao, atrasoNarracao: 0.3, aviso: 'Telas ilustrativas com dados fictícios.', palavras,
  cenas: [
    { tipo: 'uso', inicio: -0.3, fim: +fimUso.toFixed(2), video: 'comercial/uso/uso.mp4', largura: uso.largura, trechos: [{ ...trechos[0], inicio: -0.3 }, ...trechos.slice(1)], toques: tq,
      selos: [
        { t: vencido.i, ate: um.i + 0.6, texto: 'Vencido', detalhe: 'Molho bechamel', tom: 'critico', x: 20, y: 760, giro: -3 },
        { t: registrada.i, ate: agora.i + 0.4, texto: 'Baixa registrada', detalhe: 'Ana Nogueira · 08:03', tom: 'ok', x: 600, y: 1010, giro: 3 },
        { t: sete.i, ate: lote.i, texto: 'Fora da faixa', detalhe: 'Câmara fria 01 · 7,1 °C', tom: 'critico', x: 20, y: 900, giro: -3 },
        { t: faixa.i, ate: lote.i + 0.4, texto: 'Ação criada', detalhe: 'Acompanhar o equipamento', tom: 'atencao', x: 600, y: 1150, giro: 2 },
        { t: validade.i, ate: cada.i + 0.6, texto: 'Lote L-0311-06', detalhe: 'Validade 06/11', tom: 'acento', x: 20, y: 1000, giro: -2 },
        { t: prova.i, texto: 'Com prova', detalhe: 'Nome, hora e registro', tom: 'ok', x: 600, y: 820, giro: 2 },
      ] },
    { tipo: 'final', inicio: +fimUso.toFixed(2), fim: +(fimFala + 2.3).toFixed(2), cta: 'Teste grátis por 14 dias', endereco: 'bopra.com.br' },
  ],
};
await writeFile(join(aqui, 'public', 'comercial', 'reels.json'), JSON.stringify(roteiro, null, 1));
console.log(`reels.json: ${roteiro.duracao} s`);
