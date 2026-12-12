# Multi-budget split evidence

Captured by `src/e2e/tests/multi-budget-split.spec.ts` (Playwright, chromium, 1280x1400 viewport, viewport capture) against the local `cf-worker` on `:8787` and the real UI. Seeded group has one user (`u1`) and two budgets, Household and Groceries.

| Screenshot | What it shows |
| --- | --- |
| `01-allocation-form.png` | Add-a-transaction form for a £100.00 GBP purchase with two budget allocations, Household 60 and Groceries 40, and `Remaining: £0.00` before submitting. |
| `02-transaction-created.png` | Transactions list after submit: one `Split shop across two budgets` purchase of -£100.00, with the linked-record icon. |
| `03-linked-budget-entries.png` | Transaction detail page: `Linked budget entries` lists both debits, Household -£60.00 and Groceries -£40.00, each linking to its budget entry. |
| `04-budget-balances.png` | Budget page with Household selected: the entry `Split shop across two budgets` at -£60.00, marked as linked to the expense. |
| `04b-budget-balances-groceries.png` | Same Budget page with Groceries selected: the same expense debits that budget by -£40.00, also marked as linked. |

The split is proven twice: the submit request carries `budgets: [{Household, -60}, {Groceries, -40}]` (asserted in the spec) and the UI shows both budget entries linked back to the one £100.00 transaction. The Budget page renders a single budget at a time, so the two debits are captured as two screenshots.

## Reproducing

```sh
export E2E_SEED_SECRET=$(grep '^E2E_SEED_SECRET=' cf-worker/.dev.vars | cut -d= -f2-)
# This host already has a service on :3000 (open-webui) and :3001 (uptime-kuma),
# so serve the UI on a free port and point Playwright at it:
PORT=3100 REACT_APP_API_BASE_URL=http://localhost:8787/.netlify/functions \
  REACT_APP_AUTH_BASE_URL=http://localhost:8787 BROWSER=none yarn start &
PLAYWRIGHT_BASE_URL=http://localhost:3100 \
  yarn playwright test --project=chromium --workers=1 src/e2e/tests/multi-budget-split.spec.ts
```

Playwright starts `cf-worker` on :8787 itself. Screenshots are viewport captures at 1280x1400 because the app scrolls inside a fixed-height shell.
