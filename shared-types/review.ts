import { z } from "zod";
import { SpendingReportRequestSchema } from "./spending";

export type ReviewState = "trusted" | "suggested" | "needs_review";

export interface SpendingReviewRow {
	recordKind: "expense" | "budget";
	recordId: string;
	date: string;
	description: string;
	amount: number;
	currency: string;
	categoryId: string | null;
	categoryName: string | null;
	source: string;
	confidence: number | null;
	reviewState: ReviewState;
	version: number;
}

export interface SpendingReviewResponse {
	rows: SpendingReviewRow[];
	total: number;
	toReviewAmount: number;
}

export const SpendingReviewRequestSchema = SpendingReportRequestSchema;
export type SpendingReviewRequest = z.infer<typeof SpendingReviewRequestSchema>;
