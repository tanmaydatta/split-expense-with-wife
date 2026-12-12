import fs from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import type {
	DashboardSubmitRequest,
	DashboardSubmitResponse,
	SeedResponse,
} from "../../../shared-types";
import { expect, factories, skipIfRemoteBackend, test } from "../fixtures/setup";

const BACKEND_URL = process.env.E2E_BACKEND_URL || "http://localhost:8787";
const ARTIFACT_DIR = path.resolve(
	__dirname,
	"../../../docs/evidence/multi-budget",
);

const DESCRIPTION = "Split shop across two budgets";
const AMOUNT = 100;
const HOUSEHOLD_SHARE = 60;
const GROCERIES_SHARE = 40;
const MIN_SCREENSHOT_BYTES = 20_000;

/**
 * Set firstName on the seeded, authenticated user so the Dashboard's
 * DashboardUserSchema validation passes (FirstName must be at least 1 char).
 */
async function setFirstNames(
	result: SeedResponse,
	aliases: string[],
): Promise<void> {
	for (const alias of aliases) {
		const session = result.sessions[alias];
		if (!session) continue;
		const cookieHeader = session.cookies
			.map((c) => `${c.name}=${c.value}`)
			.join("; ");
		await fetch(`${BACKEND_URL}/auth/update-user`, {
			method: "POST",
			headers: { "Content-Type": "application/json", Cookie: cookieHeader },
			body: JSON.stringify({ firstName: alias }),
		});
	}
}

/** Viewport screenshot into docs/evidence/multi-budget, failing on a blank image. */
async function capture(page: Page, filename: string): Promise<void> {
	const file = path.join(ARTIFACT_DIR, filename);
	// Viewport capture, not fullPage: these pages scroll inside a fixed-height
	// shell, so fullPage would only ever return the shell (and clip the rest).
	await page.screenshot({ path: file, fullPage: false });
	const { size } = fs.statSync(file);
	if (size < MIN_SCREENSHOT_BYTES) {
		throw new Error(
			`${filename} looks blank: ${size} bytes (expected > ${MIN_SCREENSHOT_BYTES})`,
		);
	}
}

