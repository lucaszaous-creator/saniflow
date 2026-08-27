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
│                           rotulagem, etiqueta, sync, relatório, agenda,
│                           documento  ·  211 testes
├─ android/                 Aplicativo nativo (Kotlin + Jetpack Compose)
│  └─ app/                  Room, WorkManager, CameraX, Live Updates, impressão SPP
├─ ios/                     Aplicativo nativo (Swift + SwiftUI)
│  ├─ SaniflowKit/          Espelho do domínio em Swift puro (SPM)
│  ├─ Saniflow/             SwiftData, CoreBluetooth, PencilKit, PDFKit
│  └─ SaniflowWidgets/      Live Activities, Dynamic Island e widgets
├─ servidor/                Arquitetura do backend, ainda sem implementação
│  ├─ esquema/              Migrações SQL, aplicadas num Postgres real no fluxo
│  └─ contrato/             OpenAPI conferido contra os dois clientes
├─ ferramentas/             Verificações que rodam antes da compilação: design
│                           system, telas, espelho, imports, declarações,
│                           promessas, layout, contrato do servidor, banco
├─ site/                    Site comercial (HTML estático, sem build)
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

Pastas previstas conforme o roadmap, ainda não criadas:

| Pasta | Conteúdo | Etapa |
|---|---|---|
| `servidor/src/` | Implementação do backend em Ktor, importando `core` | 2 |
| `painel/` | Painel web | 3 |
| `infra/` | Docker Compose, scripts de backup, configuração da hospedagem | 2 |

`servidor/` já existe com o esquema do banco e o contrato da API, os dois
conferidos no fluxo. O que falta é a implementação — ver `servidor/README.md`.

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

## Rodando

### Núcleo

```bash
cd core && ./gradlew test
```

Requer JDK 21. Não depende de Android SDK nem de Xcode: é Kotlin/JVM puro, e é por isso
que ele roda em qualquer máquina e em qualquer runner.

> Para **testar sem compilar nada**, o fluxo publica um APK a cada versão da
> `main`: ver [`docs/como-testar.md`](docs/como-testar.md).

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
| Núcleo de domínio (Kotlin) | Pronto, 211 testes passando |
| Núcleo de domínio (Swift) | Pronto, espelha o Kotlin caso a caso |
| Aplicativo Android | Compila; lint limpo e testes de unidade passando |
| Aplicativo iOS | Compila; sobe no simulador e passa nos testes do alvo |
| Promessas do site | As 46 têm quem as cumpra nos dois aplicativos, conferido no fluxo |
| Design system | Cores, raios e as três famílias do site conferidos contra os dois temas |
| Telas e notificações | As 12 telas e as 11 superfícies do mockup conferidas peça a peça |
| Site comercial | Pronto, pendente de conteúdo real |
| Plano de arquitetura | Pronto, v1 |
| Painel web | Não iniciado |
| Esquema do banco | Aplica num Postgres 16, com 34 garantias postas à prova no fluxo |
| Contrato da API | Escrito e conferido contra os dois clientes |
| Backend | Arquitetado, sem uma linha de implementação |

> **Compilar não é o mesmo que funcionar.** O fluxo `Verificação` prova que os dois
> aplicativos constroem, que o lint do Android está limpo e que os testes passam — o do
> iOS inclusive sobe no simulador. Nenhum dos dois foi executado em aparelho real, com
> impressora térmica de verdade e com sinal de cozinha industrial, e é lá que moram as
> surpresas de Bluetooth, de câmera e de bateria.

### Pendências antes de publicar nas lojas

- **Autenticação de produção.** A tela de entrada existe e valida, e a credencial vai para o
  cofre do sistema — Keystore no Android, Keychain no iOS. O que não existe é o outro lado:
  `api.saniflow.com.br` não está no ar. Enquanto isso, a entrada de demonstração é um caminho
  separado e rotulado na tela, sem credencial no cofre. Sai quando o servidor entrar.
- **Validação das normas por profissional habilitado.** Prazos de validade sugeridos, valores
  diários da IN 75/2020, regras de arredondamento, escopo da lupa da RDC 429/2020 e o texto
  dos 48 itens da RDC 216/2004 estão implementados como parâmetro em ponto único, exatamente
  para poderem ser corrigidos sem reescrever código — a lista está no fim de
  `docs/regras-de-dominio.md`.
- **A trilha nunca sai do iPhone.** `ApiSaniflow.kt` tem `enviarTrilha` e
  `ios/Saniflow/Dados/Sincronizacao.swift` não tem nada equivalente: o aplicativo iOS grava
  a trilha de auditoria no aparelho e não a envia. É a evidência que o cliente está
  comprando ficando presa num celular até alguém trocar de aparelho, e é a lacuna mais
  grave desta lista. `conferir-servidor.py` avisa a cada rodada enquanto ela existir.
- **Nenhum dos dois aplicativos baixa cadastro.** O comentário no topo de `ApiSaniflow.kt`
  diz "baixa o cadastro" e não há método que o faça. Sem isso, unidade criada no painel
  nunca chega ao celular e a equipe atribuída pela nutricionista não aparece para a cozinha.
  O contrato já prevê `/v1/sincronizacao/cadastro`.
