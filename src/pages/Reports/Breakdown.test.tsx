import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { SpendingReportResponse } from "split-expense-shared-types";
import { Breakdown, type BreakdownMode } from "./Breakdown";

const data: SpendingReportResponse = {
	dateFrom: "2026-11-01",
	dateTo: "2026-11-29",
	currency: "GBP",
	budgetId: "house",
	totals: {
		spend: 1000,
		funded: 1200,
		left: 200,
		myShare: 500,
		householdOnlySpend: 0,
		previousSpend: 900,
		changePct: 11.11,
	},
	coverage: { categorised: 800, uncategorised: 200, count: 5 },
	categories: [
		{
			id: "grocery",
			name: "Groceries",
			spend: 500,
			share: 50,
			previousSpend: 400,
			count: 3,
			excluded: false,
		},
		{
			id: "housing",
			name: "Housing",
			spend: 300,
			share: 30,
			previousSpend: 300,
			count: 1,
			excluded: true,
		},
		{
			id: null,
			name: "Uncategorised",
			spend: 200,
			share: 20,
			previousSpend: null,
			count: 1,
			excluded: false,
		},
	],
	merchants: [
		{ name: "Tesco", spend: 500, count: 3 },
		{ name: "Landlord", spend: 300, count: 1 },
		{ name: "Misc", spend: 200, count: 1 },
	],
	months: [],
	excluded: { spend: 300, count: 1 },
};

function renderBreakdown(mode: BreakdownMode = "categories") {
	render(
		<MemoryRouter>
			<Breakdown data={data} mode={mode} onModeChange={jest.fn()} />
		</MemoryRouter>,
	);
}

it("lists included categories with exact drilldown links and prior-period deltas", () => {
	renderBreakdown();
	expect(screen.getByRole("link", { name: "Groceries" })).toHaveAttribute(
		"href",
		"/transactions?dateFrom=2026-11-01&dateTo=2026-11-29&currency=GBP&budget=house&categoryId=grocery&spendingOnly=1",
	);
	expect(screen.getByRole("link", { name: "Uncategorised" })).toHaveAttribute(
		"href",
		"/transactions?dateFrom=2026-11-01&dateTo=2026-11-29&currency=GBP&budget=house&categoryId=uncategorised&spendingOnly=1",
	);
	expect(screen.getByText("+£100.00 vs previous")).toBeInTheDocument();
	expect(screen.getByText("no change vs previous")).toBeInTheDocument();
	expect(screen.getByText("no prior data")).toBeInTheDocument();
	expect(screen.getByText("50.0%")).toBeInTheDocument();
});

it("keeps excluded categories separate and says they remain in Spent", () => {
	renderBreakdown();
	expect(
		screen.getByRole("heading", { name: "Excluded from this breakdown" }),
	).toBeInTheDocument();
	expect(
		screen.getByText("Still included in Spent: £300.00 across 1 entry."),
	).toBeInTheDocument();
	expect(screen.getAllByRole("link", { name: "Housing" })).toHaveLength(1);
});

it("switches to merchants and links them to the ledger search", () => {
	function Harness() {
		const [mode, setMode] = useState<BreakdownMode>("categories");
		return (
			<MemoryRouter>
				<Breakdown data={data} mode={mode} onModeChange={setMode} />
			</MemoryRouter>
		);
	}
	render(<Harness />);
	fireEvent.click(screen.getByRole("button", { name: "Merchants" }));
	expect(screen.getByRole("link", { name: "Tesco" })).toHaveAttribute(
		"href",
		"/transactions?dateFrom=2026-11-01&dateTo=2026-11-29&currency=GBP&budget=house&q=Tesco&spendingOnly=1",
	);
	expect(screen.getByRole("button", { name: "Merchants" })).toHaveAttribute(
		"aria-pressed",
		"true",
	);
});

it("encodes merchant names in the ledger search", () => {
	render(
		<MemoryRouter>
			<Breakdown
				data={{ ...data, merchants: [{ name: "Tesco & Co", spend: 500, count: 3 }] }}
				mode="merchants"
				onModeChange={jest.fn()}
			/>
		</MemoryRouter>,
	);
	expect(screen.getByRole("link", { name: "Tesco & Co" })).toHaveAttribute(
		"href",
		expect.stringContaining("q=Tesco+%26+Co&spendingOnly=1"),
	);
});

it("always shows an uncategorised row when there is spend", () => {
	render(
		<MemoryRouter>
			<Breakdown
				data={{
					...data,
					categories: data.categories.filter(
						(category) => category.id !== null,
					),
				}}
				mode="categories"
				onModeChange={jest.fn()}
			/>
		</MemoryRouter>,
	);
	expect(screen.getByRole("link", { name: "Uncategorised" })).toHaveAttribute(
		"href",
		expect.stringContaining("categoryId=uncategorised"),
	);
	expect(screen.getByText("£0.00")).toBeInTheDocument();
});

it("shows an empty state when there is no spend", () => {
	render(
		<MemoryRouter>
			<Breakdown
				data={{ ...data, categories: [], merchants: [] }}
				mode="categories"
				onModeChange={jest.fn()}
			/>
		</MemoryRouter>,
	);
	expect(screen.getByText("No spend in this period.")).toBeInTheDocument();
});
