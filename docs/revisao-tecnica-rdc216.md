# Revisão técnica das regras sanitárias do Bopra

Formulário para a nutricionista responsável técnica (ou outro profissional
habilitado) conferir cada regra, texto e prazo sanitário que o Bopra usa, antes
de o sistema ser vendido. Ele parte de `docs/regras-de-dominio.md`, que explica
o porquê de cada regra, e lista o que a pessoa vê nas telas e nas etiquetas.

**Versão revisada:** código de 05/11/2026 (commit em que este arquivo foi
gerado). Os itens do roteiro e os limites do Plano APPCC foram copiados das
fontes abaixo, sem reescrever:

| Conteúdo | Fonte única no código |
| --- | --- |
| Roteiro de visita RDC 216 (48 itens) | `core/src/main/kotlin/br/com/saniflow/core/checklist/RoteiroRdc216.kt`, copiado para o iOS (`ios/SaniflowKit/.../RoteiroRdc216.swift`) e para a API (`api/src/roteiros.js`) |
| Prazos sugeridos de validade | `core/.../validade/RegraDeValidade.kt` (e o espelho Swift) |
| Plano APPCC: etapas, limites, avisos | `site/portal/dados/appcc.json` (portal e apps leem o mesmo arquivo) |
| Manual de Boas Práticas e POPs | `site/portal/dados/boas-praticas.json` |
| Treinamentos e catálogo de legislação | `site/portal/dados/treinamentos.json`, `site/portal/dados/legislacao.json` |
| Etiqueta | `core/.../etiqueta/` (Layout, EtiquetaEmPdf, TextosDaEtiqueta) e o espelho Swift |
| Rotulagem nutricional | `core/.../rotulagem/` (ValoresDiarios, TabelaNutricional, DeclaracaoFrontal) |

## Como preencher

- Em cada linha, marque **sim** se estiver correto como está, ou **não** e
  escreva em "Corrigir para" o texto, o valor ou a norma certa.
- Se a regra depender do estado ou do município, escreva qual norma prevalece
  e para quais UFs. Hoje o sistema só conhece a regra federal e a de São Paulo.
- Pode imprimir este arquivo (ou exportar em PDF) e devolver assinado, ou
  responder no próprio arquivo e assinar a última seção.
- A correção volta para o código no mesmo lugar, nas duas plataformas, e cada
  etiqueta e cada relatório emitidos depois guardam a versão nova.

---

## A. Prazos de validade sugeridos

Aplicados quando a unidade ainda não cadastrou o prazo do produto. A tela de
cadastro e a etiqueta mostram o aviso de "regra não confirmada" até alguém
habilitado confirmar o prazo do produto.

| # | Conservação | Prazo sugerido | Como conta | Onde aparece | Correto? | Corrigir para |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | Congelado | 90 dias | Da manipulação; vence às 23:59 do último dia | Cadastro do produto, Etiquetar e etiqueta (apps), Etiquetas (portal) | ☐ sim ☐ não | |
| A2 | Resfriado | 3 dias | Da manipulação; vence às 23:59 do último dia | Idem | ☐ sim ☐ não | |
| A3 | Temperatura ambiente | 4 horas | Da manipulação, na hora exata | Idem | ☐ sim ☐ não | |
| A4 | Descongelamento | 24 horas | Do fim do descongelamento, na hora exata; o produto não recupera o prazo de congelado | Idem | ☐ sim ☐ não | |
| A5 | Limite federal do resfriado | 5 dias a 4 °C | O Plano APPCC avisa quando o prazo cadastrado passa disso (RDC 216/2004, item 4.8.17) | Plano APPCC (portal) | ☐ sim ☐ não | |
| A6 | Limite de SP para pós-cocção resfriado | 3 dias | O Plano APPCC usa este limite nas unidades de SP (CVS 5/2013 art. 34; CVS 3/2026 art. 44) | Plano APPCC (portal) | ☐ sim ☐ não | |

## B. Semáforo e alertas de validade

| # | Regra | Valor | Onde aparece | Correto? | Corrigir para |
| --- | --- | --- | --- | --- | --- |
| B1 | Vencido | Vencimento igual ou anterior a agora | Validades (apps e portal), início | ☐ sim ☐ não | |
| B2 | "Vence em 48h" | Menos de 48 horas restantes | Idem | ☐ sim ☐ não | |
| B3 | "Vence em 7 dias" | Menos de 168 horas restantes | Idem | ☐ sim ☐ não | |
| B4 | Alertas no aparelho | D-7, D-3, D-1 e no dia; um aviso por degrau e por lote; lote vencido cobra a baixa uma vez | Notificações dos apps | ☐ sim ☐ não | |
| B5 | E-mail "Validades do dia" | Uma vez por dia, a partir das 7h de Brasília, com lotes vencendo até amanhã ou vencidos, para RT e nutricionistas | E-mail | ☐ sim ☐ não | |

## C. Etiqueta do manipulado

O mesmo lote sai por dois caminhos: **impressora térmica** (Bluetooth, Wi-Fi ou
USB, com QR) e **PDF** (impressora do sistema ou AirPrint, sem QR). Base citada no
código: RDC 216/2004, item 4.8.15, e CVS 5/2013.

