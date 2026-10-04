# Arquitetura dos formulários Android

Os formulários operacionais continuam em Kotlin/Compose. O domínio, as permissões e as gravações permanecem nos repositórios existentes. Componentes compartilhados representam dados e estados recebidos da tela; não criam registros, respostas ou confirmações por conta própria.

## Componentes e objetos

| Componente ou objeto | Responsabilidade | Contrato da tela |
| --- | --- | --- |
| `PadraoVisual` | Medidas de toque, raios, tipografia, identidade e duração das transições | Utilizar o padrão compartilhado sem reduzir fontes para encaixar conteúdo. |
| `CabecalhoDeTela` / `MarcaSaniflow` | Título, retorno e marca compacta | Nove formulários operacionais usam a marca de 24 dp no cabeçalho. Login usa 38 dp; Preparo tem marca de 32 dp com nome. |
| `MolduraDoFormulario` | Limitar a largura e informar quando há espaço para colunas | Uma coluna no telefone; a partir de 840 dp a tela pode distribuir seções e revisão lateral. Conteúdo continua rolável. |
| `CampoDeFormulario` | Rótulo, erro de campo, teclado, IME, segredo e foco | O valor pertence ao formulário. E-mail usa teclado apropriado; senha fica oculta e Done inicia a mesma ação de entrada. |
| `CampoDeTextoSimples` | Compatibilidade dos campos antigos com o padrão compartilhado | Mantém valores e callbacks; não adiciona persistência implícita. |
| `SecaoDeFormulario` / `SeletorDeOpcoes` | Agrupar conteúdo e expor escolhas reais | Chips tonais recebem seleção do estado; não alteram valores do domínio para traduzir o texto da interface. |
| `BotaoPrimario` | Ação principal, alvo de toque e indicação acessível de operação | `emAndamento` recebe o busy real. A tela/modelo também impede operações duplicadas. |
| `AvisoDeFormulario` | Mensagem geral com ícone, fundo tonal e `LiveRegionMode.Polite` | Reutiliza a mensagem real de erro ou resultado. `erro=false` informa uma gravação concluída ou aviso existente. |
| `EstadoVazio` | Carregamento inicial, ausência ou indisponibilidade | Diferenciar carregando de resultado vazio; apresentar recuperação existente quando disponível. |

## Propriedade dos estados

| Tela | Estado de operação | Retenção e saída |
| --- | --- | --- |
| Entrada | `enviando` | A autenticação usa o escopo do portão, que permanece ativo durante a importação da carteira. Erros de campo e gerais vêm do resultado de acesso. |
| Escolha de unidade | `atualizando || carteiraCarregando` | Nova tentativa reutiliza a sessão. A falha de importação preserva a cópia local e a conta conectada. |
| Minha conta | Falha de sincronização da sessão | A mensagem geral é anunciada pelo componente de aviso. Sair exige confirmação e mantém registros locais. |
| Preparo | Resultado da permissão do sistema | Solicitação de notificações permanece opcional. Marca compacta não substitui o diálogo de permissão do Android. |
| Novo lote | `estado.salvando` | ViewModel conserva produto, prazo, quantidade e etapa. Voltar nas etapas 2/3 volta uma etapa; etapa 1 conserva o retorno padrão da navegação. |
| Nova ficha | `formulario.salvando` | ViewModel da rota guarda rascunho completo, ingredientes, erro e operação. A chave unidade/ficha de origem evita reconstruir o mesmo rascunho em recriação de Activity. |
| Resfriamento | `operacao.salvando` | Erro mantém a leitura digitada; somente resultado real limpa o campo e confirma. Cronômetro continua baseado no relógio e no registro existente. |
| Checklist | Dados observados da visita e do roteiro | Progresso deriva dos itens respondidos. A lista abre o item e o encerramento existentes. |
| Item do roteiro | `estado.salvando` | Comentário fica no ViewModel. Próximo, Voltar e Apontamento aguardam gravação antes de navegar; erro mantém dados e bloqueia o callback de saída. |
| Apontamento | `estado.preparandoFoto || estado.salvando` | ViewModel conserva campos e anexos. O caminho temporário da câmera é `String` em `rememberSaveable`; o callback restaura `File` a partir desse caminho. |
| Encerramento | `estado.gerando` | Dados e traços da assinatura pertencem ao ViewModel da visita. Apagar traços exige confirmação. Gerar PDF bloqueia alteração da assinatura e só libera compartilhamento com arquivo real. |

## Integridade e ciclo de vida

- Produto alterado no catálogo atualiza a seleção e recalcula a validade. Produto removido deixa de ser selecionável. A confirmação do lote usa a validade efetivamente salva pelo repositório.
- Salvar observação atualiza a resposta existente; resposta e comentário inalterados não provocam nova gravação. Anexos existentes são preservados. Gravação exige visita aberta e dono autorizado, além dos guards do repositório.
- Operações da ficha e do item pertencem ao ViewModel; eventos de navegação são consumidos pela composição atual, evitando callbacks antigos após recriar a Activity.
- Rascunho de ficha e traços da assinatura sobrevivem à recriação da Activity enquanto a entrada de navegação existir. São estado em memória; não há promessa de restauração após morte do processo nem armazenamento global em preferências.
- Confirmar gravação local não equivale a confirmar envio ao servidor. As mensagens de lote e medição explicitam o estado no aparelho.

## Acessibilidade e validação

Os controles compartilhados mantêm alvos mínimos de toque e altura variável para texto. Os avisos são anunciados de forma educada, as escolhas expõem seleção semântica e o wizard identifica etapa atual. O telefone mantém uma coluna; campos e conteúdo podem rolar com fonte ampliada, sem encolher a tipografia para acomodar tudo em uma captura.

`RascunhosNaTelaTest` acrescenta duas regressões por interface e Room: observação digitada depois da resposta persiste ao avançar; nome, ingrediente e preparo da ficha sobrevivem a `ActivityScenario.recreate()` e são gravados. Câmera externa e assinatura requerem verificação manual adicional de recriação; o relatório registra o que foi efetivamente executado. A execução no emulador e as capturas pertencem ao QA; a revisão de fonte não substitui esses resultados.
