# Bopra · Android

Aplicativo nativo em Kotlin com Jetpack Compose. Não usa Expo, React Native nem
camada intermediária: as telas são Compose, o banco é Room, o trabalho de fundo é
WorkManager. A produção registra lotes sem depender de impressora; a etiqueta sai
direto na térmica (Bluetooth ou Wi-Fi) ou em PDF, quando a pessoa pede.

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
./gradlew.bat assembleDebug '-Psaniflow.apiBase=http://localhost:8080' '-Psaniflow.portalBase=http://localhost:4173'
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
| Início | `TelaInicio.kt`, `InicioDeCampo.kt`, `InicioDaCozinha.kt` | Por perfil: dia, alertas, conformidade, carteira e equipe (RT e nutricionista); turno e tarefas (cozinha); resumo somente leitura (cliente) |
| Mais | `TelaMais.kt` | Busca local (lote, ficha, unidade, pessoa) e módulos agrupados com estado |
| Produção | `TelaEtiquetar.kt`, `TelaNovoLote.kt` | Etiquetar: vários produtos de uma vez, um lote cada e as etiquetas num trabalho só; o passo a passo registra um lote com quantidade e unidade |
| Validades | `TelaValidades.kt` | Semáforo por câmara, prateleira e lote |
| Rastreio | `TelaRastreio.kt` | Histórico completo na leitura do QR |
| Visitas | `TelaVisitas.kt` | Abertura com escolha do modelo vigente e histórico de vistorias |
| Modelos de visita | `TelaModelosDeVisita.kt`, `TelaEditorDeModelo.kt` | Lista, detalhe, editor, publicar, arquivar, duplicar e nova versão |
| Checklist | `TelaChecklist.kt` | Roteiro preenchido offline, item a item, mais itens extras |
| Item do roteiro | `TelaItemDoRoteiro.kt` | Conformidade, sim/não, número com faixa, opção, texto ou foto, com evidência |
| Apontamento | `TelaApontamento.kt` | Foto com data, hora e coordenada gravadas |
| Temperaturas | `TelaTemperaturas.kt` | Rotina por turno com faixa por equipamento |
| Resfriamento | `TelaResfriamento.kt` | Curva com cronômetro e projeção de estouro |
| Encerramento | `TelaEncerramento.kt` | Assinatura na tela e PDF enviado ao cliente |
| Agenda | `TelaAgenda.kt`, `TelaCompromisso.kt` | Roteiro do dia, novo compromisso e reagendamento |
| Equipamentos | `TelaEquipamentos.kt` | Cadastro e edição de faixa e turnos, a partir de Temperaturas |
| Documentos | `TelaDocumentos.kt`, `TelaNovoDocumento.kt` | Pasta da unidade e cadastro com foto ou PDF |
| Ficha técnica | `TelaFichaTecnica.kt` | Rendimento, custo por porção e rótulo |
| Ações corretivas | `TelaPlanoDeAcao.kt` | Plano, responsável, prazo, execução e verificação técnica de eficácia |
| Minha conta | `TelaMinhaConta.kt` | Identidade, unidade ativa e saída sem apagar dados locais |

## Início por perfil e navegação

Segue `design/proposta-v4/inicio.html`. As regras (linha do tempo do dia, alertas,
carteira por risco, turno da cozinha, busca e estado dos módulos) ficam em
`core/painel`; `RepositorioDoPainel` só lê o Room e não grava nada.

- **RT e nutricionista:** abas Início · Agenda · Visitas · Ações (selo com as ações
  atrasadas da unidade) · Mais. O botão **Novo** abre visita, compromisso (fora da
  demonstração, como na Agenda), medição e dossiê.
- **Equipe da cozinha:** abas Início · Produção · Validades (selo com os lotes que
  vencem hoje) · Temp. · Mais. O Início mostra o turno, as tarefas em ordem de
  urgência, os lotes do dia e os botões fixos Registrar lote e Medir.
- **Cliente:** continua no resumo somente leitura, fora do grafo de abas.

Tela que é aba para um perfil abre empilhada, com voltar, para o outro. O tablet usa as
mesmas abas na navegação lateral. `Rotas.abas` continua sendo a lista da prévia do site
e do iOS que `conferir-telas.py` cobra; a barra do Android vem de `Rotas.abasDe(perfil)`.

