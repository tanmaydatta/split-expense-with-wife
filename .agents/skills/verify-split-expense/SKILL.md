---
name: verify-split-expense
description: "Drive the Split Expense web app the way a user does and capture proof: launch an isolated local stack, check health, seed synthetic data, exercise real browser flows, and keep screenshots plus ARIA snapshots. Use when verifying a UI, API-backed, or full-stack change in this repo."
---

# Verify Split Expense

Split Expense is a React web app backed by a Cloudflare Worker and D1. The user-facing surface is the browser app at `http://localhost:3000`; the API and seed endpoint run at `http://localhost:8787`. This skill drives the real app through Playwright and writes proof artifacts that survive teardown.

## Launch

From the repo root, start an isolated run:

```bash
node .agents/skills/verify-split-expense/scripts/stack.mjs up --run-id <run-id>
```

The helper:

- Refuses to start if ports `3000` or `8787` are already in use or another live run exists.
- Applies local D1 migrations to `.verify/runs/<run-id>/d1-state`, separate from `cf-worker/.wrangler`.
- Starts the Worker with `E2E_SEED_SECRET` from `cf-worker/.dev.vars` (fallback `local-only-do-not-deploy`) and starts the React dev server with `BROWSER=none`.
- Exits `0` and prints `run-id`, `run-dir`, `artifacts-dir`, and both URLs once the Worker `/health` returns `{"status":"ok"}` and the frontend serves the `Split Expense` HTML.

Teardown:

```bash
node .agents/skills/verify-split-expense/scripts/stack.mjs down --run-id <run-id>
```

The helper writes `.verify/current` so commands can omit `--run-id` while one run is active.

## Doctor

Run this first whenever anything looks off:

```bash
node .agents/skills/verify-split-expense/scripts/stack.mjs doctor --run-id <run-id>
```

It is read-only and checks:

- Worker and frontend process groups started by this run are alive.
- Ports `8787` and `3000` are owned by this run's process groups, not another process.
- Backend `/health` returns `{"status":"ok"}` and the frontend serves `Split Expense`.
- The disposable D1 state directory exists.
- `POST /test/seed` is gated without the secret and accepts this run's secret.

Require every line to be `OK` before driving.

## Drive

Use the repo's Playwright dependency through the helper. Steps live in a JSON file and run in one browser context.

Seed setup data:

```bash
node .agents/skills/verify-split-expense/scripts/browser.mjs --run-id <run-id> seed --payload <payload.json> --equal-default-share
```

`--payload` accepts the shared `SeedRequest` shape (`users`, `groups`, `budgets`, `transactions`, `budgetEntries`, `expenseBudgetLinks`, `authenticate`). The helper:

- Authenticates every seeded user, then calls `/auth/update-user` to set a non-empty `firstName` for each. The seed endpoint creates users with `firstName: ""`, which makes the Dashboard schema reject them.
- With `--equal-default-share`, sets each group's `defaultShare` metadata across its members. Scheduled Actions requires this metadata; Dashboard falls back to an equal split without it.
- Saves cookies for `--auth <alias>` (default: first alias in `authenticate`) and writes IDs/sessions to `.verify/runs/<run-id>/seed.json`.

Run browser steps:

```bash
node .agents/skills/verify-split-expense/scripts/browser.mjs --run-id <run-id> run --steps <steps.json>
```

Steps are a JSON array. Common actions:

```json
[
  { "action": "goto", "path": "/" },
  { "action": "expectVisible", "testId": "dashboard-container" },
  { "action": "fill", "testId": "description-input", "value": "Coffee" },
  { "action": "fill", "testId": "amount-input", "value": "12.50" },
  { "action": "select", "testId": "currency-select", "value": "GBP" },
  {
    "action": "click",
    "testId": "submit-button",
    "waitForTestId": "success-container",
    "screenshot": "dashboard-success.png",
    "aria": "dashboard-success.aria.txt"
  },
  { "action": "goto", "path": "/transactions" },
  { "action": "expectText", "testId": "expenses-container", "text": "Coffee" },
  { "action": "screenshot", "path": "transactions.png", "fullPage": true }
]
```

Supported selectors on a step: `testId` (`data-test-id`), `role` plus `name`, `label`, `placeholder`, `text`, or `css`. Optional `hasText`, `nth`, and `exact` narrow a selector. Supported actions: `goto`, `reload`, `click`, `fill`, `select` (`value` or `optionLabel`), `check`, `uncheck`, `press`, `expectVisible`, `expectHidden`, `expectText` (`text` or `regex`), `expectValue`, `expectUrl` (`contains` or `regex`), `text`, `screenshot`, `aria`, `viewport`, and `waitForTimeout`. Any action can add `waitForTestId`, `waitForText`, `waitForUrl`, `screenshot`, `aria`, and `fullPage`.

Use the feature map in [features/README.md](./features/README.md) for user entry points, selectors, and proof steps. Prefer `data-test-id` handles, then ARIA roles and accessible names.

## Evidence

Write proof to `.verify/artifacts/<run-id>/`. The browser helper creates this directory and writes:

- `screenshot` files with the app identity and result visible.
- `aria` files containing an ARIA snapshot of the page.
- A `failure-step-<timestamp>.png` on a failed step.

Proof standards:

- Exercise the real user path in the browser. Seed data is setup only; do not use test-only endpoints to perform the action under test.
- Capture both the action and the resulting state, not only the final screen.
- Verify side effects through a second view: after a Dashboard submit, open `/transactions` and `/budget`; after a delete, reload or revisit the list; after a settings save, reload `/settings`.
- Do not rely on a transient toast as the only proof. Navigate away or reload and capture the persisted value.
- Do not report a skipped entry point as verified through a different path. Report the attempted step and unmet precondition.

## Cleanup

Always run cleanup after a proof or failed attempt:

```bash
node .agents/skills/verify-split-expense/scripts/stack.mjs down --run-id <run-id>
```

Cleanup kills only the process groups this run started, never processes by name. It removes `.verify/runs/<run-id>` (disposable D1 state, logs, cookies, seed output, scratch steps) and keeps `.verify/artifacts/<run-id>/`. Confirm the proof artifacts still exist after teardown. `.verify/` is gitignored.

## Helpers

All helpers are executable and live in `.agents/skills/verify-split-expense/scripts/`:

- `stack.mjs up|doctor|down [--run-id <id>]` manages the isolated local stack and health checks.
- `browser.mjs [--run-id <id>] seed --payload <file> [--auth <alias>] [--equal-default-share]` seeds synthetic data, patches seeded names, optionally sets equal default shares, and stores browser cookies.
- `browser.mjs [--run-id <id>] run --steps <file>` drives Playwright Chromium with the saved session and writes proof artifacts.
- `lib.mjs` holds shared paths, argument parsing, and run metadata helpers.

Prerequisites: `yarn install` has been run, Playwright Chromium is installed (`yarn playwright install chromium` if missing), and Node 22+ is available.

For keeping the feature map accurate as the app changes, use `/maintain-verification-skill`.
