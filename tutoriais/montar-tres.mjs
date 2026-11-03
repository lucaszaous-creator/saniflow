// Monta public/comercial/tres.json, o vídeo dos três públicos:
//   parte 1 (web): abertura e responsável técnico, gravação de gravar-rt.mjs;
//   parte 2 (app): a nutricionista, telas do aplicativo em app/nutri;
//   parte 3 (app): a cozinha, telas em app/cozinha, e cursos e mural do portal
//                  aberto no celular (app/portal), que no aplicativo offline
//                  dependem da conta conectada;
//   parte 4 (web): fechamento com portal e aplicativo juntos, e o cartão final.
//
//   node tutoriais/montar-tres.mjs <tres.json do whisper> <narração em public/>
// O tres.json de entrada tem { offsets, duracoes, palavras } (tempos já somados).
import { readFile, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const pub = (...p) => join(aqui, 'public', ...p);
const [arqFala, narracao] = process.argv.slice(2);
const fala = JSON.parse(await readFile(arqFala, 'utf8'));
const [o1, o2, o3, o4] = fala.offsets;
const fimFala = o4 + fala.duracoes[3];

// Legenda: nomes próprios com maiúscula, como no portal.
const NOMES = [['restaurante sabor', 'Restaurante Sabor'], ['cozinha central', 'Cozinha Central'], ['consultoria nutri+', 'Consultoria Nutri+']];
const palavras = fala.palavras.map((w) => ({ ...w }));
for (let i = 0; i < palavras.length - 1; i++) {
  for (const [de, para] of NOMES) {
    const [a, b] = de.split(' ');
    if (palavras[i].p.toLowerCase() === a && palavras[i + 1].p.toLowerCase().replace(/[.,?]$/, '') === b) {
      const [pa, pb] = para.split(' ');
      palavras[i].p = pa; palavras[i + 1].p = pb + palavras[i + 1].p.slice(b.length);
    }
  }
}

// ---------- Parte 1: portal no computador ----------
const rt = JSON.parse(await readFile(pub('comercial', 'rt', 'gravacao.json'), 'utf8'));
const m = rt.marcas;
const f1 = [-0.3, o1 + 16.2, o1 + 36.3, o1 + 49.5, o1 + 60.2, o2 - 0.05];
const g1 = [0.6, m.carteira, m.contratos, m.equipe, m.agenda, m.fim];
const trechosRt = f1.slice(0, -1).map((ini, k) => ({ inicio: +ini.toFixed(2), fim: +f1[k + 1].toFixed(2), de: +g1[k].toFixed(2), ate: +g1[k + 1].toFixed(2) }));

// ---------- Partes 2 e 3: aplicativo ----------
// Cada foto entra no tempo da fala; o último toque antes dela aparece 0,3 s antes.
async function quadrosDoApp(pasta, agenda) {
  const passos = JSON.parse(await readFile(pub('comercial', 'app', pasta, 'passos.json'), 'utf8'));
  const quadros = [], toques = [];
  let ultimoToque = null;
  for (const p of passos) {
    if (p.toque) { ultimoToque = p.toque; continue; }
    const nome = p.foto.replace('.png', '');
    const t = agenda[nome];
    if (t === undefined) { ultimoToque = null; continue; }
    quadros.push({ t, imagem: `comercial/app/${pasta}/${p.foto}` });
    if (ultimoToque && quadros.length > 1) toques.push({ t: +(t - 0.3).toFixed(2), x: ultimoToque[0], y: ultimoToque[1] });
    ultimoToque = null;
  }
  return { quadros, toques };
}
const N = (s) => +(o2 + s).toFixed(2);
const nutri = await quadrosDoApp('nutri', {
  n01_home: N(-0.05), n02_checklist: N(6.6), n03_lista: N(9.4), n04_item: N(11.0), n05_conforme: N(12.6), n06_obs: N(14.0),
  n07_item47: N(15.7), n08_apont1: N(16.8), n09_apont2: N(18.8), n10_apont3: N(20.5), n11_acoes: N(21.9), n12_temp: N(23.2),
  n13_encerrar: N(31.0), n14_assinado: N(32.9),
});
nutri.quadros.push({ t: N(34.5), imagem: 'comercial/app/portal/relatorio-1.png' });

const Z = (s) => +(o3 + s).toFixed(2);
const cozinha = await quadrosDoApp('cozinha', {
  c01_home: Z(-0.05), c02_temps: Z(8.8), c03_leitura: Z(10.4), c04_desvio: Z(12.2), c05_produto: Z(16.3), c06_prazo: Z(18.3),
  c07_qtd: Z(19.6), c08_ok: Z(20.5), c09_rastreio: Z(21.2), c10_validades: Z(22.5), c11_lote: Z(23.5), c12_motivos: Z(24.6),
});
cozinha.quadros.push(
  { t: Z(27.8), imagem: 'comercial/app/portal/cursos-2.png' },
  { t: Z(35.1), imagem: 'comercial/app/portal/mural-1.png' },
  { t: Z(37.4), imagem: 'comercial/app/portal/mural-2.png' },
);

const roteiro = {
  legendaNoTopo: true, duracao: +(fimFala + 2.8).toFixed(2), narracao, atrasoNarracao: 0.3,
  aviso: 'Telas ilustrativas com dados e empresas fictícios.', palavras,
  cenas: [
    { tipo: 'desktop', inicio: -0.3, fim: +(o2 - 0.05).toFixed(2), video: 'comercial/rt/video.mp4', largura: rt.largura, altura: rt.altura,
      trechos: trechosRt, cliques: rt.cliques, cursor: rt.cursor, focos: rt.focos,
      atos: [{ t: +(o1 + 16.2).toFixed(2), texto: 'Para o responsável técnico', tom: 'acento' }] },
    { tipo: 'app', inicio: +(o2 - 0.05).toFixed(2), fim: +(o3 - 0.05).toFixed(2), largura: 1233, altura: 2742, barra: 120, hora: '9:20', ...nutri,
      ato: { texto: 'Para a nutricionista', tom: 'ok' },
      selos: [
        { t: N(19.7), ate: N(23.0), texto: 'Plano de ação', detalhe: 'Prazo 18/11 · Carlos Mendes', tom: 'atencao', x: 16, y: 1050, giro: -3 },
        { t: N(26.6), ate: N(30.8), texto: 'Fora da faixa', detalhe: 'Câmara fria 01 · 7,1 °C', tom: 'critico', x: 600, y: 760, giro: 3 },
        { t: N(35.6), texto: 'Relatório em PDF', detalhe: 'Evidências e assinatura', tom: 'ok', x: 20, y: 1150, giro: -2 },
      ] },
    { tipo: 'app', inicio: +(o3 - 0.05).toFixed(2), fim: +(o4 - 0.05).toFixed(2), largura: 1233, altura: 2742, barra: 120, hora: '7:30', ...cozinha,
      ato: { texto: 'Para a cozinha', tom: 'atencao' },
      selos: [
        { t: Z(13.6), ate: Z(16.2), texto: 'Nutricionista avisada', detalhe: 'Desvio de 1,8 °C', tom: 'critico', x: 600, y: 760, giro: 3 },
        { t: Z(21.1), ate: Z(22.6), texto: 'Etiqueta emitida', detalhe: 'L-0311-04 · vence 06/11', tom: 'acento', x: 16, y: 980, giro: -3 },
        { t: Z(25.7), ate: Z(27.7), texto: 'Baixa registrada', detalhe: 'Motivo, autor e hora', tom: 'ok', x: 600, y: 1080, giro: 2 },
        { t: Z(38.3), texto: 'Leitura confirmada', detalhe: '2 de 3 pessoas', tom: 'ok', x: 20, y: 1150, giro: -2 },
      ] },
    { tipo: 'montagem', inicio: +(o4 - 0.05).toFixed(2), fim: +(o4 + 10.85).toFixed(2), web: 'comercial/computador-painel.png',
      celulares: ['comercial/app/nutri/n01_home.png', 'comercial/app/cozinha/c01_home.png'], atrasos: [0, 3.6, 6.9] },
    { tipo: 'final', inicio: +(o4 + 10.85).toFixed(2), fim: +(fimFala + 2.5).toFixed(2), cta: 'Teste grátis por 14 dias', endereco: 'bopra.com.br',
      texto: 'Da consultoria à cozinha: carteira, visitas e rotina num lugar só.', provas: ['Responsável técnico', 'Nutricionista', 'Cozinha'] },
  ],
};
await writeFile(pub('comercial', 'tres.json'), JSON.stringify(roteiro, null, 1));
for (const tr of trechosRt) console.log(`web ${tr.inicio}–${tr.fim} ← ${tr.de}–${tr.ate} (${((tr.ate - tr.de) / (tr.fim - tr.inicio)).toFixed(2)}x)`);
console.log(`nutri: ${nutri.quadros.length} telas, ${nutri.toques.length} toques; cozinha: ${cozinha.quadros.length} telas, ${cozinha.toques.length} toques`);
console.log(`tres.json: ${roteiro.duracao} s`);
