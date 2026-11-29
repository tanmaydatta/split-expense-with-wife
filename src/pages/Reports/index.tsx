import { useState } from "react";
import { useSelector } from "react-redux";
import { useSearchParams } from "react-router-dom";
import type {
	GroupBudgetData,
	ReduxState,
	SpendingReportResponse,
} from "split-expense-shared-types";
import {
	Surface,
	UiButton,
	UiPageDescription,
	UiPageTitle,
} from "@/components/ui";
import { useSpendingReport } from "@/hooks/useSpendingReport";
import { Breakdown, type BreakdownMode } from "./Breakdown";
import { Headline } from "./Headline";
import { ScopeBar, type ReportScope } from "./ScopeBar";
import { Trends, type TrendRange } from "./Trends";
import { resolvePeriod, type SpendingView } from "./period";
import "./index.css";

type ReportUpdate = Partial<ReportScope> & {
	view?: SpendingView;
	range?: TrendRange;
};

function ReportsHeader() {
	return (
		<header>
			<UiPageTitle>Reports</UiPageTitle>
			<UiPageDescription>
				How much was spent, what funded it, and what is left. One currency at a
				time.
			</UiPageDescription>
		</header>
	);
}

function ReportsShell({
	budgets,
	currencies,
	value,
	onScopeChange,
	children,
}: {
	budgets: GroupBudgetData[];
	currencies: string[];
	value: ReportScope;
	onScopeChange: (next: ReportUpdate) => void;
	children: React.ReactNode;
}) {
	return (
		<main className="reports-page">
			<ReportsHeader />
			<ScopeBar
				budgets={budgets}
				currencies={currencies}
				value={value}
				onChange={onScopeChange}
			/>
			{children}
		</main>
	);
}

export function ReportsView(props: {
	data: SpendingReportResponse;
	budgets: GroupBudgetData[];
	currencies: string[];
	value: ReportScope;
	view: SpendingView;
	range: TrendRange;
	onScopeChange: (next: ReportUpdate) => void;
	onViewChange: (view: SpendingView) => void;
	onRangeChange: (range: TrendRange) => void;
}) {
	const [mode, setMode] = useState<BreakdownMode>("categories");
	return (
		<ReportsShell
			budgets={props.budgets}
			currencies={props.currencies}
			value={props.value}
			onScopeChange={props.onScopeChange}
		>
			<Headline
				data={props.data}
				view={props.view}
				onViewChange={props.onViewChange}
			/>
			<Breakdown
				data={props.data}
				mode={mode}
				onModeChange={setMode}
			/>
			<Trends
				currency={props.data.currency}
				budgetId={props.data.budgetId ?? undefined}
				dateTo={props.data.dateTo}
				range={props.range}
				onRangeChange={props.onRangeChange}
				view={props.view}
			/>
		</ReportsShell>
	);
}

export default function Reports() {
	const [params, setParams] = useSearchParams();
	const state = useSelector((redux: ReduxState) => redux.value);
	const budgets = (
		(state?.extra?.group?.budgets ?? []) as Array<
			GroupBudgetData & { deleted?: string | null }
		>
	).filter((budget) => !budget.deleted);
	const defaultCurrency =
		(state?.extra?.group?.metadata as { defaultCurrency?: string } | undefined)
			?.defaultCurrency ?? "GBP";
	const currencies = Array.from(
		new Set([defaultCurrency, ...(state?.extra?.currencies ?? [])]),
	);
	const period = resolvePeriod(params);
	const rawBudget = params.get("budget");
	const budgetId = budgets.some((budget) => budget.id === rawBudget)
		? (rawBudget as string)
		: "";
	const rawCurrency = params.get("currency");
	const currency = currencies.includes(rawCurrency ?? "")
		? (rawCurrency as string)
		: defaultCurrency;
	const view: SpendingView =
		params.get("view") === "mine" ? "mine" : "household";
	const rawRange = params.get("range");
	const range: TrendRange =
		rawRange === "1Y" || rawRange === "All" ? rawRange : "6M";
	const scope: ReportScope = { budgetId, ...period, currency };
	const update = (next: ReportUpdate) => {
		setParams((previous) => {
			const updated = new URLSearchParams(previous);
			const set = (key: string, value: string | undefined) => {
				if (value) updated.set(key, value);
				else updated.delete(key);
			};
			if (next.budgetId !== undefined) set("budget", next.budgetId);
			if (next.preset !== undefined) set("preset", next.preset);
			if (next.dateFrom !== undefined) set("dateFrom", next.dateFrom);
			if (next.dateTo !== undefined) set("dateTo", next.dateTo);
			if (next.currency !== undefined) set("currency", next.currency);
			if (next.view !== undefined)
				set("view", next.view === "mine" ? "mine" : "");
			if (next.range !== undefined) set("range", next.range);
			return updated;
		});
	};

	const query = useSpendingReport({
		dateFrom: period.dateFrom,
		dateTo: period.dateTo,
		currency,
		...(budgetId ? { budgetId } : {}),
	});

	if (query.isLoading) {
		return (
			<ReportsShell
				budgets={budgets}
				currencies={currencies}
				value={scope}
				onScopeChange={update}
			>
				<p role="status">Loading spending report…</p>
			</ReportsShell>
		);
	}

	if (query.isError) {
		return (
			<ReportsShell
				budgets={budgets}
				currencies={currencies}
				value={scope}
				onScopeChange={update}
			>
				<Surface>
					<p role="alert">
						{query.error instanceof Error
							? query.error.message
							: "Could not load the spending report"}
					</p>
					<UiButton type="button" onClick={() => query.refetch()}>
						Try again
					</UiButton>
				</Surface>
			</ReportsShell>
		);
	}

	if (!query.data) {
		return (
			<ReportsShell
				budgets={budgets}
				currencies={currencies}
				value={scope}
				onScopeChange={update}
			>
				<Surface>
					<p role="status">No spending report is available for this scope.</p>
				</Surface>
			</ReportsShell>
		);
	}

	return (
		<ReportsView
			data={query.data}
			budgets={budgets}
			currencies={currencies}
			value={scope}
			view={view}
			range={range}
			onScopeChange={update}
			onViewChange={(nextView) => update({ view: nextView })}
			onRangeChange={(nextRange) => update({ range: nextRange })}
		/>
	);
}
