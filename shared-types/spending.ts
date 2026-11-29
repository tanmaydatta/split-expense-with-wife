import { z } from "zod";

/**
 * Spending overview report. One currency, one period, inclusive UTC dates.
 * Amounts are positive magnitudes for spend/funded; `left` is signed.
 */
export interface SpendingReportRequest {
	dateFrom: string;
	dateTo: string;
	currency: string;
	budgetId?: string;
}

export interface SpendingCategoryRow {
	id: string | null;
	name: string;
	spend: number;
	share: number;
	previousSpend: number | null;
	count: number;
	excluded: boolean;
}

export interface SpendingMonthRow {
	month: string;
	spend: number;
	byCategory: Record<string, number>;
}

export interface SpendingReportResponse {
	dateFrom: string;
	dateTo: string;
	currency: string;
	budgetId: string | null;
	totals: {
		spend: number;
		funded: number;
		left: number;
		myShare: number;
		householdOnlySpend: number;
		previousSpend: number | null;
		changePct: number | null;
	};
	coverage: {
		categorised: number;
		uncategorised: number;
		count: number;
		toReview?: number;
		lowConfidence?: number;
	};
	categories: SpendingCategoryRow[];
	merchants: Array<{ name: string; spend: number; count: number }>;
	months: SpendingMonthRow[];
	excluded: { spend: number; count: number };
}

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const SpendingReportRequestSchema = z
	.object({
		dateFrom: date,
		dateTo: date,
		currency: z.string().regex(/^[A-Z]{3}$/),
		budgetId: z.string().min(1).max(100).optional(),
	})
	.strict();

export type SpendingReportRequestInput = z.infer<
	typeof SpendingReportRequestSchema
>;
