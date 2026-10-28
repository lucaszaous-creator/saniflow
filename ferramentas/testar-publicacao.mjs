import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { publicarSite } from './publicar-site.mjs';
import { avisarBuscadores } from './avisar-buscadores.mjs';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const NOINDEX = '<meta name="robots" content="noindex,follow">';
const pagina = (lingua, canonica, alternativas = '', extra = '') =>
  `<!doctype html><html lang="${lingua}"><head>${NOINDEX}<link rel="canonical" href="${canonica}">${alternativas}</head><body>${extra}</body></html>`;
const pares = '<link rel="alternate" hreflang="pt-BR" href="https://bopra.example/"><link rel="alternate" hreflang="es" href="https://bopra.example/es/"><link rel="alternate" hreflang="x-default" href="https://bopra.example/">';

async function montar(arquivos) {
  const pasta = await mkdtemp(join(tmpdir(), 'publicar-'));
  for (const [caminho, texto] of Object.entries(arquivos)) {
    await mkdir(dirname(join(pasta, 'site', caminho)), { recursive: true });
    await writeFile(join(pasta, 'site', caminho), texto);
  }
  return pasta;
}

const SITE = {
  'index.html': pagina('pt-BR', 'https://bopra.example/', pares, '<a href="mailto:contato@bopra.example">contato</a>'),
  'es/index.html': pagina('es', 'https://bopra.example/es/', pares),
  'portal/index.html': `<!doctype html><html><head>${NOINDEX}</head><body>portal</body></html>`,
  'llms.txt': '- [Bopra](https://bopra.example/)\n- [Bopra en español](https://bopra.example/es/)\n',
};

