import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { SpendingReportResponse } from "split-expense-shared-types";
import { useSpendingReport } from "@/hooks/useSpendingReport";
import Reports, { ReportsView } from "./index";
import { ScopeBar } from "./ScopeBar";
import type { SpendingView } from "./period";

jest.mock("@/hooks/useSpendingReport", () => ({
	useSpendingReport: jest.fn(),
}));
jest.mock("./Trends", () => ({ Trends: () => <div>Trends</div> }));
jest.mock("react-redux", () => ({
	useSelector: (selector: (state: unknown) => unknown) =>
		selector({
			value: {
				session: { id: "session-1" },
				extra: {
					currentUser: { id: "user-1" },
					currencies: ["GBP", "USD"],
					group: {
						budgets: [
							{ id: "house", budgetName: "House", description: null },
						],
						metadata: { defaultCurrency: "GBP" },
					},
					usersById: {},
				},
			},
		}),
}));

const data: SpendingReportResponse = {
	dateFrom: "2026-11-01",
	dateTo: "2026-11-29",
	currency: "GBP",
	budgetId: null,
	totals: {
		spend: 2431,
		funded: 2600,
		left: 169,
		myShare: 1200,
		householdOnlySpend: 300,
		previousSpend: 2250,
		changePct: 8.04,
	},
	coverage: { categorised: 2236, uncategorised: 195, count: 42 },
	categories: [],
	merchants: [],
	months: [],
	excluded: { spend: 0, count: 0 },
};

const budgets = [{ id: "house", budgetName: "House", description: null }];
const scope = {
	budgetId: "",
	preset: "this_month" as const,
	dateFrom: "2026-11-01",
	dateTo: "2026-11-29",
	currency: "GBP",
};

function renderView() {
	render(
		<ReportsView
			data={data}
			budgets={budgets}
			currencies={["GBP", "USD"]}
			value={scope}
			view="household"
			range="6M"
			onScopeChange={jest.fn()}
			onViewChange={jest.fn()}
			onRangeChange={jest.fn()}
		/>,
	);
}

it("links to the review queue when entries need review", () => {
	render(
		<MemoryRouter>
			<ReportsView
				data={{
					...data,
					coverage: { ...data.coverage, toReview: 3 },
				}}
				budgets={budgets}
				currencies={["GBP", "USD"]}
				value={scope}
				view="household"
				range="6M"
				onScopeChange={jest.fn()}
				onViewChange={jest.fn()}
				onRangeChange={jest.fn()}
			/>
		</MemoryRouter>,
	);
	expect(screen.getByRole("link", { name: "Review 3" })).toHaveAttribute(
		"href",
		expect.stringContaining(
			"/reports/review?dateFrom=2026-11-01&dateTo=2026-11-29&currency=GBP",
		),
	);
});

it("shows Spent, Funded and Left with a previous-period delta and coverage", () => {
	renderView();
	expect(screen.getByRole("heading", { name: "Spent" })).toBeInTheDocument();
	expect(screen.getByRole("heading", { name: "Funded" })).toBeInTheDocument();
	expect(screen.getByRole("heading", { name: "Left" })).toBeInTheDocument();
	expect(screen.getByText("£2,431.00")).toBeInTheDocument();
	expect(screen.getByText("£2,600.00")).toBeInTheDocument();
	expect(screen.getByText("£169.00")).toBeInTheDocument();
	expect(screen.getByText(/▲ 8\.0% vs previous period/)).toBeInTheDocument();
	expect(screen.getByText(/92% categorised/)).toBeInTheDocument();
	expect(screen.getByRole("button", { name: "Review" })).toBeDisabled();
});

function ViewHarness() {
	const [view, setView] = useState<SpendingView>("household");
	return (
		<ReportsView
			data={data}
			budgets={budgets}
			currencies={["GBP", "USD"]}
			value={scope}
			view={view}
			range="6M"
			onScopeChange={jest.fn()}
			onViewChange={setView}
			onRangeChange={jest.fn()}
		/>
	);
}

it("switches to My share and labels budget-only spend", () => {
	render(<ViewHarness />);
	fireEvent.click(screen.getByRole("button", { name: "My share" }));
	expect(screen.getByText("£1,200.00")).toBeInTheDocument();
	expect(
		screen.getByText(/£300\.00 budget-only spend is household only/),
	).toBeInTheDocument();
	expect(
		screen.getByText(/Household was ▲ 8\.0% vs previous period/),
	).toBeInTheDocument();
	expect(
		screen.queryByText(/^▲ 8\.0% vs previous period/),
	).not.toBeInTheDocument();
	expect(
		screen.getByText(/1 Nov 2026 – 29 Nov 2026 · GBP · so far/),
	).toBeInTheDocument();
});

