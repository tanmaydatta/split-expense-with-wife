import { createExecutionContext, env as testEnv } from "cloudflare:test";
import type {
	LedgerListResponse,
	SpendingReportResponse,
} from "split-expense-shared-types";
import worker from "../index";
import {
	completeCleanupDatabase,
	createTestUserData,
	setupAndCleanDatabase,
	signInAndGetCookies,
} from "./test-utils";

const env = {
	...testEnv,
	CATEGORIES_ENABLED: "true",
	CATEGORY_AI_ENABLED: "false",
	BUDGET_TRANSFERS_ENABLED: "true",
} as Env;

const today = () => new Date().toISOString().slice(0, 10);
const tomorrow = () => {
	const date = new Date();
	date.setUTCDate(date.getUTCDate() + 1);
	return date.toISOString().slice(0, 10);
};
const daysAgo = (days: number) => {
	const date = new Date();
	date.setUTCDate(date.getUTCDate() - days);
	return date.toISOString().slice(0, 10);
};

function callReport(body: unknown, cookie = "") {
	return worker.fetch(
		new Request("https://localhost:8787/.netlify/functions/spending_report", {
			method: "POST",
			headers: { Cookie: cookie, "Content-Type": "application/json" },
			body: JSON.stringify(body),
		}),
		env,
		createExecutionContext(),
	);
}

