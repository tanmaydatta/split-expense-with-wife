import type { Page } from "@playwright/test";
import { expect, skipIfRemoteBackend, test } from "../fixtures/setup";

async function capture(page: Page, name: string) {
	if (process.env.CAPTURE_BANK_PREVIEW !== "1") return;
	await page.getByRole("main").evaluate((main) => {
		if (!(main instanceof HTMLElement)) throw new Error("Expected HTML main");
		let node: HTMLElement | null = main;
		while (node) {
			node.dataset.bankCaptureStyle = node.getAttribute("style") ?? "";
			node.style.height = "auto";
			node.style.maxHeight = "none";
			node.style.overflow = "visible";
			node.scrollTop = 0;
			node = node.parentElement;
		}
		window.scrollTo(0, 0);
	});
	try {
		await page.screenshot({
			fullPage: true,
			path: `docs/previews/${name}-${test.info().project.name.replace(/\s+/g, "-").toLowerCase()}.png`,
		});
	} finally {
		await page.evaluate(() => {
			document
				.querySelectorAll<HTMLElement>("[data-bank-capture-style]")
				.forEach((node) => {
					node.setAttribute("style", node.dataset.bankCaptureStyle ?? "");
					delete node.dataset.bankCaptureStyle;
				});
		});
	}
}

