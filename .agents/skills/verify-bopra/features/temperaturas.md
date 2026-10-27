# Temperaturas

## Sub-features
- "Nova medição" dialog "Registrar medição": Equipamento, Temperatura (°C), Turno.
- Readings list with filters (Unidade em foco, Equipamento, Resultado).

## How to get to it (user POV)
Session `rt` with an active plan, `/portal/#temperatures`.

## Driving it with e2e
`tests/portal.e2e.ts`: `getByRole('button', 'Nova medição')`, `getByRole('spinbutton', 'Temperatura (°C)')`, `getByRole('button', 'Salvar medição')`.

## Proof
The dialog closes and the reading ("3,5") shows in the list; `tmp/localhost/e2e-state.json` holds the record.

## Charters
```
temperatura-faixa|desktop|default|Register temperatures inside and outside the equipment range and report any reading whose result or follow-up is wrong.
```

## Gotchas
Without an active plan the save is refused with HTTP 402 and the alert "Sua assinatura precisa estar vigente…".
