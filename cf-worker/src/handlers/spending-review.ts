import type {
	SpendingReviewResponse,
	SpendingReviewRow,
} from "split-expense-shared-types";
import { SpendingReviewRequestSchema } from "split-expense-shared-types";
import {
	buildBudgetAdjustmentArm,
	buildPurchaseArm,
} from "../utils/ledger-query";
import {
	createErrorResponse,
	createJsonResponse,
	formatSQLiteTime,
	withAuth,
} from "../utils";

const DAY = 86_400_000;
const MAX_DAYS = 366;

function validDate(value: string): boolean {
	return (
		/^\d{4}-\d{2}-\d{2}$/.test(value) &&
		Number.isFinite(Date.parse(value)) &&
		new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value
	);
}

interface ReviewRow {
	kind: "purchase" | "budget_adjustment";
	record_id: string;
	date: string;
	description: string;
	amount: number;
	currency: string;
	category_id: string | null;
	category_name: string | null;
	source: string | null;
	confidence: number | null;
	review_state: string | null;
	version: number;
	total_count: number;
	total_amount: number;
}

export async function handleSpendingReview(
	request: Request,
	env: Env,
): Promise<Response> {
	if (request.method !== "POST")
		return createErrorResponse("Method not allowed", 405, request, env);
	// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one bounded authenticated review query with explicit validation and scoping.
	return withAuth(request, env, async (session) => {
		if (!session.group)
			return createErrorResponse("Unauthorized", 401, request, env);
		let body: unknown;
		try {
			body = await request.json();
		} catch {
			return createErrorResponse("Invalid JSON", 400, request, env);
		}
		const parsed = SpendingReviewRequestSchema.safeParse(body);
		if (!parsed.success)
			return createErrorResponse("Invalid review request", 400, request, env);
		const input = parsed.data;
		if (!validDate(input.dateFrom) || !validDate(input.dateTo))
			return createErrorResponse("Invalid dates", 400, request, env);
		const days =
			Math.round(
				(Date.parse(`${input.dateTo}T00:00:00.000Z`) -
					Date.parse(`${input.dateFrom}T00:00:00.000Z`)) /
					DAY,
			) + 1;
		if (days < 1 || days > MAX_DAYS)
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
		const arms = [
			buildPurchaseArm(groupId, {
				currency: input.currency,
				dateFrom: input.dateFrom,
				dateTo: input.dateTo,
				...(input.budgetId ? { budgetId: input.budgetId } : {}),
			}),
			buildBudgetAdjustmentArm(groupId, {
				currency: input.currency,
				dateFrom: input.dateFrom,
				dateTo: input.dateTo,
				spendingOnly: true,
				...(input.budgetId ? { budgetId: input.budgetId } : {}),
			}),
		];
		const sql = `
			SELECT l.kind, COALESCE(l.transaction_id, l.standalone_budget_entry_id) AS record_id,
				substr(l.timestamp, 1, 10) AS date, l.description, ABS(l.amount) AS amount,
				l.currency, rc.category_id AS category_id, c.name AS category_name,
				rc.source AS source, rc.confidence AS confidence,
				rc.review_state AS review_state, COALESCE(rc.version, 0) AS version,
				COUNT(*) OVER() AS total_count, SUM(ABS(l.amount)) OVER() AS total_amount
			FROM (${arms.map((arm) => arm.query).join(" UNION ALL ")}) AS l
			LEFT JOIN record_categories rc
				ON rc.group_id = ?
				AND rc.record_kind = (CASE WHEN l.kind = 'purchase' THEN 'expense' ELSE 'budget' END)
				AND rc.record_id = COALESCE(l.transaction_id, l.standalone_budget_entry_id)
			LEFT JOIN group_categories c ON c.group_id = rc.group_id AND c.id = rc.category_id
			WHERE replace(substr(l.timestamp, 1, 19), 'T', ' ') <= ?
				AND (
					COALESCE(rc.review_state, 'needs_review') <> 'trusted'
					OR (rc.category_id IS NOT NULL AND c.id IS NULL)
				)
			ORDER BY ABS(l.amount) DESC, l.id
			LIMIT 101
		`;
		const result = await env.DB.prepare(sql)
			.bind(
				...arms.flatMap((arm) => arm.params),
				groupId,
				formatSQLiteTime(),
			)
			.all<ReviewRow>();
		// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one bounded row mapping normalizes review metadata for at most 100 rows.
		const sourceRows = result.results ?? [];
		const rows = sourceRows.slice(0, 100).map((row) => ({
			recordKind: row.kind === "purchase" ? "expense" : "budget",
			recordId: row.record_id,
			date: row.date,
			description: row.description,
			amount: Math.round((Number(row.amount) + Number.EPSILON) * 100) / 100,
			currency: row.currency,
			categoryId: row.category_id ?? null,
			categoryName: row.category_name ?? null,
			source: row.source ?? "uncategorised",
			confidence: row.confidence ?? null,
			reviewState:
				row.review_state === "suggested" ||
				row.review_state === "needs_review"
					? row.review_state
					: "needs_review",
			version: row.version,
		})) satisfies SpendingReviewRow[];
		const response: SpendingReviewResponse = {
			rows,
			total: sourceRows[0]?.total_count ?? 0,
			toReviewAmount:
				Math.round(
					(Number(sourceRows[0]?.total_amount ?? 0) + Number.EPSILON) * 100,
				) / 100,
		};
		return createJsonResponse(
			response,
			200,
			{ "Cache-Control": "no-store" },
			request,
			env,
		);
	});
}