test.describe("Lunch Flow personal bank inbox", () => {
	test.beforeAll(skipIfRemoteBackend);

	test("sets up a private destination, calibrates a purchase and matches an existing expense", async ({
		authedPageWithGroupOf,
	}) => {
		const { page } = await authedPageWithGroupOf(2);
		let connected = false;
		let selected = false;
		let matched = false;
		const setupPayloads: Record<string, unknown>[] = [];
		const selectionPayloads: Record<string, unknown>[] = [];
		const reviewPayloads: Record<string, unknown>[] = [];
		const capabilities = {
			setup: "api_key",
			reconnect: "external",
			revokeRemote: false,
			upstreamRefresh: false,
			removals: "window_snapshot",
		};
		const plaidRow = {
			id: "plaid_charge",
			connectionId: "plaid_bank",
			provider: "plaid",
			accountId: "plaid_account",
			accountName: "Sandbox current",
			date: "2026-10-05",
			name: "Sandbox purchase",
			merchantName: "Sandbox purchase",
			amountMinor: 500,
			currency: "GBP",
			linkedTransactionId: null,
			linkedBudgetEntryId: null,
			reviewStatus: "unreviewed",
			rowVersion: 0,
			pending: false,
		};
		const lfRow = {
			id: "lf_destination:1:charge",
			connectionId: "lf_destination",
			provider: "lunch_flow",
			accountId: "lf_destination:1",
			accountName: "UK current",
			institutionName: "Example UK Bank",
			date: "2026-10-06",
			name: "Coffee",
			merchantName: "Coffee Shop",
			amountMinor: 1234,
			currency: "GBP",
			linkedTransactionId: null,
			linkedBudgetEntryId: null,
			reviewStatus: "unreviewed",
			rowVersion: 2,
			pending: false,
		};
		await page.route("**/.netlify/functions/bank-import/**", async (route) => {
			const url = new URL(route.request().url());
			const path = url.pathname;
			let payload: unknown = {};
			if (path.endsWith("/capabilities")) {
				payload = {
					providers: [
						{ id: "plaid", label: "Plaid Sandbox", capabilities },
						{ id: "lunch_flow", label: "Lunch Flow", capabilities },
					],
				};
			} else if (path.endsWith("/connections")) {
				payload = {
					providers: [
						{
							id: "plaid",
							label: "Plaid Sandbox",
							capabilities: { ...capabilities, setup: "link", reconnect: "link" },
						},
						{ id: "lunch_flow", label: "Lunch Flow", capabilities },
					],
					connections: [
						{
							id: "plaid_bank",
							provider: "plaid",
							institutionName: "Sandbox bank",
							status: "connected",
							createdAt: "2026-10-01",
							lastSyncedAt: "2026-10-06T08:00:00Z",
						},
						...(connected
							? [
									{
										id: "lf_destination",
										provider: "lunch_flow",
										institutionName: "Lunch Flow personal destination",
										status: "connected",
										createdAt: "2026-10-06",
										lastSyncedAt: selected ? "2026-10-06T09:00:00Z" : null,
										capabilities,
									},
								]
							: []),
					],
				};
			} else if (path.endsWith("/accounts")) {
				payload = {
					accounts:
						url.searchParams.get("connectionId") === "plaid_bank"
							? [
									{
										id: "plaid_account",
										connectionId: "plaid_bank",
										name: "Sandbox current",
										selected: true,
										mask: "1234",
										status: "ACTIVE",
									},
								]
							: [
									{
										id: "lf_destination:1",
										connectionId: "lf_destination",
										name: "UK current",
										institutionName: "Example UK Bank",
										currency: "GBP",
										selected,
										mask: null,
										status: "ACTIVE",
										amountMultiplier: selected ? -1 : null,
									},
								],
				};
			} else if (path.endsWith("/inbox")) {
				payload = {
					transactions: [plaidRow, ...(selected ? [lfRow] : [])],
					hasMore: false,
					nextCursor: null,
				};
			} else if (path.endsWith("/lunch-flow/setup")) {
				setupPayloads.push(route.request().postDataJSON());
				connected = true;
				payload = { id: "lf_destination", accountCount: 1 };
			} else if (path.endsWith("/lunch-flow/preview")) {
				payload = {
					samples: [
						{
							date: "2026-10-06",
							name: "Coffee Shop",
							rawAmountMinor: -1234,
							currency: "GBP",
						},
						{
							date: "2026-10-05",
							name: "Salary deposit",
							rawAmountMinor: 10000,
							currency: "GBP",
						},
					],
				};
			} else if (path.endsWith("/accounts/select")) {
				selectionPayloads.push(route.request().postDataJSON());
				selected = true;
				payload = { selected: true };
			} else if (path.endsWith("/transaction")) {
				const id = url.searchParams.get("id");
				const row = id === lfRow.id ? lfRow : plaidRow;
				payload = {
					transaction: matched && id === lfRow.id
						? { ...row, linkedTransactionId: "existing_expense", reviewStatus: "matched" }
						: row,
					settlementCandidates: [],
				};
			} else if (path.endsWith("/review-candidates")) {
				payload = {
					candidates: [
						{
							id: "existing_expense",
							description: "Coffee already entered",
							amount: 12.34,
							currency: "GBP",
							date: "2026-10-06",
							suggested: true,
							scheduled: false,
						},
					],
					hasMore: false,
				};
			} else if (path.endsWith("/match")) {
				reviewPayloads.push(route.request().postDataJSON());
				matched = true;
				payload = { transactionId: "existing_expense" };
			}
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify(payload),
			});
		});

		await page.goto("/bank-import");
		await page.getByRole("button", { name: "Connections & settings" }).click();
		await expect(
			page.getByRole("heading", { name: "Connections & settings" }),
		).toBeVisible();
		await page
			.getByRole("button", { name: "Connect Lunch Flow", exact: true })
			.click();
		await expect(
			page.getByRole("heading", { name: "Connect Lunch Flow", exact: true }),
		).toBeVisible();
		await page.getByLabel("Personal API key").fill("fixture-private-key");
		await page
			.getByRole("button", { name: "Save Lunch Flow connection" })
			.click();

		const account = page.getByRole("checkbox", { name: /UK current/ });
		await expect(account).toBeDisabled();
		await page.getByRole("button", { name: "Preview raw feed" }).click();
		await expect(page.getByText("-£12.34", { exact: true })).toBeVisible();
		await page
			.getByLabel("Purchase sign for UK current")
			.selectOption("-1");
		await expect(account).toBeEnabled();
		await account.click();
		await expect(account).toBeChecked();

		expect(setupPayloads).toEqual([{ apiKey: "fixture-private-key" }]);
		expect(selectionPayloads[0]).toMatchObject({
			amountMultiplier: -1,
			selected: true,
		});
		expect(reviewPayloads).toHaveLength(0);

		await page.getByRole("button", { name: "Close", exact: true }).click();
		await expect(page.locator(".bank-compact-list")).toContainText(
			"Sandbox purchase",
		);
		await expect(page.locator(".bank-compact-list")).toContainText(
			"Coffee Shop",
		);
		await expect(
			page.evaluate(
				() => document.documentElement.scrollWidth <= window.innerWidth,
			),
		).resolves.toBe(true);
		await capture(page, "bank-providers");

		await page.getByRole("link", { name: /Coffee Shop/ }).click();
		await expect(page).toHaveURL(
			/\/bank-import\/transactions\/lf_destination/,
		);
		await expect(
			page.getByRole("heading", { name: "Review bank activity" }).last(),
		).toBeVisible();
		await page
			.getByRole("radio", { name: "Select Coffee already entered" })
			.click();
		await page
			.getByRole("button", { name: "Confirm association", exact: true })
			.click();
		const dialog = page.getByRole("alertdialog");
		await expect(dialog).toBeVisible();
		await dialog
			.getByRole("button", { name: "Confirm association", exact: true })
			.click();
		await expect(page.getByRole("status")).toContainText(
			"Existing records associated",
		);
		expect(reviewPayloads).toHaveLength(1);
		expect(reviewPayloads[0]).toMatchObject({
			bankTransactionId: "lf_destination:1:charge",
			sourceVersion: 2,
			transactionId: "existing_expense",
		});
	});

	test("shows removed reviewed activity with a shared-expense preservation warning", async ({
		authedPageWithGroupOf,
	}) => {
		const { page } = await authedPageWithGroupOf(2);
		const removedRow = {
			id: "lf_removed",
			connectionId: "lf_destination",
			provider: "lunch_flow",
			accountId: "lf_destination:1",
			accountName: "UK current",
			date: "2026-10-05",
			name: "Reviewed charge",
			merchantName: "Reviewed charge",
			amountMinor: 1200,
			currency: "GBP",
			reviewStatus: "matched",
			linkedTransactionId: "confirmed",
			linkedBudgetEntryId: null,
			sourceChanged: true,
			removedAt: "2026-10-06T09:00:00Z",
			rowVersion: 3,
			pending: false,
		};
		await page.route("**/.netlify/functions/bank-import/**", async (route) => {
			const url = new URL(route.request().url());
			const path = url.pathname;
			let payload: unknown = {};
			if (path.endsWith("/capabilities")) {
				payload = { providers: [{ id: "lunch_flow", label: "Lunch Flow" }] };
			} else if (path.endsWith("/connections")) {
				payload = {
					providers: [{ id: "lunch_flow", label: "Lunch Flow" }],
					connections: [
						{
							id: "lf_destination",
							provider: "lunch_flow",
							institutionName: "Lunch Flow",
							status: "needs_attention",
							lastError: "reauthorize",
							createdAt: "2026-10-06",
						},
					],
				};
			} else if (path.endsWith("/accounts")) {
				payload = {
					accounts: [
						{
							id: "lf_destination:1",
							connectionId: "lf_destination",
							name: "UK current",
							institutionName: "Example UK Bank",
							selected: true,
							amountMultiplier: -1,
							status: "UNAVAILABLE",
						},
					],
				};
			} else if (path.endsWith("/inbox")) {
				payload = {
					transactions:
						url.searchParams.get("status") === "reviewed" ? [removedRow] : [],
					hasMore: false,
					nextCursor: null,
				};
			} else if (path.endsWith("/transaction")) {
				payload = {
					transaction: removedRow,
					settlementCandidates: [],
				};
			}
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify(payload),
			});
		});

		await page.goto("/bank-import");
		await page.getByRole("button", { name: "Reviewed", exact: true }).click();
		await page.getByRole("link", { name: /Reviewed charge/ }).click();
		await expect(page).toHaveURL(/\/bank-import\/transactions\/lf_removed$/);
		await expect(
			page.getByText(
				"The provider removed this activity. Existing shared records remain.",
			),
		).toBeVisible();
		await expect(
			page.getByRole("button", { name: "Return to review", exact: true }),
		).toHaveCount(0);
		await expect(
			page.getByRole("button", { name: "Ignore activity", exact: true }),
		).toHaveCount(0);

		await page.getByRole("link", { name: /Bank activity/ }).click();
		await page.getByRole("button", { name: "Connections & settings" }).click();
		await expect(
			page.getByRole("link", { name: "Manage in Lunch Flow" }),
		).toBeVisible();
		await capture(page, "bank-reviewed");
	});
});
