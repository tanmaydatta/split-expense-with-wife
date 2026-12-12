import type { BudgetEntry, TransactionGetResponse } from "split-expense-shared-types";

type LinkedBudgetPayload = Pick<
	TransactionGetResponse,
	"linkedBudgetEntry" | "linkedBudgetEntries"
>;

/**
 * Normalise the read-side payload into a list of linked budget entries.
 * Falls back to the legacy single-entry field for older worker responses.
 */
export function resolveLinkedBudgetEntries(
	detail?: LinkedBudgetPayload | null,
): BudgetEntry[] {
	if (!detail) return [];
	if (detail.linkedBudgetEntries?.length) return detail.linkedBudgetEntries;
	return detail.linkedBudgetEntry ? [detail.linkedBudgetEntry] : [];
}
