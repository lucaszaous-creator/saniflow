# Landing

## Sub-features
- Header with "Navegação principal" and, below 900 px, the "Abrir menu" button and "Navegação móvel".
- Sections: hero, "Do caderno à prova", módulos (#plataforma), avisos (#avisos), app (#app), planos (#planos), guias (#normas), dúvidas (#perguntas), contato (#contato).
- Three plans: Essencial R$ 99, Profissional R$ 249, Rede R$ 599.

## How to get to it (user POV)
`/`, no account.

## Driving it with e2e
`tests/landing.e2e.ts`. Locators: `getByRole('region', 'Um preço por organização, sempre visível')`, `getByRole('link', 'Começar com Profissional')`, `getByRole('button', 'Abrir menu')`, `getByRole('navigation', 'Navegação móvel')`, `getByRole('link', 'Ver todos os guias →')`.

## Proof
No horizontal scroll at 375 px (`scrollWidth - innerWidth <= 0`), every `href="#…"` resolves to an element id, plan headings and prices visible.

## Charters
```
landing-mobile|celular|default|On a 375 px phone, read the landing top to bottom and report any text cut off, overlapping or unreadable.
landing-links|desktop|default|Follow every link and button on the landing and report any that goes nowhere or to the wrong section.
```

## Gotchas
The hero h1 accessible name ends in "sozinho ." (the underline SVG sits inside the em). Scroll reveal is off under reduced motion; tests do not depend on it. Vercel builds swap some commercial text for demo notices (`ferramentas/build-vercel.mjs`); the local server serves the source text.