- **O insumo não sincroniza.** Os dois aparelhos têm tabela de insumo e não existe
  `Entidade.INSUMO` em `core/sync/Outbox.kt`, então o preço digitado na cozinha não tem
  como subir — e é dele que sai o custo por porção que o site anuncia.
- **O perfil ainda não tranca porta nenhuma nos aplicativos.** `Perfil` e
  `Profissional.podeEscreverEm`
  dizem quem pode o quê, e há teste dos dois lados; o que falta é alguém perguntar. Hoje as
  telas escondem o que o perfil não usa, e esconder não é impedir — o repositório aceita a
  escrita do mesmo jeito. No banco do servidor isso já é mecanismo: as políticas de
  `servidor/esquema/005_isolamento.sql` recusam a escrita que o perfil não pode fazer, e
  `conferir-banco.py` tenta violá-las a cada rodada. A checagem precisa descer para os
  repositórios do aparelho também, ao lado da trilha
  de autoria, e sai junto com a autenticação de produção: sem servidor, o perfil vem da
  semente de demonstração e trancar agora só atrapalharia quem está percorrendo o
  aplicativo.
- **O teto do plano não tem quem o consulte.** `UsoDoPlano` recusa a unidade que passa do
  contratado, com a frase pronta e conferida contra os cartões do site pelo
  `conferir-promessas.py`. Não existe ainda tela de cadastro de unidade para chamá-lo, nem
  campo de plano na resposta de entrada do servidor. As duas coisas entram na mesma leva.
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

## Não pode haver achismo

> **Não dá para prometer X e vender Y.**

`site/index.html` é o contrato. Quem assina leu aquilo, não este repositório.
Toda afirmação de conformidade com o site neste projeto precisa vir de uma
verificação que **falha** quando a conformidade se quebra — não de uma frase
escrita por quem fez o trabalho.

A regra tem três partes:

1. **A fonte da verdade é o material que o cliente viu.** Cores, raios,
   tipografia, componentes de tela, texto de notificação. `Tema.kt` e
   `Tema.swift` são cópias do site e são conferidos como tal, nunca o contrário.
2. **Afirmação sem verificação não entra.** Se não existe ferramenta que prove,
   ou a ferramenta é escrita, ou a afirmação não é feita. "Está de acordo com o
   mockup" só pode ser dito depois de `conferir-telas.py` fechar verde.
3. **O limite do que é provado fica escrito.** As ferramentas provam
   **composição** — que a tela é montada com as peças do mockup, que o token é o
   mesmo, que a notificação diz a frase prometida. Elas **não** provam
   **renderização**: que aquilo desenha certo num Pixel 6a com a letra
   aumentada só o aparelho responde, e isso é o roteiro de
   [`docs/como-testar.md`](docs/como-testar.md). Confundir as duas metades é a
   forma mais fácil de voltar ao achismo com cara de rigor.

### O que hoje está provado

| Verificação | O que ela garante | Falha quando |
|---|---|---|
| `conferir-design.py` | As 20 cores, os 3 raios e as 3 famílias tipográficas do `:root` do site são as mesmas nos dois temas | Um hex diverge, uma fonte sai do `UIAppFonts`, ou `res/font/` ganha um arquivo que não é fonte |
| `conferir-telas.py` | As 12 telas do mockup montam com os componentes que o mockup desenha, e as 11 superfícies fora do app existem | Uma tela deixa de usar a peça que o site mostra, ou uma notificação perde a frase prometida |
| `conferir-promessas.py` | As 46 promessas dos cartões R01–R09 e das doze telas têm quem as cumpra nos dois aplicativos | Um módulo anunciado fica sem código |
| `conferir-espelho.py` | As frases voltadas à pessoa são idênticas em Kotlin e Swift | Um texto muda de um lado só |
| `conferir-layout.py` | Nenhum texto em caixa de largura fixa, nenhuma coluna numérica sem limite de linha | Um número passa a poder quebrar em duas linhas |
| `conferir-kotlin.py` · `conferir-swift.py` | Erros de compilação que custam uma rodada de CI | Import faltando, membro declarado duas vezes |

As seis rodam em segundos, antes das cinco máquinas subirem, e estão no fluxo
`Verificação`. Rodada vermelha nelas é publicação bloqueada.

### O que ainda não está provado

Ser explícito aqui é parte da regra:

- **Renderização em aparelho real.** Nenhum dos dois aplicativos foi executado
  em telefone físico, com impressora térmica de verdade e sinal de cozinha
  industrial.
- **Proporções tipográficas.** As famílias são as do site e os tamanhos seguem a
  mesma escala, mas o mockup é um desenho de 250px de largura: os tamanhos
  absolutos dele não são transponíveis, e o que foi conferido é a família, o
  peso e o papel de cada estilo.
- **Os componentes que o mockup desenha e o aplicativo resolve na própria
  tela** — a caixa do checklist, a linha de temperatura, o calendário da agenda,
  a linha do tempo do rastreio. Estão declarados em `conferir-telas.py`, na
  tabela `SEM_COMPONENTE`, com o motivo de cada um.
- **Validação das normas por profissional habilitado**, que segue nas pendências.

---

## Diário de verificação

