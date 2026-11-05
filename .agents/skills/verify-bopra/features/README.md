# Feature map

| Feature | Route | Test file | Status |
| --- | --- | --- | --- |
| [Landing](landing.md) | `/` | `tests/landing.e2e.ts`, `tests/landing-telas.e2e.ts` | tested |
| [Pedido de acesso](pedido-de-acesso.md) | `/#contato` | `tests/landing.e2e.ts` | tested |
| [Entrada no portal](entrada.md) | `/portal/` | `tests/portal.setup.e2e.ts`, `tests/smoke.e2e.ts` | tested |
| [Painel do dia e áreas](painel.md) | `/portal/#dashboard` | `tests/portal.e2e.ts` | tested |
| [Temperaturas](temperaturas.md) | `/portal/#temperatures` | `tests/portal.e2e.ts` | tested |
| [Assinatura](assinatura.md) | `/portal/?plano=<id>` | `tests/portal.e2e.ts` | tested |
| Espaço demonstrativo | `/portal/` → "Explorar espaço demonstrativo" | `tests/demonstracao.e2e.ts` | tested |
| Validades e lotes (dar baixa, prévia) | Painel do dia → "Dar baixa →" | `tests/demonstracao.e2e.ts` | tested |
| Equipe e membros | `/portal/#team` | `site/test/members-local.e2e.cjs` (Playwright, manual) | untested |
