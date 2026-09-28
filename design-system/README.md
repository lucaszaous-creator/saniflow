# Design system Saniflow

Esta pasta é a fonte única para o produto web, Android e iOS. O arquivo [`tokens.json`](tokens.json) define cores, tipografia, raios, espaçamento e áreas de toque. A superfície principal é branca; azul é a ação primária; o verde da marca permanece na logo e em estados positivos. Cores de atenção e erro comunicam estados, sem depender só da cor.

## Plataformas

| Plataforma | Implementação | Uso |
| --- | --- | --- |
| Web | [`web/tokens.css`](web/tokens.css) → `site/design-tokens.css` e `site/portal/design-tokens.css` | Site, demo, área demonstrativa do cliente e prévias de tela |
| Android | [`android/README.md`](android/README.md) → `android/app/src/main/kotlin/br/com/saniflow/design/Tema.kt` | Jetpack Compose |
| iOS | [`ios/README.md`](ios/README.md) → `ios/Saniflow/Design/Tema.swift` | SwiftUI |

Altere `tokens.json` primeiro. Execute `python ferramentas/sincronizar-design.py` para escrever os tokens nas três plataformas, mantendo uma cópia da Web pronta para servir o protótipo em outro domínio. `python ferramentas/conferir-design.py` falha quando qualquer plataforma diverge. O verificador roda em CI.

## Regras de interface

- Hierarquia: Instrument Sans em títulos; Inter em texto e controles; IBM Plex Mono em códigos, datas, medições e rótulos técnicos.
- Controles devem ter alvo de toque de pelo menos 56 px/dp/pt. Suporte ao aumento de texto sem cortar informação operacional.
- Botões primários usam `acentoForte`; links e foco usam `acento`; sucesso usa `ok`, atenção usa `atencao`, erro usa `critico`.
- Superfícies do produto usam `papel`, `papel2` e `linha`; não aplicar degradê nem sombras como estrutura da interface.
- Telas de marketing podem compor dispositivos, mas o conteúdo mostrado deve corresponder a telas e fluxos existentes nos aplicativos. Dados de amostra são identificados como demonstrativos.
- A navegação principal tem cinco abas nas duas plataformas: Início, Etiquetar, Validades, Temperaturas e Visitas. Checklist e item do roteiro abrem em pilha sem essa barra.

Os mockups do site são prévias reconstruídas do design system e dos fluxos de código. Não são capturas de emuladores nem evidência de uma versão final publicada.
