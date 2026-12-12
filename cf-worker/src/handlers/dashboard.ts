import { resolveCategory, type CategoryDecision } from "../utils/categories";
import { handleBankDashboardCreate } from "./bank-create";
import type { BatchItem } from "drizzle-orm/batch";
import { ulid } from "ulid";
import type {
	BudgetRequest,
	DashboardSubmitRequest,
	DashboardSubmitResponse,
	SplitRequest,
} from "../../../shared-types";
import type { getDb } from "../db";
import { expenseBudgetLinks } from "../db/schema/schema";
import {
	createErrorResponse,
	createJsonResponse,
	formatSQLiteTime,
	isAuthorizedForBudgetDirect,
	isValidCurrency,
	withAuth,
} from "../utils";
import {
	createBudgetEntryStatements,
	createSplitTransactionFromRequest,
} from "../utils/scheduled-action-execution";

type SqliteBatchItem = BatchItem<"sqlite">;
type DbInstance = ReturnType<typeof getDb>;
type ValidationFailure = { ok: false; message: string };
type ValidationSuccess = { ok: true };
type ValidationResult = ValidationFailure | ValidationSuccess;
type AuthorizationResult = { ok: true } | { ok: false; status: number };

// Convert a signed amount to integer cents, rounding to absorb float noise
// (e.g. 60.1 * 100 = 6010.000000000001). Magnitude only: allocations are
// negative for debits while expense.amount is positive.
function toCents(amount: number): number {
	return Math.round(Math.abs(amount) * 100);
}

// Validate the multi-budget form of the submission. Returns ok when `budgets`
// is absent so the legacy single-`budget` path is untouched.
function validateMultiBudget(body: DashboardSubmitRequest): ValidationResult {
	const allocations = body.budgets;
	if (allocations === undefined) return { ok: true };
	if (body.budget) {
		return { ok: false, message: "Cannot specify both budget and budgets" };
	}
	if (!body.expense) {
		return { ok: false, message: "Expense is required when using budgets" };
	}
	if (allocations.length === 0) {
		return { ok: false, message: "At least one budget allocation is required" };
	}
	const seen = new Set<string>();
	for (const allocation of allocations) {
		if (seen.has(allocation.budgetId)) {
			return { ok: false, message: "Each budget can only be allocated once" };
		}
		seen.add(allocation.budgetId);
	}
	const allocatedCents = allocations.reduce(
		(sum, allocation) => sum + toCents(allocation.amount),
		0,
	);
	if (allocatedCents !== toCents(body.expense.amount)) {
		return {
			ok: false,
			message: "Budget allocations must sum to the transaction amount",
		};
	}
	return { ok: true };
}

// Cross-check expense and budget when both are present.
// Compare absolute values because the frontend negates budget.amount for Debit entries.
function validatePair(body: DashboardSubmitRequest): ValidationResult {
	if (!body.expense || !body.budget) return { ok: true };
	if (Math.abs(body.expense.amount) !== Math.abs(body.budget.amount)) {
		return { ok: false, message: "Expense and budget amounts must match" };
	}
	if (body.expense.currency !== body.budget.currency) {
		return { ok: false, message: "Expense and budget currencies must match" };
	}
	return { ok: true };
}

// Verify each side carries a valid currency.
function validateCurrencies(body: DashboardSubmitRequest): ValidationResult {
	if (body.expense && !isValidCurrency(body.expense.currency)) {
		return { ok: false, message: `Invalid currency: ${body.expense.currency}` };
	}
	if (body.budget && !isValidCurrency(body.budget.currency)) {
		return { ok: false, message: `Invalid currency: ${body.budget.currency}` };
	}
	return { ok: true };
}

// Validate the dashboard submission body (presence, amount/currency match, valid currencies).
function validateBody(body: DashboardSubmitRequest): ValidationResult {
	if (!body.expense && !body.budget && body.budgets === undefined) {
		return {
			ok: false,
			message: "At least one of expense or budget is required",
		};
	}
	const multi = validateMultiBudget(body);
	if (!multi.ok) return multi;
	const pair = validatePair(body);
	if (!pair.ok) return pair;
	return validateCurrencies(body);
}

