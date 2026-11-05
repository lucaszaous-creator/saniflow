# Landing

## Sub-features
- Header with "Navegação principal" and, below 900 px, the "Abrir menu" button and "Navegação móvel".
- Sections: hero, "Do caderno à prova", módulos (#plataforma), avisos (#avisos), app (#app), planos (#planos), guias (#normas), dúvidas (#perguntas), contato (#contato).
- Three plans: Essencial R$ 99, Profissional R$ 249, Rede R$ 599.
- Real screenshots (`site/screens/`, WebP 1x/2x): the iOS Início in the hero, Revisar e imprimir and Validades in #app, the portal demo Visão geral in the dark band. Same on `/es/` (portal capture in Spanish).
- Store buttons from `site/lojas.json` (only Google Play today) in #app and the footer, filled by the local server and by `ferramentas/publicar-site.mjs` (`ferramentas/lojas.mjs`).

## How to get to it (user POV)
`/`, no account.

## Driving it with e2e
`tests/landing.e2e.ts`. Locators: `getByRole('region', 'Um preço por organização, sempre visível')`, `getByRole('link', 'Começar com Profissional')`, `getByRole('button', 'Abrir menu')`, `getByRole('navigation', 'Navegação móvel')`, `getByRole('link', 'Ver todos os guias →')`.
`tests/landing-telas.e2e.ts` (pt and es): each screenshot by its exact alt (`getByRole('img', { name, exact: true })`), loaded (`naturalWidth > 0`), `width`/`height` attributes and on-screen aspect equal to the file; the hero is not lazy, the others are. Store links by exact name ("Disponível no Google Play" / "Disponible en Google Play") with the exact `href`, `target=_blank` and `rel=noopener`; no App Store link.

## Proof
No horizontal scroll at 375 px (`scrollWidth - innerWidth <= 0`), every `href="#…"` resolves to an element id, plan headings and prices visible.

## Charters
```
landing-mobile|celular|default|On a 375 px phone, read the landing top to bottom and report any text cut off, overlapping or unreadable.
landing-links|desktop|default|Follow every link and button on the landing and report any that goes nowhere or to the wrong section.
```

## Gotchas
The hero h1 accessible name ends in "sozinho ." (the underline SVG sits inside the em). Scroll reveal is off under reduced motion; tests do not depend on it.