## Produção e impressão de etiquetas

A aba **Produção** abre o **Etiquetar** (`TelaEtiquetar.kt`): busca, filtro por categoria e
"Mais usados" (pelos lotes ativos da unidade), −/+ em cada produto e uma revisão com a
conservação e a validade calculada pela regra do produto. "Imprimir N etiquetas" registra um
lote por produto (a quantidade do lote é o número de etiquetas, em `un.`) e põe todas num
trabalho só da impressora padrão (`RepositorioDeImpressao.enfileirarVarios`); sem impressora
escolhida, abre Mais › Impressoras antes de criar qualquer lote. Em Validades, "Reimprimir
vários lotes" marca os lotes e reimprime de uma vez, com o motivo pedido uma vez só.

"Registrar lote passo a passo" (`TelaNovoLote.kt`) registra um lote com produto, conservação,
quantidade, unidade de medida, validade e autoria, sem depender de impressora: registrar o lote
não cria trabalho de impressão (`ProducaoSemImpressaoTest`). A etiqueta sai quando a pessoa
pede, na tela do lote:

- **Imprimir na impressora:** direto na térmica padrão do aparelho (Mais › Impressoras),
  por Bluetooth já pareado no Android ou por Wi-Fi/cabo na porta 9100. Cada impressora guarda
  a sua linguagem (ZPL, EPL/PPLB, ESC/POS ou CPCL) e o núcleo traduz a mesma etiqueta para ela;
  "Imprimir teste" confere a escolha. A fila roda num serviço em primeiro plano, retoma de onde
  parou e registra cada etiqueta no lote, com quem imprimiu (`registrarEtiquetaImpressa`), o que
  o QR da etiqueta mostra em "Quem etiquetou".
- **PDF:** pelo diálogo de impressão do sistema ou compartilhado.

O app só usa impressora já pareada: pede `BLUETOOTH_CONNECT` e não pede busca nem localização.
A Elgin L42 Pro sai em EPL/PPLB e fica fora dos homologados até o teste com a impressora física.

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
e o perfil consultivo não oferecem esses botões. O aplicativo também cria compromissos e
reagenda data, horário, duração e responsável (`CRIACAO` e `ATUALIZACAO` de `compromisso`, com
os mesmos campos do portal); reagendar exige o compromisso já sincronizado.

## Modelos de visita

Os modelos seguem `docs/contrato-modelos-de-visita.md`. O snapshot traz a chave de topo
`roteiros` (fora de `registros`, porque o modelo vale para a organização inteira), sempre
com a RDC 216 do sistema. Servidor antigo, sem a chave, mantém a RDC 216 do núcleo. O
importador apaga os modelos confirmados e preserva os que ainda estão na fila; modelo com
JSON inválido fica de fora e entra na contagem de inválidos, sem travar a carteira. O
mapeador do Room não cai mais em silêncio na RDC 216: modelo ilegível não abre visita.

- **Versões imutáveis.** Publicado não muda; editar cria versão nova, com id próprio e
  `substituiVersao`. A visita guarda o id da versão usada (e `roteiroVersao` para exibição),
  então nota, encerramento e PDF de visitas antigas não mudam.
- **Quem escreve.** RT e nutricionista criam, duplicam, publicam, arquivam e desarquivam,
  pela fila (`Entidade.ROTEIRO`), com o corpo do contrato. As regras de versão rodam no
  aparelho (`RegrasDeModelo`) antes de enfileirar.
- **Iniciar visita.** Com um modelo vigente ele já é usado; com mais de um, a tela pergunta.
- **Tipos de item.** A resposta grava `resposta` e `valor` juntos, classificados por
  `RespostaTipada` do núcleo. Texto e foto ficam como `REGISTRADO`, fora da nota.
- **Itens extras.** Só o dono acrescenta, com a visita aberta. Entram no relatório num bloco
  próprio, marcado como fora da nota, e podem gerar apontamento.
- **Comparativo e série.** Só juntam visitas da mesma linhagem (raiz da cadeia de versões),
  cada uma pontuada pelo modelo que usou.

## Arquivar e excluir

