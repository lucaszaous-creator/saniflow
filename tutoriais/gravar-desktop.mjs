// Grava o portal de demonstração na versão de computador (1440 × 900,
// densidade 2) em dois atos, para o vídeo comercial:
//   1. a responsável técnica (Consultoria Nutri+): carteira, contratos e horas,
//      convite de nutricionista e agenda da equipe;
//   2. o restaurante (Grupo Sabor, fictício): curso vencido na equipe, aviso no
//      mural e checklist de abertura.
//
//   node tutoriais/gravar-desktop.mjs
//
// Saída em tutoriais/public/comercial/desktop/: desktop.mp4 e desktop.json com
// o caminho do cursor, os cliques, os focos da câmera (retângulos em pixels do
// vídeo) e as marcas de cada passo.
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const SITE = join(aqui, '..', 'site');
const PASTA = join(aqui, 'public', 'comercial', 'desktop');
const QUADROS = join(PASTA, 'quadros');
const LARG = 1440, ALT = 900, DPR = 2, FPS = 30;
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
const ctx = await nav.newContext({ viewport: { width: LARG, height: ALT }, deviceScaleFactor: DPR, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
const page = await ctx.newPage();
await page.clock.setFixedTime(new Date('2026-11-03T08:10:00-03:00'));
await page.addInitScript(() => {
  window.BopraGuiaAutomatico = false;
  // Os textos da demonstração citam a prévia; no vídeo fica só o fato.
  const PREVIA = /\s(nesta|na|desta) prévia|\sneste navegador|\s\(prévia\)/g;
  const TROCAS = [[/Pessoa adicionada somente à prévia\. Nenhum convite foi enviado\./, 'Convite enviado.'], [/\s?somente à prévia/g, ''], [PREVIA, '']];
  const limpar = (n) => { if (n.nodeType !== 3) return; let d = n.data; for (const [re, por] of TROCAS) { d = d.replace(re, por); re.lastIndex = 0; } if (d !== n.data) n.data = d; };
  const varrer = (raiz) => { const w = document.createTreeWalker(raiz, 4); let x; while ((x = w.nextNode())) limpar(x); };
  new MutationObserver((ms) => ms.forEach((m) => { if (m.type === 'characterData') limpar(m.target); m.addedNodes.forEach((n) => (n.nodeType === 3 ? limpar(n) : varrer(n))); }))
    .observe(document, { subtree: true, childList: true, characterData: true });
  // No ato do restaurante, a conta mostrada é a do Grupo Sabor (fictício).
  setInterval(() => {
    const id = window.__identidade;
    if (!id) return;
    const pares = [['.workspace-picker b', id.org], ['.workspace-picker small', id.plano], ['.workspace-avatar', id.sigla], ['[data-profile-name]', id.nome], ['[data-profile-role]', id.papel], ['[data-profile-initials]', id.iniciais]];
    for (const [sel, txt] of pares) document.querySelectorAll(sel).forEach((n) => { if (n.textContent !== txt) n.textContent = txt; });
    document.querySelectorAll('.breadcrumb>span').forEach((n) => { if (/Nutri\+/.test(n.textContent)) n.textContent = id.org; });
  }, 50);
});
await page.goto(`http://127.0.0.1:${http.address().port}/portal/index.html?demo=1#units`, { waitUntil: 'networkidle' });
await page.getByRole('heading', { level: 1 }).first().waitFor();
await page.addStyleTag({ content: '.demo-ribbon{display:none!important} html{scroll-behavior:smooth}' });
await page.evaluate(() => document.fonts.ready);
await page.mouse.move(LARG * 0.62, ALT * 0.55);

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
const agora = () => +((Date.now() - inicio) / 1000).toFixed(2);
const espera = (s) => page.waitForTimeout(s * 1000);
const cursor = [{ t: 0, x: LARG * 0.62 * DPR, y: ALT * 0.55 * DPR }], cliques = [], focos = [], marcas = {};
let pos = { x: LARG * 0.62, y: ALT * 0.55 };
const marca = (nome) => { marcas[nome] = agora(); console.log(nome, marcas[nome]); };
const px = (r) => ({ x: Math.round(r.x * DPR), y: Math.round(r.y * DPR), w: Math.round(r.width * DPR), h: Math.round(r.height * DPR) });

// Câmera: o vídeo aproxima o retângulo marcado (com folga) a partir deste instante.
async function focar(alvo, folga = 24) {
  const r = typeof alvo.boundingBox === 'function' ? await alvo.boundingBox() : alvo;
  if (!r) throw new Error('foco sem retângulo');
  const x = Math.max(0, r.x - folga), y = Math.max(0, r.y - folga);
  focos.push({ t: agora(), ...px({ x, y, width: Math.min(LARG - x, r.width + folga * 2), height: Math.min(ALT - y, r.height + folga * 2) }) });
}
// Tabelas e grades largas: a câmera mira o lado esquerdo, onde ficam os nomes.
async function focarEsquerda(alvo, largura = 860, folga = 30) {
  const r = await alvo.boundingBox();
  if (!r) throw new Error('foco sem retângulo');
  await focar({ x: r.x, y: r.y, width: Math.min(largura, r.width), height: r.height }, folga);
}
const visaoGeral = () => focar({ x: 0, y: 0, width: LARG, height: ALT }, 0);

// Cursor: anda até o alvo em ~0,5 s (cada passo vira um ponto do caminho) e clica.
async function mover(alvo) {
  await alvo.scrollIntoViewIfNeeded();
  const r = await alvo.boundingBox();
  if (!r) throw new Error('alvo sem retângulo');
  const fim = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  const passos = 14;
  for (let i = 1; i <= passos; i++) {
    const k = i / passos, e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
    const p = { x: pos.x + (fim.x - pos.x) * e, y: pos.y + (fim.y - pos.y) * e };
    await page.mouse.move(p.x, p.y);
    cursor.push({ t: agora(), x: Math.round(p.x * DPR), y: Math.round(p.y * DPR) });
    await espera(0.032);
  }
  pos = fim;
}
async function clicar(alvo) {
  await mover(alvo);
  await espera(0.12);
  cliques.push({ t: agora(), x: Math.round(pos.x * DPR), y: Math.round(pos.y * DPR) });
  await page.mouse.down(); await page.mouse.up();
}
async function digitar(alvo, texto) { await clicar(alvo); await page.keyboard.type(texto, { delay: 38 }); }
async function escolher(alvo, rotulo) { await clicar(alvo); await espera(0.15); await alvo.selectOption({ label: rotulo }); await page.keyboard.press('Escape').catch(() => {}); }
async function preencher(alvo, valor) { await clicar(alvo); await alvo.fill(valor); }
const raiz = () => page.locator('#view-root');
const dialogo = () => page.locator('dialog[open]').first();
async function irPara(view) {
  await clicar(page.locator(`.primary-nav .nav-item[data-view="${view}"]`));
  await page.waitForFunction((v) => location.hash === `#${v}`, view);
  await espera(0.6);
  await page.evaluate(() => window.scrollTo({ top: 0 }));
}
const botao = (nome) => raiz().getByRole('button', { name: nome, exact: true }).first();
const doDialogo = (nome) => dialogo().getByRole('button', { name: nome, exact: true });

try {
  // ---------- Ato 1: responsável técnica ----------
  await visaoGeral();
  await espera(0.4);
  marca('abertura');
  await espera(5.5);
  marca('carteira');
  await focarEsquerda(raiz().locator('.record-grid'), 900);
  await espera(1.4);
  const sabor = raiz().locator('.record-grid > *').filter({ hasText: 'Restaurante Sabor' }).first();
  await mover(raiz().locator('.record-grid > *').first());
  await espera(1.2);
  await mover(sabor);
  await focar(sabor, 40);
  await espera(4.4);

  marca('contratos');
  await visaoGeral();
  await irPara('clients');
  await focarEsquerda(raiz().locator('table').first());
  await espera(2.2);
  await clicar(botao('Lançar horas'));
  await espera(0.5);
  await focar(dialogo());
  await escolher(dialogo().locator('select[name="clienteId"]'), 'Rede Sabor Bom');
  await preencher(dialogo().locator('input[name="duracao"]'), '2:30');
  await escolher(dialogo().locator('select[name="tipo"]'), 'Treinamento da equipe');
  await digitar(dialogo().locator('input[name="descricao"]'), 'Treinamento de higiene das mãos');
  await espera(0.3);
  await clicar(doDialogo('Salvar'));
  await espera(0.5);
  await focarEsquerda(raiz().locator('table').first());
  await espera(1.6);

  marca('equipe');
  await visaoGeral();
  await irPara('team');
  await focarEsquerda(raiz().locator('.record-grid').first(), 900);
  await espera(1.6);
  await clicar(botao('Convidar pessoa'));
  await espera(0.5);
  await focar(dialogo());
  await digitar(dialogo().locator('input[name="name"]'), 'Beatriz Lima');
  await escolher(dialogo().locator('select[name="role"]'), 'Nutricionista');
  await escolher(dialogo().locator('select[name="unit"]'), 'Restaurante Sabor');
  await espera(0.3);
  await clicar(doDialogo('Convidar pessoa'));
  await espera(0.6);
  await focarEsquerda(raiz().locator('.record-grid').first(), 900);
  await espera(2.0);

  marca('agenda');
  await visaoGeral();
  await irPara('agenda');
  await espera(0.8);
  await clicar(botao('Novo compromisso'));
  await espera(0.5);
  await focar(dialogo());
  await digitar(dialogo().locator('input[name="title"]'), 'Visita de boas práticas');
  await escolher(dialogo().locator('select[name="unit"]'), 'Restaurante Sabor');
  await escolher(dialogo().locator('select[name="person"]'), 'Marina Costa');
  await preencher(dialogo().locator('input[name="date"]'), '2026-11-05');
  await preencher(dialogo().locator('input[name="time"]'), '10:00');
  await espera(0.3);
  await clicar(doDialogo('Adicionar à agenda'));
  await espera(0.6);
  await focarEsquerda(raiz().locator('table').first());
  await espera(2.2);

  // ---------- Ato 2: restaurante ----------
  marca('restaurante');
  await visaoGeral();
  await page.evaluate(() => { window.__identidade = { org: 'Grupo Sabor', plano: '3 cozinhas', sigla: 'GS', nome: 'Rita Alves', papel: 'Gerente de operações', iniciais: 'RA' }; });
  await irPara('trainings');
  await espera(1.4);
  await focarEsquerda(raiz().locator('table').first());
  await espera(1.4);
  const carlos = raiz().locator('table tr').filter({ hasText: 'Carlos Mendes' }).first();
  await mover(carlos);
  await focarEsquerda(carlos, 760, 120);
  await espera(1.6);
  await clicar(botao('Atribuir curso'));
  await espera(0.5);
  await focar(dialogo());
  await escolher(dialogo().locator('select[name="cursoId"]'), 'Higiene pessoal e das mãos');
  await escolher(dialogo().locator('select[name="destino"]'), 'Carlos Mendes');
  await preencher(dialogo().locator('input[name="prazo"]'), '2026-11-10');
  await espera(0.3);
  await clicar(doDialogo('Salvar'));
  await espera(0.6);
  await focarEsquerda(raiz().locator('table').first());
  await espera(1.8);

  marca('mural');
  await visaoGeral();
  await irPara('mural');
  await espera(0.6);
  await clicar(botao('Novo aviso'));
  await espera(0.5);
  await focar(dialogo());
  await digitar(dialogo().locator('input[name="titulo"]'), 'Nova escala de limpeza');
  await preencher(dialogo().locator('textarea[name="texto"]'), 'A partir de segunda, a limpeza da coifa é às 15h.');
  await escolher(dialogo().locator('select[name="unidadeId"]'), 'Cozinha Central');
  await clicar(dialogo().locator('input[name="importante"]'));
  await espera(0.3);
  await clicar(doDialogo('Publicar'));
  await espera(0.6);
  await focar(raiz().locator('.mural-list > *').first(), 30);
  await espera(2.2);

  marca('checklist');
  await visaoGeral();
  await irPara('routines');
  await espera(0.6);
  await clicar(botao('Novo check-in'));
  await espera(0.5);
  await focar(dialogo());
  await escolher(dialogo().locator('select[name="routine"]'), 'Checklist de abertura');
  await escolher(dialogo().locator('select[name="unit"]'), 'Cozinha Central');
  await escolher(dialogo().locator('select[name="person"]'), 'Júlia Ramos');
  await preencher(dialogo().locator('input[name="time"]'), '07:30');
  await espera(0.3);
  await clicar(doDialogo('Iniciar check-in'));
  await espera(0.8);
  await visaoGeral();
  await espera(2.6);
  marca('fim');
} finally {
  await cdp.send('Page.stopScreencast').catch(() => {});
  await espera(0.3);
  await page.screenshot({ path: join(PASTA, 'ultimo.png') }).catch(() => {});
  await nav.close();
  http.close();
}

const total = Math.max(quadros.at(-1).t, ...Object.values(marcas)) + 0.5;
const linhas = quadros.map((q, i) => `file '${join(QUADROS, q.arquivo)}'\nduration ${((quadros[i + 1]?.t ?? total) - q.t).toFixed(4)}`);
linhas.push(`file '${join(QUADROS, quadros.at(-1).arquivo)}'`);
await writeFile(join(PASTA, 'quadros.txt'), linhas.join('\n'));
execFileSync(process.env.FFMPEG ?? 'ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(PASTA, 'quadros.txt'),
  '-vf', `fps=${FPS},scale=${LARG * DPR}:${ALT * DPR}:flags=lanczos,format=yuv420p`, '-c:v', 'libx264', '-crf', '17', '-preset', 'medium', join(PASTA, 'desktop.mp4')], { stdio: 'inherit' });
await writeFile(join(PASTA, 'desktop.json'), JSON.stringify({ largura: LARG * DPR, altura: ALT * DPR, duracao: +total.toFixed(2), marcas, cursor, cliques, focos }, null, 1));
await rm(QUADROS, { recursive: true, force: true });
console.log(`desktop.mp4: ${total.toFixed(1)} s, ${quadros.length} quadros, ${cliques.length} cliques, ${focos.length} focos`);
