# Painel do dia e áreas

## Sub-features
- Painel do dia: KPIs, "Pendências", "Leituras recentes", "Situação por unidade", side panel and agenda.
- Twelve areas in "Áreas do painel": Visão geral … Equipe e membros.

## How to get to it (user POV)
Session `rt`, `/portal/#dashboard`. On a phone the sidebar opens with "Abrir navegação".

## Driving it with e2e
`tests/portal.e2e.ts`. Menu buttons are named by their label only (icons are `aria-hidden`); counted areas add the count ("Rotinas e check-ins 0"), so match with `{ exact: false }`.

## Proof
Each area renders an h1 and no area scrolls sideways at 375 px.

## Charters
```
painel-mobile|celular|default|Open every portal area on a phone and report anything cut off, overlapping or unreachable.
```

## Gotchas
A fresh account shows the trial banner ("Comece a avaliação gratuita…") and empty tables; that is correct.
