# iOS

O tema de produção está em `ios/Saniflow/Design/Tema.swift`. Os nomes de `CoresSaniflow` correspondem um a um aos valores de `../tokens.json`. Execute `python ferramentas/sincronizar-design.py` após mudar os tokens.

Use `@Environment(\.cores)` nas views SwiftUI. Preserve 56 pt como alvo principal de toque e as famílias embarcadas em `ios/Fontes`, registradas no `project.yml`. Os estados e a hierarquia seguem o mesmo contrato das telas Android e das prévias do site.