Esta seção existe para não repetir erro. Os dois aplicativos foram escritos em um
ambiente sem acesso ao Android SDK e à toolchain Swift, então a integração contínua foi o
primeiro compilador a tocar neste código — e achou trinta e oito defeitos em dezenove rodadas, cinco
deles capazes de quebrar na cozinha do cliente.

**Regra de manutenção:** toda rodada vermelha vira uma linha na tabela abaixo, com a causa
e a lição. Não basta corrigir e seguir: o valor está em o próximo commit não recriar o
mesmo problema. Quando a lição for genérica, ela sobe para a lista de padrões no fim da
seção.

### O que quebrou, por quê, e o que ficou aprendido

| # | Falhou | Causa raiz | Lição |
|---|---|---|---|
| 1 | `Could not find br.com.saniflow:core` | A substituição da build composta casa por `grupo:nome`, e o nome vem do `rootProject.name` do build incluído (`saniflow-core`), não do nome da pasta | Coordenada de build composta não é o nome do diretório. Conferir contra `rootProject.name`. |
| 1 | XcodeGen: `invalid project reference "SaniflowKit"` | `SaniflowKit/SaniflowKitTests` no esquema é lido como `projeto/alvo`, não como alvo de teste de pacote | XcodeGen não põe alvo de teste de SPM em esquema. Rodar esses testes por `swift test`. |
| 2 | `Unresolved reference 'item'` em 11 telas | `item` é membro de `LazyListScope`, não função de topo — o import não existe | Import inventado compila na cabeça e não no compilador. Membro de escopo não se importa. |
| 2 | `encodeToString` recusando o objeto | A forma com tipo reificado é extensão de topo de `kotlinx.serialization`; sem o import só a sobrecarga `(serializador, valor)` fica visível | `decodeFromString` é membro de `Json` e `encodeToString` não é — daí só metade dos usos quebrar. Assimetria conhecida da biblioteca. |
| 2 | `setRequestPromotedOngoing` inexistente | O método existe, mas o AndroidX o expõe (desde a 1.17.0) e o jar da API 36 não | Antes de usar API nova de plataforma, verificar se o AndroidX já a cobre — costuma cobrir, e ainda rebaixa sozinho em aparelho antigo. |
| 2 | Catálogo de assets do iOS não compilava | O fluxo fixava o Xcode 16.2, e o runner só traz runtime de simulador do Xcode padrão dele | Não fixar versão de Xcode sem fixar também o runtime. O padrão do runner é coerente consigo mesmo. |
| 3 | `androidx.core 1.19.0` recusada | Exige AGP 9.1 e compileSdk 37; o projeto está em AGP 8.11.1 e compileSdk 36 | "Última versão estável" não é sinônimo de compatível. O piso útil foi a 1.17.0. |
| 3 | `#Index` exige iOS 18 | A macro do SwiftData é iOS 18 e o piso do aplicativo é o iOS 17 | Otimização não justifica subir piso de sistema operacional. Índice saiu; a decisão virou pendência declarada. |
| 4 | **iOS morria na abertura** | `ModelConfiguration(groupContainer:)` **aborta o processo** quando o App Group não está provisionado — não devolve erro | Verificar o contêiner do grupo antes de pedi-lo. Falha de grupo e falha de migração são coisas diferentes e merecem tratamento diferente. |
| 4 | `MissingPermission` no `notify` | A guarda existia, mas atrás de `podeNotificar()`, e o lint não atravessa função auxiliar | Guarda de permissão precisa estar na mesma função da chamada. Centralizar num publicador único resolve as duas coisas. |
| 5 | `MissingPermission` no trabalho de alertas | Mesma causa, outro ponto: guarda no começo do `doWork`, chamada 70 linhas abaixo | Corrigir a classe do problema, não a ocorrência. A segunda apareceu porque a primeira foi tratada como caso isolado. |
| 5 | `textOutput = file("stdout")` | Não escreve no console: cria um arquivo chamado `stdout` na pasta do módulo | Configuração que "parece" fazer uma coisa merece uma execução de confirmação. |
| 7 | **Permissão de notificação não funcionava** | `registerForActivityResult` exige `androidx.fragment` ≥ 1.3.0, e uma transitiva arrastava versão anterior | Lint pega defeito de comportamento, não só de estilo. Sem esse registro não há permissão, e sem permissão não há alerta de validade. |
| 11 | `Instant` ambíguo, e `CampoDeTextoSimples` sem import em 5 telas | Import duplicado por engano de edição; e mover um componente de pacote sem atualizar quem o usa | Mover arquivo é refatoração, não edição. O que muda de pacote leva junto todos os `import` de quem chama. |
| 11 | **`encodeToString` sem import — de novo** | A mesma causa da rodada 2, em outro arquivo, com a lição já escrita nesta tabela | **Prosa informa e não impede.** Lição que já se repetiu vira verificação executável, não parágrafo. |
| 12 | `FlowOperatorInvokedInComposition` | `.map { }` antes de `collectAsState` constrói um Flow novo a cada recomposição, e o `collectAsState` reassina o novo a cada vez | Colete o estado inteiro e leia o campo. Operador de fluxo dentro da composição é sempre suspeito. |
| 13 | **Dez das 46 promessas do site não tinham quem as cumprisse** | Ninguém tinha comparado o material comercial com o código; o produto "estava pronto" porque as telas listadas existiam, e os módulos anunciados nos cartões R01–R09 não | O site é contrato, não folheto. Duas telas anunciadas (Documentos, Equipe) não existiam em nenhuma das plataformas. Conferência virou ferramenta. |
| 13 | `conferir-promessas.py` acusou o que existia | Live Activity e Dynamic Island moram na extensão de widget, fora da pasta de telas que o verificador varria | Verificador novo mente nas duas direções. Antes de acreditar no vermelho, conferir onde o símbolo realmente mora. |
| 13 | Comentário sobre o limite do `ViewBuilder` | Escrevi que o `ViewBuilder` aceita dez filhos; desde o `buildPartialBlock` do Swift 5.7 não aceita mais limite nenhum | Comentário errado é pior que comentário ausente: o próximo a ler refatora em cima de uma restrição que não existe. |
| 14 | **`Unresolved reference 'width'` em três telas** | Troquei `Spacer(Modifier.height(0.dp))` por `Modifier.width(…)` e não levei o import junto — modificador do Compose é extensão de topo, cada um tem o seu | Terceira vez que import faltando derruba a compilação (`item` na 2, `CampoDeTextoSimples` na 11). Virou verificação: o `conferir-kotlin.py` agora reproduz os três em dois segundos. |
| 14 | Teste Swift da recorrência semanal | O teste Kotlin fixa `[5, 12, 19, 26]` em agosto de 2026; o espelho Swift usava março e só contava, esperando cinco quartas onde só há quatro | **Espelho com fixture diferente não é espelho.** A implementação estava certa nos dois lados; era a expectativa do teste que estava errada, e nada no Kotlin poderia acusar isso. |
| 14 | `ModeloDeTabela.allCases` no Swift | O enum não declarava `CaseIterable`; o Kotlin ganha `entries` de graça e o Swift não | Assimetria de linguagem que o espelho de frases não pega: o que é gratuito num lado precisa ser declarado no outro. |
| 15 | `invalid redeclaration of 'profissionais()'` | O repositório do iOS é dividido em várias `extension Repositorio`; acrescentei um método que já existia noutro arquivo, com filtro diferente | Arquivo dividido esconde o que já existe. Procurar antes de acrescentar virou verificação — e o conserto certo não foi apagar um dos dois: era nomear cada um pelo que faz (`profissionais()` traz quem está ativo, `carteira()` traz quem saiu também). |
| 16 | **Os aplicativos não eram o produto do site** | Tratei `Tema.kt` como o design system. O design system é `site/styles.css`: as cores batiam, mas as três famílias tipográficas (`Instrument Sans`, `Inter`, `IBM Plex Mono`) nunca foram embarcadas, e componentes inteiros do mockup — barra lateral da validade, par rótulo/valor em linha, seletor em papel branco — não existiam | **Cor igual e letra diferente é outro produto.** Catorze rodadas verdes com a fonte do sistema: nenhuma verificação olhava para o site, porque eu tinha decidido sozinho onde ficava a fonte da verdade. |
| 17 | **24 divergências entre o mockup e as telas** | Fui componente a componente pela primeira vez: validade sem barra lateral, par rótulo/valor empilhado onde o site mostra linha, seletor em acento sólido onde o site mostra papel branco, e o alerta dizendo "vencem em breve" onde o site promete "vencem em 48 horas" | Afirmação de conformidade sem verificação que falhe é achismo. Virou `conferir-telas.py`, e a regra virou seção própria neste arquivo. |
| 17 | `LICENSE.txt` dentro de `res/font/` | O empacotador do Android só aceita `.ttf`, `.otf`, `.ttc` e `.xml` ali, e recusa a pasta inteira com uma mensagem que fala de "resource merger" | Pasta de recurso com regra própria não avisa antes. A licença foi para `docs/`, e o conferidor de design passou a cobrar a extensão. |
| 17 | `Expecting ')'` no apontamento | Uma substituição em massa terminava com `Text(` e o trecho seguinte já começava com `Text(` — sobrou uma chamada aberta | Segunda vez que uma edição desbalanceada escapa: a primeira peguei à mão, esta chegou ao CI. Contar delimitadores é barato e pega a classe toda — entrou nos dois conferidores. |
| 17 | `Variable 'local' must be initialized` | Declarei a propriedade do filtro **depois** de `estado`, que a lê no inicializador; em Kotlin a ordem de declaração vale dentro da classe | Fica na tabela e **não** vira ferramenta: escrevi a varredura, ela devolveu 25 casos e todos eram falso positivo — confundia propriedade de classe com `val` local dentro de composable. Conferidor que grita à toa é desligado na primeira semana, e essa regra vale também quando quem escreve está com pressa. |
| 18 | **A prévia da etiqueta travaria o único botão capaz de destravá-la** | O pacote de desenho mandava a prévia usar `ConferenciaDeEtiqueta.faltas`, que cobra «Lote não gerado». Mas o lote — e o destino do QR, que sai do id dele — só nascem quando a pessoa confirma **nessa mesma tela**: o botão ficaria desligado para sempre | Regra de conferência tem momento. `faltasAntesDoLote` separa o que a pessoa pode preencher agora do que o próprio gesto vai criar, e `faltas` continua barrando a impressão de verdade, já com o lote na mão. Dois testes novos em cada plataforma. |
| 18 | **`conferir-etiqueta.py` teria passado sem olhar para a frase mais longa** | O padrão original exigia o literal na mesma linha do `=`. `BLOQUEIO` quebra a linha, e a frase sumia do espelho **em silêncio** — verde por não ter olhado | Verificador que não acha nada precisa gritar, não passar. O padrão ganhou `\s*` e o conferidor passou a falhar quando nenhuma constante é lida. Provado apagando os literais e vendo o vermelho. |
| 18 | **A conferência nova de fonte nasceu vazia** | Escrevi a varredura de `Font.custom("…")` em `conferir-design.py`, e o desenho da etiqueta usa a forma abreviada `.font(.custom("…"))`. Zero nomes casados, verde imediato | Terceira aparição da mesma classe (rodadas 13 e 17): **verificação que nunca falha não vale nada**. Virou rotina — cada conferidor deste commit foi provado reintroduzindo o erro real antes de ser aceito. |
| 18 | `Unresolved reference 'NormasDaEtiqueta'` no teste do núcleo | Acrescentei o objeto em `Etiqueta.kt` e usei no teste sem levar o import | Quarta vez que import faltando derruba a compilação (rodadas 2, 11, 14). Escrevi aqui, no calor da hora, que `conferir-kotlin.py` varria só `android/` — **estava errado**: `FONTES` sempre incluiu `core/src`, testes inclusive. Não faltava cobertura de arquivo, faltava regra: ele conhecia uma lista fixa de símbolos do androidx e nada do que o próprio repositório declara. Corrigido na rodada 19. |
| 18 | **`Box` sem import derrubou o Android no fluxo** | Uma limpeza de imports tirou `Box` junto com `clickable` — este tinha mesmo deixado de ser usado, aquele continuava desenhando o corpo do `NavHost` uma linha abaixo | Quinta vez da mesma classe, e a primeira em que a verificação existente estava do lado certo do arquivo e mesmo assim não viu: ela olhava para `Modifier.x(` e nunca para o composable em si. **Regra do repositório aplicada:** `conferir-kotlin.py` passou a cobrar o import dos dez composables de topo do androidx. Verde nos 105 arquivos, vermelho ao tirar `Box`, `LazyColumn` ou `Icon`. |
| 18 | O log do fluxo não pôde ser lido de dentro da sessão | Os registros do GitHub Actions ficam num host de blob que a política de saída do ambiente não libera | Achado sem ferramenta, porque não é defeito do produto: quem for depurar um vermelho daqui lê o log pelo navegador, ou reproduz com o SDK instalado. Neste caso o defeito foi encontrado conferindo, um a um, os quatro imports que o ramo removeu — varredura que agora é rotina antes de empurrar. |
| 19 | Uma linha errada **nesta tabela**, escrita na rodada anterior | Diagnostiquei de memória que o conferidor não varria `core/`, em vez de abrir o arquivo e ler `FONTES` | Diário é registro, e registro errado ensina errado: a linha 18 acima foi corrigida no lugar. **Causa raiz apurada sem ler o código é palpite com cara de conclusão** — e esta tabela é lida por quem chega depois. |
| 19 | A fila de ações repetia o prazo e escondia onde procurar | «Descartar molho bechamel · vencido há 1 dia» dizia duas vezes que venceu e nenhuma em que câmara está. O mockup refinado já mostrava o certo: o número na direita em mono, e a linha usada para o lote e o local | O número que decide virou campo do núcleo (`AcaoPendente.prazo`), e não formatação de tela: `−1d`, `−17,1 °C`, `21d`. Nulo quando não existe — medir no turno da manhã é o turno inteiro, e inventar um prazo ali seria precisão falsa. |
| 19 | O núcleo Kotlin não sabia formatar temperatura, o Swift sabia | `FormatoBr.temperatura` mora no `SaniflowKit` desde sempre; no Kotlin a mesma formatação estava dentro do aplicativo, em `telas/Comum.kt` | Assimetria que nenhum conferidor pegava, porque os dois lados estavam certos — só não no mesmo lugar. Com a leitura do desvio indo para o núcleo, `formatarTemperatura` foi junto. |
| 19 | A primeira versão da regra de símbolo do repositório acusou 20 arquivos limpos | Três defeitos meus: o índice tomava o receptor da extensão pelo nome declarado (`fun String.paraDominio` virava uma declaração de `String`), os genéricos cortavam o receptor no `<` (`fun Map<A, B>.serializar`), e a varredura de uso lia dentro de literal de texto — «Lote impresso» virava uso do tipo `Lote` | Verde nos 105 arquivos **antes** de aceitar a regra, e não depois: a versão que gritava teria sido desligada na primeira semana. Provada nos três erros reais — o `NormasDaEtiqueta` desta rodada, o `CampoDeTextoSimples` da 11 e o `TextosDaEtiqueta` da prévia. |
| 18 | `Column(horizontalArrangement = …)` no pacote da barra de abas | O código entregue pelo pacote de desenho não passou por compilador nenhum — `Column` tem `verticalArrangement`; quem tem `horizontalArrangement` é `Row` | Código de pacote de design é ponto de partida, não verdade compilada. Foi lido linha a linha contra a API real antes de entrar, e mais três chamadas estavam trocadas: `descricaoEtiqueta()` era propriedade, `fillMaxWidth` dentro de `Row` cabia `weight`, e o cálculo do dpi multiplicava `Int` por `Double` no Swift. |
| 18 | `conferir-telas.py` acusou Início nas duas plataformas | A densidade trocou os quatro `CartaoDeMetrica` por `FaixaDeContadores`, e o site continuava desenhando o `.sc-g` que o cliente assinou | **O verificador estava certo, e o conserto não era ele.** O site é contrato: as figuras de Início e Validades foram redesenhadas antes de a tela ser anunciada, e `.sc-cnt`/`.sc-rul` entraram no `styles.css` e no mapa de componentes. |