describe("Spending report API", () => {
	beforeAll(() => setupAndCleanDatabase(env));
	beforeEach(() => completeCleanupDatabase(env));

	async function fixture() {
		const users = await createTestUserData(env);
		const cookie = await signInAndGetCookies(
			env,
			users.user1.email,
			users.user1.password,
		);
		return { ...users, cookie };
	}

	async function post(f: { cookie: string }, path: string, body: unknown) {
		return worker.fetch(
			new Request(`https://localhost:8787/.netlify/functions/${path}`, {
				method: "POST",
				headers: { Cookie: f.cookie, "Content-Type": "application/json" },
				body: JSON.stringify(body),
			}),
			env,
			createExecutionContext(),
		);
	}

	async function seed(f: Awaited<ReturnType<typeof fixture>>) {
		const day = today();
		const responses = await Promise.all([
			post(f, "dashboard_submit", {
				expense: {
					amount: 47.83,
					description: "Tesco Groceries",
					currency: "GBP",
					paidByShares: { [f.user1.id]: 47.83 },
					splitPctShares: { [f.user1.id]: 50, [f.user2.id]: 50 },
				},
				budget: {
					amount: 47.83,
					description: "Tesco Groceries",
					currency: "GBP",
					budgetId: f.budgetIds.house,
				},
			}),
			post(f, "split_new", {
				amount: 25,
				description: "Split only dinner",
				currency: "GBP",
				paidByShares: { [f.user1.id]: 25 },
				splitPctShares: { [f.user1.id]: 50, [f.user2.id]: 50 },
			}),
			post(f, "budget", {
				amount: -30,
				description: "Cash payment from house fund",
				currency: "GBP",
				budgetId: f.budgetIds.house,
				groupid: f.testGroupId,
			}),
			post(f, "budget", {
				amount: 500,
				description: "Monthly House Funding",
				currency: "GBP",
				budgetId: f.budgetIds.house,
				groupid: f.testGroupId,
			}),
			post(f, "budget-transfer", {
				requestId: `req-${day}-${Math.random().toString(36).slice(2)}`,
				sourceBudgetId: f.budgetIds.house,
				destinationBudgetId: f.budgetIds.food,
				amount: 100,
				currency: "GBP",
				date: day,
				note: "House to Food transfer",
			}),
		]);
		for (const response of responses) {
			if (response.status !== 200) {
				throw new Error(`seed failed: ${response.status} ${await response.text()}`);
			}
		}
	}

	it("requires authentication", async () => {
		const response = await callReport({
			dateFrom: today(),
			dateTo: today(),
			currency: "GBP",
		});
		expect(response.status).toBe(401);
	});

	it("counts a linked purchase once, separates funding and transfers, and exposes my share", async () => {
		const f = await fixture();
		await seed(f);

		const response = await callReport(
			{ dateFrom: today(), dateTo: today(), currency: "GBP" },
			f.cookie,
		);
		expect(response.status).toBe(200);
		const data = (await response.json()) as SpendingReportResponse;

		expect(data.totals.spend).toBe(102.83);
		expect(data.totals.funded).toBe(500);
		expect(data.totals.left).toBe(397.17);
		expect(data.totals.myShare).toBe(36.42);
		expect(data.totals.householdOnlySpend).toBe(30);
		expect(data.coverage).toEqual({
			categorised: 0,
			uncategorised: 102.83,
			count: 3,
			toReview: 3,
			lowConfidence: 0,
		});
		expect(data.categories).toHaveLength(1);
		expect(data.categories[0]).toMatchObject({
			id: null,
			name: "Uncategorised",
			spend: 102.83,
			share: 100,
			count: 3,
			excluded: false,
		});
		expect(data.merchants.map((merchant) => merchant.name).sort()).toEqual([
			"Cash payment from house fund",
			"Split only dinner",
			"Tesco Groceries",
		]);
		expect(data.months).toHaveLength(1);
		expect(data.months[0].spend).toBe(102.83);
		expect(data.excluded).toEqual({ spend: 0, count: 0 });
	});

	it("reports categories, coverage and exclusions without changing the headline", async () => {
		const f = await fixture();
		await seed(f);
		const tx = await env.DB.prepare(
			"SELECT transaction_id FROM transactions WHERE group_id = ? AND description = 'Tesco Groceries' LIMIT 1",
		)
			.bind(f.testGroupId)
			.first<{ transaction_id: string }>();
		const be = await env.DB.prepare(
			"SELECT budget_entry_id FROM budget_entries WHERE description = 'Cash payment from house fund' LIMIT 1",
		).first<{ budget_entry_id: string }>();
		expect(tx?.transaction_id).toBeTruthy();
		expect(be?.budget_entry_id).toBeTruthy();

		const categories = await env.DB.prepare(
			"SELECT id, slug FROM group_categories WHERE group_id = ? AND slug IN ('groceries', 'housing')",
		)
			.bind(f.testGroupId)
			.all<{ id: string; slug: string }>();
		const grocery = categories.results?.find((row) => row.slug === "groceries");
		const housing = categories.results?.find((row) => row.slug === "housing");
		expect(grocery?.id).toBeTruthy();
		expect(housing?.id).toBeTruthy();

		await env.DB.prepare(
			"UPDATE group_categories SET exclude_from_insights = 1 WHERE group_id = ? AND id = ?",
		)
			.bind(f.testGroupId, housing?.id)
			.run();
		await env.DB.batch([
			env.DB.prepare(
				"INSERT INTO record_categories (group_id, record_kind, record_id, category_id, source) VALUES (?, 'expense', ?, ?, 'manual') ON CONFLICT(group_id, record_kind, record_id) DO UPDATE SET category_id = excluded.category_id, source = 'manual', review_state = 'trusted', confidence = NULL",
			).bind(f.testGroupId, tx?.transaction_id, grocery?.id),
			env.DB.prepare(
				"INSERT INTO record_categories (group_id, record_kind, record_id, category_id, source) VALUES (?, 'budget', ?, ?, 'manual') ON CONFLICT(group_id, record_kind, record_id) DO UPDATE SET category_id = excluded.category_id, source = 'manual', review_state = 'trusted', confidence = NULL",
			).bind(f.testGroupId, be?.budget_entry_id, housing?.id),
		]);

		const transport = await env.DB.prepare(
			"SELECT id FROM group_categories WHERE group_id = ? AND slug = 'transport'",
		)
			.bind(f.testGroupId)
			.first<{ id: string }>();
		expect(transport?.id).toBeTruthy();
		await env.DB.prepare(
			"INSERT INTO transactions (transaction_id, description, amount, currency, group_id, created_at) VALUES (?, ?, ?, ?, ?, ?)",
		)
			.bind(
				"tx-yesterday-transport",
				"Yesterday transport",
				10,
				"GBP",
				f.testGroupId,
				`${daysAgo(1)} 12:00:00`,
			)
			.run();
		await env.DB.prepare(
			"INSERT INTO record_categories (group_id, record_kind, record_id, category_id, source) VALUES (?, 'expense', ?, ?, 'manual') ON CONFLICT(group_id, record_kind, record_id) DO UPDATE SET category_id = excluded.category_id, source = 'manual', review_state = 'trusted', confidence = NULL",
		)
			.bind(f.testGroupId, "tx-yesterday-transport", transport?.id)
			.run();

		const response = await callReport(
			{ dateFrom: today(), dateTo: today(), currency: "GBP" },
			f.cookie,
		);
		const data = (await response.json()) as SpendingReportResponse;
		const byName = Object.fromEntries(
			data.categories.map((category) => [category.name, category]),
		);

		expect(data.totals.spend).toBe(102.83);
		expect(data.coverage).toEqual({
			categorised: 77.83,
			uncategorised: 25,
			count: 3,
			toReview: 1,
			lowConfidence: 0,
		});
		expect(data.excluded).toEqual({ spend: 30, count: 1 });
		expect(byName.Groceries).toMatchObject({ spend: 47.83, excluded: false });
		expect(byName.Groceries.previousSpend).toBe(0);
		expect(byName.Housing).toMatchObject({ spend: 30, excluded: true });
		expect(byName.Uncategorised).toMatchObject({ spend: 25, excluded: false });
		expect(byName.Transport).toMatchObject({
			spend: 0,
			count: 0,
			share: 0,
			previousSpend: 10,
		});
		expect(
			data.categories.reduce((total, category) => total + category.share, 0),
		).toBeCloseTo(100, 2);
	});

	it("clamps my share to the purchase amount", async () => {
		const f = await fixture();
		await seed(f);
		await env.DB.prepare(
			"INSERT INTO transactions (transaction_id, description, amount, currency, group_id, created_at, metadata) VALUES (?, ?, ?, ?, ?, ?, ?)",
		)
			.bind(
				"tx-clamp-report",
				"Clamped share",
				10,
				"GBP",
				f.testGroupId,
				`${today()} 12:00:00`,
				JSON.stringify({
					owedAmounts: { [String(f.user1.firstName)]: 1000 },
				}),
			)
			.run();

		const response = await callReport(
			{ dateFrom: today(), dateTo: today(), currency: "GBP" },
			f.cookie,
		);
		const data = (await response.json()) as SpendingReportResponse;

		expect(data.totals.myShare).toBe(46.42);
		expect(data.totals.myShare).toBeLessThanOrEqual(data.totals.spend);
	});

	it("reconciles months and categories across a month boundary", async () => {
		const f = await fixture();
		await seed(f);
		await env.DB.prepare(
			"INSERT INTO transactions (transaction_id, description, amount, currency, group_id, created_at) VALUES (?, ?, ?, ?, ?, ?)",
		)
			.bind(
				"tx-last-month",
				"Last month purchase",
				20,
				"GBP",
				f.testGroupId,
				`${daysAgo(40)} 12:00:00`,
			)
			.run();

		const response = await callReport(
			{ dateFrom: daysAgo(40), dateTo: today(), currency: "GBP" },
			f.cookie,
		);
		const data = (await response.json()) as SpendingReportResponse;

		expect(data.months.length).toBeGreaterThanOrEqual(2);
		expect(
			data.months.reduce((total, month) => total + month.spend, 0),
		).toBeCloseTo(data.totals.spend, 2);
		expect(
			data.categories.reduce((total, category) => total + category.spend, 0),
		).toBeCloseTo(data.totals.spend, 2);
	});

	it("parity: report spend equals the sum of ledger spend rows for the same filters", async () => {
		const f = await fixture();
		await seed(f);
		const filters = {
			dateFrom: daysAgo(1),
			dateTo: tomorrow(),
			currency: "GBP",
			budgetId: f.budgetIds.house,
		};

		const report = await callReport(filters, f.cookie);
		const data = (await report.json()) as SpendingReportResponse;

		const ledgerResponse = await post(f, "ledger_list", filters);
		const ledger = (await ledgerResponse.json()) as LedgerListResponse;
		const ledgerSpend = ledger.rows
			.filter(
				(row) =>
					row.kind === "purchase" ||
					(row.kind === "budget_adjustment" && row.amount < 0),
			)
			.reduce((total, row) => total + Math.abs(row.amount), 0);

		expect(data.totals.spend).toBeCloseTo(ledgerSpend, 2);
	});

	it("respects the single-budget scope", async () => {
		const f = await fixture();
		await seed(f);

		const response = await callReport(
			{
				dateFrom: today(),
				dateTo: today(),
				currency: "GBP",
				budgetId: f.budgetIds.house,
			},
			f.cookie,
		);
		expect(response.status).toBe(200);
		const data = (await response.json()) as SpendingReportResponse;

		expect(data.budgetId).toBe(f.budgetIds.house);
		expect(data.totals.spend).toBe(77.83);
		expect(data.totals.funded).toBe(500);
		expect(data.totals.myShare).toBe(23.92);
		expect(data.totals.householdOnlySpend).toBe(30);
		expect(data.coverage.count).toBe(2);
	});

	it("excludes deleted and future rows and computes the previous period", async () => {
		const f = await fixture();
		await seed(f);
		const yesterday = new Date(Date.now() - 86_400_000)
			.toISOString()
			.slice(0, 10);

		await env.DB.prepare(
			"INSERT INTO transactions (transaction_id, description, amount, currency, group_id, created_at, deleted) VALUES (?, ?, ?, ?, ?, ?, ?)",
		)
			.bind(
				"tx-deleted-report",
				"Deleted",
				40,
				"GBP",
				f.testGroupId,
				`${today()} 12:00:00`,
				`${today()} 13:00:00`,
			)
			.run();
		await env.DB.prepare(
			"INSERT INTO transactions (transaction_id, description, amount, currency, group_id, created_at) VALUES (?, ?, ?, ?, ?, ?)",
		)
			.bind(
				"tx-future-report",
				"Future",
				40,
				"GBP",
				f.testGroupId,
				`${tomorrow()} 12:00:00`,
			)
			.run();
		await env.DB.prepare(
			"INSERT INTO transactions (transaction_id, description, amount, currency, group_id, created_at) VALUES (?, ?, ?, ?, ?, ?)",
		)
			.bind(
				"tx-yesterday-report",
				"Yesterday",
				10,
				"GBP",
				f.testGroupId,
				`${yesterday} 12:00:00`,
			)
			.run();
		await env.DB.prepare(
			"INSERT INTO transactions (transaction_id, description, amount, currency, group_id, created_at) VALUES (?, ?, ?, ?, ?, ?)",
		)
			.bind(
				"tx-two-days-ago",
				"Two days ago",
				40,
				"GBP",
				f.testGroupId,
				`${daysAgo(2)} 12:00:00`,
			)
			.run();

		const response = await callReport(
			{ dateFrom: today(), dateTo: tomorrow(), currency: "GBP" },
			f.cookie,
		);
		const data = (await response.json()) as SpendingReportResponse;

		expect(data.totals.spend).toBe(102.83);
		expect(data.totals.previousSpend).toBe(10);
		expect(data.totals.changePct).toBe(928.3);
		expect(data.months).toHaveLength(1);
	});

	it("fails closed when the comparison period exceeds the row cap", async () => {
		const f = await fixture();
		await env.DB.prepare(
			`WITH RECURSIVE seq(n) AS (
				SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < 5001
			)
			INSERT INTO transactions (transaction_id, description, amount, currency, group_id, created_at)
			SELECT 'tx-cap-' || n, 'Cap ' || n, 1, 'GBP', ?, ? FROM seq`,
		)
			.bind(f.testGroupId, `${daysAgo(1)} 12:00:00`)
			.run();

		const response = await callReport(
			{ dateFrom: today(), dateTo: today(), currency: "GBP" },
			f.cookie,
		);
		expect(response.status).toBe(422);
		expect(await response.text()).toContain("comparison period");
	});

	it("rejects a budget from another household", async () => {
		const f = await fixture();
		const other = await createTestUserData(env);
		const response = await callReport(
			{
				dateFrom: today(),
				dateTo: today(),
				currency: "GBP",
				budgetId: other.budgetIds.house,
			},
			f.cookie,
		);
		expect(response.status).toBe(404);
	});

	it("isolates currencies and keeps archived budget activity in the all-budget total", async () => {
		const f = await fixture();
		await seed(f);
		const food = await post(f, "budget", {
			amount: -12,
			description: "Food cash",
			currency: "GBP",
			budgetId: f.budgetIds.food,
			groupid: f.testGroupId,
		});
		expect(food.status).toBe(200);

		await env.DB.prepare(
			"INSERT INTO transactions (transaction_id, description, amount, currency, group_id, created_at) VALUES (?, ?, ?, ?, ?, ?)",
		)
			.bind(
				"tx-usd-report",
				"USD item",
				5,
				"USD",
				f.testGroupId,
				`${daysAgo(1)} 12:00:00`,
			)
			.run();

		const gbp = await callReport(
			{ dateFrom: daysAgo(1), dateTo: today(), currency: "GBP" },
			f.cookie,
		);
		expect(((await gbp.json()) as SpendingReportResponse).totals.spend).toBe(
			114.83,
		);

		await env.DB.prepare("UPDATE group_budgets SET deleted = ? WHERE id = ?")
			.bind(`${today()} 12:00:00`, f.budgetIds.food)
			.run();
		const all = await callReport(
			{ dateFrom: today(), dateTo: today(), currency: "GBP" },
			f.cookie,
		);
		expect(((await all.json()) as SpendingReportResponse).totals.spend).toBe(
			114.83,
		);

		const archived = await callReport(
			{
				dateFrom: today(),
				dateTo: today(),
				currency: "GBP",
				budgetId: f.budgetIds.food,
			},
			f.cookie,
		);
		expect(archived.status).toBe(404);
	});

	it("rejects invalid ranges, currencies and methods", async () => {
		const f = await fixture();
		const tooLong = await callReport(
			{ dateFrom: "2026-01-01", dateTo: "2027-06-01", currency: "GBP" },
			f.cookie,
		);
		expect(tooLong.status).toBe(400);

		const boundary = await callReport(
			{ dateFrom: daysAgo(365), dateTo: today(), currency: "GBP" },
			f.cookie,
		);
		expect(boundary.status).toBe(200);

		const beyondBoundary = await callReport(
			{ dateFrom: daysAgo(366), dateTo: today(), currency: "GBP" },
			f.cookie,
		);
		expect(beyondBoundary.status).toBe(400);

		const extraField = await callReport(
			{
				dateFrom: today(),
				dateTo: today(),
				currency: "GBP",
				groupid: f.testGroupId,
			},
			f.cookie,
		);
		expect(extraField.status).toBe(400);

		const empty = await callReport(
			{ dateFrom: tomorrow(), dateTo: tomorrow(), currency: "GBP" },
			f.cookie,
		);
		expect(empty.status).toBe(200);
		expect(((await empty.json()) as SpendingReportResponse).totals.spend).toBe(
			0,
		);

		const badCurrency = await callReport(
			{ dateFrom: today(), dateTo: today(), currency: "gbp" },
			f.cookie,
		);
		expect(badCurrency.status).toBe(400);

		const inverted = await callReport(
			{ dateFrom: today(), dateTo: "2020-01-01", currency: "GBP" },
			f.cookie,
		);
		expect(inverted.status).toBe(400);

		const get = await worker.fetch(
			new Request("https://localhost:8787/.netlify/functions/spending_report", {
				method: "GET",
				headers: { Cookie: f.cookie },
			}),
			env,
			createExecutionContext(),
		);
		expect(get.status).toBe(405);
	});
});
