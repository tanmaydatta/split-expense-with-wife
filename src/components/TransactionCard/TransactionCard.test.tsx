import { render, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { TransactionCard } from "@/components/TransactionCard";
import { buildFrontendTransaction } from "@/utils/transaction";
import type { BudgetEntry, Transaction } from "split-expense-shared-types";

jest.mock("@/components/Categories", () => ({
	CategoryBadge: () => null,
	CategoryEditor: () => null,
}));
jest.mock("@/pages/BankImport/BankRecordLinks", () => ({
	BankRecordLinks: () => null,
}));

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

function renderCard(element: React.ReactElement) {
	return render(<MemoryRouter>{element}</MemoryRouter>);
}

beforeEach(() => mockUseTransaction.mockReturnValue({ data: undefined }));

describe("TransactionCard linked budget entries", () => {
	it("renders one row per linked budget entry", () => {
		mockUseTransaction.mockReturnValue({
			data: {
				transaction,
				transactionUsers: [],
				linkedBudgetEntry: household,
				linkedBudgetEntries: [household, groceries],
			},
		});
		const { container } = renderCard(
			<TransactionCard transaction={frontend} expanded />,
		);

		const entries = rows(container, "linked-budget-entry");
		expect(entries).toHaveLength(2);
		expect(within(entries[0]).getByText("Household")).toBeInTheDocument();
		expect(within(entries[0]).getByText(/household slice/)).toBeInTheDocument();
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

	it("falls back to the legacy single linked entry", () => {
		mockUseTransaction.mockReturnValue({
			data: {
				transaction,
				transactionUsers: [],
				linkedBudgetEntry: household,
			},
		});
		const { container } = renderCard(
			<TransactionCard transaction={frontend} expanded />,
		);

		expect(rows(container, "linked-budget-entry")).toHaveLength(1);
		expect(container).toHaveTextContent("Linked budget entry");
	});

	it("uses pre-fetched entries without fetching the detail again", () => {
		const { container } = renderCard(
			<TransactionCard
				transaction={frontend}
				expanded
				linkedBudgetEntries={[household, groceries]}
			/>,
		);

		expect(rows(container, "linked-budget-entry")).toHaveLength(2);
		expect(mockUseTransaction).toHaveBeenLastCalledWith(undefined);
	});

	it("renders no rows while collapsed", () => {
		mockUseTransaction.mockReturnValue({
			data: { linkedBudgetEntries: [household, groceries] },
		});
		const { container } = renderCard(
			<TransactionCard transaction={frontend} />,
		);

		expect(rows(container, "linked-budget-entry")).toHaveLength(0);
	});
});
