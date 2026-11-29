import { fireEvent, render, screen } from "@testing-library/react";
import type { SpendingReportResponse } from "split-expense-shared-types";
import { useSpendingReport } from "@/hooks/useSpendingReport";
import { Trends } from "./Trends";
import { todayUtc } from "./period";

jest.mock("@/hooks/useSpendingReport", () => ({
	useSpendingReport: jest.fn(),
}));
jest.mock("recharts", () => ({
	ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
		<div>{children}</div>
	),
	BarChart: () => <div />,
	Bar: () => <div />,
	CartesianGrid: () => <div />,
	XAxis: () => <div />,
	YAxis: () => <div />,
	Tooltip: () => <div />,
}));

const data: SpendingReportResponse = {
	dateFrom: "2026-01-01",
	dateTo: "2026-06-30",
	currency: "GBP",
	budgetId: null,
	totals: {
		spend: 1000,
		funded: 1200,
		left: 200,
		myShare: 500,
		householdOnlySpend: 0,
		previousSpend: 900,
		changePct: 11.11,
	},
	coverage: { categorised: 1000, uncategorised: 0, count: 4 },
	categories: [
		{
			id: "eating_out",
			name: "Eating out",
			spend: 540,
			share: 54,
			previousSpend: 400,
			count: 4,
			excluded: false,
		},
		{
			id: "groceries",
			name: "Groceries",
			spend: 200,
			share: 20,
			previousSpend: 200,
			count: 4,
			excluded: false,
		},
	],
	merchants: [],
	months: [
		{ month: "2026-03", spend: 150, byCategory: { eating_out: 100, groceries: 50 } },
		{ month: "2026-04", spend: 170, byCategory: { eating_out: 120, groceries: 50 } },
		{ month: "2026-05", spend: 190, byCategory: { eating_out: 140, groceries: 50 } },
		{ month: "2026-06", spend: 230, byCategory: { eating_out: 180, groceries: 50 } },
	],
	excluded: { spend: 0, count: 0 },
};

it("charts a longer range, marks the current month and explains the biggest change", () => {
	(useSpendingReport as jest.Mock).mockReturnValue({
		isLoading: false,
		isError: false,
		data,
	});
	render(<Trends currency="GBP" dateTo="2026-06-30" />);

	expect(screen.getByRole("img", { name: /Monthly spending by category/ })).toBeInTheDocument();
	expect(
		screen.getByText(
			"Eating out is up £60.00 (50%) in Jun 26 vs the 3-month average.",
		),
	).toBeInTheDocument();
	expect(
		screen.getByText("Top categories: Eating out, Groceries."),
	).toBeInTheDocument();
	expect(screen.getByText("6M")).toHaveAttribute("aria-pressed", "true");
});

it("requests a longer history when the range changes", () => {
	(useSpendingReport as jest.Mock).mockReturnValue({
		isLoading: false,
		isError: false,
		data,
	});
	render(<Trends currency="GBP" dateTo="2026-06-30" />);
	fireEvent.click(screen.getByRole("button", { name: "1Y" }));
	expect(useSpendingReport).toHaveBeenLastCalledWith(
		expect.objectContaining({ dateFrom: "2025-07-01", dateTo: "2026-06-30" }),
	);
});

it("marks a so-far period", () => {
	const today = todayUtc();
	(useSpendingReport as jest.Mock).mockReturnValue({
		isLoading: false,
		isError: false,
		data: { ...data, dateTo: today },
	});
	render(<Trends currency="GBP" dateTo={today} />);
	expect(screen.getByText("Current month is so far.")).toBeInTheDocument();
});

it("renders loading and error states", () => {
	(useSpendingReport as jest.Mock).mockReturnValue({ isLoading: true });
	const { unmount } = render(<Trends currency="GBP" dateTo="2026-06-30" />);
	expect(screen.getByRole("status")).toHaveTextContent("Loading monthly trend");
	unmount();

	const refetch = jest.fn();
	(useSpendingReport as jest.Mock).mockReturnValue({
		isLoading: false,
		isError: true,
		error: new Error("Trend failed"),
		refetch,
	});
	render(<Trends currency="GBP" dateTo="2026-06-30" />);
	expect(screen.getByRole("alert")).toHaveTextContent("Trend failed");
	fireEvent.click(screen.getByRole("button", { name: "Try again" }));
	expect(refetch).toHaveBeenCalled();
});