| # | O que sai | Texto na térmica | Texto no PDF | Correto? | Corrigir para |
| --- | --- | --- | --- | --- | --- |
| C1 | Campos obrigatórios | Produto, manipulação, validade, conservação, lote, responsável e QR; sem algum deles a impressão é barrada | Os mesmos, sem QR | ☐ sim ☐ não | |
| C2 | Ordem | Unidade, produto, manipulação, validade (em destaque), conservação, avisos, quantidade, lote, responsável, QR, normas | Unidade, produto, manipulação, validade, conservação, lote (em destaque), responsável, avisos, alérgicos, normas | ☐ sim ☐ não | |
| C3 | Conservação: congelado | `CONGELADO −18°C` | `CONGELADO -18 °C OU MENOS` | ☐ sim ☐ não | |
| C4 | Conservação: resfriado | `RESFRIADO 0 A 5°C` | `RESFRIADO 0 A 5 °C` | ☐ sim ☐ não | |
| C5 | Conservação: ambiente | `TEMPERATURA AMBIENTE` | `TEMPERATURA AMBIENTE` | ☐ sim ☐ não | |
| C6 | Conservação: descongelamento | `EM DESCONGELAMENTO 0 A 5°C` | `EM DESCONGELAMENTO 0 A 5 °C` | ☐ sim ☐ não | |
| C7 | Rótulos das datas | Congelado: `CONGELADO EM` e `VALIDADE`; descongelamento: `INÍCIO DESCONG.` e `CONSUMIR ATÉ`; demais: `MANIPULAÇÃO` e `VALIDADE` | Iguais | ☐ sim ☐ não | |
| C8 | Aviso do congelado | `APÓS DESCONG. 72 H EM 0 A 5 °C` (prazo da regra de descongelamento do produto) e `ATENÇÃO NÃO RECONGELAR` | `APÓS DESCONGELAR: 72 H EM 0 A 5 °C.` e `NÃO RECONGELAR.` | ☐ sim ☐ não | |
| C9 | Validade | Prazo em dias: só a data; prazo em horas: data e hora | Igual | ☐ sim ☐ não | |
| C10 | Responsável | `A. RIBEIRO · CRN-3 12345` (inicial, sobrenome e registro) | Igual | ☐ sim ☐ não | |
| C11 | Alérgicos | **Não sai na térmica** | `ALÉRGICOS: CONTÉM ...`, `ALÉRGICOS: PODE CONTER ...` e a frase do glúten, só quando a ficha técnica traz o dado (redação citada: RDC 727/2022) | ☐ sim ☐ não | |
| C12 | Normas no rodapé | `RDC 216/2004`; unidade de SP: `RDC 216/2004 · CVS 5/2013` | Igual | ☐ sim ☐ não | |
| C13 | QR | Abre o resumo do lote em `https://app.bopra.com.br/l/<lote>` | Não há | ☐ sim ☐ não | |

> Para revisar: C3 a C6 e C8 têm grafia diferente entre a térmica e o PDF, e
> C11 só existe no PDF. Diga qual redação vale para as duas. A partir de
> 01/02/2027, as unidades de SP passam a seguir a CVS 3/2026 (C12).

## D. Alergênicos

| # | Regra | Valor | Onde aparece | Correto? | Corrigir para |
| --- | --- | --- | --- | --- | --- |
| D1 | Lista de alergênicos | Trigo, centeio, cevada, aveia, triticale, crustáceos, ovos, peixes, amendoim, soja, leite, amêndoa, avelã, castanha-de-caju, castanha-do-brasil, macadâmia, nozes, pecã, pistache, pinoli, castanhas, látex natural | Insumos, fichas técnicas, matriz de alergênicos, página pública do QR | ☐ sim ☐ não | |
| D2 | Frases | `ALÉRGICOS: CONTÉM LEITE, OVOS E SOJA.`, `ALÉRGICOS: PODE CONTER AMENDOIM.`; "pode conter" nunca repete o que já está em "contém" | Etiqueta em PDF, matriz, ficha | ☐ sim ☐ não | |
| D3 | Glúten | `CONTÉM GLÚTEN.` ou `PODE CONTER GLÚTEN.` quando há trigo, centeio, cevada, aveia ou triticale | Idem | ☐ sim ☐ não | |
| D4 | Ausência de dado | Sem ficha ou sem insumo cadastrado, nenhuma frase: a etiqueta não afirma ausência de alérgico (e não escreve `NÃO CONTÉM GLÚTEN`) | Idem | ☐ sim ☐ não | |
| D5 | Norma citada | `docs/regras-de-dominio.md` cita a RDC 26/2015 e a Lei 10.674/2003; o código da etiqueta cita a RDC 727/2022 | Documentação e código | ☐ sim ☐ não | |

## E. Temperaturas dos equipamentos

Faixas padrão de um equipamento novo (`FaixaTemperatura` no núcleo). A unidade
pode trocar a faixa de cada equipamento.

| # | Equipamento | Faixa padrão | Correto? | Corrigir para |
| --- | --- | --- | --- | --- |
| E1 | Congelador | −22 °C a −18 °C | ☐ sim ☐ não | |
| E2 | Câmara fria | 2 °C a 6 °C | ☐ sim ☐ não | |
| E3 | Geladeira | 2 °C a 6 °C | ☐ sim ☐ não | |
| E4 | Balcão quente | 60 °C ou mais | ☐ sim ☐ não | |
| E5 | Balcão frio | até 10 °C | ☐ sim ☐ não | |
| E6 | Leitura fora da faixa | Sem ação corretiva é pendência; e-mail de alerta para RT e nutricionistas em até 1 minuto | ☐ sim ☐ não | |
| E7 | Frequência | Medição por turno: medir de manhã não dispensa a leitura da tarde | ☐ sim ☐ não | |

