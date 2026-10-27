// The PostgreSQL harness owns a disposable cluster. Never connect to the user's DB.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const uri = new URL(process.env.SANIFLOW_TEST_DATABASE_URL);
if (uri.hostname !== '127.0.0.1') throw new Error('Backup drill requires disposable localhost cluster');
const result = spawnSync(process.platform === 'win32' ? 'python' : 'python3', ['-X', 'utf8', fileURLToPath(new URL('./backup-testar.py', import.meta.url))], {
  env: { ...process.env, PGHOST: uri.hostname, PGPORT: uri.port, PGUSER: decodeURIComponent(uri.username),
    PGPASSWORD: decodeURIComponent(uri.password) }, encoding: 'utf8', timeout: 500_000,
});
process.stdout.write(result.stdout ?? '');
if (result.error) console.error('Não foi possível concluir o ensaio de backup local.');
process.exitCode = result.status ?? 1;
