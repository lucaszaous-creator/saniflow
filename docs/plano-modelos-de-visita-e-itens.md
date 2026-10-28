# Plano: modelos de visita, itens e novas opções de criação

Escrito em 28/10/2026. Nada aqui está implementado.

## Onde estamos

Hoje existe um único modelo de visita técnica, o roteiro da RDC 216, com 48 itens
em 12 blocos. Ele está escrito no código em quatro lugares:

| Lugar | Arquivo |
|---|---|
| Domínio (Kotlin) | `core/.../checklist/RoteiroRdc216.kt` |
| iOS (gerado do Kotlin) | `ios/SaniflowKit/.../Checklist/RoteiroRdc216.swift` |
| API (segunda cópia dos itens) | `api/src/server.js`, `RDC216_ITEMS` e `models` |
| Portal | `site/portal/portal.js`, check-in com `roteiroId:'roteiro-rdc216'` |

Nem o app nem o portal criam ou editam modelos e itens. O app abre toda visita com
`RoteiroRdc216.roteiro()`, e o importador de snapshot só grava esse roteiro. A
própria KDoc do roteiro já prevê "duplicar o roteiro e manter a versão de origem".

O que já ajuda:

- **Pontuação, encerramento e relatório PDF** são genéricos. Calculam sobre
  `roteiro.itens` e agrupam por `bloco`, sem ids fixos nem pesos.
- **Fichas técnicas já têm versionamento**, com `versao` e `substituiVersao` e
  validação no servidor. É o padrão a copiar.
- **O servidor aceita UUID** como id de item na resposta, além de `rdc216-NN`.
- **O editor de ficha do portal** tem linhas dinâmicas com adicionar e remover. É o
  modelo do editor de itens.

O que quebraria com modelos personalizados:

1. **Editar um modelo mudaria a nota de visitas antigas.** A nota é recalculada a
   partir do roteiro atual, e a visita não guarda versão.
2. **A API só conhece os títulos dos itens da RDC 216.** Um item novo apareceria no
   portal com o id cru no lugar do título.
3. **O comparativo e a série de conformidade usam um único roteiro** para todas as
   visitas, o da primeira visita.
4. **O mapeador do Room e o iOS caem em silêncio nos itens da RDC 216** se o JSON
   do roteiro falhar.
5. **`synced_records` exige `unit_id`**, mas um modelo vale para a empresa inteira,
   não para uma unidade.

## Decisões de desenho

**Versões imutáveis, como as fichas.** Editar um modelo publicado cria uma nova
versão, com novo id, `versao + 1` e `substituiVersao` apontando para a anterior. A
visita já guarda `roteiroId`. Como cada versão tem id próprio, a visita fica presa
à versão exata usada, e notas e relatórios antigos não mudam.

**Ciclo de vida: rascunho → publicado → arquivado.**
- Só modelos publicados aparecem ao iniciar uma visita.
- Rascunho pode ser editado livremente.
- Arquivar esconde o modelo da lista, mas mantém as visitas antigas legíveis.

**A RDC 216 vira um modelo do sistema.** Ela fica somente leitura e serve de
ponto de partida com "Duplicar". A cópia ganha ids novos (UUID) e guarda
`normaReferencia` de cada item.

**Itens com UUID.** Os blocos continuam sendo um texto no item, com a ordem dada
pelo primeiro item de cada bloco. Isso evita uma tabela nova e funciona com o
relatório atual.

**Armazenamento no servidor.** A recomendação é uma tabela própria e versionada
para modelos, no nível da organização, com histórico como `record_versions`. Ela
entra no snapshot do app e do portal e recebe escrita por RPC própria, como já
acontece com unidades.
- A alternativa é deixar `unit_id` nulo só para `roteiro` em `synced_records`.
  Mexe menos, mas espalha exceções pelas regras de acesso, todas baseadas em
  unidade.

**Quem pode criar.**
- RT e nutricionista criam, editam, publicam e arquivam, mesma regra das fichas.
- A equipe da cozinha só usa modelos publicados.
- O cliente só lê.

**O comparativo só compara a mesma linhagem.** "Visita anterior" e série passam a
considerar o mesmo modelo e suas versões. Itens comparam pelo id, que se mantém
entre versões quando o item não muda.

## Fase 1: criar e editar modelos (portal primeiro)

O portal vem primeiro porque montar 48 itens é trabalho de tela grande. O app ganha
a escolha do modelo na mesma fase.

**Domínio (core)**
- Adicionar ao `Roteiro`:
  - `substituiVersao`
  - `situacao` (`RASCUNHO`, `PUBLICADO`, `ARQUIVADO`)
  - `origemId` (modelo do qual foi duplicado)
  - `doSistema`
- Criar `RascunhoDeRoteiro` com validação, no molde de `RascunhoDeFichaTecnica`:
  - nome obrigatório
  - pelo menos um item
  - títulos únicos dentro do bloco
  - ordem contínua
  - `novaVersao()` e `duplicar()`
- Fazer `Comparativo` e `serieDeConformidade` respeitarem a linhagem do modelo.
- Espelhar tudo no iOS, que hoje é gerado do Kotlin.

**Banco e API**
- Migração da tabela de modelos e das versões.
- RPC de gravação com checagem de perfil e de cadeia de versões, como
  `apply_sync_batch` faz para fichas.
