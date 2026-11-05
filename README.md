> Backend atual: PostgreSQL próprio. Instalação e operação em [api/README.md](api/README.md) e [infra/deploy/README.md](infra/deploy/README.md). Referências antigas a Supabase em evidências são históricas.

# Bopra

Nome público atualizado em 2026-10-04. [Marca e compatibilidade](docs/marca-bopra.md)
explica os identificadores internos preservados, os domínios de exemplo e os limites
das capturas e exportações anteriores. O repositório continua no diretório `saniflow`.

Gestão inteligente de segurança alimentar — plataforma para nutricionistas responsáveis
técnicas, consultorias e operações que respondem por serviços de alimentação.

O produto cobre etiquetagem de manipulados e congelados, controle de validades, checklists
de visita técnica, registro de temperaturas, fichas técnicas com custo, rotulagem nutricional
e o dossiê de conformidade que a vigilância sanitária solicita.

**Primeira vez aqui?** Vá direto para [Como rodar](#como-rodar) e, antes do primeiro PR,
leia o [guia de contribuição](CONTRIBUTING.md).

## Fase atual: testes funcionais em localhost (PR #7)

Os apps Android/iOS possuem login, seleção de unidade e áreas operacionais. A aba
**Produção** registra lotes, quantidades e validades sem imprimir. Impressoras, fila,
atalhos e permissões de impressão foram retirados desta fase; o domínio e as tabelas
históricas ficam preservados para compatibilidade com bancos já existentes.

Artefatos e verificações desta rodada serão registrados no
[roteiro funcional](docs/testes-funcionais-local.md), distinguindo execução local e CI.
VPS/domínio e publicação ficam para a fase seguinte. A documentação histórica
(incluindo o [diário de verificação](docs/diario-de-verificacao.md)) cita recursos de
impressão de fases anteriores e não altera este escopo atual.

Planos propostos: Essencial **R$ 99/mês** (1 unidade/3 membros), Profissional
**R$ 249/mês** (5/15) e Rede **R$ 599/mês** (20/50), com 14 dias de avaliação única
por organização. O servidor local confere limites de unidades, membros e downgrade,
inclusive cadastros concorrentes. O administrador conta como um membro ativo.
Veja [planos](docs/planos-e-precos.md) e [roteiro funcional](docs/testes-funcionais-local.md).

---

## Como rodar

### Caminho rápido (portal + API simulada)

```bash
cd api && npm ci && npm run local:simulado
```

Abra <http://localhost:4173/portal/> e entre com a conta fictícia
`teste@example.invalid` / `LocalTeste123!`. A API fica em <http://localhost:8080/health>.

O que esse modo é e não é:

- A API de validação, cookies/CSRF e projeção é executada, mas Auth/PostgREST/Storage/Stripe
  **não são serviços reais nesse modo**. Nenhum pagamento é feito.
- Registros, membros e assinatura de avaliação persistem em `tmp/localhost/state.json`.
  A revisão atual usa `BOPRA_LOCAL_STATE_PATH=redesign-state.json` para preservar o
  histórico anterior; `SANIFLOW_LOCAL_STATE_PATH` continua aceito como alias.
- **Equipe e membros → Cadastrar membro** cria um login local individual, com perfil,
  unidades e módulos próprios.
- Uploads e recuperação por e-mail exigem os serviços externos configurados. Veja o
  [roteiro funcional](docs/testes-funcionais-local.md) para iniciar a mesma base da revisão.
- Android usa `10.0.2.2:8080` no emulador; iOS usa `localhost:8080` no simulador.

Atalhos equivalentes a partir da raiz (só delegam; a raiz não tem dependências):

```bash
npm run dev          # = npm --prefix api run local:simulado (rode npm ci em api/ antes)
npm test             # testes da API + testes da publicação do site
npm run check:site   # conferências rápidas em Python (as mesmas do CI)
```

### Pré-requisitos por camada

As versões abaixo são as usadas nos fluxos de `.github/workflows/`.

| Camada | Pasta | Precisa de | Comando principal |
|---|---|---|---|
| API e portal local | `api/`, `site/` | Node **22** (`.nvmrc`; `nvm use`) | `npm ci && npm test` |
| Conferências rápidas | `ferramentas/` | Python 3 (sem dependências externas) | `python3 ferramentas/conferir-design.py` etc. |
| Banco local | `infra/` | Docker + Supabase CLI **2.119.0**; PostgreSQL 16 para `ferramentas/testar-postgres-local.py` | `supabase start --workdir infra` |
| Núcleo de domínio | `core/` | JDK **21** (Temurin no CI; o bytecode mira Java 17) | `./gradlew test` |
| Android | `android/` | JDK **21** + Android SDK com `compileSdk 36` | `./gradlew testDebugUnitTest lintDebug` |
| iOS | `ios/` | macOS + Xcode 16+ e XcodeGen | `xcodegen generate` |
| Comercial (vídeo) | `commercial/` | Node 22 (Remotion) | ver `commercial/README.md` |

### Núcleo

```bash
cd core && ./gradlew test
```

Não depende de Android SDK nem de Xcode: é Kotlin/JVM puro, e é por isso
que ele roda em qualquer máquina e em qualquer runner.

> Para **testar sem compilar nada**, o fluxo publica um APK a cada versão da
> `main`: ver [`docs/como-testar.md`](docs/como-testar.md).

### Android

```bash
cd android
./gradlew testDebugUnitTest lintDebug
./gradlew assembleDebug
```

O CI usa JDK 21 (`android/README.md` ainda cita 17, que também atende o alvo de bytecode).
Detalhes, permissões e decisões de projeto em `android/README.md`.

### iOS

```bash
cd ios
xcodegen generate       # brew install xcodegen
open Bopra.xcodeproj
```

Requer Xcode 16 e macOS. A disponibilidade de um plugin no Windows não substitui esse
requisito. O `.xcodeproj` não é versionado — a fonte da verdade é `ios/project.yml`.
Detalhes em `ios/README.md`.

### Site

O site é HTML, CSS e JavaScript sem framework nem dependências. Para abrir localmente,
abra `site/index.html` no navegador ou sirva a pasta:

```bash
python3 -m http.server 8000 --directory site
```

Na VPS, o `infra/deploy/instalar.sh` publica o site com `ferramentas/publicar-site.mjs`,
que copia `site/` deixando de fora `test/` e os arquivos da marca anterior e troca o domínio
provisório pelo real. O teste `node --test ferramentas/testar-publicacao.mjs` confere essa saída.

O site publicado pelo Sites continua uma prévia privada. Esta branch de trabalho ainda não foi
implantada nela; não trate o conteúdo do PR como versão publicada. `site/` é a fonte mantida no
repositório. Atualize o Site gerenciado apenas com o commit exato aprovado para implantação.

---

## Identidade visual atual

[`design-system/tokens.json`](design-system/tokens.json) é a fonte única de cores, fontes,
raios e dimensões para web, Android e iOS. A interface é clara, com verde nas ações,
cartões e navegação simples. Altere os tokens nessa pasta e execute
`python ferramentas/sincronizar-design.py`; a verificação automática confere as saídas Web,
Android e iOS.

O [site institucional](site/index.html) apresenta a plataforma em desenvolvimento,
capturas reais dos aplicativos e do portal com dados de exemplo e a
[área do cliente](site/portal/index.html), com 13 áreas e interface de conta
autenticada. Não há demonstração pública (05/11/2026): quem quer conhecer o produto
começa os 14 dias de avaliação ou agenda uma conversa pelo formulário da landing. A conta pode gravar
operações selecionadas por um endpoint versionado e auditado. O início Android tem
captura do emulador; as prévias históricas ficam identificadas. API, migration e portal
ainda não estão implantados; contas reais, sincronização
de produção e domínio dependem de configurar e hospedar o serviço.

O [redesign Android](docs/redesign-android/README.md) registra a interface com painéis
brancos, prioridades reais, apresentação no primeiro acesso e transições nativas.
O [padrão visual do app](docs/redesign-android/padrao-visual.md) organiza identidade,
componentes, estados e movimento para as telas internas. Produção usa três etapas
com revisão; o resumo do início se atualiza após voltar
de uma operação. O emulador local usa a proporção do iPhone 13 Pro Max, executando Android.

Veja também a [análise do ProApp](docs/analise-proapp.md) para o posicionamento
comercial e o critério para publicar novas promessas. A [estrutura do gerenciador web](docs/gerenciador-web.md)
registra a navegação, os vínculos entre dados e as próximas etapas de produção.

---

## Estrutura

```
saniflow/
├─ core/                    Domínio compartilhado (Kotlin/JVM puro, sem Android)
│  └─ src/                  validade, lote, checklist, temperatura, ficha,
│                           rotulagem, etiqueta, sync, relatório, agenda,
│                           documento  ·  189 testes
├─ android/                 Aplicativo nativo (Kotlin + Jetpack Compose)
│  └─ app/                  Room, WorkManager, CameraX, Live Updates, impressão SPP
├─ ios/                     Aplicativo nativo (Swift + SwiftUI)
│  ├─ SaniflowKit/          Espelho do domínio em Swift puro (SPM)
│  ├─ Saniflow/             SwiftData, CoreBluetooth, PencilKit, PDFKit
│  └─ SaniflowWidgets/      Live Activities, Dynamic Island e widgets
├─ ferramentas/             Verificações que rodam antes da compilação: design
│                           system, telas, espelho, imports, declarações,
│                           promessas, layout
├─ design-system/           Tokens e regras para web, Android e iOS
├─ site/                    Site comercial, demo e portal local (HTML estático)
│  └─ portal/               Protótipo independente da área do cliente
├─ api/                     API Fastify com sessão web, sync e trilha
├─ infra/supabase/           Migration de tenant, RLS, sync e auditoria
├─ docs/
│  ├─ regras-de-dominio.md          Contrato entre as duas implementações
│  ├─ como-testar.md               Roteiro de teste dos dois aplicativos
│  └─ arquitetura-e-custos.html     Plano técnico e financeiro
└─ .github/workflows/       Integração contínua
```

Os aplicativos são **nativos**, não Expo e não React Native: Kotlin com Jetpack Compose
no Android, Swift com SwiftUI no iOS. A escolha não é estética. Live Update do Android 16,
Dynamic Island, `CameraX`, `CoreBluetooth` e impressão térmica por perfil serial são
justamente as funções que uma camada intermediária entrega tarde, pela metade ou não
entrega — e são o que o site promete.

Itens ainda previstos conforme o roadmap:

| Pasta | Conteúdo | Etapa |
|---|---|---|
| `painel/` | Painel web (Next.js) | 2 |
| `api/` | Workers e filas de produção | 2 |
| `infra/` | Provisionamento, backup e configuração da hospedagem | 2 |

---

## Um domínio, duas implementações

A regra de negócio não mora no aplicativo: mora em `core/` (Kotlin) e em
`ios/SaniflowKit/` (Swift). As duas precisam concordar — um prazo de validade calculado
diferente no iPhone e no Android faz a mesma cozinha imprimir duas etiquetas contraditórias
para o mesmo lote, e é a etiqueta que a fiscalização lê.

O contrato está em **`docs/regras-de-dominio.md`** e vale como regra de trabalho: mudança de
regra altera os dois lados **no mesmo commit**, com teste dos dois lados. O roteiro da
RDC 216/2004 é o caso extremo — 48 itens em 12 blocos — e por isso o arquivo Swift é
**gerado** a partir do Kotlin, e não redigitado.

```bash
cd core && ./gradlew test              # domínio em Kotlin
cd ios/SaniflowKit && swift test       # mesmo domínio em Swift, mesmos casos

python3 ferramentas/conferir-espelho.py   # as frases são as mesmas nos dois lados?
python3 ferramentas/conferir-kotlin.py    # imports que já custaram uma rodada
```

Os dois conjuntos verificam inclusive os números da ficha técnica do purê que o site exibe:
custo total **R$ 49,52**, custo por porção **R$ 1,24**, preço sugerido **R$ 4,13**.

---

## Estado atual

| Item | Estado |
|---|---|
| Núcleo de domínio (Kotlin) | Pronto, 189 testes passando |
| Núcleo de domínio (Swift) | Pronto, espelha o Kotlin caso a caso |
| Aplicativo Android | Compila; lint limpo e testes de unidade passando |
| Aplicativo iOS | Compila; sobe no simulador e passa nos testes do alvo |
| Promessas do site | As 46 têm quem as cumpra nos dois aplicativos, conferido no fluxo |
| Design system | Cores, raios e as três famílias do site conferidos contra os dois temas |
| Telas e notificações | As 12 telas e as 11 superfícies do mockup conferidas peça a peça |
| Site institucional | Landing page, demo comercial e protótipo web local; domínio público, privacidade e conteúdo comercial final pendentes |
| Área do cliente web | 13 áreas; só com conta (sem demonstração pública); leitura e gravações selecionadas preparadas, sem implantação |
| Plano de arquitetura | Pronto, v1 |
| Painel web | Leitura autenticada e gravações selecionadas preparadas; plano corretivo ligado à NC com etapas auditáveis; checklist completo, anexos, convites e administração pendentes |
| API e banco | Serviço Fastify e migração Supabase preparados; não implantados nem ligados a um projeto configurado |

A [linha de base de segurança da API](docs/baseline-seguranca-api.md) separa o
que foi preparado no repositório do que precisa de configuração, revisão e
verificação antes de receber dados reais.

> **Compilar não é o mesmo que funcionar.** O fluxo `Verificação` prova que os dois
> aplicativos constroem, que o lint do Android está limpo e que os testes passam — o do
> iOS inclusive sobe no simulador. Nenhum dos dois foi executado em aparelho real, com
> impressora térmica de verdade e com sinal de cozinha industrial, e é lá que moram as
> surpresas de Bluetooth, de câmera e de bateria.

### Auditoria de produção — 03/10/2026

O [relatório de produção](docs/auditoria-producao-2026-10-03/relatorio.html)
consolida os bloqueios além de banco/VPS, evidências, revisão pelo Jev,
responsáveis sugeridos e critérios de aceite. Inclui testes locais da API e
pendências que precisam de homologação real. Os percentuais do Jev avaliam
diagnósticos individuais e não certificam prontidão nem completude da auditoria.

### Pendências antes de publicar nas lojas

- **Autenticação de produção.** A tela de entrada existe e valida, e a credencial vai para o
  cofre do sistema — Keystore no Android, Keychain no iOS. O que não existe é o outro lado:
  `api.bopra.example` não está no ar. A entrada de demonstração existe só nos builds de teste
  (debug no Android, Debug no iOS), sem credencial no cofre; a versão das lojas não a tem e leva
  quem não tem conta ao formulário do site. A revisão das lojas usa uma conta de revisão
  ([docs/lojas/contas-de-revisao.md](docs/lojas/contas-de-revisao.md)).
- **Sincronização contínua no Android e iOS.** No Android, o login autenticado baixa um snapshot
  por bearer e o importa no Room particionado por UUID de conta; o WorkManager atualiza a carteira
  a cada quinze minutos quando há rede e após envios. A demonstração usa arquivo separado. Fichas
  e insumos agora entram no snapshot Android; responsáveis técnicas e nutricionistas podem cadastrar
  insumos e criar fichas técnicas pelo Android ou pelo portal. O iOS ainda não baixa snapshot e
  anexos binários não entram na sincronização móvel.
- **Validação das normas por profissional habilitado.** Prazos de validade sugeridos, valores
  diários da IN 75/2020, regras de arredondamento, escopo da lupa da RDC 429/2020 e o texto
  dos 48 itens da RDC 216/2004 estão implementados como parâmetro em ponto único, exatamente
  para poderem ser corrigidos sem reescrever código — a lista está no fim de
  `docs/regras-de-dominio.md`.
- **Conta Apple Developer de organização.** Exige número D-U-N-S, que leva de uma a duas
  semanas.
- **Ícones e capturas de tela** das duas lojas.
- **Índices do SwiftData no iOS.** A macro `#Index` é iOS 18 e o piso do aplicativo é
  o iOS 17. Decidir se o piso sobe — a mesma geração de iPhone roda as duas versões,
  então o custo é só de quem não atualizou — ou se as consultas ficam sem índice.

### Pendências no site

- **Domínio público e SEO:** a landing está marcada como `noindex`; canônica, URLs sociais com imagem,
  dados estruturados e sitemap foram retirados para não publicar o endereço privado. Definir o domínio
  oficial, restaurar esses metadados e validar o sitemap antes de liberar a indexação.
- **Contato e jurídico:** não há canal comercial autorizado nem páginas de privacidade e termos.
  Os preços propostos de R$ 99/249/599 servem à avaliação local, sem cobrança;
  confirmar catálogo, custos e condições antes do lançamento.
- **Capturas nativas de aparelho:** as quatro prévias publicadas seguem o código e os
  tokens, mas devem ser substituídas por capturas verificadas em Android e iOS antes do lançamento.
- **Painel web de produção:** `site/portal/` combina prévia fictícia local e interface autenticada. Agenda, medições, produtos, fichas e insumos, lotes, ocorrências vinculadas a visitas, baixas e atribuição/execução/verificação de ações corretivas usam gravação versionada e auditável. Membros têm cadastro e administração; no Supabase, provisionar login exige a configuração Auth administrativa dedicada. A API e o banco ainda não foram implantados; respostas completas do checklist, anexos e convites por e-mail seguem pendentes.


---

## Verificação: não pode haver achismo

`site/index.html` é o contrato: toda afirmação de conformidade com o site precisa vir de
uma verificação que **falha** quando a conformidade se quebra. As conferências em
`ferramentas/conferir-*.py` rodam em segundos no fluxo `Verificação`; a lista do que está
e do que ainda não está provado, as lições de cada rodada vermelha de CI e os padrões
para a próxima execução estão no [diário de verificação](docs/diario-de-verificacao.md).
Rodada vermelha vira linha lá, não só correção.

---

## Documentação

| Arquivo | Conteúdo |
|---|---|
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | Setup, branches/PR, verificações locais e convenções de arquivos gerados |
| `docs/regras-de-dominio.md` | Contrato de regra entre Kotlin e Swift, com as fórmulas e os casos de teste |
| [`docs/diario-de-verificacao.md`](docs/diario-de-verificacao.md) | O que está provado, o que quebrou em cada rodada de integração, a causa e a lição — atualizado a cada rodada vermelha |
| `docs/arquitetura-e-custos.html` | Stack, hospedagem, custos em três fases, time e armadilhas conhecidas |
| `android/README.md` | Requisitos, permissões e decisões do aplicativo Android |
| `ios/README.md` | Requisitos, Live Activity, impressão e paridade com o Android |

> **`docs/arquitetura-e-custos.html` é documento interno.** Contém faixas salariais, estrutura
> de custo e ponto de equilíbrio. Se este repositório for tornado público, remova o arquivo antes.

---

## Convenções

- Aplicativos nativos: Kotlin/Compose no Android, Swift/SwiftUI no iOS — sem camada intermediária
- Regra de negócio no núcleo compartilhado, nunca na tela
- Mudança de regra altera Kotlin e Swift no mesmo commit, com teste dos dois lados
- Sem migração destrutiva de banco: apagar significaria perder registro de campo não sincronizado
- Trilha de auditoria é somente-adição; correção entra como versão nova
- Sem framework no site: HTML, CSS e JavaScript direto; a única etapa de build é a cópia
  do site para a VPS (`ferramentas/publicar-site.mjs`)
- Todo texto voltado ao usuário em português do Brasil
- Commits em português, no imperativo
