import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, act, waitFor } from "@testing-library/react";
import React from "react";
import { useDashboardSubmit, type DashboardFormData } from "./useDashboard";

jest.mock("utils/api", () => ({
	typedApi: {
		post: jest.fn(),
	},
}));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { typedApi } = require("utils/api") as {
	typedApi: { post: jest.Mock };
};

function wrapperFor(queryClient: QueryClient) {
	return function Wrapper({ children }: { children: React.ReactNode }) {
		return (
			<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
		);
	};
}

async function submit(formData: DashboardFormData) {
	const queryClient = new QueryClient({
		defaultOptions: {
			queries: { retry: false },
			mutations: { retry: false },
		},
	});
	const { result } = renderHook(() => useDashboardSubmit(), {
		wrapper: wrapperFor(queryClient),
	});
	await act(async () => {
		result.current.mutate(formData);
	});
	await waitFor(() => expect(result.current.isSuccess).toBe(true));
	const [, body] = typedApi.post.mock.calls[0] as [string, any];
	return body;
}

describe("useDashboardSubmit budget allocations", () => {
	beforeEach(() => {
		typedApi.post.mockReset();
	});

	it("posts signed budgets[] for a split and no legacy budget", async () => {
		typedApi.post.mockResolvedValueOnce({
			message: "ok",
			transactionId: "tx-split",
			budgetEntryIds: ["be-1", "be-2"],
			linkIds: ["lnk-1", "lnk-2"],
		});

		const body = await submit({
			addExpense: false,
			updateBudget: true,
			budgetAllocations: [
				{ budgetId: "budget-house", amount: -60.1 },
				{ budgetId: "budget-food", amount: -39.9 },
			],
		});

		expect(body.budgets).toEqual([
			{ budgetId: "budget-house", amount: -60.1 },
			{ budgetId: "budget-food", amount: -39.9 },
		]);
		expect(body.budget).toBeUndefined();
	});

	it("negates a debit exactly once when one allocation collapsed to the legacy budget", async () => {
		typedApi.post.mockResolvedValueOnce({ message: "ok", budgetEntryId: "be-1" });

		const body = await submit({
			addExpense: false,
			updateBudget: true,
			budget: {
				amount: 60.1,
				description: "Groceries",
				budgetId: "budget-house",
				currency: "GBP",
				creditDebit: "Debit",
				groupId: "group-1",
			},
		});

		expect(body.budget.amount).toBe(-60.1);
		expect(body.budgets).toBeUndefined();
	});

	it("keeps a credit split positive", async () => {
		typedApi.post.mockResolvedValueOnce({ message: "ok" });

		const body = await submit({
			addExpense: false,
			updateBudget: true,
			budgetAllocations: [
				{ budgetId: "budget-house", amount: 70 },
				{ budgetId: "budget-food", amount: 30 },
			],
		});

		expect(body.budgets).toEqual([
			{ budgetId: "budget-house", amount: 70 },
			{ budgetId: "budget-food", amount: 30 },
		]);
	});
});
