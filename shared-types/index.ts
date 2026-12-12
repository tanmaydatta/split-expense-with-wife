// Shared types for both frontend and backend
// These types ensure consistency across API requests and responses

import type { LedgerListRequest, LedgerListResponse } from "./ledger";
import type {
	SpendingReportRequest,
	SpendingReportResponse,
} from "./spending";
import type {
	SpendingReviewRequest,
	SpendingReviewResponse,
} from "./review";
export * from "./ledger";
export * from "./spending";
export * from "./review";

export type UserFromAuth = {
	firstName: string;
	id: string;
};

// User and authentication types
export interface User {
	Id: string;
	username?: string | null;
	FirstName: string | null;
	LastName?: string | null;
	groupid: string | null;
	password?: string; // Only used in login
}

export interface Group {
	groupid: string;
	budgets: string; // JSON string
	userids: string; // JSON string
	metadata: string; // JSON string
}

// New budget structure from the group_budgets table
export interface GroupBudgetData {
	id: string;
	budgetName: string;
	description: string | null;
}

export type RecordKind = "expense" | "budget";
export type CategorySource = "manual" | "linked" | "scheduled" | "rule" | "provider" | "ai" | "uncategorised";
export interface RecordCategory {
 categoryId?: string | null;
 categoryName?: string | null;
 categorySource?: CategorySource;
 categoryVersion?: number;
}
export interface GroupCategory { id: string; name: string; slug?: string | null; archivedAt?: string | null; excludeFromInsights?: boolean; }

// Budget types
export interface BudgetTransferInfo { id: string; role: "source" | "destination"; otherBudgetId: string; otherBudgetName: string; otherBudgetArchived: boolean; otherEntryId: string; }
export interface BudgetTransferRequest { requestId: string; sourceBudgetId: string; destinationBudgetId: string; amount: number; currency: string; date: string; note?: string; }
export interface BudgetTransferResponse { message: string; transferId: string; sourceEntryId: string; destinationEntryId: string; deleted: boolean; }
export interface BudgetEntry extends RecordCategory {
 transfer?: BudgetTransferInfo;
	id: string;
	description: string;
	addedTime: string; // ISO string format
	price: string;
	amount: number;
	name: string;
	deleted?: string; // ISO string format
	groupid: string;
	currency: string;
	linkedTransactionIds?: string[]; // populated by /budget_list and /budget_entry_get
}

// One slice of a single transaction charged to one budget.
// `amount` is signed like `BudgetEntry.amount` (negative for a debit, positive for a credit).
export interface BudgetAllocation {
	budgetId: string;
	amount: number;
}

// Transaction types
export interface Transaction extends RecordCategory {
	description: string;
	amount: number;
	created_at: string; // ISO string format
	metadata: string; // JSON string
	currency: string;
	transaction_id: string;
	group_id: string;
	deleted?: string; // ISO string format
	linkedBudgetEntryIds?: string[]; // populated by /transactions_list and /transaction_get
}

export interface TransactionUser {
	transaction_id: string;
	user_id: string;
	amount: number;
	owed_to_user_id: string;
	group_id: string;
	currency: string;
	deleted?: string; // ISO string format
	first_name?: string; // User's first name for display
}

// Parsed metadata types
export interface GroupMetadata {
	defaultShare: Record<string, number>;
	defaultCurrency: string;
}

export interface TransactionMetadata {
	paidByShares: Record<string, number>;
	owedAmounts: Record<string, number>;
	owedToAmounts: Record<string, number>;
}

// API Request types
export interface LoginRequest {
	username: string;
	password: string;
}

export interface BudgetRequest {
 categoryId?: string | null;
	amount: number;
	description: string;
	budgetId: string;
	groupid: string;
	currency: string;
}

export interface FinanceListFilters {
 categoryId?: string;
	q?: string;
	dateFrom?: string; // inclusive UTC calendar date
	dateTo?: string; // inclusive UTC calendar date
	minAmount?: number; // absolute original-currency total
	maxAmount?: number;
	currency?: string;
	sort?: "newest" | "oldest" | "amount-asc" | "amount-desc";
}

export interface BudgetListRequest extends FinanceListFilters {
	direction?: "all" | "credit" | "debit";
	offset: number;
	budgetId: string;
	q?: string; // optional case-insensitive substring filter on description or stringified amount
}

export interface BudgetTotalRequest {
	budgetId: string;
}

export interface BudgetDeleteRequest {
 confirmTransferDeletion?: boolean;
	id: string;
}

export interface BudgetMonthlyRequest {
	budgetId: string;
	timeRange?: "6M" | "1Y" | "2Y" | "All";
	currency?: string;
}

export interface SplitRequest {
 categoryId?: string | null;
	amount: number;
	description: string;
	paidByShares: Record<string, number>;
	splitPctShares: Record<string, number>;
	currency: string;
}

export interface SplitNewRequest {
 categoryId?: string | null;
	amount: number;
	description: string;
	paidByShares: Record<string, number>;
	splitPctShares: Record<string, number>;
	currency: string;
}

