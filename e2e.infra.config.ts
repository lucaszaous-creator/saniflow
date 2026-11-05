import type { E2EConfig } from 'e2e';
import { web } from '@e2e-dev/web';
import { decisionExecutor } from '@e2e-dev/decision';
import { createTypeSafeAi } from '@ai-sdk/typesafe-ai';

// e2e contra a instalação de produção rodando localmente em Docker
// (`infra/deploy/instalar.sh --teste-local`): PostgreSQL, API e Caddy com
// HTTPS, SMTP de teste (Mailpit). Os domínios *.bopra.localhost apontam para
// esta máquina; o navegador precisa confiar na CA local do Caddy (o roteiro
// está em infra/deploy/README.md, seção "Teste local").
//   npx e2e run --config e2e.infra.config.ts
const chaveJev = process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY || '';
// O guia de primeiro acesso (site/portal/guia.js) nasce desligado, como em e2e.config.ts.
const guiaDesligado =
  "Object.defineProperty(window, 'BopraGuiaAutomatico', { configurable: true, get: () => window.__e2eGuiaLigado === true });";
const jev = chaveJev ? createTypeSafeAi({ apiKey: chaveJev }).decisionModel('jev-1.14.0') : undefined;

// Sem a chave, o agente é um executor que só recusa: a biblioteca exige um
// modelo assim que o teste declara o `agent`, mesmo que ele só o use dentro de
// `if (!semJev)`. Com este executor sem modelo, os testes mistos rodam os
// passos exatos, e um passo do Jev que tenha escapado do `semJev` falha com
// esta mensagem, em vez de derrubar a rodada inteira.
const jevDesligado = {
  name: 'jev-desligado',
  async runStep(): Promise<never> {
    throw new Error('O Jev está desligado (sem TYPESAFE_AI_API_KEY). Proteja este passo com `if (!semJev)` ou pule o teste com `skip` quando `semJev`.');
  },
};

export default {
  tests: 'tests-infra/**/*.e2e.ts',
  targets: [
    { name: 'desktop', engine: web({ viewport: { width: 1440, height: 900 }, initScripts: [guiaDesligado] }), app: { url: 'https://app.bopra.localhost' } },
  ],
  workers: 1,
  ...(jev
    ? {
        agents: {
          default: {
            executor: decisionExecutor({ model: jev, vision: true }),
            context:
              'Bopra: portal de boas práticas para cozinhas profissionais, aqui na instalação real (banco, API e HTTPS). ' +
              'RT é a nutricionista responsável técnica; unidade é uma cozinha atendida.',
          },
        },
      }
    : { agents: { default: { executor: jevDesligado } } }),
} satisfies E2EConfig;
