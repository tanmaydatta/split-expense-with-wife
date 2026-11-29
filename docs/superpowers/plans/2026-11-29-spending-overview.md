# Spending overview implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add one `/reports` screen that shows Spent, Funded, Left, a category/merchant breakdown, and a monthly trend from the unified ledger, with a visible category-quality review loop.

**Architecture:** A read-only `POST /spending_report` aggregates the same ledger arms that `ledger_list` uses (purchase + standalone budget adjustment; transfers excluded), so linked expense/budget pairs count once. The frontend adds `/reports` and a review route; Task 5 adds `confidence`/`review_state` sidecars and the review queue, and Task 6 adds the bounded history pass. No accounting tables or split maths change.

**Tech Stack:** Cloudflare Workers, D1, Drizzle, TypeScript, React 18, TanStack Query, Recharts, styled-components/`components/ui`, Vitest (`@cloudflare/vitest-pool-workers`), Jest/RTL, Playwright, Yarn.

**Spec:** `docs/superpowers/specs/2026-11-29-spending-overview-design.md`

## Global Constraints

- **Agent model:** every implementation step and every reviewer must run on **deepseek v4.1 flash**. Do not use any other model for any part of this work. Set the Cline agent model before Task 1; `spawn_agent` has no model parameter, so the runtime default is what applies. Do not create scheduled tasks on another model.
- **Review Gate (mandatory, every task):** run the task's tests and lint → commit → capture `BASE_SHA=$(git rev-parse HEAD~1)` and `HEAD_SHA=$(git rev-parse HEAD)` → dispatch a reviewer subagent using `superpowers:requesting-code-review` with this plan's task, description, and SHAs → fix every Critical and Important finding → re-run tests → **only then** create the PR. A task without a passing review does not become a PR.
- **Stack:** base every branch on `main`. The open PR #153 (`feat/budget-detail-trends`) is independent; do not include it. Use the branch names in this plan, in order, with `gh stack init` / `gh stack add` / `gh stack submit`. Each PR targets the branch immediately below it.
- **No accounting changes:** `transactions`, `transaction_users`, `user_balances`, `budget_totals`, split maths and soft-delete semantics are read-only in this plan.
- **One event, one row:** a linked expense + budget entry counts once; a paired transfer is zero spend.
- **No category limits/envelopes.** Categories are classification only.
- **Money:** original currency only, never combined, two-decimal output. Dates are inclusive UTC `YYYY-MM-DD`; future rows are excluded; range ≤ 366 days; ≤ 5,000 spend rows; fail closed, never show partial totals.
- **Security:** endpoints require an authenticated completed-signup user and derive the household server-side; reject client-supplied group IDs; responses `Cache-Control: no-store`.
- **Migrations:** additive only; never auto-deploy to production; follow `docs/deployment.md`.
- **Tooling:** yarn only. Root checks: `yarn test --watchAll=false --runInBand`, `yarn lint`. Worker checks: `cd cf-worker && yarn test && yarn lint`.
- **Docs:** every task updates the docs it invalidates. Task 7 finalizes `docs/api.md`, `docs/category-insights.md`, `docs/codebase-map.md`, `docs/user-flows.md`, `README.md`.

## Review Focus

These are the failure modes no single test can catch by accident. Each has a named test in the owning task.

1. **Double counting a linked purchase.** A £47.83 purchase linked to a House budget entry appears once in spend, once in the breakdown, and never as an extra adjustment. Task 1.
2. **Treating funding as spending or income.** A £600 budget credit raises Funded and Left but never Spent. Task 1.
3. **Transfers leaking into spend.** A paired House→Food transfer contributes £0 spend and one ledger row. Task 1.
4. **Silently attributing household money to one person.** Budget-only debits have no share; the UI must say "household only". Tasks 1 and 2.
5. **A manual category being overwritten or lost.** Manual wins over AI, and a stale edit returns 409 instead of clobbering. Task 5.
6. **Parity drift.** For the same filters, report spend equals the sum of ledger spend rows. Task 1.

## File Structure

**Shared types**
- Create `shared-types/spending.ts`; export from `shared-types/index.ts`; add `"/spending_report"` and `"/spending_review"` to `ApiEndpoints`.

