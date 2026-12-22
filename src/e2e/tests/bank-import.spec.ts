import { expect, skipIfRemoteBackend, test } from "../fixtures/setup";

test.describe("Plaid Sandbox bank review", () => {
	test.beforeAll(skipIfRemoteBackend);

	test("shows private posted activity and adds a shared expense from bank activity", async ({
		authedPageWithGroupOf,
	}) => {
		const { page } = await authedPageWithGroupOf(2);
		const dashboardPayloads: Record<string, unknown>[] = [];
		let submitted = false;
		const row = {
			id: "plaid_1",
			connectionId: "bank_1",
			provider: "plaid",
			accountId: "account_1",
			accountName: "Current account",
			date: "2026-09-01",
			name: "Coffee",
			merchantName: "Coffee Shop",
			amountMinor: 1234,
			currency: "GBP",
			linkedTransactionId: null,
			linkedBudgetEntryId: null,
			reviewStatus: "unreviewed",
			rowVersion: 0,
			pending: false,
		};
		await page.route("**/.netlify/functions/bank-import/**", async (route) => {
			const url = new URL(route.request().url());
			let payload: unknown = {};
			if (url.pathname.endsWith("/inbox")) {
				payload = {
					transactions: submitted ? [] : [row],
					hasMore: false,
					nextCursor: null,
				};
			} else if (url.pathname.endsWith("/transaction")) {
				payload = {
					transaction: submitted
						? {
								...row,
								linkedTransactionId: "tx_bank_plaid_1",
								reviewStatus: "created",
							}
						: row,
					settlementCandidates: [],
				};
			} else if (url.pathname.endsWith("/review-candidates")) {
				payload = { candidates: [], hasMore: false };
			} else if (url.pathname.endsWith("/capabilities")) {
				payload = { providers: [{ id: "plaid", label: "Plaid Sandbox" }] };
			}
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify(payload),
			});
		});
		await page.route("**/.netlify/functions/dashboard_submit", async (route) => {
			dashboardPayloads.push(route.request().postDataJSON());
			submitted = true;
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify({
					message: "Dashboard submission created successfully",
					transactionId: "tx_bank_plaid_1",
					budgetEntryId: "be_bank_plaid_1",
					linkId: "link_bank_plaid_1",
				}),
			});
		});

		await page.goto("/bank-import");
		await expect(
			page.getByRole("heading", { name: "Bank activity" }).last(),
		).toBeVisible();
		await expect(page.getByText("Coffee Shop")).toBeVisible();
		await expect(page.getByText("£12.34")).toBeVisible();

		await page.getByRole("link", { name: /Coffee Shop/ }).click();
		await expect(page).toHaveURL(/\/bank-import\/transactions\/plaid_1$/);
		await expect(
			page.getByRole("heading", { name: "Review bank activity" }).last(),
		).toBeVisible();

		await page.getByRole("link", { name: "Add expense", exact: true }).click();
		await expect(page).toHaveURL(
			/\/bank-import\/transactions\/plaid_1\/add\?mode=expense$/,
		);
		await expect(
			page
				.getByRole("heading", { name: "Add from bank activity" })
				.last(),
		).toBeVisible();
		await expect(page.getByTestId("description-input")).toHaveValue("Coffee");

		await page
			.getByTestId("description-input")
			.fill("Coffee with partner");
		await page
			.getByRole("button", { name: "Save and associate", exact: true })
			.click();
		await expect(page).toHaveURL(/\/bank-import\/transactions\/plaid_1$/);

		expect(dashboardPayloads).toHaveLength(1);
		expect(dashboardPayloads[0]).toMatchObject({
			bankSource: { bankTransactionId: "plaid_1", sourceVersion: 0 },
			expense: {
				amount: 12.34,
				description: "Coffee with partner",
				currency: "GBP",
			},
		});
		expect(
			(dashboardPayloads[0] as { budget?: unknown }).budget,
		).toBeUndefined();
	});
});
