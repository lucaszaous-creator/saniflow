# Assinatura

## Sub-features
- Plan review dialog opened by `?plano=<essencial|profissional|rede>`, consent checkbox, confirm button ("Ativar avaliação simulada" for a new org, "Confirmar troca simulada" after).
- Cancel and resume the scheduled cancellation.

## How to get to it (user POV)
Landing "Já tenho conta: revisar <plano>", or the portal menu "Assinatura".

## Driving it with e2e
`tests/portal.e2e.ts` and the `rt` setup. Consent: `getByRole('checkbox', { name: /ativação é simulada/ })`.

## Proof
The confirm button stays disabled until consent; after confirming, the dialog shows "Nenhuma cobrança" and the plan name.

## Charters
```
assinatura-limites|desktop|default|Switch between plans, cancel and resume, and report any state where the plan shown disagrees with what was chosen.
```

## Gotchas
Local billing is simulated ("SIMULAÇÃO LOCAL"); no Stripe call happens.
