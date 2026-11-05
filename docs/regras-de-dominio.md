# Regras de domínio

Contrato entre as duas implementações do núcleo da Bopra. Pacotes e caminhos internos legados permanecem compatíveis.

| Plataforma | Implementação | Testes |
|---|---|---|
| Android | `core/src/main/kotlin/br/com/saniflow/core/` | `core/src/test/kotlin/` |
| iOS | `ios/SaniflowKit/Sources/SaniflowKit/` | `ios/SaniflowKit/Tests/` |

As duas precisam concordar. Um prazo de validade calculado diferente no iPhone e
no Android faz a mesma cozinha imprimir duas etiquetas contraditórias para o
mesmo lote — e é a etiqueta que a fiscalização lê.

Os testes dos dois lados verificam os mesmos casos, com os mesmos números. Quando
uma regra muda, ela muda nos dois arquivos e nos dois conjuntos de teste, no mesmo
commit.

---

## Validade secundária

A regra vive no produto, não na etiqueta. A etiqueta aplica a regra vigente no
momento da manipulação e **guarda qual regra foi aplicada**, para continuar
explicável meses depois.

| Entrada | Regra |
|---|---|
| Prazo em **dias** | Vence às 23:59 do dia calculado |
| Prazo em **horas** | Vence na hora exata |
| Sem regra cadastrada | Aplica a sugestão de implantação e marca `regraSugerida` |
| Prazo zero ou negativo | Recusado na construção |

Bases de contagem: manipulação, produção, abertura da embalagem e fim do
descongelamento. A última importa porque produto congelado que entra em
descongelamento ganha prazo novo e não recupera o antigo.

### Sugestões de implantação

> **Não são parecer técnico.** São valores de partida. O prazo real depende do
> produto, do processo e da legislação estadual e municipal aplicável, e precisa
> ser validado e assinado pelo responsável técnico antes de entrar em produção.
> Enquanto isso não acontece, a tela de nova etiqueta mostra o aviso de regra não
> confirmada.

| Conservação | Sugestão |
|---|---|
| Congelado | 90 dias |
| Resfriado | 3 dias |
| Ambiente | 4 horas |
| Descongelamento | 24 horas, contadas do fim do processo |

## Semáforo de validade

Quatro faixas, na ordem de urgência:

| Faixa | Condição |
|---|---|
| Vencido | `venceEm <= agora` (vencimento exatamente agora já conta como vencido) |
| Vence em 48h | menos de 48 horas restantes |
| Vence em 7 dias | menos de 168 horas restantes |
| Dentro do prazo | o resto |

## Alerta escalonado

Degraus em D-7, D-3, D-1 e D0. Cada degrau dispara **uma vez por lote**; o
aparelho guarda os já enviados para não repetir o aviso a cada abertura. Lote já
vencido cobra a baixa uma única vez.

## Código de lote

Formato `L-DDMM-NN`, com `NN` de dois dígitos até 99 e três a partir de 100.

Sem sinal, dois aparelhos não conseguem combinar o próximo número. A sincronização
entrega **faixas disjuntas** e cada aparelho consome a sua. Faixa esgotada devolve
nulo em vez de repetir número; a partir daí o aparelho continua do maior
sequencial já emitido na unidade naquele dia, aceitando o risco de colisão em vez
de travar a cozinha.

## Score de conformidade

```
percentual = arredonda(conformes / (conformes + não conformes) × 100)
```

Itens marcados como **N/A saem do denominador**: uma cozinha sem forno não pode
ser penalizada por não ter registro de forno. Roteiro sem item avaliável devolve
100 em vez de dividir por zero.

Faixas de risco: crítica abaixo de 70, atenção abaixo de 85, adequada abaixo de
95, excelente daí para cima.

### Bloqueio de encerramento

A visita não encerra com:

- item sem resposta;
- não conformidade sem foto, quando o item exige evidência;
- apontamento sem responsável;
- assinatura não coletada.

Encerrar assim mesmo produziria um documento assinado com lacuna — e é justamente
esse documento que a fiscalização vai ler.

## Roteiro da RDC 216/2004

48 itens em 12 blocos. **O arquivo Swift é gerado a partir do Kotlin**, não
redigitado: mesmo texto, mesma gravidade, mesma marcação de itens que não aceitam
N/A. Divergir aqui faria a mesma unidade receber scores diferentes conforme o
aparelho da profissional, e comparar visitas deixaria de fazer sentido.

Cinco itens não aceitam N/A, porque a exigência se aplica a qualquer serviço de
alimentação: potabilidade da água, identificação do manipulado, manual de boas
práticas, POP obrigatórios e responsável identificado.

## Temperatura

Faixa por equipamento, com um dos dois limites podendo ser aberto — balcão quente
tem mínimo e não tem máximo. Desvio sem ação corretiva registrada é **pendência**,
não registro completo.

Rotina de medição é **por turno**, não por dia: medir o freezer de manhã não
dispensa a leitura da tarde.

### Curva de resfriamento

