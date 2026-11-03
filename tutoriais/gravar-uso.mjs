// Grava a tela do portal de demonstração em formato de celular enquanto um
// roteiro faz o papel de uma usuária (a Ana): dá baixa num lote vencido,
// registra uma temperatura fora da faixa e cadastra um lote novo.
//
//   node tutoriais/gravar-uso.mjs
//
// Saída em tutoriais/public/comercial/uso/: uso.mp4 (780 × 1688, 30 qps) e
// uso.json com os toques (posição em pixels do vídeo e instante) e as marcas
// de cada passo, que o vídeo comercial casa com a narração.
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const SITE = join(aqui, '..', 'site');
const PASTA = join(aqui, 'public', 'comercial', 'uso');
const QUADROS = join(PASTA, 'quadros');
const LARG = 390, ALT = 844, DPR = 2, FPS = 30;
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

const http = createServer(async (req, res) => {
  let arq = join(SITE, normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, ''));
  if (!arq.startsWith(SITE)) { res.writeHead(403).end(); return; }
  if (arq.endsWith('/') || !extname(arq)) arq = join(arq, 'index.html');
  try { res.writeHead(200, { 'content-type': TIPOS[extname(arq)] ?? 'application/octet-stream' }).end(await readFile(arq)); } catch { res.writeHead(404).end(); }
});
await new Promise((ok) => http.listen(0, '127.0.0.1', ok));
const require = createRequire(import.meta.url);
const { chromium } = (() => { try { return require('playwright'); } catch { return require(join(process.env.NODE_PATH ?? '', 'playwright')); } })();

await rm(PASTA, { recursive: true, force: true });
await mkdir(QUADROS, { recursive: true });
const nav = await chromium.launch({ args: ['--lang=pt-BR'], env: { ...process.env, LANG: 'pt_BR.UTF-8', LANGUAGE: 'pt_BR' } });
const ctx = await nav.newContext({ viewport: { width: LARG, height: ALT }, deviceScaleFactor: DPR, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', isMobile: true, hasTouch: true });
const page = await ctx.newPage();
await page.clock.setFixedTime(new Date('2026-11-03T08:00:00-03:00'));
await page.addInitScript(() => {
  window.BopraGuiaAutomatico = false;
  // Os avisos da demonstração citam a prévia; no vídeo, só o fato registrado.
  const limpar = (n) => { if (n.nodeType === 3 && /\s(nesta|na|desta) prévia|\sneste navegador/.test(n.data)) n.data = n.data.replace(/\s(nesta|na|desta) prévia|\sneste navegador/g, ''); };
  new MutationObserver((ms) => ms.forEach((m) => { m.addedNodes.forEach((n) => { limpar(n); n.querySelectorAll && document.createTreeWalker(n, 4).nextNode && (() => { const w = document.createTreeWalker(n, 4); let x; while ((x = w.nextNode())) limpar(x); })(); }); if (m.type === 'characterData') limpar(m.target); }))
    .observe(document, { subtree: true, childList: true, characterData: true });
});
await page.goto(`http://127.0.0.1:${http.address().port}/portal/index.html?demo=1#dashboard`, { waitUntil: 'networkidle' });
await page.getByRole('heading', { level: 1 }).first().waitFor();
await page.addStyleTag({ content: '.demo-ribbon{display:none!important} html{scroll-behavior:smooth}' });
await page.evaluate(() => document.fonts.ready);

// Gravação quadro a quadro pelo DevTools: cada quadro chega com o instante em
// que a tela mudou; a montagem repete o quadro até o próximo.
const cdp = await ctx.newCDPSession(page);
const quadros = [];
let t0 = null;
cdp.on('Page.screencastFrame', async ({ data, metadata, sessionId }) => {
  if (t0 === null) t0 = metadata.timestamp;
  const arquivo = `q${String(quadros.length).padStart(5, '0')}.jpg`;
  quadros.push({ arquivo, t: metadata.timestamp - t0 });
  await writeFile(join(QUADROS, arquivo), Buffer.from(data, 'base64'));
  await cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
});
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: LARG * DPR, maxHeight: ALT * DPR });
const inicio = Date.now();
const agora = () => (Date.now() - inicio) / 1000;
const espera = (s) => page.waitForTimeout(s * 1000);
const toques = [], marcas = {};
const marca = (nome) => { marcas[nome] = +agora().toFixed(2); console.log(nome, marcas[nome]); };