> Para revisar: E2 e E3 vão até 6 °C, mas o Plano APPCC (seção G) usa "abaixo
> de 5 °C" para refrigeração (RDC 216/2004, item 4.8.15) e a etiqueta diz
> "0 a 5 °C". Diga qual faixa vale.

## F. Resfriamento

| # | Regra | Valor | Onde aparece | Correto? | Corrigir para |
| --- | --- | --- | --- | --- | --- |
| F1 | Critério do processo | De 60 °C a 10 °C em até 2 h; depois abaixo de 5 °C ou a −18 °C | Plano APPCC; alvo e limite definidos em cada processo | ☐ sim ☐ não | |
| F2 | Progresso | Medido pela queda de temperatura, não pelo relógio | Temperaturas → resfriamento (apps) | ☐ sim ☐ não | |
| F3 | Projeção | Taxa média entre a primeira e a última leitura, para avisar cedo que vai estourar | Idem, e Live Activity no iPhone | ☐ sim ☐ não | |
| F4 | Situações | Em andamento, concluído no prazo, concluído fora do prazo e estourado | Idem | ☐ sim ☐ não | |

## G. Plano APPCC: limites críticos por etapa

Copiados de `site/portal/dados/appcc.json` (versão de 28/10/2026). O plano é
gerado a partir das fichas, dos equipamentos e dos produtos de cada unidade, e
só vale depois de validado e assinado pela RT.

