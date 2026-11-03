// Monta public/comercial/<saida>.json para o vídeo dos dois públicos (portal
// no computador): casa cada frase da narração com o trecho da gravação de
// gravar-desktop.mjs.
//   node tutoriais/montar-desktop.mjs <palavras.json> <narração em public/> [saida]
import { readFile, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const [arqPalavras, narracao, saida = 'desktop-reels'] = process.argv.slice(2);
const bruto = JSON.parse(await readFile(arqPalavras, 'utf8'));
const gr = JSON.parse(await readFile(join(aqui, 'public', 'comercial', 'desktop', 'desktop.json'), 'utf8'));

const palavras = [];
for (const w of bruto) {
  if (/^[.,]/.test(w.p) && palavras.length) { const a = palavras.at(-1); a.p += w.p; a.f = w.f; } else palavras.push({ ...w });
}
for (const w of palavras) if (/^bopra.*(com|ponto)/i.test(w.p.replace(/\s/g, ''))) w.p = 'bopra.com.br.';
const norm = (p) => p.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
let cursor = 0;
const achar = (...alvos) => {
  for (let i = cursor; i < palavras.length; i++) if (alvos.includes(norm(palavras[i].p))) { cursor = i + 1; return palavras[i]; }
  throw new Error(`palavra não encontrada na narração: ${alvos.join('/')}`);
};
// Âncoras: a primeira palavra de cada passo.
const ana = achar('ana'), contratos = achar('contratos'), contratou = achar('contratou'), visita = achar('visita'), lado = achar('lado');
const mudou = achar('mudou'), julia = achar('julia'), bopra = achar('bopra'), fimFala = palavras.at(-1).f;
const recuo = (w, s = 0.05) => +(w.i - s).toFixed(2);
// "Do lado do restaurante" e "E às sete e meia, a Júlia": o passo começa antes da âncora.
const antes = (w, n) => palavras[Math.max(0, palavras.indexOf(w) - n)];

const m = gr.marcas;
const cortes = [m.abertura - 0.3, m.carteira, m.contratos, m.equipe, m.agenda, m.restaurante, m.mural, m.checklist, m.fim];
const falas = [0, recuo(antes(ana, 1)), recuo(contratos, 0.4), recuo(contratou), recuo(antes(visita, 2)), recuo(antes(lado, 1)), recuo(mudou), recuo(antes(julia, 5)), recuo(bopra, 0.1)];
const trechos = falas.slice(0, -1).map((ini, k) => ({ inicio: +ini.toFixed(2), fim: +falas[k + 1].toFixed(2), de: +cortes[k].toFixed(2), ate: +cortes[k + 1].toFixed(2) }));
for (const tr of trechos) console.log(`fala ${tr.inicio}–${tr.fim}  gravação ${tr.de}–${tr.ate}  velocidade ${((tr.ate - tr.de) / (tr.fim - tr.inicio)).toFixed(2)}x`);
const fimUso = falas.at(-1);
const roteiro = {
  legendaNoTopo: true, duracao: +(fimFala + 2.6).toFixed(2), narracao, atrasoNarracao: 0.3, aviso: 'Telas ilustrativas com dados e empresas fictícios.', palavras,
  cenas: [
    { tipo: 'desktop', inicio: -0.3, fim: +fimUso.toFixed(2), video: 'comercial/desktop/desktop.mp4', largura: gr.largura, altura: gr.altura,
      trechos: [{ ...trechos[0], inicio: -0.3 }, ...trechos.slice(1)], cliques: gr.cliques, cursor: gr.cursor, focos: gr.focos,
      atos: [{ t: trechos[1].inicio, texto: 'Para o responsável técnico', tom: 'acento' }, { t: trechos[5].inicio, texto: 'Para o restaurante', tom: 'atencao' }] },
    { tipo: 'final', inicio: +fimUso.toFixed(2), fim: +(fimFala + 2.3).toFixed(2), cta: 'Teste grátis por 14 dias', endereco: 'bopra.com.br', texto: 'Da consultoria à cozinha: carteira, equipe e rotina num lugar só.', provas: ['Carteira', 'Equipe', 'Cozinha'] },
  ],
};
await writeFile(join(aqui, 'public', 'comercial', `${saida}.json`), JSON.stringify(roteiro, null, 1));
console.log(`${saida}.json: ${roteiro.duracao} s`);
