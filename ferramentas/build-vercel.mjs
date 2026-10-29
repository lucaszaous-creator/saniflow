import { cp, mkdir, readFile, rm, lstat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'site'), output = join(root, 'dist', 'vercel');
const vercelOutput = join(root, '.vercel', 'output');
for (const directory of [join(root, 'dist'), join(root, '.vercel'), vercelOutput]) {
  try { if ((await lstat(directory)).isSymbolicLink()) throw new Error('Destinos gerados não podem usar links.'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}
// Excluir apenas nosso destino gerado, nunca o checkout ou um link externo.
if (!output.startsWith(root + sep) || output !== resolve(root, 'dist/vercel')) throw new Error('Destino inválido.');
try { if ((await lstat(output)).isSymbolicLink()) throw new Error('Destino não pode ser um link.'); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
const previousBrand = new Set(['saniflow-mark.png', 'saniflow-comercial-30s.mp4']);
await cp(source, output, { recursive: true, filter: async path => {
  const relative = path.slice(source.length).replaceAll('\\', '/');
  if (relative.split('/').some(part => previousBrand.has(part) || part.startsWith('.') || part === 'test')) return false;
  if ((await lstat(path)).isSymbolicLink()) throw new Error('Links não são aceitos no site publicado.');
  return true;
} });
await writeFile(join(output, 'deployment.js'), 'window.BopraDeployment = Object.freeze({ demoOnly: true });\n');
const indexPath = join(output, 'index.html');
let index = await readFile(indexPath, 'utf8');
// A fonte traz o texto comercial; a prévia pública avisa que é demonstração.
// Cada troca precisa achar o texto, ou o build falha em vez de publicar sem aviso.
const swap = (from, to) => {
  if (!index.includes(from)) throw new Error(`Texto da landing mudou; revise a troca da demonstração: ${from}`);
  index = index.replaceAll(from, to);
};
swap('Avaliação de 14 dias · sem cartão', 'Demonstração interativa · sem cadastro');
swap('Planos mensais a partir de R$ 99, sem fidelidade.', 'Explore com dados fictícios. Não há cobrança nesta demonstração.');
swap('A avaliação é concedida uma única vez por organização; trocas preservam seu prazo. O portal confere limites e apresenta as condições antes da confirmação.', 'Nesta demonstração não há contratação ou mudança de plano. O cadastro real e a validação dos limites dependem da API.');
swap('Cada membro tem login próprio e enxerga apenas os módulos e as unidades liberados para ele.', 'Cada membro tem login próprio e enxerga apenas os módulos e as unidades liberados para ele. Explore os perfis na área Equipe e membros; esta demonstração pública não cria contas ou envia convites.');
swap('Já tenho conta: revisar ', 'Explorar no portal demonstrativo: ');
swap('Feito para nutricionistas, RTs e serviços de alimentação', 'Demonstração para avaliação');
await writeFile(indexPath, index);
await writeFile(join(output, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
// The repository's api/ folder is a standalone backend. The default Vercel
// detector treats every JS file there as a Function even with outputDirectory.
// vercel.json selects only @vercel/static-build, disabling API auto-detection.
// Emit its complete static deployment through Build Output API as well.
if (vercelOutput !== resolve(root, '.vercel/output') || !vercelOutput.startsWith(root + sep)) throw new Error('Destino Vercel inválido.');
await rm(vercelOutput, { recursive: true, force: true });
await mkdir(vercelOutput, { recursive: true });
await cp(output, join(vercelOutput, 'static'), { recursive: true });
const settings = JSON.parse(await readFile(join(root, 'vercel.json'), 'utf8'));
const headers = Object.fromEntries(settings.headers.flatMap(rule => rule.headers.map(({ key, value }) => [key, value])));
await writeFile(join(vercelOutput, 'config.json'), JSON.stringify({
  version: 3,
  routes: [
    { src: '/(.*)', headers, continue: true },
    { src: '^/$', dest: '/index.html' },
    { src: '^/portal/?$', dest: '/portal/index.html' },
    // Pastas com índice: versão em espanhol e guias nos dois idiomas.
    { src: '^/(es|guias|es/guias)/?$', dest: '/$1/index.html' },
    // Página pública de alérgenos (G11): o segredo vem no fragmento #t=…, que nunca chega aqui.
    { src: '^/alergenos/?$', dest: '/alergenos/index.html' },
    { handle: 'filesystem' }
  ]
}, null, 2) + '\n');
console.log(`Prévia estática criada em ${vercelOutput}. Zero Functions; sem API, credenciais ou cobrança.`);