// Um toque: o círculo do dedo aparece um pouco antes da tela reagir.
async function tocar(alvo, { antes = 0.32 } = {}) {
  await alvo.scrollIntoViewIfNeeded();
  const r = await alvo.boundingBox();
  if (!r) throw new Error('alvo sem retângulo');
  toques.push({ t: +agora().toFixed(2), x: Math.round((r.x + r.width / 2) * DPR), y: Math.round((r.y + r.height / 2) * DPR) });
  await espera(antes);
  await alvo.click();
}
async function digitar(alvo, texto) { await tocar(alvo); await page.keyboard.type(texto, { delay: 70 }); }
async function rolarAte(alvo, bloco = 'center') { await alvo.evaluate((el, b) => el.scrollIntoView({ behavior: 'smooth', block: b }), bloco); await espera(1.1); }
async function irPara(nome) {
  await tocar(page.locator('button[data-action="menu"]'));
  await espera(0.7);
  await tocar(page.locator('.primary-nav').getByRole('button', { name: nome, exact: true }));
  await espera(0.9);
  await page.evaluate(() => window.scrollTo({ top: 0 }));
}
const dialogo = () => page.locator('dialog[open]').first();
const raiz = () => page.locator('#view-root');

try {
  await espera(0.6);
  marca('painel');
  await espera(3.4);
  const vencido = raiz().locator('text=Molho bechamel').first();
  await rolarAte(vencido);
  marca('vencido');
  await espera(2.2);
  await tocar(raiz().getByRole('button', { name: /Dar baixa/ }).first());
  await espera(0.6);
  marca('baixa');
  await digitar(dialogo().locator('textarea[name="notes"]'), 'Descartado na abertura.');
  await espera(0.4);
  await tocar(dialogo().getByRole('button', { name: 'Registrar motivo' }));
  await espera(1.6);
  marca('baixa-ok');

  await irPara('Temperaturas');
  marca('temperaturas');
  await espera(0.6);
  await tocar(raiz().getByRole('button', { name: 'Nova medição', exact: true }));
  await espera(0.6);
  await tocar(dialogo().locator('select[name="equipment"]'));
  await dialogo().locator('select[name="equipment"]').selectOption({ label: 'Câmara fria 01' });
  await espera(0.4);
  await digitar(dialogo().locator('input[name="value"]'), '7,1');
  marca('digitou-temperatura');
  await espera(0.5);
  await tocar(dialogo().getByRole('button', { name: 'Salvar medição local' }));
  await espera(1.2);
  marca('temperatura-ok');
  await rolarAte(raiz().locator('table, .record-grid').first(), 'start');
  await espera(1.4);

  await irPara('Validades e lotes');
  marca('lotes');
  await espera(0.5);
  await tocar(raiz().getByRole('button', { name: 'Novo lote', exact: true }));
  await espera(0.6);
  await tocar(dialogo().locator('select[name="product"]'));
  await dialogo().locator('select[name="product"]').selectOption({ label: 'Molho de tomate' });
  await espera(0.5);
  await tocar(dialogo().locator('input[name="prepared"]'));
  await dialogo().locator('input[name="prepared"]').fill('2026-11-03');
  await espera(0.4);
  await tocar(dialogo().locator('input[name="expires"]'));
  await dialogo().locator('input[name="expires"]').fill('2026-11-06');
  await espera(0.6);
  await tocar(dialogo().getByRole('button', { name: 'Salvar e atualizar prévia' }));
  await espera(1.2);
  marca('lote-ok');
  await rolarAte(raiz().locator('table').first(), 'start');
  await espera(1.8);
  await rolarAte(raiz().getByText(/Motivos registrados/).first(), 'start');
  await espera(2.2);
  marca('fim');
} finally {
  await cdp.send('Page.stopScreencast').catch(() => {});
  await espera(0.3);
  await nav.close();
  http.close();
}

// Montagem: lista do concat com a duração de cada quadro, saída em 30 qps.
// A tela parada não gera quadro: o último fica até a marca final.
const total = Math.max(quadros.at(-1).t, ...Object.values(marcas)) + 0.5;
const linhas = quadros.map((q, i) => `file '${join(QUADROS, q.arquivo)}'\nduration ${((quadros[i + 1]?.t ?? total) - q.t).toFixed(4)}`);
linhas.push(`file '${join(QUADROS, quadros.at(-1).arquivo)}'`);
await writeFile(join(PASTA, 'quadros.txt'), linhas.join('\n'));
execFileSync(process.env.FFMPEG ?? 'ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(PASTA, 'quadros.txt'),
  '-vf', `fps=${FPS},scale=${LARG * DPR}:${ALT * DPR}:flags=lanczos,format=yuv420p`, '-c:v', 'libx264', '-crf', '16', '-preset', 'medium', join(PASTA, 'uso.mp4')], { stdio: 'inherit' });
// O relógio da gravação começa no primeiro quadro; as marcas e toques usam o
// relógio do roteiro. A diferença é pequena, mas é descontada aqui.
const desvio = 0;
await writeFile(join(PASTA, 'uso.json'), JSON.stringify({ largura: LARG * DPR, altura: ALT * DPR, duracao: +total.toFixed(2), desvio, marcas, toques }, null, 1));
await rm(QUADROS, { recursive: true, force: true });
console.log(`uso.mp4: ${total.toFixed(1)} s, ${quadros.length} quadros, ${toques.length} toques`);
