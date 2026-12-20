# Split Expense verification map

This directory is the maintained source for verifying the user-facing behavior of Split Expense. Read this index before driving the app, then use the matching feature file as the recipe.

## Baseline preconditions

- Launch the local stack with `node .agents/skills/verify-split-expense/scripts/stack.mjs up --run-id <id>`.
- Use a fresh `--run-id` per run. The helper applies migrations to `.verify/runs/<id>/d1-state`, starts the Worker on `http://localhost:8787`, and starts the React app on `http://localhost:3000`.
- Run `node .agents/skills/verify-split-expense/scripts/stack.mjs doctor --run-id <id>` and require every line to be `OK` before driving.
- Seed synthetic users, groups, budgets, and records through `scripts/browser.mjs seed`. The helper patches seeded users' empty `firstName` values and can set equal `defaultShare` metadata with `--equal-default-share`.
- Never drive an instance that was not started by this verification run. The stack refuses to start when ports 3000 or 8787 are already in use.

## Driving conventions

- Start every recipe from the baseline state unless its preconditions say otherwise.
- Prefer stable `data-test-id` handles (`testId` in steps), then ARIA roles and accessible names. Avoid coordinates and DOM position.
- Treat every step and selector as literal. Keep quoted names and values unchanged.
- Drive the real UI through `scripts/browser.mjs run --steps <file>`. Seeding is setup only; exercise the feature through its user path.
- Use `waitForTestId`, `waitForText`, or `waitForUrl` on a step to wait for the observable result of an action.
- Persist proof across navigation by revisiting the page or reloading it, not only by reading a transient toast.
- Bank imports are legacy and out of scope for this map. The production app has no active bank integration.

## Proof and skip reporting

- Capture the user action and the resulting state, not only the final screen.
- UI proof includes a screenshot and an ARIA snapshot with the app identity visible. Both are written under `.verify/artifacts/<run-id>/`.
- Mutation proof includes a second read-only view of the stored value, such as the Transactions or Budget list after a Dashboard submit.
- Record the feature ID and entry point used with every artifact.
- Report an unreachable path with the attempted step and the unmet precondition.
- Do not report a skipped entry point as verified through a different path.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior. It then uses exactly four H2 sections in this order.

1. `Sub-features` lists short IDs with one line for each behavior.
2. `How to get to it (user POV)` lists every user entry point.
3. `Driving it with browser.mjs` starts with `Preconditions:` and uses labeled bullets that pair each user action with an exact step and observable result.
4. `Gotchas` lists traps that can waste or invalidate a verification run.

Keep implementation details out of the map. Name only user paths, stable handles, required state, commands, and observable proof.

## Features

- [Add a transaction](./add-transaction.md) covers Dashboard purchase, split-only, budget adjustment, and budget transfer entry modes.
- [Review transactions](./transactions.md) covers the unified Transactions list, filters, row details, detail pages, and deletion.
- [Manage budgets](./budget.md) covers Budget totals, budget selection and rename, transfers, entry filters, detail, and deletion.
- [Manage scheduled actions](./scheduled-actions.md) covers list filters, creating actions, pause/resume, deletion, history, and run-now.
- [Manage settings](./settings.md) covers group name, default currency, default shares, budget categories, and saving changes.

Not yet mapped: Reports, Budget insights, Shared Bills, Monthly Budget, and authentication.