**Worker**
- Create `cf-worker/src/utils/ledger-query.ts` - the single definition of purchase/adjustment/transfer arms.
- Modify `cf-worker/src/handlers/ledger.ts` - import the arms; behaviour unchanged.
- Create `cf-worker/src/handlers/spending-report.ts` - `/spending_report`.
- Create `cf-worker/src/handlers/spending-review.ts` - `/spending_review` (Task 5).
- Modify `cf-worker/src/handlers/categories.ts` - rename/merge/review-history (Task 6).
- Modify `cf-worker/src/utils/categories.ts` / `category-ai.ts` - store confidence (Task 5).
- Modify `cf-worker/src/db/schema/schema.ts` + `cf-worker/src/db/migrations/0036_*.sql` and `0037_*.sql`.
- Modify `cf-worker/src/index.ts` - routes.
- Create `cf-worker/src/tests/spending-report.test.ts`, `spending-review.test.ts`, `category-maintenance.test.ts`.

**Frontend**
- Create `src/hooks/useSpendingReport.ts`, `src/hooks/useSpendingReview.ts`.
- Create `src/pages/Reports/index.tsx`, `ScopeBar.tsx`, `Headline.tsx`, `Breakdown.tsx`, `Trends.tsx`, `Review.tsx`, `index.css`.
- Create tests beside each component.
- Modify `src/AppWrapper.tsx`, `src/components/Sidebar/index.tsx`, `src/pages/Budget/BudgetDetail.tsx` (Task 7).
- Create `src/e2e/spending-overview.spec.ts` (Task 7).

**Docs**
- Create/keep the spec and this plan.
## Task 1: Spending report read model and API

**Branch:** `feat/spending-report-api` (bottom of the stack, based on `main`)
**Deliverable:** `POST /.netlify/functions/spending_report` returns the totals, coverage, categories, merchants and months defined below; no UI.

**Interfaces:**
```ts
export interface SpendingReportRequest {
  dateFrom: string; dateTo: string; currency: string; budgetId?: string;
}
export interface SpendingReportResponse {
  dateFrom: string; dateTo: string; currency: string; budgetId: string | null;
  totals: { spend: number; funded: number; left: number; myShare: number;
            householdOnlySpend: number; previousSpend: number | null; changePct: number | null };
  coverage: { categorised: number; uncategorised: number; count: number };
  categories: Array<{ id: string | null; name: string; spend: number; share: number;
                      previousSpend: number | null; count: number; excluded: boolean }>;
  merchants: Array<{ name: string; spend: number; count: number }>;
  months: Array<{ month: string; spend: number; byCategory: Record<string, number> }>;
  excluded: { spend: number; count: number };
}
```

**Semantics locked here:** `spend` = `purchase` rows + `budget_adjustment` rows with `amount < 0`; `funded` = adjustment rows with `amount > 0`; `transfer` = 0; `left = funded - spend`; `myShare` = `metadata.owedAmounts[currentUserFirstName]` clamped to the purchase magnitude (0 when absent or the first name is not unique); `householdOnlySpend` = budget-only spend + purchases with no attributable share; `previousSpend` runs the same query over the immediately preceding equal-length period and is `null` when that period has no rows; `excluded` reports saved-exclusion spend but never removes it from the headline.

- [ ] **Step 1: Write failing API tests** in `cf-worker/src/tests/spending-report.test.ts`: auth 401; linked £47.83 purchase once; split-only £25 once with `myShare ≈ 12.5`; standalone debit −£30 in spend; credit +£500 in funded not spend; £100 transfer zero; deleted/future excluded; USD isolated; archived budget rejected; foreign group 404; >366 days and bad currency 400; `sum(months.spend) === totals.spend`; `sum(categories.spend) === totals.spend`.
- [ ] **Step 2: Run** `cd cf-worker && yarn test src/tests/spending-report.test.ts`; verify 404/import failures.
- [ ] **Step 3: Add** `shared-types/spending.ts`, export it, and register `"/spending_report"` in `ApiEndpoints`.
- [ ] **Step 4: Extract** `cf-worker/src/utils/ledger-query.ts` from `handlers/ledger.ts`: `buildPurchaseArm`, `buildBudgetAdjustmentArm`, `buildTransferArm`, `buildLedgerUnion`, `RawLedgerRow`. `ledger.ts` imports them; no SQL text changes.
- [ ] **Step 5: Run** `cd cf-worker && yarn test src/tests/ledger.test.ts`; verify all existing ledger tests still pass.
- [ ] **Step 6: Implement** `getSpendingReport(env, groupId, userId, input)` in `handlers/spending-report.ts`: validate input (dates, ≤366 days, `^[A-Z]{3}$`, budget ownership and `deleted IS NULL`), build the union with the same arms, aggregate from the bounded union (at most 5,001 rows), compute coverage/merchants/months, map to the response. Category for purchases is the `expense` sidecar; for adjustments the `budget` sidecar. Use `metadata.owedAmounts[currentUserFirstName]` for `myShare` (names are the existing metadata keys; duplicate first names fall back to household-only). Round only at output.
- [ ] **Step 7: Wire** `case "spending_report"` in `index.ts`; return `no-store`; cap rows at 5,000 and fail closed with 413/422 rather than partial data.
- [ ] **Step 8: Run** `cd cf-worker && yarn test src/tests/spending-report.test.ts src/tests/ledger.test.ts && yarn lint`.
- [ ] **Step 9: Commit** `feat: add spending report api` (include the spec and this plan).
- [ ] **Step 10: Review Gate**, then `gh stack init` on `main`, `gh stack add feat/spending-report-api`, `gh stack submit`. PR body: task number, test commands and results, review outcome.

