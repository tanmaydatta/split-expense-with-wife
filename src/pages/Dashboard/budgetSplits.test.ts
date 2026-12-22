import {
	calculateBudgetAllocations,
	equalBudgetPercentages,
	toggleBudgetSplit,
	updateBudgetSplitPercentage,
} from "./budgetSplits";

describe("budgetSplits", () => {
	it("defaults to equal percentages for selected budgets", () => {
		expect(equalBudgetPercentages(2)).toEqual([50, 50]);
		expect(equalBudgetPercentages(3)).toEqual([33.33, 33.33, 33.34]);
	});

	it("redistributes equally when budgets are toggled", () => {
		const one = toggleBudgetSplit([], "food", true);
		expect(one).toEqual([{ budgetId: "food", percentage: 100 }]);

		const two = toggleBudgetSplit(one, "house", true);
		expect(two).toEqual([
			{ budgetId: "food", percentage: 50 },
			{ budgetId: "house", percentage: 50 },
		]);

		const three = toggleBudgetSplit(two, "travel", true);
		expect(three.map((split) => split.percentage)).toEqual([
			33.33, 33.33, 33.34,
		]);

		const backToTwo = toggleBudgetSplit(three, "travel", false);
		expect(backToTwo).toEqual([
			{ budgetId: "food", percentage: 50 },
			{ budgetId: "house", percentage: 50 },
		]);
	});

	it("updates one budget percentage without changing the others", () => {
		const splits = [
			{ budgetId: "food", percentage: 50 },
			{ budgetId: "house", percentage: 50 },
		];
		expect(updateBudgetSplitPercentage(splits, "food", 30)).toEqual([
			{ budgetId: "food", percentage: 30 },
			{ budgetId: "house", percentage: 50 },
		]);
	});

	it("calculates cent-exact amounts whose total matches the transaction", () => {
		expect(
			calculateBudgetAllocations(100, [
				{ budgetId: "food", percentage: 30 },
				{ budgetId: "house", percentage: 70 },
			]),
		).toEqual([
			{ budgetId: "food", amount: 30 },
			{ budgetId: "house", amount: 70 },
		]);

		const thirds = calculateBudgetAllocations(100, [
			{ budgetId: "food", percentage: 33.33 },
			{ budgetId: "house", percentage: 33.33 },
			{ budgetId: "travel", percentage: 33.34 },
		]);
		expect(thirds.map((allocation) => allocation.amount)).toEqual([
			33.33, 33.33, 33.34,
		]);
		expect(thirds.reduce((sum, allocation) => sum + allocation.amount, 0)).toBe(
			100,
		);
	});
});
