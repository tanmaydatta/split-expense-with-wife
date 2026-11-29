import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import type { SpendingReportResponse } from "split-expense-shared-types";
import { useSpendingReport } from "@/hooks/useSpendingReport";
import { Trends, isCompleteMonth, trendCallout, type TrendRange } from "./Trends";
import { todayUtc } from "./period";

jest.mock("@/hooks/useSpendingReport", () => ({
	useSpendingReport: jest.fn(),
}));
const mockBars: Array<Record<string, unknown>> = [];
const mockCharts: Array<Record<string, unknown>> = [];
jest.mock("recharts", () => ({
	ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
		<div>{children}</div>
	),
	BarChart: (props: Record<string, unknown>) => {
		mockCharts.push(props);
		return <div>{props.children as React.ReactNode}</div>;
	},
	Bar: (props: Record<string, unknown>) => {
		mockBars.push(props);
		return null;
	},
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

beforeEach(() => {
	mockBars.length = 0;
	mockCharts.length = 0;
});

it("charts a longer range, marks the current month and explains the biggest change", () => {
	(useSpendingReport as jest.Mock).mockReturnValue({
		isLoading: false,
		isError: false,
		data,
	});
	render(
		<Trends
			currency="GBP"
			dateTo="2026-06-30"
			range="6M"
			onRangeChange={jest.fn()}
		/>,
	);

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
	expect(mockBars.map((bar) => bar.dataKey)).toEqual(["c0", "c1"]);
	expect(mockBars.every((bar) => bar.stackId === "spending")).toBe(true);
	expect((mockCharts.at(-1)?.data as unknown[]).length).toBe(4);
});

it("requests a longer history when the range changes", () => {
	(useSpendingReport as jest.Mock).mockReturnValue({
		isLoading: false,
		isError: false,
		data,
	});
	function Harness() {
		const [range, setRange] = useState<TrendRange>("6M");
		return (
			<Trends
				currency="GBP"
				dateTo="2026-06-30"
				range={range}
				onRangeChange={setRange}
			/>
		);
	}
	render(<Harness />);
	fireEvent.click(screen.getByRole("button", { name: "1Y" }));
	expect(useSpendingReport).toHaveBeenLastCalledWith(
		expect.objectContaining({ dateFrom: "2025-07-01", dateTo: "2026-06-30" }),
	);
	expect(screen.queryByText(/Showing up to 12 months/)).not.toBeInTheDocument();
	fireEvent.click(screen.getByRole("button", { name: "All" }));
	expect(screen.getByText(/Showing up to 12 months/)).toBeInTheDocument();
});

const fixedNow = new Date("2026-06-30T12:00:00.000Z");

it("excludes a custom partial month from the callout", () => {
	const partial: SpendingReportResponse = {
		...data,
		months: [
			...data.months.slice(0, 4),
			{ month: "2026-11", spend: 150, byCategory: { eating_out: 150 } },
		],
	};
	expect(isCompleteMonth("2026-11", "2026-11-15", fixedNow)).toBe(false);
	const callout = trendCallout(partial, "2026-11-15", fixedNow);
	expect(callout).toContain("in Jun 26");
	expect(callout).not.toContain("Nov 26");
});

it("handles down, steady and insufficient history", () => {
	const down: SpendingReportResponse = {
		...data,
		months: data.months.map((month, index) => ({
			...month,
			byCategory: { eating_out: [180, 140, 120, 100][index] ?? 0, groceries: 50 },
		})),
	};
	expect(trendCallout(down, "2026-06-30", fixedNow)).toContain("down");
	const steady: SpendingReportResponse = {
		...data,
		months: data.months.map((month) => ({
			...month,
			byCategory: { eating_out: 100, groceries: 50 },
		})),
	};
	expect(trendCallout(steady, "2026-06-30", fixedNow)).toContain("steady");
	expect(
		trendCallout({ ...data, months: data.months.slice(-3) }, "2026-06-30", fixedNow),
	).toBeNull();
});

it("adds an Other categories series beyond the top five", () => {
	const extra = ["c3", "c4", "c5", "c6"].map((id) => ({
		id,
		name: id,
		spend: 40,
		share: 4,
		previousSpend: null,
		count: 1,
		excluded: false,
	}));
	(useSpendingReport as jest.Mock).mockReturnValue({
		isLoading: false,
		isError: false,
		data: {
			...data,
			categories: [...data.categories, ...extra],
			months: data.months.map((month) => ({
				...month,
				byCategory: { ...month.byCategory, c3: 10, c4: 10, c5: 10, c6: 10 },
			})),
		},
	});
	render(
		<Trends
			currency="GBP"
			dateTo="2026-06-30"
			range="6M"
			onRangeChange={jest.fn()}
		/>,
	);
	expect(mockBars.map((bar) => bar.dataKey)).toEqual([
		"c0",
		"c1",
		"c2",
		"c3",
		"c4",
		"other",
	]);
	expect(screen.getByText("Other categories")).toBeInTheDocument();
});

it("marks a so-far period", () => {
	const today = todayUtc();
	(useSpendingReport as jest.Mock).mockReturnValue({
		isLoading: false,
		isError: false,
		data: {
			...data,
			dateTo: today,
			months: [
				...data.months.slice(0, 3),
				{
					month: today.slice(0, 7),
					spend: 100,
					byCategory: { eating_out: 100 },
				},
			],
		},
	});
	render(
		<Trends
			currency="GBP"
			dateTo={today}
			range="6M"
			onRangeChange={jest.fn()}
		/>,
	);
	expect(screen.getByText("Current month is so far.")).toBeInTheDocument();
});

it("renders loading and error states", () => {
	(useSpendingReport as jest.Mock).mockReturnValue({ isLoading: true });
	const { unmount } = render(
		<Trends
			currency="GBP"
			dateTo="2026-06-30"
			range="6M"
			onRangeChange={jest.fn()}
		/>,
	);
	expect(screen.getByRole("status")).toHaveTextContent("Loading monthly trend");
	unmount();

	const refetch = jest.fn();
	(useSpendingReport as jest.Mock).mockReturnValue({
		isLoading: false,
		isError: true,
		error: new Error("Trend failed"),
		refetch,
	});
	render(
		<Trends
			currency="GBP"
			dateTo="2026-06-30"
			range="6M"
			onRangeChange={jest.fn()}
		/>,
	);
	expect(screen.getByRole("alert")).toHaveTextContent("Trend failed");
	fireEvent.click(screen.getByRole("button", { name: "Try again" }));
	expect(refetch).toHaveBeenCalled();
});
