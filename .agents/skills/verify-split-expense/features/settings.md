# Manage settings

Settings lets a member change the group name, default currency, default share percentages, transaction categories, and budget categories, then save all changes together.

## Sub-features

- `settings-group` edits the group name.
- `settings-currency` changes the group's default currency.
- `settings-shares` edits each member's default share percentage and shows the running total.
- `settings-budgets` adds and removes budget categories.
- `settings-categories` creates categories and rules, renames, merges, archives, and excludes categories from insights.
- `settings-save` validates the share total, saves changes, and shows success or validation feedback.

## How to get to it (user POV)

- Choose `Settings` in the sidebar.
- Open `/settings` directly while signed in.

## Driving it with browser.mjs

Preconditions:

- The stack is up and `doctor` passes for the run.
- Seed a group with at least one budget and at least one member. The seeded auth alias is signed in.

- **Group info.** Open `/settings` and wait for `settings-container`. In `group-info-section`, fill `group-name-input` with a new name.
- **Currency.** In `currency-section`, select a new default currency with `currency-select`.
- **Shares.** In `shares-section`, change each member's percentage using `user-<userId>-percentage`. `total-percentage` updates live and turns invalid when the total is not 100.
- **Budgets.** In `budgets-section`, fill `new-budget-input` (and optional `new-budget-description-input`) and click `add-budget-button`. The new budget appears in the list. Click `remove-budget-<index>` to mark an existing budget for removal.
- **Save.** Click `save-all-button`. When shares total 100 and changes exist, the button is enabled; on success a success container appears. When the total is not 100, `validation-error` appears and the button is disabled.
- **Proof.** Capture the Settings page before saving, the validation error state when shares are invalid, and the success state plus a reload showing persisted group name/currency/budget changes. Save screenshots and ARIA snapshots under `.verify/artifacts/<run-id>/`.

## Gotchas

- `save-all-button` stays disabled until a change is made and shares total exactly 100%. Use `no-changes-message` to confirm the initial clean state.
- Removing a budget in Settings soft-deletes it; re-adding the same name resurrects it. Budget rename lives on the Budget page, not Settings.
- The default share percentages prefill the Dashboard split fields and scheduled-action splits. Changing them affects new entries, not existing ones.
- Categories and budget categories are separate sections. Category rules can be shared with the group only through the explicit consent checkbox.
- Bank-related settings are not part of this feature; bank imports are legacy.
