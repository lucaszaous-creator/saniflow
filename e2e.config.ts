import type { E2EConfig } from 'e2e';
import { web } from '@e2e-dev/web';
import { decisionExecutor, decisionFilter } from '@e2e-dev/decision';
import { createTypeSafeAi } from '@ai-sdk/typesafe-ai';

// Jev, o modelo de decisão da TypeSafe. Com a chave, ele:
// - executa os passos `agent.act` e `agent.assert` (escolhe operação e
//   elemento; com `vision`, também julga a captura da tela);
// - com `--changed-since <ref>`, deixa de fora os testes que a mudança não
//   pode afetar. Sem a flag (main e local), roda tudo.
// Sem a chave a configuração carrega igual e os testes exatos rodam; os que
// pedem o Jev se pulam com o motivo.
const chaveJev = process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY || '';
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

// O guia de primeiro acesso do portal (site/portal/guia.js) abre sozinho na
// primeira visita a cada área e cobriria as telas das outras suítes. Aqui ele
// nasce desligado em toda página; só tests/guia-primeiro-acesso.e2e.ts o liga,
// com `window.__e2eGuiaLigado = true` num addInitScript. O getter lê na hora em
// que o guia pergunta, então a ordem dos dois init scripts não importa.
const guiaDesligado =
  "Object.defineProperty(window, 'BopraGuiaAutomatico', { configurable: true, get: () => window.__e2eGuiaLigado === true });";

export default {
  tests: 'tests/**/*.e2e.ts',
  targets: [
    { name: 'desktop', engine: web({ viewport: { width: 1440, height: 900 }, initScripts: [guiaDesligado] }), app },
    { name: 'celular', engine: web({ viewport: { width: 375, height: 812 }, initScripts: [guiaDesligado] }), app },
  ],
  // Um servidor só, com estado compartilhado: um teste por vez.
  workers: 1,
  ...(jev
    ? {
        agents: {
          default: {
            executor: decisionExecutor({ model: jev, vision: true }),
            context:
              'Bopra: portal de boas práticas para cozinhas profissionais. RT é a nutricionista responsável técnica; ' +
              'pendência é um desvio sem ação registrada; lote tem validade; leitura de temperatura tem faixa por equipamento.',
          },
        },
        filters: [decisionFilter({ model: jev })],
      }
    : { agents: { default: { executor: jevDesligado } } }),
  credentials: {
    // Conta fictícia do ambiente local (api/scripts/localhost-app.mjs).
    rt: { username: 'teste@example.invalid', password: process.env.BOPRA_LOCAL_PASSWORD ?? 'LocalTeste123!' },
    // Empresa local no Chile, em espanhol (contaDoChile em api/scripts/localhost-server.mjs).
    cl: { username: 'chile@example.invalid', password: 'LocalTeste123!' },
    // Empresa local com pagamento pendente e acima do limite do plano (contaEmTolerancia).
    tol: { username: 'tolerancia@example.invalid', password: 'LocalTeste123!' },
  },
} satisfies E2EConfig;
