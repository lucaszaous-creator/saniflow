# Design system Bopra

Esta pasta é a fonte única para o produto web, Android e iOS. O arquivo [`tokens.json`](tokens.json) define cores, tipografia, raios, espaçamento e áreas de toque.

O padrão visual é o da landing page (`site/index.html`), com fundo papel morno, títulos grandes, azul forte na ação, âmbar como segunda cor e cartões vivos. O portal e os dois aplicativos seguem o mesmo padrão. A referência desenhada são os mockups aprovados em 01/11/2026 ("Portal Bopra · mockups no padrão da landing": Visão geral no computador e no celular, Temperaturas e a janela Registrar leitura).

## Plataformas

| Plataforma | Implementação | Uso |
| --- | --- | --- |
| Web | [`web/tokens.css`](web/tokens.css) → `site/design-tokens.css` e `site/portal/design-tokens.css` | Site, demo, portal e prévias de tela |
| Android | [`android/README.md`](android/README.md) → `android/app/src/main/kotlin/br/com/saniflow/design/Tema.kt` | Jetpack Compose |
| iOS | [`ios/README.md`](ios/README.md) → `ios/Saniflow/Design/Tema.swift` | SwiftUI |

Altere `tokens.json` primeiro. Execute `python ferramentas/sincronizar-design.py` para escrever os tokens nas três plataformas. Uma cor nova também entra, com valor claro e escuro, nas estruturas `CoresSaniflow` de `Tema.kt` e `Tema.swift`. `python ferramentas/conferir-design.py` falha quando qualquer plataforma diverge, e o verificador roda em CI.

## O padrão

### Base

- **Fundo:** `papel2` (#F6F5F0), o papel morno da landing. Cartões e barras ficam em `papel` (branco) com borda `linha`.
- **Tinta:** `tinta` (#0B1324) para títulos e valores, `tinta2` para texto corrido, `tinta3` para apoio. Texto sempre com contraste de pelo menos 4,5:1.

### Tipografia

- **Bricolage Grotesque** (`display`), em 700 ou 800 e com espaçamento negativo (−0,03 a −0,045 em): títulos de página, títulos de cartão e números grandes (indicadores, notas, dias do calendário).
- **Figtree** (`body`): texto, rótulos, botões e campos.
- **JetBrains Mono** (`mono`): só dados, como temperatura (`7,8 °C`), código de lote, horário de leitura e contagens como `45/48 · 94%`. Nunca em rótulos ou títulos.
- O título da página é grande: 36 a 52 px no computador, 34 a 36 no celular. A saudação marca o nome da pessoa em `acento`, com o sublinhado em `ambar`, como o "sozinho" da landing.
- **Sem rótulo em caixa alta com fonte mono acima do título** ("MÓDULOS", "PAINEL DO DIA"). A landing usa esse rótulo, mas no portal e nos apps ele parece gerado por IA.

### Cor com função

| Uso | Cor |
| --- | --- |
| Ação principal, área atual do menu, foco | `acento` (#1D4ED8), com o brilho `0 10px 24px -10px rgba(29,78,216,.6)` |
| Áreas de destaque, cabeçalho de janela, ilustração | `acentoFundo` (#E8EEFF) |
| Segunda cor: sublinhado, destaque de plano, "perto do limite" | `ambar` (#F2B544); texto sobre âmbar claro em `atencao` |
| Fora da faixa, vencido, crítico | `critico` (texto e selo cheio), `criticoFundo` com `criticoBorda` no cartão, `coral` (#E2593F) na barra e na linha do gráfico |
| Em dia, concluído, na faixa | `ok` sobre `okFundo`; `menta` (#7FE0A8) sobre fundo `noite` |
| Ritmo: um cartão escuro por tela (visita em andamento, plano) | fundo `noite` (#0B1324), texto branco e `noiteTexto` |

A cor sempre diz alguma coisa: estado, ação ou destaque. Cada estado também tem texto ("Vencido", "fora da faixa"), nunca só a cor.

### Componentes

- **Raios, uma escala só:** `raio1` (10) em quadro de ícone e marca pequena, `raio2` (16) em ação, campo, chip e botão de contador, `raio3` (24) em cartão e linha de lista, `raio4` (28) em janela; selo e avatar são pílula ou círculo. Raio fora dessa escala é defeito, não escolha (só barras de dado de 2 a 4 ficam de fora).
- **Fundo liso:** nenhuma mancha borrada, luz animada ou grade com máscara atrás de painel; o cartão escuro é `noite` liso.
- **Cartão:** raio `raio3` (24), borda `linha`, padding de 20 a 24. Janela: raio `raio4` (28), cabeçalho em `acentoFundo` com ícone em quadro `acento`.
- **Indicador:** rótulo, ícone em quadro arredondado de 40 com fundo claro da cor do estado, e número grande em Bricolage. O indicador crítico ganha o fundo `criticoFundo`.
- **Selo (pílula):** raio total, 13 px, peso 600. Crítico vem cheio (`critico` com texto branco); os outros vêm em fundo claro com texto escuro da mesma cor.
- **Linha de pendência:** fundo `papel2` (crítica em `criticoFundo`), bolinha de 10 px da cor do estado, título, detalhe, valor em mono e a ação na própria linha.
- **Barra de temperatura:** trilho no fundo claro da cor do estado e preenchimento `acento` (na faixa), `ambar` (perto do limite) ou `coral` (fora da faixa). A leitura em falta aparece listrada, com "sem leitura".
- **Menu:** a área atual em `acento` cheio com texto branco e brilho; contadores em pílula (crítico cheio, atenção em âmbar).
- **Botões:** primário `acento` com brilho; secundário branco com borda `linhaForte`. Altura mínima de 44 px na web e 56 dp/pt nos apps.
- **Mini-cartão flutuante:** branco com a sombra `0 8px 24px -14px rgba(17,24,39,.3)`, sobre área `acentoFundo`. Serve para compromissos e prévias.

### Regras

- Ícones de traço único (SVG, Material Symbols ou SF Symbols de traço), nunca emoji nem símbolo Unicode.
- Sem degradê de fundo e sem faixa colorida à esquerda de cartão. A exceção é o aviso de reprovação por item crítico, que mantém a faixa vermelha.
- Alvo de toque de pelo menos 44 px na web e 56 dp/pt nos apps. Aumentar o texto não corta informação operacional.
- No celular, os indicadores ficam em grade de dois e a ação principal fica no alto, em largura total.
- Telas de marketing podem compor dispositivos, mas o conteúdo mostrado corresponde a telas e fluxos que existem. Dados de amostra são identificados como demonstrativos.
- A navegação principal dos apps tem cinco abas, por perfil e igual nas duas plataformas: a equipe da cozinha usa Início, Produção, Validades, Temperaturas e Mais; a responsável técnica e a nutricionista, Início, Agenda, Visitas, Ações e Mais. A prévia do site mostra Início, Produção, Validades, Temperaturas e Visitas. Checklist e item do roteiro abrem em pilha, sem essa barra.
