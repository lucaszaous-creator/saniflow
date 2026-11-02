# Como contribuir

Guia curto para quem vai abrir o primeiro PR. O contexto do produto e os pré-requisitos
de cada camada estão no [README](README.md#como-rodar).

## Setup

```bash
nvm use                      # Node 22, conforme .nvmrc
cd api && npm ci             # dependências da API e do servidor local
npm run local:simulado       # portal em http://localhost:4173/portal/
```

Conta fictícia: `teste@example.invalid` / `LocalTeste123!`. Nada nesse modo fala com
Auth, banco, Storage ou Stripe reais. Núcleo e Android pedem JDK 21; iOS pede macOS + Xcode.

## Branches e PR

- Parta da `main` atualizada e trabalhe em uma branch própria; não faça push direto na `main`.
- Um assunto por PR. Formatação em massa vai em commit (ou PR) separado, só de formatação.
- Commits em português, no imperativo ("Corrigir…", "Adicionar…").
- Mudança de regra de domínio altera Kotlin (`core/`) e Swift (`ios/SaniflowKit/`) no mesmo
  commit, com teste dos dois lados — ver `docs/regras-de-dominio.md`.
- O fluxo `Verificação` roda em todo PR; rodada vermelha bloqueia a publicação. Se ela
  ensinou algo, registre no [diário de verificação](docs/diario-de-verificacao.md).

## Antes de empurrar

Os mesmos comandos do `.github/workflows/verificacao.yml` que rodam sem toolchain móvel:

```bash
# Publicação do site e nova tentativa do Jev (nas conferências rápidas)
node --test ferramentas/testar-publicacao.mjs ferramentas/testar-queda-do-jev.mjs

# API (contratos e segurança)
cd api && npm run check && npm test && npm audit --omit=dev --audit-level=high && cd ..

# Conferências rápidas (Python 3, segundos)
python3 ferramentas/conferir-design.py
python3 ferramentas/conferir-telas.py
python3 ferramentas/conferir-espelho.py
python3 ferramentas/conferir-etiqueta.py
python3 ferramentas/conferir-kotlin.py
python3 ferramentas/conferir-swift.py
python3 ferramentas/conferir-promessas.py
python3 ferramentas/conferir-layout.py
```

Atalhos na raiz: `npm test` (API + publicação do site) e `npm run check:site` (as oito
conferências). Conforme a área tocada, rode também:

| Mexeu em | Rode |
|---|---|
| `core/` | `cd core && ./gradlew test` |
| `android/` | `cd android && ./gradlew lintDebug lintVitalRelease testDebugUnitTest` |
| `ios/SaniflowKit/` | `cd ios/SaniflowKit && swift test` (macOS) |
| `infra/supabase/` ou SQL da API | `python3 ferramentas/testar-postgres-local.py --bin /usr/lib/postgresql/16/bin` (PostgreSQL 16, a versão da produção) |

## Convenções de arquivos

- **Design tokens são gerados.** Edite somente `design-system/tokens.json` e rode
  `python3 ferramentas/sincronizar-design.py`. Não edite à mão as saídas:
  `site/design-tokens.css`, `site/portal/design-tokens.css`, `design-system/web/tokens.css`,
  `android/.../design/Tema.kt` e `ios/Saniflow/Design/Tema.swift`. O `conferir-design.py`
  acusa divergência.
- **Evidências datadas são imutáveis.** `docs/auditoria-producao-2026-10-03/` e
  `docs/validacao-funcional-2026-10-03/` (e as demais pastas datadas em `docs/`) guardam
  bytes com hash registrado. Nunca reformate, renomeie, corrija texto ou rode formatador
  nelas; uma revisão nova entra como pasta nova.
- `dist/` e `tmp/` são gerados localmente; não versione.
- Dados de teste sempre fictícios (`example.invalid`, `bopra.example`); credenciais nunca
  entram no Git.
- Todo texto voltado ao usuário em português do Brasil.
