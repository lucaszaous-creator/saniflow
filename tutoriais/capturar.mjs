// Captura as telas de cada vídeo no portal de demonstração.
//
//   node tutoriais/capturar.mjs [id-do-video ...]
//
// Sobe um servidor estático para site/, abre portal/index.html?demo=1 num
// Chromium de 1600 × 900 com densidade 2 (a câmera do vídeo aproxima até 2x sem
// borrar), roda o preparar de cada cena e grava em tutoriais/public/<id>/:
// cena-N.png e roteiro.json (falas, balões e o retângulo do foco em pixels do
// vídeo, 1920 × 1080).
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VIDEOS } from './roteiros.mjs';

const aqui = dirname(fileURLToPath(import.meta.url));
const SITE = join(aqui, '..', 'site');
const LARGURA = 1600, ALTURA = 900, ESCALA_VIDEO = 1920 / LARGURA;
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

function servidor() {
  const s = createServer(async (req, res) => {
    const caminho = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '');
    let arquivo = join(SITE, caminho);
    if (!arquivo.startsWith(SITE)) { res.writeHead(403).end(); return; }
    if (arquivo.endsWith('/') || !extname(arquivo)) arquivo = join(arquivo, 'index.html');
    try { const corpo = await readFile(arquivo); res.writeHead(200, { 'content-type': TIPOS[extname(arquivo)] ?? 'application/octet-stream' }).end(corpo); }
    catch { res.writeHead(404).end(); }
  });
  return new Promise((ok) => s.listen(0, '127.0.0.1', () => ok(s)));
}

function playwright() {
  const require = createRequire(import.meta.url);
  try { return require('playwright'); } catch { return require(join(process.env.NODE_PATH ?? '', 'playwright')); }
}

const pedidos = process.argv.slice(2);
const videos = pedidos.length ? VIDEOS.filter((v) => pedidos.includes(v.id)) : VIDEOS;
if (!videos.length) { console.error(`Nenhum vídeo com esse id. Ids: ${VIDEOS.map((v) => v.id).join(', ')}`); process.exit(2); }

const http = await servidor();
const base = `http://127.0.0.1:${http.address().port}`;
const { chromium } = playwright();
// --lang: campos de data e número no formato brasileiro (03/11/2026, 4,5).
const navegador = await chromium.launch({ args: ['--lang=pt-BR'], env: { ...process.env, LANG: 'pt_BR.UTF-8', LANGUAGE: 'pt_BR' } });
try {
  for (const video of videos) {
    const contexto = await navegador.newContext({ viewport: { width: LARGURA, height: ALTURA }, deviceScaleFactor: 2, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', reducedMotion: 'reduce' });
    const page = await contexto.newPage();
    // Manhã fixa: a saudação diz "Bom dia" em todas as produções.
    await page.clock.setFixedTime(new Date('2026-11-03T09:40:00-03:00'));
    await page.addInitScript(() => { window.BopraGuiaAutomatico = false; });
    await page.goto(`${base}/portal/index.html?demo=1#dashboard`, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    const pasta = join(aqui, 'public', video.id);
    await mkdir(pasta, { recursive: true });
    const cenas = [];
    for (const [i, cena] of video.cenas.entries()) {
      await cena.preparar(page);
      const alvo = cena.foco(page);
      await alvo.waitFor({ state: 'visible', timeout: 5000 }).catch(() => { throw new Error(`${video.id}, cena ${i + 1}: o foco não apareceu na tela`); });
      const r = await alvo.boundingBox();
      if (!r) throw new Error(`${video.id}, cena ${i + 1}: o foco não tem retângulo`);
      // Só o que está na janela entra na captura.
      const x = Math.max(0, r.x), y = Math.max(0, r.y), w = Math.min(LARGURA, r.x + r.width) - x, h = Math.min(ALTURA, r.y + r.height) - y;
      if (w < 8 || h < 8) throw new Error(`${video.id}, cena ${i + 1}: o foco está fora da janela`);
      await page.mouse.move(0, 0);
      await page.screenshot({ path: join(pasta, `cena-${i + 1}.png`) });
      cenas.push({ imagem: `${video.id}/cena-${i + 1}.png`, fala: cena.fala, capitulo: cena.capitulo ?? null, balao: cena.balao, clique: Boolean(cena.clique),
        foco: { x: x * ESCALA_VIDEO, y: y * ESCALA_VIDEO, w: w * ESCALA_VIDEO, h: h * ESCALA_VIDEO } });
      console.log(`${video.id}: cena ${i + 1} de ${video.cenas.length}`);
    }
    await writeFile(join(pasta, 'roteiro.json'), JSON.stringify({ id: video.id, titulo: video.titulo, resumo: video.resumo, area: video.area, acao: video.acao, trilha: video.trilha, cenas, resumoFinal: video.resumoFinal }, null, 2));
    await contexto.close();
  }
} finally {
  await navegador.close();
  http.close();
}
