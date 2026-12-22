import type {
	LedgerListRequest,
	LedgerListResponse,
	RecordCategory,
	UnifiedLedgerRow,
} from "split-expense-shared-types";
import { readRecordCategories } from "../utils/categories";
import { type RawLedgerRow, selectActiveArms } from "../utils/ledger-query";
import {
	createErrorResponse,
	createJsonResponse,
	withAuth,
} from "../utils";


interface TxLinks {
	budgetEntryIds: string[];
	budgetIds: string[];
}

interface DecodedCursor {
	groupId: string;
	timestamp: string;
	id: string;
}

export function decodeCursor(
	cursorStr: string | undefined,
	expectedGroupId: string,
): DecodedCursor | null {
	if (!cursorStr) return null;
	try {
		const json = Buffer.from(cursorStr, "base64").toString("utf-8");
		const parsed = JSON.parse(json);
		if (
			typeof parsed !== "object" ||
			!parsed ||
			parsed.groupId !== expectedGroupId ||
			typeof parsed.timestamp !== "string" ||
			typeof parsed.id !== "string"
		) {
			return null;
		}
		return parsed as DecodedCursor;
	} catch {
		return null;
	}
}

export function encodeCursor(
	groupId: string,
	timestamp: string,
	id: string,
): string {
	const payload: DecodedCursor = { groupId, timestamp, id };
	return Buffer.from(JSON.stringify(payload)).toString("base64");
}

function extractPayer(metadataStr: string | null): string | undefined {
	if (!metadataStr) return undefined;
	try {
		const meta = typeof metadataStr === "string" ? JSON.parse(metadataStr) : metadataStr;
		if (meta?.paidByShares && typeof meta.paidByShares === "object") {
			const payers = Object.entries(meta.paidByShares).filter(([_, amount]) => Number(amount) > 0);
			if (payers.length > 0) return payers[0][0];
		}
	} catch {
		// Ignore JSON parse errors in metadata
	}
	return undefined;
}


async function fetchRawLedgerRows(
	env: Env,
	groupId: string,
	filters: LedgerListRequest,
	cursor: DecodedCursor | null,
	limit: number,
	userId?: string,
): Promise<RawLedgerRow[]> {
	const activeArms = selectActiveArms(groupId, filters, userId);
	if (!activeArms.length) {
		return [];
	}

	const unionQuery = activeArms.map((a) => a.query).join("\n UNION ALL \n");
	let sql = `
		SELECT * FROM (
			${unionQuery}
		) AS unified
		WHERE id IS NOT NULL
	`;
	const params: unknown[] = [];
	for (const arm of activeArms) {
		params.push(...arm.params);
	}

	if (cursor) {
		sql += " AND (timestamp < ? OR (timestamp = ? AND id < ?))";
		params.push(cursor.timestamp, cursor.timestamp, cursor.id);
	}

	sql += " ORDER BY timestamp DESC, id DESC LIMIT ?";
	params.push(limit);

	const res = await env.DB.prepare(sql)
		.bind(...params)
		.all<RawLedgerRow>();

	return res.results || [];
}

async function fetchTxLinksMap(
	env: Env,
	groupId: string,
	txIds: string[],
): Promise<Map<string, TxLinks>> {
	const map = new Map<string, TxLinks>();
	if (!txIds.length) return map;

	const placeholders = txIds.map(() => "?").join(",");
	const linksQuery = `
		SELECT ebl.transaction_id, ebl.budget_entry_id, be.budget_id
		FROM expense_budget_links ebl
		JOIN budget_entries be ON be.budget_entry_id = ebl.budget_entry_id AND be.deleted IS NULL
		WHERE ebl.group_id = ? AND ebl.transaction_id IN (${placeholders})
	`;
	const results = await env.DB.prepare(linksQuery)
		.bind(groupId, ...txIds)
		.all<{ transaction_id: string; budget_entry_id: string; budget_id: string }>();

	for (const link of results.results || []) {
		let entry = map.get(link.transaction_id);
		if (!entry) {
			entry = { budgetEntryIds: [], budgetIds: [] };
			map.set(link.transaction_id, entry);
		}
		if (!entry.budgetEntryIds.includes(link.budget_entry_id)) {
			entry.budgetEntryIds.push(link.budget_entry_id);
		}
		if (!entry.budgetIds.includes(link.budget_id)) {
			entry.budgetIds.push(link.budget_id);
		}
	}
	return map;
}

async function fetchTransferEntriesMap(
	env: Env,
	transferIds: string[],
): Promise<Map<string, string[]>> {
	const map = new Map<string, string[]>();
	if (!transferIds.length) return map;

	const placeholders = transferIds.map(() => "?").join(",");
	const query = `
		SELECT transfer_id, entry_id
		FROM budget_transfer_entries
		WHERE transfer_id IN (${placeholders})
	`;
	const results = await env.DB.prepare(query)
		.bind(...transferIds)
		.all<{ transfer_id: string; entry_id: string }>();

	for (const entry of results.results || []) {
		let list = map.get(entry.transfer_id);
		if (!list) {
			list = [];
			map.set(entry.transfer_id, list);
		}
		list.push(entry.entry_id);
	}
	return map;
}

function buildPurchaseRow(
	raw: RawLedgerRow,
	linksMap: Map<string, TxLinks>,
	expenseCatMap: Map<string, RecordCategory>,
): UnifiedLedgerRow {
	const txId = raw.transaction_id ?? "";
	const links = linksMap.get(txId);
	const cat = expenseCatMap.get(txId);

	return {
		id: raw.id,
		kind: "purchase",
		timestamp: raw.timestamp,
		description: raw.description,
		currency: raw.currency,
		amount: raw.amount,
		transactionId: raw.transaction_id ?? undefined,
		budgetEntryIds: links?.budgetEntryIds ?? [],
		budgetIds: links?.budgetIds ?? [],
		categoryId: cat?.categoryId ?? null,
		categoryName: cat?.categoryName ?? null,
		paidByUserId: extractPayer(raw.metadata),
	};
}