export interface SplitDeleteRequest {
	id: string;
}

export interface TransactionsListRequest extends FinanceListFilters {
	direction?: "all" | "owed" | "owe" | "zero";
	offset: number;
	q?: string; // optional case-insensitive substring filter on description or stringified amount
}

// API Response types
export interface LoginResponse {
	username: string;
	groupId: string;
	budgets: string[];
	users: User[];
	userids: string[];
	metadata: GroupMetadata;
	userId: string;
	token: string;
	currencies: string[];
}

export interface MonthlyAmount {
	currency: string;
	amount: number;
}

export interface MonthlyBudget {
	month: string;
	year: number;
	amounts: MonthlyAmount[];
}

export interface AverageSpendData {
	currency: string;
	averageMonthlySpend: number;
	totalSpend: number;
	monthsAnalyzed: number;
}

export interface AverageSpendPeriod {
	periodMonths: number;
	averages: AverageSpendData[];
}

export interface BudgetMonthlyResponse {
	monthlyBudgets: MonthlyBudget[];
	averageMonthlySpend: AverageSpendPeriod[];
	periodAnalyzed: {
		startDate: string;
		endDate: string;
	};
}

export interface TransactionsListResponse {
	transactions: Transaction[];
	transactionDetails: Record<string, TransactionUser[]>;
}

export interface DashboardSubmitRequest {
 categoryVersions?:Record<string,number>;
 categoryId?: string | null;
	bankSource?: { bankTransactionId: string; sourceVersion: number };
	expense?: {
		amount: number;
		description: string;
		paidByShares: Record<string, number>;
		splitPctShares: Record<string, number>;
		currency: string;
	};
	budget?: {
		amount: number;
		description: string;
		budgetId: string;
		currency: string;
	};
	// Multi-budget split: charge the same expense across two or more budgets.
	// Mutually exclusive with `budget`, and only valid when `expense` is present.
	budgets?: BudgetAllocation[];
}

export interface DashboardSubmitResponse {
	message: string;
	transactionId?: string;
	budgetEntryId?: string;
	linkId?: string;
	// Populated by multi-budget submits: one entry per `budgets[]` allocation, in request order.
	budgetEntryIds?: string[];
	linkIds?: string[];
}

export interface TransactionGetRequest {
	id: string;
}

export interface TransactionGetResponse {
	transaction: Transaction;
	transactionUsers: TransactionUser[];
	linkedBudgetEntry?: BudgetEntry;
	// Populated when the transaction is split across multiple budgets.
	linkedBudgetEntries?: BudgetEntry[];
}

export interface BudgetEntryGetRequest {
	id: string;
}

export interface BudgetEntryGetResponse {
	budgetEntry: BudgetEntry;
	linkedTransaction?: Transaction;
	linkedTransactionUsers?: TransactionUser[];
}

export interface TransactionBalances {
	user_id: string;
	amount: number;
	owed_to_user_id: string;
	currency: string;
}

// Generic API response wrapper
export interface ApiResponse<T = any> {
	success: boolean;
	data?: T;
	error?: string;
}

export interface ErrorResponse {
	error: string;
	statusCode: number;
}

// Frontend-specific types (extending the backend types)
export interface FrontendTransaction extends RecordCategory {
	transactionId: string;
	description: string;
	totalAmount: number;
	date: string;
	amountOwed: Record<string, number>;
	paidBy: Record<string, number>;
	owedTo: Record<string, number>;
	totalOwed: number;
	currency: string;
	linkedBudgetEntryIds?: string[]; // forwarded from /transactions_list
}

export interface FrontendUser {
	Id: string;
	Name: string;
}

// Budget display types
export interface BudgetDisplayEntry {
	id: string;
	date: string;
	description: string;
	amount: string;
	deleted?: string;
	currency: string;
}

export interface BudgetTotal {
	currency: string;
	amount: number;
}

// Settings/Group management types
export interface GroupDetailsResponse {
	groupid: string;
	groupName: string;
	budgets: GroupBudgetData[];
	metadata: GroupMetadata;
	users: User[];
}

export interface UpdateGroupMetadataRequest {
	groupid: string;
	defaultShare?: Record<string, number>;
	defaultCurrency?: string;
	groupName?: string;
	budgets?: GroupBudgetData[];
}

export interface UpdateGroupMetadataResponse {
	message: string;
	metadata: GroupMetadata;
}

// Better-auth and session types (matching actual schema)
export interface AuthenticatedUser {
	id: string;
	name: string;
	email: string;
	emailVerified: boolean;
	image: string | null;
	createdAt: Date;
	updatedAt: Date;
	username: string | null;
	displayUsername: string | null;
	groupid: string | null;
	firstName: string;
	lastName: string;
}

export interface BetterAuthSession {
	id: string;
	expiresAt: Date;
	token: string;
	createdAt: Date;
	updatedAt: Date;
	ipAddress: string | null;
	userAgent: string | null;
	userId: string;
}

