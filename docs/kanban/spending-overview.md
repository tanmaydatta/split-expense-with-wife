# Spending overview - kanban

**Updated:** 2026-11-29
**Mirrors:** team tasks `task_0001`-`task_0007` (source of truth: `team_status` / `team_task list`)
**Plan:** [2026-11-29-spending-overview.md](../superpowers/plans/2026-11-29-spending-overview.md)
**Design:** [2026-11-29-spending-overview-design.md](../superpowers/specs/2026-11-29-spending-overview-design.md)

## Board

| Blocked | In progress | In review | Done |
| --- | --- | --- | --- |
| T6, T7 | - | T5 | T1, T2, T3, T4 |

## Current focus

**T5 - Category confidence and review loop** (`feat/category-review`): migration 0036, `/spending_review`, `/reports/review`, inline fixes and description rules. Worker 455 passed / 8 skipped, frontend 132 passed / 2 skipped, tsc and lint clean. Independent review before the PR.

## Tasks

| ID | Task | Branch | Deliverable | Gate |
| --- | --- | --- | --- | --- |
| task_0001 | T1 - Spending report read model and API | `feat/spending-report-api` | `POST /spending_report` from the unified ledger arms; totals, coverage, categories, merchants, months, my share | worker tests + lint -> agent review -> PR #156 |
| task_0002 | T2 - Reports shell and headline | `feat/reports-headline` | `/reports` scope bar + Spent / Funded / Left + household/my-share | RTL + full tests + lint -> review -> PR #157 |
| task_0003 | T3 - Category and merchant breakdown | `feat/reports-breakdown` | Categories/Merchants, uncategorised, exclusions line, drilldown | RTL + full tests + lint -> review -> PR #159 |
| task_0004 | T4 - Reports monthly trend | `feat/reports-trends` | 6M/1Y/All stack, "so far", one change callout | RTL + full tests + lint -> review -> PR #160 |
| task_0005 | T5 - Category confidence and review loop | `feat/category-review` | Migration 0036, `/spending_review`, `/reports/review`, one-tap rule | worker + frontend tests + lint -> review -> PR |
| task_0006 | T6 - History cleanup, merge and rename | `feat/category-history-cleanup` | Migration 0037, audit, bounded history pass, Settings controls | worker + frontend tests + lint -> review -> PR |
| task_0007 | T7 - Reports cutover and docs | `feat/reports-cutover` | Redirects, sidebar, Budget Detail summary, E2E, docs | E2E + full tests + lint -> review -> PR |

## Rules

- Nothing moves to **In progress** without the owner's go-ahead; the model gate is recorded in the PR.
- A task moves to **Done** only after tests + lint pass, the independent agent review passes, and its PR exists in the `gh stack`.
- Update this file whenever `team_task` status changes so the repo board matches the runtime board.
