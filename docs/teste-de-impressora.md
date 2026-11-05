# Teste de campo da impressão de etiquetas

Roteiro para a dona testar a etiqueta com um celular de verdade e uma impressora
de etiquetas de verdade, no Android e no iPhone. O CI confere os bytes que vão
para a impressora e o PDF, mas só uma etiqueta saindo do papel prova a letra, o
corte, o QR e a cola. Leva cerca de 1 hora por impressora.

## O que o app imprime

O mesmo lote sai por dois caminhos, com conteúdos um pouco diferentes:

| Caminho | Onde | Conteúdo | Código |
| --- | --- | --- | --- |
| **Térmica direta** | Android: Bluetooth clássico, USB e Wi-Fi (porta 9100). iPhone: Bluetooth LE e Wi-Fi | Unidade, produto, manipulação, validade em destaque, conservação, avisos do congelado, quantidade, lote, responsável, **QR** e normas. **Sem alérgicos** | `core/.../etiqueta/Layout.kt` (`LayoutPadrao.manipulado`) e os renderizadores ZPL, ESC/POS, CPCL e EPL |
| **PDF** | Android: diálogo de impressão do sistema. iPhone: AirPrint ou "Compartilhar o PDF" para o app da impressora | Unidade, produto, manipulação, validade, conservação, lote em destaque, responsável, avisos, **alérgicos** (quando a ficha traz) e normas. **Sem QR** | `core/.../etiqueta/EtiquetaEmPdf.kt`, `android/.../pdf/EtiquetaEmPdfNoAparelho.kt`, `ios/Saniflow/Pdf/EtiquetasEmPdf.swift` |

Tamanhos: rolo de 60 × 40 mm e de 100 × 50 mm (térmica e PDF) e folha A4 com 21
ou 14 etiquetas (só PDF). No iPhone, a térmica sempre monta a etiqueta de
60 × 40 mm, qualquer que seja o tamanho escolhido.

Impressoras do catálogo (`core/.../etiqueta/Dialetos.kt`):

| Modelo | Linguagem | Conexão | Android | iPhone |
| --- | --- | --- | --- | --- |
| Zebra ZD220 | ZPL | USB, Wi-Fi | Sim | Só Wi-Fi |
| Zebra ZQ220 | CPCL | Bluetooth clássico | Sim | Não (o iPhone não fala Bluetooth clássico) |
| Argox OS-214 plus | EPL | USB | Sim (USB OTG) | Não |
| Brother RJ-2050 | ESC/POS | Bluetooth clássico e LE | Sim | Sim (LE) |
| Elgin L42 Pro (não homologada) | EPL (PPLB) | USB, Wi-Fi | Sim | Só Wi-Fi |
| Outra impressora | A linguagem escolhida no manual dela | Bluetooth, Wi-Fi | Sim | Bluetooth LE ou Wi-Fi |

Sem impressora térmica, o PDF numa impressora comum (folha A4 de etiquetas
adesivas) cobre o mesmo fluxo.

## Antes de começar

1. **Aparelhos:** um Android (8 ou mais novo) e um iPhone com o app instalado
   (teste interno do Play e TestFlight) e a conta de verdade (não a
   demonstração). Anote modelo e versão do sistema de cada um.
2. **Impressora:** carregada, com o rolo do tamanho que vai testar e, para Wi-Fi,
   na mesma rede do celular. Imprima a folha de configuração dela (manual) e
   anote o IP e a linguagem (ZPL, EPL, CPCL ou ESC/POS).
3. **No portal**, na unidade de teste, cadastre (ou confira que existem):
   - um produto **resfriado** com prazo de **3 dias**;
   - um produto **congelado** com prazo de **90 dias** e regra de
     **descongelamento de 72 horas**;
   - um produto **ambiente** com prazo de **4 horas**;
   - um produto com nome **comprido**, por exemplo `Molho de tomate rústico com manjericão fresco`;
   - um produto com **caracteres especiais** no nome: `Purê ^ especial ~ ção \ teste`;
   - um produto com **ficha técnica** cujos insumos têm alérgicos: um insumo que
     **contém leite e trigo** e outro que **pode conter amendoim**.
4. **Responsável:** entre com uma conta que tenha registro profissional
   cadastrado (por exemplo, `CRN-3 12345`), para conferir a linha do responsável.
