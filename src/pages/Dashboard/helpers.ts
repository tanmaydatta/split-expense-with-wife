import { CURRENCIES } from "split-expense-shared-types";
import type {
	BudgetAllocation,
	Currency,
	DashboardUser,
	ReduxState,
} from "split-expense-shared-types";
import type { DashboardFormInput } from "split-expense-shared-types";
import {
	defaultTransactionMode,
	type TransactionEntryMode,
} from "./transactionModes";

// Allocations are typed in by hand: no default split percentages, each slice
// starts at zero and the user enters the amount per budget.
export function newAllocation(budgetId = ""): BudgetAllocation {
	return { budgetId, amount: 0 };
}

// Money maths runs in integer cents so float drift (0.1 + 0.2) cannot make an
// exact split look unbalanced.
const toCents = (value: number): number => Math.round(value * 100);

export function sumAllocations(
	allocations: ReadonlyArray<BudgetAllocation>,
): number {
	return (
		allocations.reduce((cents, allocation) => cents + toCents(allocation.amount), 0) /
		100
	);
}

// Balanced means the allocations cover the expense exactly, compared as
// magnitudes because debit allocations are stored negative.
export function isBalanced(
	allocations: ReadonlyArray<BudgetAllocation>,
	total: number,
): boolean {
	const allocatedCents = allocations.reduce(
		(cents, allocation) => cents + toCents(allocation.amount),
		0,
	);
	return Math.abs(allocatedCents) === Math.abs(toCents(total));
}

export function getDefaultCurrency(sessionCurrency?: string): Currency {
	return sessionCurrency &&
		(CURRENCIES as readonly string[]).includes(sessionCurrency)
		? (sessionCurrency as Currency)
		: "USD";
}

export function getUsersFromAuth(data: ReduxState["value"]): DashboardUser[] {
	return data?.extra?.usersById
		? Object.values(data.extra.usersById).map((v) => ({
				FirstName: v.firstName,
				Id: v.id,
				percentage: 0,
			}))
		: [];
}

// A group can pin only some members (for example { u1: 100 } in a two-person
// group). Members without a pinned share split whatever is left, so the
// defaults always total 100 and a purchase submits without editing percentages.
export function applyDefaultPercentages(
	users: DashboardUser[],
	data: ReduxState["value"],
): DashboardUser[] {
	const defaultShare = data?.extra?.group?.metadata?.defaultShare;
	const pinnedPercentages = users.map((u) => defaultShare?.[u.Id.toString()]);
	const unpinnedCount = pinnedPercentages.filter((pct) => pct === undefined)
		.length;
	const pinnedTotal = pinnedPercentages.reduce<number>(
		(sum, pct) => sum + (pct ?? 0),
		0,
	);
	// Share the remainder in whole hundredths so rounding cannot overshoot 100.
	const remainderCents =
		unpinnedCount > 0 ? Math.max(0, Math.round((100 - pinnedTotal) * 100)) : 0;
	const evenCents =
		unpinnedCount > 0 ? Math.floor(remainderCents / unpinnedCount) : 0;
	let unpinnedSeen = 0;

	return users.map((user, index) => {
		const pinned = pinnedPercentages[index];
		if (pinned !== undefined) {
			return { ...user, percentage: pinned } as DashboardUser;
		}
		unpinnedSeen += 1;
		// The last unpinned member absorbs the rounding remainder.
		const cents =
			unpinnedSeen === unpinnedCount
				? remainderCents - evenCents * (unpinnedCount - 1)
				: evenCents;
		return { ...user, percentage: cents / 100 } as DashboardUser;
	});
}

export function buildDefaultFormValues(
	data: ReduxState["value"],
	budgets: Array<{ id: string; name?: string }>,
	mode?: TransactionEntryMode,
): DashboardFormInput {
	const defaultCurrency = getDefaultCurrency(
		data?.extra?.group?.metadata?.defaultCurrency,
	);
	const defaultBudget = budgets.length > 0 ? budgets[0].id : "";
	const defaultPaidBy = data?.extra?.currentUser?.id || "";

	const usersFromAuth = getUsersFromAuth(data);
	const usersWithPercentages = applyDefaultPercentages(usersFromAuth, data);

	const effectiveMode =
		mode ?? defaultTransactionMode(budgets.length > 0);
	const addExpense =
		effectiveMode === "purchase" || effectiveMode === "split_only";
	const updateBudget =
		effectiveMode === "purchase" || effectiveMode === "budget_adjustment";

	return {
		addExpense,
		updateBudget,
		amount: undefined as any,
		description: "",
		currency: defaultCurrency,
		paidBy: defaultPaidBy,
		users: usersWithPercentages.map((u) => ({
			...u,
			percentage: u.percentage || 0,
		})),
		budgetId: defaultBudget,
		creditDebit: effectiveMode === "budget_adjustment" ? "Credit" : "Debit",
	};
}