### O que já estava certo

Nem tudo precisou de conserto, e o que passou de primeira também ensina:

- **O núcleo em Kotlin compilou e passou nos 125 testes desde a primeira execução.** Ter posto
  a regra de negócio em um módulo Kotlin/JVM puro, sem Android, foi o que permitiu testá-la
  no ambiente onde ela foi escrita.
- **O `SaniflowKit` passou de primeira**, com os mesmos casos do Kotlin — incluindo os números
  da ficha do purê que o site mostra. O espelhamento resistiu ao compilador.
- **O roteiro da RDC 216 é gerado a partir do Kotlin**, e não redigitado. Os 48 itens, os 12
  blocos e as 20 gravidades altas bateram sem uma divergência.
- **`set -o pipefail` nas etapas de Xcode.** Sem ele, o código de saída do cano seria o do
  formatador de saída, e compilação quebrada passaria como verde. Foi escrito antes da
  primeira execução, e é a razão de as falhas do iOS terem aparecido em vez de passarem batido.

### As lições que viraram ferramenta

A rodada 11 ensinou algo sobre o próprio diário: uma lição escrita aqui não
impediu a repetição do mesmo erro, nove commits depois. Diário serve para quem lê
antes de começar; não serve para pegar quem repete no meio de mil linhas. As
lições que já se repetiram, ou que custam uma rodada inteira para descobrir,
viram verificação executável — e rodam em segundos, antes de as quatro máquinas
subirem.

