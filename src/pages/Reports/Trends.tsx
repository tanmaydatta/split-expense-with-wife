import { useMemo } from "react";
import {
	Bar,
	BarChart,
	CartesianGrid,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";
import type { SpendingReportResponse } from "split-expense-shared-types";
import { Surface, UiButton } from "@/components/ui";
import { useSpendingReport } from "@/hooks/useSpendingReport";
import { todayUtc, type SpendingView } from "./period";

export type TrendRange = "6M" | "1Y" | "All";
const rangeMonths: Record<TrendRange, number> = { "6M": 6, "1Y": 12, All: 12 };
const colors = [
	"#2459c5",
	"#1f8476",
	"#9b5caa",
	"#c67b1c",
	"#bf4a62",
	"#517c3d",
	"#6f6bc0",
	"#64748b",
];

const money = (amount: number, currency: string) =>
	new Intl.NumberFormat("en-GB", {
		style: "currency",
		currency,
		minimumFractionDigits: 2,
		maximumFractionDigits: 2,
	}).format(amount);

function startFor(dateTo: string, months: number): string {
	const end = new Date(`${dateTo}T00:00:00.000Z`);
	return new Date(
		Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - (months - 1), 1),
	)
		.toISOString()
		.slice(0, 10);
}

function monthLabel(key: string): string {
	const [year, month] = key.split("-").map(Number);
	return new Intl.DateTimeFormat("en-GB", {
		month: "short",
		year: "2-digit",
		timeZone: "UTC",
	}).format(new Date(Date.UTC(year, month - 1, 1)));
}

export function isCompleteMonth(
	month: string,
	dateTo: string,
	now = new Date(),
): boolean {
	const [year, monthNumber] = month.split("-").map(Number);
	const end = new Date(Date.UTC(year, monthNumber, 0))
		.toISOString()
		.slice(0, 10);
	const cutoff = dateTo < todayUtc(now) ? dateTo : todayUtc(now);
	return end <= cutoff;
}

function categoryName(data: SpendingReportResponse, key: string): string {
	if (key === "uncategorised") return "Uncategorised";
	return (
		data.categories.find((category) => category.id === key)?.name ??
		"Other categories"
	);
}

export function trendCallout(
	data: SpendingReportResponse,
	dateTo: string,
	now = new Date(),
): string | null {
	const complete = data.months.filter((month) =>
		isCompleteMonth(month.month, dateTo, now),
	);
	if (complete.length < 4) return null;
	const latest = complete[complete.length - 1];
	const prior = complete.slice(-4, -1);
	const keys = new Set<string>();
	for (const month of [latest, ...prior])
		for (const key of Object.keys(month.byCategory)) keys.add(key);
	let best: { key: string; diff: number; average: number } | null = null;
	for (const key of Array.from(keys)) {
		const average =
			prior.reduce((total, month) => total + (month.byCategory[key] ?? 0), 0) /
			prior.length;
		const diff = (latest.byCategory[key] ?? 0) - average;
		if (!best || Math.abs(diff) > Math.abs(best.diff))
			best = { key, diff, average };
	}
	if (!best) return null;
	const name = categoryName(data, best.key);
	const month = monthLabel(latest.month);
	if (Math.abs(best.diff) < 1) return `${name} is steady vs the 3-month average.`;
	const percent =
		best.average > 0 ? Math.round((best.diff / best.average) * 100) : null;
	return `${name} is ${best.diff > 0 ? "up" : "down"} ${money(Math.abs(best.diff), data.currency)}${percent === null ? "" : ` (${Math.abs(percent)}%)`} in ${month} vs the 3-month average.`;
}