| Etapa | Limite ou critério | Valor | Fonte citada | Correto? | Corrigir para |
| --- | --- | --- | --- | --- | --- |
| Recebimento de refrigerados | Conferir a temperatura das matérias-primas que exigem condição especial e recusar embalagem não íntegra. | conforme o rótulo ou o fabricante | RDC 216/2004 (Anvisa), item 4.7.3 | ☐ sim ☐ não | |
| Recebimento de refrigerados | Prazo de validade. | dentro da validade | RDC 216/2004 (Anvisa), item 4.7.5 | ☐ sim ☐ não | |
| Recebimento de refrigerados | Pescados refrigerados. | 2 a 3 °C ou conforme o fabricante | Portarias CVS 5/2013 e CVS 3/2026 (SP), CVS 5/2013 art. 24; CVS 3/2026 art. 30 | ☐ sim ☐ não | |
| Recebimento de refrigerados | Carnes e derivados refrigerados. | 4 a 7 °C ou conforme o fabricante | Portarias CVS 5/2013 e CVS 3/2026 (SP), CVS 5/2013 art. 24; CVS 3/2026 art. 30 | ☐ sim ☐ não | |
| Recebimento de refrigerados | Demais refrigerados. | 4 a 10 °C ou conforme o fabricante | Portarias CVS 5/2013 e CVS 3/2026 (SP), CVS 5/2013 art. 24; CVS 3/2026 art. 30 | ☐ sim ☐ não | |
| Recebimento de refrigerados | Preparações com pescado cru ou carne crua. | 0 a 5 °C ou conforme o fabricante | Portaria CVS 3/2026 (SP), art. 30 | ☐ sim ☐ não | |
| Recebimento de refrigerados | Alimentos recebidos aquecidos. | acima de 60 °C | Portaria CVS 3/2026 (SP), art. 30 | ☐ sim ☐ não | |
| Recebimento de congelados | Conferir a temperatura na recepção. | conforme o rótulo ou o fabricante | RDC 216/2004 (Anvisa), item 4.7.3 | ☐ sim ☐ não | |
| Recebimento de congelados | Congelados. | -12 °C ou menos, ou conforme o fabricante | Portarias CVS 5/2013 e CVS 3/2026 (SP), CVS 5/2013 art. 24; CVS 3/2026 art. 30 | ☐ sim ☐ não | |
| Recebimento de congelados | Sem sinal de descongelamento ou recongelamento (amolecimento, cristais de gelo, líquido acumulado, embalagem molhada). | nenhum sinal | Portaria CVS 3/2026 (SP), art. 29 | ☐ sim ☐ não | |
| Recebimento de secos (temperatura ambiente) | Embalagem primária íntegra; produto inspecionado e aprovado na recepção. | embalagem íntegra | RDC 216/2004 (Anvisa), item 4.7.3 | ☐ sim ☐ não | |
| Recebimento de secos (temperatura ambiente) | Prazo de validade. | dentro da validade | RDC 216/2004 (Anvisa), item 4.7.5 | ☐ sim ☐ não | |
| Armazenamento refrigerado | Alimento preparado conservado sob refrigeração. | abaixo de 5 °C | RDC 216/2004 (Anvisa), itens 4.8.15 e 4.8.16 | ☐ sim ☐ não | |
| Armazenamento refrigerado | Prazo do preparado refrigerado a 4 °C; reduzir quando entre 4 e 5 °C. | até 5 dias | RDC 216/2004 (Anvisa), item 4.8.17 | ☐ sim ☐ não | |
| Armazenamento refrigerado | Alimentos pós-cocção (exceto pescados), sem orientação do fabricante. | até 4 °C por até 3 dias | Portarias CVS 5/2013 e CVS 3/2026 (SP), CVS 5/2013 art. 34; CVS 3/2026 art. 44 | ☐ sim ☐ não | |
| Armazenamento refrigerado | Pescado cru manipulado / pescado pós-cocção. | até 2 °C; 3 dias / 1 dia | Portarias CVS 5/2013 e CVS 3/2026 (SP), CVS 5/2013 art. 34; CVS 3/2026 art. 44 | ☐ sim ☐ não | |
| Armazenamento refrigerado | Carnes cruas temperadas, moídas ou em espeto. | até 4 °C por até 2 dias | Portaria CVS 3/2026 (SP), art. 44 | ☐ sim ☐ não | |
| Armazenamento refrigerado | Maionese e misturas com maionese. | até 4 °C por até 2 dias | Portaria CVS 3/2026 (SP), art. 44 | ☐ sim ☐ não | |
| Armazenamento refrigerado | Temperatura dos equipamentos medida e registrada. | no mínimo 2 vezes ao dia | Portaria CVS 3/2026 (SP), art. 48 | ☐ sim ☐ não | |
| Armazenamento congelado | Alimento preparado congelado depois do resfriamento. | -18 °C ou menos | RDC 216/2004 (Anvisa), item 4.8.16 | ☐ sim ☐ não | |
| Armazenamento congelado | Prazo conforme a temperatura, sem orientação do fabricante. | 0 a -5 °C: 10 dias; -6 a -10 °C: 20 dias; -11 a -18 °C: 30 dias; abaixo de -18 °C: 90 dias | Portarias CVS 5/2013 e CVS 3/2026 (SP), CVS 5/2013 art. 34; CVS 3/2026 art. 44 | ☐ sim ☐ não | |
| Armazenamento congelado | Descartar produto com sinal de descongelamento ou recongelamento. | nenhum sinal | Portaria CVS 3/2026 (SP), art. 47 | ☐ sim ☐ não | |
| Armazenamento seco (temperatura ambiente) | Produtos sobre estrados ou prateleiras, afastados do piso, da parede e do forro, e separados de produtos de limpeza. | conforme o Manual de Boas Práticas | RDC 216/2004 (Anvisa), itens 4.7.6 e 4.7.7 | ☐ sim ☐ não | |
| Armazenamento seco (temperatura ambiente) | Produtos afastados de paredes e forro. | 10 cm das paredes e 60 cm do forro | Portaria CVS 3/2026 (SP), art. 33 | ☐ sim ☐ não | |
| Armazenamento seco (temperatura ambiente) | Produto tirado da embalagem original identificado (nome, fornecedor, validade depois de aberto, data da transferência). | etiqueta completa | Portaria CVS 3/2026 (SP), art. 37 | ☐ sim ☐ não | |
| Descongelamento | Descongelar sob refrigeração, ou em micro-ondas quando a cocção for imediata; não recongelar. | abaixo de 5 °C | RDC 216/2004 (Anvisa), itens 4.8.13 e 4.8.14 | ☐ sim ☐ não | |
| Descongelamento | Proibido descongelar em temperatura ambiente. | abaixo de 5 °C | Portaria CVS 5/2013 (SP), art. 37 | ☐ sim ☐ não | |
| Descongelamento | Aceita também forno de convecção com cocção imediata; identificar produto, data de início e validade. | abaixo de 5 °C | Portaria CVS 3/2026 (SP), art. 53 | ☐ sim ☐ não | |
| Higienização de hortifrúti consumido cru | Alimento consumido cru higienizado com produto regularizado, aplicado sem deixar resíduo. | produto regularizado, uso conforme o rótulo | RDC 216/2004 (Anvisa), item 4.8.19 | ☐ sim ☐ não | |
| Higienização de hortifrúti consumido cru | Imersão em solução clorada e enxágue com água potável. | 15 a 30 min; 10 mL de hipoclorito de sódio a 2,0-2,5% por litro | Portaria CVS 5/2013 (SP), art. 39 | ☐ sim ☐ não | |
| Higienização de hortifrúti consumido cru | Remoção mecânica em água corrente, desinfecção com produto regularizado na Anvisa conforme o fabricante e enxágue. | conforme o fabricante do desinfetante | Portaria CVS 3/2026 (SP), art. 57 | ☐ sim ☐ não | |
| Cocção | Todas as partes do alimento; combinações menores de tempo e temperatura só se validadas. | 70 °C ou mais | RDC 216/2004 (Anvisa), item 4.8.8 | ☐ sim ☐ não | |
| Cocção | Centro geométrico; outras combinações de tempo e temperatura se seguras. | 74 °C ou mais | Portaria CVS 5/2013 (SP), art. 41 | ☐ sim ☐ não | |
| Cocção | Centro geométrico; outras combinações se seguras. | 75 °C ou mais | Portaria CVS 3/2026 (SP), art. 59 | ☐ sim ☐ não | |
| Cocção | Óleo de fritura; descartar com alteração de cor, cheiro, espuma ou fumaça. | até 180 °C | RDC 216/2004 (Anvisa), item 4.8.11 | ☐ sim ☐ não | |
| Resfriamento | Reduzir a temperatura do alimento preparado; depois conservar sob refrigeração ou congelar. | de 60 °C a 10 °C em até 2 h; depois abaixo de 5 °C ou a -18 °C | RDC 216/2004 (Anvisa), item 4.8.16 | ☐ sim ☐ não | |
| Resfriamento | Mesmo critério. | de 60 °C a 10 °C em até 2 h | Portarias CVS 5/2013 e CVS 3/2026 (SP), CVS 5/2013 art. 45; CVS 3/2026 art. 67 | ☐ sim ☐ não | |
| Reaquecimento | A RDC 216/2004 não fixa temperatura de reaquecimento; por coerência, aplicar ao menos o limite de cocção. | 70 °C ou mais em todas as partes | RDC 216/2004 (Anvisa), item 4.8.8, por analogia | ☐ sim ☐ não | |
| Reaquecimento | Todas as partes do alimento. | 75 °C ou mais | Portaria CVS 3/2026 (SP), art. 68 | ☐ sim ☐ não | |
| Porcionamento e manipulação depois da cocção | Perecível exposto à temperatura ambiente só pelo tempo mínimo necessário. | tempo mínimo | RDC 216/2004 (Anvisa), item 4.8.5 | ☐ sim ☐ não | |
| Porcionamento e manipulação depois da cocção | Manipulação de perecível de origem animal em área climatizada ou, na falta, em ambiente. | até 16 °C por até 2 h por lote, ou ambiente por até 30 min por lote | Portaria CVS 3/2026 (SP), art. 55 | ☐ sim ☐ não | |
| Manutenção e distribuição a quente | Conservação a quente. | acima de 60 °C por no máximo 6 h | RDC 216/2004 (Anvisa), item 4.8.15 | ☐ sim ☐ não | |
| Manutenção e distribuição a quente | Distribuição de quentes. | 60 °C ou mais por até 6 h; abaixo de 60 °C por até 1 h | Portarias CVS 5/2013 e CVS 3/2026 (SP), CVS 5/2013 art. 47; CVS 3/2026 art. 60 | ☐ sim ☐ não | |
| Manutenção e distribuição a quente | Água do balcão térmico, trocada todo dia. | 80 a 90 °C | Portaria CVS 5/2013 (SP), art. 48 | ☐ sim ☐ não | |
| Manutenção e distribuição a quente | Registro da temperatura dos alimentos expostos. | no início e a cada 2 h até o fim da distribuição | Portaria CVS 3/2026 (SP), art. 73 | ☐ sim ☐ não | |
| Manutenção e distribuição fria | Equipamento de exposição sob temperatura controlada, monitorado (a RDC não fixa valor para exposição fria). | monitoramento regular | RDC 216/2004 (Anvisa), item 4.10.3 | ☐ sim ☐ não | |
| Manutenção e distribuição fria | Distribuição de frios. | até 10 °C por até 4 h; entre 10 e 21 °C por até 2 h | Portarias CVS 5/2013 e CVS 3/2026 (SP), CVS 5/2013 art. 47; CVS 3/2026 art. 60 | ☐ sim ☐ não | |
| Manutenção e distribuição fria | Preparações com pescado ou carne crua (sushi, carpaccio). | até 5 °C por até 2 h | Portaria CVS 3/2026 (SP), art. 60 | ☐ sim ☐ não | |
| Manutenção e distribuição fria | Registro da temperatura dos alimentos expostos. | no início e a cada 2 h | Portaria CVS 3/2026 (SP), art. 73 | ☐ sim ☐ não | |
| Transporte de refeições prontas | Temperatura do alimento preparado monitorada da distribuição até a entrega. | monitoramento obrigatório | RDC 216/2004 (Anvisa), item 4.9.2 | ☐ sim ☐ não | |
| Transporte de refeições prontas | Espera, transporte e distribuição somados dentro dos limites de quentes e frios. | quentes a 60 °C ou mais até 6 h; frios até 10 °C até 4 h | Portarias CVS 5/2013 e CVS 3/2026 (SP), CVS 5/2013 art. 47; CVS 3/2026 art. 60 | ☐ sim ☐ não | |
| Sobras | Prazo do preparado refrigerado a 4 °C. | até 5 dias | RDC 216/2004 (Anvisa), item 4.8.17 | ☐ sim ☐ não | |
| Sobras | Pós-cocção refrigerado, sem orientação do fabricante. | até 4 °C por até 3 dias | Portarias CVS 5/2013 e CVS 3/2026 (SP), CVS 5/2013 art. 34; CVS 3/2026 art. 44 | ☐ sim ☐ não | |
| Sobras | Doação de sobras só quando o tempo de exposição não passou e as temperaturas foram mantidas. | dentro dos limites de distribuição | Portaria CVS 3/2026 (SP), art. 86 | ☐ sim ☐ não | |

