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
//
// Dados da empresa (razão social, CNPJ, sede, foro e encarregado) vêm de um
// lugar só, site/dados-da-empresa.json, e entram nas páginas legais no lugar de
// cada <span data-empresa="campo">. Com --indexar (produção), campo vazio para a
// publicação; --aceitar-dados-da-empresa-pendentes publica assim mesmo, com o
// marcador "[a preencher: ...]" à vista (docs/dados-da-empresa.md).
//
// Os botões das lojas de aplicativo vêm de site/lojas.json (ferramentas/lojas.mjs):
// só a loja com endereço ganha botão, e sem endereço nenhum o lugar some
// (docs/lojas/README.md).
import { cp, lstat, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { markdownDeHtml } from './markdown-de-html.mjs';
import { LOJAS, lerLojas, preencherLojas, validarLojas } from './lojas.mjs';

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
export const DADOS_DA_EMPRESA = 'dados-da-empresa.json';
const LEGADO = new Set(['saniflow-mark.png', 'saniflow-comercial-30s.mp4', DADOS_DA_EMPRESA, LOJAS]);
const CAMPO_DA_EMPRESA = /<span data-empresa="([a-z_]+)">([^<]*)<\/span>/g;
export const CAMPOS_DA_EMPRESA = ['razao_social', 'cnpj', 'endereco', 'foro', 'encarregado'];
// "dispensado": agente de tratamento de pequeno porte, sem encarregado nomeado
// (Resolução CD/ANPD nº 2/2022, art. 11); o canal de contato continua valendo.
const ENCARREGADO_DISPENSADO = {
  'pt-BR': 'não nomeado, por se tratar de agente de tratamento de pequeno porte (Resolução CD/ANPD nº 2/2022, art. 11); o canal de comunicação com os titulares é o e-mail abaixo',
  es: 'no designado, por tratarse de un agente de tratamiento de pequeño porte (Resolución CD/ANPD nº 2/2022, art. 11); el canal de comunicación con los titulares es el correo indicado a continuación',
};

// CNPJ numérico ou alfanumérico (IN RFB nº 2.229/2024): 12 caracteres e dois
// dígitos verificadores pelo módulo 11, cada caractere valendo o código ASCII − 48.
export function cnpjDaEmpresa(valor) {
  const limpo = String(valor ?? '').toUpperCase().replace(/[./\s-]/g, '');
  if (!/^[0-9A-Z]{12}\d{2}$/.test(limpo) || /^(.)\1{13}$/.test(limpo)) return null;
  const digito = (base) => {
    let soma = 0;
    for (let i = 0; i < base.length; i++) soma += (base.charCodeAt(base.length - 1 - i) - 48) * (2 + (i % 8));
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  if (digito(limpo.slice(0, 12)) !== Number(limpo[12]) || digito(limpo.slice(0, 13)) !== Number(limpo[13])) return null;
  return `${limpo.slice(0, 2)}.${limpo.slice(2, 5)}.${limpo.slice(5, 8)}/${limpo.slice(8, 12)}-${limpo.slice(12)}`;
}

const escapar = (texto) => texto.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// O valor publicado de um campo, ou null enquanto não foi preenchido.
function valorDaEmpresa(empresa, campo, lingua) {
  const bruto = typeof empresa?.[campo] === 'string' ? empresa[campo].trim() : '';
  if (!bruto) return null;
  if (campo === 'cnpj') {
    const cnpj = cnpjDaEmpresa(bruto);
    if (!cnpj) throw new Error(`CNPJ inválido em ${DADOS_DA_EMPRESA}: confira os dígitos.`);
    return cnpj;
  }
  if (campo === 'encarregado' && bruto.toLowerCase() === 'dispensado') return ENCARREGADO_DISPENSADO[lingua === 'es' ? 'es' : 'pt-BR'];
  return bruto;
}

// Troca cada <span data-empresa="campo"> pelo valor do arquivo. Devolve o texto
// e os campos que continuam pendentes (o marcador fica como está).
export function preencherDadosDaEmpresa(texto, empresa) {
  const lingua = texto.match(/<html[^>]*\blang="([^"]+)"/)?.[1] ?? 'pt-BR';
  const pendentes = new Set();
  const preenchido = texto.replace(CAMPO_DA_EMPRESA, (marcador, campo) => {
    if (!CAMPOS_DA_EMPRESA.includes(campo)) throw new Error(`Campo da empresa desconhecido: ${campo}`);
    const valor = valorDaEmpresa(empresa, campo, lingua);
    if (valor === null) { pendentes.add(campo); return marcador; }
    return `<span data-empresa="${campo}">${escapar(valor)}</span>`;
  });
  return { texto: preenchido, pendentes };
}

export async function publicarSite({ origem, destino, dominio, contato, indexar = false, chaveIndexNow, empresa, lojas, aceitarDadosPendentes = false, hoje = new Date().toISOString().slice(0, 10) }) {
  if (chaveIndexNow !== undefined && !/^[a-zA-Z0-9-]{8,128}$/.test(chaveIndexNow)) throw new Error('A chave do IndexNow precisa ter de 8 a 128 letras, números ou hífens.');
  const url = new URL(dominio);
  if (url.protocol !== 'https:' || url.hostname === 'bopra.example') throw new Error(`Domínio inválido: ${dominio}`);
  const base = url.origin + '/';

  try { if ((await lstat(destino)).isSymbolicLink()) throw new Error('Destino não pode ser um link.'); }
  catch (erro) { if (erro.code !== 'ENOENT') throw erro; }
  if (empresa === undefined) {
    try { empresa = JSON.parse(await readFile(join(origem, DADOS_DA_EMPRESA), 'utf8')); }
    catch (erro) { if (erro.code !== 'ENOENT') throw new Error(`${DADOS_DA_EMPRESA} ilegível: ${erro.message}`); empresa = {}; }
  }
  lojas = lojas === undefined ? await lerLojas(origem) : validarLojas(lojas);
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
  const pendentes = new Map();
  for (const arquivo of arquivos.filter(a => TEXTO.test(a))) {
    const caminho = join(destino, arquivo);
    let texto = (await readFile(caminho, 'utf8')).replaceAll(PROVISORIO, base);
    if (contato) texto = texto.replaceAll(CONTATO_PROVISORIO, contato);
    if (arquivo.endsWith('.html')) {
      const dados = preencherDadosDaEmpresa(preencherLojas(texto, lojas), empresa);
      texto = dados.texto;
      for (const campo of dados.pendentes) pendentes.set(campo, [...(pendentes.get(campo) ?? []), arquivo]);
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
  if (indexar && pendentes.size && !aceitarDadosPendentes) {
    const lista = [...pendentes].map(([campo, onde]) => `${campo} (${onde.join(', ')})`).join('; ');
    throw new Error(`Dados da empresa pendentes nas páginas legais: ${lista}. Preencha site/${DADOS_DA_EMPRESA} (docs/dados-da-empresa.md).`);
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
  return { base, paginas: [...porUrl.keys()], dadosPendentes: [...pendentes.keys()] };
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
  if (!dominio) { console.error('Uso: node ferramentas/publicar-site.mjs --dominio https://seu-dominio --contato email@seu-dominio [--indexar] [--indexnow-chave CHAVE] [--destino dist/site] [--aceitar-dados-da-empresa-pendentes]'); process.exit(2); }
  const destino = resolve(raiz, valor('--destino') ?? 'dist/site');
  if (!destino.startsWith(join(raiz, 'dist') + sep)) { console.error('O destino precisa ficar dentro de dist/.'); process.exit(2); }
  const { base, paginas, dadosPendentes } = await publicarSite({ origem: join(raiz, 'site'), destino, dominio, contato: valor('--contato'), indexar: args.includes('--indexar'), chaveIndexNow: valor('--indexnow-chave'), aceitarDadosPendentes: args.includes('--aceitar-dados-da-empresa-pendentes') })
    .catch((erro) => { console.error(`ERRO: ${erro.message}`); process.exit(1); });
  console.log(`Site gerado em ${relative(raiz, destino)} para ${base}: ${paginas.length} páginas no sitemap${args.includes('--indexar') ? ', indexação liberada' : ', ainda com noindex (ensaio)'}.`);
  if (dadosPendentes.length) console.warn(`Atenção: as páginas legais saíram com dados da empresa a preencher (${dadosPendentes.join(', ')}). Não venda antes de preencher site/${DADOS_DA_EMPRESA} (docs/dados-da-empresa.md).`);
}
