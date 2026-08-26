# Saniflow · Android

Aplicativo nativo em Kotlin com Jetpack Compose. Não usa Expo, React Native nem
camada intermediária: as telas são Compose, o banco é Room, o trabalho de fundo é
WorkManager e a impressora é falada por socket Bluetooth direto.

## Requisitos

| Item | Versão |
|---|---|
| JDK | 17 ou superior |
| Android SDK | compileSdk 36 |
| Gradle | wrapper incluído no projeto |
| minSdk | 26 |

O piso em API 26 é deliberado: abaixo dele não há `java.time` nativo nem o
suporte a Bluetooth que a impressão térmica exige sem contorno.

## Construir

```bash
cd android
./gradlew assembleDebug          # APK de depuração
./gradlew testDebugUnitTest      # testes locais
./gradlew connectedDebugAndroidTest   # testes instrumentados, com aparelho ou emulador
./gradlew lint                   # verificação estática do Android
```

O módulo de domínio vive fora desta pasta, em `../core`, e entra como build
composta declarada em `settings.gradle.kts`. Rodar os testes do domínio:

```bash
cd ../core && ./gradlew test
```

## Estrutura

```
app/src/main/kotlin/br/com/saniflow/
├─ SaniflowApp.kt          Montagem do grafo de dependências
├─ MainActivity.kt         Atividade única; converte QR e notificação em rota
├─ design/                 Tokens, tipografia e componentes compartilhados
├─ dados/
│  ├─ local/               Room: entidades, DAOs, conversores e mapeamentos
│  ├─ rede/                Cliente do servidor de sincronização
│  ├─ repositorio/         Regras de escrita, sempre com trilha e fila de saída
│  ├─ Sessao.kt            Perfil, unidade atual e última sincronização
│  └─ Semente.kt           Dados de demonstração
├─ impressao/              Canal Bluetooth e Wi-Fi, fila e serviço em primeiro plano
├─ notificacao/            Live Updates, alerta escalonado e cronômetro de resfriamento
├─ captura/                Foto com carimbo de data, hora e coordenada; QR
├─ pdf/                    Relatório de visita gerado no aparelho
├─ sync/                   WorkManager de envio
├─ navegacao/              Rotas e barra de abas
└─ telas/                  As doze telas do produto
```

## As doze telas

| Tela | Arquivo | O que faz |
|---|---|---|
| Início | `TelaInicio.kt` | Resumo da unidade e fila de ações |
| Nova etiqueta | `TelaNovaEtiqueta.kt` | Validade calculada pela regra do produto |
| Fila de impressão | `TelaFilaDeImpressao.kt` | Lote de produção acompanhado ao vivo |
| Validades | `TelaValidades.kt` | Semáforo por câmara, prateleira e lote |
| Rastreio | `TelaRastreio.kt` | Histórico completo na leitura do QR |
| Visitas | `TelaVisitas.kt` | Abertura e histórico de vistorias |
| Checklist | `TelaChecklist.kt` | Roteiro preenchido offline, item a item |
| Item do roteiro | `TelaItemDoRoteiro.kt` | Conforme, não conforme ou N/A com evidência |
| Apontamento | `TelaApontamento.kt` | Foto com data, hora e coordenada gravadas |
| Temperaturas | `TelaTemperaturas.kt` | Rotina por turno com faixa por equipamento |
| Resfriamento | `TelaResfriamento.kt` | Curva com cronômetro e projeção de estouro |
| Encerramento | `TelaEncerramento.kt` | Assinatura na tela e PDF enviado ao cliente |
| Agenda | `TelaAgenda.kt` | Roteiro do dia por profissional e por unidade |
| Ficha técnica | `TelaFichaTecnica.kt` | Rendimento, custo por porção e rótulo |

## Impressão térmica

Não existe biblioteca única que fale com todas as impressoras. A camada em
`../core/.../etiqueta/` recebe um layout semântico e traduz para o dialeto do
modelo pareado:

| Dialeto | Modelos | Observação |
|---|---|---|
| ZPL II | Zebra ZD220 e compatíveis | Aceita UTF-8 com `^CI28` |
| ESC/POS | Elgin, Brother e a maior parte do mercado | Linha a linha, página de código CP850 |
| CPCL | Zebra ZQ220 e portáteis | Posiciona por ponto, sem UTF-8 |
| EPL2 | Argox OS-214 e Zebra antigas | Fontes fixas, texto transliterado |

Modelo não reconhecido cai em ESC/POS e fica marcado como não homologado. A lista
de homologados só cresce com a impressora física em mãos.

## Live Updates

No Android 16 a fila de impressão e a curva de resfriamento usam
`Notification.ProgressStyle` com `setRequestPromotedOngoing`, o que coloca o
progresso na tela de bloqueio. Nas versões anteriores há queda para notificação
contínua com barra comum: perde o destaque, mantém a informação.

## Offline

O aparelho grava primeiro no banco local e sincroniza depois. Consequências
assumidas no projeto:

- **Nada de `fallbackToDestructiveMigration`.** Apagar o banco significaria perder
  registro de campo que ainda não subiu.
- **Nenhum backup em nuvem do aparelho.** `regras_de_extracao.xml` exclui banco,
  arquivos e preferências: o dado do cliente tem residência definida em contrato.
- **Visita travada por profissional.** Quem abre é dono até encerrar. Duas pessoas
  preenchendo a mesma vistoria sem sinal não têm mesclagem automática, porque
  mesclar vistoria é inventar resposta.
- **Etiqueta com faixa de sequencial reservada.** Cada aparelho consome a sua
  faixa do dia, então dois celulares da mesma cozinha não geram o mesmo lote.

## Publicação

Compilação e envio por GitHub Actions, com runner Linux. A conta do Google Play
Console é paga uma única vez. O `applicationId` de produção é `br.com.saniflow`; a
variante de depuração usa o sufixo `.debug` para conviver no mesmo aparelho.

Antes de publicar, ver a lista de pendências no `README.md` da raiz: a
autenticação de produção e a validação das normas citadas por profissional
habilitado precisam existir antes de qualquer envio às lojas.
