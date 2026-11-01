import type { E2EConfig } from 'e2e';
import { web } from '@e2e-dev/web';
import { decisionExecutor } from '@e2e-dev/decision';
import { createTypeSafeAi } from '@ai-sdk/typesafe-ai';

// e2e contra a produção (https://bopra.com.br e https://app.bopra.com.br),
// somente leitura: nenhum servidor local, nenhuma conta, nenhum envio de
// formulário. Os testes ficam em tests-producao/, fora da suíte local.
//   npx e2e run --config e2e.producao.config.ts
const chaveJev = process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY || '';
const jev = chaveJev ? createTypeSafeAi({ apiKey: chaveJev }).decisionModel('jev-1.14.0') : undefined;

const app = { url: 'https://bopra.com.br' };

export default {
  tests: 'tests-producao/**/*.e2e.ts',
  targets: [
    { name: 'desktop', engine: web({ viewport: { width: 1440, height: 900 } }), app },
    { name: 'celular', engine: web({ viewport: { width: 375, height: 812 } }), app },
  ],
  // Produção: um teste por vez, sem carga.
  workers: 1,
  ...(jev
    ? {
        agents: {
          default: {
            executor: decisionExecutor({ model: jev, vision: true }),
            context:
              'Bopra: software de boas práticas e segurança alimentar para cozinhas profissionais, aqui no site público em produção. ' +
              'Só leitura: nunca envie formulários nem entre em contas.',
          },
        },
      }
    : {}),
} satisfies E2EConfig;
