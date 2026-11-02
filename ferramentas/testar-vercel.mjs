import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdir, readFile, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import test from 'node:test';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
execFileSync(process.execPath, [join(root, 'ferramentas/build-vercel.mjs')], { cwd: root });
const output = join(root, 'dist/vercel');
async function inventory(folder) {
  const files = [];
  for (const name of await readdir(folder)) {
    const path = join(folder, name);
    if ((await stat(path)).isDirectory()) files.push(...await inventory(path));
    else files.push(path);
  }
  return files;
}

test('publicação contém somente assets do site e conserva o modo local', async () => {
  const local = { window: {} }, published = { window: {} };
  vm.runInNewContext(await readFile(join(root, 'site/deployment.js'), 'utf8'), local);
  vm.runInNewContext(await readFile(join(output, 'deployment.js'), 'utf8'), published);
  assert.equal(local.window.BopraDeployment.demoOnly, false);
  assert.equal(published.window.BopraDeployment.demoOnly, true);
  const files = await inventory(output);
  assert.ok(files.length > 20);
  for (const file of files) {
    const relative = file.slice(output.length + 1).replaceAll('\\', '/');
    assert.doesNotMatch(relative, /(^|\/)(api|infra|tmp|node_modules|test|\.[^/]*)(\/|$)|\.(pem|jks|keystore|key|dump|sqlite)$/i);
    assert.doesNotMatch(relative, /saniflow-(mark\.png|comercial-30s\.mp4)/);
  }
});