- Novo código de recusa `ROTEIRO_INVALIDO`.
- Snapshot do app e do portal com os modelos da organização mais a RDC 216.
- Trocar `rdc216ItemById` por uma busca no modelo da própria visita. Isso
  corrige títulos e blocos de itens personalizados.
- Remover `models` fixo e a segunda cópia dos 48 itens, passando a gerar a RDC
  216 de uma fonte só.

**Portal**
- Aba "Modelos de visita" em Checklists, com ações:
  - Novo modelo
  - Duplicar
  - Editar (gera nova versão, ou edita o rascunho)
  - Publicar
  - Arquivar
- Editor de itens com:
  - título, texto e critério
  - bloco (lista com os blocos existentes, ou um novo)
  - norma de referência
  - exige foto quando não conforme
  - gravidade padrão
  - permite "não se aplica"
  - reordenar, adicionar e remover itens
- O check-in passa a perguntar qual modelo usar.
- Mapear e validar com e2e e Jev, como pede o `CLAUDE.md`.

**Android**
- Room:
  - `RoteiroEntidade` ganha `situacao` e `substituiVersao`, na migração 14 → 15.
  - Importar modelos do snapshot e limpar os confirmados.
  - Tirar a queda silenciosa para a RDC 216 e mostrar erro.
- O botão "Iniciar visita técnica" abre a escolha entre os modelos publicados. Se
  houver só um, ele já é usado.

**iOS**
- Mesma escolha de modelo e mesmo importador.

**Testes**
- core:
  - validação do rascunho
  - versões
  - nota de visita antiga estável após nova versão
  - comparativo por linhagem
- API: recusas por perfil e por cadeia de versões.
- Android: migração Room e importação de modelos.
- e2e:
  - criar, duplicar, publicar e usar no check-in
  - atualizar `tests/portal-funcionalidades.e2e.ts` e `tests-infra/roteiro.e2e.ts`

## Fase 2: criar modelos no app e novos tipos de item

**Editor no Android e no iOS**
- Telas "Modelos de visita", "Novo modelo" e "Nova versão", no molde de
  `TelaNovaFicha`.
- Para isso, o modelo precisa entrar na fila offline:
  - nova `Entidade.ROTEIRO` no `Outbox`
  - colunas `pendente` e `versaoNoServidor`
  - inclusão nas listas fixas de `Auditoria` e `ConfirmacaoDaFila`
  - ramo no importador

**Tipos de item além de Conforme / Não conforme / N/A**

| Tipo | Uso | Como entra na nota |
|---|---|---|
| Sim / Não | perguntas diretas | "Não" conta como não conforme, se o item marcar isso |
| Número com faixa | temperatura, cloro, pH | fora da faixa = não conforme |
| Texto | observação obrigatória | não conta |
| Múltipla escolha | situação de equipamento | cada opção marcada como conforme ou não |
| Foto obrigatória | evidência | não conta |

- Isso muda o contrato `resposta_de_visita` no servidor, que hoje aceita só os três
  valores, e as telas de resposta nos três clientes.
- O relatório PDF precisa mostrar o valor medido.

**Item extra durante a visita**
- Permite registrar um problema fora do roteiro sem editar o modelo.
- Ele entra só naquela visita e no relatório. Pode ou não contar na nota, a definir.

## Fase 3: outras opções de criação que faltam

Ordenadas por quanto destravam o uso no celular:

1. **Agendar visita no app.** Hoje o app só muda a situação do compromisso. O
   reagendamento de data, duração e responsável fica no portal.
2. **Arquivar e excluir.**
   - Nenhum cliente envia exclusão hoje, embora o servidor já aceite exclusão
     lógica.
   - Proposta: arquivar produto, insumo, ficha e modelo, onde o produto já tem
     `ativo`.
   - Excluir lançamento errado (medição, lote, apontamento, compromisso) fica só
     para gestores, regra que o servidor já tem.
3. **Anexar documentos pelo app**, como alvará, laudo e certificado, por foto ou
   PDF. Hoje isso só acontece no portal.
4. **Cadastrar equipamentos pelo app**, como geladeiras e câmaras, para usar nas
   temperaturas. Hoje só no portal.
5. **Convidar pessoas da equipe de verdade.**
   - O cartão "nova pessoa" do portal é protótipo e fica escondido para contas
     reais. Os acessos são concedidos por outro fluxo.
   - Vale um convite por e-mail no portal e a consulta da equipe no app.
6. **Cadastrar unidade pelo app.** É prioridade baixa, porque é feito uma vez e
   cabe bem no portal.

## Ordem sugerida

| Rodada | Entrega |
|---|---|
| 1 | Fase 1 completa: modelos no portal, escolha do modelo no app e no iOS, notas antigas estáveis |
| 2 | Arquivar e excluir (fase 3, item 2) e agendar visita no app (item 1) |
| 3 | Editor de modelos no app e tipo "número com faixa" |
| 4 | Demais tipos de item, item extra na visita, documentos e equipamentos no app |

## Decisões tomadas

As decisões estão fechadas em
[contrato-modelos-de-visita.md](contrato-modelos-de-visita.md):

- **Armazenamento:** tabela própria de modelos.
- **Alcance:** um modelo vale para todas as unidades da empresa.
- **Item extra:** é registro, não entra na nota.
- **Nota:** segue sem peso por gravidade.

Convite de pessoas por e-mail e cadastro de unidade pelo app (itens 5 e 6 da
fase 3) ficam fora destas rodadas.
