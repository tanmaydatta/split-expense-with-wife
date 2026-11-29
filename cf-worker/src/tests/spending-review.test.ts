import { createExecutionContext, env as testEnv } from "cloudflare:test";
import type {
	SpendingReportResponse,
	SpendingReviewResponse,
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

function request(path: string, body: unknown, cookie: string, method = "POST") {
	return worker.fetch(
		new Request(`https://localhost:8787/.netlify/functions/${path}`, {
			method,
			headers: { Cookie: cookie, "Content-Type": "application/json" },
			...(method === "POST" ? { body: JSON.stringify(body) } : {}),
		}),
		env,
		createExecutionContext(),
	);
}

describe("Spending review API", () => {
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

	async function seed(f: Awaited<ReturnType<typeof fixture>>) {
		const purchase = await request(
			"dashboard_submit",
			{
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
			},
			f.cookie,
		);
		expect(purchase.status).toBe(200);
		const split = await request(
			"split_new",
			{
				amount: 25,
				description: "Split only dinner",
				currency: "GBP",
				paidByShares: { [f.user1.id]: 25 },
				splitPctShares: { [f.user1.id]: 50, [f.user2.id]: 50 },
			},
			f.cookie,
		);
		expect(split.status).toBe(200);
		const splitId = ((await split.json()) as { transactionId: string })
			.transactionId;
		const debit = await request(
			"budget",
			{
				amount: -30,
				description: "Cash payment",
				currency: "GBP",
				budgetId: f.budgetIds.house,
				groupid: f.testGroupId,
			},
			f.cookie,
		);
		expect(debit.status).toBe(200);
		await env.DB.prepare(
			"UPDATE record_categories SET source = 'ai', review_state = 'suggested', confidence = 78 WHERE group_id = ? AND record_kind = 'expense' AND record_id = ?",
		)
			.bind(f.testGroupId, splitId)
			.run();
		return { splitId };
	}

	it("returns spend rows needing review, highest amount first", async () => {
		const f = await fixture();
		await seed(f);
		const response = await request(
			"spending_review",
			{ dateFrom: today(), dateTo: today(), currency: "GBP" },
			f.cookie,
		);
		expect(response.status).toBe(200);
		const data = (await response.json()) as SpendingReviewResponse;

		expect(data.rows).toHaveLength(3);
		expect(data.rows.map((row) => row.amount)).toEqual([47.83, 30, 25]);
		expect(data.rows.map((row) => row.recordKind)).toEqual([
			"expense",
			"budget",
			"expense",
		]);
		expect(data.rows[2]).toMatchObject({
			source: "ai",
			confidence: 78,
			reviewState: "suggested",
		});
		expect(data.toReviewAmount).toBe(102.83);
	});

	it("manual review clears the row and lowers report coverage", async () => {
		const f = await fixture();
		await seed(f);
		const categoriesResponse = await request("categories", null, f.cookie, "GET");
		const categories = (await categoriesResponse.json()) as {
			categories: Array<{ id: string; slug: string }>;
		};
		const groceries = categories.categories.find(
			(category) => category.slug === "groceries",
		);
		expect(groceries?.id).toBeTruthy();

		const review = await request(
			"spending_review",
			{ dateFrom: today(), dateTo: today(), currency: "GBP" },
			f.cookie,
		);
		const queue = (await review.json()) as SpendingReviewResponse;
		const purchase = queue.rows[0];
		expect(purchase.recordId).toBeTruthy();

		const saved = await request(
			"record-category",
			{
				kind: "expense",
				id: purchase.recordId,
				categoryId: groceries?.id,
				version: purchase.version,
			},
			f.cookie,
		);
		expect(saved.status).toBe(200);
		const linked = await env.DB.prepare(
			"SELECT budget_entry_id FROM expense_budget_links WHERE transaction_id = ? AND group_id = ?",
		)
			.bind(purchase.recordId, f.testGroupId)
			.first<{ budget_entry_id: string }>();
		const sidecars = await env.DB.prepare(
			"SELECT review_state, confidence FROM record_categories WHERE group_id = ? AND ((record_kind = 'expense' AND record_id = ?) OR (record_kind = 'budget' AND record_id = ?))",
		)
			.bind(f.testGroupId, purchase.recordId, linked?.budget_entry_id)
			.all<{ review_state: string; confidence: number | null }>();
		expect(sidecars.results.length).toBeGreaterThan(0);
		expect(
			sidecars.results.every(
				(row) => row.review_state === "trusted" && row.confidence === null,
			),
		).toBe(true);

		const after = (await (
			await request(
				"spending_review",
				{ dateFrom: today(), dateTo: today(), currency: "GBP" },
				f.cookie,
			)
		).json()) as SpendingReviewResponse;
		expect(after.rows.some((row) => row.recordId === purchase.recordId)).toBe(
			false,
		);
		expect(after.rows).toHaveLength(2);

		const report = (await (
			await request(
				"spending_report",
				{ dateFrom: today(), dateTo: today(), currency: "GBP" },
				f.cookie,
			)
		).json()) as SpendingReportResponse;
		expect(report.coverage.toReview).toBe(2);
		expect(report.coverage.lowConfidence).toBe(25);
	});

	it("saving Uncategorised clears a suggested row", async () => {
		const f = await fixture();
		await seed(f);
		const review = await request(
			"spending_review",
			{ dateFrom: today(), dateTo: today(), currency: "GBP" },
			f.cookie,
		);
		const queue = (await review.json()) as SpendingReviewResponse;
		const split = queue.rows.find((row) => row.amount === 25);
		expect(split?.recordKind).toBe("expense");
		const saved = await request(
			"record-category",
			{
				kind: "expense",
				id: split?.recordId,
				categoryId: null,
				version: split?.version,
			},
			f.cookie,
		);
		expect(saved.status).toBe(200);

		const after = (await (
			await request(
				"spending_review",
				{ dateFrom: today(), dateTo: today(), currency: "GBP" },
				f.cookie,
			)
		).json()) as SpendingReviewResponse;
		expect(after.rows.some((row) => row.recordId === split?.recordId)).toBe(
			false,
		);
		const report = (await (
			await request(
				"spending_report",
				{ dateFrom: today(), dateTo: today(), currency: "GBP" },
				f.cookie,
			)
		).json()) as SpendingReportResponse;
		expect(report.coverage.toReview).toBe(2);
		expect(report.coverage.lowConfidence).toBe(0);
	});

	it("rejects a stale review version", async () => {
		const f = await fixture();
		await seed(f);
		const review = await request(
			"spending_review",
			{ dateFrom: today(), dateTo: today(), currency: "GBP" },
			f.cookie,
		);
		const queue = (await review.json()) as SpendingReviewResponse;
		const stale = await request(
			"record-category",
			{
				kind: queue.rows[0].recordKind,
				id: queue.rows[0].recordId,
				categoryId: null,
				version: 0,
			},
			f.cookie,
		);
		expect(stale.status).toBe(409);
	});
});
