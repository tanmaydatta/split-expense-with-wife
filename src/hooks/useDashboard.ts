import { typedApi } from "@/utils/api";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type {
	BudgetRequest,
	DashboardSubmitRequest,
	DashboardSubmitResponse,
	DashboardUser,
	SplitNewRequest,
} from "split-expense-shared-types";

export interface ExpenseFormData {
	amount: number;
	description: string;
	currency: string;
	paidBy: string;
	users: DashboardUser[];
}

export interface BudgetFormData {
	amount: number;
	description: string;
	budgetId: string;
	currency: string;
	creditDebit: "Credit" | "Debit";
	groupId: string;
}

export interface DashboardFormData {
 categoryId?:string|null;
 categoryVersions?:Record<string,number>;
	bankSource?: DashboardSubmitRequest["bankSource"];
	expense?: ExpenseFormData;
	budget?: BudgetFormData;
	budgetAllocations?: BudgetFormData[];
	addExpense: boolean;
	updateBudget: boolean;
}

// Hook for creating expense
export function useCreateExpense() {
	const queryClient = useQueryClient();

	return useMutation<
		{ message: string; transactionId: string },
		Error,
		ExpenseFormData
	>({
		mutationFn: async (data) => {
			const splits = data.users.map((u) => ({
				ShareUserId: u.Id,
				SharePercentage: u.percentage || 0,
			}));

			const payload: SplitNewRequest = {
				amount: data.amount,
				description: data.description,
				paidByShares: { [data.paidBy]: data.amount },
				splitPctShares: Object.fromEntries(
					splits.map((s) => [s.ShareUserId.toString(), s.SharePercentage]),
				),
				currency: data.currency,
			};

			return typedApi.post("/split_new", payload);
		},
		onSuccess: () => {
			// Invalidate related queries
			queryClient.invalidateQueries({ queryKey: ["transactions"] });
			queryClient.invalidateQueries({ queryKey: ["category-insights"] });
			queryClient.invalidateQueries({ queryKey: ["balances"] });
		},
	});
}

// Hook for updating budget
export function useUpdateBudget() {
	const queryClient = useQueryClient();

	return useMutation<{ message: string }, Error, BudgetFormData>({
		mutationFn: async (data) => {
			const budgetPayload: BudgetRequest = {
				amount: data.creditDebit === "Debit" ? -data.amount : data.amount,
				description: data.description,
				budgetId: data.budgetId,
				groupid: data.groupId,
				currency: data.currency,
			};

			return typedApi.post("/budget", budgetPayload);
		},
		onSuccess: () => {
			// Invalidate budget related queries
			queryClient.invalidateQueries({ queryKey: ["budget"] });
			queryClient.invalidateQueries({ queryKey: ["category-insights"] });
		},
	});
}

// Combined hook for dashboard form submission
export function useDashboardSubmit() {
	const queryClient = useQueryClient();

	return useMutation<DashboardSubmitResponse, Error, DashboardFormData>({
		mutationFn: async (formData) => {
			const payload: DashboardSubmitRequest = {
 categoryId:formData.categoryId,
 categoryVersions:formData.categoryVersions,
				...(formData.bankSource ? { bankSource: formData.bankSource } : {}),
			};

			if (formData.addExpense && formData.expense) {
				const { users, paidBy, ...rest } = formData.expense;
				const splits = users.map((u) => ({
					ShareUserId: u.Id,
					SharePercentage: u.percentage || 0,
				}));
				payload.expense = {
					...rest,
					paidByShares: { [paidBy]: rest.amount },
					splitPctShares: Object.fromEntries(
						splits.map((s) => [s.ShareUserId.toString(), s.SharePercentage]),
					),
				};
			}

			if (formData.updateBudget && formData.budget) {
				const { creditDebit, groupId: _groupId, ...rest } = formData.budget;
				payload.budget = {
					...rest,
					amount: creditDebit === "Debit" ? -rest.amount : rest.amount,
				};
			}

			if (formData.updateBudget && formData.budgetAllocations) {
				payload.budgetAllocations = formData.budgetAllocations.map(
					({ creditDebit, groupId: _groupId, ...rest }) => ({
						...rest,
						amount: creditDebit === "Debit" ? -rest.amount : rest.amount,
					}),
				);
			}

			return typedApi.post("/dashboard_submit", payload);
		},
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["transactions"] });
			queryClient.invalidateQueries({ queryKey: ["category-insights"] });
			queryClient.invalidateQueries({ queryKey: ["balances"] });
			queryClient.invalidateQueries({ queryKey: ["budget"] });
			queryClient.invalidateQueries({ queryKey: ["bank"] });
		},
	});
}

// Hook that provides loading states for individual operations
export function useDashboardState() {
	const createExpense = useCreateExpense();
	const updateBudget = useUpdateBudget();

	return {
		createExpense: {
			mutate: createExpense.mutate,
			mutateAsync: createExpense.mutateAsync,
			isLoading: createExpense.isPending,
			error: createExpense.error,
			isSuccess: createExpense.isSuccess,
			reset: createExpense.reset,
		},
		updateBudget: {
			mutate: updateBudget.mutate,
			mutateAsync: updateBudget.mutateAsync,
			isLoading: updateBudget.isPending,
			error: updateBudget.error,
			isSuccess: updateBudget.isSuccess,
			reset: updateBudget.reset,
		},
		isLoading: createExpense.isPending || updateBudget.isPending,
	};
}