Insumo e ficha técnica ganham `arquivado` (migração 14 → 15) e somem das listas de escolha;
produto usa `ativo: false`. Medição, lote, apontamento e compromisso lançados por engano
podem ser excluídos por RT e nutricionista, com confirmação: o registro sai do aparelho e a
fila leva `EXCLUSAO`, que o servidor guarda como exclusão lógica.

Documentos cadastrados no aparelho sobem pela fila como `CRIACAO`. Foto vira PDF de uma
página no próprio aparelho. O PDF fica guardado até o servidor conhecer o documento e então
sobe por `POST /v1/documentos/{id}/arquivo` com o bearer do aplicativo; o vínculo
(`arquivoCaminho`, `arquivoNome`) entra na fila como atualização, igual ao portal.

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

Bopra será um **novo aplicativo independente** no Google Play, com identidade
`br.com.bopra`, nome/logo próprios e versão inicial `1` / `0.1.0`. A variante
debug usa `.debug` e convive no aparelho com o pacote release. Não substitui
outros aplicativos da conta do desenvolvedor.

O namespace gerado de recursos/BuildConfig também é `br.com.bopra`. Os packages
Kotlin `br.com.saniflow`, nome da build de domínio e pastas internas legadas
continuam como referências técnicas, assim como nomes Room/DataStore/Keystore.
A troca de marca não renomeia nem apaga banco/fila. Como o applicationId mudou,
o Android instala Bopra em um sandbox próprio: dados do app anterior ficam no
app anterior, sem migração automática entre pacotes. Registros enviados ao
servidor continuam vinculados à mesma conta e retornam pelo snapshot.

O AAB pode ser construído localmente no Windows, antes de contratar VPS:

```powershell
# Na raiz do repositório; JAVA_HOME e ANDROID_HOME já configurados.
./ferramentas/android-release.ps1
```

O comando gera `app/build/outputs/bundle/release/app-release.aab` e o APK release,
inspeciona o manifesto protobuf dentro do AAB, identidade, versão, integridade
e assinatura, e grava `../tmp/android-release/inspection.json`. Sem credenciais
o resultado é um pacote **sem assinatura**, para revisão local; não instalável
como APK release e não enviável ao Play. O APK debug continua instalável.

Para assinatura, use quatro variáveis `SANIFLOW_KEYSTORE_PATH`,
`SANIFLOW_KEYSTORE_PASSWORD`, `SANIFLOW_KEY_ALIAS`, `SANIFLOW_KEY_PASSWORD`, ou
`SANIFLOW_SIGNING_PROPERTIES` apontando para um arquivo `.properties` fora do
repositório com `storeFile`, `storePassword`, `keyAlias` e `keyPassword`.
O keystore também precisa estar fora do repositório, com caminho absoluto.
Credenciais incompletas fazem o Gradle falhar antes do build. Não passe senhas
como argumentos `-P`, não use a chave debug e não versione arquivos de assinatura.

```powershell
# Arquivo externo criado/configurado pelo titular, com acesso restrito.
$env:SANIFLOW_SIGNING_PROPERTIES = 'C:/caminho-fora-do-repositorio/upload.properties'
./ferramentas/android-release.ps1 -Signed -VersionCode 1 -VersionName '0.1.0'
```

O modo `-Signed` exige todas as credenciais e verifica a assinatura JAR do AAB.
Builds assinados usam `--no-configuration-cache` para não persistir credenciais
no cache de configuração. Nas atualizações seguintes, incremente `versionCode`
e preserve a identidade e a chave de upload cadastrada para este app.

As origens HTTPS de release são configuráveis por `-ApiBase` / `-PortalBase`
no script, ou `saniflow.releaseApiBase` / `saniflow.releasePortalBase` no Gradle.
Os padrões são `https://api.bopra.com.br` e `https://app.bopra.com.br`, os
endereços de produção. O link de rastreio do manifesto e o QR da etiqueta
(`EtiquetaDeManipulado.BASE_DO_QR`) usam `app.bopra.com.br`; um build para outro
domínio ajusta também essas duas declarações e o `assetlinks.json` da implantação.

Veja [evidência e roteiro de distribuição local](../docs/preparacao-local/android-release.md).
Nenhum comando deste roteiro envia o aplicativo ao Google Play.
