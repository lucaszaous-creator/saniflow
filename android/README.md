# Saniflow · Android

Aplicativo nativo em Kotlin com Jetpack Compose. Não usa Expo, React Native nem
camada intermediária: as telas são Compose, o banco é Room, o trabalho de fundo é
WorkManager. A produção registra lotes sem impressão de etiquetas.

## Requisitos

| Item | Versão |
|---|---|
| JDK | 17 |
| Android SDK | compileSdk 36 |
| Gradle | wrapper incluído no projeto |
| minSdk | 26 |

Use um JDK 17 no `JAVA_HOME`. O Android SDK precisa estar instalado e apontado
por `ANDROID_HOME` ou `android/local.properties`.

O piso em API 26 mantém suporte nativo a `java.time`.

## Testar em localhost

O APK debug usa `http://10.0.2.2:8080` para API e `http://10.0.2.2:4173` para o portal.
`10.0.2.2` aponta para o computador anfitrião no emulador Android. Para um aparelho USB:

```powershell
adb reverse tcp:8080 tcp:8080
adb reverse tcp:4173 tcp:4173
./gradlew.bat assembleDebug -Psaniflow.apiBase=http://localhost:8080 -Psaniflow.portalBase=http://localhost:4173
```

No Windows, escolha o JDK compatível antes de construir (o Java global pode ser diferente):

```powershell
$env:JAVA_HOME = 'C:/Program Files/Java/jdk-17'
$env:ANDROID_HOME = "$env:LOCALAPPDATA/Android/Sdk"
./gradlew.bat assembleDebug testDebugUnitTest lintDebug
```

A conta da fixture local é `teste@example.invalid` / `LocalTeste123!`.
Ela usa a API local com Auth/RPC simulados e serve exclusivamente para validação.
O botão Demonstração permanece separado e nunca envia dados.
APK: `app/build/outputs/apk/debug/app-debug.apk`.

## Construir

