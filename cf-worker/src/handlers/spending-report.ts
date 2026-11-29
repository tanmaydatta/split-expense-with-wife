import type {
	SpendingCategoryRow,
	SpendingMonthRow,
	SpendingReportResponse,
} from "split-expense-shared-types";
import { SpendingReportRequestSchema } from "split-expense-shared-types";
import {
	buildBudgetAdjustmentArm,
	buildPurchaseArm,
	type RawLedgerRow,
} from "../utils/ledger-query";
import {
	createErrorResponse,
	createJsonResponse,
	formatSQLiteTime,
	withAuth,
} from "../utils";

const DAY = 86_400_000;
const MAX_DAYS = 366;
const MAX_ROWS = 5_000;

interface ReportRow extends RawLedgerRow {
	category_id: string | null;
	category_name: string | null;
	excluded: number | null;
	review_state: string | null;
	confidence: number | null;
}

interface Totals {
	spend: number;
	funded: number;
	myShare: number;
	householdOnlySpend: number;
	spendCount: number;
	categorised: number;
	excludedSpend: number;
	excludedCount: number;
	toReview: number;
	lowConfidence: number;
}

const money = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const iso = (date: Date) => date.toISOString().slice(0, 10);
const parseDate = (value: string) => new Date(`${value}T00:00:00.000Z`);

function validDate(value: string): boolean {
	return (
		/^\d{4}-\d{2}-\d{2}$/.test(value) &&
		Number.isFinite(Date.parse(value)) &&
		iso(parseDate(value)) === value
	);
}

function addDays(value: string, days: number): string {
	const date = parseDate(value);
	date.setUTCDate(date.getUTCDate() + days);
	return iso(date);
}

function shiftPeriod(from: string, to: string) {
	const days =
		Math.round((parseDate(to).getTime() - parseDate(from).getTime()) / DAY) + 1;
	const previousTo = addDays(from, -1);
	return { from: addDays(previousTo, -(days - 1)), to: previousTo };
}

function monthKeys(from: string, to: string): string[] {
	const keys: string[] = [];
	const cursor = new Date(`${from.slice(0, 7)}-01T00:00:00.000Z`);
	const end = to.slice(0, 7);
	while (cursor.toISOString().slice(0, 7) <= end) {
		keys.push(cursor.toISOString().slice(0, 7));
		cursor.setUTCMonth(cursor.getUTCMonth() + 1);
	}
	return keys;
}

function parseMetadata(raw: string | null): Record<string, unknown> {
	if (!raw) return {};
	try {
		const parsed = JSON.parse(raw);
		return parsed && typeof parsed === "object"
			? (parsed as Record<string, unknown>)
			: {};
	} catch {
		return {};
	}
}

function owedForUser(
	row: ReportRow,
	firstName: string,
	uniqueName: boolean,
): { amount: number; attributable: boolean } {
	if (row.kind !== "purchase" || !firstName || !uniqueName)
		return { amount: 0, attributable: false };
	const metadata = parseMetadata(row.metadata);
	const owed = metadata.owedAmounts;
	if (!owed || typeof owed !== "object") return { amount: 0, attributable: false };
	const value = (owed as Record<string, unknown>)[firstName];
	if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
		return { amount: 0, attributable: false };
	return { amount: value, attributable: true };
}

function emptyTotals(): Totals {
	return {
		spend: 0,
		funded: 0,
		myShare: 0,
		householdOnlySpend: 0,
		spendCount: 0,
		categorised: 0,
		excludedSpend: 0,
		excludedCount: 0,
		toReview: 0,
		lowConfidence: 0,
	};
}

