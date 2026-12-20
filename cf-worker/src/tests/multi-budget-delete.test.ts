import {
	createExecutionContext,
	env as testEnv,
	waitOnExecutionContext,
} from "cloudflare:test";
import { eq } from "drizzle-orm";
import { getDb } from "../db";
import {
	budgetEntries,
	budgetTotals,
	expenseBudgetLinks,
	transactions,
} from "../db/schema/schema";
import worker from "../index";
import {
	completeCleanupDatabase,
	setupAndCleanDatabase,
	setupDatabase,
} from "./test-utils";

const env = testEnv as unknown as Env;
const TEST_SECRET = "test-secret";
const ORIGINAL_SECRET = env.E2E_SEED_SECRET;

type SeedCookie = { name: string; value: string };
type SeedResponse = {
	ids: {
		transactions: Record<string, { id: string }>;
		budgetEntries: Record<string, { id: string }>;
	};
	sessions: Record<string, { cookies: SeedCookie[] }>;
};

async function seedSplitExpense(): Promise<SeedResponse> {
	const seedCtx = createExecutionContext();
	const seedRes = await worker.fetch(
		new Request("http://test.local/test/seed", {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"X-E2E-Seed-Secret": TEST_SECRET,
			},
			body: JSON.stringify({
				users: [{ alias: "u" }, { alias: "v" }],
				groups: [
					{
						alias: "g",
						members: ["u", "v"],
						budgets: [
							{ alias: "food", name: "Food" },
							{ alias: "house", name: "House" },
						],
					},
				],
				transactions: [
					{
						alias: "t",
						group: "g",
						amount: 100,
						paidByShares: { u: 60, v: 40 },
						splitPctShares: { u: 50, v: 50 },
						description: "Shared shop",
					},
				],
				budgetEntries: [
					{ alias: "foodEntry", group: "g", budget: "food", amount: -30 },
					{ alias: "houseEntry", group: "g", budget: "house", amount: -70 },
				],
				expenseBudgetLinks: [
					{ transaction: "t", budgetEntry: "foodEntry" },
					{ transaction: "t", budgetEntry: "houseEntry" },
				],
				authenticate: ["u"],
			}),
		}),
		env,
		seedCtx,
	);
	await waitOnExecutionContext(seedCtx);
	expect(seedRes.status).toBe(200);
	return (await seedRes.json()) as SeedResponse;
}

function cookieHeaderFor(seed: SeedResponse): string {
	return seed.sessions.u.cookies
		.map((cookie) => `${cookie.name}=${cookie.value}`)
		.join("; ");
}

async function callDelete(
	endpoint: string,
	id: string,
	cookies: string,
): Promise<Response> {
	const ctx = createExecutionContext();
	const res = await worker.fetch(
		new Request(`http://test.local/.netlify/functions/${endpoint}`, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				Cookie: cookies,
			},
			body: JSON.stringify({ id }),
		}),
		env,
		ctx,
	);
	await waitOnExecutionContext(ctx);
	return res;
}

describe("multi-budget expense deletion", () => {
	beforeAll(async () => {
		await setupAndCleanDatabase(env);
	});

	beforeEach(async () => {
		env.E2E_SEED_SECRET = TEST_SECRET;
		await completeCleanupDatabase(env);
		await setupDatabase(env);
	});

	afterEach(() => {
		env.E2E_SEED_SECRET = ORIGINAL_SECRET;
	});

	it("deleting one linked budget entry cascades the whole split expense and reverses both totals", async () => {
		const seed = await seedSplitExpense();
		const cookies = cookieHeaderFor(seed);
		const db = getDb(env);

		const res = await callDelete(
			"budget_delete",
			seed.ids.budgetEntries.foodEntry.id,
			cookies,
		);
		expect(res.status).toBe(200);

		const tx = await db
			.select()
			.from(transactions)
			.where(eq(transactions.transactionId, seed.ids.transactions.t.id));
		expect(tx[0].deleted).not.toBeNull();

		const entries = await db.select().from(budgetEntries);
		expect(entries).toHaveLength(2);
		expect(entries.every((entry) => entry.deleted !== null)).toBe(true);

		const totals = await db.select().from(budgetTotals);
		expect(totals.every((total) => total.totalAmount === 0)).toBe(true);
	});

	it("deleting the transaction cascades both linked budget entries and reverses both totals", async () => {
		const seed = await seedSplitExpense();
		const cookies = cookieHeaderFor(seed);
		const db = getDb(env);

		const res = await callDelete(
			"split_delete",
			seed.ids.transactions.t.id,
			cookies,
		);
		expect(res.status).toBe(200);

		const entries = await db.select().from(budgetEntries);
		expect(entries).toHaveLength(2);
		expect(entries.every((entry) => entry.deleted !== null)).toBe(true);

		const links = await db.select().from(expenseBudgetLinks);
		expect(links).toHaveLength(2);

		const totals = await db.select().from(budgetTotals);
		expect(totals.every((total) => total.totalAmount === 0)).toBe(true);
	});
});
