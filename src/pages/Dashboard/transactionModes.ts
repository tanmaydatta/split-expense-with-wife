import type { DashboardFormData } from "@/hooks/useDashboard";
import type { DashboardFormInput } from "split-expense-shared-types";
import { calculateBudgetAllocations } from "./budgetSplits";

export type TransactionEntryMode =
	| "purchase"
	| "split_only"
	| "budget_adjustment"
	| "transfer";

export function defaultTransactionMode(hasBudget: boolean): TransactionEntryMode {
	return hasBudget ? "purchase" : "split_only";
}

export interface SubmitPayloadOptions {
	categoryId?: string | null;
	categoryVersions?: Record<string, number>;
	bankSource?: DashboardFormData["bankSource"];
	groupId?: string;
}

export function toExistingSubmitPayload(
	values: DashboardFormInput,
	mode: TransactionEntryMode,
	options: SubmitPayloadOptions = {},
): DashboardFormData | null {
	if (mode === "transfer") {
		return null;
	}

	const addExpense = mode === "purchase" || mode === "split_only";
	const updateBudget = mode === "purchase" || mode === "budget_adjustment";

	const payload: DashboardFormData = {
		categoryId: options.categoryId,
		categoryVersions: options.categoryVersions,
		addExpense,
		updateBudget,
		...(options.bankSource ? { bankSource: options.bankSource } : {}),
	};

	if (addExpense && values.users && values.paidBy) {
		payload.expense = {
			amount: values.amount ?? 0,
			description: values.description,
			currency: values.currency,
			paidBy: values.paidBy,
			users: values.users,
		};
	}

	if (updateBudget) {
		const creditDebit = values.creditDebit ?? "Debit";
		if (mode === "purchase" && !options.bankSource) {
			const splits =
				values.budgetSplits && values.budgetSplits.length > 0
					? values.budgetSplits
					: values.budgetId
						? [{ budgetId: values.budgetId, percentage: 100 }]
						: [];
			const allocations = calculateBudgetAllocations(
				values.amount ?? 0,
				splits,
			);
			if (allocations.length > 1) {
				payload.budgetAllocations = allocations.map((allocation) => ({
					amount: allocation.amount,
					description: values.description,
					budgetId: allocation.budgetId,
					currency: values.currency,
					creditDebit,
					groupId: options.groupId ?? "",
				}));
			} else if (allocations.length === 1) {
				payload.budget = {
					amount: allocations[0].amount,
					description: values.description,
					budgetId: allocations[0].budgetId,
					currency: values.currency,
					creditDebit,
					groupId: options.groupId ?? "",
				};
			}
		} else if (values.budgetId) {
			payload.budget = {
				amount: values.amount ?? 0,
				description: values.description,
				budgetId: values.budgetId,
				currency: values.currency,
				creditDebit,
				groupId: options.groupId ?? "",
			};
		}
	}

	return payload;
}
