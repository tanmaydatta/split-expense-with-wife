import { Calendar } from "@/components/Icons";
import { getCurrencySymbol } from "@/utils/currency";
import { dateToFullStr } from "@/utils/date";
import { Link } from "react-router-dom";
import type { BudgetEntry } from "split-expense-shared-types";

interface LinkedBudgetEntriesProps {
	entries: BudgetEntry[];
	/** TransactionCard shows a calendar icon beside the date; the details view does not. */
	withDateIcon?: boolean;
}

/** Renders one row per budget entry a split expense was paid from. */
export function LinkedBudgetEntries({
	entries,
	withDateIcon = false,
}: LinkedBudgetEntriesProps) {
	if (entries.length === 0) return null;

	return (
		<section
			className="linked-sibling"
			data-test-id="transaction-card-linked-budget"
		>
			<h4>
				{entries.length === 1
					? "Linked budget entry"
					: "Linked budget entries"}
			</h4>
			{entries.map((entry) => (
				<div
					key={entry.id}
					className="linked-budget-entry"
					data-test-id="linked-budget-entry"
				>
					<p className="linked-sibling-date">
						{withDateIcon && <Calendar />}
						{withDateIcon ? (
							<span>{dateToFullStr(new Date(entry.addedTime))}</span>
						) : (
							dateToFullStr(new Date(entry.addedTime))
						)}
					</p>
					<p>
						<strong>{entry.name}</strong>: {entry.description}
					</p>
					<p
						className={`linked-budget-amount ${entry.amount >= 0 ? "positive" : "negative"}`}
					>
						Amount: {entry.amount >= 0 ? "+" : "-"}
						{getCurrencySymbol(entry.currency)}
						{Math.abs(entry.amount).toFixed(2)}
					</p>
					{/* id-specific hook so a test can address one row without counting */}
					<div
						className="linked-budget-entry-actions"
						data-test-id={`linked-budget-entry-${entry.id}`}
					>
						<Link
							to={`/budget-entry/${entry.id}`}
							data-test-id="view-linked-budget-entry"
						>
							View budget entry →
						</Link>
					</div>
				</div>
			))}
		</section>
	);
}
