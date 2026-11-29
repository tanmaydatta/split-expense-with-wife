import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type {
	GroupCategory,
	SpendingReviewResponse,
	SpendingReviewRow,
} from "split-expense-shared-types";
import { ReviewView } from "./Review";
jest.mock("@/hooks/useCategories", () => ({ useCategories: jest.fn() }));
jest.mock("@/hooks/useSpendingReview", () => ({ useSpendingReview: jest.fn() }));
jest.mock("@/utils/api", () => ({
	__esModule: true,
	default: { post: jest.fn() },
}));

const groceries: GroupCategory = { id: "grocery", name: "Groceries" };
const rows: SpendingReviewRow[] = [
	{
		recordKind: "expense",
		recordId: "tx-1",
		date: "2026-11-20",
		description: "Tesco",
		amount: 47.83,
		currency: "GBP",
		categoryId: null,
		categoryName: null,
		source: "ai",
		confidence: 78,
		reviewState: "suggested",
		version: 1,
	},
	{
		recordKind: "budget",
		recordId: "be-1",
		date: "2026-11-19",
		description: "Cash payment",
		amount: 30,
		currency: "GBP",
		categoryId: null,
		categoryName: null,
		source: "uncategorised",
		confidence: null,
		reviewState: "needs_review",
		version: 1,
	},
];
const data: SpendingReviewResponse = {
	rows,
	total: 2,
	toReviewAmount: 77.83,
};

function renderView(overrides: Partial<Parameters<typeof ReviewView>[0]> = {}) {
	const onSave = jest.fn();
	const onRule = jest.fn();
	const onHistory = jest.fn();
	render(
		<MemoryRouter>
			<ReviewView
				data={data}
				categories={[groceries]}
				pending={false}
				notice=""
				error=""
				history=""
				onSave={onSave}
				onRule={onRule}
				onHistory={onHistory}
				{...overrides}
			/>
		</MemoryRouter>,
	);
	return { onSave, onRule, onHistory };
}

it("shows the queue amount, rows and AI confidence", () => {
	renderView();
	expect(screen.getByText("£77.83")).toBeInTheDocument();
	expect(screen.getByText(/across 2 entries/)).toBeInTheDocument();
	expect(screen.getByText("Tesco")).toBeInTheDocument();
	expect(screen.getByText(/ai · 78%/)).toBeInTheDocument();
	expect(screen.getByText("Cash payment")).toBeInTheDocument();
});

it("saves a chosen category and offers a description rule", () => {
	const { onSave, onRule } = renderView();
	const select = screen.getByLabelText("Category for Tesco");
	fireEvent.change(select, { target: { value: "grocery" } });
	fireEvent.click(screen.getAllByRole("button", { name: "Save" })[0]);
	expect(onSave).toHaveBeenCalledWith(rows[0], "grocery");
	fireEvent.click(
		screen.getAllByRole("button", { name: "Always categorise" })[0],
	);
	expect(onRule).toHaveBeenCalledWith(rows[0], "grocery");
});

it("keeps the always-categorise action disabled without a category", () => {
	const { onHistory } = renderView();
	expect(
		screen.getAllByRole("button", { name: "Always categorise" })[0],
	).toBeDisabled();
	fireEvent.click(screen.getByRole("button", { name: "Review history" }));
	expect(onHistory).toHaveBeenCalled();
});

it("shows the empty, notice and error states", () => {
	renderView({
		data: { rows: [], total: 0, toReviewAmount: 0 },
		notice: "Category saved.",
		error: "Category changed. Refresh and try again.",
		history: "3 entries flagged for review.",
	});
	expect(screen.getByText("Nothing to review in this period.")).toBeInTheDocument();
	expect(screen.getByText("Category saved.")).toBeInTheDocument();
	expect(screen.getByRole("alert")).toHaveTextContent("Category changed");
	expect(screen.getByText("3 entries flagged for review.")).toBeInTheDocument();
});
