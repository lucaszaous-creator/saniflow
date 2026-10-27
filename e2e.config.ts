import type { E2EConfig } from 'e2e';
import { web } from '@e2e-dev/web';

// O servidor local serve o site, o portal e a API com Auth, banco e cobrança
// simulados (api/scripts/localhost-server.mjs). Ele usa portas fixas (4173,
// 8080 e 8291) e um arquivo de estado próprio, apagado a cada execução, para
// que as contas e medições de uma rodada não vazem para a seguinte.
const app = {
  url: 'http://localhost:4173',
  readyUrl: 'http://localhost:4173/portal/',
  command: {
    executable: 'sh',
    args: ['-c', 'rm -f tmp/localhost/e2e-state.json && exec node api/scripts/localhost-server.mjs'],
    env: { BOPRA_LOCAL_STATE_PATH: 'e2e-state.json', BOPRA_LOCAL_RATE_LIMIT: '2000' },
    log: '.e2e/logs/app.log',
    startupTimeout: 60_000,
  },
};

export default {
  tests: 'tests/**/*.e2e.ts',
  targets: [
    { name: 'desktop', engine: web({ viewport: { width: 1440, height: 900 } }), app },
    { name: 'celular', engine: web({ viewport: { width: 375, height: 812 } }), app },
  ],
  // Um servidor só, com estado compartilhado: um teste por vez.
  workers: 1,
  credentials: {
    // Conta fictícia do ambiente local (api/scripts/localhost-app.mjs).
    rt: { username: 'teste@example.invalid', password: process.env.BOPRA_LOCAL_PASSWORD ?? 'LocalTeste123!' },
  },
} satisfies E2EConfig;