export interface EnrichedSessionExtra {
	currentUser: AuthenticatedUser;
	usersById: Record<string, AuthenticatedUser>;
	group: ParsedGroupData | null; // Already parsed in backend
	currencies?: string[];
}

export interface FullAuthSession {
	user: AuthenticatedUser;
	session: BetterAuthSession;
	extra: EnrichedSessionExtra;
}

// Parsed group data for frontend use (same structure as backend ParsedGroup)
export interface ParsedGroupData {
	groupid: string;
	budgets: GroupBudgetData[];
	userids: string[];
	metadata: GroupMetadata;
}

// Redux store state type
export interface ReduxState {
	value: FullAuthSession | null;
}

// Dashboard component types
export interface DashboardUser {
	FirstName: string;
	Id: string;
	percentage?: number;
}

// API endpoint types for type-safe API calls
export interface ApiEndpoints {
	"/ledger_list": {
		request: LedgerListRequest;
		response: LedgerListResponse;
	};
	"/spending_report": {
		request: SpendingReportRequest;
		response: SpendingReportResponse;
	};
	"/spending_review": {
		request: SpendingReviewRequest;
		response: SpendingReviewResponse;
	};
 "/category-insights": {request: CategoryInsightsRequest; response: CategoryInsightsResponse};
	"/bills": { request: BillCreateInput; response: { id: string } };
	"/bills/month": { request: { month: string }; response: BillMonthResponse };
	"/bills/scheduled-options": { request: {}; response: BillScheduledOption[] };
	"/bills/update": { request: BillUpdateInput; response: { message: string } };
	"/bills/delete": { request: { id: string }; response: { message: string } };
	"/bills/payment": { request: BillPaymentInput; response: { message: string; transactionId?: string; budgetEntryId?: string } };
	"/bills/reminders": { request: {}; response: BillReminderView[] };
	"/bills/reminders/read": { request: { id: string }; response: { message: string } };
	"/login": {
		request: LoginRequest;
		response: LoginResponse;
	};
	"/budget": {
		request: BudgetRequest;
		response: { message: string };
	};

	"/budget-transfer": { request: BudgetTransferRequest; response: BudgetTransferResponse; };
	"/budget_list": {
		request: BudgetListRequest;
		response: BudgetEntry[];
	};
	"/budget_total": {
		request: BudgetTotalRequest;
		response: BudgetTotal[];
	};
	"/budget_delete": {
		request: BudgetDeleteRequest;
		response: { message: string };
	};
	"/budget_monthly": {
		request: BudgetMonthlyRequest;
		response: BudgetMonthlyResponse;
	};
	"/split_new": {
		request: SplitNewRequest;
		response: { message: string; transactionId: string };
	};
	"/split_delete": {
		request: SplitDeleteRequest;
		response: { message: string };
	};
	"/transactions_list": {
		request: TransactionsListRequest;
		response: TransactionsListResponse;
	};
	"/dashboard_submit": {
		request: DashboardSubmitRequest;
		response: DashboardSubmitResponse;
	};
	"/transaction_get": {
		request: TransactionGetRequest;
		response: TransactionGetResponse;
	};
	"/budget_entry_get": {
		request: BudgetEntryGetRequest;
		response: BudgetEntryGetResponse;
	};
	"/balances": {
		request: {};
		response: Record<string, Record<string, number>>;
	};
	"/logout": {
		request: {};
		response: { message: string };
	};
	"/budget/rename": {
		request: RenameBudgetRequest;
		response: GroupBudgetData;
	};
	"/group/details": {
		request: {};
		response: GroupDetailsResponse;
	};
	"/group/metadata": {
		request: UpdateGroupMetadataRequest;
		response: UpdateGroupMetadataResponse;
	};
	"/scheduled-actions": {
		request: CreateScheduledActionRequest;
		response: { message: string; id: string };
	};
	"/scheduled-actions/list": {
		request: ScheduledActionListRequest;
		response: ScheduledActionListResponse;
	};
	"/scheduled-actions/update": {
		request: UpdateScheduledActionRequest;
		response: { message: string };
	};
	"/scheduled-actions/delete": {
		request: ScheduledActionDeleteRequest;
		response: { message: string };
	};
	"/scheduled-actions/history": {
		request: ScheduledActionHistoryListRequest;
		response: ScheduledActionHistoryListResponse;
	};
	"/scheduled-actions/run": {
		request: { id: string };
		response: { message: string; workflowInstanceId: string };
	};
}

// Type-safe API client interface
export interface TypedApiClient {
	post<K extends keyof ApiEndpoints>(
		endpoint: K,
		data: ApiEndpoints[K]["request"],
	): Promise<ApiEndpoints[K]["response"]>;
	get<K extends keyof ApiEndpoints>(
		endpoint: K,
		options?: { queryParams?: Record<string, string> },
	): Promise<ApiEndpoints[K]["response"]>;
}

