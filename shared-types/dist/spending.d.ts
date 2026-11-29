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
    merchants: Array<{
        name: string;
        spend: number;
        count: number;
    }>;
    months: SpendingMonthRow[];
    excluded: {
        spend: number;
        count: number;
    };
}
export declare const SpendingReportRequestSchema: z.ZodObject<{
    dateFrom: z.ZodString;
    dateTo: z.ZodString;
    currency: z.ZodString;
    budgetId: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export type SpendingReportRequestInput = z.infer<typeof SpendingReportRequestSchema>;
