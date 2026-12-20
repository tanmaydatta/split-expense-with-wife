# Manage scheduled actions

Scheduled Actions lets a member create recurring expense or budget entries, filter and sort the action list, pause or resume actions, delete them with confirmation, inspect execution history, and run or reschedule the next execution.

## Sub-features

- `sa-list` lists action cards with type, frequency, status, amount, next run, and pagination.
- `sa-filters` filters by status, type, and frequency, sorts by recent/next run/name, and keeps choices in the URL.
- `sa-create-expense` creates a recurring expense with payer and split percentages.
- `sa-create-budget` creates a recurring budget credit or debit.
- `sa-edit` edits an action while locking its type and start date.
- `sa-toggle` pauses and resumes an action.
- `sa-delete` deletes an action through an accessible confirmation dialog.
- `sa-history` opens execution history, runs the action now, skips the next run, or sets a custom next date.

## How to get to it (user POV)

- Choose `Scheduled Actions` in the sidebar.
- Open `/scheduled-actions`, `/scheduled-actions/new`, `/scheduled-actions/<id>`, or `/scheduled-actions/<id>/edit` directly while signed in.
- Use a card's `History`, `Edit`, `Pause`/`Resume`, `Delete`, and `More setup`/`Hide setup` controls.

## Driving it with browser.mjs

Preconditions:

- The stack is up and `doctor` passes for the run.
- Seed a group with at least one budget and a 100% default share for a single-member group, or an equal split for a two-member group, using `--equal-default-share`.
- The seeded auth alias is signed in.

- **List and filters.** Open `/scheduled-actions`. `scheduled-actions-page` is visible. Change `Status`, `Type`, `Frequency`, and `Sort by` controls inside `Filter and sort scheduled actions`; the matching count status updates and the URL keeps the choices. `Clear filters` removes the three filters while keeping the sort.
- **Create expense.** Open `/scheduled-actions/new`. Choose `sa-action-expense`, pick a frequency (`sa-frequency-daily`, `sa-frequency-weekly`, or `sa-frequency-monthly`), keep or change `sa-start-date`, fill `sa-exp-description`, `sa-exp-amount`, choose `sa-exp-currency`, choose `sa-exp-paid-by`, and confirm split percentages total 100%. Click `sa-submit` and wait for `success-container`. Return to `/scheduled-actions` and find the card containing the description, `Add Expense`, frequency, and `Active`.
- **Create budget.** Repeat on `/scheduled-actions/new` with `sa-action-budget`, filling `sa-budget-description`, `sa-budget-amount`, `sa-budget-currency`, `credit-radio` or `debit-radio`, and `budget-radio-<budget name>`. Submit and confirm the card shows `Add to Budget`.
- **Pause/resume.** Click `sa-toggle-<id>` on a card. The card status changes between `Active` and `Paused` and persists after reload.
- **Delete.** Click `sa-delete-<id>`. The `Delete action?` alert dialog appears; confirm with `Delete` and confirm the card leaves the list. Escape or `Cancel` closes without deleting.
- **History and run now.** Open a card's `History`. On `/scheduled-actions/<id>`, `sa-upcoming` shows the next run. Click `sa-run-now` and confirm a history item appears; `sa-skip-next` advances the next date; `sa-custom-next-date-input` plus `sa-set-custom-next` sets a chosen date.
- **Proof.** Capture the list before and after creation/toggle/deletion, the action form before submit, and a history item after `Run now` as screenshots and ARIA snapshots under `.verify/artifacts/<run-id>/`.

## Gotchas

- The seed endpoint creates users with an empty `firstName`. The browser helper patches it for every seeded user; without that, the Dashboard form and scheduled-action split labels can fail validation.
- The scheduled-action form does not fall back to an equal split when `defaultShare` metadata is missing. Use `--equal-default-share` when seeding, or the split total stays 0% and `sa-submit` stays disabled.
- Start dates cannot be in the past. Use today or later and expect the displayed next date to account for server timezone handling.
- Editing locks action type and start date; those controls are disabled in edit mode.
- `Delete action?` uses an alert dialog. Focus starts on `Cancel`, Escape dismisses it, and the background cannot be operated while it is open.
- A created action is scheduled, not immediately executed. Use `Run now` on the history page to prove execution.
