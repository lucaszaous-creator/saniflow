# Feature map

| Feature | Route | Test file | Status |
| --- | --- | --- | --- |
| [Landing](landing.md) | `/` | `tests/landing.e2e.ts`, `tests/landing-telas.e2e.ts` | tested |
| [Pedido de acesso](pedido-de-acesso.md) | `/#contato` | `tests/landing.e2e.ts` | tested |
| [Entrada no portal](entrada.md) | `/portal/` | `tests/portal.setup.e2e.ts`, `tests/smoke.e2e.ts` | tested |
| [Painel do dia e áreas](painel.md) | `/portal/#dashboard` | `tests/portal.e2e.ts` | tested |
| [Temperaturas](temperaturas.md) | `/portal/#temperatures` | `tests/portal.e2e.ts` | tested |
| [Assinatura](assinatura.md) | `/portal/?plano=<id>` | `tests/portal.e2e.ts` | tested |
| Sem demonstração pública | `/`, guias, `/portal/?demo=1` | `tests/sem-demonstracao.e2e.ts` | tested |
| Agendar uma conversa, Google Play no topo, cartão de Etiquetas | `/#agendar`, `/#etiquetas` | `tests/landing-destaques.e2e.ts` | tested |
| Validades e lotes (dar baixa, prévia) | Validades e lotes → nome do lote | `tests/previa-flutuante.e2e.ts` | tested |
| Equipe e membros | `/portal/#team` | `site/test/members-local.e2e.cjs` (Playwright, manual) | untested |
