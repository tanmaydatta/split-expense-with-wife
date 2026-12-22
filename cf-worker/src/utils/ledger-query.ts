import type { LedgerListRequest } from "split-expense-shared-types";

/**
 * The single definition of the unified ledger arms. `handlers/ledger.ts` and
 * the spending report both build their queries from these functions so a
 * purchase, adjustment or transfer can never mean two different things.
 */
export interface RawLedgerRow {
	id: string;
	kind: "purchase" | "budget_adjustment" | "transfer";
	timestamp: string;
	description: string;
	currency: string;
	amount: number;
	transaction_id: string | null;
	transfer_id: string | null;
	standalone_budget_entry_id: string | null;
	standalone_budget_id: string | null;
	source_budget_id: string | null;
	destination_budget_id: string | null;
	metadata: string | null;
}

/** Exclusive upper bound for an inclusive YYYY-MM-DD date. */
function nextDay(value: string): string {
	const date = new Date(`${value}T00:00:00.000Z`);
	date.setUTCDate(date.getUTCDate() + 1);
	return date.toISOString().slice(0, 10);
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one bounded arm builder composes optional purchase filters.
export function buildPurchaseArm(
	groupId: string,
	f: LedgerListRequest,
	userId?: string,
) {
	let sql = `
		SELECT
			'tx:' || t.transaction_id AS id,
			'purchase' AS kind,
			t.created_at AS timestamp,
			t.description AS description,
			t.currency AS currency,
			-t.amount AS amount,
			t.transaction_id AS transaction_id,
			NULL AS transfer_id,
			NULL AS standalone_budget_entry_id,
			NULL AS standalone_budget_id,
			NULL AS source_budget_id,
			NULL AS destination_budget_id,
			t.metadata AS metadata
		FROM transactions t
		WHERE t.group_id = ? AND t.deleted IS NULL
	`;
	const params: unknown[] = [groupId];

	if (f.currency) {
		sql += " AND t.currency = ?";
		params.push(f.currency);
	}
	if (f.q) {
		sql += " AND LOWER(t.description) LIKE ?";
		params.push(`%${f.q.toLowerCase()}%`);
	}
	if (f.dateFrom) {
		sql += " AND t.created_at >= ?";
		params.push(f.dateFrom);
	}
	if (f.dateTo) {
		sql += " AND t.created_at < ?";
		params.push(nextDay(f.dateTo));
	}
	if (f.budgetId) {
		sql += " AND t.transaction_id IN (SELECT ebl.transaction_id FROM expense_budget_links ebl JOIN budget_entries be ON be.budget_entry_id = ebl.budget_entry_id WHERE ebl.group_id = ? AND be.budget_id = ?)";
		params.push(groupId, f.budgetId);
	}
	if (f.direction && f.direction !== "all" && userId) {
		const net = `(SELECT ROUND(COALESCE(SUM(CASE WHEN tu.owed_to_user_id = ? THEN tu.amount ELSE 0 END - CASE WHEN tu.user_id = ? THEN tu.amount ELSE 0 END), 0), 2) FROM transaction_users tu WHERE tu.transaction_id = t.transaction_id AND tu.group_id = t.group_id AND tu.deleted IS NULL)`;
		const operator =
			f.direction === "owed" ? ">" : f.direction === "owe" ? "<" : "=";
		sql += ` AND ${net} ${operator} 0`;
		params.push(userId, userId);
	}
	if (f.categoryId) {
		if (f.categoryId === "uncategorised") {
			sql +=
				" AND NOT EXISTS (SELECT 1 FROM record_categories rc JOIN group_categories c ON c.group_id = rc.group_id AND c.id = rc.category_id WHERE rc.group_id = ? AND rc.record_kind = 'expense' AND rc.record_id = t.transaction_id)";
			params.push(groupId);
		} else {
			sql +=
				" AND t.transaction_id IN (SELECT record_id FROM record_categories WHERE group_id = ? AND record_kind = 'expense' AND category_id = ?)";
			params.push(groupId, f.categoryId);
		}
	}

	return { query: sql, params };
}

export function buildBudgetAdjustmentArm(
	groupId: string,
	f: LedgerListRequest,
) {
	let sql = `
		SELECT
			'be:' || be.budget_entry_id AS id,
			'budget_adjustment' AS kind,
			be.added_time AS timestamp,
			be.description AS description,
			be.currency AS currency,
			be.amount AS amount,
			NULL AS transaction_id,
			NULL AS transfer_id,
			be.budget_entry_id AS standalone_budget_entry_id,
			be.budget_id AS standalone_budget_id,
			NULL AS source_budget_id,
			NULL AS destination_budget_id,
			NULL AS metadata
		FROM budget_entries be
		JOIN group_budgets gb ON gb.id = be.budget_id
		WHERE gb.group_id = ? AND be.deleted IS NULL
			AND be.budget_entry_id NOT IN (SELECT budget_entry_id FROM expense_budget_links WHERE group_id = ?)
			AND be.budget_entry_id NOT IN (SELECT entry_id FROM budget_transfer_entries)
	`;
	const params: unknown[] = [groupId, groupId];

	if (f.currency) {
		sql += " AND be.currency = ?";
		params.push(f.currency);
	}
	if (f.q) {
		sql += " AND LOWER(be.description) LIKE ?";
		params.push(`%${f.q.toLowerCase()}%`);
	}
	if (f.dateFrom) {
		sql += " AND be.added_time >= ?";
		params.push(f.dateFrom);
	}
	if (f.dateTo) {
		sql += " AND be.added_time < ?";
		params.push(nextDay(f.dateTo));
	}
	if (f.budgetId) {
		sql += " AND be.budget_id = ?";
		params.push(f.budgetId);
	}
	if (f.spendingOnly) {
		sql += " AND be.amount < 0";
	}
	if (f.categoryId) {
		if (f.categoryId === "uncategorised") {
			sql +=
				" AND NOT EXISTS (SELECT 1 FROM record_categories rc JOIN group_categories c ON c.group_id = rc.group_id AND c.id = rc.category_id WHERE rc.group_id = ? AND rc.record_kind = 'budget' AND rc.record_id = be.budget_entry_id)";
			params.push(groupId);
		} else {
			sql +=
				" AND be.budget_entry_id IN (SELECT record_id FROM record_categories WHERE group_id = ? AND record_kind = 'budget' AND category_id = ?)";
			params.push(groupId, f.categoryId);
		}
	}

	return { query: sql, params };
}

export function buildTransferArm(groupId: string, f: LedgerListRequest) {
	let sql = `
		SELECT
			'transfer:' || bt.id AS id,
			'transfer' AS kind,
			bt.added_time AS timestamp,
			CASE WHEN bt.note != '' THEN bt.note ELSE 'Transfer' END AS description,
			bt.currency AS currency,
			bt.amount AS amount,
			NULL AS transaction_id,
			bt.id AS transfer_id,
			NULL AS standalone_budget_entry_id,
			NULL AS standalone_budget_id,
			bt.source_budget_id AS source_budget_id,
			bt.destination_budget_id AS destination_budget_id,
			NULL AS metadata
		FROM budget_transfers bt
		WHERE bt.group_id = ? AND bt.deleted IS NULL
	`;
	const params: unknown[] = [groupId];

	if (f.currency) {
		sql += " AND bt.currency = ?";
		params.push(f.currency);
	}
	if (f.q) {
		sql +=
			" AND LOWER(CASE WHEN bt.note != '' THEN bt.note ELSE 'Transfer' END) LIKE ?";
		params.push(`%${f.q.toLowerCase()}%`);
	}
	if (f.dateFrom) {
		sql += " AND bt.added_time >= ?";
		params.push(f.dateFrom);
	}
	if (f.dateTo) {
		sql += " AND bt.added_time < ?";
		params.push(nextDay(f.dateTo));
	}
	if (f.budgetId) {
		sql += " AND (bt.source_budget_id = ? OR bt.destination_budget_id = ?)";
		params.push(f.budgetId, f.budgetId);
	}

	return { query: sql, params };
}

export function selectActiveArms(
	groupId: string,
	f: LedgerListRequest,
	userId?: string,
) {
	const arms: Array<{ query: string; params: unknown[] }> = [];
	const netShareOnly = Boolean(f.direction && f.direction !== "all");

	if (!f.kinds || f.kinds.includes("purchase")) {
		arms.push(buildPurchaseArm(groupId, f, userId));
	}
	if (
		!netShareOnly &&
		(!f.kinds || f.kinds.includes("budget_adjustment"))
	) {
		arms.push(buildBudgetAdjustmentArm(groupId, f));
	}
	if (
		!netShareOnly &&
		!f.categoryId &&
		!f.spendingOnly &&
		(!f.kinds || f.kinds.includes("transfer"))
	) {
		arms.push(buildTransferArm(groupId, f));
	}

	return arms;
}