| Uso do equipamento | Limite usado no plano | Correto? | Corrigir para |
| --- | --- | --- | --- |
| Congelamento | alimento congelado a -18 °C ou menos (RDC 216/2004, item 4.8.16) | ☐ sim ☐ não | |
| Manutenção a quente | conservação a quente acima de 60 °C (RDC 216/2004, item 4.8.15) | ☐ sim ☐ não | |
| Exposição fria | distribuição de frios até 10 °C (Portarias CVS 5/2013 e CVS 3/2026) | ☐ sim ☐ não | |
| Refrigeração | alimento preparado sob refrigeração abaixo de 5 °C (RDC 216/2004, item 4.8.15) | ☐ sim ☐ não | |

| # | Texto geral do plano | Correto? | Corrigir para |
| --- | --- | --- | --- |
| G1 | Guardar os registros por no mínimo 30 dias a partir da data de preparo (RDC 216/2004, item 4.11.3); a RT pode definir prazo maior. | ☐ sim ☐ não | |
| G2 | Revisar o plano a cada 12 meses e sempre que mudar cardápio, equipamento, fornecedor ou processo. | ☐ sim ☐ não | |
| G3 | São Paulo: a Portaria CVS 3/2026 substitui a CVS 5/2013 a partir de 01/02/2027 (adiamento da Portaria CVS 9/2026); até 31/01/2027 vale a CVS 5/2013. | ☐ sim ☐ não | |
| G4 | A RT decide a classificação de PCC, os limites críticos, as ações corretivas e a verificação; legislação estadual ou municipal mais restritiva prevalece. | ☐ sim ☐ não | |

## H. Roteiro de visita "Boas práticas · RDC 216/2004"