Alvo e limite definidos no processo. O progresso é medido pela **queda de
temperatura**, não pelo relógio. A projeção usa a taxa média entre a primeira e a
última leitura — resfriamento real não é linear, então ela serve para avisar cedo
que o processo vai estourar, não para substituir a medição.

Quatro situações: em andamento, concluído no prazo, concluído fora do prazo e
estourado.

## Ficha técnica

A quantidade declarada de cada ingrediente é a **quantidade bruta**: o que sai do
estoque e é pesado. O custo incide sobre ela, porque é ela que se compra. A parte
comestível sai do fator de correção.

```
quantidade líquida = quantidade bruta ÷ fator de correção
custo do ingrediente = quantidade bruta × preço
custo por porção = custo total ÷ porções
preço sugerido = custo por porção ÷ CMV alvo   (padrão: 30%)
```

Valores em **centavos inteiros**. Ponto flutuante acumularia erro e faria a folha
de produção discordar do relatório de custo.

A composição nutricional é dividida pelo **rendimento final**, não pela soma dos
ingredientes: a água que evapora na cocção concentra o alimento, e ignorar isso
subdeclara o rótulo.

### Conferência dos números do site

A ficha do purê de batata rústico é a que aparece na seção de receitas do site.
Os dois conjuntos de teste verificam exatamente estes valores:

| Item | Valor |
|---|---|
| Batata asterix · 6.000 g @ R$ 4,50/kg | R$ 27,00 |
| Leite integral · 1.200 ml @ R$ 7,00/L | R$ 8,40 |
| Manteiga sem sal · 400 g @ R$ 35,00/kg | R$ 14,00 |
| Sal refinado · 60 g @ R$ 2,00/kg | R$ 0,12 |
| **Custo total** | **R$ 49,52** |
| **Custo por porção** (40 porções) | **R$ 1,24** |
| **Preço sugerido** (CMV 30%) | **R$ 4,13** |

## Rotulagem nutricional

Dez linhas obrigatórias, na ordem do rótulo brasileiro, com açúcares e gorduras
específicas recuadas sob o nutriente que as contém.

Arredondamento acontece **só na hora de escrever a linha**. Internamente tudo é
calculado com a precisão do insumo; fazer o contrário faz o erro crescer a cada
ingrediente.

| Grandeza | Regra de declaração |
|---|---|
| Energia | inteiro, em kcal |
| Nutriente em gramas | abaixo de 0,5 g declara 0; até 10 g uma casa; acima, inteiro |
| Sódio | abaixo de 5 mg declara 0; até 140 mg em degraus de 5; acima, degraus de 10 |
| %VD | inteiro |

Açúcares totais e gorduras trans não têm valor diário estabelecido e mostram `—`.

> **Valores diários.** A tabela usada reflete a leitura da IN nº 75/2020 feita na
> construção do produto e **precisa ser conferida contra o texto vigente** por
> profissional habilitado antes de qualquer rótulo ir para impressão. Ela é um
> parâmetro em um lugar só, e cada rótulo emitido registra qual versão usou.

### Declaração frontal — RDC 429/2020

| Nutriente | Sólido (por 100 g) | Líquido (por 100 ml) |
|---|---|---|
| Açúcares adicionados | 15 g | 7,5 g |
| Gorduras saturadas | 6 g | 3 g |
| Sódio | 600 mg | 300 mg |

Valor **exatamente no limiar já leva selo**. O estado físico é obrigatório na
entrada e não é adivinhado pelo nome da preparação — a mesma receita pode levar
selo como creme e não levar como bebida.

A tela também avisa quando um nutriente está a menos de 10% do limiar sem
ultrapassá-lo: uma alteração pequena na receita coloca o selo na embalagem, e é
melhor a nutricionista saber disso antes de mandar a arte para impressão.

**Escopo.** A regra vale para alimento embalado na ausência do consumidor.
Preparação porcionada na frente de quem vai comer costuma ficar fora dela. O
produto calcula o selo sempre e deixa a decisão de aplicá-lo com quem assina —
calcular e não aplicar é reversível, o contrário não é.

> **Nota sobre o mockup.** O site desenha dois selos no purê de batata. Pelo
> cálculo da norma, nenhum se aplica: 2,8 g de gordura saturada e cerca de 300 mg
> de sódio por 100 g ficam abaixo dos limiares. O dado do site é ilustrativo; a
> regra implementada é a da RDC, e há um teste explícito para isso nos dois lados.

### Alergênicos — RDC 26/2015 e Lei 10.674/2003

A declaração é montada a partir dos insumos. Ninguém digita a frase: digitar é
onde o erro acontece, e um erro aqui é o mais grave que este produto pode cometer.

```
ALÉRGICOS: CONTÉM LEITE, OVOS E SOJA.
ALÉRGICOS: PODE CONTER AMENDOIM.
CONTÉM GLÚTEN.   ou   PODE CONTER GLÚTEN.   ou   NÃO CONTÉM GLÚTEN.
```

A frase de glúten aparece **sempre**, em um sentido ou no outro. "Pode conter"
nunca repete o que já está em "contém".

## Etiqueta e impressão