function buildBudgetAdjustmentRow(
	raw: RawLedgerRow,
	budgetCatMap: Map<string, RecordCategory>,
): UnifiedLedgerRow {
	const beId = raw.standalone_budget_entry_id ?? "";
	const cat = budgetCatMap.get(beId);
	const budgetIds = raw.standalone_budget_id ? [raw.standalone_budget_id] : [];

	return {
		id: raw.id,
		kind: "budget_adjustment",
		timestamp: raw.timestamp,
		description: raw.description,
		currency: raw.currency,
		amount: raw.amount,
		budgetEntryIds: beId ? [beId] : [],
		budgetIds,
		categoryId: cat?.categoryId ?? null,
		categoryName: cat?.categoryName ?? null,
	};
}

function buildTransferRow(
	raw: RawLedgerRow,
	transferEntriesMap: Map<string, string[]>,
): UnifiedLedgerRow {
	const transferId = raw.transfer_id ?? "";
	const budgetIds: string[] = [];
	if (raw.source_budget_id) budgetIds.push(raw.source_budget_id);
	if (raw.destination_budget_id && !budgetIds.includes(raw.destination_budget_id)) {
		budgetIds.push(raw.destination_budget_id);
	}

	return {
		id: raw.id,
		kind: "transfer",
		timestamp: raw.timestamp,
		description: raw.description,
		currency: raw.currency,
		amount: raw.amount,
		budgetEntryIds: transferEntriesMap.get(transferId) ?? [],
		budgetIds,
		categoryId: null,
		categoryName: null,
		transferId: raw.transfer_id ?? undefined,
	};
}

function toUnifiedLedgerRow(
	raw: RawLedgerRow,
	txLinksMap: Map<string, TxLinks>,
	transferEntriesMap: Map<string, string[]>,
	expenseCatMap: Map<string, RecordCategory>,
	budgetCatMap: Map<string, RecordCategory>,
): UnifiedLedgerRow {
	if (raw.kind === "purchase") {
		return buildPurchaseRow(raw, txLinksMap, expenseCatMap);
	}
	if (raw.kind === "budget_adjustment") {
		return buildBudgetAdjustmentRow(raw, budgetCatMap);
	}
	return buildTransferRow(raw, transferEntriesMap);
}

async function fetchAndEnrichLedger(
	env: Env,
	groupId: string,
	body: LedgerListRequest,
	cursor: DecodedCursor | null,
	userId?: string,
): Promise<LedgerListResponse> {
	const limit = Math.min(Math.max(body.limit ?? 25, 1), 50);
	const rawRows = await fetchRawLedgerRows(
		env,
		groupId,
		body,
		cursor,
		limit + 1,
		userId,
	);

	const hasMore = rawRows.length > limit;
	const pageRows = hasMore ? rawRows.slice(0, limit) : rawRows;

	const txIds = pageRows
		.filter((r) => r.kind === "purchase" && r.transaction_id)
		.map((r) => r.transaction_id as string);

	const beIds = pageRows
		.filter((r) => r.kind === "budget_adjustment" && r.standalone_budget_entry_id)
		.map((r) => r.standalone_budget_entry_id as string);

	const transferIds = pageRows
		.filter((r) => r.kind === "transfer" && r.transfer_id)
		.map((r) => r.transfer_id as string);

	const [txLinksMap, transferEntriesMap, expenseCatMap, budgetCatMap] = await Promise.all([
		fetchTxLinksMap(env, groupId, txIds),
		fetchTransferEntriesMap(env, transferIds),
		readRecordCategories(env, groupId, "expense", txIds),
		readRecordCategories(env, groupId, "budget", beIds),
	]);

	const rows = pageRows.map((raw) =>
		toUnifiedLedgerRow(raw, txLinksMap, transferEntriesMap, expenseCatMap, budgetCatMap),
	);

	let nextCursor: string | null = null;
	if (hasMore && rows.length > 0) {
		const lastRow = rows[rows.length - 1];
		nextCursor = encodeCursor(groupId, lastRow.timestamp, lastRow.id);
	}

	return { rows, nextCursor };
}

async function parseRequestBody(request: Request): Promise<LedgerListRequest | null> {
	try {
		const text = await request.text();
		return text ? JSON.parse(text) : {};
	} catch {
		return null;
	}
}

export async function handleLedgerList(
	request: Request,
	env: Env,
): Promise<Response> {
	if (request.method !== "POST") {
		return createErrorResponse("Method not allowed", 405, request, env);
	}

	try {
		return withAuth(request, env, async (session, _db) => {
			if (!session.group) {
				return createErrorResponse("Unauthorized", 401, request, env);
			}

			const groupId = String(session.group.groupid);
			const body = await parseRequestBody(request);
			if (!body) {
				return createErrorResponse("Invalid JSON", 400, request, env);
			}

			const cursor = decodeCursor(body.cursor, groupId);
			if (body.cursor && !cursor) {
				return createErrorResponse("Invalid cursor", 400, request, env);
			}

			const response = await fetchAndEnrichLedger(
				env,
				groupId,
				body,
				cursor,
				session.user.id,
			);
			return createJsonResponse(response, 200, {}, request, env);
		});
	} catch (error) {
		console.error("handleLedgerList error:", error);
		return createErrorResponse("Internal server error", 500, request, env);
	}
}