// eslint-disable-next-line max-lines-per-function -- The band keeps its range controls, chart, legend, accessible totals and callout in one query boundary.
export function Trends({
	currency,
	budgetId,
	dateTo,
	range,
	onRangeChange,
	view = "household",
}: {
	currency: string;
	budgetId?: string;
	dateTo: string;
	range: TrendRange;
	onRangeChange: (range: TrendRange) => void;
	view?: SpendingView;
}) {
	const query = useSpendingReport({
		dateFrom: startFor(dateTo, rangeMonths[range]),
		dateTo,
		currency,
		...(budgetId ? { budgetId } : {}),
	});
	const data = query.data;
	const currentMonth = todayUtc().slice(0, 7);
	const lastMonth = data?.months[data.months.length - 1];
	const latestIncomplete = lastMonth
		? !isCompleteMonth(lastMonth.month, dateTo)
		: false;
	const incomplete = (month: string) => !isCompleteMonth(month, dateTo);
	const totals = useMemo(() => {
		const values = new Map<string, number>();
		for (const month of data?.months ?? [])
			for (const [key, value] of Object.entries(month.byCategory))
				values.set(key, (values.get(key) ?? 0) + value);
		return Array.from(values.entries()).sort((a, b) => b[1] - a[1]);
	}, [data]);
	const topKeys = totals.slice(0, 5).map(([key]) => key);
	const series = [
		...topKeys.map((key, index) => ({
			key: `c${index}`,
			name: data ? categoryName(data, key) : key,
			color: colors[index],
		})),
		...(totals.length > topKeys.length
			? [{ key: "other", name: "Other categories", color: colors[7] }]
			: []),
	];
	const chartData = (data?.months ?? []).map((month) => ({
		month: incomplete(month.month)
			? `${monthLabel(month.month)}*`
			: monthLabel(month.month),
		...Object.fromEntries(
			topKeys.map((key, index) => [`c${index}`, month.byCategory[key] ?? 0]),
		),
		other: Object.entries(month.byCategory).reduce(
			(total, [key, value]) => total + (topKeys.includes(key) ? 0 : value),
			0,
		),
	}));
	const empty = !data || data.months.length === 0;
	const callout = data ? trendCallout(data, dateTo) : null;
	const tooLarge =
		(query.error as { statusCode?: number } | null)?.statusCode === 422;

	return (
		<Surface className="reports-trends">
			<div className="reports-trends-head">
				<h2>Trends</h2>
				<div className="reports-view-toggle" role="group" aria-label="Trend range">
					{(Object.keys(rangeMonths) as TrendRange[]).map((option) => (
						<UiButton
							key={option}
							type="button"
							$tone={range === option ? "primary" : "neutral"}
							aria-pressed={range === option}
							title={option === "All" ? "Up to 12 months" : undefined}
							onClick={() => onRangeChange(option)}
						>
							{option}
						</UiButton>
					))}
				</div>
			</div>
			{view === "mine" && (
				<p className="reports-help">
					Household spend — monthly my-share is not available yet.
				</p>
			)}
			{query.isLoading ? (
				<p role="status">Loading monthly trend…</p>
			) : query.isError ? (
				<>
					<p role="alert">
						{query.error instanceof Error
							? query.error.message
							: "Could not load the monthly trend"}
					</p>
					{tooLarge ? (
						<p className="reports-help">
							This range is too large. Choose 6M and try again.
						</p>
					) : (
						<UiButton type="button" onClick={() => query.refetch()}>
							Try again
						</UiButton>
					)}
				</>
			) : empty ? (
				<p className="reports-help">No monthly spend yet.</p>
			) : (
				<>
					<div
						className="reports-trends-chart"
						role="img"
						aria-label={`Monthly spending by category in ${currency}`}
					>
						<ResponsiveContainer width="100%" height={280}>
							<BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 8 }}>
								<CartesianGrid strokeDasharray="3 3" vertical={false} />
								<XAxis
									dataKey="month"
									tick={{ fontSize: 12 }}
									interval="preserveStartEnd"
								/>
								<YAxis width={64} tick={{ fontSize: 12 }} />
								<Tooltip
									formatter={(value: number) => money(value, currency)}
								/>
								{series.map((item) => (
									<Bar
										key={item.key}
										dataKey={item.key}
										name={item.name}
										stackId="spending"
										fill={item.color}
										isAnimationActive={false}
									/>
								))}
							</BarChart>
						</ResponsiveContainer>
					</div>
					<ul className="reports-trends-legend">
						{series.map((item) => (
							<li key={item.key}>
								<span
									className="reports-trends-swatch"
									style={{ background: item.color }}
									aria-hidden="true"
								/>
								{item.name}
							</li>
						))}
					</ul>
					<details className="reports-trends-months">
						<summary>Monthly totals</summary>
						<ul>
							{(data?.months ?? []).map((month) => (
								<li key={month.month}>
									{monthLabel(month.month)} · {money(month.spend, currency)}
								</li>
							))}
						</ul>
					</details>
					{latestIncomplete && (
						<p className="reports-help">
							{lastMonth?.month === currentMonth
								? "Current month is so far."
								: "Latest month is incomplete."}
						</p>
					)}
					{range === "All" && (
						<p className="reports-help">
							Showing up to 12 months — report limit.
						</p>
					)}
					{callout && <p className="reports-trends-callout">{callout}</p>}
					<p className="reports-help">
						{series.length > 0
							? `Top categories: ${series.map((item) => item.name).join(", ")}.`
							: "No categories to chart."}
					</p>
				</>
			)}
		</Surface>
	);
}
