import type { SpendingReportResponse } from "split-expense-shared-types";
import { Link } from "react-router-dom";
import { Surface, UiButton } from "@/components/ui";
import type { SpendingView } from "./period";
import { isSoFar } from "./period";

const money = (amount: number, currency: string) =>
	new Intl.NumberFormat("en-GB", {
		style: "currency",
		currency,
		minimumFractionDigits: 2,
		maximumFractionDigits: 2,
	}).format(amount);

function Delta({
	changePct,
	previousSpend,
	currency,
	view,
	dateTo,
}: Pick<SpendingReportResponse["totals"], "changePct" | "previousSpend"> & {
	currency: string;
	view: SpendingView;
	dateTo: string;
}) {
	if (previousSpend === null || changePct === null)
		return (
			<p className="reports-delta reports-delta-muted">
				{view === "mine"
					? "Household comparison unavailable"
					: "No previous period to compare"}
			</p>
		);
	if (Math.abs(changePct) < 0.005)
		return <p className="reports-delta reports-delta-muted">No change vs previous period</p>;
	const up = changePct > 0;
	const comparison = `vs previous period${isSoFar(dateTo) ? " to date" : ""}`;
	if (view === "mine")
		return (
			<p className="reports-delta reports-delta-muted">
				Household was {up ? "▲" : "▼"} {Math.abs(changePct).toFixed(1)}%{" "}
				{comparison} ({money(previousSpend, currency)} then)
			</p>
		);
	return (
		<p className={`reports-delta ${up ? "reports-delta-up" : "reports-delta-down"}`}>
			{up ? "▲" : "▼"} {Math.abs(changePct).toFixed(1)}% {comparison}
			<span> ({money(previousSpend, currency)} then)</span>
		</p>
	);
}

export function Headline({
	data,
	view,
	onViewChange,
}: {
	data: SpendingReportResponse;
	view: SpendingView;
	onViewChange: (view: SpendingView) => void;
}) {
	const { totals, coverage, currency } = data;
	const spent = view === "mine" ? totals.myShare : totals.spend;
	const toReview = coverage.toReview ?? 0;
	const percent =
		totals.spend > 0
			? Math.round((coverage.categorised / totals.spend) * 100)
			: 0;
	return (
		<>
			<div className="reports-view-toggle" role="group" aria-label="Whose spending">
				<UiButton
					type="button"
					$tone={view === "household" ? "primary" : "neutral"}
					aria-pressed={view === "household"}
					onClick={() => onViewChange("household")}
				>
					Household
				</UiButton>
				<UiButton
					type="button"
					$tone={view === "mine" ? "primary" : "neutral"}
					aria-pressed={view === "mine"}
					onClick={() => onViewChange("mine")}
				>
					My share
				</UiButton>
			</div>
			<div className="reports-totals" role="group" aria-label="Spending totals">
				<Surface>
					<h2>Spent</h2>
					<strong>{money(spent, currency)}</strong>
					<Delta
						changePct={totals.changePct}
						previousSpend={totals.previousSpend}
						currency={currency}
						view={view}
						dateTo={data.dateTo}
					/>
					{view === "mine" && totals.householdOnlySpend > 0 && (
						<p className="reports-help">
							{money(totals.householdOnlySpend, currency)} budget-only spend is
							household only
						</p>
					)}
				</Surface>
				<Surface>
					<h2>Funded</h2>
					<strong>{money(totals.funded, currency)}</strong>
					<p className="reports-help">Money moved into budgets, not income</p>
				</Surface>
				<Surface>
					<h2>Left</h2>
					<strong>{money(totals.left, currency)}</strong>
					<p className="reports-help">Funded minus spent for this period</p>
				</Surface>
			</div>
			<Surface className="reports-coverage">
				<div className="reports-coverage-copy">
					<p>
						{coverage.count === 0
							? "No spend in this period"
							: `${percent}% categorised · ${money(coverage.uncategorised, currency)} uncategorised`}
					</p>
					<span id="reports-review-help" className="reports-help">
						{toReview > 0
							? `${toReview} ${toReview === 1 ? "entry needs" : "entries need"} review.`
							: "No categories need review."}
					</span>
				</div>
				{toReview > 0 ? (
					<Link
						className="reports-review-link"
						to={`/reports/review?${new URLSearchParams({
							dateFrom: data.dateFrom,
							dateTo: data.dateTo,
							currency: data.currency,
							...(data.budgetId ? { budget: data.budgetId } : {}),
						}).toString()}`}
					>
						Review {toReview}
					</Link>
				) : (
					<UiButton
						type="button"
						disabled
						aria-describedby="reports-review-help"
					>
						Review
					</UiButton>
				)}
			</Surface>
		</>
	);
}