| Ferramenta | O que impede | De qual erro nasceu |
|---|---|---|
| `ferramentas/conferir-espelho.py` | Frase voltada à pessoa divergindo entre Kotlin e Swift | O risco central do projeto: os testes cobriam as fórmulas, o texto passava sem rede |
| `ferramentas/conferir-kotlin.py` | Import repetido, dois imports de mesmo nome final, `encodeToString` sem o import da extensão, operador de fluxo antes de `collectAsState`, modificador do Compose sem o import, composable de topo do androidx sem o import, **símbolo declarado neste repositório usado sem import**, e delimitador desbalanceado | Rodadas 2, 11, 12, 14, 17, 18 e 19 |
| `ferramentas/conferir-promessas.py` | Módulo, tela ou comportamento anunciado no site comercial sem um artefato real que responda por ele, em qualquer das duas plataformas | Rodada 13: dez promessas sem dono, entre elas duas telas inteiras |
| `ferramentas/conferir-layout.py` | Texto dentro de caixa de largura fixa e coluna numérica sem limite de linha — as duas formas de estourar que já apareceram neste código | Rodada 13: a tabela nutricional tinha colunas de 60pt fixos, que o Dynamic Type acessível estoura |
| `ferramentas/conferir-swift.py` | O mesmo membro declarado duas vezes no mesmo tipo, através de arquivos diferentes; e delimitador desbalanceado | Rodadas 15 e 17 |
| `ferramentas/conferir-design.py` | Cor, raio ou família tipográfica do `:root` de `site/styles.css` divergindo do `Tema.kt` ou do `Tema.swift`; fonte no pacote do iOS sem registro em `UIAppFonts`; e nome PostScript escrito à mão em `custom("…")` sem arquivo correspondente em `ios/Fontes/` | Rodadas 16 e 18: os dois aplicativos rodavam com a fonte do sistema no lugar da do site, e o desenho da etiqueta pede a fonte pelo nome |
| `ferramentas/conferir-telas.py` | Tela do mockup montada com peça diferente da que o site desenha, e superfície de notificação sem a frase prometida | Rodada 17: 24 divergências, entre elas a validade sem barra lateral e o alerta dizendo "vencem em breve" onde o site diz "vencem em 48 horas" |
| `ferramentas/conferir-etiqueta.py` | Rótulo obrigatório que sumiu do desenho da etiqueta em uma das plataformas, tela de prévia que decide sem o núcleo, e frase da etiqueta divergindo entre Kotlin e Swift | Rodada 18: a etiqueta é composta rótulo por rótulo em dois arquivos, e nada impediria mexer num lado e esquecer o outro |