it("emits scope changes for budget, period and currency", () => {
	const onChange = jest.fn();
	render(
		<ScopeBar
			budgets={budgets}
			currencies={["GBP", "USD"]}
			value={scope}
			onChange={onChange}
		/>,
	);
	fireEvent.change(screen.getByLabelText("Budget"), {
		target: { value: "house" },
	});
	expect(onChange).toHaveBeenCalledWith({ budgetId: "house" });

	fireEvent.change(screen.getByLabelText("Period"), {
		target: { value: "last_month" },
	});
	const periodChange = onChange.mock.calls.at(-1)?.[0];
	expect(periodChange.preset).toBe("last_month");
	expect(periodChange.dateFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/);
	expect(periodChange.dateTo).toMatch(/^\d{4}-\d{2}-\d{2}$/);

	fireEvent.change(screen.getByLabelText("Currency"), {
		target: { value: "USD" },
	});
	expect(onChange).toHaveBeenCalledWith({ currency: "USD" });

	fireEvent.change(screen.getByLabelText("Date from"), {
		target: { value: "2026-11-02" },
	});
	expect(onChange).toHaveBeenLastCalledWith({
		preset: "custom",
		dateFrom: "2026-11-02",
		dateTo: scope.dateTo,
	});
});

it("renders loading and error states for the connected page", () => {
	(useSpendingReport as jest.Mock).mockReturnValue({
		isLoading: true,
		isError: false,
	});
	const { unmount } = render(
		<MemoryRouter initialEntries={["/reports"]}>
			<Reports />
		</MemoryRouter>,
	);
	expect(screen.getByRole("status")).toHaveTextContent(
		"Loading spending report",
	);
	unmount();

	const refetch = jest.fn();
	(useSpendingReport as jest.Mock).mockReturnValue({
		isLoading: false,
		isError: true,
		error: new Error("Report failed"),
		refetch,
	});
	render(
		<MemoryRouter initialEntries={["/reports"]}>
			<Reports />
		</MemoryRouter>,
	);
	expect(screen.getByRole("alert")).toHaveTextContent("Report failed");
	fireEvent.click(screen.getByRole("button", { name: "Try again" }));
	expect(refetch).toHaveBeenCalled();
});

it("falls back from invalid scope params and keeps controls on the error state", () => {
	(useSpendingReport as jest.Mock).mockReturnValue({
		isLoading: false,
		isError: true,
		error: new Error("Bad scope"),
		refetch: jest.fn(),
	});
	render(
		<MemoryRouter
			initialEntries={["/reports?budget=gone&currency=XXX"]}
		>
			<Reports />
		</MemoryRouter>,
	);
	const input = (useSpendingReport as jest.Mock).mock.calls.at(-1)?.[0];
	expect(input.budgetId).toBeUndefined();
	expect(input.currency).toBe("GBP");
	expect(screen.getByLabelText("Budget")).toBeInTheDocument();
});

it("refetches with the selected budget and currency", () => {
	(useSpendingReport as jest.Mock).mockReturnValue({
		isLoading: false,
		isError: false,
		data,
	});
	render(
		<MemoryRouter initialEntries={["/reports"]}>
			<Reports />
		</MemoryRouter>,
	);

	fireEvent.change(screen.getByLabelText("Budget"), {
		target: { value: "house" },
	});
	expect(
		(useSpendingReport as jest.Mock).mock.calls.at(-1)?.[0].budgetId,
	).toBe("house");

	fireEvent.change(screen.getByLabelText("Currency"), {
		target: { value: "USD" },
	});
	expect(
		(useSpendingReport as jest.Mock).mock.calls.at(-1)?.[0].currency,
	).toBe("USD");
});

it("renders the report data from the connected page", () => {
	(useSpendingReport as jest.Mock).mockReturnValue({
		isLoading: false,
		isError: false,
		data,
	});
	render(
		<MemoryRouter initialEntries={["/reports"]}>
			<Reports />
		</MemoryRouter>,
	);
	expect(screen.getByText("£2,431.00")).toBeInTheDocument();
	expect(
		screen.getByText(/All budgets · .* · GBP · so far/),
	).toBeInTheDocument();
});