## Task 2: Reports shell and the Spent / Funded / Left headline

**Branch:** `feat/reports-headline` (on top of Task 1)
**Deliverable:** `/reports` renders the scope bar and headline with real data; no breakdown or trend yet.

**Interfaces:** `useSpendingReport(input)` returns the Task 1 response. `/reports` reads and writes `budget`, `dateFrom`, `dateTo`, `currency`, `preset` in the URL. Defaults: group `metadata.defaultCurrency` (fallback `GBP`), current UTC month to today, all budgets.

- [ ] **Step 1: Write failing tests** in `src/pages/Reports/Reports.test.tsx`: loading; error with retry; headline values; "so far" for a partial month; "vs last month to date" delta; currency and budget changes refetch with the new params; mobile stacking; `My share` toggle shows the share and the "household only" note.
- [ ] **Step 2: Run** `yarn test --watchAll=false --runInBand src/pages/Reports/Reports.test.tsx`; verify the route/page is missing.
- [ ] **Step 3: Add** `useSpendingReport` with query key `["spending-report", identity, input]`, `staleTime: 60000`, `retry: false`, no polling.
- [ ] **Step 4: Add** `src/pages/Reports/index.tsx`, `ScopeBar.tsx`, `Headline.tsx`: scope controls, exact copy `Spent`, `Funded`, `Left`, coverage text, `Household | My share` toggle, `Review` button placeholder disabled until Task 5.
- [ ] **Step 5: Wire** `<Route path="/reports" element={<Reports />} />` and a `Reports` sidebar item; do not remove Budget insights yet. Add `/reports` to the page-title map.
- [ ] **Step 6: Run** focused test, `yarn test --watchAll=false --runInBand`, `yarn lint`.
- [ ] **Step 7: Commit** `feat: add reports headline`.
- [ ] **Step 8: Review Gate**, then `gh stack add feat/reports-headline`, `gh stack submit`.

## Task 3: Category and merchant breakdown with coverage

**Branch:** `feat/reports-breakdown` (on top of Task 2)
**Deliverable:** the "On what" band with Categories/Merchants, uncategorised row, exclusion line, delta, and drilldown.

**Interfaces:** `Breakdown({ data, mode, onModeChange })`. Drilldown URL uses existing ledger filters: `/transactions?categoryId=<id|uncategorised>&dateFrom=<from>&dateTo=<to>&currency=<code>&spendingOnly=1` plus `budget=<id>` when a single budget is selected. The ledger treats `uncategorised` as a reserved sentinel and `spendingOnly` as a sign guard so the drilldown matches the report amount.

- [ ] **Step 1: Write failing tests** in `src/pages/Reports/Breakdown.test.tsx`: categories sorted by spend; share percentages sum to 100; delta sign/format; uncategorised visible; excluded category shown in the separate line and still in the headline; merchant mode groups and sorts; drilldown URL exact.
- [ ] **Step 2: Run** the focused test; verify it fails.
- [ ] **Step 3: Implement** `Breakdown.tsx` and `CoverageBar.tsx`; reuse the `Surface`/`UiButton` primitives and the insight colors. No charting yet.
- [ ] **Step 4: Wire** drilldown links with `buildLedgerUrl(...)`; add a test for URL encoding.
- [ ] **Step 5: Run** focused test, full frontend test, `yarn lint`.
- [ ] **Step 6: Commit** `feat: add reports breakdown`.
## Task 4: Monthly trend with "so far" and a plain-language delta

**Branch:** `feat/reports-trends` (on top of Task 3)
**Deliverable:** the Trends band: stacked monthly spend, 6M/1Y/All, current month marked "so far", one change callout.

