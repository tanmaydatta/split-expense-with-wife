# Spending overview - design specification

**Date:** 2026-11-29
**Status:** Proposed; amends the reporting scope of the transaction-first design
**Repository:** `tanmaydatta/split-expense-with-wife`
**Supersedes:** the reporting scope of `2026-11-07-reports-categories.md` (that plan is not implemented)
**Builds on:** `2026-11-07-transaction-first-budget-app-design.md`

## Goal

One screen answers three questions at a glance: **how much did we spend, on what, and how is that trending** - without the user reconciling Monthly Budget, Budget Insights and Budget Availability themselves.

## Why now

The app exposes four different money numbers:

| Surface | Counts | Scope |
| --- | --- | --- |
| Expenses/ledger | purchases and their splits | all time |
| Budget "Available" | lifetime credits + debits | one budget |
| Budget Trends | debit-only budget entries | one budget, calendar months |
| Budget Insights | debit-only budget entries | all budgets, date range |

They disagree by construction: different scope, different exclusion rules, different date windows, and split-only expenses never appear in either report. The user cannot tell which number to trust, and correctly suspects that not every transaction is spending or income.

## Decision

### 1. The unified ledger is the single source

`ledger_list` already represents linked expense + budget records as **one** purchase row, a standalone budget movement as one `budget_adjustment` row, and a paired budget transfer as one `transfer` row. Spending totals are computed from that same read model - never by adding transactions and budget entries separately.

This amends the earlier "aggregated spending comes from budget debits" constraint. The reason is that the ledger dedupes by construction, so including purchase rows does not double count, and it covers split-only expenses that budget-entry-only reports silently omit.

### 2. Flow is explicit, not inferred from sign

Every ledger row maps to exactly one flow:

| Flow | Ledger row | Spend? |
| --- | --- | --- |
| Spend | `purchase` | yes |
| Spend | `budget_adjustment` debit (negative amount) | yes |
| Funding | `budget_adjustment` credit (positive amount) | no |
| Transfer | `transfer` | no |
| Refund | credit marked refund (later task) | reduces spend |
| Income | not modelled in v1 | no |

`budget_adjustment` credits are **funding**, never income. The UI must not call them income. A later task adds an explicit override so a credit can be marked refund or income without changing the default.

### 3. Glossary shown in the UI

- **Spent** - ledger spend rows for the selected period, one row per real event, transfers excluded.
- **Funded** - budget credits for the period (money moved into pools).
- **Left** - funded minus spent for the period, not lifetime availability.
- **Bill / plan** - never a spend by itself; the expense it creates is.
- **My share** - the current user's share from `transactions.metadata.owedAmounts`, keyed by the user's first name and clamped to the purchase amount. Duplicate first names or missing metadata are **household only**, never silently attributed. Budget-only spend has no person split and is also labelled **household only**.

One currency at a time, original amounts, no conversion.

### 4. One screen

```
Household ▾   September 2026 ▾   GBP ▾   so far        [Household | My share]

Spent £2,431   ▲ 8% vs Aug      Funded £2,600      Left £169
92% categorised · £118 to review                              [ Review ]

On what            Categories | Merchants                       vs Aug
Groceries          £820   34%  ███████                         +£60
Eating out         £410   17%  ████                            +£90 ▲
Transport          £260   11%  ██                              −£15
Uncategorised      £118    5%  ██                              [Fix]

Trends   [6M] [1Y] [All]                             metric: Spend
  ▁▂▃▅▄▆▇   (current month shown as "so far", not a drop)
  "Eating out is up £90 vs your 3-month average"
```

Rules:

- Defaults: household, current UTC month to date, group default currency, all budgets.
- The scope line always states budget scope, period, currency and "so far" where the period is incomplete.
- Uncategorised is always a visible row, never hidden.
- Deltas compare with the immediately preceding period of equal length; the current partial month is compared with the same number of days and labelled "to date".
- Tapping a category opens the existing ledger filtered by category, budget and date range.
- The current day is cut at the current UTC second ("so far"), so a same-day future-dated row is excluded even though `ledger_list` may include it.

### 5. Category quality is visible, not assumed

`record_categories.source` already records `manual | scheduled | linked | rule | provider | ai | uncategorised`. The report shows coverage and a review queue rather than pretending categories are perfect:

- Headline coverage: categorised amount, uncategorised amount, and rows to review.
- **Uncategorised is a real bucket**, not an error state.
- Review queue sorted by amount at risk (largest first), with inline fix and optional "always categorise <merchant> as <category>" writing the existing `category_rules` table.
- Manual choices always win; AI never overwrites a manual choice.
- Linked purchase categories are aligned: the expense category is canonical; the report surfaces pairs whose budget side disagrees instead of mixing them.

A later task adds `confidence` and `review_state` to `record_categories`, with existing rows treated as trusted, so a review queue can exist without a mass backfill. The queue is ordered by amount at risk; a manual save clears the row and marks the sidecar trusted, and a description rule applies to future saves.

### 6. History and future are both corrected

- **Future:** default flow rules plus one-tap rules from the review queue.
- **History:** a suggested pass flags old `uncategorised` and `ai` rows for review; it never rewrites `manual` rows. Category rename and merge (with audit) fix a taxonomy that has become a junk drawer.

### 7. Category exclusions do not change the headline

Existing `excludeFromInsights` remains a breakdown preference, not a way to make spending disappear. The headline total always includes spend; excluded categories appear as a separate line in the breakdown. This differs from Budget Insights today and must be called out in the release notes.

## Non-goals

- No changes to `transactions`, `transaction_users`, `user_balances`, `budget_totals`, split maths or soft-delete semantics.
- No monthly limits, envelopes or caps per spending category.
- No income modelling, cash-flow statement or bank-account-only accounting in this plan.
- No cross-currency totals or FX.
- No AI model change. The product's category model is outside this plan.
- No automatic reinterpretation of historical rows using fuzzy matching.
- Old routes and contracts keep working until the cutover task.

## Cross-cutting acceptance tests

1. A linked GBP purchase counts once in spend and appears once in the breakdown.
2. A split-only expense counts once and has `myShare`; a budget-only debit counts once and has no share.
3. A budget credit increases Funded and Left but never Spent.
4. A paired transfer is zero spend and appears once in the ledger, not in the report.
5. A refund marked as refund reduces spend (after the flow-override task) and never increases income.
6. Same budget + same period + same currency: report spend equals the sum of ledger spend rows for those filters.
7. Saved exclusions do not change the headline; they only change the breakdown presentation.
8. Uncategorised spend is always visible and reviewable.
9. Manual categories survive late AI results and never regress.
10. Multi-currency, archived budgets, deleted rows and future rows remain isolated and excluded correctly.

## Rollout

- Additive API and a new `/reports` route. No migration in the first two tasks.
- The review-state migration is additive and must not auto-deploy to production; follow `docs/deployment.md`.
- Old Trends and Budget Insights stay until the cutover task, which redirects them to equivalent `/reports` parameters.
- Every task ships as its own PR in a `gh stack`; no task is merged without an independent agent review.