// Constants
export const CURRENCIES = [
	"USD",
	"EUR",
	"GBP",
	"INR",
	"CAD",
	"AUD",
	"JPY",
	"CHF",
	"CNY",
	"SGD",
] as const;

const BillDateSchema = z.iso.date();
export const BillCreateSchema = z.object({
	title: z.string().trim().min(2).max(100),
	amountMinor: z.number().int().positive().max(1_000_000_000),
	currency: z.enum(CURRENCIES),
	firstDueDate: BillDateSchema,
	recurrence: z.enum(["once", "daily", "weekly", "monthly"]),
	payerUserId: z.string().min(1),
	splitBasisPoints: z.record(z.string(), z.number().int().min(0).max(10_000)),
	scheduledActionId: z.string().min(1).nullable().optional(),
	scheduledBudgetActionId: z.string().min(1).nullable().optional(),
}).refine((value) => Object.values(value.splitBasisPoints).reduce((sum, share) => sum + share, 0) === 10_000, {
	message: "Split shares must total 100%",
	path: ["splitBasisPoints"],
});
export const BillUpdateSchema = z.object({
	id: z.string().min(1),
	title: z.string().trim().min(2).max(100).optional(),
	amountMinor: z.number().int().positive().max(1_000_000_000).optional(),
	currency: z.enum(CURRENCIES).optional(),
	firstDueDate: BillDateSchema.optional(),
	recurrence: z.enum(["once", "daily", "weekly", "monthly"]).optional(),
	payerUserId: z.string().min(1).optional(),
	splitBasisPoints: z.record(z.string(), z.number().int().min(0).max(10_000)).optional(),
	scheduledActionId: z.string().min(1).nullable().optional(),
	scheduledBudgetActionId: z.string().min(1).nullable().optional(),
	isActive: z.boolean().optional(),
}).refine((value) => !value.splitBasisPoints || Object.values(value.splitBasisPoints).reduce((sum, share) => sum + share, 0) === 10_000, {
	message: "Split shares must total 100%",
	path: ["splitBasisPoints"],
});
export const BillMonthQuerySchema = z.object({
	month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
});
export const BillPaymentSchema = z.object({
 categoryId: z.string().min(1).max(200).nullable().optional(),
	occurrenceId: z.string().min(1),
	paid: z.boolean(),
	linkedTransactionId: z.string().min(1).optional(),
	createExpense: z.boolean().optional(),
	budgetId: z.string().min(1).optional(),
}).superRefine((value, ctx) => {
	if (!value.paid && (value.linkedTransactionId || value.createExpense || value.budgetId)) ctx.addIssue({ code: "custom", message: "Payment options require paid=true" });
	if (value.linkedTransactionId && value.createExpense) ctx.addIssue({ code: "custom", message: "Choose an existing expense or create a new one" });
	if (value.budgetId && !value.createExpense) ctx.addIssue({ code: "custom", message: "Budget debit requires a new expense" });
});
export const BillIdSchema = z.object({ id: z.string().min(1) });
export type BillCreateInput = z.infer<typeof BillCreateSchema>;
export type BillUpdateInput = z.infer<typeof BillUpdateSchema>;
export type BillPaymentInput = z.infer<typeof BillPaymentSchema>;

// Types
export type Currency = (typeof CURRENCIES)[number];

// Bill amounts use integer minor units. Due dates are calendar dates in UTC.
export type BillRecurrence = "once" | "daily" | "weekly" | "monthly";
export interface BillPlan {
	id: string;
	title: string;
	amountMinor: number;
	currency: Currency;
	firstDueDate: string;
	recurrence: BillRecurrence;
	payerUserId: string;
	splitBasisPoints: Record<string, number>;
	isActive: boolean;
	scheduledActionId: string | null;
	scheduledBudgetActionId: string | null;
}
export interface BillOccurrenceView {
	id: string;
	billId: string;
	title: string;
	dueDate: string;
	amountMinor: number;
	currency: Currency;
	payerUserId: string;
	splitBasisPoints: Record<string, number>;
	paidAt: string | null;
	linkedTransactionId: string | null;
	scheduledTransactionId: string | null;
	scheduledBudgetEntryId: string | null;
}
export interface BillMonthResponse {
	month: string;
	bills: BillPlan[];
	occurrences: BillOccurrenceView[];
	summary: Array<{
		currency: Currency;
		plannedMinor: number;
		dueMinor: number;
		paidMinor: number;
		sharesByUserMinor: Record<string, number>;
		plannedOwedByUserMinor: Record<string, number>;
	}>;
}
export interface BillScheduledOption {
	id: string;
	actionType: "add_expense" | "add_budget";
	description: string;
	amount: number;
	currency: string;
	frequency: "daily" | "weekly" | "monthly";
	startDate: string;
	payerUserId?: string;
	splitPctShares?: Record<string, number>;
	budgetId?: string;
	budgetType?: "Credit" | "Debit";
	isActive: boolean;
}
export interface BillReminderView {
	id: string;
	occurrenceId: string;
	userId: string;
	kind: "upcoming" | "overdue";
	createdAt: string;
	readAt: string | null;
	title: string;
	dueDate: string;
}

