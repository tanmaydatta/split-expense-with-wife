import { transferDeleteResponse } from "./budget-transfers";
import { readTransferInfo, TransferError } from "../utils/budget-transfers";
import { categoryFilterCondition, readRecordCategories } from "../utils/categories";
import { and, eq, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { ulid } from "ulid";
import type {
	AverageSpendData,
	AverageSpendPeriod,
	BudgetDeleteRequest,
	BudgetListRequest,
	BudgetMonthlyRequest,
	BudgetMonthlyResponse,
	BudgetRequest,
	BudgetTotalRequest,
} from "../../../shared-types";
import type { getDb } from "../db";
import type { user } from "../db/schema/auth-schema";
import {
	budgetEntries,
	budgetTotals,
	expenseBudgetLinks,
	transactions,
	transactionUsers,
	userBalances,
} from "../db/schema/schema";
import {
	createErrorResponse,
	createJsonResponse,
	formatSQLiteTime,
	getBudgetTotals,
	isAuthorizedForBudgetDirect,
	withAuth,
	withAuthLite,
} from "../utils";

import { createBudgetEntryStatements } from "../utils/scheduled-action-execution";
import { buildLikePattern } from "../utils/search";

import {
	listFilterConditions,
	listOrder,
	validateListFilters,
} from "../utils/list-filters";

// Helper: fetch a transactionId[] for each budgetEntryId, excluding soft-deleted txs
async function buildBudgetLinkMap(
	db: ReturnType<typeof getDb>,
	beIds: string[],
	groupId: string,
): Promise<Record<string, string[]>> {
	const linkMap: Record<string, string[]> = {};
	if (beIds.length === 0) return linkMap;
	const linkRows = await db
		.select({
			budgetEntryId: expenseBudgetLinks.budgetEntryId,
			transactionId: expenseBudgetLinks.transactionId,
		})
		.from(expenseBudgetLinks)
		.innerJoin(
			transactions,
			eq(transactions.transactionId, expenseBudgetLinks.transactionId),
		)
		.where(
			and(
				inArray(expenseBudgetLinks.budgetEntryId, beIds),
				eq(expenseBudgetLinks.groupId, groupId),
				isNull(transactions.deleted),
			),
		);
	for (const row of linkRows) {
		if (!linkMap[row.budgetEntryId]) linkMap[row.budgetEntryId] = [];
		linkMap[row.budgetEntryId].push(row.transactionId);
	}
	return linkMap;
}

// Helper function to get monthly budget data from database
async function getMonthlyBudgetData(
	db: ReturnType<typeof getDb>,
	budgetId: string,
	_groupId: string,
	oldestData: Date,
) {
	return await db
		.select({
			month: sql<number>`CAST(strftime('%m', added_time) AS INTEGER)`.as(
				"month",
			),
			year: sql<number>`CAST(strftime('%Y', added_time) AS INTEGER)`.as("year"),
			currency: budgetEntries.currency,
			amount: sql<number>`SUM(amount)`.as("amount"),
		})
		.from(budgetEntries)
		.where(
			and(
				eq(budgetEntries.budgetId, budgetId),
				isNull(budgetEntries.deleted),
				gte(budgetEntries.addedTime, formatSQLiteTime(oldestData)),
				lt(budgetEntries.amount, 0), // Only negative amounts (expenses)
 sql`NOT EXISTS (SELECT 1 FROM budget_transfer_entries te WHERE te.entry_id=${budgetEntries.budgetEntryId})`,
			),
		)
		.groupBy(
			sql`strftime('%Y', added_time)`,
			sql`strftime('%m', added_time)`,
			budgetEntries.currency,
		)
		.orderBy(
			sql`strftime('%Y', added_time) DESC`,
			sql`strftime('%m', added_time) DESC`,
		);
}

// Helper function to process monthly data and find date range
function processMonthlyDataAndFindRange(
	monthlyData: Array<{
		month: number;
		year: number;
		currency: string;
		amount: number;
	}>,
) {
	const allCurrencies = new Set<string>();
	let oldestDate = new Date();
	const today = new Date();

	monthlyData.forEach((data) => {
		allCurrencies.add(data.currency);
		const dataDate = new Date(data.year, data.month - 1);
		if (dataDate < oldestDate) {
			oldestDate = dataDate;
		}
	});

	// If no data, use a reasonable default (2 years back)
	if (monthlyData.length === 0) {
		oldestDate = new Date();
		oldestDate.setFullYear(oldestDate.getFullYear() - 2);
		allCurrencies.add("USD"); // Default currency if no data
	}

	return { allCurrencies, oldestDate, today };
}

// Helper function to create data map from monthly data
function createDataMap(
	monthlyData: Array<{
		month: number;
		year: number;
		currency: string;
		amount: number;
	}>,
) {
	const dataMap: Record<string, Record<string, number>> = {};
	for (const data of monthlyData) {
		const key = `${data.year}-${data.month}`;
		if (!dataMap[key]) {
			dataMap[key] = {};
		}
		dataMap[key][data.currency] = data.amount;
	}
	return dataMap;
}

// Helper function to generate monthly budgets array
function generateMonthlyBudgets(
	allCurrencies: Set<string>,
	dataMap: Record<string, Record<string, number>>,
	oldestDate: Date,
	today: Date,
) {
	const monthToName = [
		"",
		"January",
		"February",
		"March",
		"April",
		"May",
		"June",
		"July",
		"August",
		"September",
		"October",
		"November",
		"December",
	];

	const monthlyBudgets: Array<{
		month: string;
		year: number;
		amounts: Array<{ currency: string; amount: number }>;
	}> = [];

	const currentDate = new Date(today.getFullYear(), today.getMonth());
	const endDate = new Date(oldestDate.getFullYear(), oldestDate.getMonth());

	while (currentDate >= endDate) {
		const year = currentDate.getFullYear();
		const month = currentDate.getMonth() + 1;
		const key = `${year}-${month}`;

		const amounts: Array<{ currency: string; amount: number }> = [];
		for (const currency of allCurrencies) {
			const amount = dataMap[key]?.[currency] || 0;
			amounts.push({ currency, amount: Math.abs(amount) });
		}

		monthlyBudgets.push({
			month: monthToName[month],
			year: year,
			amounts: amounts,
		});

		currentDate.setMonth(currentDate.getMonth() - 1);
	}

	return monthlyBudgets;
}

// Helper function to calculate rolling averages
function calculateRollingAverages(
	monthlyBudgets: Array<{
		month: string;
		year: number;
		amounts: Array<{ currency: string; amount: number }>;
	}>,
	allCurrencies: Set<string>,
): AverageSpendPeriod[] {
	const rollingAverages: AverageSpendPeriod[] = [];
	const maxMonthsBack = monthlyBudgets.length;
	const periodsToCalculate = Array.from(
		{ length: maxMonthsBack },
		(_, i) => i + 1,
	);

	for (const monthsBack of periodsToCalculate) {
		const periodBudgets = monthlyBudgets.slice(0, monthsBack);
		const currencyTotals: Record<string, number> = {};

		// Initialize all currencies to 0
		for (const currency of allCurrencies) {
			currencyTotals[currency] = 0;
		}

		// Sum up actual spending for each currency
		periodBudgets.forEach((monthData) => {
			monthData.amounts.forEach((amount) => {
				currencyTotals[amount.currency] += Math.abs(amount.amount);
			});
		});

		// Create average entries for each currency
		const currencyAverages: AverageSpendData[] = Array.from(allCurrencies).map(
			(currency) => ({
				currency,
				averageMonthlySpend:
					monthsBack > 0 ? currencyTotals[currency] / monthsBack : 0,
				totalSpend: currencyTotals[currency],
				monthsAnalyzed: monthsBack,
			}),
		);

		// Filter out currencies with 0 total spend
		const filteredAverages = currencyAverages.filter(
			(avg) => avg.totalSpend > 0,
		);

		// If no spending data for this period, add a default entry
		const finalAverages =
			filteredAverages.length > 0
				? filteredAverages
				: [
						{
							currency: Array.from(allCurrencies)[0] || "USD",
							averageMonthlySpend: 0,
							totalSpend: 0,
							monthsAnalyzed: monthsBack,
						},
					];

		rollingAverages.push({
			periodMonths: monthsBack,
			averages: finalAverages,
		});
	}

	return rollingAverages;
}

// Helper function to create budget entry
async function createBudgetEntry(
	budgetRequest: BudgetRequest,
	db: ReturnType<typeof getDb>,
	request: Request,
	env: Env,
) {
	try {
		// Generate unique budget ID using ULID for regular handler
		const budgetId = `bge_${ulid()}`;

		// Use the reusable utility function
		const result = await createBudgetEntryStatements(
			budgetRequest,
			db,
			budgetId,
 undefined, env,
		);

		// Execute all statements in a single batch
		if (result.statements.length > 0) {
			const queries = result.statements.map((stmt) => stmt.query);
			await db.batch([queries[0], ...queries.slice(1)]);
		}

		return createJsonResponse(
			{
				message: "Budget entry created successfully",
			},
			200,
			{},
			request,
			env,
		);
	} catch (error) {
		console.error("Budget creation error:", error);
		const errorMessage =
			error instanceof Error ? error.message : "Unknown error";
		return createErrorResponse(errorMessage, 400, request, env);
	}
}

// Helper function to create user name mapping
function createUserNameMapping(
	usersById: Record<string, typeof user.$inferSelect>,
): Map<string, string> {
	const userIdToName = new Map<string, string>();
	Object.values(usersById).forEach((user) => {
		userIdToName.set(user.id, user.firstName || "Unknown");
	});
	return userIdToName;
}

// Helper function to add balance to result
function addBalanceToResult(
	result: Record<string, Record<string, number>>,
	userName: string,
	currency: string,
	amount: number,
): void {
	if (!result[userName]) {
		result[userName] = {};
	}
	result[userName][currency] = (result[userName][currency] || 0) + amount;
}

// Helper function to process when current user owes someone
function processCurrentUserOwes(
	result: Record<string, Record<string, number>>,
	owedToUserId: string,
	currency: string,
	amount: number,
	currentUserId: string,
	userIdToName: Map<string, string>,
): void {
	const otherUserName = userIdToName.get(owedToUserId);
	if (otherUserName && owedToUserId !== currentUserId) {
		addBalanceToResult(result, otherUserName, currency, -amount);
	}
}

// Helper function to process when someone owes current user
function processSomeoneOwesCurrentUser(
	result: Record<string, Record<string, number>>,
	userId: string,
	currency: string,
	amount: number,
	userIdToName: Map<string, string>,
): void {
	const otherUserName = userIdToName.get(userId);
	if (otherUserName) {
		addBalanceToResult(result, otherUserName, currency, amount);
	}
}

// Type for the balance query result
type BalanceQueryResult = {
	userId: string;
	owedToUserId: string;
	currency: string;
	balance: number;
};

// Helper function to process balance data
function processBalances(
	balances: BalanceQueryResult[],
	currentUserId: string,
	userIdToName: Map<string, string>,
): Record<string, Record<string, number>> {
	const result: Record<string, Record<string, number>> = {};

	for (const balance of balances) {
		const { userId, owedToUserId, currency, balance: amount } = balance;

		if (userId === currentUserId) {
			// Current user owes someone else
			processCurrentUserOwes(
				result,
				owedToUserId,
				currency,
				amount,
				currentUserId,
				userIdToName,
			);
		} else if (owedToUserId === currentUserId) {
			// Someone else owes current user
			processSomeoneOwesCurrentUser(
				result,
				userId,
				currency,
				amount,
				userIdToName,
			);
		}
	}

	return result;
}

// Handle balances
export async function handleBalances(
	request: Request,
	env: Env,
): Promise<Response> {
	if (request.method !== "POST") {
		return createErrorResponse("Method not allowed", 405, request, env);
	}

	return withAuth(request, env, async (session, db) => {
		try {
			if (!session.group) {
				return createErrorResponse("Unauthorized", 401, request, env);
			}

			const balances = await db
				.select({
					userId: userBalances.userId,
					owedToUserId: userBalances.owedToUserId,
					currency: userBalances.currency,
					balance: userBalances.balance,
				})
				.from(userBalances)
				.where(
					and(
						eq(userBalances.groupId, String(session.group.groupid)),
						sql`${userBalances.balance} != 0`,
					),
				);

			// Create user ID to name mapping
			const userIdToName = createUserNameMapping(session.usersById);
			console.log("userIdToName", userIdToName);

			// Transform balances into UserBalancesByUser format
			const result = processBalances(
				balances,
				session.currentUser.id,
				userIdToName,
			);

			// Return empty object if no balances exist
			if (Object.keys(result).length === 0) {
				return createJsonResponse({}, 200, {}, request, env);
			}

			return createJsonResponse(result, 200, {}, request, env);
		} catch (error) {
			console.error("Balances error:", error);
			return createErrorResponse("Internal server error", 500, request, env);
		}
	});
}

// Handle budget creation
export async function handleBudget(
	request: Request,
	env: Env,
): Promise<Response> {
	if (request.method !== "POST") {
		return createErrorResponse("Method not allowed", 405, request, env);
	}
	try {
		return withAuthLite(request, env, async (session, db) => {
			const body = (await request.json()) as BudgetRequest;

			// Validate budget ID using direct database lookup
			if (
				!(await isAuthorizedForBudgetDirect(db, session.user.id, body.budgetId))
			) {
				return createErrorResponse("Unauthorized", 401, request, env);
			}

			// Get user's group ID
			if (!session.currentUser.groupid) {
				return createErrorResponse("User not in a group", 400, request, env);
			}

			// Set currency default
			const budgetRequest: BudgetRequest = {
				...body,
				currency: body.currency || "GBP",
				groupid: String(session.currentUser.groupid),
			};

			return await createBudgetEntry(budgetRequest, db, request, env);
		});
	} catch (error) {
		console.error("Budget creation error:", error);
		return createErrorResponse("Internal server error", 500, request, env);
	}
}

type BudgetEntryRow = typeof budgetEntries.$inferSelect;

async function findLinkedLiveTransactionIds(
	db: ReturnType<typeof getDb>,
	entryId: string,
	groupId: string,
): Promise<string[]> {
	const rows = await db
		.select({ id: expenseBudgetLinks.transactionId })
		.from(expenseBudgetLinks)
		.innerJoin(
			transactions,
			eq(transactions.transactionId, expenseBudgetLinks.transactionId),
		)
		.where(
			and(
				eq(expenseBudgetLinks.budgetEntryId, entryId),
				isNull(transactions.deleted),
				eq(expenseBudgetLinks.groupId, groupId),
			),
		);
	return [...new Set(rows.map((row) => row.id))];
}

async function collectCascadeBudgetEntries(
	db: ReturnType<typeof getDb>,
	entry: BudgetEntryRow,
	linkedTxIds: string[],
	groupId: string,
): Promise<BudgetEntryRow[]> {
	// A split expense can link one transaction to several budget entries.
	// Deleting any linked entry cascades the whole group so no sibling is orphaned.
	const entriesToDelete = new Map<string, BudgetEntryRow>();
	entriesToDelete.set(entry.budgetEntryId, entry);
	if (linkedTxIds.length > 0) {
		const siblingRows = await db
			.select({ entry: budgetEntries })
			.from(budgetEntries)
			.innerJoin(
				expenseBudgetLinks,
				eq(expenseBudgetLinks.budgetEntryId, budgetEntries.budgetEntryId),
			)
			.where(
				and(
					inArray(expenseBudgetLinks.transactionId, linkedTxIds),
					eq(expenseBudgetLinks.groupId, groupId),
					isNull(budgetEntries.deleted),
				),
			);
		for (const row of siblingRows) {
			entriesToDelete.set(row.entry.budgetEntryId, row.entry);
		}
	}
	return [...entriesToDelete.values()];
}

async function hasTransferEntry(
	env: Env,
	entries: BudgetEntryRow[],
): Promise<boolean> {
	if (entries.length === 0) return false;
	const transfer = await env.DB.prepare(
		"SELECT entry_id FROM json_each(?) selected JOIN budget_transfer_entries t ON t.entry_id=selected.value LIMIT 1",
	)
		.bind(JSON.stringify(entries.map((entry) => entry.budgetEntryId)))
		.first();
	return Boolean(transfer);
}

// Handle budget deletion
export async function handleBudgetDelete(
	request: Request,
	env: Env,
): Promise<Response> {
	if (request.method !== "POST") {
		return createErrorResponse("Method not allowed", 405, request, env);
	}
	try {
		return withAuthLite(request, env, async (session, db) => {
			const body = (await request.json()) as BudgetDeleteRequest;

			if(typeof body.id!=="string")return createErrorResponse("Invalid entry",400,request,env);
			const transferResponse=await transferDeleteResponse(request,env,String(session.currentUser.groupid),session.currentUser.id,body.id,body.confirmTransferDeletion===true);if(transferResponse)return transferResponse;
			// Get budget entry to verify ownership and get details for total update
			const budgetEntry = await db
				.select()
				.from(budgetEntries)
				.where(
					and(
						eq(budgetEntries.budgetEntryId, body.id),
						isNull(budgetEntries.deleted),
					),
				)
				.limit(1);

			if (budgetEntry.length === 0) {
				return createErrorResponse("Budget entry not found", 404, request, env);
			}

			const entry = budgetEntry[0];

			// Check authorization using direct database lookup
			if (
				!(await isAuthorizedForBudgetDirect(
					db,
					session.user.id,
					entry.budgetId,
				))
			) {
				return createErrorResponse("Unauthorized", 401, request, env);
			}

			const deletedTime = formatSQLiteTime();
			const groupId = String(session.currentUser.groupid);

			// Find linked, live transactions for cascade soft-delete
			const linkedTxIds = await findLinkedLiveTransactionIds(
				db,
				body.id,
				groupId,
			);
			const entriesToRemove = await collectCascadeBudgetEntries(
				db,
				entry,
				linkedTxIds,
				groupId,
			);
			if (await hasTransferEntry(env, entriesToRemove)) {
				return createErrorResponse(
					"Transfers cannot be deleted through expenses",
					409,
					request,
					env,
				);
			}

			// Prepare Drizzle statements for batch operation
			const deleteBudgetEntries = entriesToRemove.map((removed) =>
				db
					.update(budgetEntries)
					.set({ deleted: deletedTime })
					.where(eq(budgetEntries.budgetEntryId, removed.budgetEntryId)),
			);

			const updateBudgetTotals = entriesToRemove.map((removed) =>
				db
					.update(budgetTotals)
					.set({
						totalAmount: sql`${budgetTotals.totalAmount} - ${removed.amount}`,
						updatedAt: deletedTime,
					})
					.where(
						and(
							eq(budgetTotals.budgetId, removed.budgetId),
							eq(budgetTotals.currency, removed.currency),
						),
					),
			);

			// Soft-delete each linked transaction and its transaction_users as part of the atomic batch
			const deleteLinkedTransactions = linkedTxIds.map((id) =>
				db
					.update(transactions)
					.set({ deleted: deletedTime })
					.where(eq(transactions.transactionId, id)),
			);
			const deleteLinkedTransactionUsers = linkedTxIds.map((id) =>
				db
					.update(transactionUsers)
					.set({ deleted: deletedTime })
					.where(eq(transactionUsers.transactionId, id)),
			);

			// Execute all statements in a single batch
			const statements = [
				...deleteBudgetEntries,
				...updateBudgetTotals,
				...deleteLinkedTransactions,
				...deleteLinkedTransactionUsers,
			];
			await db.batch([statements[0], ...statements.slice(1)]);

			return createJsonResponse(
				{
					message: "Successfully deleted budget entry",
				},
				200,
				{},
				request,
				env,
			);
		});
	} catch (error) {
		console.error("Budget deletion error:", error);
		return createErrorResponse(error instanceof TransferError?error.message:"Internal server error", error instanceof TransferError?error.status:500, request, env);
	}
}

// Handle budget list
export async function handleBudgetList(
	request: Request,
	env: Env,
): Promise<Response> {
	if (request.method !== "POST") {
		return createErrorResponse("Method not allowed", 405, request, env);
	}

	try {
		// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: authorised bounded budget paging shares existing direction/search/category predicates.
		return withAuthLite(request, env, async (session, db) => {
			const body = (await request.json()) as BudgetListRequest;
			const filterError = validateListFilters(body, ["all", "credit", "debit"]);
			if (filterError)
				return createErrorResponse(filterError, 400, request, env);

			// Validate budget ID using direct database lookup
			if (
				!(await isAuthorizedForBudgetDirect(db, session.user.id, body.budgetId))
			) {
				return createErrorResponse("Unauthorized", 401, request, env);
			}



			const currentTime = formatSQLiteTime();
			const pattern = buildLikePattern(body.q);
			const baseConditions = [
				lte(budgetEntries.addedTime, currentTime),
				eq(budgetEntries.budgetId, body.budgetId),
				isNull(budgetEntries.deleted),
				...listFilterConditions(
					body,
					budgetEntries.addedTime,
					budgetEntries.amount,
					budgetEntries.currency,
				),
			];
 const categoryFilter = await categoryFilterCondition(env,String(session.currentUser.groupid),"budget",budgetEntries.budgetEntryId,body.categoryId);
 if(categoryFilter)baseConditions.push(categoryFilter);
			if (body.direction === "credit")
				baseConditions.push(sql`${budgetEntries.amount} > 0`);
			if (body.direction === "debit")
				baseConditions.push(lt(budgetEntries.amount, 0));
			if (pattern) {
				// biome-ignore lint/style/noNonNullAssertion: or() with two defined args always returns SQL
				const filterCondition = or(
					sql`LOWER(${budgetEntries.description}) LIKE LOWER(${pattern}) ESCAPE '\\'`,
					sql`CAST(${budgetEntries.amount} AS TEXT) LIKE ${pattern} ESCAPE '\\'`,
				)!;
				baseConditions.push(filterCondition);
			}
			// Get budget entries using Drizzle
			const budgetEntriesResult = await db
				.select()
				.from(budgetEntries)
				.where(and(...baseConditions))
				.orderBy(
					...listOrder(
						body,
						budgetEntries.addedTime,
						budgetEntries.amount,
						budgetEntries.budgetEntryId,
					),
				)
				.limit(5)
				.offset(body.offset);

			// Build a linkMap: budgetEntryId -> transactionId[] (excluding soft-deleted txs)
			const beIds = budgetEntriesResult.map((b) => b.budgetEntryId);
			const linkMap = await buildBudgetLinkMap(
				db,
				beIds,
				String(session.currentUser.groupid),
			);

			const transferMap=await readTransferInfo(env,String(session.currentUser.groupid),beIds);
			const categoryMap = await readRecordCategories(env,String(session.currentUser.groupid),"budget",beIds);
			// Ensure price field is properly formatted as string and map budgetEntryId to id
			const formattedEntries = budgetEntriesResult.map((entry) => ({
				...entry,
				id: entry.budgetEntryId, // Map budgetEntryId to id for frontend compatibility
				price:
					entry.price ||
					(entry.amount >= 0
						? `+${entry.amount.toFixed(2)}`
						: `${entry.amount.toFixed(2)}`),
				linkedTransactionIds: linkMap[entry.budgetEntryId] ?? [],
 transfer:transferMap.get(entry.budgetEntryId),
 ...categoryMap.get(entry.budgetEntryId),
			}));

			return createJsonResponse(formattedEntries, 200, {}, request, env);
		});
	} catch (error) {
		console.error("Budget list error:", error);
		return createErrorResponse("Internal server error", 500, request, env);
	}
}

// Handle budget monthly aggregations
export async function handleBudgetMonthly(
	request: Request,
	env: Env,
): Promise<Response> {
	if (request.method !== "POST") {
		return createErrorResponse("Method not allowed", 405, request, env);
	}

	try {
		return withAuthLite(request, env, async (session, db) => {
			const body = (await request.json()) as BudgetMonthlyRequest;

			// Validate budget ID using direct database lookup
			if (
				!(await isAuthorizedForBudgetDirect(db, session.user.id, body.budgetId))
			) {
				return createErrorResponse("Unauthorized", 401, request, env);
			}

			const oldestData = new Date();
			oldestData.setFullYear(oldestData.getFullYear() - 2);

			// Get user's group ID
			if (!session.currentUser.groupid) {
				return createErrorResponse("User not in a group", 400, request, env);
			}

			// Get monthly budget data
			const monthlyData = await getMonthlyBudgetData(
				db,
				body.budgetId,
				String(session.currentUser.groupid),
				oldestData,
			);

			// Process the data
			const { allCurrencies, oldestDate, today } =
				processMonthlyDataAndFindRange(monthlyData);

			const dataMap = createDataMap(monthlyData);
			const monthlyBudgets = generateMonthlyBudgets(
				allCurrencies,
				dataMap,
				oldestDate,
				today,
			);

			const averages = calculateRollingAverages(monthlyBudgets, allCurrencies);

			// Return combined response
			const result: BudgetMonthlyResponse = {
				monthlyBudgets,
				averageMonthlySpend: averages,
				periodAnalyzed: {
					startDate: formatSQLiteTime(oldestDate),
					endDate: formatSQLiteTime(today),
				},
			};

			return createJsonResponse(result, 200, {}, request, env);
		});
	} catch (error) {
		console.error("Budget monthly error:", error);
		return createErrorResponse("Internal server error", 500, request, env);
	}
}

// Handle budget total
export async function handleBudgetTotal(
	request: Request,
	env: Env,
): Promise<Response> {
	if (request.method !== "POST") {
		return createErrorResponse("Method not allowed", 405, request, env);
	}

	try {
		return withAuthLite(request, env, async (session, db) => {
			const body = (await request.json()) as BudgetTotalRequest;

			// Validate budget ID using direct database lookup
			if (
				!(await isAuthorizedForBudgetDirect(db, session.user.id, body.budgetId))
			) {
				return createErrorResponse("Unauthorized", 401, request, env);
			}

			// Get user's group ID for the getBudgetTotals call
			if (!session.currentUser.groupid) {
				return createErrorResponse("User not in a group", 400, request, env);
			}

			// Use existing utility function for now (could be migrated to Drizzle later)
			const totals = await getBudgetTotals(
				env,
				String(session.currentUser.groupid),
				body.budgetId,
			);

			return createJsonResponse(totals, 200, {}, request, env);
		});
	} catch (error) {
		console.error("Budget total error:", error);
		return createErrorResponse("Internal server error", 500, request, env);
	}
}
