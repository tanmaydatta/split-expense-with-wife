import type { SpendingReportResponse } from "split-expense-shared-types";
import { Surface, UiButton } from "@/components/ui";
import type { SpendingView } from "./period";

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
}: Pick<SpendingReportResponse["totals"], "changePct" | "previousSpend"> & {
	currency: string;
}) {
	if (previousSpend === null || changePct === null)
		return <p className="reports-delta reports-delta-muted">No previous period to compare</p>;
	const up = changePct >= 0;
	return (
		<p className={`reports-delta ${up ? "reports-delta-up" : "reports-delta-down"}`}>
			{up ? "▲" : "▼"} {Math.abs(changePct).toFixed(1)}% vs previous period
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
			<div className="reports-totals" aria-label="Spending totals">
				<Surface>
					<h2>Spent</h2>
					<strong>{money(spent, currency)}</strong>
					<Delta
						changePct={totals.changePct}
						previousSpend={totals.previousSpend}
						currency={currency}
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
				<p>
					{coverage.count === 0
						? "No spend in this period"
						: `${percent}% categorised · ${money(coverage.uncategorised, currency)} uncategorised`}
				</p>
				<UiButton
					type="button"
					disabled
					title="Review arrives in a later change"
				>
					Review
				</UiButton>
			</Surface>
		</>
	);
}