export const RenameBudgetRequestSchema = z.object({
	budgetId: z.string().min(1),
	budgetName: z
		.string()
		.trim()
		.min(1, "Budget name cannot be empty")
		.max(60, "Budget name cannot exceed 60 characters")
		.regex(
			/^[a-zA-Z0-9\s\-_]+$/,
			"Use letters, numbers, spaces, hyphens, or underscores",
		),
});
export type RenameBudgetRequest = z.infer<typeof RenameBudgetRequestSchema>;

// Group Budget Data Schema
export const GroupBudgetDataSchema = z.object({
	id: z.string().min(1),
	budgetName: z
		.string()
		.min(1, "Budget name cannot be empty")
		.max(60, "Budget name cannot exceed 60 characters")
		.regex(
			/^[a-zA-Z0-9\s\-_]+$/,
			"Budget names can only contain letters, numbers, spaces, hyphens, and underscores",
		)
		.transform((name) => name.trim()),
	description: z.string().nullable().optional(),
});

// Update Group Metadata Request Schema
export const UpdateGroupMetadataRequestSchema = z
	.object({
		groupid: z.union([z.string(), z.number()]).transform((val) => String(val)),
		defaultShare: z
			.record(z.string(), z.number())
			.refine(
				(shares) => {
					const values = Object.values(shares);
					return values.every((v) => v >= 0);
				},
				{ message: "Default share percentages must be positive" },
			)
			.refine(
				(shares) => {
					const total = Object.values(shares).reduce((sum, p) => sum + p, 0);
					return Math.abs(total - 100) <= 0.001;
				},
				{ message: "Default share percentages must add up to 100%" },
			)
			.optional(),
		defaultCurrency: z
			.enum(CURRENCIES as readonly [string, ...string[]])
			.optional(),
		groupName: z
			.string()
			.transform((name) => name.trim())
			.refine((name) => name.length >= 1, {
				message: "Group name cannot be empty",
			})
			.optional(),
		budgets: z
			.array(GroupBudgetDataSchema)
			.refine(
				(budgets) => {
					const names = budgets.map((b) => b.budgetName.toLowerCase());
					return names.length === new Set(names).size;
				},
				{ message: "Budget names must be unique" },
			)
			.optional(),
	})
	.refine(
		(data) => {
			// Ensure at least one field is being updated
			const hasChanges =
				data.defaultShare !== undefined ||
				data.defaultCurrency !== undefined ||
				data.groupName !== undefined ||
				data.budgets !== undefined;
			return hasChanges;
		},
		{ message: "No changes provided" },
	);

// Scheduled Actions Types
export type ScheduledActionFrequency = "daily" | "weekly" | "monthly";
export type ScheduledActionType = "add_expense" | "add_budget";

// Scheduled Actions Response Types
export type CreateScheduledActionResponse = { message: string; id: string };
export type UpdateScheduledActionResponse = { message: string };
export type DeleteScheduledActionResponse = { message: string };
export type ScheduledActionErrorResponse = { error: string };

// Scheduled Action JSON Types
export type ScheduledActionData = AddExpenseActionData | AddBudgetActionData;

export type ScheduledActionResultData = {
	message: string;
	transactionId?: string;
	budgetEntryId?: string;
} | null;

// Action-specific data types
export interface AddExpenseActionData {
 categoryId?: string | null;
	amount: number;
	description: string;
	currency: string; // Will be validated against supported currencies
	paidByUserId: string; // Which user paid for the expense
	splitPctShares: Record<string, number>; // userId -> percentage (must sum to 100)
}

export interface AddBudgetActionData {
 categoryId?: string | null;
	amount: number;
	description: string;
	budgetId: string; // Budget ID from group_budgets table
	currency: string; // Will be validated against supported currencies
	type: "Credit" | "Debit"; // Credit adds to budget, Debit subtracts from budget
}

// Base scheduled action
export interface ScheduledAction {
	id: string;
	userId: string;
	actionType: ScheduledActionType;
	frequency: ScheduledActionFrequency;
	startDate: string; // ISO date
	isActive: boolean;
	actionData: AddExpenseActionData | AddBudgetActionData;
	lastExecutedAt?: string;
	nextExecutionDate: string;
	createdAt: string;
	updatedAt: string;
}

// API request/response types
export interface CreateScheduledActionRequest {
	actionType: ScheduledActionType;
	frequency: ScheduledActionFrequency;
	startDate: string;
	actionData: AddExpenseActionData | AddBudgetActionData;
}

export interface UpdateScheduledActionRequest {
	id: string;
	isActive?: boolean;
	frequency?: ScheduledActionFrequency;
	actionData?: AddExpenseActionData | AddBudgetActionData;
	// New: allow explicitly setting the next run date
	nextExecutionDate?: string; // ISO date YYYY-MM-DD
	// New: convenience flag to skip the next run (advance by one period)
	skipNext?: boolean;
}

