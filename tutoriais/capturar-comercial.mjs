// Telas do portal de demonstração em formato de celular (390 × 844, densidade 3)
// e uma de computador, para o vídeo comercial: tutoriais/public/comercial/.
//   node tutoriais/capturar-comercial.mjs
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const SITE = join(aqui, '..', 'site');
const PASTA = join(aqui, 'public', 'comercial');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const s = createServer(async (req, res) => {
  let arq = join(SITE, normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, ''));
  if (!arq.startsWith(SITE)) { res.writeHead(403).end(); return; }
  if (arq.endsWith('/') || !extname(arq)) arq = join(arq, 'index.html');
  try { res.writeHead(200, { 'content-type': TIPOS[extname(arq)] ?? 'application/octet-stream' }).end(await readFile(arq)); } catch { res.writeHead(404).end(); }
});
await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${s.address().port}`;
const require = createRequire(import.meta.url);
const { chromium } = (() => { try { return require('playwright'); } catch { return require(join(process.env.NODE_PATH ?? '', 'playwright')); } })();
const nav = await chromium.launch({ args: ['--lang=pt-BR'], env: { ...process.env, LANG: 'pt_BR.UTF-8', LANGUAGE: 'pt_BR' } });
await mkdir(PASTA, { recursive: true });
const TELAS = [['painel', '#dashboard'], ['temperaturas', '#temperatures'], ['lotes', '#lots'], ['rotinas', '#routines'], ['nao-conformidades', '#issues'], ['unidades', '#units']];
try {
  for (const [modo, vp, dpr] of [['celular', { width: 390, height: 844 }, 3], ['computador', { width: 1600, height: 900 }, 2]]) {
    const ctx = await nav.newContext({ viewport: vp, deviceScaleFactor: dpr, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', reducedMotion: 'reduce', isMobile: modo === 'celular', hasTouch: modo === 'celular' });
    const page = await ctx.newPage();
    await page.clock.setFixedTime(new Date('2026-11-03T09:40:00-03:00'));
    await page.addInitScript(() => { window.BopraGuiaAutomatico = false; });
    await page.goto(`${base}/portal/index.html?demo=1#dashboard`, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await page.addStyleTag({ content: '.demo-ribbon{display:none!important}' });
    for (const [nome, hash] of TELAS) {
      await page.evaluate((h) => { document.querySelector('dialog[open]')?.close(); location.hash = h; }, hash);
      await page.waitForTimeout(900);
      await page.evaluate(() => { window.scrollTo(0, 0); return document.fonts.ready; });
      await page.screenshot({ path: join(PASTA, `${modo}-${nome}.png`) });
      if (modo === 'celular') await page.screenshot({ path: join(PASTA, `${modo}-${nome}-longa.png`), fullPage: true });
      console.log(modo, nome);
    }
    await ctx.close();
  }
} finally { await nav.close(); s.close(); }
