import { toExistingSubmitPayload } from "./transactionModes";
import type { DashboardFormInput } from "split-expense-shared-types";

const baseInput: DashboardFormInput = {
	addExpense: true,
	updateBudget: true,
	amount: 42.5,
	description: "Groceries",
	currency: "GBP",
	paidBy: "user-1",
	users: [
		{ FirstName: "Alice", Id: "user-1", percentage: 50 },
		{ FirstName: "Bob", Id: "user-2", percentage: 50 },
	],
	budgetId: "budget-house",
	creditDebit: "Debit",
};

describe("toExistingSubmitPayload budget allocations", () => {
	it("collapses a single allocation into the legacy budget object", () => {
		const input: DashboardFormInput = {
			...baseInput,
			amount: 60.1,
			budgetAllocations: [{ budgetId: "budget-house", amount: 60.1 }],
		};

		const payload = toExistingSubmitPayload(input, "purchase", {
			groupId: "group-123",
		});

		expect(payload).not.toBeNull();
		expect(payload?.budgetAllocations).toBeUndefined();
		expect(payload?.budget).toEqual({
			amount: 60.1,
			description: "Groceries",
			budgetId: "budget-house",
			currency: "GBP",
			creditDebit: "Debit",
			groupId: "group-123",
		});
	});

	it("maps two or more allocations to signed budgets[] with no legacy budget", () => {
		const input: DashboardFormInput = {
			...baseInput,
			amount: 100,
			budgetAllocations: [
				{ budgetId: "budget-house", amount: 60.1 },
				{ budgetId: "budget-food", amount: 39.9 },
			],
		};

		const payload = toExistingSubmitPayload(input, "purchase", {
			groupId: "group-123",
		});

		expect(payload).not.toBeNull();
		expect(payload?.budget).toBeUndefined();
		expect(payload?.budgetAllocations).toEqual([
			{ budgetId: "budget-house", amount: -60.1 },
			{ budgetId: "budget-food", amount: -39.9 },
		]);
		expect(payload?.expense?.amount).toBe(100);
	});

	it("keeps credit allocations positive so budget funding stays positive", () => {
		const input: DashboardFormInput = {
			...baseInput,
			amount: 100,
			creditDebit: "Credit",
			budgetAllocations: [
				{ budgetId: "budget-house", amount: 70 },
				{ budgetId: "budget-food", amount: 30 },
			],
		};

		const payload = toExistingSubmitPayload(input, "purchase", {
			groupId: "group-123",
		});

		expect(payload?.budgetAllocations).toEqual([
			{ budgetId: "budget-house", amount: 70 },
			{ budgetId: "budget-food", amount: 30 },
		]);
	});
});
