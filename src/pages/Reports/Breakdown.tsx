import { Link } from "react-router-dom";
import type {
	SpendingCategoryRow,
	SpendingReportResponse,
} from "split-expense-shared-types";
import { Surface, UiButton } from "@/components/ui";

export type BreakdownMode = "categories" | "merchants";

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

function ledgerUrl(
	data: SpendingReportResponse,
	options: { categoryId?: string | null; merchant?: string } = {},
) {
	const params = new URLSearchParams({
		dateFrom: data.dateFrom,
		dateTo: data.dateTo,
		currency: data.currency,
	});
	if (data.budgetId) params.set("budget", data.budgetId);
	if (options.categoryId === null) params.set("categoryId", "uncategorised");
	else if (options.categoryId) params.set("categoryId", options.categoryId);
	if (options.merchant) params.set("q", options.merchant);
	params.set("spendingOnly", "1");
	return `/transactions?${params.toString()}`;
}

function delta(
	current: number,
	previousSpend: number | null,
	currency: string,
) {
	if (previousSpend === null) return { text: "no prior data", tone: "muted" };
	const diff = current - previousSpend;
	if (Math.abs(diff) < 0.005) return { text: "no change vs previous", tone: "muted" };
	return {
		text: `${diff > 0 ? "+" : "−"}${money(Math.abs(diff), currency)} vs previous`,
		tone: diff > 0 ? "up" : "down",
	};
}

function CategoryRow({
	category,
	data,
	color,
}: {
	category: SpendingCategoryRow;
	data: SpendingReportResponse;
	color: string;
}) {
	const change = delta(category.spend, category.previousSpend, data.currency);
	return (
		<li className="reports-breakdown-row">
			<div className="reports-breakdown-main">
				<Link to={ledgerUrl(data, { categoryId: category.id })}>
					{category.name}
				</Link>
				<strong>{money(category.spend, data.currency)}</strong>
				<span>{category.share.toFixed(1)}%</span>
			</div>
			<div className="reports-bar" aria-hidden="true">
				<div
					style={{
						width: `${Math.min(Math.max(category.share, 0), 100)}%`,
						background: color,
					}}
				/>
			</div>
			<small>
				{category.count} {category.count === 1 ? "entry" : "entries"}
				{" · "}
				<span className={`reports-delta-${change.tone}`}>{change.text}</span>
			</small>
		</li>
	);
}

export function Breakdown({
	data,
	mode,
	onModeChange,
}: {
	data: SpendingReportResponse;
	mode: BreakdownMode;
	onModeChange: (mode: BreakdownMode) => void;
}) {
	const included = data.categories.filter((category) => !category.excluded);
	const excluded = data.categories.filter((category) => category.excluded);
	const total = data.totals.spend;
	const categoryRows =
		total > 0 && !included.some((category) => category.id === null)
			? [
					...included,
					{
						id: null,
						name: "Uncategorised",
						spend: 0,
						share: 0,
						previousSpend: null,
						count: 0,
						excluded: false,
					},
				]
			: included;
	const merchantShare = (spend: number) =>
		total > 0 ? (spend / total) * 100 : 0;
	return (
		<Surface className="reports-breakdown">
			<div className="reports-breakdown-head">
				<h2>On what</h2>
				<div role="group" aria-label="Breakdown view" className="reports-view-toggle">
					<UiButton
						type="button"
						$tone={mode === "categories" ? "primary" : "neutral"}
						aria-pressed={mode === "categories"}
						onClick={() => onModeChange("categories")}
					>
						Categories
					</UiButton>
					<UiButton
						type="button"
						$tone={mode === "merchants" ? "primary" : "neutral"}
						aria-pressed={mode === "merchants"}
						onClick={() => onModeChange("merchants")}
					>
						Merchants
					</UiButton>
				</div>
			</div>
			{mode === "categories" ? (
				included.length === 0 && excluded.length === 0 ? (
					<p className="reports-help">No spend in this period.</p>
				) : (
					<ul className="reports-breakdown-list">
						{categoryRows.map((category, index) => (
							<CategoryRow
								key={category.id ?? "uncategorised"}
								category={category}
								data={data}
								color={colors[index] ?? colors[colors.length - 1]}
							/>
						))}
					</ul>
				)
			) : data.merchants.length === 0 ? (
				<p className="reports-help">No spend in this period.</p>
			) : (
				<ul className="reports-breakdown-list">
					{data.merchants.map((merchant, index) => (
						<li className="reports-breakdown-row" key={merchant.name}>
							<div className="reports-breakdown-main">
								<Link to={ledgerUrl(data, { merchant: merchant.name })}>
									{merchant.name}
								</Link>
								<strong>{money(merchant.spend, data.currency)}</strong>
								<span>{merchantShare(merchant.spend).toFixed(1)}%</span>
							</div>
							<div className="reports-bar" aria-hidden="true">
								<div
									style={{
										width: `${Math.min(merchantShare(merchant.spend), 100)}%`,
										background: colors[index] ?? colors[colors.length - 1],
									}}
								/>
							</div>
							<small>
								{merchant.count} {merchant.count === 1 ? "entry" : "entries"}
							</small>
						</li>
					))}
				</ul>
			)}
			{mode === "categories" && excluded.length > 0 && (
				<section className="reports-excluded">
					<h3>Excluded from this breakdown</h3>
					<p className="reports-help">
						Still included in Spent: {money(data.excluded.spend, data.currency)}{" "}
						across {data.excluded.count}{" "}
						{data.excluded.count === 1 ? "entry" : "entries"}.
					</p>
					<ul className="reports-breakdown-list">
						{excluded.map((category) => (
							<CategoryRow
								key={category.id ?? "uncategorised-excluded"}
								category={category}
								data={data}
								color={colors[colors.length - 1]}
							/>
						))}
					</ul>
				</section>
			)}
			{mode === "merchants" && excluded.length > 0 && (
				<p className="reports-help">
					Merchant totals include spend from excluded categories. Switch to
					Categories to separate them.
				</p>
			)}
		</Surface>
	);
}