export interface ScheduledActionDeleteRequest {
	id: string;
}

export interface ScheduledActionListRequest {
	offset?: number;
	limit?: number;
	status?: "all" | "active" | "paused";
	actionType?: "all" | ScheduledActionType;
	frequency?: "all" | ScheduledActionFrequency;
	sort?: "recent" | "next_run" | "name";
}

export interface ScheduledActionListResponse {
	scheduledActions: ScheduledAction[];
	totalCount: number;
	hasMore: boolean;
}

// Action execution history types
export interface ScheduledActionHistory {
	id: string;
	scheduledActionId: string;
	userId: string;
	actionType: ScheduledActionType;
	executedAt: string; // ISO datetime
	executionStatus: "success" | "failed" | "started";
	actionData: AddExpenseActionData | AddBudgetActionData;
	resultData?: ScheduledActionResultData; // Results from the executed action
	errorMessage?: string;
	executionDurationMs?: number;
}

export interface ScheduledActionHistoryListRequest {
	offset?: number;
	limit?: number;
	scheduledActionId?: string; // Filter by specific scheduled action
	actionType?: ScheduledActionType; // Filter by action type
	executionStatus?: "success" | "failed" | "started"; // Filter by status
}

export interface ScheduledActionHistoryListResponse {
	history: ScheduledActionHistory[];
	totalCount: number;
	hasMore: boolean;
}

// ============================
// Zod Schemas (shared)
// ============================
import { z } from "zod";

// Authentication form schemas
export const LoginFormSchema = z.object({
	identifier: z.string().min(1, "Username or email is required"),
	password: z.string().min(1, "Password is required"),
});

export const SignUpFormSchema = z
	.object({
		firstName: z.string().min(1, "First name is required"),
		lastName: z.string().min(1, "Last name is required"),
		username: z.string().min(1, "Username is required"),
		email: z.string().email("Please enter a valid email address"),
		password: z.string().min(6, "Password must be at least 6 characters long"),
		confirmPassword: z.string().min(1, "Please confirm your password"),
	})
	.refine((data) => data.password === data.confirmPassword, {
		message: "Passwords do not match",
		path: ["confirmPassword"],
	});

// Dashboard user schema for dynamic percentage fields
export const DashboardUserSchema = z.object({
	Id: z.string().min(1),
	FirstName: z.string().min(1),
	percentage: z
		.number()
		.min(0, "Percentage cannot be negative")
		.max(100, "Percentage cannot exceed 100%"),
});

// Core dashboard fields (shared between expense and budget)
export const DashboardCoreFieldsSchema = z.object({
	amount: z
		.number()
		.positive("Amount must be greater than 0")
		.max(999999, "Amount cannot exceed 999,999"),
	description: z
		.string()
		.min(2, "Description must be at least 2 characters")
		.max(100, "Description cannot exceed 100 characters")
		.trim(),
	currency: z.enum(CURRENCIES),
});

// Dashboard expense-specific fields
export const DashboardExpenseFieldsSchema = z.object({
	paidBy: z.string().min(1, "Please select who paid for this expense"),
	users: z
		.array(DashboardUserSchema)
		.min(1, "At least one user is required")
		.refine(
			(users) => {
				const total = users.reduce(
					(sum, user) => sum + (user.percentage || 0),
					0,
				);
				return Math.abs(total - 100) < 0.01;
			},
			{
				message: "Split percentages must total exactly 100%",
				path: ["users"],
			},
		),
});

// Dashboard budget-specific fields
export const DashboardBudgetFieldsSchema = z.object({
	budgetId: z.string().min(1, "Please select a budget category"),
	creditDebit: z.union([z.literal("Credit"), z.literal("Debit")]),
});

// Action selection schema
export const DashboardActionSelectionSchema = z
	.object({
		addExpense: z.boolean(),
		updateBudget: z.boolean(),
	})
	.refine((data) => data.addExpense || data.updateBudget, {
		message: "Please select at least one action to perform",
		path: ["addExpense"],
	});

// Money comparisons use integer cents to avoid float drift.
const toCents = (value: number) => Math.round(value * 100);

