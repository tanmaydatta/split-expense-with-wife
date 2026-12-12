import { DashboardFormSchema } from "split-expense-shared-types";
import {
	applyDefaultPercentages,
	buildDefaultFormValues,
	getDefaultCurrency,
	isBalanced,
	newAllocation,
	sumAllocations,
} from "./helpers";

describe("Dashboard helpers", () => {
	it("honours INR as a supported group default currency", () => {
		expect(getDefaultCurrency("INR")).toBe("INR");

		const values = buildDefaultFormValues(
			{
				extra: {
					currentUser: { id: "user-1" },
					usersById: {
						"user-1": {
							id: "user-1",
							firstName: "Alice",
						},
					},
					group: {
						metadata: {
							defaultCurrency: "INR",
							defaultShare: { "user-1": 100 },
						},
					},
				},
			} as any,
			[],
		);

		expect(values.currency).toBe("INR");
	});

	it("validates dashboard submissions with any supported currency", () => {
		const result = DashboardFormSchema.safeParse({
			addExpense: true,
			updateBudget: false,
			amount: 100,
			description: "Dinner",
			currency: "INR",
			paidBy: "user-1",
			users: [{ Id: "user-1", FirstName: "Alice", percentage: 100 }],
		});

		expect(result.success).toBe(true);
	});

	it("sets split_only mode defaults when no budgets exist", () => {
		const values = buildDefaultFormValues(
			{
				extra: {
					currentUser: { id: "user-1" },
					usersById: {
						"user-1": { id: "user-1", firstName: "Alice" },
					},
				},
			} as any,
			[],
		);

		expect(values.addExpense).toBe(true);
		expect(values.updateBudget).toBe(false);
	});

	it("sets purchase mode defaults when budgets are present", () => {
		const values = buildDefaultFormValues(
			{
				extra: {
					currentUser: { id: "user-1" },
					usersById: {
						"user-1": { id: "user-1", firstName: "Alice" },
					},
				},
			} as any,
			[{ id: "budget-1", name: "House" }],
		);

		expect(values.addExpense).toBe(true);
		expect(values.updateBudget).toBe(true);
		expect(values.budgetId).toBe("budget-1");
		expect(values.creditDebit).toBe("Debit");
	});

	it("honours explicit mode in buildDefaultFormValues", () => {
		const values = buildDefaultFormValues(
			{
				extra: {
					currentUser: { id: "user-1" },
					usersById: {
						"user-1": { id: "user-1", firstName: "Alice" },
					},
				},
			} as any,
			[{ id: "budget-1", name: "House" }],
			"budget_adjustment",
		);

		expect(values.addExpense).toBe(false);
		expect(values.updateBudget).toBe(true);
		expect(values.creditDebit).toBe("Credit");
	});
});

describe("Dashboard allocation helpers", () => {
	it("starts a new allocation at zero with no default split percentage", () => {
		expect(newAllocation()).toEqual({ budgetId: "", amount: 0 });
		expect(newAllocation("budget-1")).toEqual({
			budgetId: "budget-1",
			amount: 0,
		});
	});

	it("sums allocation amounts in integer cents", () => {
		expect(
			sumAllocations([
				{ budgetId: "a", amount: 0.1 },
				{ budgetId: "b", amount: 0.2 },
			]),
		).toBe(0.3);
	});

	it("is balanced when the allocations cover the total exactly at cent boundaries", () => {
		expect(
			isBalanced(
				[
					{ budgetId: "a", amount: 60.1 },
					{ budgetId: "b", amount: 39.9 },
				],
				100,
			),
		).toBe(true);
	});

	it("is balanced for signed debit allocations", () => {
		expect(
			isBalanced(
				[
					{ budgetId: "a", amount: -60.1 },
					{ budgetId: "b", amount: -39.9 },
				],
				100,
			),
		).toBe(true);
	});

	it("is unbalanced when the allocations are a cent short or a cent over", () => {
		expect(
			isBalanced(
				[
					{ budgetId: "a", amount: 60.1 },
					{ budgetId: "b", amount: 39.89 },
				],
				100,
			),
		).toBe(false);
		expect(
			isBalanced(
				[
					{ budgetId: "a", amount: 60.1 },
					{ budgetId: "b", amount: 39.91 },
				],
				100,
			),
		).toBe(false);
	});
});

describe("Dashboard split defaults", () => {
	const users = [
		{ Id: "u1", FirstName: "Alice", percentage: 0 },
		{ Id: "u2", FirstName: "Bob", percentage: 0 },
	];

	it("splits the remainder across members missing from the default share", () => {
		const result = applyDefaultPercentages(users, {
			extra: { group: { metadata: { defaultShare: { u1: 100 } } } },
		} as any);

		expect(result.map((u) => [u.Id, u.percentage])).toEqual([
			["u1", 100],
			["u2", 0],
		]);
	});

	it("splits 100 evenly when the group has no default share", () => {
		const result = applyDefaultPercentages(users, { extra: {} } as any);

		expect(result.map((u) => u.percentage)).toEqual([50, 50]);
	});

	it("keeps the defaults totalling 100 when the remainder does not divide evenly", () => {
		const three = [...users, { Id: "u3", FirstName: "Cleo", percentage: 0 }];
		const pinned = applyDefaultPercentages(three, {
			extra: { group: { metadata: { defaultShare: { u1: 40 } } } },
		} as any);
		expect(pinned.map((u) => u.percentage)).toEqual([40, 30, 30]);

		const unpinned = applyDefaultPercentages(three, { extra: {} } as any);
		expect(unpinned.map((u) => u.percentage)).toEqual([33.33, 33.33, 33.34]);
		expect(
			unpinned.reduce((sum, u) => sum + (u.percentage ?? 0), 0),
		).toBeCloseTo(100);
	});

	it("leaves a fully pinned share alone so the form can report it", () => {
		const result = applyDefaultPercentages(users, {
			extra: { group: { metadata: { defaultShare: { u1: 100, u2: 100 } } } },
		} as any);

		expect(result.map((u) => u.percentage)).toEqual([100, 100]);
	});
});
