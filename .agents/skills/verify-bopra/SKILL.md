---
name: verify-bopra
description: Launch, check, drive and prove the Bopra web surfaces (public landing in site/ and customer portal in site/portal/) with e2e against the local server with simulated Auth, database and billing. Use before claiming a landing or portal change works, when asked to verify, screenshot or QA the site or portal, or when a tests/*.e2e.ts run fails.
---

# Verify Bopra (landing e portal)

Read the e2e skill first (`npx e2e guide` prints it). This skill only says what is
true of this project. The config is `e2e.config.ts` (targets `desktop`
1440×900 and `celular` 375×812, tests `tests/**/*.e2e.ts`). The Android and
iOS apps are other surfaces; they have their own CI jobs and no e2e target yet.

## Launch

The target's `app.command` runs `api/scripts/localhost-server.mjs` with
`BOPRA_LOCAL_STATE_PATH=e2e-state.json` and deletes `tmp/localhost/e2e-state.json`
first, so every run starts from a fresh account. The server serves the site
and portal on `http://localhost:4173` (the API only accepts that origin, so
never switch to `127.0.0.1`), the API on 8080 and the test mailbox on 8291.
The runner waits for `/portal/` and stops it after the run. The `e2e` CLI
needs Node 22.22.3+ or 24.8+; the container default is 22.22.0, so put
`/opt/nvm/versions/node/v24.22.1/bin` first in `PATH`. It also needs
`api/node_modules` (`npm ci` in `api/`). The ports are
fixed: a server you started with `npm run dev` makes the run stop with
`APP_ALREADY_RUNNING`; stop yours first. `workers: 1` because both targets
share one server and its state.

## Doctor

```bash
npx e2e list                       # loads the config, starts nothing; one line per test and target
npx e2e run tests/smoke.e2e.ts     # starts the server, landing h1 and portal sign-in heading; exit 0
```

`list` failing is the config or a dependency. `run` failing on the landing
heading is the site; on the portal heading, the server or `api/node_modules`.
The signed-in doctor is `npx e2e run tests/portal.e2e.ts:<line of the first test>`:
selecting it runs the `rt` setup in `tests/portal.setup.e2e.ts`, which signs
in and activates the simulated trial.

With `TYPESAFE_AI_API_KEY` set, `e2e.config.ts` loads Jev (see Drive). The
Jev doctor is `npx e2e run tests/portal-mapa.e2e.ts:<line of the test>`: Jev
opens one area through the menu. Without the key, tests tagged `jev`
(`tests/portal-mapa.e2e.ts`, `tests/visual.e2e.ts`) skip with the reason and
the exact tests still run. The full run with the key takes about 7 minutes
and ~60 Jev calls.

## Drive

Mapping is a run, not a read: to find where something appears or how it behaves
in the site or the portal, write a test that opens the pages and records what it
finds (see `tests/marca.e2e.ts`, which writes `.e2e/inventario-marca.json`), with
Jev confirming the screen. `grep` is for what the browser never renders (Android,
iOS, manifests, scripts).

Scripted: a test under `tests/`, `screen` with roles and accessible names
(the landing and portal controls all have them; see the feature map).
Signed-in tests declare `{ session: 'rt' }`. A fresh account cannot write
anything until a plan is active (HTTP 402, alert "Sua assinatura precisa
estar vigente"); the `rt` setup handles it. Billing states other than the
trial live in their own seeded accounts, never in `rt`: `{ session: 'tol' }`
(`tolerancia@example.invalid`, `contaEmTolerancia` in
`api/scripts/localhost-server.mjs`) has the Essencial invoice refused two days
before the server started (inside the 7-day grace) and 2 units for a limit of 1
(`tests/assinatura-tolerancia.e2e.ts`). Live: no `e2e mcp` server is
registered in this repo yet; add one with `npx e2e init` (topic `mcp`) when
you need to walk a screen.

Agent steps run on Jev (TypeSafe decision model, `jev-1.14.0`), loaded only
when `TYPESAFE_AI_API_KEY` (or `TYPESAFE_API_KEY`) is set. It runs
`agent.act` and `agent.assert` through `decisionExecutor` with
`vision: true`, and filters tests with `--changed-since`. Jev is a decision
model, not a language model: it taps, selects, scrolls and judges the
screen. There is no text model configured, so it cannot type field values;
writes in forms stay as exact `screen` steps (`tests/portal-areas.e2e.ts`).

What holds: Jev opened all 12 portal areas through the menu on both targets
in every run (on `celular` it opens ☰ first by itself). Specific, positive
questions about what is visible work; false claims were rejected at p≈0.99.
What does not: generic or negative questions ("nenhum texto cortado", "a
tela está organizada") flip between runs, even at p=0.85 on clean screens.
Ask one concrete thing per `agent.assert`, and check the route, heading and
width exactly with `expect`.

Jev only sees the viewport. Before asking, scroll the element into view. The landing
animates without stopping; call `browser.emulateMedia({ reducedMotion:
'reduce' })` first. Jev did not notice a 2 px gap between two cards, so
spacing regressions need a measurement (see "o aviso da conta não encosta no
seletor de unidade" in `tests/portal.e2e.ts`). The logo is the same case: Jev left
"the logo at the top left is whole and legible" undecided (p 0.46 to 0.73), even
with the page zoomed 4x and a sharp capture. `tests/marca.e2e.ts` checks the logo
with exact locators instead (loaded, alt text, height, aspect ratio, position),
and that check found a squashed logo the eye had missed.

## Evidence

Every run writes `.e2e/report.json`; a failed test gets
`.e2e/results/<test>/trace.md` with the screen at failure and the app's
network warnings (a 402 or 401 from `/v1/` shows there). `--trace on` keeps
traces for passing tests, `--video` records attempts. The next run clears
`.e2e/results/`, so keep a proof with `--output .e2e/proof/<name>`. Side
effects live in `tmp/localhost/e2e-state.json` (accounts, plan, readings);
read it to confirm a write reached the server. CI uploads `.e2e/` when the
`e2e` job fails.

## Bug bash

Not possible yet: `e2e explore` and the bug bash need a tool-calling
language model, and Jev is a decision model. To run one, add such a model to
`e2e.config.ts` (topic `setup`), then follow topic `bug-bash` with the
charters in `features/*.md`, output in `.e2e/bugbash/` (already ignored).

## Cleanup

The runner stops the server it started. Never kill by process name;
`tmp/localhost/e2e-state.json` is scratch and is deleted at the next run.
Evidence stays in `.e2e/`.