// Complete dashboard form schema with conditional validation
export const DashboardFormSchema = z
	.object({
		// Action selection
		addExpense: z.boolean(),
		updateBudget: z.boolean(),

		// Core fields (always present) - amount can be undefined initially
		amount: DashboardCoreFieldsSchema.shape.amount.optional(),
		description: DashboardCoreFieldsSchema.shape.description,
		currency: DashboardCoreFieldsSchema.shape.currency,

		// Expense-specific fields (conditional)
		paidBy: z.string().optional(),
		users: z.array(DashboardUserSchema).optional(),

		// Budget-specific fields (conditional)
		budgetId: z.string().optional(),
		creditDebit: z.union([z.literal("Credit"), z.literal("Debit")]).optional(),

		// Multi-budget split (optional; 2 or more allocations)
		budgetAllocations: z
			.array(
				z.object({
					budgetId: z.string().min(1),
					amount: z.number(),
				}),
			)
			.optional(),
	})
	.superRefine((data, ctx) => {
		// Validate expense fields when addExpense is true
		if (data.addExpense) {
			if (!data.paidBy) {
				ctx.addIssue({
					code: "custom",
					message: "Please select who paid for this expense",
					path: ["paidBy"],
				});
			}

			if (!data.users || data.users.length === 0) {
				ctx.addIssue({
					code: "custom",
					message: "At least one user is required for expense splitting",
					path: ["users"],
				});
			} else {
				// Validate percentage totals
				const total = data.users.reduce(
					(sum, user) => sum + (user.percentage || 0),
					0,
				);
				if (Math.abs(total - 100) > 0.01) {
					ctx.addIssue({
						code: "custom",
						message: "Split percentages must total exactly 100%",
						path: ["users"],
					});
				}
			}
		}

		// Validate budget fields when updateBudget is true
		if (data.updateBudget) {
			if (!data.budgetId) {
				ctx.addIssue({
					code: "custom",
					message: "Please select a budget category",
					path: ["budgetId"],
				});
			}

			if (!data.creditDebit) {
				ctx.addIssue({
					code: "custom",
					message: "Please select Credit or Debit",
					path: ["creditDebit"],
				});
			}
		}

		// Multi-budget split: each budget may appear once and the slices must cover the expense.
		// Allocation amounts are signed like budget entries, so compare magnitudes in cents.
		if (data.addExpense && data.budgetAllocations && data.budgetAllocations.length >= 2) {
			const allocations = data.budgetAllocations;
			const budgetIds = new Set(allocations.map((allocation) => allocation.budgetId));
			const allocatedCents = allocations.reduce(
				(sum, allocation) => sum + toCents(allocation.amount),
				0,
			);
			if (budgetIds.size !== allocations.length) {
				ctx.addIssue({
					code: "custom",
					message: "Each budget can only be allocated once",
					path: ["budgetAllocations"],
				});
			}
			if (Math.abs(allocatedCents) !== Math.abs(toCents(data.amount ?? 0))) {
				ctx.addIssue({
					code: "custom",
					message: "Budget allocations must sum to the transaction amount",
					path: ["budgetAllocations"],
				});
			}
		}

		// Ensure at least one action is selected
		if (!data.addExpense && !data.updateBudget) {
			ctx.addIssue({
				code: "custom",
				message: "Please select at least one action to perform",
				path: ["addExpense"],
			});
		}
	});

export const AddExpenseActionSchema = z.object({
 categoryId: z.string().min(1).max(200).nullable().optional(),
	amount: z.number().positive(),
	description: z.string().min(2).max(100),
	currency: z.string(),
	paidByUserId: z.string().min(1),
	splitPctShares: z
		.record(z.string(), z.number())
		.refine(
			(shares) =>
				Math.abs(Object.values(shares).reduce((a, b) => a + b, 0) - 100) < 0.01,
			{ message: "Split percentages must total 100%" },
		),
});

export const AddBudgetActionSchema = z.object({
 categoryId: z.string().min(1).max(200).nullable().optional(),
	amount: z.number().positive(),
	description: z.string().min(2).max(100),
	budgetId: z.string().min(1),
	currency: z.string(),
	type: z.union([z.literal("Credit"), z.literal("Debit")]),
});

export const CreateScheduledActionSchema = z.object({
	actionType: z.union([z.literal("add_expense"), z.literal("add_budget")]),
	frequency: z.union([
		z.literal("daily"),
		z.literal("weekly"),
		z.literal("monthly"),
	]),
	startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
	actionData: z.union([AddExpenseActionSchema, AddBudgetActionSchema]),
});

export const UpdateScheduledActionSchema = z
	.object({
		id: z.string().min(1),
		isActive: z.boolean().optional(),
		frequency: z
			.union([z.literal("daily"), z.literal("weekly"), z.literal("monthly")])
			.optional(),
		actionData: z
			.union([AddExpenseActionSchema, AddBudgetActionSchema])
			.optional(),
		nextExecutionDate: z
			.string()
			.regex(/^\d{4}-\d{2}-\d{2}$/)
			.optional(),
		skipNext: z.boolean().optional(),
	})
	.superRefine((data, ctx) => {
		if (data.nextExecutionDate && data.skipNext) {
			ctx.addIssue({
				code: "custom",
				message: "Provide only one of nextExecutionDate or skipNext",
				path: ["nextExecutionDate"],
			});
		}
	});

export const ScheduledActionListQuerySchema = z.object({
	offset: z.coerce
		.number()
		.int()
		.catch(0)
		.transform((n: number) => (n < 0 ? 0 : n)),
	limit: z.coerce
		.number()
		.int()
		.catch(10)
		.transform((n: number) => (n < 1 ? 10 : n > 50 ? 50 : n)),
	status: z.enum(["all", "active", "paused"]).default("all"),
	actionType: z.enum(["all", "add_expense", "add_budget"]).default("all"),
	frequency: z.enum(["all", "daily", "weekly", "monthly"]).default("all"),
	sort: z.enum(["recent", "next_run", "name"]).default("recent"),
});