// Build statements for the expense side and return the new transactionId.
async function buildExpenseStatements(
	expense: NonNullable<DashboardSubmitRequest["expense"]>,
	groupId: string,
	db: DbInstance,
	env: Env,
 category?: CategoryDecision,
): Promise<{ transactionId: string; queries: SqliteBatchItem[] }> {
	const transactionId = `tx_${ulid()}`;
	const splitRequest: SplitRequest = {
		amount: expense.amount,
		description: expense.description,
		paidByShares: expense.paidByShares,
		splitPctShares: expense.splitPctShares,
		currency: expense.currency,
	};
	const result = await createSplitTransactionFromRequest(
		splitRequest,
		groupId,
		db,
		env,
		transactionId,
 undefined, category,
	);
	return {
		transactionId,
		queries: result.statements.map((s) => s.query),
	};
}

// Build statements for the budget side and return the new budgetEntryId.
async function buildBudgetStatements(
	budget: NonNullable<DashboardSubmitRequest["budget"]>,
	groupId: string,
	db: DbInstance,
 env: Env,
 category?: CategoryDecision,
): Promise<{ budgetEntryId: string; queries: SqliteBatchItem[] }> {
	const budgetEntryId = `bge_${ulid()}`;
	const budgetRequest: BudgetRequest = {
		amount: budget.amount,
		description: budget.description,
		budgetId: budget.budgetId,
		currency: budget.currency,
		groupid: groupId,
	};
	const result = await createBudgetEntryStatements(
		budgetRequest,
		db,
		budgetEntryId,
 undefined, env, category,
	);
	return {
		budgetEntryId,
		queries: result.statements.map((s) => s.query),
	};
}

// Build the link insert statement for the junction table.
function buildLinkStatement(
	db: DbInstance,
	transactionId: string,
	budgetEntryId: string,
	groupId: string,
): { linkId: string; query: SqliteBatchItem } {
	const linkId = ulid();
	return {
		linkId,
		query: db.insert(expenseBudgetLinks).values({
			id: linkId,
			transactionId,
			budgetEntryId,
			groupId,
			createdAt: formatSQLiteTime(),
		}),
	};
}

// Build one budget entry + one link per allocation, in allocation order, so the
// resulting batch is identical to building it inline. Returns the ids for the
// response alongside the statements.
async function buildAllocationStatements(
	expense: NonNullable<DashboardSubmitRequest["expense"]>,
	allocations: NonNullable<DashboardSubmitRequest["budgets"]>,
	transactionId: string | undefined,
	groupId: string,
	db: DbInstance,
	env: Env,
	category?: CategoryDecision,
): Promise<{
	budgetEntryIds: string[];
	linkIds: string[];
	queries: SqliteBatchItem[];
}> {
	const queries: SqliteBatchItem[] = [];
	const budgetEntryIds: string[] = [];
	const linkIds: string[] = [];

	for (const allocation of allocations) {
		const out = await buildBudgetStatements(
			{
				amount: allocation.amount,
				description: expense.description,
				budgetId: allocation.budgetId,
				currency: expense.currency,
			},
			groupId,
			db,
			env,
			category,
		);
		budgetEntryIds.push(out.budgetEntryId);
		queries.push(...out.queries);
		if (transactionId) {
			const link = buildLinkStatement(
				db,
				transactionId,
				out.budgetEntryId,
				groupId,
			);
			linkIds.push(link.linkId);
			queries.push(link.query);
		}
	}

	return { budgetEntryIds, linkIds, queries };
}