**Interfaces:** `Trends({ currency, budgetId, dateTo })`. Range `6M | 1Y | All`; `All` is capped at 12 months by the report API's 366-day limit and is tooltipped accordingly. The chart uses its own `useSpendingReport` query over the longer range; the latest complete month is compared with the mean of the previous three complete months.

- [ ] **Step 1: Write failing tests** in `src/pages/Reports/Trends.test.tsx`: 6 bars for 6M; 12 for 1Y; `All` uses every returned month; current month labelled "so far"; no-data message; callout names the category and signed amount; selecting a category filters the stack; mobile height/labels.
- [ ] **Step 2: Run** the focused test; verify it fails.
- [ ] **Step 3: Implement** `Trends.tsx` with Recharts: top five categories + `Other categories`, `isAnimationActive={false}`, accessible text summary, no average line on the chart itself.
- [ ] **Step 4: Add** the callout as text (not a tooltip): `"<Category> is up £90 (32%) vs your 3-month average"` or the down/no-change variant. Keep it to one sentence.
- [ ] **Step 5: Wire** the band into `/reports` with `range` and `categoryId` in the URL; preserve filters on reload.
- [ ] **Step 6: Run** focused test, full frontend test, `yarn lint`.
- [ ] **Step 7: Commit** `feat: add reports trends`.
- [ ] **Step 8: Review Gate**, then `gh stack add feat/reports-trends`, `gh stack submit`.

## Task 5: Category confidence and the review loop

**Branch:** `feat/category-review` (on top of Task 4)
**Deliverable:** `confidence`/`review_state` on categories, a `/spending_review` queue, and `/reports/review` with inline fixes and one-tap rules.

**Interfaces:**
```ts
export interface SpendingReviewRow {
  recordKind: "expense" | "budget"; recordId: string; date: string;
  description: string; amount: number; currency: string;
  categoryId: string | null; categoryName: string | null;
  source: string; confidence: number | null;
  reviewState: "trusted" | "suggested" | "needs_review"; version: number;
}
export interface SpendingReviewResponse { rows: SpendingReviewRow[]; total: number; toReviewAmount: number; }
```

- [ ] **Step 1: Write failing tests** in `cf-worker/src/tests/spending-review.test.ts`: AI acceptance stores `confidence` and `review_state='suggested'`; manual stores `trusted`; manual is never overwritten by AI; `/spending_review` sorts by amount desc and returns only spend rows needing review; fixing via `record-category` with the correct version clears the row; stale version 409; foreign group 404; report `coverage.toReview` decreases after the fix.
- [ ] **Step 2: Run** `cd cf-worker && yarn test src/tests/spending-review.test.ts`; verify it fails.
- [ ] **Step 3: Add migration** `cf-worker/src/db/migrations/0036_record_category_review.sql`: `confidence INTEGER`, `review_state TEXT NOT NULL DEFAULT 'trusted'`, `reviewed_at TEXT`, plus `CREATE INDEX record_categories_review_idx ON record_categories(group_id, review_state)`. Update `schema.ts`. Existing rows stay `trusted`; Task 6 flags history.
- [ ] **Step 4: Return confidence from AI** (`acceptedCategoryAnswer` → `{ category, confidence }`, where confidence is 0–100), store it on the sidecar; set `review_state` by source (`manual|rule|scheduled|linked → trusted`, `ai|provider → suggested`, `uncategorised → needs_review`). Keep AI failures non-blocking.
- [ ] **Step 5: Extend** the report coverage with `toReview` and `lowConfidence` (optional fields, additive) and add `handlers/spending-review.ts` with `POST /spending_review`.
- [ ] **Step 6: Write failing UI tests** in `src/pages/Reports/Review.test.tsx`: queue order; inline category select; "always categorise <merchant> as <category>" creates a rule; progress updates after save; error/409 message; empty state.
- [ ] **Step 7: Implement** `useSpendingReview`, `src/pages/Reports/Review.tsx`, route `/reports/review`, and enable the `Review` button on `/reports` with the count.
- [ ] **Step 8: Run** worker tests (`spending-report`, `spending-review`, `category-*`), full frontend test, `yarn lint`, `cd cf-worker && yarn lint`.
- [ ] **Step 9: Commit** `feat: add category review loop`.
- [ ] **Step 10: Review Gate**, then `gh stack add feat/category-review`, `gh stack submit`. Include the migration runbook note (additive; do not auto-deploy).

