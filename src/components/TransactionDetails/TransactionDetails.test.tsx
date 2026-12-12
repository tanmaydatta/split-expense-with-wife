import { render, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { TransactionDetails } from "@/components/TransactionDetails";
import { buildFrontendTransaction } from "@/utils/transaction";
import type { BudgetEntry, Transaction } from "split-expense-shared-types";

const mockUseTransaction = jest.fn();
jest.mock("@/hooks/useTransaction", () => ({
	useTransaction: (id: string | undefined) => mockUseTransaction(id),
}));

const transaction: Transaction = {
	transaction_id: "expense",
	description: "Weekly shop",
	amount: 100,
	currency: "GBP",
	created_at: "2026-10-12",
	group_id: "home",
	metadata: JSON.stringify({
		paidByShares: { owner: 100 },
		owedAmounts: { partner: 50 },
		owedToAmounts: { owner: 50 },
	}),
	linkedBudgetEntryIds: ["be-household", "be-groceries"],
};

const frontend = buildFrontendTransaction(transaction, [], "owner");

const household: BudgetEntry = {
	id: "be-household",
	description: "household slice",
	name: "Household",
	addedTime: "2026-10-12",
	amount: -60,
	price: "-60.00",
	currency: "GBP",
	groupid: "home",
};

const groceries: BudgetEntry = {
	id: "be-groceries",
	description: "groceries slice",
	name: "Groceries",
	addedTime: "2026-10-12",
	amount: -40,
	price: "-40.00",
	currency: "GBP",
	groupid: "home",
};

// The app marks test hooks with data-test-id, which is not the default
// testing-library test id attribute.
function rows(container: HTMLElement, testId: string): HTMLElement[] {
	return Array.from(
		container.querySelectorAll<HTMLElement>(`[data-test-id="${testId}"]`),
	);
}

beforeEach(() => mockUseTransaction.mockReturnValue({ data: undefined }));

describe("TransactionDetails linked budget entries", () => {
	it("renders one row per linked budget entry on desktop expansion", () => {
		mockUseTransaction.mockReturnValue({
			data: {
				transaction,
				transactionUsers: [],
				linkedBudgetEntry: household,
				linkedBudgetEntries: [household, groceries],
			},
		});
		const { container } = render(
			<MemoryRouter>
				<TransactionDetails {...frontend} showLinkedBudget />
			</MemoryRouter>,
		);

		const entries = rows(container, "linked-budget-entry");
		expect(entries).toHaveLength(2);
		expect(within(entries[0]).getByText("Household")).toBeInTheDocument();
		expect(entries[0]).toHaveTextContent("-£60.00");
		expect(within(entries[1]).getByText("Groceries")).toBeInTheDocument();
		expect(entries[1]).toHaveTextContent("-£40.00");
		expect(rows(container, "linked-budget-entry-be-household")).toHaveLength(1);
		expect(rows(container, "linked-budget-entry-be-groceries")).toHaveLength(1);
		expect(
			rows(container, "view-linked-budget-entry").map((link) =>
				link.getAttribute("href"),
			),
		).toEqual([
			"/budget-entry/be-household",
			"/budget-entry/be-groceries",
		]);
	});

	it("renders nothing without the desktop flag", () => {
		mockUseTransaction.mockReturnValue({
			data: { linkedBudgetEntries: [household, groceries] },
		});
		const { container } = render(
			<MemoryRouter>
				<TransactionDetails {...frontend} />
			</MemoryRouter>,
		);

		expect(rows(container, "linked-budget-entry")).toHaveLength(0);
		expect(mockUseTransaction).toHaveBeenLastCalledWith(undefined);
	});
});
