import { createExecutionContext, env as testEnv } from "cloudflare:test";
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

describe("Category maintenance and history review", () => {
	beforeAll(() => setupAndCleanDatabase(env));
	beforeEach(() => completeCleanupDatabase(env));

	async function fixture() {
		const users = await createTestUserData(env);
		const cookie = await signInAndGetCookies(
			env,
			users.user1.email,
			users.user1.password,
		);
		const split = await request(
			"split_new",
			{
				amount: 25,
				description: "Vet visit",
				currency: "GBP",
				paidByShares: { [users.user1.id]: 25 },
				splitPctShares: { [users.user1.id]: 50, [users.user2.id]: 50 },
			},
			cookie,
		);
		expect(split.status).toBe(200);
		const transactionId = ((await split.json()) as { transactionId: string })
			.transactionId;
		const debit = await request(
			"budget",
			{
				amount: -10,
				description: "Pet food",
				currency: "GBP",
				budgetId: users.budgetIds.house,
				groupid: users.testGroupId,
			},
			cookie,
		);
		expect(debit.status).toBe(200);
		await env.DB.prepare(
			"INSERT INTO group_categories(id,group_id,name) VALUES(?,?,?),(?,?,?)",
		)
			.bind(
				"src",
				users.testGroupId,
				"Pets",
				"tgt",
				users.testGroupId,
				"Animals",
			)
			.run();
		await env.DB.prepare(
			"UPDATE record_categories SET category_id='src',source='ai',confidence=77,review_state='suggested' WHERE group_id=? AND record_kind='expense' AND record_id=?",
		)
			.bind(users.testGroupId, transactionId)
			.run();
		await env.DB.prepare(
			"UPDATE record_categories SET category_id='src',source='manual',review_state='trusted' WHERE group_id=? AND record_kind='budget'",
		)
			.bind(users.testGroupId)
			.run();
		await env.DB.prepare(
			"INSERT INTO category_rules(id,group_id,pattern,match_kind,category_id,created_by) VALUES('rule',?,'vet','merchant','src',?)",
		)
			.bind(users.testGroupId, users.user1.id)
			.run();
		return { ...users, cookie, transactionId };
	}

	it("renames a category, trims the name and rejects duplicates", async () => {
		const f = await fixture();
		const renamed = await request(
			"categories",
			{ action: "rename", id: "src", name: "  Pet care  " },
			f.cookie,
		);
		expect(renamed.status).toBe(200);
		const category = await env.DB.prepare(
			"SELECT name FROM group_categories WHERE id='src'",
		).first<{ name: string }>();
		expect(category?.name).toBe("Pet care");
		const audit = await env.DB.prepare(
			"SELECT action,source_id,target_id,actor_id FROM category_audit WHERE group_id=?",
		)
			.bind(f.testGroupId)
			.first<{
				action: string;
				source_id: string;
				target_id: string;
				actor_id: string;
			}>();
		expect(audit).toMatchObject({
			action: "rename",
			source_id: "src",
			target_id: "src",
			actor_id: f.user1.id,
		});

		const duplicate = await request(
			"categories",
			{ action: "rename", id: "tgt", name: "Pet care" },
			f.cookie,
		);
		expect(duplicate.status).toBe(409);
	});

	it("merges sidecars and rules atomically, archives the source and audits", async () => {
		const f = await fixture();
		const before = await Promise.all([
			env.DB.prepare(
				"SELECT count(*) AS count FROM transactions WHERE group_id=? AND deleted IS NULL",
			)
				.bind(f.testGroupId)
				.first<{ count: number }>(),
			env.DB.prepare(
				"SELECT count(*) AS count FROM budget_entries b JOIN group_budgets g ON g.id=b.budget_id WHERE g.group_id=? AND b.deleted IS NULL",
			)
				.bind(f.testGroupId)
				.first<{ count: number }>(),
		]);
		const reportBody = {
			dateFrom: today(),
			dateTo: today(),
			currency: "GBP",
		};
		const totalsBefore = (
			(await (await request("spending_report", reportBody, f.cookie)).json()) as {
				totals: unknown;
			}
		).totals;
		const merged = await request(
			"categories",
			{ action: "merge", sourceId: "src", targetId: "tgt" },
			f.cookie,
		);
		expect(merged.status).toBe(200);
		const sidecars = await env.DB.prepare(
			"SELECT category_id,review_state,confidence,source FROM record_categories WHERE group_id=? ORDER BY record_kind",
		)
			.bind(f.testGroupId)
			.all<{
				category_id: string;
				review_state: string;
				confidence: number | null;
				source: string;
			}>();
		expect(sidecars.results).toHaveLength(2);
		expect(
			sidecars.results.every(
				(row) =>
					row.category_id === "tgt" &&
					row.review_state === "trusted" &&
					row.confidence === null &&
					row.source === "manual",
			),
		).toBe(true);
		const rules = await env.DB.prepare(
			"SELECT category_id FROM category_rules WHERE group_id=?",
		)
			.bind(f.testGroupId)
			.all<{ category_id: string }>();
		expect(rules.results.map((rule) => rule.category_id)).toEqual(["tgt"]);
		const categories = await env.DB.prepare(
			"SELECT id,archived_at FROM group_categories WHERE group_id=? ORDER BY id",
		)
			.bind(f.testGroupId)
			.all<{ id: string; archived_at: string | null }>();
		expect(
			categories.results.find((category) => category.id === "src")?.archived_at,
		).toBeTruthy();
		expect(
			categories.results.find((category) => category.id === "tgt")?.archived_at,
		).toBeNull();
		const audit = await env.DB.prepare(
			"SELECT payload FROM category_audit WHERE group_id=? AND action='merge'",
		)
			.bind(f.testGroupId)
			.first<{ payload: string }>();
		expect(JSON.parse(audit?.payload ?? "{}")).toMatchObject({
			recordCategories: 2,
			rules: 1,
		});
		const auditCount = await env.DB.prepare(
			"SELECT count(*) AS count FROM category_audit WHERE group_id=? AND action='merge'",
		)
			.bind(f.testGroupId)
			.first<{ count: number }>();
		expect(auditCount?.count).toBe(1);
		const remerge = await request(
			"categories",
			{ action: "merge", sourceId: "src", targetId: "tgt" },
			f.cookie,
		);
		expect(remerge.status).toBe(409);
		const auditAfter = await env.DB.prepare(
			"SELECT count(*) AS count FROM category_audit WHERE group_id=? AND action='merge'",
		)
			.bind(f.testGroupId)
			.first<{ count: number }>();
		expect(auditAfter?.count).toBe(1);
		const after = await Promise.all([
			env.DB.prepare(
				"SELECT count(*) AS count FROM transactions WHERE group_id=? AND deleted IS NULL",
			)
				.bind(f.testGroupId)
				.first<{ count: number }>(),
			env.DB.prepare(
				"SELECT count(*) AS count FROM budget_entries b JOIN group_budgets g ON g.id=b.budget_id WHERE g.group_id=? AND b.deleted IS NULL",
			)
				.bind(f.testGroupId)
				.first<{ count: number }>(),
		]);
		expect(after[0]?.count).toBe(before[0]?.count);
		expect(after[1]?.count).toBe(before[1]?.count);
		const totalsAfter = (
			(await (await request("spending_report", reportBody, f.cookie)).json()) as {
				totals: unknown;
			}
		).totals;
		expect(totalsAfter).toEqual(totalsBefore);
	});

	it("rejects self, unknown, archived source and archived targets", async () => {
		const f = await fixture();
		const self = await request(
			"categories",
			{ action: "merge", sourceId: "src", targetId: "src" },
			f.cookie,
		);
		expect(self.status).toBe(409);
		const unknown = await request(
			"categories",
			{ action: "merge", sourceId: "src", targetId: "missing" },
			f.cookie,
		);
		expect(unknown.status).toBe(404);
		await env.DB.prepare(
			"UPDATE group_categories SET archived_at=? WHERE id='tgt'",
		)
			.bind(today())
			.run();
		const archived = await request(
			"categories",
			{ action: "merge", sourceId: "src", targetId: "tgt" },
			f.cookie,
		);
		expect(archived.status).toBe(409);
		await env.DB.prepare(
			"UPDATE group_categories SET archived_at=NULL WHERE id='tgt'",
		).run();
		await env.DB.prepare(
			"UPDATE group_categories SET archived_at=? WHERE id='src'",
		)
			.bind(today())
			.run();
		const archivedSource = await request(
			"categories",
			{ action: "merge", sourceId: "src", targetId: "tgt" },
			f.cookie,
		);
		expect(archivedSource.status).toBe(409);
	});

	it("flags only AI or uncategorised rows in range, idempotently", async () => {
		const f = await fixture();
		const first = await request(
			"categories/review-history",
			{ dateFrom: today(), dateTo: today() },
			f.cookie,
		);
		expect(first.status).toBe(200);
		expect(await first.json()).toEqual({ flagged: 1, limit: 5000 });
		const expense = await env.DB.prepare(
			"SELECT review_state FROM record_categories WHERE group_id=? AND record_kind='expense'",
		)
			.bind(f.testGroupId)
			.first<{ review_state: string }>();
		expect(expense?.review_state).toBe("needs_review");
		const manual = await env.DB.prepare(
			"SELECT review_state FROM record_categories WHERE group_id=? AND record_kind='budget'",
		)
			.bind(f.testGroupId)
			.first<{ review_state: string }>();
		expect(manual?.review_state).toBe("trusted");

		const second = await request(
			"categories/review-history",
			{ dateFrom: today(), dateTo: today() },
			f.cookie,
		);
		expect(await second.json()).toEqual({ flagged: 1, limit: 5000 });

		const outside = await request(
			"categories/review-history",
			{ dateFrom: "2020-01-01", dateTo: "2020-01-02" },
			f.cookie,
		);
		expect(await outside.json()).toEqual({ flagged: 0, limit: 5000 });
	});

	it("leaves manually cleared rows alone and skips soft-deleted budgets", async () => {
		const f = await fixture();
		await env.DB.prepare(
			"UPDATE record_categories SET category_id=NULL,source='manual',review_state='trusted' WHERE group_id=? AND record_kind='expense'",
		)
			.bind(f.testGroupId)
			.run();
		await env.DB.prepare(
			"UPDATE record_categories SET source='ai' WHERE group_id=? AND record_kind='budget'",
		)
			.bind(f.testGroupId)
			.run();
		const first = await request(
			"categories/review-history",
			{ dateFrom: today(), dateTo: today() },
			f.cookie,
		);
		expect(await first.json()).toEqual({ flagged: 1, limit: 5000 });
		const manual = await env.DB.prepare(
			"SELECT review_state FROM record_categories WHERE group_id=? AND record_kind='expense'",
		)
			.bind(f.testGroupId)
			.first<{ review_state: string }>();
		expect(manual?.review_state).toBe("trusted");

		await env.DB.prepare(
			"UPDATE budget_entries SET deleted='synthetic' WHERE budget_entry_id IN (SELECT record_id FROM record_categories WHERE group_id=? AND record_kind='budget')",
		)
			.bind(f.testGroupId)
			.run();
		const afterDelete = await request(
			"categories/review-history",
			{ dateFrom: today(), dateTo: today() },
			f.cookie,
		);
		expect(await afterDelete.json()).toEqual({ flagged: 0, limit: 5000 });
	});

	it("enforces the cap and rejects an invalid request", async () => {
		const f = await fixture();
		await env.DB.prepare(
			"UPDATE record_categories SET source='ai' WHERE group_id=?",
		)
			.bind(f.testGroupId)
			.run();
		const capped = await request(
			"categories/review-history",
			{ dateFrom: today(), dateTo: today(), limit: 1 },
			f.cookie,
		);
		expect(capped.status).toBe(400);
		const tooLarge = await request(
			"categories/review-history",
			{ dateFrom: today(), dateTo: today(), limit: 5001 },
			f.cookie,
		);
		expect(tooLarge.status).toBe(400);
	});
});
