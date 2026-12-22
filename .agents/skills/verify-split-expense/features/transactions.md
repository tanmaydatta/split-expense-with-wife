# Review transactions

The Transactions page combines the group's expenses and budget ledger into one searchable, filterable list. Users can expand a row for details, open expense or budget entry detail pages, and delete rows with immediate feedback.

## Sub-features

- `tx-list` shows purchases, budget entries, and transfers in newest-first order with pagination.
- `tx-filters` searches description and filters by UTC date, amount range, currency, direction, category, budget, and sort order.
- `tx-expand` expands a row to show full description and links to linked records.
- `tx-detail` opens `/transaction/:id` or `/budget-entry/:id` with linked-record cross-navigation.
- `tx-delete` removes an expense or budget entry and cascades to its linked sibling.

## How to get to it (user POV)

- Choose `Transactions` in the sidebar.
- Open `/transactions` or `/expenses` directly while signed in.
- Use a row's `View transaction details` or `View budget entry` action after expanding it.
- On mobile, tap a transaction card to expand it.

## Driving it with browser.mjs

Preconditions:

- The stack is up and `doctor` passes for the run.
- Seed at least two expenses with distinct descriptions, amounts, and directions, and at least one budget entry. Use a two-member group so direction filters are meaningful.
- The seeded auth alias is signed in.

- **List entry.** Navigate to `/transactions`. `expenses-container` is visible and shows the seeded rows; `show-more-button` appears when more than one page exists.
- **Search.** Fill `search-input` (placeholder `Search expenses by description`) with a unique description fragment. The matching row remains and non-matching rows disappear. Reload and confirm the query is preserved in the URL and input.
- **Filter and sort.** Open the `Filters` summary if collapsed, then use comboboxes named `Direction`, `Currency`, `Category`, and `Sort by`, and inputs labelled `Total amount minimum`, `Total amount maximum`, `Date from (UTC)`, and `Date to (UTC)`. Confirm rows narrow and sort changes. `clear-all-filters` resets the filters.
- **Expand row.** Click a `ledger-row-purchase` row. `ledger-row-details` and `full-description` appear with the complete description and any linked-record button.
- **Delete expense.** Click the row's delete button (`aria-label` `Delete purchase`). A success container appears and the row leaves the list; a linked budget entry also disappears from `/budget`.
- **Detail page.** Open `/transaction/<id>` from the expanded row or URL. `transaction-detail-page` shows the expense, linked budget entry when present, and a `Delete expense` button. Deletion opens `Delete expense?` confirmation.
- **Proof.** Capture the filtered list, an expanded row, and the post-delete state as screenshots and ARIA snapshots under `.verify/artifacts/<run-id>/`. Verify deletion by revisiting `/transactions` or `/budget`.

## Gotchas

- `/transactions` and `/expenses` are aliases for the same page.
- Filters and search are stored in the URL; reload and browser back/forward must preserve them. Clear filters to restore the default list.
- Direction is the signed-in member's net share when the expense was created, not payment status. `You are owed`, `You owe`, and `No net balance` map to `owed`, `owe`, and `zero`.
- Amount filters use each entry's original currency and ignore the credit/debit sign.
- Date filters are inclusive UTC calendar dates. The seed handler uses creation time, so choose dates that include the seeded rows.
- Deleting a transfer asks to remove both sides. Deleting a linked expense or budget entry cascades to its sibling.
- `getByTestId` uses `data-test-id`; the browser helper already sets this attribute.
