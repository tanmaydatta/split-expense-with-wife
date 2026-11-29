import { z } from "zod";
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const SpendingReportRequestSchema = z
    .object({
    dateFrom: date,
    dateTo: date,
    currency: z.string().regex(/^[A-Z]{3}$/),
    budgetId: z.string().min(1).max(100).optional(),
})
    .strict();
