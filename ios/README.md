# Saniflow · iOS

Aplicativo nativo em Swift com SwiftUI. Não usa Expo, React Native nem camada
intermediária: as telas são SwiftUI, o banco é SwiftData, a impressora é falada
por CoreBluetooth e os processos longos aparecem na Dynamic Island via ActivityKit.

## Requisitos

| Item | Versão |
|---|---|
| Xcode | 16 ou superior |
| iOS | 17.0 |
| XcodeGen | `brew install xcodegen` |
| Conta Apple Developer | necessária para Live Activity em aparelho real |

## Construir

O `.xcodeproj` não é versionado: é um arquivo gerado, enorme, e a origem mais
comum de conflito de merge inútil em projeto iOS com mais de uma pessoa. A fonte
da verdade é o `project.yml`.

```bash
cd ios
xcodegen generate
open Saniflow.xcodeproj
```

Pela linha de comando:

```bash
xcodebuild -scheme Saniflow -destination 'platform=iOS Simulator,name=iPhone 16' build
xcodebuild -scheme Saniflow -destination 'platform=iOS Simulator,name=iPhone 16' test
```

Os testes do domínio rodam sem simulador e sem Xcode, direto pelo Swift Package
Manager — é o caminho usado na integração contínua:

```bash
cd ios/SaniflowKit && swift test
```

## Estrutura

```
ios/
├─ project.yml               Definição do projeto (XcodeGen)
├─ SaniflowKit/              Domínio em Swift puro, sem UIKit e sem SwiftUI
│  └─ Sources/SaniflowKit/
│     ├─ Modelo/             Tipos de base e registros
│     ├─ Validade/           Regra de validade, semáforo e alerta escalonado
│     ├─ Lote/               Código sequencial e faixa por aparelho
│     ├─ Checklist/          Score e roteiro da RDC 216
│     ├─ Temperatura/        Curva de resfriamento e rotina por turno
│     ├─ Ficha/              Ficha técnica, custo e composição
│     ├─ Rotulagem/          Tabela nutricional, lupa e alergênicos
│     ├─ Etiqueta/           Layout e os quatro dialetos de impressora
│     ├─ Sync/               Fila de saída, trilha e resolução de conflito
│     ├─ Relatorio/          Resumo da unidade, relatório e dossiê
│     └─ AoVivo/             Atributos das Live Activities
├─ Saniflow/                 Alvo do aplicativo
│  ├─ Design/                Tokens e componentes compartilhados
│  ├─ Dados/                 SwiftData, repositório, sessão, sincronização
│  ├─ Impressao/             CoreBluetooth, rede e fila
│  ├─ Captura/               Foto com carimbo e QR
│  ├─ Pdf/                   Relatório gerado no aparelho
│  ├─ AoVivo/                Publicação das Live Activities
│  └─ Telas/                 As doze telas do produto
└─ SaniflowWidgets/          Live Activities e widgets da tela de início
```

## As doze telas

| Tela | Arquivo | O que faz |
|---|---|---|
| Início | `TelaInicio.swift` | Resumo da unidade e fila de ações |
| Nova etiqueta | `TelaNovaEtiqueta.swift` | Validade calculada pela regra do produto |
| Fila de impressão | `TelaImpressaoEImpressoras.swift` | Lote de produção acompanhado ao vivo |
| Validades | `TelaValidades.swift` | Semáforo por câmara, prateleira e lote |
| Rastreio | `TelaValidades.swift` | Histórico completo na leitura do QR |
| Visitas | `TelaVisitas.swift` | Abertura e histórico de vistorias |
| Checklist | `TelaVisitas.swift` | Roteiro preenchido offline, item a item |
| Item do roteiro | `TelaItemDoRoteiro.swift` | Conforme, não conforme ou N/A com evidência |
| Apontamento | `TelaItemDoRoteiro.swift` | Foto com data, hora e coordenada gravadas |
| Temperaturas | `TelaTemperaturas.swift` | Rotina por turno com faixa por equipamento |
| Resfriamento | `TelaTemperaturas.swift` | Curva com cronômetro e projeção de estouro |
| Encerramento | `TelaEncerramento.swift` | Assinatura com PencilKit e PDF enviado ao cliente |
| Agenda | `TelaAgendaEFichas.swift` | Roteiro do dia por profissional e por unidade |
| Ficha técnica | `TelaFichaTecnica.swift` | Rendimento, custo por porção e rótulo |