O layout é **semântico**, não uma lista de coordenadas: cabeçalho, título, campo,
destaque, separador, QR e rodapé. ZPL, CPCL e EPL posicionam por ponto; ESC/POS
imprime linha a linha e não tem coordenada nenhuma. Descrever a etiqueta pelo
significado é o que permite que o mesmo layout saia correto nos quatro dialetos.

| Dialeto | Modelos | Observação |
|---|---|---|
| ZPL II | Zebra ZD220 e compatíveis | Aceita UTF-8 com `^CI28` |
| ESC/POS | Elgin, Brother e a maior parte do mercado | Página de código CP850 |
| CPCL | Zebra ZQ220 e portáteis | Ponto a ponto, sem UTF-8 |
| EPL2 | Argox OS-214 e Zebra antigas | Fontes fixas, texto transliterado |

**Conferência antes de imprimir.** Etiqueta sem produto, lote, responsável,
unidade, validade coerente ou destino de QR não é enviada. Etiqueta incompleta é
pior que etiqueta nenhuma: ela parece registro e não sustenta autuação.

**Escape obrigatório.** `^`, `~` e `\` são metacaracteres do ZPL; aspa e barra
invertida terminam o campo de dado do EPL. Um produto chamado `Purê ^ especial`
não pode virar comando de impressora.

**Magnificação do QR** é calculada pelo tamanho do dado: a versão do QR cresce com
o conteúdo, e magnificação fixa produziria um código cortado — ilegível sem aviso
nenhum.

### Diferença assumida entre as plataformas

O catálogo de transportes **não é igual** nas duas implementações, e isso é
proposital:

- **Android** — Bluetooth clássico com perfil serial, USB e Wi-Fi.
- **iOS** — apenas Bluetooth LE e Wi-Fi. Acessório de terceiro só é alcançável por
  LE sem participação no programa MFi; o perfil serial clássico exige hardware
  licenciado pela Apple.

Prometer no iPhone um pareamento que o sistema não permite seria vender uma função
que trava na cozinha do cliente.

## Sincronização

O aparelho grava primeiro no banco local e sobe depois. É o requisito que
determina tudo o mais.

**Ordem de envio.** Entidades pai antes das filhas; dentro do mesmo nível, a mais
antiga primeiro. Subir uma resposta de visita antes da visita faz o servidor
recusar por chave estrangeira e o registro fica preso na fila.

**Espera entre tentativas.** Exponencial a partir de 2 segundos, com teto de 5
minutos. Depois de 8 tentativas a alteração é marcada como bloqueada e vira erro
visível, em vez de girar para sempre.

**Colapso.** Atualizações repetidas do mesmo registro de **cadastro** colapsam na
última. Registro de campo **nunca** colapsa: a sequência de medições de uma curva
de resfriamento é o próprio dado.

**Aceite parcial** é normal: o servidor pode recusar um registro por conflito de
versão e aceitar os outros trinta. Remover da fila só o que foi aceito é o que
evita perder registro de campo por causa de um vizinho problemático.

### Resolução de conflito

| Situação | Decisão |
|---|---|
| Visita, mesmo dono | Aceitar |
| Visita já encerrada por outra pessoa | Descartar a versão local |
| Visita aberta por outra pessoa | Perguntar — nunca mesclar |
| Registro de campo | Aceitar sempre; cada um é um evento próprio |
| Cadastro com versão base igual ou mais nova | Aceitar |
| Cadastro desatualizado | Perguntar |

Mesclar respostas de vistoria automaticamente significaria inventar um "conforme"
que ninguém marcou.

## Trilha de auditoria

Nada é apagado e nada é editado no lugar. Correção entra como versão nova
apontando para a anterior; a versão vigente é o último evento que ninguém
corrigiu. Ambas continuam consultáveis.

**Não existe método de apagar.** A ausência é intencional: uma API que permite
remover evento de auditoria acaba sendo usada, e aí a trilha inteira perde valor
probatório — que é exatamente o que o cliente está comprando.

Todo evento guarda autor, data, hora e, quando o aparelho permite, localização.

---

## O que ainda depende de validação profissional

Esta é a lista que precisa ser resolvida antes de o produto ir a produção. Nenhum
item abaixo é decisão de quem escreve código. O formulário para a RT conferir e
assinar cada regra, texto e prazo, com onde cada um aparece, está em
[`revisao-tecnica-rdc216.md`](revisao-tecnica-rdc216.md):

1. **Prazos de validade sugeridos** — os quatro valores da tabela de implantação.
2. **Valores diários de referência** — conferência da tabela da IN 75/2020 contra
   o texto vigente.
3. **Regras de arredondamento do rótulo** — confirmação dos degraus adotados.
4. **Escopo da declaração frontal** — se e quando ela se aplica a preparação de
   serviço de alimentação.
5. **Texto dos 48 itens do roteiro** — revisão por responsável técnico antes de
   virar checklist assinado.

O código está preparado para todos os cinco: cada um é um parâmetro em um lugar
só, e cada registro emitido guarda qual versão do parâmetro usou.