function merchantKey(description: string): string {
	return description.trim().toLowerCase() || "(no description)";
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one bounded pass over at most 5,001 rows keeps totals, categories, merchants and months consistent.
function aggregate(rows: ReportRow[], firstName: string, uniqueName: boolean) {
	const totals = emptyTotals();
	const categories = new Map<string, SpendingCategoryRow>();
	const merchants = new Map<string, { name: string; spend: number; count: number }>();
	const months = new Map<string, SpendingMonthRow>();

	for (const row of rows) {
		const amount = Number(row.amount);
		if (!Number.isFinite(amount)) continue;

		const isPurchase = row.kind === "purchase";
		if (!isPurchase && amount > 0) {
			totals.funded += amount;
			continue;
		}
		const spend = isPurchase ? Math.abs(amount) : -amount;
		if (spend <= 0) continue;

		totals.spend += spend;
		totals.spendCount += 1;

		if (isPurchase) {
			const share = owedForUser(row, firstName, uniqueName);
			if (share.attributable)
				totals.myShare += Math.min(share.amount, spend);
			else totals.householdOnlySpend += spend;
		} else {
			totals.householdOnlySpend += spend;
		}

		const categoryId = row.category_name ? (row.category_id ?? null) : null;
		const categoryName = categoryId
			? (row.category_name ?? "Uncategorised")
			: "Uncategorised";
		if (categoryId) totals.categorised += spend;
		if (
			(row.review_state ?? "needs_review") !== "trusted" ||
			(row.category_id !== null && !row.category_name)
		)
			totals.toReview += 1;
		if (row.confidence !== null && row.confidence < 85)
			totals.lowConfidence += spend;
		if (row.excluded === 1) {
			totals.excludedSpend += spend;
			totals.excludedCount += 1;
		}

		const key = categoryId ?? "uncategorised";
		const category = categories.get(key) ?? {
			id: categoryId,
			name: categoryName,
			spend: 0,
			share: 0,
			previousSpend: null,
			count: 0,
			excluded: row.excluded === 1,
		};
		category.spend += spend;
		category.count += 1;
		category.excluded ||= row.excluded === 1;
		categories.set(key, category);

		const merchant = merchantKey(row.description);
		const merchantRow = merchants.get(merchant) ?? {
			name: row.description.trim() || "(no description)",
			spend: 0,
			count: 0,
		};
		merchantRow.spend += spend;
		merchantRow.count += 1;
		merchants.set(merchant, merchantRow);

		const month = row.timestamp.slice(0, 7);
		const monthRow = months.get(month) ?? { month, spend: 0, byCategory: {} };
		monthRow.spend += spend;
		monthRow.byCategory[key] = (monthRow.byCategory[key] ?? 0) + spend;
		months.set(month, monthRow);
	}

	return { totals, categories, merchants, months };
}

async function loadRows(
	env: Env,
	groupId: string,
	input: { currency: string; budgetId?: string },
	from: string,
	to: string,
): Promise<ReportRow[]> {
	const arms = [
		buildPurchaseArm(groupId, {
			currency: input.currency,
			dateFrom: from,
			dateTo: to,
			...(input.budgetId ? { budgetId: input.budgetId } : {}),
		}),
		buildBudgetAdjustmentArm(groupId, {
			currency: input.currency,
			dateFrom: from,
			dateTo: to,
			...(input.budgetId ? { budgetId: input.budgetId } : {}),
		}),
	];
	const sql = `
		SELECT l.*, rc.category_id AS category_id, c.name AS category_name,
			c.exclude_from_insights AS excluded, rc.review_state AS review_state,
			rc.confidence AS confidence
		FROM (${arms.map((arm) => arm.query).join(" UNION ALL ")}) AS l
		LEFT JOIN record_categories rc
			ON rc.group_id = ?
			AND rc.record_kind = (CASE WHEN l.kind = 'purchase' THEN 'expense' ELSE 'budget' END)
			AND rc.record_id = COALESCE(l.transaction_id, l.standalone_budget_entry_id)
		LEFT JOIN group_categories c ON c.group_id = rc.group_id AND c.id = rc.category_id
		WHERE replace(substr(l.timestamp, 1, 19), 'T', ' ') <= ?
		LIMIT ${MAX_ROWS + 1}
	`;
	const params = [
		...arms.flatMap((arm) => arm.params),
		groupId,
		formatSQLiteTime(),
	];
	const result = await env.DB.prepare(sql).bind(...params).all<ReportRow>();
	return result.results ?? [];
}

export async function handleSpendingReport(
	request: Request,
	env: Env,
): Promise<Response> {
	if (request.method !== "POST") {
		return createErrorResponse("Method not allowed", 405, request, env);
	}

	try {
		// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one bounded request pipeline; splitting would hide the validation order.
		return await withAuth(request, env, async (session) => {
			if (!session.group)
				return createErrorResponse("Unauthorized", 401, request, env);

			let body: unknown;
			try {
				body = await request.json();
			} catch {
				return createErrorResponse("Invalid JSON", 400, request, env);
			}
			const parsed = SpendingReportRequestSchema.safeParse(body);
			if (!parsed.success)
				return createErrorResponse("Invalid report request", 400, request, env);

			const input = parsed.data;
			if (!validDate(input.dateFrom) || !validDate(input.dateTo))
				return createErrorResponse("Invalid dates", 400, request, env);
			const inclusiveDays =
				Math.round(
					(parseDate(input.dateTo).getTime() - parseDate(input.dateFrom).getTime()) /
						DAY,
				) + 1;
			if (inclusiveDays < 1 || inclusiveDays > MAX_DAYS)
				return createErrorResponse(
					`Date range must be between 1 and ${MAX_DAYS} days`,
					400,
					request,
					env,
				);

			const groupId = String(session.group.groupid);
			if (input.budgetId) {
				const budget = await env.DB.prepare(
					"SELECT id FROM group_budgets WHERE id = ? AND group_id = ? AND deleted IS NULL LIMIT 1",
				)
					.bind(input.budgetId, groupId)
					.all<{ id: string }>();
				if (!budget.results?.length)
					return createErrorResponse("Budget unavailable", 404, request, env);
			}

			const today = iso(new Date());
			const effectiveTo = input.dateTo < today ? input.dateTo : today;
			const rows =
				input.dateFrom > effectiveTo
					? []
					: await loadRows(env, groupId, input, input.dateFrom, effectiveTo);
			if (rows.length > MAX_ROWS)
				return createErrorResponse(
					`More than ${MAX_ROWS} entries in this range. Choose a shorter range.`,
					422,
					request,
					env,
				);

			const firstName = session.currentUser.firstName ?? "";
			const uniqueName =
				!!firstName &&
				Object.values(session.usersById).filter(
					(user) => user.firstName === firstName,
				).length === 1;

			const current = aggregate(rows, firstName, uniqueName);
			const hasPrevious = input.dateFrom <= effectiveTo;
			const previous = hasPrevious
				? shiftPeriod(input.dateFrom, effectiveTo)
				: null;
			const previousRows = previous
				? await loadRows(env, groupId, input, previous.from, previous.to)
				: [];
			if (previousRows.length > MAX_ROWS)
				return createErrorResponse(
					`More than ${MAX_ROWS} entries in the comparison period. Choose a shorter range.`,
					422,
					request,
					env,
				);
			const previousTotals = aggregate(previousRows, firstName, uniqueName);
			const previousSpend =
				previousTotals.totals.spendCount > 0
					? money(previousTotals.totals.spend)
					: null;
			const spend = money(current.totals.spend);
			const changePct =
				previousSpend !== null && previousSpend > 0
					? money(((spend - previousSpend) / previousSpend) * 100)
					: null;

			const months =
				input.dateFrom > effectiveTo
					? []
					: monthKeys(input.dateFrom, effectiveTo).map((month) => {
							const row = current.months.get(month);
							return row
								? {
										month,
										spend: money(row.spend),
										byCategory: Object.fromEntries(
											Object.entries(row.byCategory).map(([key, value]) => [
												key,
												money(value),
											]),
										),
									}
								: { month, spend: 0, byCategory: {} };
						});

			const previousByKey = new Map(
				[...previousTotals.categories.entries()].map(([key, category]) => [
					key,
					money(category.spend),
				]),
			);
			const categories = [...current.categories.entries()]
				.map(([key, category]) => ({
					...category,
					spend: money(category.spend),
					share:
						current.totals.spend > 0
							? money((category.spend / current.totals.spend) * 100)
							: 0,
					previousSpend: previousRows.length
						? (previousByKey.get(key) ?? 0)
						: null,
				}))
				.concat(
					[...previousTotals.categories.entries()]
						.filter(([key]) => !current.categories.has(key))
						.map(([, category]) => ({
							id: category.id,
							name: category.name,
							spend: 0,
							share: 0,
							previousSpend: money(category.spend),
							count: 0,
							excluded: category.excluded,
						})),
				)
				.sort((a, b) => b.spend - a.spend || a.name.localeCompare(b.name));
			if (current.totals.spend > 0 && categories.length > 0) {
				const remainder = money(
					100 - categories.reduce((total, category) => total + category.share, 0),
				);
				categories[0].share = money(categories[0].share + remainder);
			}

			const merchants = [...current.merchants.values()]
				.map((merchant) => ({ ...merchant, spend: money(merchant.spend) }))
				.sort((a, b) => b.spend - a.spend || a.name.localeCompare(b.name));

			const response: SpendingReportResponse = {
				dateFrom: input.dateFrom,
				dateTo: input.dateTo,
				currency: input.currency,
				budgetId: input.budgetId ?? null,
				totals: {
					spend,
					funded: money(current.totals.funded),
					left: money(current.totals.funded - current.totals.spend),
					myShare: money(current.totals.myShare),
					householdOnlySpend: money(current.totals.householdOnlySpend),
					previousSpend,
					changePct,
				},
				coverage: {
					categorised: money(current.totals.categorised),
					uncategorised: money(
						current.totals.spend - current.totals.categorised,
					),
					count: current.totals.spendCount,
					toReview: current.totals.toReview,
					lowConfidence: money(current.totals.lowConfidence),
				},
				categories,
				merchants,
				months,
				excluded: {
					spend: money(current.totals.excludedSpend),
					count: current.totals.excludedCount,
				},
			};

			return createJsonResponse(
				response,
				200,
				{ "Cache-Control": "no-store" },
				request,
				env,
			);
		});
	} catch (error) {
		console.error("Spending report error:", error);
		return createErrorResponse("Internal server error", 500, request, env);
	}
}