## Task 6: History cleanup, category merge and rename

**Branch:** `feat/category-history-cleanup` (on top of Task 5)
**Deliverable:** a bounded history-review pass and category maintenance (rename/merge) with audit, so a wrong or junk-drawer taxonomy can be fixed safely.

**Interfaces:**
```ts
// POST /categories adds:
| { action: "rename"; id: string; name: string }
| { action: "merge"; sourceId: string; targetId: string }
// New, bounded and idempotent:
POST /categories/review-history { dateFrom: string; dateTo: string; limit?: number } // max 5000
```
`merge` atomically reassigns `record_categories.category_id` and `category_rules.category_id`, archives the source (`archived_at`), and writes one audit row. It never deletes records, never merges into an archived category, and never merges a category into itself.

- [ ] **Step 1: Write failing worker tests** in `cf-worker/src/tests/category-maintenance.test.ts`: rename trims/validates and rejects duplicates; merge reassigns sidecars and rules, archives source, leaves target active, writes an audit row, and removes no financial rows; merge rejects foreign/archived/self targets; history pass flags only `source='ai'` or `category_id IS NULL` rows in range, leaves `manual` untouched, is idempotent on re-run, and enforces the 5,000 cap; report totals are unchanged by rename/merge.
- [ ] **Step 2: Run** `cd cf-worker && yarn test src/tests/category-maintenance.test.ts`; verify it fails.
- [ ] **Step 3: Add migration** `cf-worker/src/db/migrations/0037_category_audit.sql`: `category_audit(id, group_id, action, source_id, target_id, actor_id, created_at, payload)`, indexes on `(group_id, created_at)` and `(group_id, source_id)`. Update `schema.ts`.
- [ ] **Step 4: Extend** `handlers/categories.ts` with `rename` and `merge` using one `db.batch()`; add `review-history` in the same handler or a small `handlers/category-history.ts`. Follow the existing auth/group-scoping and error shapes.
- [ ] **Step 5: Write failing UI tests** in `src/pages/Settings/CategoriesSection.test.tsx` and `src/pages/Reports/Review.test.tsx`: rename control; merge control with a target picker and confirmation; audit is not shown as financial data; "Review history" action shows the number flagged and a completion message; manual rows are not listed.
- [ ] **Step 6: Implement** the Settings controls and the review-history entry point on `/reports/review`. Reuse `ConfirmDialog`. No new design primitives.
- [ ] **Step 7: Run** worker tests (`category-*`, `spending-report`), full frontend test, `yarn lint`, `cd cf-worker && yarn lint`.
- [ ] **Step 8: Commit** `feat: add category maintenance and history review`.
- [ ] **Step 9: Review Gate**, then `gh stack add feat/category-history-cleanup`, `gh stack submit`. Include the migration runbook note.

## Task 7: Reports cutover and documentation

**Branch:** `feat/reports-cutover` (on top of Task 6)
**Deliverable:** one Reports destination in navigation, old insights links redirected where safe, the duplicate Budget Detail trends calculation removed, docs and E2E updated.

**Interfaces:** `/category-insights` redirects to `/reports` preserving `budget`, `dateFrom`, `dateTo`, `currency` when the URL has no temporary `exclude` parameters. If `exclude` is present, keep rendering the legacy page with a notice that this view is moving, so no user loses a filtered view. `/monthly-budget` routes keep their existing redirects. Sidebar shows `Reports`, not `Budget insights`.

- [ ] **Step 1: Write failing route tests** in `src/pages/Reports/Routing.test.tsx`: `/category-insights` without exclusions redirects and preserves params; with `exclude` it stays on the legacy page with a notice; sidebar has one Reports item and the correct active state; `/monthly-budget*` still redirects.
- [ ] **Step 2: Run** the focused routing test; verify it fails.
- [ ] **Step 3: Implement** the redirects and sidebar change in `AppWrapper.tsx` / `Sidebar.tsx`. Keep `/category-insights` code until the redirect is proven.
- [ ] **Step 4: Replace** the Budget Detail Trends chart with a compact summary card (`This month`, `Last month`, `Open in Reports →` linking to `/reports?budget=<id>`). Remove the now-unused `useMonthlyBudget`/`BudgetChart` usage from that page; do not delete shared chart files that another page still uses.
- [ ] **Step 5: Write the E2E spec** `src/e2e/spending-overview.spec.ts` for desktop and mobile: headline renders; category drilldown opens the ledger; trends render; review link reaches `/reports/review`; no "Budget insights" navigation item; `/category-insights` redirects.
- [ ] **Step 6: Update docs**: `docs/api.md` (new endpoints), `docs/category-insights.md` (superseded and redirect behavior), `docs/codebase-map.md` (routes/files), `docs/user-flows.md` (Reports flow), `README.md` (feature line), and add a note to `docs/superpowers/plans/2026-11-07-reports-categories.md` that its reporting scope is superseded. Add the release note: saved exclusions now affect the breakdown only, never the headline.
- [ ] **Step 7: Run** full frontend tests, `yarn lint`, worker tests, and the focused Playwright spec (local fixtures). Fix all failures.
- [ ] **Step 8: Commit** `feat: consolidate reports navigation`.
- [ ] **Step 9: Review Gate**, then `gh stack add feat/reports-cutover`, `gh stack submit`.

