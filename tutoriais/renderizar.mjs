// Renderiza os vídeos já capturados e narrados e atualiza o catálogo do portal.
//
//   node tutoriais/renderizar.mjs [id-do-video ...]
//
// Para cada tutoriais/public/<id>/manifesto.json grava, em site/portal/tutoriais/:
// <id>.mp4 (1920 × 1080, H.264 + AAC), <id>.webm (VP9 + Opus), <id>.jpg (capa) e <id>.vtt (legendas em
// português), e atualiza site/portal/dados/tutoriais.json com a duração, os
// capítulos e os arquivos. Precisa de Node 22.18+ (lê src/tempo.ts direto).
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundle } from '@remotion/bundler';
import { renderMedia, renderStill, selectComposition } from '@remotion/renderer';
import { linhaDoTempo, FPS } from './src/tempo.ts';
import { VIDEOS, TRILHAS } from './roteiros.mjs';

const aqui = dirname(fileURLToPath(import.meta.url));
const SAIDA = join(aqui, '..', 'site', 'portal', 'tutoriais');
const CATALOGO = join(aqui, '..', 'site', 'portal', 'dados', 'tutoriais.json');
// O Chromium do ambiente, quando houver; sem ele o Remotion baixa o próprio.
const NAVEGADOR = ['/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell'].find(existsSync) ?? null;

const pedidos = process.argv.slice(2);
const ids = (pedidos.length ? pedidos : VIDEOS.map((v) => v.id)).filter((id) => existsSync(join(aqui, 'public', id, 'manifesto.json')));
if (!ids.length) { console.error('Nada para renderizar: rode capturar.mjs e narrar.py antes.'); process.exit(2); }

const hora = (s) => {
  const ms = Math.round(s * 1000), h = Math.floor(ms / 3_600_000), m = Math.floor(ms / 60_000) % 60, seg = Math.floor(ms / 1000) % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(seg).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
};

/** Frase longa vira duas legendas, cortadas na vírgula mais perto do meio. */
function dividir([inicio, fim, frase]) {
  if (frase.length <= 84) return [[inicio, fim, frase]];
  const meio = frase.length / 2;
  const virgulas = [...frase.matchAll(/, /g)].map((x) => x.index).filter((i) => i > 20 && i < frase.length - 20);
  if (!virgulas.length) return [[inicio, fim, frase]];
  const corte = virgulas.reduce((a, b) => (Math.abs(b - meio) < Math.abs(a - meio) ? b : a));
  const a = frase.slice(0, corte + 1), b = frase.slice(corte + 2);
  const t = inicio + (fim - inicio) * (a.length / (a.length + b.length));
  return [[inicio, t, a], [t, fim, b]];
}

function legendas(m) {
  const t = linhaDoTempo(m);
  const linhas = [
    ...m.cenas.flatMap((c, i) => c.legendas.map(([a, b, f]) => [a + t.cenas[i].fala, b + t.cenas[i].fala, f])),
    ...m.resumoFinal.legendas.map(([a, b, f]) => [a + t.resumo.fala, b + t.resumo.fala, f]),
  ].flatMap(dividir);
  return 'WEBVTT\n\n' + linhas.map(([a, b, f], i) => `${i + 1}\n${hora(a)} --> ${hora(b)}\n${f}\n`).join('\n');
}

function capitulos(m) {
  const t = linhaDoTempo(m);
  const lista = [{ inicio: 0, titulo: 'Abertura' }];
  m.cenas.forEach((c, i) => { if (c.capitulo) lista.push({ inicio: Math.round(t.cenas[i].inicio * 10) / 10, titulo: c.capitulo }); });
  lista.push({ inicio: Math.round(t.resumo.inicio * 10) / 10, titulo: 'Resumo' });
  return lista;
}

await mkdir(SAIDA, { recursive: true });
console.log('Empacotando a composição…');
const serveUrl = await bundle({ entryPoint: join(aqui, 'src', 'index.ts'), publicDir: join(aqui, 'public') });
const catalogo = existsSync(CATALOGO) ? JSON.parse(await readFile(CATALOGO, 'utf8')) : { videos: [] };

for (const id of ids) {
  const manifesto = JSON.parse(await readFile(join(aqui, 'public', id, 'manifesto.json'), 'utf8'));
  const inputProps = { manifesto };
  const composicao = await selectComposition({ serveUrl, id: 'Tutorial', inputProps, browserExecutable: NAVEGADOR });
  const mp4 = join(SAIDA, `${id}.mp4`);
  await renderMedia({
    serveUrl, composition: composicao, inputProps, codec: 'h264', crf: 30, x264Preset: 'medium', audioBitrate: '96k',
    outputLocation: mp4, browserExecutable: NAVEGADOR, imageFormat: 'jpeg', jpegQuality: 92, overwrite: true,
    onProgress: ({ progress }) => process.stdout.write(`\r${id}: ${Math.round(progress * 100)}%   `),
  });
  // Capa: a primeira cena com clique (ou a primeira), com o foco e o balão já na tela.
  const t = linhaDoTempo(manifesto), capa = Math.max(0, manifesto.cenas.findIndex((c) => c.clique));
  await renderStill({ serveUrl, composition: composicao, inputProps, frame: Math.round((t.cenas[capa].inicio + 2.0) * FPS), output: join(SAIDA, `${id}.jpg`), imageFormat: 'jpeg', jpegQuality: 80, scale: 0.5, browserExecutable: NAVEGADOR, overwrite: true });
  await writeFile(join(SAIDA, `${id}.vtt`), legendas(manifesto));
  // WebM (VP9 + Opus) para navegadores sem H.264, como o Chromium de código aberto.
  execFileSync('npx', ['remotion', 'ffmpeg', '-y', '-loglevel', 'error', '-i', mp4, '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '47', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '2', '-c:a', 'libopus', '-b:a', '80k', join(SAIDA, `${id}.webm`)], { cwd: aqui, stdio: 'inherit' });
  const duracao = Math.round(composicao.durationInFrames / FPS);
  const tamanho = (await stat(mp4)).size;
  console.log(`\r${id}: ${duracao} s, ${(tamanho / 1e6).toFixed(1)} MB`);
  catalogo.videos = catalogo.videos.filter((v) => v.id !== id);
  catalogo.videos.push({
    id, titulo: manifesto.titulo, resumo: manifesto.resumo, trilha: manifesto.trilha, area: manifesto.area, acao: manifesto.acao, duracao,
    video: `tutoriais/${id}.mp4`, webm: `tutoriais/${id}.webm`, capa: `tutoriais/${id}.jpg`, legendas: `tutoriais/${id}.vtt`,
    capitulos: capitulos(manifesto), pontos: manifesto.resumoFinal.itens,
  });
}

// Ordem dos roteiros, trilhas sem vídeo ficam de fora.
const ordem = VIDEOS.map((v) => v.id);
catalogo.videos.sort((a, b) => ordem.indexOf(a.id) - ordem.indexOf(b.id));
catalogo.trilhas = TRILHAS.filter((t) => catalogo.videos.some((v) => v.trilha === t.id));
catalogo.versao = new Date().toISOString().slice(0, 10);
await writeFile(CATALOGO, JSON.stringify({ versao: catalogo.versao, trilhas: catalogo.trilhas, videos: catalogo.videos }, null, 2) + '\n');
console.log(`Catálogo: ${catalogo.videos.length} vídeos em ${CATALOGO}`);