test('páginas carregam o modo antes dos scripts e referências locais existem', async () => {
  for (const page of ['index.html', 'es/index.html', 'portal/index.html']) {
    const html = await readFile(join(output, page), 'utf8');
    assert.ok(html.indexOf('deployment.js') < html.indexOf(page.startsWith('portal') ? 'portal.js?' : 'app.js?'));
  }
  for (const file of (await inventory(output)).filter(file => file.endsWith('.html'))) {
    const html = await readFile(file, 'utf8');
    // <base href="/"> (site/404.html, servida em qualquer caminho): os endereços valem a partir da raiz.
    const base = /<base href="\/">/.test(html) ? output : dirname(file);
    for (const match of html.replace(/<base href="\/">/, '').matchAll(/(?:src|href)="([^"#]+)"/g)) {
      const target = match[1].split(/[?#]/)[0];
      if (!target || /^(https?:|data:|mailto:|tel:)/i.test(target)) continue;
      // Link de pasta (`es/`, `../`) vale pelo index.html dela, como no servidor.
      const asset = resolve(base, /(^|\/|^\.\.?)$/.test(target) ? join(target, 'index.html') : target);
      assert.ok(asset.startsWith(output), `Referência fora do site em ${file}`);
      assert.ok((await stat(asset)).isFile(), `Asset ausente: ${target}`);
    }
  }
});

test('Vercel publica destino isolado e demonstração informa suas limitações', async () => {
  const config = JSON.parse(await readFile(join(root, 'vercel.json'), 'utf8'));
  assert.equal(config.outputDirectory, 'dist/vercel');
  assert.equal(config.installCommand, '');
  assert.deepEqual(config.builds, [{ src: 'package.json', use: '@vercel/static-build', config: { distDir: 'dist/vercel' } }]);
  const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  assert.equal(manifest.scripts['vercel-build'], 'node ferramentas/build-vercel.mjs');
  assert.equal(manifest.private, true);
  assert.equal(manifest.engines.node, '22.x');
  assert.equal(manifest.dependencies, undefined);
  const html = await readFile(join(output, 'index.html'), 'utf8');
  assert.match(html, /esta demonstração pública não cria contas/);
  assert.match(html, /não há contratação ou mudança de plano/);
  assert.match(await readFile(join(output, 'robots.txt'), 'utf8'), /Disallow: \//);
});

test('deployment explícito contém zero Functions e preserva assets e segurança', async () => {
  const deployment = join(root, '.vercel/output');
  assert.deepEqual((await readdir(deployment)).sort(), ['config.json', 'static']);
  const config = JSON.parse(await readFile(join(deployment, 'config.json'), 'utf8'));
  assert.equal(config.version, 3);
  assert.equal(config.routes.find(route => route.src === '^/$').dest, '/index.html');
  assert.equal(config.routes.find(route => route.src === '^/portal/?$').dest, '/portal/index.html');
  const security = config.routes.find(route => route.headers);
  assert.equal(security.continue, true);
  assert.match(security.headers['Content-Security-Policy'], /connect-src 'self'/);
  assert.equal(security.headers['X-Robots-Tag'], 'noindex, nofollow');
  const staticRoot = join(deployment, 'static');
  const files = await inventory(output);
  assert.equal((await inventory(staticRoot)).length, files.length);
  for (const file of files) {
    assert.deepEqual(await readFile(join(staticRoot, file.slice(output.length + 1))), await readFile(file));
  }
});

test('FAQ dos dados estruturados repete o texto visível de cada página', async () => {
  const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#x27;');
  const guides = [];
  for (const folder of ['guias', 'es/guias']) {
    const names = (await readdir(join(root, 'site', folder))).filter(name => name.endsWith('.html') && name !== 'index.html');
    assert.ok(names.length > 0, `${folder}: guias gerados`);
    guides.push(...names.map(name => `${folder}/${name}`));
  }
  for (const page of ['index.html', 'es/index.html', 'guias/index.html', 'es/guias/index.html', ...guides]) {
    const html = await readFile(join(root, 'site', page), 'utf8');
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
    const html = await readFile(join(root, 'site', page), 'utf8');
    assert.match(html, new RegExp(`<html lang="${lang}">`), `${page}: idioma do documento`);
    assert.match(html, /<meta name="robots" content="noindex,follow">/, `${page}: mesmo robots nas duas versões`);
    assert.ok(html.includes(`<link rel="canonical" href="${canonical}">`), `${page}: canonical`);
    for (const [hreflang, href] of [['pt-BR', 'https://bopra.example/'], ['es', 'https://bopra.example/es/'], ['x-default', 'https://bopra.example/']]) {
      assert.ok(html.includes(`<link rel="alternate" hreflang="${hreflang}" href="${href}">`), `${page}: hreflang ${hreflang}`);
    }
    const site = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'].find(node => node['@type'] === 'WebSite');
    assert.equal(site.inLanguage, lang, `${page}: WebSite.inLanguage`);
  }
  const es = await readFile(join(root, 'site/es/index.html'), 'utf8');
  const offers = JSON.parse(es.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'].find(node => node['@type'] === 'SoftwareApplication').offers;
  assert.deepEqual(offers.map(offer => [offer.price, offer.priceCurrency]), [['19.00', 'USD'], ['49.00', 'USD'], ['119.00', 'USD']]);
  assert.doesNotMatch(es, /R\$/, 'página em espanhol sem preços em reais');
});

test('guias em português e espanhol têm idioma, canonical, robots e hreflang recíprocos', async () => {
  const base = 'https://bopra.example/';
  const read = page => readFile(join(root, 'site', page), 'utf8');
  for (const [folder, lang] of [['guias', 'pt-BR'], ['es/guias', 'es']]) {
    for (const name of (await readdir(join(root, 'site', folder))).filter(name => name.endsWith('.html'))) {
      const page = `${folder}/${name}`, html = await read(page);
      const url = `${base}${folder}/${name === 'index.html' ? '' : name}`;
      assert.match(html, new RegExp(`<html lang="${lang}">`), `${page}: idioma do documento`);
      assert.ok(html.includes(`<link rel="canonical" href="${url}">`), `${page}: canonical`);
      assert.match(html, /<meta name="robots" content="noindex,follow">/, `${page}: mesmo robots da landing`);
      assert.doesNotMatch(html, /revisão técnica por nutricionista|revisión técnica por nutricionista/i, `${page}: autoria sem revisão técnica inexistente`);
      const alternates = Object.fromEntries([...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g)].map(match => [match[1], match[2]]));
      if (!Object.keys(alternates).length) continue;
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
    const names = (await readdir(join(root, 'site', folder))).filter(name => name.endsWith('.html'));
    for (const name of expected[folder]) assert.ok(names.includes(name), `${folder}/${name}: página gerada`);
    const index = await readFile(join(root, 'site', folder, 'index.html'), 'utf8');
    for (const name of names.filter(name => name !== 'index.html')) assert.ok(index.includes(`href="${name}"`), `${folder}/index.html: lista ${name}`);
    for (const name of names) {
      const page = `${folder}/${name}`, html = await readFile(join(root, 'site', page), 'utf8');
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