Em Fichas técnicas, perfis técnicos podem cadastrar preparações e abrir **Criar nova versão**
no detalhe de uma ficha. A revisão recebe outro identificador e mantém a versão anterior.
No modo de preparo, o prefixo `[CRÍTICO]` marca etapas críticas e é preservado ao revisar.
A gravação da ficha, da trilha e da fila offline ocorre em uma transação Room.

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
├─ notificacao/            Live Updates, alerta escalonado e cronômetro de resfriamento
├─ captura/                Foto com carimbo de data, hora e coordenada; QR
├─ pdf/                    Relatório de visita gerado no aparelho
├─ sync/                   WorkManager de envio
├─ navegacao/              Rotas e barra de abas
└─ telas/                  As doze telas do produto
```

## Telas do aplicativo

| Tela | Arquivo | O que faz |
|---|---|---|
| Início | `TelaInicio.kt` | Resumo da unidade e fila de ações |
| Produção | `TelaNovoLote.kt` | Registro de lote, quantidade e validade, com rastreio e fila offline |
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
| Ações corretivas | `TelaPlanoDeAcao.kt` | Plano, responsável, prazo, execução e verificação técnica de eficácia |
| Minha conta | `TelaMinhaConta.kt` | Identidade, unidade ativa e saída sem apagar dados locais |

## Produção sem impressão

A aba **Produção** registra um lote com produto, conservação, quantidade, unidade de medida,
validade e autoria. O lote entra no banco Room e na fila de sincronização sem impressora,
pareamento ou trabalho de impressão. Links antigos de impressão retornam ao Início.
A implementação de impressão e suas permissões Bluetooth foram retiradas; tabelas e
registros históricos permanecem preservados, sem mudança de versão ou migração destrutiva.

## Live Updates

No Android 16 a curva de resfriamento usa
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
- **Lote com faixa de sequencial reservada.** Cada aparelho consome a sua
  faixa aprovada por `POST /v1/lotes/faixa`, então dois celulares da mesma cozinha
  não geram o mesmo código. A reserva inicial exige conexão e fica disponível
  offline naquele dia. Ao esgotar a faixa, conecte-se para reservar outra; o limite
  é 999 códigos por unidade e dia. Faixas locais antigas não são consideradas
  reservas aprovadas. Códigos já impressos permanecem preservados para revisão.

Ao entrar com uma conta, o Android chama `GET /v1/sincronizacao/snapshot` com o
bearer recebido em `/v1/acesso/entrar`. A resposta reúne a RPC `portal_snapshot`,
as unidades autorizadas e as memberships visíveis para aquele usuário. A
importação acontece em uma transação Room; cópias confirmadas são atualizadas e
linhas com alteração ainda na fila offline são preservadas. O WorkManager repete
essa atualização a cada quinze minutos quando há rede e após um envio de alterações.

Os identificadores legados `rdc216-01` a `rdc216-48` continuam estáveis no
aparelho. A camada Supabase os normaliza para UUIDs ao indexar resposta e trilha,
para compatibilidade com registros offline criados antes da integração.

O arquivo legado `saniflow.db` fica reservado à demonstração. Cada UUID de conta
usa `saniflow_conta_<uuid>.db`, que permanece no aparelho ao sair para que a
mesma conta retome o trabalho offline. Entrar em outra conta seleciona outro
arquivo; o fluxo demo volta ao arquivo legado. A unidade selecionada é limpa ao
entrar para obrigar a escolher uma unidade do snapshot atual.

O perfil `CLIENTE` abre o resumo com consultas somente de leitura para fichas técnicas,
documentos e conta/unidade, sem atalhos de operação de campo. Custos de insumos são omitidos
da resposta da API e não aparecem nas fichas do cliente. Além do
bloqueio de navegação, repositórios e serviços exigem sessão autenticada e
consultam seu perfil antes de gravar:
visitas, respostas e NCs, lotes, baixas e movimentos, medições, resfriamentos, edição de produtos,
confirmação de agenda e fila/impressão de etiquetas são recusados antes de alterar o banco. O
cliente pode consultar o resumo, as fichas técnicas, a pasta documental e os prazos e exportar o dossiê dos
últimos seis meses; a seleção de unidade e a exportação são permitidas pelas regras dos
repositórios. Importação do snapshot e estado interno de alertas são gravações do aplicativo, não
operações de negócio iniciadas pelo cliente. Os arquivos anexados aos documentos ainda não são
baixados pela sincronização móvel.

O acompanhamento da não conformidade preserva o fluxo offline: pendente → ação atribuída →
execução registrada → verificação da responsável técnica ou nutricionista. A eficácia confirmada
encerra o apontamento; uma verificação não eficaz devolve a ação para nova execução. As migrações 2
a 7 do Room acrescentam os campos do ciclo corretivo, as versões do servidor para registros
editáveis e os vínculos entre ficha e produto, sem apagar filas ou evidências locais.

Na agenda, a conta responsável pode marcar um compromisso sincronizado como agendado,
confirmado, concluído ou cancelado. Registro, autoria e fila são gravados em uma transação.
A versão 6 preserva compromissos pendentes durante a atualização do snapshot. Uma segunda
alteração aguarda a confirmação da primeira pelo servidor, evitando enviar duas mudanças
com a mesma versão de base. Conflitos permanecem na fila para acompanhamento. A demonstração
e o perfil consultivo não oferecem esses botões. Reagendamento de data, duração e responsável
continua disponível no portal.

O snapshot móvel usa a primeira organização ativa retornada pela API. Ainda não
há seletor para contas com mais de uma organização. O iOS ainda não baixa snapshot.
O importador Android lê fichas técnicas e insumos. Perfis de responsável técnica
e nutricionista podem cadastrar insumos e criar fichas versionadas no aparelho:
cada alteração entra offline com autoria e trilha, e segue para o servidor assim
que há rede. A ficha seleciona insumos da unidade, calcula custo por porção e
mantém composição nutricional, alergênicos e folha de produção derivados dos mesmos dados.
Anexos binários não são baixados por essa rota. Curvas antigas enviadas como apenas uma lista de
temperaturas, sem horários, não podem ser reconstruídas com fidelidade; novas curvas
Android enviam o horário de cada leitura.

## Publicação

Compilação e envio por GitHub Actions, com runner Linux. A conta do Google Play
Console é paga uma única vez. O `applicationId` de produção é `br.com.saniflow`; a
variante de depuração usa o sufixo `.debug` para conviver no mesmo aparelho.

Antes de publicar, ver a lista de pendências no `README.md` da raiz: a
autenticação de produção e a validação das normas citadas por profissional
habilitado precisam existir antes de qualquer envio às lojas.