test('troca o domínio, libera a indexação e gera sitemap e robots', async () => {
  const pasta = await montar(SITE);
  try {
    const destino = join(pasta, 'saida');
    await publicarSite({ origem: join(pasta, 'site'), destino, dominio: 'https://bopra.com.br', contato: 'oi@bopra.com.br', indexar: true, hoje: '2026-10-27' });
    const inicio = await readFile(join(destino, 'index.html'), 'utf8');
    assert.match(inicio, /<meta name="robots" content="index,follow">/);
    assert.match(inicio, /href="https:\/\/bopra\.com\.br\/es\/"/);
    assert.match(inicio, /mailto:oi@bopra\.com\.br/);
    assert.match(await readFile(join(destino, 'portal/index.html'), 'utf8'), /noindex/);
    assert.equal(await readFile(join(destino, 'llms.txt'), 'utf8'), '- [Bopra](https://bopra.com.br/)\n- [Bopra en español](https://bopra.com.br/es/)\n');
    const mapa = await readFile(join(destino, 'sitemap.xml'), 'utf8');
    assert.match(mapa, /<loc>https:\/\/bopra\.com\.br\/<\/loc>/);
    assert.match(mapa, /<loc>https:\/\/bopra\.com\.br\/es\/<\/loc>/);
    assert.match(mapa, /hreflang="es" href="https:\/\/bopra\.com\.br\/es\/"/);
    assert.doesNotMatch(mapa, /portal/);
    const robots = await readFile(join(destino, 'robots.txt'), 'utf8');
    assert.match(robots, /Sitemap: https:\/\/bopra\.com\.br\/sitemap\.xml/);
    // Cada robô de IA tem bloco próprio, e cada bloco repete o portal fechado.
    for (const robo of ['GPTBot', 'OAI-SearchBot', 'ClaudeBot', 'Claude-SearchBot', 'PerplexityBot', 'Google-Extended', '*']) {
      assert.match(robots, new RegExp(`User-agent: ${robo.replace('*', '\\*')}\nAllow: /\nDisallow: /portal/\n`), robo);
    }
    // Versão em Markdown de cada página, anunciada no <head>, e llms-full.txt.
    assert.match(inicio, /<link rel="alternate" type="text\/markdown" href="https:\/\/bopra\.com\.br\/index\.html\.md">/);
    assert.match(await readFile(join(destino, 'index.html.md'), 'utf8'), /^URL: https:\/\/bopra\.com\.br\/\n/);
    assert.match(await readFile(join(destino, 'es/index.html.md'), 'utf8'), /^URL: https:\/\/bopra\.com\.br\/es\/\n/);
    const completo = await readFile(join(destino, 'llms-full.txt'), 'utf8');
    assert.match(completo, /URL: https:\/\/bopra\.com\.br\/es\//);
    assert.doesNotMatch(completo, /<[a-z]/);
  } finally { await rm(pasta, { recursive: true, force: true }); }
});

test('sem --indexar, o ensaio continua fechado para buscadores', async () => {
  const pasta = await montar(SITE);
  try {
    const destino = join(pasta, 'saida');
    await publicarSite({ origem: join(pasta, 'site'), destino, dominio: 'https://bopra.com.br' });
    assert.match(await readFile(join(destino, 'index.html'), 'utf8'), /noindex/);
    assert.equal(await readFile(join(destino, 'robots.txt'), 'utf8'), 'User-agent: *\nDisallow: /\n');
  } finally { await rm(pasta, { recursive: true, force: true }); }
});

test('recusa publicar com e-mail provisório, sem canônica ou com hreflang sem volta', async () => {
  const casos = [
    [SITE, /Endereço provisório/, { contato: undefined }],
    [{ ...SITE, 'guia.html': `<!doctype html><html><head>${NOINDEX}</head></html>` }, /sem canônica: guia\.html/, {}],
    [{ ...SITE, 'es/index.html': pagina('es', 'https://bopra.example/es/') }, /não aponta de volta/, {}],
    [SITE, /Domínio inválido/, { dominio: 'https://bopra.example' }],
    [{ ...SITE, 'llms.txt': '- [Bopra](https://bopra.example/)\n' }, /fora do llms\.txt: https:\/\/bopra\.com\.br\/es\//, {}],
    [SITE, /chave do IndexNow/, { chaveIndexNow: 'curta' }],
  ];
  for (const [arquivos, erro, opcoes] of casos) {
    const pasta = await montar(arquivos);
    try {
      await assert.rejects(publicarSite({ origem: join(pasta, 'site'), destino: join(pasta, 'saida'), dominio: 'https://bopra.com.br', contato: 'oi@bopra.com.br', indexar: true, ...opcoes }), erro);
    } finally { await rm(pasta, { recursive: true, force: true }); }
  }
});

test('o site do repositório publica com indexação sem sobras nem hreflang quebrado', async () => {
  const pasta = await mkdtemp(join(tmpdir(), 'publicar-real-'));
  try {
    const { paginas } = await publicarSite({ origem: join(raiz, 'site'), destino: join(pasta, 'saida'), dominio: 'https://bopra.com.br', contato: 'oi@bopra.com.br', indexar: true });
    assert.ok(paginas.includes('https://bopra.com.br/'), 'a landing precisa estar no sitemap');
    assert.ok(paginas.every(url => !url.includes('/portal/')), 'o portal não entra no sitemap');
  } finally { await rm(pasta, { recursive: true, force: true }); }
});

test('avisa o IndexNow com as páginas do sitemap e a chave publicada', async () => {
  const pasta = await montar(SITE);
  try {
    const destino = join(pasta, 'saida');
    await publicarSite({ origem: join(pasta, 'site'), destino, dominio: 'https://bopra.com.br', contato: 'oi@bopra.com.br', indexar: true, chaveIndexNow: 'chave-de-teste-123' });
    assert.equal(await readFile(join(destino, 'chave-de-teste-123.txt'), 'utf8'), 'chave-de-teste-123');
    let pedido;
    const resultado = await avisarBuscadores({ pasta: destino, chave: 'chave-de-teste-123', enviar: async (url, opcoes) => { pedido = { url, corpo: JSON.parse(opcoes.body) }; return { status: 202, text: async () => '' }; } });
    assert.equal(resultado.enviado, true);
    assert.equal(pedido.url, 'https://api.indexnow.org/indexnow');
    assert.deepEqual(pedido.corpo, { host: 'bopra.com.br', key: 'chave-de-teste-123', keyLocation: 'https://bopra.com.br/chave-de-teste-123.txt', urlList: ['https://bopra.com.br/', 'https://bopra.com.br/es/'] });
    await assert.rejects(avisarBuscadores({ pasta: destino, chave: 'outra-chave-456' }), /Publique a chave antes/);
  } finally { await rm(pasta, { recursive: true, force: true }); }
});
