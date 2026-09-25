# Android

O tema de produção está em `android/app/src/main/kotlin/br/com/saniflow/design/Tema.kt`. Os nomes de `CoresSaniflow` correspondem um a um aos valores de `../tokens.json`. Execute `python ferramentas/sincronizar-design.py` após mudar os tokens.

Use `LocalCores.current` nos componentes Compose. Preserve 56 dp como altura mínima de toque e as famílias de fonte embarcadas em `res/font`. A composição das telas de Início, Visitas, Checklist e Etiquetas deve seguir os mesmos componentes e estados descritos em `design-system/README.md`.
