// Captura as telas de cada vídeo no portal, com a conta local.
//
//   node tutoriais/capturar.mjs [id-do-video ...]
//
// Sobe o servidor local (api/scripts/localhost-server.mjs: site, portal e API
// com Auth, banco e cobrança simulados, num estado próprio apagado a cada
// produção), entra com a conta local da responsável técnica, como o e2e, e
// serve ao portal o snapshot da conta mais os dados de exemplo de
// tests/apoio/previa-dados.ts (um lote vencido, uma leitura fora da faixa e uma
// não conformidade), pela rota do snapshot interceptada no navegador. Nada é
// gravado no servidor para os vídeos.
//
// Abre num Chromium de 1600 × 900 com densidade 2 (a câmera do vídeo aproxima
// até 2x sem borrar), roda o preparar de cada cena e grava em
// tutoriais/public/<id>/: cena-N.png e roteiro.json (falas, balões e o
// retângulo do foco em pixels do vídeo, 1920 × 1080).
//
// O servidor local usa portas fixas (4173, 8080 e 8291): pare outro que esteja
// rodando (pkill -f localhost-server.mjs) antes de produzir.
import { spawn } from 'node:child_process';
import { rm, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VIDEOS } from './roteiros.mjs';
import { comDadosDaPrevia, snapshotReal } from '../tests/apoio/previa-dados.ts';
import { localCredentials } from '../api/scripts/localhost-app.mjs';

const aqui = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(aqui, '..');
const PORTAL = 'http://localhost:4173';
const ESTADO = 'tutoriais-state.json';
const LARGURA = 1600, ALTURA = 900, ESCALA_VIDEO = 1920 / LARGURA;

function playwright() {
  const require = createRequire(import.meta.url);
  try { return require('playwright'); } catch { return require(join(process.env.NODE_PATH ?? '', 'playwright')); }
}

async function respondendo() {
  try { return (await fetch(`${PORTAL}/portal/`)).ok; } catch { return false; }
}

/** Sobe o servidor local num estado novo e espera o portal responder. */
async function servidorLocal() {
  if (await respondendo()) throw new Error(`Já há um servidor em ${PORTAL}. Pare-o (pkill -f localhost-server.mjs) e rode de novo.`);
  await rm(join(RAIZ, 'tmp', 'localhost', ESTADO), { force: true });
  const filho = spawn(process.execPath, [join(RAIZ, 'api', 'scripts', 'localhost-server.mjs')], {
    cwd: RAIZ, env: { ...process.env, BOPRA_LOCAL_STATE_PATH: ESTADO }, stdio: ['ignore', 'ignore', 'inherit'],
  });
  let saiu = null;
  filho.once('exit', (codigo) => { saiu = codigo ?? 1; });
  for (const inicio = Date.now(); Date.now() - inicio < 60_000;) {
    if (saiu !== null) throw new Error(`O servidor local saiu com o código ${saiu}.`);
    if (await respondendo()) return filho;
    await new Promise((ok) => setTimeout(ok, 300));
  }
  filho.kill();
  throw new Error('O servidor local não respondeu em 60 s.');
}

/** Hoje às 9h40 em São Paulo: a saudação diz "Bom dia" e as datas de exemplo batem com o relógio da página. */
function manhaDeHoje() {
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  return new Date(`${hoje}T09:40:00-03:00`);
}

/** Entra com a conta local e passa a servir o snapshot com os dados de exemplo. */
async function entrar(page) {
  await page.goto(`${PORTAL}/portal/`, { waitUntil: 'networkidle' });
  await page.locator('#login-email').fill(localCredentials.email);
  await page.locator('#login-password').fill(localCredentials.senha);
  await page.getByRole('button', { name: 'Entrar na minha conta' }).click();
  await page.locator('#portal-screen:not([hidden])').waitFor({ timeout: 30_000 });
  const { snap } = comDadosDaPrevia(await snapshotReal(page));
  await page.route('**/v1/portal/snapshot**', (rota) => rota.fulfill({ json: snap }));
  await page.goto(`${PORTAL}/portal/?r=${Date.now()}#dashboard`, { waitUntil: 'networkidle' });
  await page.locator('#portal-screen:not([hidden])').waitFor({ timeout: 30_000 });
  await page.getByRole('heading', { level: 1 }).first().waitFor();
}

const pedidos = process.argv.slice(2);
const videos = pedidos.length ? VIDEOS.filter((v) => pedidos.includes(v.id)) : VIDEOS;
if (!videos.length) { console.error(`Nenhum vídeo com esse id. Ids: ${VIDEOS.map((v) => v.id).join(', ')}`); process.exit(2); }

const servidor = await servidorLocal();
const { chromium } = playwright();
// --lang: campos de data e número no formato brasileiro (03/11/2026, 4,5).
const navegador = await chromium.launch({ args: ['--lang=pt-BR'], env: { ...process.env, LANG: 'pt_BR.UTF-8', LANGUAGE: 'pt_BR' } });
try {
  for (const video of videos) {
    const contexto = await navegador.newContext({ viewport: { width: LARGURA, height: ALTURA }, deviceScaleFactor: 2, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', reducedMotion: 'reduce' });
    const page = await contexto.newPage();
    await page.clock.setFixedTime(manhaDeHoje());
    await page.addInitScript(() => { window.BopraGuiaAutomatico = false; });
    await entrar(page);
    console.log(`${video.id}: portal aberto com a conta local`);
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
  servidor.kill();
}