48 itens em 12 blocos. O texto foi escrito para leitura em campo e não é
transcrição da norma. "Aceita N/A = não" quer dizer que a pessoa não pode marcar
"não se aplica" naquele item. A pontuação da visita tira os N/A do cálculo:
`conformes ÷ (conformes + não conformes) × 100`, com faixas crítica abaixo de 70,
atenção abaixo de 85, adequada abaixo de 95 e excelente a partir de 95.

| # | Regra da visita | Correto? | Corrigir para |
| --- | --- | --- | --- |
| H0a | Faixas da pontuação: crítica < 70, atenção < 85, adequada < 95, excelente ≥ 95 | ☐ sim ☐ não | |
| H0b | A visita só encerra sem item sem resposta, sem não conformidade sem foto (quando o item exige), sem apontamento sem responsável e com a assinatura coletada | ☐ sim ☐ não | |

**Edificação e instalações**

| Item | Título | Texto exibido | Gravidade | Aceita N/A | Correto? | Corrigir para |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Piso, parede e teto | Piso, parede e teto estão íntegros, laváveis, sem infiltração, bolor, descascamento ou trinca. | média | sim | ☐ sim ☐ não | |
| 2 | Iluminação e luminárias | A iluminação é adequada à atividade e as luminárias sobre a área de manipulação são protegidas contra explosão e queda acidental. | média | sim | ☐ sim ☐ não | |
| 3 | Ventilação e fluxo de ar | A ventilação garante conforto térmico e o fluxo de ar não incide diretamente sobre o alimento. Equipamentos de climatização recebem manutenção com registro. | média | sim | ☐ sim ☐ não | |
| 4 | Lavatório exclusivo para mãos | Existe lavatório exclusivo para higiene das mãos na área de manipulação, em posição estratégica, com sabonete líquido, antisséptico, papel-toalha não reciclado e lixeira sem contato manual. | alta | sim | ☐ sim ☐ não | |

**Higienização**

| Item | Título | Texto exibido | Gravidade | Aceita N/A | Correto? | Corrigir para |
| --- | --- | --- | --- | --- | --- | --- |
| 5 | Frequência e procedimento de higienização | As instalações, os equipamentos, os móveis e os utensílios são higienizados na frequência definida no POP, e o procedimento está descrito e disponível. | média | sim | ☐ sim ☐ não | |
| 6 | Produtos saneantes regularizados | Os produtos saneantes são regularizados pelo Ministério da Saúde, estão identificados e guardados fora da área de manipulação. | alta | sim | ☐ sim ☐ não | |
| 7 | Higienização de hortifrúti | A higienização de frutas, legumes e verduras segue procedimento com produto e tempo de contato definidos, com registro do preparo da solução. | média | sim | ☐ sim ☐ não | |
| 8 | Bancadas e superfícies de contato | Bancadas, tábuas e superfícies em contato direto com o alimento estão íntegras, sem ranhura profunda, e são higienizadas entre preparações. | média | sim | ☐ sim ☐ não | |

**Controle de pragas**

| Item | Título | Texto exibido | Gravidade | Aceita N/A | Correto? | Corrigir para |
| --- | --- | --- | --- | --- | --- | --- |
| 9 | Ausência de vetores e pragas | Não há vestígio de praga ou vetor na área de manipulação, no estoque ou na área de resíduos. | média | sim | ☐ sim ☐ não | |
| 10 | Barreiras físicas | Portas, janelas e aberturas contam com barreira contra a entrada de vetores: telas milimetradas removíveis e portas com fechamento automático. | média | sim | ☐ sim ☐ não | |
| 11 | Laudo de controle integrado | O controle químico, quando aplicado, foi executado por empresa especializada e o comprovante está disponível e dentro da validade. | alta | sim | ☐ sim ☐ não | |
| 12 | Armazenamento de produtos de controle | Produtos de controle de pragas são armazenados fora da área de alimento, identificados e sob controle. | média | sim | ☐ sim ☐ não | |

**Abastecimento de água**

| Item | Título | Texto exibido | Gravidade | Aceita N/A | Correto? | Corrigir para |
| --- | --- | --- | --- | --- | --- | --- |
| 13 | Potabilidade da água | Deve ser utilizada somente água potável na manipulação de alimentos. Quando houver solução alternativa de abastecimento, a potabilidade deve ser atestada semestralmente por laudo laboratorial. | alta | não | ☐ sim ☐ não | |
| 14 | Limpeza do reservatório | O reservatório de água está íntegro, tampado e com registro de higienização em intervalo não superior a seis meses. | alta | sim | ☐ sim ☐ não | |
| 15 | Gelo e vapor | O gelo e o vapor em contato com o alimento ou com superfície de contato são produzidos a partir de água potável e mantidos protegidos. | média | sim | ☐ sim ☐ não | |
| 16 | Encanamento e refluxo | A rede hidráulica não apresenta vazamento e não há risco de refluxo de esgoto para a área de manipulação. | média | sim | ☐ sim ☐ não | |

**Resíduos**

| Item | Título | Texto exibido | Gravidade | Aceita N/A | Correto? | Corrigir para |
| --- | --- | --- | --- | --- | --- | --- |
| 17 | Coletores na área de manipulação | Os coletores de resíduos são identificados, íntegros, de fácil higienização e dotados de tampa com acionamento não manual. | média | sim | ☐ sim ☐ não | |
| 18 | Retirada da área | Os resíduos são retirados da área de manipulação com a frequência necessária e não retornam a ela. | média | sim | ☐ sim ☐ não | |
| 19 | Área externa de resíduos | A área de armazenamento externo de resíduos é isolada da área de manipulação e mantida higienizada. | média | sim | ☐ sim ☐ não | |
| 20 | Óleo saturado | O descarte de óleo saturado segue procedimento definido, com comprovante de destinação. | média | sim | ☐ sim ☐ não | |