Regra ao escrever uma dessas: **um verificador que grita à toa é desligado na
primeira semana, e aí não verifica mais nada.** A primeira versão do
`conferir-kotlin.py` acusava `Base64.encodeToString` do Android, que é outro
método — distinguir pelo receptor e pela contagem de argumentos não foi
preciosismo, foi o que o mantém ligado. E cada verificação foi provada com o erro
real reintroduzido antes de ser aceita: verificador que nunca falha não vale
nada.

### Padrões que valem para a próxima execução

1. **Compilar cedo vale mais que escrever bonito.** Onze telas caíram por um import inexistente;
   uma única execução no início teria custado seis minutos e economizado três rodadas.
2. **Erro de ambiente e erro de código se parecem no log e não são a mesma coisa.** App Group
   ausente e migração quebrada dão o mesmo sintoma; tratá-los igual esconde perda de dado.
3. **O lint do Android é um revisor, não um chato.** Dos quatro achados, dois eram defeitos de
   comportamento em produção.
4. **Fazer o log responder rápido é investimento, não desvio.** Trocar "primeira falha" por
   "só os erros" cortou o ciclo de descoberta pela metade.
5. **Versão de biblioteca tem piso e teto.** O teto vem do AGP e do compileSdk; a versão mais
   nova costuma estar acima dele.
