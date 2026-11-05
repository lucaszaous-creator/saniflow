// Botões das lojas de aplicativo no site, a partir de um lugar só: site/lojas.json
// ({"android": "<endereço no Google Play>", "ios": "<endereço na App Store>"}).
//
// O HTML guarda só o lugar dos botões, <div class="store-links" data-lojas></div>.
// Na publicação (ferramentas/publicar-site.mjs) e no servidor local
// (api/scripts/localhost-server.mjs), cada lugar recebe o botão de cada loja com
// endereço preenchido; sem nenhum endereço, o lugar some. Assim o site nunca
// carrega link de loja vazio. Como preencher: docs/lojas/README.md.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const LOJAS = 'lojas.json';

const DESTINOS = {
  android: { host: 'play.google.com', caminho: '/store/apps/details' },
  ios: { host: 'apps.apple.com', caminho: '/' },
};

// Ícones de traço único, genéricos (sem a arte de marca das lojas).
const ICONES = {
  android: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7 4.5v15l12-7.5z"/></svg>',
  ios: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="6" y="2.5" width="12" height="19" rx="3"/><path d="M10.5 18.5h3"/></svg>',
};

const ROTULOS = {
  'pt-BR': { android: 'Disponível no Google Play', ios: 'Baixar na App Store' },
  es: { android: 'Disponible en Google Play', ios: 'Descargar en App Store' },
};

const LUGAR = /<div class="store-links" data-lojas><\/div>/g;

const escapar = (texto) => texto.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Confere site/lojas.json e devolve só os endereços preenchidos, sem parâmetro de rastreio. */
export function validarLojas(lojas) {
  if (lojas === null || typeof lojas !== 'object' || Array.isArray(lojas)) throw new Error(`${LOJAS} precisa ser um objeto {"android": "", "ios": ""}.`);
  const sobra = Object.keys(lojas).filter((loja) => !(loja in DESTINOS));
  if (sobra.length) throw new Error(`Loja desconhecida em ${LOJAS}: ${sobra.join(', ')}`);
  const validas = {};
  for (const [loja, { host, caminho }] of Object.entries(DESTINOS)) {
    const bruto = typeof lojas[loja] === 'string' ? lojas[loja].trim() : '';
    if (lojas[loja] !== undefined && typeof lojas[loja] !== 'string') throw new Error(`O endereço de ${loja} em ${LOJAS} precisa ser texto.`);
    if (!bruto) continue;
    let url;
    try { url = new URL(bruto); } catch { throw new Error(`Endereço de ${loja} inválido em ${LOJAS}: ${bruto}`); }
    if (url.protocol !== 'https:' || url.hostname !== host || !url.pathname.startsWith(caminho)) {
      throw new Error(`O endereço de ${loja} em ${LOJAS} precisa começar com https://${host}${caminho}`);
    }
    if (loja === 'android' && !/^[A-Za-z][\w]*(\.[A-Za-z][\w]*)+$/.test(url.searchParams.get('id') ?? '')) {
      throw new Error(`O endereço do Google Play em ${LOJAS} precisa trazer o pacote em ?id=`);
    }
    // Só o que identifica o app: utm_*, referrer e afins ficam de fora.
    if (loja === 'android') url.search = `?id=${url.searchParams.get('id')}`;
    else url.search = '';
    url.hash = '';
    validas[loja] = url.href;
  }
  return validas;
}

export async function lerLojas(pastaDoSite) {
  try { return validarLojas(JSON.parse(await readFile(join(pastaDoSite, LOJAS), 'utf8'))); }
  catch (erro) {
    if (erro.code === 'ENOENT') return {};
    throw erro instanceof SyntaxError ? new Error(`${LOJAS} ilegível: ${erro.message}`) : erro;
  }
}

/** Troca cada lugar de botões pelos botões das lojas com endereço, ou o remove. */
export function preencherLojas(texto, lojas) {
  const validas = validarLojas(lojas);
  const lingua = texto.match(/<html[^>]*\blang="([^"]+)"/)?.[1] === 'es' ? 'es' : 'pt-BR';
  const botoes = Object.keys(DESTINOS).filter((loja) => validas[loja]).map((loja) =>
    `<a class="store-link" href="${escapar(validas[loja])}" target="_blank" rel="noopener" data-loja="${loja}">${ICONES[loja]}<span>${ROTULOS[lingua][loja]}</span></a>`);
  return texto.replace(LUGAR, botoes.length ? `<div class="store-links">${botoes.join('')}</div>` : '');
}