## Live Activity e Dynamic Island

Três processos longos ficam visíveis fora do aplicativo, exatamente os que o site
promete: resfriamento, impressão em lote e sincronização de visita.

Os três estados da ilha são desenhados separadamente porque cada um tem um espaço
muito diferente — o mínimo cabe um ícone, o compacto cabe um número, o expandido
cabe o processo inteiro. O contador de tempo usa `Text(timerInterval:)`, então o
sistema conta sozinho e o aplicativo não precisa publicar uma atualização por
minuto só para o relógio andar.

Widgets da tela de início: **Vencem hoje** e **Próxima visita**, ambos lendo um
resumo pequeno publicado no grupo compartilhado. A extensão não abre o banco:
ler SwiftData de dentro dela custa tempo de inicialização que o sistema não
concede.

## Impressão térmica

No iPhone, acessório de terceiro só é alcançável por **Bluetooth LE** sem
participação no programa MFi — o perfil serial clássico exige hardware licenciado
pela Apple. Impressora sem LE é usada por **Wi-Fi**, na porta 9100. O catálogo em
`SaniflowKit/Etiqueta/Dialetos.swift` declara o transporte real de cada modelo no
iOS, e não o do Android: prometer pareamento que o sistema não permite seria
vender uma função que trava na cozinha do cliente.

O layout da etiqueta é semântico e cada dialeto o traduz: ZPL, ESC/POS, CPCL e
EPL2.

## Offline

O aparelho grava primeiro no SwiftData e sincroniza depois. Consequências
assumidas no projeto:

- **Sem migração destrutiva.** Apagar o banco significaria perder registro de
  campo que ainda não subiu.
- **Visita travada por profissional.** Quem abre é dono até encerrar; mesclar
  respostas de vistoria automaticamente seria inventar um "conforme" que ninguém
  marcou.
- **Faixa de sequencial reservada por aparelho.** Dois iPhones da mesma cozinha
  consomem faixas distintas aprovadas por `POST /v1/lotes/faixa`. A reserva inicial
  exige conexão; os códigos restantes podem ser usados sem sinal naquele dia.
  Ao esgotar a faixa, conecte-se para reservar outra. O limite é 999 códigos por
  unidade e dia. Faixas antigas sem aprovação são preservadas, mas não autorizam
  novos códigos. Lotes já impressos continuam disponíveis para revisão.
- **Trilha sem exclusão.** Não existe caminho no aplicativo que apague evento de
  auditoria. Correção entra como versão nova.

## Paridade com o Android

`SaniflowKit` espelha `core/` (Kotlin) regra por regra, e os testes dos dois lados
verificam os mesmos casos — inclusive os números da ficha do purê que o site
mostra. O contrato está em `docs/regras-de-dominio.md`.

O roteiro da RDC 216 é **gerado** a partir do arquivo Kotlin, e não redigitado:
48 itens em 12 blocos, com o mesmo texto e a mesma gravidade nos dois aplicativos.
Divergir aqui faria a mesma unidade receber scores diferentes conforme o aparelho
da profissional.

## Publicação

Compilação e envio por GitHub Actions com runner macOS. A conta de organização da
Apple exige número D-U-N-S, que leva de uma a duas semanas para sair — ver a seção
de custos do documento de arquitetura.

Antes de enviar à revisão, ver a lista de pendências no `README.md` da raiz: a
autenticação de produção e a validação das normas citadas por profissional
habilitado precisam existir antes de qualquer envio.