## Deferred (not in this stack)

- **Flow overrides** for credits: marking a credit as refund, income or settlement. v1 defaults every credit to funding; the report never calls it income. A follow-up plan adds `record_flows` and a refund line that reduces spend.
- **Negative-amount purchases** are counted at magnitude as spend in v1; the refund/flow-override follow-up owns the reversal semantics.
- **Cash-flow / income statement.** Out of scope until the household actually logs income.
- **Temporary exclusions parity.** `/reports` does not accept the old `exclude` params in this stack; Task 7 keeps the legacy Insights page for those URLs.
- **Merchant normalisation beyond trim/lowercase.** v1 groups by description and the merchant drilldown uses the ledger's substring search (`q`), so a merchant name can match similar descriptions. Exact merchant identity is a later improvement.
- **A visible budget chip on Transactions.** The budget drilldown is now a first-class filter that counts toward active filters and is removed by Clear, but it has no removable chip yet.
- **Receipts, account reconciliation, Plaid review changes.** Untouched.

## Self-Review

**1. Spec coverage**

| Spec requirement | Task |
| --- | --- |
| Single source: unified ledger, deduped | 1 |
| Flow rules: spend / funding / transfer | 1 |
| Glossary: Spent, Funded, Left, my share | 1 (API), 2 (UI) |
| One screen: headline, on what, trends | 2, 3, 4 |
| Scope labels, "so far", deltas | 2, 4 |
| Category quality: coverage, uncategorised, review queue | 3, 5 |
| Manual wins; AI never overwrites | 5 |
| History cleanup + taxonomy merge | 6 |
| Exclusions affect breakdown only | 1, 3, 7 (release note) |
| Old routes preserved until cutover | 7 |
| No accounting changes, no limits, no FX | Global Constraints; tests in 1 |

**2. Step scan.** Every step names one action and a checkable result. The only intentionally open detail is the SQL shape of the report aggregation; the semantics, inputs and assertions are fixed, and the implementation reuses the extracted ledger arms rather than redefining them.

**3. Type consistency.** `SpendingReportRequest/Response` are defined once in Task 1 and consumed unchanged in Tasks 2–5; Task 5 adds optional `coverage.toReview` / `coverage.lowConfidence`. `SpendingReviewRow.reviewState` uses the same three values as the migration default and the UI. `buildLedgerUrl` is the single drilldown helper.

**4. Review Focus coverage.** Linked-once, credit-not-spend and transfer-zero are Task 1 tests. Household-only attribution is Task 1 (API) and Task 2 (UI). Manual precedence and stale 409 are Task 5. Parity is Task 1's `sum(months) === sum(categories) === totals.spend` plus the ledger comparison.

**5. Proportion.** The plan is longer than the spec because seven independently reviewable PRs need their own gates and files. No task transcribes full implementations; signatures, semantics and assertions are the decision points.

**Known gaps accepted for v1:** refunds/income are funding by default; temporary exclusions keep the legacy page; merchants are description-based.

## Execution handoff

**Plan complete:** `docs/superpowers/plans/2026-11-29-spending-overview.md`
**Design:** `docs/superpowers/specs/2026-11-29-spending-overview-design.md`

Recommended execution: **native implementation + a fresh reviewer per task** (the tasks are small and interface-driven; the plan carries the design). The review gate is mandatory regardless of method, and every task lands as its own PR in the stack.

**Hard prerequisite:** the Cline agent model must be **deepseek v4.1 flash** before Task 1; every reviewer inherits the same requirement. No other model is permitted for any part of this work.

**Task board:** `task_0001`–`task_0007`, one per task above, each blocked until the plan is approved and the previous task's review passes.
