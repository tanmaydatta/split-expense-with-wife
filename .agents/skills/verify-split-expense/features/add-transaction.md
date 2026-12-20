# Add a transaction

The Dashboard lets a signed-in member record a purchase that creates an expense and a budget debit together, split an expense without touching a budget, adjust a budget with a credit or debit, or transfer money between two budgets.

## Sub-features

- `entry-purchase` creates a linked expense and one or more budget entries atomically.
- `entry-budget-split` allocates one purchase across selected budgets, defaulting to equal percentages and showing the computed amount per budget.
- `entry-split-only` creates an expense with no budget impact.
- `entry-budget-adjustment` funds or deducts from a budget with no member debt split.
- `entry-transfer` moves an amount between two budgets and creates both sides together.
- `entry-validation` blocks invalid amounts, descriptions, split totals, budget totals, and missing required fields.

## How to get to it (user POV)

- Choose `Add Transaction` in the sidebar.
- Open `/` directly while signed in.
- After signing in, the app lands on `/`.

## Driving it with browser.mjs

Preconditions:

- The stack is up and `doctor` passes for the run.
- Seed a group with at least one member and one budget. For a two-member purchase, use `--equal-default-share` so splits prefill to 100%.
- The seeded auth alias is signed in.

- **Purchase entry.** Select the default `Purchase (Expense + Budget)` mode. Fill `description-input`, `amount-input`, and choose a currency with `currency-select`; `paid-by-select` defaults to the signed-in member and the first budget is selected at 100%. Click `submit-button`. A `success-container` appears and the description appears on `/transactions` and `/budget`.
- **Budget split.** In `Purchase` mode, select another budget checkbox in `budget-split-fields`. Selected budgets default to equal percentages (`50/50` for two, `33.33/33.33/33.34` for three) and show computed amounts. Edit the inputs labelled `<budget> budget percentage`; `budget-split-total` must read `Total: 100.00%`. After submitting, open the transaction detail and confirm every linked budget entry and amount appears.
- **Split only.** Select `transaction-mode-selector` option `split_only`. Fill description, amount, and currency, then submit. A `success-container` appears and the expense appears on `/transactions` without a new budget entry on `/budget`.
- **Budget adjustment.** Select `transaction-mode-selector` option `budget_adjustment`. Choose `credit-radio` or `debit-radio`, fill description, amount, and currency, then submit. The budget total changes by the chosen direction and no expense row is created.
- **Transfer.** Select `transaction-mode-selector` option `transfer`. The `dashboard-transfer-container` shows `From budget` (defaults to the first budget), `To budget`, `Amount`, `Currency`, `Date`, and `Note (optional)`. Choose a different destination, enter an amount, and click `Record transfer`. `transfer-success-container` shows `Transfer recorded successfully.` and both budgets show the paired entries.
- **Proof.** Capture `dashboard-form.png` before submitting and `dashboard-success.png` plus `dashboard-success.aria.txt` after submitting. Then open `/transactions` and `/budget` and capture their screenshots/ARIA snapshots showing the persisted record.

Example steps for a purchase:

```json
[
  { "action": "goto", "path": "/" },
  { "action": "expectVisible", "testId": "dashboard-container" },
  { "action": "fill", "testId": "description-input", "value": "Skill proof groceries" },
  { "action": "fill", "testId": "amount-input", "value": "50" },
  { "action": "select", "testId": "currency-select", "value": "GBP" },
  {
    "action": "click",
    "testId": "submit-button",
    "waitForTestId": "success-container",
    "screenshot": "dashboard-success.png",
    "aria": "dashboard-success.aria.txt"
  }
]
```

Run it with `node .agents/skills/verify-split-expense/scripts/browser.mjs --run-id <id> run --steps <steps.json>`.

## Gotchas

- `--equal-default-share` matters for multi-member groups. The seed endpoint creates users with an empty `firstName`; the browser helper fills it for every seeded user because the Dashboard schema rejects an empty `FirstName`.
- In `purchase` mode the amount debits the selected budget as well as creating the expense. Do not use it when proving a budget-neutral expense.
- A transfer needs at least two budgets in the group. With fewer than two, the UI explains that a second budget is required.
- The success toast is transient. Prove persistence from the Transactions and Budget pages after navigating away.
- Bank-linked rows and bank-source Dashboard routes are out of scope; bank imports are legacy.