// Process a validated dashboard submission: collect statements + run atomic batch.
async function processDashboardSubmit(
	body: DashboardSubmitRequest,
	groupId: string,
	db: DbInstance,
	env: Env,
): Promise<DashboardSubmitResponse> {
 const category = await resolveCategory(env,groupId,{categoryId:body.categoryId,description:body.expense?.description ?? body.budget?.description ?? ""});
	const queries: SqliteBatchItem[] = [];
	let transactionId: string | undefined;
	let budgetEntryId: string | undefined;
	let linkId: string | undefined;
	let budgetEntryIds: string[] = [];
	let linkIds: string[] = [];

	if (body.expense) {
		const out = await buildExpenseStatements(body.expense, groupId, db, env, category);
		transactionId = out.transactionId;
		queries.push(...out.queries);
	}

	// Multi-budget split: one budget entry + one link per allocation, all in the
	// same batch as the transaction. Validation guarantees `expense` is present
	// and `budget` is absent whenever `budgets` is set.
	if (body.budgets && body.expense) {
		const allocations = await buildAllocationStatements(
			body.expense,
			body.budgets,
			transactionId,
			groupId,
			db,
			env,
			category,
		);
		budgetEntryIds = allocations.budgetEntryIds;
		linkIds = allocations.linkIds;
		queries.push(...allocations.queries);
		// Singular fields stay populated for clients that only read them.
		budgetEntryId = budgetEntryIds[0];
		linkId = linkIds[0];
	} else if (body.budget) {
		const out = await buildBudgetStatements(body.budget, groupId, db, env, category);
		budgetEntryId = out.budgetEntryId;
		queries.push(...out.queries);
	}

	if (transactionId && budgetEntryId && !body.budgets) {
		const out = buildLinkStatement(db, transactionId, budgetEntryId, groupId);
		linkId = out.linkId;
		queries.push(out.query);
	}

	if (queries.length > 0) {
		await db.batch([queries[0], ...queries.slice(1)] as [
			SqliteBatchItem,
			...SqliteBatchItem[],
		]);
	}

	return {
		message: "Dashboard submission created successfully",
		transactionId,
		budgetEntryId,
		linkId,
		...(body.budgets ? { budgetEntryIds, linkIds } : {}),
	};
}

// Authorization check for the optional budget side(s).
// Legacy single `budget` keeps its historical 400; multi-budget rejects with 403.
async function ensureBudgetAuthorized(
	body: DashboardSubmitRequest,
	userId: string,
	db: DbInstance,
): Promise<AuthorizationResult> {
	if (body.budgets) {
		for (const allocation of body.budgets) {
			if (!(await isAuthorizedForBudgetDirect(db, userId, allocation.budgetId))) {
				return { ok: false, status: 403 };
			}
		}
		return { ok: true };
	}
	if (!body.budget) return { ok: true };
	const authorized = await isAuthorizedForBudgetDirect(
		db,
		userId,
		body.budget.budgetId,
	);
	return authorized ? { ok: true } : { ok: false, status: 400 };
}

// Inner handler — assumes auth has resolved. Validates, authorizes, processes.
async function runDashboardSubmit(
	body: DashboardSubmitRequest,
	userId: string,
	groupId: string,
	db: DbInstance,
	env: Env,
	request: Request,
): Promise<Response> {
	const validation = validateBody(body);
	if (!validation.ok) {
		return createErrorResponse(validation.message, 400, request, env);
	}

	const authorization = await ensureBudgetAuthorized(body, userId, db);
	if (!authorization.ok) {
		return createErrorResponse("Unauthorized budget", authorization.status, request, env);
	}

	try {
		const responseBody = await processDashboardSubmit(body, groupId, db, env);
		return createJsonResponse(responseBody, 200, {}, request, env);
	} catch (error) {
		console.error("Dashboard submit error:", error);
		const errorMessage =
			error instanceof Error ? error.message : "Unknown error";
		return createErrorResponse(errorMessage, 400, request, env);
	}
}

// Handle dashboard submission: atomic creation of expense + budget + link
export async function handleDashboardSubmit(
	request: Request,
	env: Env,
): Promise<Response> {
	const bankRequest = request.clone();
	if (request.method !== "POST") {
		return createErrorResponse("Method not allowed", 405, request, env);
	}

	try {
		return withAuth(request, env, async (session, db) => {
			if (!session.group) {
				return createErrorResponse("Unauthorized", 401, request, env);
			}
			const body = (await request.json()) as DashboardSubmitRequest;
			if (body.bankSource) return handleBankDashboardCreate(bankRequest, env);
			return await runDashboardSubmit(
				body,
				session.user.id,
				String(session.group.groupid),
				db,
				env,
				request,
			);
		});
	} catch (error) {
		console.error("Dashboard submit outer error:", error);
		return createErrorResponse("Internal server error", 500, request, env);
	}
}