**Manipuladores**

| Item | Título | Texto exibido | Gravidade | Aceita N/A | Correto? | Corrigir para |
| --- | --- | --- | --- | --- | --- | --- |
| 21 | Uniforme e conservação | Os manipuladores usam uniforme compatível, limpo, trocado diariamente e de uso exclusivo na área de manipulação. | alta | sim | ☐ sim ☐ não | |
| 22 | Higiene pessoal | Unhas curtas e sem esmalte, cabelo protegido, ausência de adornos, barba feita ou protegida. | alta | sim | ☐ sim ☐ não | |
| 23 | Higienização das mãos | A higienização das mãos ocorre na entrada, a cada troca de atividade e após qualquer contaminação. O cartaz de procedimento está afixado no lavatório. | média | sim | ☐ sim ☐ não | |
| 24 | Capacitação e afastamento | Há registro de capacitação periódica em higiene e doenças transmitidas por alimento, e manipulador com lesão ou sintoma é afastado da manipulação. | alta | sim | ☐ sim ☐ não | |

**Matérias-primas e embalagens**

| Item | Título | Texto exibido | Gravidade | Aceita N/A | Correto? | Corrigir para |
| --- | --- | --- | --- | --- | --- | --- |
| 25 | Recebimento e inspeção | As matérias-primas são inspecionadas no recebimento quanto a integridade, rotulagem, temperatura e prazo, com registro. | média | sim | ☐ sim ☐ não | |
| 26 | Rotulagem do fornecedor | Os produtos recebidos têm rótulo íntegro, com identificação do fabricante e registro no órgão competente quando exigido. | média | sim | ☐ sim ☐ não | |
| 27 | Embalagens | As embalagens são próprias para o contato com alimento, estão íntegras e são armazenadas protegidas. | média | sim | ☐ sim ☐ não | |
| 28 | Descarte no recebimento | Matéria-prima reprovada no recebimento é identificada e devolvida ou descartada, sem entrar no estoque. | média | sim | ☐ sim ☐ não | |

**Preparação do alimento**

| Item | Título | Texto exibido | Gravidade | Aceita N/A | Correto? | Corrigir para |
| --- | --- | --- | --- | --- | --- | --- |
| 29 | Temperatura de cocção | A cocção atinge, no centro geométrico, temperatura e tempo suficientes para a segurança do alimento, com registro da aferição. | alta | sim | ☐ sim ☐ não | |
| 30 | Resfriamento pós-cocção | O alimento preparado que não é consumido de imediato é resfriado dentro do tempo e da temperatura definidos no manual, com registro da curva. | alta | sim | ☐ sim ☐ não | |
| 31 | Descongelamento | O descongelamento é conduzido sob refrigeração ou em forno de micro-ondas, nunca em temperatura ambiente, e o produto descongelado não é recongelado. | alta | sim | ☐ sim ☐ não | |
| 32 | Contaminação cruzada | O fluxo de produção evita cruzamento entre cru e pronto, e utensílios e superfícies são distintos ou higienizados entre etapas. | alta | sim | ☐ sim ☐ não | |

**Armazenamento e transporte**

| Item | Título | Texto exibido | Gravidade | Aceita N/A | Correto? | Corrigir para |
| --- | --- | --- | --- | --- | --- | --- |
| 33 | Identificação do manipulado | Todo alimento preparado e conservado está identificado com designação, data de manipulação, prazo de validade e responsável. | alta | não | ☐ sim ☐ não | |
| 34 | Temperatura de conservação | As câmaras, os freezers e as geladeiras operam dentro da faixa definida, com registro de medição na frequência do POP. | alta | sim | ☐ sim ☐ não | |
| 35 | Organização do estoque | O estoque respeita a ordem de saída por validade, com produtos afastados do piso e da parede e sem contato com material de limpeza. | média | sim | ☐ sim ☐ não | |
| 36 | Transporte do preparado | O transporte do alimento preparado mantém a temperatura e a proteção, com veículo e caixa higienizados e identificados. | média | sim | ☐ sim ☐ não | |

**Exposição ao consumo**

| Item | Título | Texto exibido | Gravidade | Aceita N/A | Correto? | Corrigir para |
| --- | --- | --- | --- | --- | --- | --- |
| 37 | Temperatura no balcão | O alimento exposto ao consumo mantém a temperatura definida durante todo o período de exposição, com medição registrada. | alta | sim | ☐ sim ☐ não | |
| 38 | Proteção do balcão | O balcão de distribuição tem barreira de proteção que impede a contaminação pelo consumidor. | média | sim | ☐ sim ☐ não | |
| 39 | Utensílios de servir | Os utensílios de servir são trocados na frequência definida e mantidos protegidos entre os usos. | média | sim | ☐ sim ☐ não | |
| 40 | Sobra e reaproveitamento | A sobra limpa e a sobra suja são tratadas conforme o manual, e não há reaproveitamento de alimento exposto ao consumo. | alta | sim | ☐ sim ☐ não | |

**Documentação e registro**