5. Deixe um celular **sem o app** à mão para ler o QR.

## Parte 1: configurar a impressora

**Android:** Mais > Impressoras.

1. Bluetooth: pareie a impressora nas configurações do Android antes. No app,
   toque em **Procurar impressoras pareadas** e escolha a sua. Wi-Fi: informe o
   IP (porta 9100 é a padrão). USB: ligue pelo cabo OTG.
2. Confira se o app reconheceu o modelo e a linguagem. Para "Outra impressora",
   escolha a linguagem do manual.
3. Toque em **Imprimir teste**. Se sair texto solto ou papel em branco, a
   linguagem está errada: troque e repita.

**iPhone:** Mais > Impressoras.

1. Bluetooth LE: toque em **Procurar impressoras** e escolha a sua. Wi-Fi:
   informe o IP e toque em **Guardar impressora de rede**.
2. Confira o modelo e a linguagem e imprima a etiqueta de teste.

## Parte 2: o que imprimir

Para cada linha, siga o caminho e confira a etiqueta com a lista da Parte 3.

| # | Aparelho | Caminho no app | O que fazer |
| --- | --- | --- | --- |
| P1 | Android | Produção (Etiquetar) | 1 etiqueta de cada produto do passo 3 (resfriado, congelado, ambiente, comprido, especiais, com alérgicos), tamanho 60 × 40, **Imprimir** na térmica |
| P2 | Android | Produção | O produto resfriado com **3 etiquetas**, tamanho 100 × 50, na térmica |
| P3 | Android | Produção | Os mesmos produtos de P1, **Gerar PDF**, imprimir pelo diálogo do Android (60 × 40 e uma vez em folha A4 de 21) |
| P4 | Android | Validades | **Reimprimir vários lotes**: escolha 3 lotes de P1, motivo "Etiqueta descolou", 2 cópias, na térmica |
| P5 | Android | Validades | Os mesmos 3 lotes com **Gerar PDF** |
| P6 | Android | Validades > um lote > rastreio | Reimprimir a etiqueta de 1 lote |
| P7 | iPhone | Produção (Etiquetar) | Igual a P1, na térmica (Bluetooth LE ou Wi-Fi) |
| P8 | iPhone | Produção | Igual a P1 em **PDF** pelo AirPrint e, se a impressora tiver app próprio, por **Compartilhar o PDF das etiquetas** |
| P9 | iPhone | Validades | **Selecionar** 3 lotes, **Reimprimir**, motivo e cópias, na térmica e depois em PDF |
| P10 | Os dois | Durante uma impressão de 10 etiquetas na térmica | Desligue a impressora no meio e ligue de novo. Retome a fila (iPhone: **Retomar impressão**; Android: pela notificação ou pela tela da impressão): tem de continuar de onde parou, sem repetir as que saíram. Anote o que a tela mostrou |

## Parte 3: o que conferir em cada etiqueta

Para cada item, marque OK ou descreva o problema. Compare com o rastreio do lote
no app (Validades > o lote).