6. **Toda decisão que restringe o produto vira pendência declarada**, nunca escolha silenciosa
   dentro do código — como o piso iOS 17 e os índices do SwiftData.
7. **Lição repetida vira verificação.** A primeira vez é aprendizado e vai para a tabela; a
   segunda é sinal de que a tabela não bastava para esse erro.
8. **Regra escrita que atrapalha o uso real merece ser revista, não burlada.** O cadastro de
   produto contrariava uma regra deste repositório; o motivo dela foi preservado por outro
   meio — perfil que edita, trilha com autoria — e o comentário que a declarava foi
   reescrito para não mentir.
9. **O material comercial é especificação, e precisa ser conferido como tal.** "O aplicativo
   está pronto" significava, na rodada 13, que dez das 46 promessas do site não tinham quem
   as cumprisse — inclusive dois dos nove módulos anunciados, sem uma única tela. Quem assina
   o contrato leu o site, não o repositório.
10. **Cumprir a promessa é escrever a regra, não a tela.** Cada lacuna fechada começou por uma
    regra no núcleo, com teste dos dois lados: bloqueio de lote vencido, situação de
    documento, recorrência contratual, folha de produção, comparativo entre visitas. A tela
    veio depois, e ficou curta porque a regra já estava resolvida.
11. **Estourar o texto é perder dado, não estragar o desenho.** Numa tela de conformidade, o
    nome cortado é o produto que ninguém identifica e o número quebrado é a linha que
    desalinha da vizinha. Caixa de largura fixa em volta de texto e coluna numérica sem
    limite de linha são as duas formas concretas de isso acontecer, e agora falham no fluxo.
12. **Espelho com fixture diferente não é espelho.** Um teste Swift que verifica a mesma
    regra com outra data, outro produto ou outra janela não prova que os dois lados
    concordam — prova duas coisas diferentes, e o erro fica na expectativa em vez de ficar
    na regra. Quando o caso é o mesmo, os números escritos no teste têm de ser os mesmos.
13. **O que é gratuito numa linguagem precisa ser declarado na outra.** `entries` vem de
    graça em todo `enum class` do Kotlin; `allCases` no Swift exige `CaseIterable` escrito.
    O espelho de frases não pega esse tipo de assimetria, e o compilador só pega no fim.
14. **Tipo dividido em vários arquivos esconde o que já existe.** O repositório do iOS mora
    em várias `extension Repositorio`, o que mantém os arquivos legíveis e cria um risco que
    o Kotlin não tem. Procurar antes de acrescentar agora é verificação, não disciplina.
15. **O conserto de uma duplicata raramente é apagar uma delas.** As duas versões de
    `profissionais()` faziam coisas diferentes — uma filtrava quem está ativo, a outra
    precisava de quem saiu, porque o relatório antigo continua assinado por essa pessoa.
    Nomear cada uma pelo que faz preservou as duas intenções.
16. **A fonte da verdade do desenho é o material que o cliente viu, não o arquivo de tema
    que eu escrevi.** `site/styles.css` é a especificação; `Tema.kt` e `Tema.swift` são
    cópias dela e precisam ser conferidas como tal. Eu tinha invertido isso sem perceber, e
    nenhuma das cinco verificações anteriores podia notar — todas comparavam o código com o
    código.
17. **Fonte que não carrega falha em silêncio.** `Font.custom` com um nome PostScript errado,
    ou um arquivo fora do `UIAppFonts`, não dá erro: cai na fonte do sistema. Compila, roda,
    e fica errado. É o pior modo de falha que existe, e por isso o registro é conferido
    bloco a bloco — o aplicativo e a extensão de widget têm listas separadas.
18. **Regra de conferência tem momento.** `ConferenciaDeEtiqueta.faltas` está certa na hora
    de imprimir e errada na hora de conferir: na prévia, o código do lote e o destino do QR
    ainda não existem, porque nascem do gesto que aquela tela dispara. Aplicada sem esse
    recorte, ela desligaria para sempre o único botão capaz de criá-los. Antes de reusar uma
    regra numa tela nova, perguntar **quando** ela é verdadeira, e não só se é.
19. **Código que chega de fora não passou por compilador nenhum.** O pacote de desenho vinha
    escrito contra os arquivos do repositório, e ainda assim tinha `horizontalArrangement`
    num `Column`, propriedade chamada como função, `fillMaxWidth` onde cabia `weight` e `Int`
    multiplicado por `Double` no Swift. Vale para pacote de handoff, resposta de assistente e
    trecho copiado de documentação: é ponto de partida, e cada chamada é lida contra a API
    real antes de entrar.
