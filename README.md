# Saniflow

Gestão inteligente de segurança alimentar — plataforma para nutricionistas responsáveis
técnicas, consultorias e operações que respondem por serviços de alimentação.

O produto cobre etiquetagem de manipulados e congelados, controle de validades, checklists
de visita técnica, registro de temperaturas, fichas técnicas com custo, rotulagem nutricional
e o dossiê de conformidade que a vigilância sanitária solicita.

---

## Estrutura

```
saniflow/
├─ core/                    Domínio compartilhado (Kotlin/JVM puro, sem Android)
│  └─ src/                  validade, lote, checklist, temperatura, ficha,
│                           rotulagem, etiqueta, sync, relatório  ·  125 testes
├─ android/                 Aplicativo nativo (Kotlin + Jetpack Compose)
│  └─ app/                  Room, WorkManager, CameraX, Live Updates, impressão SPP
├─ ios/                     Aplicativo nativo (Swift + SwiftUI)
│  ├─ SaniflowKit/          Espelho do domínio em Swift puro (SPM)
│  ├─ Saniflow/             SwiftData, CoreBluetooth, PencilKit, PDFKit
│  └─ SaniflowWidgets/      Live Activities, Dynamic Island e widgets
├─ site/                    Site comercial (HTML estático, sem build)
├─ docs/
│  ├─ regras-de-dominio.md          Contrato entre as duas implementações
│  └─ arquitetura-e-custos.html     Plano técnico e financeiro
└─ .github/workflows/       Integração contínua
```

Os aplicativos são **nativos**, não Expo e não React Native: Kotlin com Jetpack Compose
no Android, Swift com SwiftUI no iOS. A escolha não é estética. Live Update do Android 16,
Dynamic Island, `CameraX`, `CoreBluetooth` e impressão térmica por perfil serial são
justamente as funções que uma camada intermediária entrega tarde, pela metade ou não
entrega — e são o que o site promete.

Pastas previstas conforme o roadmap, ainda não criadas:

| Pasta | Conteúdo | Etapa |
|---|---|---|
| `painel/` | Painel web (Next.js) | 2 |
| `api/` | Backend, workers e filas | 2 |
| `infra/` | Docker Compose, scripts de backup, configuração da VPS | 2 |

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
```

Os dois conjuntos verificam inclusive os números da ficha técnica do purê que o site exibe:
custo total **R$ 49,52**, custo por porção **R$ 1,24**, preço sugerido **R$ 4,13**.

---

## Rodando

### Núcleo

```bash
cd core && ./gradlew test
```

Requer JDK 21. Não depende de Android SDK nem de Xcode: é Kotlin/JVM puro, e é por isso
que ele roda em qualquer máquina e em qualquer runner.

### Android

```bash
cd android
./gradlew testDebugUnitTest lintDebug
./gradlew assembleDebug
```

Requer JDK 21 e Android SDK com `compileSdk 36`. Detalhes, permissões e decisões de
projeto em `android/README.md`.

### iOS

```bash
cd ios
xcodegen generate       # brew install xcodegen
open Saniflow.xcodeproj
```

Requer Xcode 16 e macOS. O `.xcodeproj` não é versionado — a fonte da verdade é
`ios/project.yml`. Detalhes em `ios/README.md`.

### Site

Não há build nem dependências. Abra `site/index.html` no navegador, ou:

```bash
python -m http.server 8080 --directory site
```

O site é estático e vai para Cloudflare Pages, com o diretório de saída apontando para
`site/`. Não deve ser hospedado na VPS — ver a seção Hospedagem do documento de arquitetura.

---

## Estado atual

| Item | Estado |
|---|---|
| Núcleo de domínio (Kotlin) | Pronto, 125 testes passando |
| Núcleo de domínio (Swift) | Pronto, espelha o Kotlin caso a caso |
| Aplicativo Android | Telas, banco, impressão, notificação e PDF escritos; **não compilado** |
| Aplicativo iOS | Telas, SwiftData, Live Activity, widgets e PDF escritos; **não compilado** |
| Site comercial | Pronto, pendente de conteúdo real |
| Plano de arquitetura | Pronto, v1 |
| Painel web | Não iniciado |
| Backend | Não iniciado |

> **Os dois aplicativos ainda não foram compilados.** O ambiente onde foram escritos não
> alcança `dl.google.com` nem `download.swift.org`, então o Android SDK e a toolchain Swift
> não puderam ser baixados. O núcleo em Kotlin compila e passa nos testes porque só depende
> do Maven Central. A primeira execução do fluxo `Verificação` no GitHub Actions é o que vai
> dizer o que falta ajustar — e é esperado que falte alguma coisa.

### Pendências antes de publicar nas lojas

- **Autenticação de produção.** O aplicativo entra com uma sessão semeada; não há login real,
  nem servidor, nem `api.saniflow.com.br` no ar.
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

Os itens abaixo são conteúdo de exemplo e precisam ser substituídos:

- **Preços** (`R$ 197` e `R$ 497`) — estimativas, não pesquisa de mercado
- **Depoimentos** — genéricos, sem nome; substituir por reais com autorização de uso
- **Telefone, e-mail e CNPJ** — fictícios
- **Formulário de contato** — valida mas não envia; o ponto de integração está comentado
  em `site/app.js`, na seção 12
- **Botões da App Store e Google Play** — inertes até os aplicativos serem publicados
- **Selos de advertência do purê** — o mockup mostra dois selos frontais; pela RDC 429/2020
  aquela composição não recebe nenhum. O aplicativo segue a norma, e há teste dos dois lados
  fixando isso. Ver `docs/regras-de-dominio.md`.

---

## Documentação

| Arquivo | Conteúdo |
|---|---|
| `docs/regras-de-dominio.md` | Contrato de regra entre Kotlin e Swift, com as fórmulas e os casos de teste |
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
- Sem framework no site: HTML, CSS e JavaScript direto, sem etapa de build
- Todo texto voltado ao usuário em português do Brasil
- Commits em português, no imperativo