export const ScheduledActionHistoryQuerySchema = z.object({
	offset: z.coerce
		.number()
		.int()
		.catch(0)
		.transform((n: number) => (n < 0 ? 0 : n)),
	limit: z.coerce
		.number()
		.int()
		.catch(10)
		.transform((n: number) => (n < 1 ? 10 : n > 50 ? 50 : n)),
	scheduledActionId: z.string().min(1),
	executionStatus: z
		.union([z.literal("success"), z.literal("failed"), z.literal("started")])
		.optional(),
});

// Export types inferred from schemas
export type LoginFormInput = z.infer<typeof LoginFormSchema>;
export type SignUpFormInput = z.infer<typeof SignUpFormSchema>;
export type DashboardFormInput = z.infer<typeof DashboardFormSchema>;
export type DashboardUserInput = z.infer<typeof DashboardUserSchema>;
export type DashboardCoreFieldsInput = z.infer<
	typeof DashboardCoreFieldsSchema
>;
export type DashboardExpenseFieldsInput = z.infer<
	typeof DashboardExpenseFieldsSchema
>;
export type DashboardBudgetFieldsInput = z.infer<
	typeof DashboardBudgetFieldsSchema
>;
export type DashboardActionSelectionInput = z.infer<
	typeof DashboardActionSelectionSchema
>;

export type CreateScheduledActionInput = z.infer<
	typeof CreateScheduledActionSchema
>;
export type UpdateScheduledActionInput = z.infer<
	typeof UpdateScheduledActionSchema
>;
export type ScheduledActionListQuery = z.infer<
	typeof ScheduledActionListQuerySchema
>;
export type ScheduledActionHistoryQuery = z.infer<
	typeof ScheduledActionHistoryQuerySchema
>;
export type UpdateGroupMetadataRequestInput = z.infer<
	typeof UpdateGroupMetadataRequestSchema
>;

// =====================
// E2E test seed endpoint (POST /test/seed)
// Available only in local cf-worker; never registered in deployed environments.
// =====================

export interface SeedRequest {
	users?: Array<{
		alias: string;
		name?: string;
		email?: string;
		password?: string;
		username?: string;
	}>;
	groups?: Array<{
		alias: string;
		name?: string;
		members: string[];
		defaultCurrency?: string;
		budgets?: Array<{
			alias: string;
			name: string;
			description?: string;
		}>;
		metadata?: Record<string, unknown>;
	}>;
	transactions?: Array<{
		alias: string;
		group: string;
		description?: string;
		amount: number;
		currency?: string;
		paidByShares: Record<string, number>;
		splitPctShares: Record<string, number>;
		createdAt?: string;
	}>;
	budgetEntries?: Array<{
		alias: string;
		group: string;
		budget: string;
		description?: string;
		amount: number;
		currency?: string;
		addedTime?: string;
	}>;
	expenseBudgetLinks?: Array<{
		transaction: string; // transaction alias
		budgetEntry: string; // budget entry alias
	}>;
	scheduledActions?: unknown[];
	authenticate?: string[];
}

export interface SeedCookie {
	name: string;
	value: string;
	domain: string;
	path: string;
	sameSite: "Lax" | "Strict" | "None";
	httpOnly: boolean;
	secure: boolean;
	expires?: number;
}

export interface SeedResponse {
	ids: {
		users: Record<string, { id: string; email: string; username: string }>;
		groups: Record<string, { id: string }>;
		transactions: Record<string, { id: string }>;
		budgetEntries: Record<string, { id: string }>;
		expenseBudgetLinks: Record<string, { id: string }>;
	};
	sessions: Record<string, { cookies: SeedCookie[] }>;
}

export interface ExpenseBudgetLink {
	id: string;
	transactionId: string;
	budgetEntryId: string;
	groupId: string;
	createdAt: string;
}

export interface CategoryInsightsRequest {
 source:"budget";
 dateFrom:string; dateTo:string; currency?:string; budgetId?:string; excludedCategoryIds?:string[];
}
export interface CategoryInsightBudget {
 id:string; name:string; spending:number; credits:number; count:number;
}
export interface CategoryInsightBucket {
 id:string|null; name:string; spending:number; credits:number; percentage:number; count:number; budgets:CategoryInsightBudget[];
}
export interface ExcludedInsightSummary {
 count:number; spending:number; credits:number; net:number; categories:string[];
 transfers?:{count:number;spending:number;credits:number;net:number};
}
export interface CategoryInsightsResponse {
 dateFrom:string;dateTo:string;budgetId:string|null;currency:string|null;currencies:string[];
 count:number;spending:number;credits:number;net:number;excluded:ExcludedInsightSummary;categories:CategoryInsightBucket[];
 months:{month:string;spending:number;categories:Record<string,number>}[];
}
