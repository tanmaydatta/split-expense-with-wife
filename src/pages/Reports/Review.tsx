import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useSelector } from "react-redux";
import { useQueryClient } from "@tanstack/react-query";
import type {
	GroupCategory,
	ReduxState,
	SpendingReviewResponse,
	SpendingReviewRow,
} from "split-expense-shared-types";
import {
	Surface,
	UiButton,
	UiPageDescription,
	UiPageTitle,
} from "@/components/ui";
import { useCategories } from "@/hooks/useCategories";
import { useSpendingReview } from "@/hooks/useSpendingReview";
import api from "@/utils/api";
import { resolvePeriod } from "./period";
import "./index.css";

const money = (amount: number, currency: string) =>
	new Intl.NumberFormat("en-GB", {
		style: "currency",
		currency,
		minimumFractionDigits: 2,
		maximumFractionDigits: 2,
	}).format(amount);

function ReviewRow({
	row,
	categories,
	pending,
	onSave,
	onRule,
}: {
	row: SpendingReviewRow;
	categories: GroupCategory[];
	pending: boolean;
	onSave: (row: SpendingReviewRow, categoryId: string | null) => void;
	onRule: (row: SpendingReviewRow, categoryId: string) => void;
}) {
	const [categoryId, setCategoryId] = useState(row.categoryId ?? "");
	return (
		<li className="review-row">
			<div className="review-row-main">
				<div>
					<strong>{row.description}</strong>
					<small>
						{row.date} · {row.recordKind === "expense" ? "Expense" : "Budget"} ·{" "}
						{row.source}
						{row.confidence === null ? "" : ` · ${row.confidence}%`}
					</small>
				</div>
				<strong>{money(row.amount, row.currency)}</strong>
			</div>
			<div className="review-row-actions">
				<label>
					Category
					<select
						aria-label={`Category for ${row.description}`}
						value={categoryId}
						onChange={(event) => setCategoryId(event.target.value)}
						disabled={pending}
					>
						<option value="">Uncategorised</option>
						{categories.map((category) => (
							<option key={category.id} value={category.id}>
								{category.name}
							</option>
						))}
					</select>
				</label>
				<UiButton
					type="button"
					$tone="primary"
					disabled={pending}
					onClick={() => onSave(row, categoryId || null)}
				>
					Save
				</UiButton>
				<UiButton
					type="button"
					disabled={pending || !categoryId}
					onClick={() => onRule(row, categoryId)}
				>
					Always categorise
				</UiButton>
			</div>
		</li>
	);
}

export function ReviewView({
	data,
	categories,
	pending,
	notice,
	error,
	history,
	onSave,
	onRule,
	onHistory,
}: {
	data: SpendingReviewResponse;
	categories: GroupCategory[];
	pending: boolean;
	notice: string;
	error: string;
	history: string;
	onSave: (row: SpendingReviewRow, categoryId: string | null) => void;
	onRule: (row: SpendingReviewRow, categoryId: string) => void;
	onHistory: () => void;
}) {
	return (
		<main className="reports-page">
			<header className="review-header">
				<div>
					<UiPageTitle>Category review</UiPageTitle>
					<UiPageDescription>
						Fix the largest uncertain categories first. Saving a category also
						clears it from this queue.
					</UiPageDescription>
				</div>
				<UiButton type="button" disabled={pending} onClick={onHistory}>
					Review history
				</UiButton>
			</header>
			{history && (
				<p className="review-notice" role="status">
					{history}
				</p>
			)}
			<Surface className="review-summary">
				<strong>{money(data.toReviewAmount, data.rows[0]?.currency ?? "GBP")}</strong>
				<span>
					{" "}
					across {data.total} {data.total === 1 ? "entry" : "entries"} ·{" "}
					<Link to="/reports">Back to Reports</Link>
				</span>
			</Surface>
			{notice && (
				<p className="review-notice" role="status">
					{notice}
				</p>
			)}
			{error && (
				<p className="review-error" role="alert">
					{error}
				</p>
			)}
			{data.rows.length === 0 ? (
				<Surface>
					<p>Nothing to review in this period.</p>
				</Surface>
			) : (
				<Surface>
					<ul className="review-list">
						{data.rows.map((row) => (
							<ReviewRow
								key={`${row.recordKind}:${row.recordId}`}
								row={row}
								categories={categories}
								pending={pending}
								onSave={onSave}
								onRule={onRule}
							/>
						))}
					</ul>
				</Surface>
			)}
		</main>
	);
}

