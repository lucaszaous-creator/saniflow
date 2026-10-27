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
The runner waits for `/portal/` and stops it after the run. Needs Node
22.22.3 or newer and `api/node_modules` (`npm ci` in `api/`). The ports are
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

## Drive

Scripted: a test under `tests/`, `screen` with roles and accessible names
(the landing and portal controls all have them; see the feature map).
Signed-in tests declare `{ session: 'rt' }`. A fresh account cannot write
anything until a plan is active (HTTP 402, alert "Sua assinatura precisa
estar vigente"); the `rt` setup handles it. Live: no `e2e mcp` server is
registered in this repo yet; add one with `npx e2e init` (topic `mcp`) when
you need to walk a screen. The model is Jev (TypeSafe decision model,
`jev-1.14.0`), loaded only when `TYPESAFE_AI_API_KEY` (or `TYPESAFE_API_KEY`)
is set: it runs `agent.act` and `agent.assert` through `decisionExecutor`
with `vision: true` and filters tests with `--changed-since`. It has no text
model, so a goal that needs typing fails; type with `screen` instead and keep
agent steps to taps, selects and checks. Without the key, `tests/visual.e2e.ts`
is skipped and exact tests still run.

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

Not proven: the project has no model configured. To run one, add a model
to `e2e.config.ts` (topic `setup`), then follow topic `bug-bash` with the
charters in `features/*.md`, output in `.e2e/bugbash/` (already ignored).

## Cleanup

The runner stops the server it started. Never kill by process name;
`tmp/localhost/e2e-state.json` is scratch and is deleted at the next run.
Evidence stays in `.e2e/`.
