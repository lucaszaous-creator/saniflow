#!/usr/bin/env node
// Avisa os buscadores do IndexNow (Bing e parceiros) das páginas do sitemap
// publicado. O ChatGPT e o Copilot buscam pelo índice do Bing; o Google não usa
// IndexNow e lê o sitemap pelo Search Console.
//
//   node ferramentas/avisar-buscadores.mjs --chave CHAVE [--site dist/site] [--ensaio]
//
// A mesma chave precisa ter sido publicada com
// `publicar-site.mjs --indexnow-chave CHAVE`, que grava CHAVE.txt na raiz.
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export async function avisarBuscadores({ pasta, chave, ensaio = false, enviar = fetch }) {
  const sitemap = await readFile(join(pasta, 'sitemap.xml'), 'utf8');
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url]) => url);
  if (!urls.length) throw new Error('O sitemap.xml não tem páginas.');
  const { host, origin } = new URL(urls[0]);
  const publicada = await readFile(join(pasta, `${chave}.txt`), 'utf8').catch(() => '');
  if (publicada.trim() !== chave) throw new Error(`Publique a chave antes: ${chave}.txt não está no site gerado.`);
  const corpo = { host, key: chave, keyLocation: `${origin}/${chave}.txt`, urlList: urls };
  if (ensaio) return { enviado: false, corpo };
  const resposta = await enviar('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(corpo),
  });
  // 200 e 202 são aceitação; 403 é chave não encontrada no site; 422 é URL fora do host.
  if (resposta.status !== 200 && resposta.status !== 202) throw new Error(`IndexNow respondeu ${resposta.status}: ${await resposta.text()}`);
  return { enviado: true, status: resposta.status, corpo };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const args = process.argv.slice(2);
  const valor = nome => { const i = args.indexOf(nome); return i >= 0 ? args[i + 1] : undefined; };
  const chave = valor('--chave');
  if (!chave) { console.error('Uso: node ferramentas/avisar-buscadores.mjs --chave CHAVE [--site dist/site] [--ensaio]'); process.exit(2); }
  const resultado = await avisarBuscadores({ pasta: resolve(raiz, valor('--site') ?? 'dist/site'), chave, ensaio: args.includes('--ensaio') });
  console.log(resultado.enviado
    ? `IndexNow aceitou ${resultado.corpo.urlList.length} páginas (HTTP ${resultado.status}).`
    : `Ensaio: enviaria ${resultado.corpo.urlList.length} páginas de ${resultado.corpo.host}.`);
}