test.describe("Multi-budget split", () => {
	test.beforeAll(skipIfRemoteBackend);

	test("splits one 100.00 expense across two budgets and links both entries", async ({
		seed,
		page,
	}) => {
		test.setTimeout(180_000);
		fs.mkdirSync(ARTIFACT_DIR, { recursive: true });

		// Single user = 100% split, so the expense path needs no defaultShare setup.
		const result = await seed({
			users: [factories.user({ alias: "u1" })],
			groups: [
				factories.group({
					alias: "g",
					members: ["u1"],
					budgets: [
						{ alias: "b1", name: "Household" },
						{ alias: "b2", name: "Groceries" },
					],
				}),
			],
			authenticate: ["u1"],
		});
		await setFirstNames(result, ["u1"]);

		// Tall viewport: the app scrolls inside a fixed-height shell, so a full-page
		// screenshot only ever captures the shell. A taller window is what makes the
		// whole form (and both linked entries) visible in one image.
		await page.setViewportSize({ width: 1280, height: 1400 });
		await page.goto("/");
		await expect(page.getByTestId("paid-by-select")).toBeVisible({
			timeout: 20_000,
		});
		await expect(page.getByTestId("budget-radio-Household")).toBeVisible({
			timeout: 10_000,
		});

		await page.getByTestId("currency-select").selectOption("GBP");
		await page.getByTestId("description-input").fill(DESCRIPTION);
		await page.getByTestId("amount-input").fill(String(AMOUNT));

		// Row 1 mirrors the transaction amount; point it at Household and take 60.
		const householdRow = page.getByTestId("budget-allocation-row-0");
		await expect(householdRow).toBeVisible();
		await householdRow.getByTestId("budget-radio-Household").click();
		await householdRow
			.getByTestId("budget-allocation-amount-0")
			.fill(String(HOUSEHOLD_SHARE));

		// Second row: the allocation UI starts empty, the user picks and types.
		await page.getByTestId("budget-allocation-add").click();
		const groceriesRow = page.getByTestId("budget-allocation-row-1");
		await expect(groceriesRow).toBeVisible();
		await groceriesRow.getByTestId("budget-radio-Groceries").click();
		await groceriesRow
			.getByTestId("budget-allocation-amount-1")
			.fill(String(GROCERIES_SHARE));

		// 60 + 40 covers the 100.00 expense exactly, so the form is submittable.
		await expect(
			page.getByTestId("budget-allocation-remaining"),
		).toContainText("0.00");
		await expect(page.getByTestId("budget-allocation-warning")).toHaveCount(0);
		await expect(page.getByTestId("submit-button")).toBeEnabled();

		// The form scrolls, so bring the balanced remainder into view with the rows.
		await page
			.getByTestId("budget-allocation-remaining")
			.scrollIntoViewIfNeeded();
		await capture(page, "01-allocation-form.png");

		const submitResponsePromise = page.waitForResponse(
			(response) =>
				response.url().includes("/dashboard_submit") &&
				response.request().method() === "POST",
		);
		await page.getByTestId("submit-button").click();
		const submitResponse = await submitResponsePromise;
		expect(submitResponse.ok()).toBeTruthy();

		const submittedBody = submitResponse
			.request()
			.postDataJSON() as DashboardSubmitRequest;
		expect(submittedBody.budgets).toHaveLength(2);
		expect(submittedBody.budgets?.map((b) => b.amount)).toEqual([
			-HOUSEHOLD_SHARE,
			-GROCERIES_SHARE,
		]);
		expect(submittedBody.budget).toBeUndefined();

		const submitted = (await submitResponse.json()) as DashboardSubmitResponse;
		expect(submitted.budgetEntryIds).toHaveLength(2);
		expect(submitted.linkIds).toHaveLength(2);
		const transactionId = submitted.transactionId;
		expect(transactionId).toBeTruthy();
		if (!transactionId) {
			throw new Error("dashboard_submit returned no transactionId");
		}

		await expect(page.getByTestId("success-container")).toBeVisible({
			timeout: 20_000,
		});

		// The expense shows up once in the ledger, not once per budget.
		await page.goto("/transactions");
		await expect(page.getByTestId("expenses-container")).toBeVisible({
			timeout: 20_000,
		});
		await expect(page.getByTestId("expenses-container")).toContainText(
			DESCRIPTION,
		);
		await page.getByTestId("expenses-container").scrollIntoViewIfNeeded();
		await capture(page, "02-transaction-created.png");

		await page.goto(`/transaction/${transactionId}`);
		await expect(page.getByTestId("transaction-detail-page")).toBeVisible({
			timeout: 20_000,
		});
		const linkedEntries = page.getByTestId("linked-budget-entry");
		await expect(linkedEntries).toHaveCount(2);
		await expect(
			linkedEntries.filter({ hasText: "Household" }),
		).toContainText(`${HOUSEHOLD_SHARE}.00`);
		await expect(
			linkedEntries.filter({ hasText: "Groceries" }),
		).toContainText(`${GROCERIES_SHARE}.00`);
		// The details view scrolls, so bring both rows into view before capturing.
		await linkedEntries.last().scrollIntoViewIfNeeded();
		await capture(page, "03-linked-budget-entries.png");

		// Both budgets carry their own entry, each linked back to the expense.
		// The budget page shows one budget at a time, so capture each one.
		await page.goto("/budget");
		await expect(page.getByTestId("budget-container")).toBeVisible({
			timeout: 20_000,
		});

		await page.getByTestId("budget-radio-Household").click();
		const householdEntry = page
			.getByTestId("budget-entry-item")
			.filter({ hasText: DESCRIPTION });
		await expect(householdEntry).toHaveCount(1);
		await expect(householdEntry).toContainText(`-£${HOUSEHOLD_SHARE}.00`);
		await expect(
			householdEntry.getByTestId("budget-entry-linked-icon"),
		).toBeVisible();
		await householdEntry.scrollIntoViewIfNeeded();
		await capture(page, "04-budget-balances.png");

		await page.getByTestId("budget-radio-Groceries").click();
		const groceriesEntry = page
			.getByTestId("budget-entry-item")
			.filter({ hasText: DESCRIPTION });
		await expect(groceriesEntry).toHaveCount(1);
		await expect(groceriesEntry).toContainText(`-£${GROCERIES_SHARE}.00`);
		await expect(
			groceriesEntry.getByTestId("budget-entry-linked-icon"),
		).toBeVisible();
		await groceriesEntry.scrollIntoViewIfNeeded();
		await capture(page, "04b-budget-balances-groceries.png");
	});
});
