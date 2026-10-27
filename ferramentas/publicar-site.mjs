#!/usr/bin/env node
// Gera o site público para a VPS a partir de site/: troca o domínio provisório
// (https://bopra.example/) pelo real, libera a indexação das páginas públicas e
// cria sitemap.xml, robots.txt (com os robôs de IA por nome), a versão em
// Markdown de cada página e llms-full.txt. O portal nunca é indexado.
//
//   node ferramentas/publicar-site.mjs --dominio https://bopra.com.br --contato contato@bopra.com.br --indexar
//
// Sem --indexar, o resultado continua com noindex e robots fechado (ensaio).
// A publicação falha, em vez de sair pela metade, se sobrar endereço provisório,
// se uma página pública não tiver canônica ou se as versões de idioma não se
// apontarem de volta.
import { cp, lstat, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { markdownDeHtml } from './markdown-de-html.mjs';

const PROVISORIO = 'https://bopra.example/';
const CONTATO_PROVISORIO = 'contato@bopra.example';
const NOINDEX = '<meta name="robots" content="noindex,follow">';
const INDEX = '<meta name="robots" content="index,follow">';
const TEXTO = /\.(html|txt|xml|json|webmanifest|js|css|md)$/;
// Robôs de busca e de assistentes de IA liberados por nome. Quem tem bloco
// próprio ignora o bloco `*`, então cada bloco repete o que fica fechado.
const ROBOS = ['Googlebot', 'Bingbot', 'Google-Extended', 'Applebot', 'Applebot-Extended', 'GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Perplexity-User', 'CCBot', '*'];
const FECHADO = ['/portal/', '/demo.html', '/mobile-preview.html'];
// Fora do índice: o portal, a demonstração e a prévia embutida do app.
const PRIVADA = /^(portal\/|demo\.html$|mobile-preview\.html$)/;
const LEGADO = new Set(['saniflow-mark.png', 'saniflow-comercial-30s.mp4']);

export async function publicarSite({ origem, destino, dominio, contato, indexar = false, chaveIndexNow, hoje = new Date().toISOString().slice(0, 10) }) {
  if (chaveIndexNow !== undefined && !/^[a-zA-Z0-9-]{8,128}$/.test(chaveIndexNow)) throw new Error('A chave do IndexNow precisa ter de 8 a 128 letras, números ou hífens.');
  const url = new URL(dominio);
  if (url.protocol !== 'https:' || url.hostname === 'bopra.example') throw new Error(`Domínio inválido: ${dominio}`);
  const base = url.origin + '/';

  try { if ((await lstat(destino)).isSymbolicLink()) throw new Error('Destino não pode ser um link.'); }
  catch (erro) { if (erro.code !== 'ENOENT') throw erro; }
  await rm(destino, { recursive: true, force: true });
  await mkdir(destino, { recursive: true });
  await cp(origem, destino, { recursive: true, filter: async caminho => {
    const partes = caminho.slice(origem.length).split(/[\\/]/);
    if (partes.some(parte => LEGADO.has(parte) || parte.startsWith('.') || parte === 'test')) return false;
    if ((await lstat(caminho)).isSymbolicLink()) throw new Error(`Links não são aceitos no site publicado: ${caminho}`);
    return true;
  } });

  const arquivos = await listar(destino);
  const paginas = [];
  const sobras = [];
  for (const arquivo of arquivos.filter(a => TEXTO.test(a))) {
    const caminho = join(destino, arquivo);
    let texto = (await readFile(caminho, 'utf8')).replaceAll(PROVISORIO, base);
    if (contato) texto = texto.replaceAll(CONTATO_PROVISORIO, contato);
    if (arquivo.endsWith('.html')) {
      const privada = PRIVADA.test(arquivo);
      if (indexar && !privada) texto = texto.replaceAll(NOINDEX, INDEX);
      paginas.push({ arquivo, privada, texto });
    }
    if (texto.includes('bopra.example')) sobras.push(arquivo);
    await writeFile(caminho, texto);
  }
  if (indexar && sobras.length) {
    throw new Error(`Endereço provisório ainda presente (use --contato para o e-mail): ${sobras.join(', ')}`);
  }

  const publicas = paginas.filter(p => !p.privada && p.texto.includes(indexar ? INDEX : NOINDEX));
  const porUrl = new Map();
  for (const pagina of publicas) {
    const canonica = atributo(pagina.texto, /<link\s+rel="canonical"\s+href="([^"]+)"/);
    if (!canonica) throw new Error(`Página pública sem canônica: ${pagina.arquivo}`);
    if (!canonica.startsWith(base)) throw new Error(`Canônica fora do domínio em ${pagina.arquivo}: ${canonica}`);
    const alternativas = [...pagina.texto.matchAll(/<link\s+rel="alternate"\s+hreflang="([^"]+)"\s+href="([^"]+)"/g)].map(([, lingua, href]) => ({ lingua, href }));
    const modificada = atributo(pagina.texto, /"dateModified"\s*:\s*"(\d{4}-\d{2}-\d{2})/) ?? hoje;
    porUrl.set(canonica, { ...pagina, canonica, alternativas, modificada });
  }
  // hreflang só vale quando é recíproco: cada versão precisa apontar de volta.
  for (const pagina of porUrl.values()) {
    for (const { lingua, href } of pagina.alternativas) {
      if (lingua === 'x-default' || href === pagina.canonica) continue;
      const outra = porUrl.get(href);
      if (!outra) throw new Error(`${pagina.arquivo} aponta ${lingua} para ${href}, que não é uma página pública`);
      if (!outra.alternativas.some(a => a.href === pagina.canonica)) throw new Error(`${outra.arquivo} não aponta de volta para ${pagina.canonica}`);
    }
  }

  // Cada página pública também em Markdown (padrão llms.txt: `pagina.html.md`),
  // anunciada no <head>, e tudo junto em llms-full.txt para assistentes de IA.
  const llms = await readFile(join(destino, 'llms.txt'), 'utf8').catch(() => '');
  const foraDoLlms = [...porUrl.keys()].filter(url => !llms.includes(`(${url})`));
  if (foraDoLlms.length) throw new Error(`Páginas públicas fora do llms.txt: ${foraDoLlms.join(', ')}`);
  const completos = [];
  for (const pagina of [...porUrl.values()].sort((a, b) => a.canonica.localeCompare(b.canonica))) {
    const urlMarkdown = pagina.canonica.endsWith('/') ? `${pagina.canonica}index.html.md` : `${pagina.canonica}.md`;
    const markdown = `URL: ${pagina.canonica}\nAtualizado em: ${pagina.modificada}\n\n${markdownDeHtml(pagina.texto, pagina.canonica)}`;
    await writeFile(join(destino, urlMarkdown.slice(base.length)), markdown);
    completos.push(markdown);
    const anuncio = `<link rel="alternate" type="text/markdown" href="${urlMarkdown}">`;
    if (!pagina.texto.includes(anuncio)) await writeFile(join(destino, pagina.arquivo), pagina.texto.replace('</head>', `  ${anuncio}\n</head>`));
  }
  await writeFile(join(destino, 'llms-full.txt'), [llms.trim(), ...completos.map(m => m.trim())].join('\n\n---\n\n') + '\n');
  if (chaveIndexNow) await writeFile(join(destino, `${chaveIndexNow}.txt`), chaveIndexNow);

  const entradas = [...porUrl.values()].sort((a, b) => a.canonica.localeCompare(b.canonica)).map(pagina => [
    '  <url>',
    `    <loc>${pagina.canonica}</loc>`,
    `    <lastmod>${pagina.modificada}</lastmod>`,
    ...pagina.alternativas.map(({ lingua, href }) => `    <xhtml:link rel="alternate" hreflang="${lingua}" href="${href}"/>`),
    '  </url>',
  ].join('\n'));
  await writeFile(join(destino, 'sitemap.xml'), [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...entradas,
    '</urlset>',
    '',
  ].join('\n'));
  await writeFile(join(destino, 'robots.txt'), indexar
    ? ROBOS.map(robo => [`User-agent: ${robo}`, 'Allow: /', ...FECHADO.map(caminho => `Disallow: ${caminho}`)].join('\n')).join('\n\n') + `\n\nSitemap: ${base}sitemap.xml\n`
    : 'User-agent: *\nDisallow: /\n');
  return { base, paginas: [...porUrl.keys()] };
}

const atributo = (texto, padrao) => texto.match(padrao)?.[1];

async function listar(pasta, prefixo = '') {
  const saida = [];
  for (const item of await readdir(join(pasta, prefixo), { withFileTypes: true })) {
    const caminho = prefixo ? `${prefixo}/${item.name}` : item.name;
    if (item.isDirectory()) saida.push(...await listar(pasta, caminho));
    else saida.push(caminho);
  }
  return saida;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const args = process.argv.slice(2);
  const valor = nome => { const i = args.indexOf(nome); return i >= 0 ? args[i + 1] : undefined; };
  const dominio = valor('--dominio');
  if (!dominio) { console.error('Uso: node ferramentas/publicar-site.mjs --dominio https://seu-dominio --contato email@seu-dominio [--indexar] [--indexnow-chave CHAVE] [--destino dist/site]'); process.exit(2); }
  const destino = resolve(raiz, valor('--destino') ?? 'dist/site');
  if (!destino.startsWith(join(raiz, 'dist') + sep)) { console.error('O destino precisa ficar dentro de dist/.'); process.exit(2); }
  const { base, paginas } = await publicarSite({ origem: join(raiz, 'site'), destino, dominio, contato: valor('--contato'), indexar: args.includes('--indexar'), chaveIndexNow: valor('--indexnow-chave') });
  console.log(`Site gerado em ${relative(raiz, destino)} para ${base}: ${paginas.length} páginas no sitemap${args.includes('--indexar') ? ', indexação liberada' : ', ainda com noindex (ensaio)'}.`);
}
