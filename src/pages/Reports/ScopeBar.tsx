import type { GroupBudgetData } from "split-expense-shared-types";
import { FieldLabel, Surface } from "@/components/ui";
import {
	formatPeriod,
	isSoFar,
	periodOptions,
	periodRange,
	type PeriodPreset,
} from "./period";

export interface ReportScope {
	budgetId: string;
	preset: PeriodPreset;
	dateFrom: string;
	dateTo: string;
	currency: string;
}

export function ScopeBar({
	budgets,
	currencies,
	value,
	onChange,
}: {
	budgets: GroupBudgetData[];
	currencies: string[];
	value: ReportScope;
	onChange: (next: Partial<ReportScope>) => void;
}) {
	const budgetLabel =
		budgets.find((budget) => budget.id === value.budgetId)?.budgetName ??
		"All budgets";
	return (
		<Surface className="reports-scope">
			<div className="reports-scope-controls">
				<FieldLabel>
					Budget
					<select
						aria-label="Budget"
						value={value.budgetId}
						onChange={(event) => onChange({ budgetId: event.target.value })}
					>
						<option value="">All budgets</option>
						{budgets.map((budget) => (
							<option key={budget.id} value={budget.id}>
								{budget.budgetName}
							</option>
						))}
					</select>
				</FieldLabel>
				<FieldLabel>
					Period
					<select
						aria-label="Period"
						value={value.preset}
						onChange={(event) => {
							const preset = event.target.value as PeriodPreset;
							onChange(
								preset === "custom"
									? {
											preset,
											dateFrom: value.dateFrom,
											dateTo: value.dateTo,
										}
									: { preset, ...periodRange(preset) },
							);
						}}
					>
						{periodOptions.map(([preset, label]) => (
							<option key={preset} value={preset}>
								{label}
							</option>
						))}
					</select>
				</FieldLabel>
				<FieldLabel>
					From (UTC)
					<input
						type="date"
						aria-label="Date from"
						value={value.dateFrom}
						onChange={(event) =>
							onChange({
								preset: "custom",
								dateFrom: event.target.value,
								dateTo:
									event.target.value > value.dateTo
										? event.target.value
										: value.dateTo,
							})
						}
					/>
				</FieldLabel>
				<FieldLabel>
					To (UTC)
					<input
						type="date"
						aria-label="Date to"
						value={value.dateTo}
						onChange={(event) =>
							onChange({
								preset: "custom",
								dateTo: event.target.value,
								dateFrom:
									event.target.value < value.dateFrom
										? event.target.value
										: value.dateFrom,
							})
						}
					/>
				</FieldLabel>
				<FieldLabel>
					Currency
					<select
						aria-label="Currency"
						value={value.currency}
						onChange={(event) => onChange({ currency: event.target.value })}
					>
						{currencies.map((currency) => (
							<option key={currency} value={currency}>
								{currency}
							</option>
						))}
					</select>
				</FieldLabel>
			</div>
			<p className="reports-scope-line">
				{budgetLabel} · {formatPeriod(value.dateFrom, value.dateTo)} ·{" "}
				{value.currency}
				{isSoFar(value.dateTo) ? " · so far" : ""}
			</p>
		</Surface>
	);
}
