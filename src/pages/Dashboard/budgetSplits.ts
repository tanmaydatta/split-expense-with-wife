import type { DashboardBudgetSplitInput } from "split-expense-shared-types";

export type BudgetSplit = DashboardBudgetSplitInput;

export function equalBudgetPercentages(count: number): number[] {
	if (count <= 0) return [];
	const base = Math.floor((100 / count) * 100) / 100;
	return Array.from({ length: count }, (_, index) =>
		index === count - 1
			? Number((100 - base * (count - 1)).toFixed(2))
			: base,
	);
}

export function equalBudgetSplits(budgetIds: string[]): BudgetSplit[] {
	const percentages = equalBudgetPercentages(budgetIds.length);
	return budgetIds.map((budgetId, index) => ({
		budgetId,
		percentage: percentages[index],
	}));
}

export function toggleBudgetSplit(
	current: BudgetSplit[],
	budgetId: string,
	selected: boolean,
): BudgetSplit[] {
	const selectedIds = current.map((split) => split.budgetId);
	const nextIds = selected
		? selectedIds.includes(budgetId)
			? selectedIds
			: [...selectedIds, budgetId]
		: selectedIds.filter((id) => id !== budgetId);
	return equalBudgetSplits(nextIds);
}

export function updateBudgetSplitPercentage(
	current: BudgetSplit[],
	budgetId: string,
	percentage: number,
): BudgetSplit[] {
	return current.map((split) =>
		split.budgetId === budgetId ? { ...split, percentage } : split,
	);
}

export function calculateBudgetAllocations(
	amount: number,
	splits: BudgetSplit[],
): Array<{ budgetId: string; amount: number }> {
	if (splits.length === 0) return [];
	const totalCents = Math.round((Number.isFinite(amount) ? amount : 0) * 100);
	let allocatedCents = 0;
	return splits.map((split, index) => {
		const cents =
			index === splits.length - 1
				? totalCents - allocatedCents
				: Math.round((totalCents * (split.percentage || 0)) / 100);
		allocatedCents += cents;
		return { budgetId: split.budgetId, amount: cents / 100 };
	});
}