| Item | Título | Texto exibido | Gravidade | Aceita N/A | Correto? | Corrigir para |
| --- | --- | --- | --- | --- | --- | --- |
| 41 | Manual de boas práticas | O manual de boas práticas está disponível, atualizado e acessível aos funcionários. | alta | não | ☐ sim ☐ não | |
| 42 | POP obrigatórios | Os procedimentos operacionais padronizados exigidos estão redigidos, aprovados, datados e acessíveis. | alta | não | ☐ sim ☐ não | |
| 43 | Registros preenchidos | Os registros previstos nos POP estão preenchidos, assinados e arquivados pelo período definido. | média | sim | ☐ sim ☐ não | |
| 44 | Amostra de referência | A amostra de referência das preparações é coletada, identificada e mantida pelo período definido no manual. | média | sim | ☐ sim ☐ não | |

**Responsabilidade técnica**

| Item | Título | Texto exibido | Gravidade | Aceita N/A | Correto? | Corrigir para |
| --- | --- | --- | --- | --- | --- | --- |
| 45 | Responsável identificado | Há responsável pelas atividades de manipulação identificado e presente ou formalmente designado. | alta | não | ☐ sim ☐ não | |
| 46 | Comprovação de capacitação do responsável | O responsável comprova capacitação em boas práticas e nos POP adotados pelo estabelecimento. | média | sim | ☐ sim ☐ não | |
| 47 | Plano de ação da visita anterior | As não conformidades da visita anterior foram tratadas dentro do prazo, com evidência anexada. | média | sim | ☐ sim ☐ não | |
| 48 | Alvará e licenças | O alvará sanitário e as licenças exigidas estão vigentes e disponíveis para apresentação. | alta | sim | ☐ sim ☐ não | |

## I. Rotulagem nutricional (IN 75/2020 e RDC 429/2020)

| # | Regra | Valor | Correto? | Corrigir para |
| --- | --- | --- | --- | --- |
| I1 | Valores diários (adulto, 2.000 kcal) | Energia 2.000 kcal; carboidratos 300 g; açúcares adicionados 50 g; proteínas 50 g; gorduras totais 55 g; saturadas 22 g; fibra 25 g; sódio 2.000 mg | ☐ sim ☐ não | |
| I2 | Energia | Inteiro, em kcal | ☐ sim ☐ não | |
| I3 | Nutrientes em gramas | Abaixo de 0,5 g declara 0; até 10 g, uma casa decimal; acima, inteiro | ☐ sim ☐ não | |
| I4 | Sódio | Abaixo de 5 mg declara 0; até 140 mg, em degraus de 5; acima, degraus de 10 | ☐ sim ☐ não | |
| I5 | %VD | Inteiro; açúcares totais e gorduras trans mostram `—` | ☐ sim ☐ não | |
| I6 | Declaração frontal (sólido / líquido) | Açúcares adicionados 15 g / 7,5 g; saturadas 6 g / 3 g; sódio 600 mg / 300 mg por 100 g ou 100 ml; o limiar exato já leva selo | ☐ sim ☐ não | |
| I7 | Aviso de proximidade | A tela avisa quando um nutriente está a menos de 10% do limiar | ☐ sim ☐ não | |
| I8 | Escopo | O selo é calculado sempre; quem assina decide se a preparação está no escopo (alimento embalado na ausência do consumidor) | ☐ sim ☐ não | |

## J. Manual de Boas Práticas, POPs, treinamentos e legislação

Textos longos: revise os arquivos inteiros no portal (Boas práticas, Treinamentos
e Legislação) e anote aqui só o que precisa mudar.

| # | Conteúdo | O que tem | Correto? | Corrigir para |
| --- | --- | --- | --- | --- |
| J1 | Manual de Boas Práticas | Gerado por unidade a partir de `boas-praticas.json` (versão 10): capítulos, valores e a "Informações da unidade" a preencher pela RT | ☐ sim ☐ não | |
| J2 | POPs | POP 1 Higienização de instalações, equipamentos e móveis; POP 2 Controle integrado de vetores e pragas urbanas; POP 3 Higienização do reservatório de água; POP 4 Higiene e saúde dos manipuladores | ☐ sim ☐ não | |
| J3 | Pontos não conferidos no texto oficial | Conteúdo mínimo dos POPs de reservatório e de manipuladores (RDC 216, itens 4.11.7 e 4.11.8); periodicidade dos exames dos manipuladores (CVS 5/2013); divisão dos itens 15.34.1, 15.34.2 e 16.1.4 e item 17 da Portaria SMS 2.619/2011; texto oficial da Portaria CVS 9/2026 | ☐ sim ☐ não | |
| J4 | Treinamentos | 6 cursos: higiene pessoal e das mãos; temperaturas seguras; validade e identificação; contaminação cruzada; alergênicos; higienização de ambientes e utensílios. Requisito legal citado: capacitação periódica dos manipuladores e curso do responsável (RDC 216/2004) | ☐ sim ☐ não | |
| J5 | Catálogo de legislação | 17 normas, conferidas em 28/10/2026 | ☐ sim ☐ não | |

## Outras observações

&nbsp;

&nbsp;

&nbsp;

## Assinatura

Declaro que revisei as regras, os textos e os prazos acima. Os itens marcados
"sim" estão corretos para uso como ferramenta de apoio da responsável técnica,
e os marcados "não" devem ser corrigidos como indicado. Esta revisão não
substitui o critério técnico de cada RT na sua unidade.

| | |
| --- | --- |
| Nome completo | |
| Profissão | ☐ Nutricionista ☐ Outra: |
| Registro profissional (CRN e região) | CRN-___ nº ______ |
| UF de atuação considerada na revisão | |
| Data | ___/___/______ |
| Assinatura | |
