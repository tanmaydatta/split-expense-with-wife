# Spending overview - kanban

**Updated:** 2026-11-29
**Mirrors:** team tasks `task_0001`-`task_0007` (source of truth: `team_status` / `team_task list`)
**Plan:** [2026-11-29-spending-overview.md](../superpowers/plans/2026-11-29-spending-overview.md)
**Design:** [2026-11-29-spending-overview-design.md](../superpowers/specs/2026-11-29-spending-overview-design.md)

## Board

| Blocked | In progress | In review | Done |
| --- | --- | --- | --- |
| T2, T3, T4, T5, T6, T7 | - | T1 | - |

## Current focus

**T1 - Spending report API** (`feat/spending-report-api`, commit `e3e5648`): 9/9 focused, full worker suite 448 passed / 8 skipped, tsc and biome clean. Review findings fixed; independent re-review pending the deepseek v4.1 flash model gate.

## Tasks

| ID | Task | Branch | Deliverable | Gate |
| --- | --- | --- | --- | --- |
| task_0001 | T1 - Spending report read model and API | `feat/spending-report-api` | `POST /spending_report` from the unified ledger arms; totals, coverage, categories, merchants, months, my share | worker tests + lint -> agent review -> PR |
| task_0002 | T2 - Reports shell and headline | `feat/reports-headline` | `/reports` scope bar + Spent / Funded / Left + household/my-share | RTL + full tests + lint -> review -> PR |
| task_0003 | T3 - Category and merchant breakdown | `feat/reports-breakdown` | Categories/Merchants, uncategorised, exclusions line, drilldown | RTL + full tests + lint -> review -> PR |
| task_0004 | T4 - Reports monthly trend | `feat/reports-trends` | 6M/1Y/All stack, "so far", one change callout | RTL + full tests + lint -> review -> PR |
| task_0005 | T5 - Category confidence and review loop | `feat/category-review` | Migration 0036, `/spending_review`, `/reports/review`, one-tap rule | worker + frontend tests + lint -> review -> PR |
| task_0006 | T6 - History cleanup, merge and rename | `feat/category-history-cleanup` | Migration 0037, audit, bounded history pass, Settings controls | worker + frontend tests + lint -> review -> PR |
| task_0007 | T7 - Reports cutover and docs | `feat/reports-cutover` | Redirects, sidebar, Budget Detail summary, E2E, docs | E2E + full tests + lint -> review -> PR |

## Rules

- Nothing moves to **In progress** until the plan is approved and the Cline agent model is **deepseek v4.1 flash**.
- A task moves to **Done** only after tests + lint pass, the independent agent review passes, and its PR exists in the `gh stack`.
- Update this file whenever `team_task` status changes so the repo board matches the runtime board.
