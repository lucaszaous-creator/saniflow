import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { CAMPOS_DA_EMPRESA, DADOS_DA_EMPRESA, cnpjDaEmpresa, preencherDadosDaEmpresa, publicarSite } from './publicar-site.mjs';
import { avisarBuscadores } from './avisar-buscadores.mjs';
import { LOJAS, preencherLojas, validarLojas } from './lojas.mjs';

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

// Dados fictícios, só para o teste: o CNPJ é o exemplo de dígitos válidos
// usado em documentação, não o de uma empresa do Bopra.
const EMPRESA_DE_TESTE = { razao_social: 'Empresa de Teste Ltda.', cnpj: '11222333000181', endereco: 'Rua de Teste, 1, Cidade Teste/SP', foro: 'Cidade Teste/SP', encarregado: 'Pessoa de Teste' };
const LEGAIS = ['privacidade.html', 'termos.html', 'es/privacidad.html', 'es/terminos.html'];

test('as páginas legais publicadas não têm marcador nem dado da empresa a preencher', async () => {
  // As páginas reais leem como texto definitivo, sem razão social, CNPJ, sede ou
  // foro em cidade fixa (foro do domicílio do cliente). O mecanismo de
  // data-empresa continua disponível se a empresa quiser publicar esses dados.
  for (const pagina of LEGAIS) {
    const texto = await readFile(join(raiz, 'site', pagina), 'utf8');
    assert.doesNotMatch(texto, /data-empresa=|\[a (?:preencher|completar)/, pagina);
  }
  const arquivo = JSON.parse(await readFile(join(raiz, 'site', DADOS_DA_EMPRESA), 'utf8'));
  for (const campo of CAMPOS_DA_EMPRESA) assert.equal(typeof arquivo[campo], 'string', campo);
});

test('em produção, dado da empresa vazio para a publicação; no ensaio, o marcador fica à vista', async () => {
  const legal = pagina('pt-BR', 'https://bopra.example/termos.html', '', 'Fornecido por <span data-empresa="razao_social">[a preencher: razão social]</span>, CNPJ <span data-empresa="cnpj">[a preencher: CNPJ]</span>.');
  const site = { ...SITE, 'termos.html': legal, 'llms.txt': SITE['llms.txt'] + '- [Termos](https://bopra.example/termos.html)\n' };
  const pasta = await montar(site);
  try {
    const comum = { origem: join(pasta, 'site'), destino: join(pasta, 'saida'), dominio: 'https://bopra.com.br', contato: 'oi@bopra.com.br' };
    await assert.rejects(publicarSite({ ...comum, indexar: true }), /Dados da empresa pendentes nas páginas legais: razao_social \(termos\.html\); cnpj \(termos\.html\)/);
    await assert.rejects(publicarSite({ ...comum, indexar: true, empresa: { ...EMPRESA_DE_TESTE, cnpj: '' } }), /cnpj \(termos\.html\)/);
    await assert.rejects(publicarSite({ ...comum, indexar: true, empresa: { ...EMPRESA_DE_TESTE, cnpj: '11.222.333/0001-80' } }), /CNPJ inválido/);
    // Ensaio (sem --indexar) e a liberação explícita publicam com o marcador.
    const ensaio = await publicarSite({ ...comum });
    assert.deepEqual(ensaio.dadosPendentes.sort(), ['cnpj', 'razao_social']);
    assert.match(await readFile(join(pasta, 'saida', 'termos.html'), 'utf8'), /\[a preencher: CNPJ\]/);
    const liberado = await publicarSite({ ...comum, indexar: true, aceitarDadosPendentes: true });
    assert.equal(liberado.dadosPendentes.length, 2);
    // Preenchido: o valor entra formatado e escapado, e o marcador some.
    await publicarSite({ ...comum, indexar: true, empresa: { ...EMPRESA_DE_TESTE, razao_social: 'Teste & Filhos <Ltda>' } });
    const termos = await readFile(join(pasta, 'saida', 'termos.html'), 'utf8');
    assert.match(termos, /<span data-empresa="razao_social">Teste &amp; Filhos &lt;Ltda&gt;<\/span>/);
    assert.match(termos, /<span data-empresa="cnpj">11\.222\.333\/0001-81<\/span>/);
    assert.doesNotMatch(termos, /a preencher/);
    assert.match(await readFile(join(pasta, 'saida', 'termos.html.md'), 'utf8'), /11\.222\.333\/0001-81/);
  } finally { await rm(pasta, { recursive: true, force: true }); }
});

test('CNPJ numérico ou alfanumérico com dígitos conferidos; encarregado dispensado no idioma da página', () => {
  assert.equal(cnpjDaEmpresa('11222333000181'), '11.222.333/0001-81');
  assert.equal(cnpjDaEmpresa('12.ABC.345/01DE-35'), '12.ABC.345/01DE-35');
  for (const errado of ['11222333000180', '00000000000000', '1122233300018', 'abc']) assert.equal(cnpjDaEmpresa(errado), null, errado);
  const marcador = '<span data-empresa="encarregado">[a preencher: encarregado]</span>';
  const pt = preencherDadosDaEmpresa(`<html lang="pt-BR">${marcador}`, { encarregado: 'dispensado' });
  assert.match(pt.texto, /não nomeado, por se tratar de agente de tratamento de pequeno porte/);
  const es = preencherDadosDaEmpresa(`<html lang="es">${marcador}`, { encarregado: 'Dispensado' });
  assert.match(es.texto, /no designado, por tratarse de un agente de tratamiento de pequeño porte/);
  assert.throws(() => preencherDadosDaEmpresa('<span data-empresa="telefone">x</span>', {}), /desconhecido: telefone/);
});

test('o site do repositório publica com indexação sem sobras nem hreflang quebrado', async () => {
  const pasta = await mkdtemp(join(tmpdir(), 'publicar-real-'));
  try {
    const { paginas } = await publicarSite({ origem: join(raiz, 'site'), destino: join(pasta, 'saida'), dominio: 'https://bopra.com.br', contato: 'oi@bopra.com.br', indexar: true, empresa: EMPRESA_DE_TESTE });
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

// O site do repositório publicado uma vez para a VPS, como o instalar.sh faz,
// e conferido pelos testes abaixo.
let publicado;
const publicarRepositorio = () => (publicado ??= (async () => {
  const pasta = await mkdtemp(join(tmpdir(), 'publicar-vps-'));
  const destino = join(pasta, 'saida');
  await publicarSite({ origem: join(raiz, 'site'), destino, dominio: 'https://bopra.com.br', contato: 'oi@bopra.com.br', indexar: true, empresa: EMPRESA_DE_TESTE });
  return { pasta, destino };
})());
after(async () => { if (publicado) await rm((await publicado).pasta, { recursive: true, force: true }); });

async function inventario(pasta) {
  const arquivos = [];
  for (const nome of await readdir(pasta)) {
    const caminho = join(pasta, nome);
    if ((await stat(caminho)).isDirectory()) arquivos.push(...await inventario(caminho));
    else arquivos.push(caminho);
  }
  return arquivos;
}

test('a publicação contém somente o site e mantém o modo de produção', async () => {
  const { destino } = await publicarRepositorio();
  const modo = { window: {} };
  vm.runInNewContext(await readFile(join(destino, 'deployment.js'), 'utf8'), modo);
  // Não há demonstração pública: o deployment.js publicado não tem modo de demonstração.
  assert.equal('demoOnly' in modo.window.BopraDeployment, false);
  const arquivos = await inventario(destino);
  assert.ok(arquivos.length > 20);
  for (const arquivo of arquivos) {
    const relativo = arquivo.slice(destino.length + 1).replaceAll('\\', '/');
    assert.doesNotMatch(relativo, /(^|\/)(api|infra|tmp|node_modules|test|\.[^/]*)(\/|$)|\.(pem|jks|keystore|key|dump|sqlite)$/i);
    assert.doesNotMatch(relativo, /saniflow-(mark\.png|comercial-30s\.mp4)/);
  }
});

test('páginas carregam o modo antes dos scripts e referências locais existem', async () => {
  const { destino } = await publicarRepositorio();
  for (const pagina of ['index.html', 'es/index.html', 'portal/index.html']) {
    const html = await readFile(join(destino, pagina), 'utf8');
    assert.ok(html.indexOf('deployment.js') < html.indexOf(pagina.startsWith('portal') ? 'portal.js?' : 'app.js?'), pagina);
  }
  for (const arquivo of (await inventario(destino)).filter(arquivo => arquivo.endsWith('.html'))) {
    const html = await readFile(arquivo, 'utf8');
    // <base href="/"> (site/404.html, servida em qualquer caminho): os endereços valem a partir da raiz.
    const base = /<base href="\/">/.test(html) ? destino : dirname(arquivo);
    for (const achado of html.replace(/<base href="\/">/, '').matchAll(/(?:src|href)="([^"#]+)"/g)) {
      const alvo = achado[1].split(/[?#]/)[0];
      if (!alvo || /^(https?:|data:|mailto:|tel:)/i.test(alvo)) continue;
      // Link de pasta (`es/`, `../`) vale pelo index.html dela, como no Caddy.
      const recurso = resolve(base, /(^|\/|^\.\.?)$/.test(alvo) ? join(alvo, 'index.html') : alvo);
      assert.ok(recurso.startsWith(destino), `Referência fora do site em ${arquivo}`);
      assert.ok((await stat(recurso)).isFile(), `Recurso ausente em ${arquivo}: ${alvo}`);
    }
  }
});

// Conferências do código-fonte em site/, valem para qualquer publicação.

test('FAQ dos dados estruturados repete o texto visível de cada página', async () => {
  const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#x27;');
  const guides = [];
  for (const folder of ['guias', 'es/guias']) {
    const names = (await readdir(join(raiz, 'site', folder))).filter(name => name.endsWith('.html') && name !== 'index.html');
    assert.ok(names.length > 0, `${folder}: guias gerados`);
    guides.push(...names.map(name => `${folder}/${name}`));
  }
  for (const page of ['index.html', 'es/index.html', 'guias/index.html', 'es/guias/index.html', ...guides]) {
    const html = await readFile(join(raiz, 'site', page), 'utf8');
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    assert.ok(blocks.length <= 1, `${page}: um bloco JSON-LD por página`);
    if (!blocks.length) continue;
    const visible = html.replace(blocks[0][0], '');
    const graph = JSON.parse(blocks[0][1])['@graph'] || [];
    if (guides.includes(page)) assert.ok(graph.some(node => ['FAQPage', 'DefinedTermSet'].includes(node['@type'])), `${page}: guia sem FAQ nem glossário estruturado`);
    for (const faq of graph.filter(node => node['@type'] === 'FAQPage')) {
      for (const question of faq.mainEntity) {
        for (const text of [question.name, question.acceptedAnswer.text]) {
          assert.ok(visible.includes(text) || visible.includes(escape(text)), `${page}: FAQ fora de sincronia: ${text.slice(0, 60)}`);
        }
      }
    }
  }
});

test('versões pt-BR e es se apontam com canonical e hreflang recíprocos', async () => {
  const pages = { 'index.html': ['pt-BR', 'https://bopra.example/'], 'es/index.html': ['es', 'https://bopra.example/es/'] };
  for (const [page, [lang, canonical]] of Object.entries(pages)) {
    const html = await readFile(join(raiz, 'site', page), 'utf8');
    assert.match(html, new RegExp(`<html lang="${lang}">`), `${page}: idioma do documento`);
    assert.match(html, /<meta name="robots" content="noindex,follow">/, `${page}: mesmo robots nas duas versões`);
    assert.ok(html.includes(`<link rel="canonical" href="${canonical}">`), `${page}: canonical`);
    for (const [hreflang, href] of [['pt-BR', 'https://bopra.example/'], ['es', 'https://bopra.example/es/'], ['x-default', 'https://bopra.example/']]) {
      assert.ok(html.includes(`<link rel="alternate" hreflang="${hreflang}" href="${href}">`), `${page}: hreflang ${hreflang}`);
    }
    const site = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'].find(node => node['@type'] === 'WebSite');
    assert.equal(site.inLanguage, lang, `${page}: WebSite.inLanguage`);
  }
  const es = await readFile(join(raiz, 'site/es/index.html'), 'utf8');
  const offers = JSON.parse(es.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'].find(node => node['@type'] === 'SoftwareApplication').offers;
  assert.deepEqual(offers.map(offer => [offer.price, offer.priceCurrency]), [['19.00', 'USD'], ['49.00', 'USD'], ['119.00', 'USD']]);
  assert.doesNotMatch(es, /R\$/, 'página em espanhol sem preços em reais');
});

test('guias em português e espanhol têm idioma, canonical, robots e hreflang recíprocos', async () => {
  const base = 'https://bopra.example/';
  const read = page => readFile(join(raiz, 'site', page), 'utf8');
  for (const [folder, lang] of [['guias', 'pt-BR'], ['es/guias', 'es']]) {
    for (const name of (await readdir(join(raiz, 'site', folder))).filter(name => name.endsWith('.html'))) {
      const page = `${folder}/${name}`, html = await read(page);
      const url = `${base}${folder}/${name === 'index.html' ? '' : name}`;
      assert.match(html, new RegExp(`<html lang="${lang}">`), `${page}: idioma do documento`);
      assert.ok(html.includes(`<link rel="canonical" href="${url}">`), `${page}: canonical`);
      assert.match(html, /<meta name="robots" content="noindex,follow">/, `${page}: mesmo robots da landing`);
      assert.doesNotMatch(html, /revisão técnica por nutricionista|revisión técnica por nutricionista/i, `${page}: autoria sem revisão técnica inexistente`);
      const alternates = Object.fromEntries([...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g)].map(match => [match[1], match[2]]));
      if (!Object.keys(alternates).length) continue;
      // Página sem tradução: hreflang só de si mesma, com x-default nela própria.
      if (Object.keys(alternates).length === 2) {
        assert.deepEqual(alternates, { [lang]: url, 'x-default': url }, `${page}: hreflang de página sem par`);
        continue;
      }
      assert.deepEqual(Object.keys(alternates).sort(), ['es', 'pt-BR', 'x-default'], `${page}: hreflang`);
      assert.equal(alternates[lang], url, `${page}: hreflang aponta para a própria página`);
      assert.equal(alternates['x-default'], alternates['pt-BR'], `${page}: x-default na versão em português`);
      const other = alternates[lang === 'es' ? 'pt-BR' : 'es'].slice(base.length);
      const back = await read(other.endsWith('/') ? `${other}index.html` : other);
      assert.ok(back.includes(`<link rel="alternate" hreflang="${lang}" href="${url}">`), `${page}: par sem retorno em ${other}`);
    }
  }
});

test('guias têm título, descrição, um h1, Article e BreadcrumbList; glossários têm termos com âncora', async () => {
  const unescape = text => text.replaceAll('&quot;', '"').replaceAll('&#x27;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
  const expected = {
    guias: ['glossario-boas-praticas-seguranca-alimentar.html', 'como-escolher-software-boas-praticas.html', 'planilha-papel-ou-aplicativo-boas-praticas.html'],
    'es/guias': ['glosario-inocuidad-alimentaria.html', 'como-elegir-software-inocuidad-alimentaria.html', 'planilla-papel-o-aplicacion-inocuidad.html'],
  };
  for (const folder of Object.keys(expected)) {
    const names = (await readdir(join(raiz, 'site', folder))).filter(name => name.endsWith('.html'));
    for (const name of expected[folder]) assert.ok(names.includes(name), `${folder}/${name}: página gerada`);
    const index = await readFile(join(raiz, 'site', folder, 'index.html'), 'utf8');
    for (const name of names.filter(name => name !== 'index.html')) assert.ok(index.includes(`href="${name}"`), `${folder}/index.html: lista ${name}`);
    for (const name of names) {
      const page = `${folder}/${name}`, html = await readFile(join(raiz, 'site', page), 'utf8');
      const title = unescape(html.match(/<title>([^<]*)<\/title>/)[1]);
      const desc = unescape(html.match(/<meta name="description" content="([^"]*)">/)[1]);
      assert.ok(title.length <= 60, `${page}: título com ${title.length} caracteres`);
      assert.ok(desc.length >= 70 && desc.length <= 160, `${page}: descrição com ${desc.length} caracteres`);
      assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, `${page}: um h1`);
      assert.doesNotMatch(html, /href="(?:\.\.\/)*(?!portal\/)(?:[a-z-]+\/)*index\.html/, `${page}: links internos em forma de pasta`);
      const graph = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
      assert.ok(graph.some(node => node['@type'] === 'BreadcrumbList'), `${page}: BreadcrumbList`);
      if (name === 'index.html') continue;
      const article = graph.find(node => node['@type'] === 'Article');
      assert.ok(article && article.datePublished && article.dateModified && article.author && article.publisher && article.inLanguage, `${page}: Article completo`);
      const set = graph.find(node => node['@type'] === 'DefinedTermSet');
      if (!set) continue;
      assert.ok(set.hasDefinedTerm.length >= 12 && set.hasDefinedTerm.length <= 16, `${page}: 12 a 16 termos`);
      for (const term of set.hasDefinedTerm) {
        const anchor = term.url.split('#')[1];
        assert.equal(term.inDefinedTermSet['@id'], set['@id'], `${page}: ${term.name} no conjunto`);
        assert.ok(html.includes(`<dt id="${anchor}">`), `${page}: âncora #${anchor}`);
        assert.ok(unescape(html).includes(`<p>${term.description}</p>`), `${page}: definição visível de ${term.name}`);
        assert.ok(term.description.split(/\s+/).length <= 50, `${page}: definição curta de ${term.name}`);
      }
    }
  }
});

// Botões das lojas (ferramentas/lojas.mjs): só a loja com endereço ganha botão,
// e sem endereço nenhum o lugar some, para o site não carregar link morto.
const PLAY = 'https://play.google.com/store/apps/details?id=com.royalhoteis.manutencao';
const APP_STORE = 'https://apps.apple.com/br/app/bopra/id6700000000';
const LUGAR_DAS_LOJAS = '<div class="store-links" data-lojas></div>';
const comLojas = (lingua, canonica) => pagina(lingua, canonica, pares, `<section id="app">${LUGAR_DAS_LOJAS}</section><footer>${LUGAR_DAS_LOJAS}</footer>`);
const SITE_COM_LOJAS = { ...SITE, 'index.html': comLojas('pt-BR', 'https://bopra.example/'), 'es/index.html': comLojas('es', 'https://bopra.example/es/') };
const botoes = (html) => [...html.matchAll(/<a class="store-link" href="([^"]+)" target="_blank" rel="noopener" data-loja="([a-z]+)">.*?<span>([^<]+)<\/span><\/a>/g)]
  .map(([, href, loja, rotulo]) => ({ href, loja, rotulo }));

test('sem endereço de loja, nenhum botão nem lugar vazio é publicado', async () => {
  const pasta = await montar(SITE_COM_LOJAS);
  try {
    await publicarSite({ origem: join(pasta, 'site'), destino: join(pasta, 'saida'), dominio: 'https://bopra.com.br', lojas: { android: '', ios: '' } });
    for (const arquivo of ['index.html', 'es/index.html', 'index.html.md']) {
      const html = await readFile(join(pasta, 'saida', arquivo), 'utf8');
      assert.doesNotMatch(html, /store-link|data-lojas|play\.google|apps\.apple/, arquivo);
    }
  } finally { await rm(pasta, { recursive: true, force: true }); }
});

test('só o Google Play preenchido: o botão dele aparece em pt e es, no #app e no rodapé, e o da App Store não', async () => {
  const pasta = await montar({ ...SITE_COM_LOJAS, [LOJAS]: JSON.stringify({ android: `${PLAY}&utm_source=site&hl=pt_BR`, ios: '' }) });
  try {
    await publicarSite({ origem: join(pasta, 'site'), destino: join(pasta, 'saida'), dominio: 'https://bopra.com.br' });
    const pt = await readFile(join(pasta, 'saida', 'index.html'), 'utf8');
    const es = await readFile(join(pasta, 'saida', 'es/index.html'), 'utf8');
    // O endereço sai sem parâmetro de rastreio.
    assert.deepEqual(botoes(pt), [1, 2].map(() => ({ href: PLAY, loja: 'android', rotulo: 'Disponível no Google Play' })));
    assert.deepEqual(botoes(es), [1, 2].map(() => ({ href: PLAY, loja: 'android', rotulo: 'Disponible en Google Play' })));
    for (const html of [pt, es]) assert.doesNotMatch(html, /data-loja="ios"|apps\.apple|data-lojas/);
    // O arquivo de configuração não vai para o servidor.
    await assert.rejects(stat(join(pasta, 'saida', LOJAS)), { code: 'ENOENT' });
  } finally { await rm(pasta, { recursive: true, force: true }); }
});

test('as duas lojas preenchidas: Google Play e App Store, nessa ordem', async () => {
  const pasta = await montar(SITE_COM_LOJAS);
  try {
    await publicarSite({ origem: join(pasta, 'site'), destino: join(pasta, 'saida'), dominio: 'https://bopra.com.br', lojas: { android: PLAY, ios: `${APP_STORE}?pt=1&ct=site` } });
    const pt = botoes(await readFile(join(pasta, 'saida', 'index.html'), 'utf8'));
    assert.equal(pt.length, 4);
    assert.deepEqual(pt.slice(0, 2), [{ href: PLAY, loja: 'android', rotulo: 'Disponível no Google Play' }, { href: APP_STORE, loja: 'ios', rotulo: 'Baixar na App Store' }]);
    assert.equal(botoes(await readFile(join(pasta, 'saida', 'es/index.html'), 'utf8'))[1].rotulo, 'Descargar en App Store');
  } finally { await rm(pasta, { recursive: true, force: true }); }
});

test('endereço fora da loja certa para a publicação', () => {
  assert.throws(() => validarLojas({ android: 'http://play.google.com/store/apps/details?id=a.b' }), /precisa começar com https:\/\/play\.google\.com/);
  assert.throws(() => validarLojas({ android: 'https://exemplo.com/?id=a.b' }), /play\.google\.com/);
  assert.throws(() => validarLojas({ android: 'https://play.google.com/store/apps/details' }), /pacote em \?id=/);
  assert.throws(() => validarLojas({ ios: 'https://play.google.com/store/apps/details?id=a.b' }), /apps\.apple\.com/);
  assert.throws(() => validarLojas({ windows: 'https://example.com' }), /Loja desconhecida/);
  assert.throws(() => preencherLojas(LUGAR_DAS_LOJAS, { android: 42 }), /precisa ser texto/);
});

test('site/lojas.json é válido e os textos do site dizem o mesmo que ele', async () => {
  const lojas = validarLojas(JSON.parse(await readFile(join(raiz, 'site', LOJAS), 'utf8')));
  const paginas = ['index.html', 'es/index.html', 'sobre.html', 'es/acerca.html', 'termos.html', 'es/terminos.html', 'llms.txt'];
  for (const pasta of ['guias', 'es/guias']) {
    for (const guia of await readdir(join(raiz, 'site', pasta))) if (guia.endsWith('.html')) paginas.push(`${pasta}/${guia}`);
  }
  // Frase que põe os dois aplicativos fora das lojas, em pt ou es.
  const ambosFora = /aplicativos Android e iOS (?:ainda )?(?:não (?:estão|foram) publicados|estão em (?:validação|desenvolvimento) e ainda não)|apps para Android e iOS (?:están en desarrollo|aún no están|todavía no (?:están|se publicaron))|aplicaciones Android e iOS todavía están en validación y no|(?:não|todavía no|aún no|no se han)[^.<]{0,40}(?:nas lojas|en las tiendas)/;
  for (const arquivo of paginas) {
    const texto = await readFile(join(raiz, 'site', arquivo), 'utf8');
    if (lojas.android || lojas.ios) assert.doesNotMatch(texto, ambosFora, `${arquivo}: diz que nenhum aplicativo está nas lojas`);
    if (!lojas.android) assert.doesNotMatch(texto, /(?:está|disponível|disponible) (?:no|en) Google Play/, `${arquivo}: anuncia o Google Play sem endereço em ${LOJAS}`);
    if (!lojas.ios) assert.doesNotMatch(texto, /(?:está|disponível|disponible) (?:na|en) App Store/, `${arquivo}: anuncia a App Store sem endereço em ${LOJAS}`);
  }
  for (const arquivo of ['index.html', 'es/index.html']) {
    const texto = await readFile(join(raiz, 'site', arquivo), 'utf8');
    // O Google Play em destaque no topo (05/11/2026), na seção #app e no rodapé.
    assert.equal(texto.split(LUGAR_DAS_LOJAS).length - 1, 3, `${arquivo}: lugar dos botões no topo, no #app e no rodapé`);
    assert.match(texto, /<div class="hero-store"><div class="store-links" data-lojas><\/div>/, `${arquivo}: o botão da loja fica no topo, logo abaixo das ações`);
  }
});