| # | Item | Como deve sair |
| --- | --- | --- |
| C1 | Unidade | `UN. NOME DA UNIDADE` no topo (térmica) ou o nome da unidade (PDF) |
| C2 | Produto | Em maiúsculas, o maior texto. Nome comprido quebra em até 2 linhas e corta com `…`, sem invadir a linha de baixo |
| C3 | Manipulação | `DD/MM/AAAA · HH:MM`, a hora em que o lote foi registrado. Congelado: o rótulo é `CONGELADO EM` |
| C4 | Validade | Resfriado (3 dias) e congelado (90 dias): só a data, `DD/MM/AAAA`, contada do dia da manipulação. Ambiente (4 horas): data e hora exatas, 4 horas depois da manipulação. Em destaque na térmica: leia de 1 metro |
| C5 | Conservação | Térmica: `RESFRIADO 0 A 5°C`, `CONGELADO −18°C`, `TEMPERATURA AMBIENTE`. PDF: `RESFRIADO 0 A 5 °C`, `CONGELADO -18 °C OU MENOS`. O sinal de grau e o de menos aparecem (não viram `?` nem quadradinho) |
| C6 | Avisos do congelado | Térmica: `APÓS DESCONG. 72 H EM 0 A 5 °C` e `ATENÇÃO NÃO RECONGELAR`. PDF: `APÓS DESCONGELAR: 72 H EM 0 A 5 °C.` e `NÃO RECONGELAR.` |
| C7 | Lote | `L-DDMM-NN` (dia e mês da manipulação e o número do dia), igual ao do rastreio. Na reimpressão, o mesmo código da etiqueta original |
| C8 | Quantidade | Térmica: `QTD. DO LOTE` com a quantidade do lote |
| C9 | Responsável | `A. SOBRENOME · CRN-3 12345` (inicial, sobrenome e registro) |
| C10 | Alérgicos (só PDF) | Produto com a ficha do passo 3: `ALÉRGICOS: CONTÉM LEITE E TRIGO.`, `ALÉRGICOS: PODE CONTER AMENDOIM.` e `CONTÉM GLÚTEN.`. Produto sem ficha: nenhuma linha de alérgico. Na térmica não sai linha de alérgico (anote se isso é aceitável para a cozinha) |
| C11 | Normas | `RDC 216/2004`; unidade em SP: `RDC 216/2004 · CVS 5/2013` |
| C12 | QR (só térmica) | Com a câmera do celular sem o app: abre `https://app.bopra.com.br/l/...` no navegador com o resumo do lote certo. No iPhone com o app: abre o rastreio do lote no app. Leia o QR também com a etiqueta colada num pote curvo e depois de 1 dia na câmara fria |
| C13 | Caracteres especiais | O produto `Purê ^ especial ~ ção \ teste` sai com o nome legível e **não** dispara comando na impressora (etiqueta cortada no meio, papel avançando sem parar ou texto de comando impresso são falha). Na EPL e na CPCL os acentos podem sair sem acento (`PURE`, `CAO`): anote se fica legível |
| C14 | Tamanho e corte | A etiqueta cabe no rolo (60 × 40 ou 100 × 50) sem cortar margem; uma etiqueta por etiqueta do rolo, sem pular nem sobrepor. No iPhone com rolo de 100 × 50, anote como sai a etiqueta (o app monta a de 60 × 40) |
| C15 | Cópias e histórico | Saem exatamente as cópias pedidas. No rastreio do lote, o histórico mostra a impressão e a reimpressão com o motivo e a contagem |
| C16 | Legibilidade e cola | Letra nítida, sem falha da cabeça de impressão; a validade se lê de 1 metro; a etiqueta fica colada depois de 1 dia na câmara fria e no freezer (se o rolo não for próprio para frio, anote) |
| C17 | PDF no tamanho do rolo | No PDF de 60 × 40 e 100 × 50, cada etiqueta é uma página do tamanho dela; na impressora comum, a folha A4 de 21 ou 14 bate com as etiquetas adesivas da folha |

## Parte 4: resultados

Preencha uma linha por caminho testado. Na coluna "Problemas", use o número do
item (C1 a C17) e descreva. Fotografe cada etiqueta ao lado de uma régua e guarde
as fotos junto deste registro.

| Data | Caminho (P1 a P10) | Aparelho e sistema | Impressora (modelo, linguagem, conexão) | Rolo / folha | Resultado (OK / falha) | Problemas | Foto |
| --- | --- | --- | --- | --- | --- | --- | --- |
| | P1 | | | | | | |
| | P2 | | | | | | |
| | P3 | | | | | | |
| | P4 | | | | | | |
| | P5 | | | | | | |
| | P6 | | | | | | |
| | P7 | | | | | | |
| | P8 | | | | | | |
| | P9 | | | | | | |
| | P10 | | | | | | |

## Depois do teste

- Mande a tabela e as fotos para quem cuida do código. Cada problema vira
  correção nas duas plataformas (`ferramentas/conferir-etiqueta.py` confere que
  Kotlin e Swift continuam iguais).
- Impressora que imprimiu certo do começo ao fim pode entrar como homologada no
  catálogo (`ModeloDeImpressora` em `core/.../etiqueta/Dialetos.kt`). A Elgin
  L42 Pro só sai de "não homologada" depois desse teste.
- As diferenças entre a térmica e o PDF (grafia da conservação, alérgicos só no
  PDF, QR só na térmica) estão também no formulário da RT
  ([revisao-tecnica-rdc216.md](revisao-tecnica-rdc216.md), seção C): a decisão
  sobre a redação é dela.
