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
index = index.replace('Avaliação local de 14 dias · sem cartão', 'Demonstração interativa · sem cadastro');
index = index.replace('Produto em desenvolvimento. Assinatura simulada nos testes.', 'Explore com dados fictícios. Não há cobrança nesta demonstração.');
index = index.replace('Validação em localhost, sem cobrança.', 'Versão de avaliação, sem cobrança.');
index = index.replace('teste a operação em localhost.', 'explore a demonstração interativa.');
index = index.replace('Testar o portal', 'Experimentar o portal');
index = index.replace('Em desenvolvimento · validação local', 'Demonstração para avaliação');
index = index.replaceAll('Revisar Essencial', 'Explorar Essencial').replaceAll('Revisar Profissional', 'Explorar Profissional').replaceAll('Revisar Rede', 'Explorar Rede');
index = index.replace('A avaliação é concedida uma única vez; trocas preservam seu prazo. O portal confere limites e apresenta as condições antes da confirmação.', 'Nesta demonstração não há contratação ou mudança de plano. O cadastro real e a validação dos limites dependem da API.');
index = index.replace('No portal local, entre com um perfil técnico e abra Equipe e membros → Cadastrar membro. Informe nome, e-mail de teste, senha, perfil e unidades. Cada membro tem login próprio. Nenhum e-mail ou convite é enviado nesta fase.', 'Explore os perfis na área Equipe e membros. A criação de membros com login próprio já pode ser testada no ambiente local com API; esta demonstração pública não cria contas ou envia convites.');
index = index.replace('Sim. O ambiente localhost oferece avaliação simulada de 14 dias por organização, uma única vez. Não há pagamento, fatura ou renovação automática. Use somente informações fictícias nos testes.', 'Sim. Entre no espaço demonstrativo sem cadastro ou cartão. Os dados são fictícios e as alterações ficam neste navegador, sem pagamento ou renovação automática. A avaliação por organização será parte do acesso com API.');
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
    { handle: 'filesystem' }
  ]
}, null, 2) + '\n');
console.log(`Prévia estática criada em ${vercelOutput}. Zero Functions; sem API, credenciais ou cobrança.`);