20. **Verificação que não acha nada precisa gritar, não passar.** A primeira versão do
    `conferir-etiqueta.py` exigia o literal na mesma linha do `=`, e a frase mais longa
    quebrava a linha: sumia do espelho em silêncio. A primeira varredura de fonte procurava
    `Font.custom(` e o arquivo usa `.font(.custom(`: zero nomes casados, verde imediato.
    Nos dois casos o conferidor ficava verde por não ter olhado. Todo conferidor novo agora
    falha quando o conjunto que ele deveria examinar vem vazio.
21. **Limpar import é edição de código, não faxina.** Tirar um import porque o símbolo
    "parece" ter saído é a quinta causa repetida deste diário. Antes de empurrar, cada
    import removido no ramo é conferido contra o corpo do arquivo — na rodada 18 eram
    quatro, três legítimos e um que ainda desenhava o corpo do `NavHost`.
22. **Causa raiz apurada de memória é palpite com cara de conclusão.** Na rodada 18 escrevi
    nesta tabela que o conferidor não varria o núcleo; bastava abrir o arquivo e ler
    `FONTES` para ver que varria desde sempre. O defeito era outro, e a lição registrada
    teria mandado a próxima pessoa para o lado errado. Antes de escrever a causa, abrir o
    arquivo.
23. **Quando o verificador acusa uma mudança aprovada, o conserto não é o verificador.** A
    densidade trocou os quatro cartões por uma faixa, e `conferir-telas.py` ficou vermelho
    porque o site ainda desenhava os cartões que o cliente assinou. Afrouxar o mapa teria
    sido apagar a única coisa que notou a divergência: as figuras do site foram redesenhadas
    antes de a tela ser anunciada. **O site é contrato — a figura entra primeiro.**
24. **Curinga largo demais faz o conferidor concordar com a divergência.** O `conferir-espelho.py`
    trocava `$dias.` inteiro por curinga, ponto final incluído, porque a expressão aceitava
    ponto dentro do nome — coisa que o Kotlin não faz: a forma simples para no primeiro
    caractere que não é de identificador. O efeito é que a frase terminada em ponto de um
    lado batia com a frase sem ponto do outro, e os quatro pares já conferidos conviviam com
    esse ponto cego desde a primeira versão. Normalizar é apagar diferença de propósito, e é
    por isso que cada caractere admitido no curinga precisa ser um que a linguagem realmente
    consome. Irmão do padrão 20: lá o conferidor ficava verde por não ter olhado, aqui por
    ter olhado com a lente errada.
25. **Renomear um valor de enumeração é migração de dado, não busca e substituição.** Os
    perfis viraram dois, e `RESPONSAVEL_TECNICA` continuava gravado no DataStore, no Room, no
    UserDefaults e no SwiftData de quem já usava o produto. `Perfil.valueOf` lançaria exceção
    na primeira leitura depois da atualização, e `init(rawValue:)` devolveria `nil` em
    silêncio — duas falhas diferentes para o mesmo dado, nos dois aparelhos. A conversão
    virou uma função só, `Perfil.de`, que entende os nomes antigos e cai em somente leitura
    quando não reconhece. De quebra fechou um espelho torto que estava lá desde o começo: o
    Kotlin comparava por `name` (`EQUIPE_COZINHA`) e o Swift por `rawValue` (`equipeCozinha`),
    então a mesma resposta do servidor já virava acesso diferente conforme o aparelho.
26. **Documento de arquitetura envelhece calado.** `docs/arquitetura-e-custos.html` recomenda
    Expo, PowerSync e Supabase, e é anterior ao código: o que foi construído é nativo nos
    dois lados, com fila de saída e trilha escritas à mão. A recomendação caiu junto com a
    premissa, e ninguém tinha notado porque documento não é compilado nem testado. Decisão
    técnica escrita antes do código precisa de data e de uma releitura quando o código
    contraria a premissa dela — a de agora está em `servidor/README.md`, com o que
    permanece do documento antigo e o que caiu.
27. **Esquema que nunca rodou é desenho, não banco, e política que ninguém tentou violar é
    comentário.** As cinco migrações do servidor aplicam num Postgres 16 de verdade no
    fluxo, e as 34 garantias são conferidas tentando quebrá-las: escrever na conta do
    vizinho, alterar a trilha, abrir unidade com o perfil errado, reservar faixa de lote
    sobreposta. A primeira versão da conferência usou `SET LOCAL ROLE` fora de transação —
    o comando avisa e **não troca de papel**, então tudo rodou como superusuário, que
    ignora RLS: quatro políticas apareceram como violadas e outras três "passaram" sem
    nunca terem sido postas à prova. Aparato de teste também precisa de teste, e o teste
    dele é ver o vermelho aparecer quando a garantia é removida de propósito.

---

## Documentação

| Arquivo | Conteúdo |
|---|---|
| `docs/regras-de-dominio.md` | Contrato de regra entre Kotlin e Swift, com as fórmulas e os casos de teste |
| **Diário de verificação** (nesta página) | O que quebrou em cada rodada de integração, a causa e a lição — atualizado a cada rodada vermelha |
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
