# Padrão de interface do Saniflow

O padrão deriva da direção aprovada no início Android: superfícies brancas,
verde reservado a ações e seleção, informação compacta, marca discreta e navegação
direta. Ele se aplica às áreas operacionais, cadastros, detalhes e diálogos.

## Identidade e hierarquia

| Elemento | Regra aplicada |
| --- | --- |
| Marca | Marca S existente; 24 dp nos cabeçalhos, 32 dp na preparação, nome na apresentação e ícone adaptativo próprio |
| Cores | Paleta compartilhada em `design-system/tokens.json`; tema Material explícito |
| Tipografia | Instrument Sans para títulos, Inter para conteúdo; mono reservado a dados específicos |
| Título interno | 22 sp, até duas linhas; subtítulo curto com contexto da tarefa |
| Texto | 14 sp para campos e ações; informação secundária em estilo menor do tema |
| Margem | 20 dp; intervalos de 8, 12 e 20 dp conforme o agrupamento |
| Campos e ações | Raio de 14 dp; ação primária de pelo menos 52 dp; alvos auxiliares de 48 dp |
| Cartões/listas | Cartão de 18 dp; grupo de registros de 16 dp; formulário de 24 dp |
| Ícones | Família outlined nas áreas; marca própria e vetores das abas mantidos |
| Adaptação | Uma coluna no telefone; colunas e limite de leitura a partir de 840 dp |

Essas medidas têm nomes em `design/SistemaVisual.kt` (`PadraoVisual`), usados nos
componentes compartilhados. As cores e fontes permanecem no tema sincronizado
com site e iOS; a geometria da composição responde ao espaço disponível.

## Composição por tarefa

**Área:** cabeçalho com identidade e contexto → indicadores reais quando úteis →
busca/filtros → registros ou estado vazio com orientação → ação disponível.
Grupos de lista usam divisores suaves; um cartão clicável tem indicador de acesso.

**Cadastro:** cabeçalho → grupos de campos relacionados → erro perto do campo ou
da operação → uma ação principal, com texto que descreve o resultado.
Campos mostram rótulo mesmo quando preenchidos; teclado, foco e IME acompanham
o tipo de entrada. O teclado e as barras do Android não encobrem o rodapé.

**Detalhe:** identificação e estado → informação essencial → conteúdo específico
da tarefa → ações secundárias e confirmação das operações que exigem motivo.
As permissões decidem quais ações e valores podem aparecer.

**Fluxo longo:** etapas explícitas e revisão antes da gravação. Avançar e voltar
preservam o que foi preenchido. A produção tem Produto, Prazo e Quantidade;
uma ficha mantém ingredientes e preparo durante recriação da Activity.

## Comportamento e movimento

- Botões respondem ao toque e exibem progresso somente enquanto existe operação
  real. `emAndamento` desabilita novas tentativas simultâneas sem esconder a ação.
- `AvisoDeFormulario` apresenta erro/feedback com ícone, texto e anúncio acessível
  (`LiveRegion.Polite`). Os erros de campos permanecem junto aos campos.
- Uma falha preserva o rascunho; o usuário pode corrigir ou repetir. Navegação
  dependente de gravação ocorre depois da confirmação do repositório.
- Salvar no aparelho e enviar ao servidor são estados distintos. Uma mensagem
  de sucesso local não confirma um upload que ainda não ocorreu.
- Transições de tela duram cerca de 260 ms; seleções, 180 ms; entrada dos blocos
  do início, 360 ms com pequenos intervalos. Animações de espera acompanham o
  trabalho; a interface não fica animando continuamente quando está ociosa.
- A apresentação de três páginas pode ser pulada, persiste por perfil e pode
  ser reaberta. Diálogos de resfriamento, baixa e assinatura usam dados e ações
  reais, com saída clara e proteção enquanto salvam.
- Estados vazios explicam o próximo passo. Quando há um cadastro disponível e
  autorizado, a ação abre esse fluxo. Perfis de leitura não recebem uma ação
  que só produziria uma recusa.

## Aplicação e conferência

Os helpers `CabecalhoDeTela`, `SecaoDeFormulario`, `CampoDeFormulario`,
`BotaoPrimario`, `AvisoDeFormulario` e `SeletorDeOpcoes` cobrem os formulários.
`AreaResponsiva`, `CartaoDeRegistro`, `ChipsDaArea`, `BuscaDaArea` e
`EstadoDaArea` cobrem as listas. Início e apresentação têm composição própria
e reutilizam identidade, paleta, ações e movimento.

A navegação registra 28 rotas autenticadas. O inventário e a cobertura manual
do APK instalado distinguem tela aberta, interação executada e gravação conferida.
Testes de dados, compilação e lint complementam essa avaliação; não substituem
a revisão visual. O relatório desta pasta registra os estados efetivamente vistos.

Este é um padrão de interface e comportamento. Distribuição nas lojas,
infraestrutura pública e cobrança real continuam com suas etapas próprias.
