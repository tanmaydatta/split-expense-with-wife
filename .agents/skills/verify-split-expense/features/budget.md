# Manage budgets

The Budget page shows what remains in a selected budget, lets the user switch or rename budgets, transfer between budgets, filter the entry history, inspect an entry, and delete entries or transfer pairs.

## Sub-features

- `budget-total` shows the selected budget's remaining totals per currency.
- `budget-select` switches budgets and opens the monthly breakdown.
- `budget-rename` renames a budget from its `Actions for <name>` menu with validation, cancel, and retry.
- `budget-transfer` records a paired transfer between two budgets.
- `budget-history` searches and filters entries, expands desktop rows, and paginates with `Show more`.
- `budget-detail` opens `/budget-entry/:id` with linked-expense cross-navigation.
- `budget-delete` deletes an entry or both sides of a transfer after confirmation.

## How to get to it (user POV)

- Choose `Budget` in the sidebar.
- Open `/budget` directly while signed in.
- Use `View Monthly Budget Breakdown` to open `/monthly-budget/<budgetId>`.
- Click an entry or use its expanded link to open `/budget-entry/:id`.

## Driving it with browser.mjs

Preconditions:

- The stack is up and `doctor` passes for the run.
- Seed a group with at least two budgets and entries in each, including a credit and a debit. The auth alias is signed in.
- For transfer recipes, both budgets are active and have distinct names.

- **Totals and selector.** Open `/budget`. `budget-container` is visible; the `Budget left` card shows per-currency remaining amounts for the selected budget. Select another budget using `budget-radio-<budget name>` and confirm totals and history switch.
- **Rename.** Click `button` named `Actions for <budget name>`, then `Rename budget`. In the `Rename budget` dialog fill `Budget name`, click `Save`, and confirm the new name appears on the page. Cancel closes without saving; a server error leaves the dialog open for retry.
- **Transfer.** Expand `Transfer between budgets`. Choose `From budget`, `To budget`, `Amount`, `Currency`, and optionally `Note (optional)`, then click `Record transfer`. A success message appears and both budgets show paired entries labelled as transfers.
- **History filters.** Use the search box (`Search this budget by description`) and the `Filters` controls (`Direction`, `Currency`, `Category`, `Date from (UTC)`, `Date to (UTC)`, amount range, `Sort by`). Confirm rows narrow, `clear-all-filters` restores them, and `Show more` loads another page when available.
- **Expand and detail.** Click a `budget-entry-item` row. The expanded card shows description, category/transfer label, and linked transaction link when present. Open `/budget-entry/<id>` and confirm `budget-entry-detail-page` shows the entry and linked expense.
- **Delete.** Click the row's delete button (`aria-label` `Delete budget entry`). A success container appears and the entry leaves the list. Deleting a transfer opens `Delete transfer?` and requires `Delete both entries`.
- **Proof.** Capture the Budget page before and after rename/transfer/delete, plus ARIA snapshots under `.verify/artifacts/<run-id>/`. Revisit `/budget` to prove persistence.

## Gotchas

- Budget rename is only available on the Budget page's budget selector menu, not from Settings.
- Transfer entries are paired. Deleting either side removes both and reverses both totals; the confirmation dialog names the other budget.
- Negative budget balances are allowed and are not an error.
- Budget history filters are independent of the `Budget left` lifetime total; the total is unaffected by list filters.
- A group with fewer than two budgets cannot record a transfer and shows an explanation instead.
- The `Add Transaction` Dashboard also offers a transfer mode; the Budget page form is the in-place entry point.