function errorMessage(caught: unknown, fallback: string) {
	const value = caught as {
		message?: string;
		response?: { data?: { error?: string } };
	};
	return value.response?.data?.error ?? value.message ?? fallback;
}

export default function Review() {
	const [params] = useSearchParams();
	const state = useSelector((redux: ReduxState) => redux.value);
	const period = resolvePeriod(params);
	const currency =
		params.get("currency") ??
		(state?.extra?.group?.metadata as { defaultCurrency?: string } | undefined)
			?.defaultCurrency ??
		"GBP";
	const budgetId = params.get("budget") ?? "";
	const query = useSpendingReview({
		dateFrom: period.dateFrom,
		dateTo: period.dateTo,
		currency,
		...(budgetId ? { budgetId } : {}),
	});
	const categories = useCategories();
	const queryClient = useQueryClient();
	const [notice, setNotice] = useState("");
	const [error, setError] = useState("");
	const [history, setHistory] = useState("");
	const [pending, setPending] = useState(false);
	const invalidate = () => {
		void queryClient.invalidateQueries({ queryKey: ["spending-review"] });
		void queryClient.invalidateQueries({ queryKey: ["spending-report"] });
		void queryClient.invalidateQueries({ queryKey: ["ledger"] });
		void queryClient.invalidateQueries({ queryKey: ["category-insights"] });
	};
	const save = async (row: SpendingReviewRow, categoryId: string | null) => {
		setPending(true);
		setError("");
		setNotice("");
		try {
			await api.post("/record-category", {
				kind: row.recordKind,
				id: row.recordId,
				categoryId,
				version: row.version,
			});
			setNotice("Category saved.");
			invalidate();
		} catch (caught) {
			setError(errorMessage(caught, "Could not save category"));
		} finally {
			setPending(false);
		}
	};
	const rule = async (row: SpendingReviewRow, categoryId: string) => {
		setPending(true);
		setError("");
		try {
			await api.post("/categories", {
				action: "rule",
				categoryId,
				pattern: row.description,
				kind: "description",
				sharedGroupConsent: true,
			});
			setNotice("Rule saved for future entries.");
			invalidate();
		} catch (caught) {
			setError(errorMessage(caught, "Could not save rule"));
		} finally {
			setPending(false);
		}
	};

	const historyReview = async () => {
		setPending(true);
		setError("");
		setNotice("");
		setHistory("");
		try {
			const response = await api.post<{ flagged: number; limit: number }>(
				"/categories/review-history",
				{ dateFrom: period.dateFrom, dateTo: period.dateTo },
			);
			setHistory(
				response.data.flagged
					? `${response.data.flagged} ${response.data.flagged === 1 ? "entry" : "entries"} flagged for review.`
					: "No entries needed review in this period.",
			);
			invalidate();
		} catch (caught) {
			setError(errorMessage(caught, "Could not review history"));
		} finally {
			setPending(false);
		}
	};

	if (query.isLoading) return <p role="status">Loading category review…</p>;
	if (query.isError)
		return (
			<Surface>
				<p role="alert">
					{query.error instanceof Error
						? query.error.message
						: "Could not load category review"}
				</p>
				<UiButton type="button" onClick={() => query.refetch()}>
					Try again
				</UiButton>
			</Surface>
		);
	if (!query.data) return null;
	return (
		<ReviewView
			data={query.data}
			categories={(categories.data?.categories ?? []).filter(
				(category) => !category.archivedAt,
			)}
			pending={pending}
			notice={notice}
			error={error}
			history={history}
			onSave={(row, categoryId) => void save(row, categoryId)}
			onRule={(row, categoryId) => void rule(row, categoryId)}
			onHistory={() => void historyReview()}
		/>
	);
}
