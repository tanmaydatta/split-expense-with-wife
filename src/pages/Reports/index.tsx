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
import { Headline } from "./Headline";
import { ScopeBar, type ReportScope } from "./ScopeBar";
import {
	resolvePeriod,
	type SpendingView,
} from "./period";
import "./index.css";

type ReportUpdate = Partial<ReportScope> & { view?: SpendingView };

export function ReportsView({
	data,
	budgets,
	currencies,
	value,
	view,
	onScopeChange,
	onViewChange,
}: {
	data: SpendingReportResponse;
	budgets: GroupBudgetData[];
	currencies: string[];
	value: ReportScope;
	view: SpendingView;
	onScopeChange: (next: ReportUpdate) => void;
	onViewChange: (view: SpendingView) => void;
}) {
	return (
		<main className="reports-page">
			<header>
				<UiPageTitle>Reports</UiPageTitle>
				<UiPageDescription>
					How much was spent, what funded it, and what is left. One currency at a
					time.
				</UiPageDescription>
			</header>
			<ScopeBar
				budgets={budgets}
				currencies={currencies}
				value={value}
				onChange={onScopeChange}
			/>
			<Headline data={data} view={view} onViewChange={onViewChange} />
		</main>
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
	const currencies = state?.extra?.currencies?.length
		? state.extra.currencies
		: ["GBP"];
	const defaultCurrency =
		(state?.extra?.group?.metadata as { defaultCurrency?: string } | undefined)
			?.defaultCurrency ??
		currencies[0] ??
		"GBP";
	const period = resolvePeriod(params);
	const budgetId = params.get("budget") ?? "";
	const currency = params.get("currency") ?? defaultCurrency;
	const view: SpendingView =
		params.get("view") === "mine" ? "mine" : "household";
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
			<main className="reports-page">
				<header>
					<UiPageTitle>Reports</UiPageTitle>
					<UiPageDescription>
						How much was spent, what funded it, and what is left. One currency at
						a time.
					</UiPageDescription>
				</header>
				<p role="status">Loading spending report…</p>
			</main>
		);
	}

	if (query.isError) {
		return (
			<main className="reports-page">
				<header>
					<UiPageTitle>Reports</UiPageTitle>
					<UiPageDescription>
						How much was spent, what funded it, and what is left. One currency at
						a time.
					</UiPageDescription>
				</header>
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
			</main>
		);
	}

	if (!query.data) return null;

	return (
		<ReportsView
			data={query.data}
			budgets={budgets}
			currencies={currencies}
			value={scope}
			view={view}
			onScopeChange={update}
			onViewChange={(nextView) => update({ view: nextView })}
		/>
	);
}
