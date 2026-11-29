import budgetTransfersMigration from "../db/migrations/0035_budget_transfers.sql?raw";
import categoryAuditMigration from "../db/migrations/0037_category_audit.sql?raw";
import categoryInsightsExclusionMigration from "../db/migrations/0034_category_insight_exclusions.sql?raw";
import categoryJobsMigration from "../db/migrations/0033_category_jobs.sql?raw";
import categoryPagingMigration from "../db/migrations/0032_category_maintenance_paging.sql?raw";
import categoryMigration from "../db/migrations/0031_record_categories.sql?raw";
import { sql } from "drizzle-orm";
import { ulid } from "ulid";
import { auth } from "../auth";
import { getDb } from "../db";
import { account, session, user, verification } from "../db/schema/auth-schema";
import {
	budgetEntries,
	bankAccounts,
	bankConnections,
	bankTransactions,
	bills,
	billOccurrences,
	billReminders,
	budgetTotals,
	expenseBudgetLinks,
	groupBudgets,
	groups,
	scheduledActionHistory,
	scheduledActions,
	transactions,
	transactionUsers,
	userBalances,
} from "../db/schema/schema";

// Test user credentials that can be reused across tests
const TEST_USERS = {
	user1: {
		email: "testuser@example.com",
		password: "testpass",
		name: "Test User",
		firstName: "Test1",
		lastName: "User",
	},
	user2: {
		email: "testuser2@example.com",
		password: "testpass",
		name: "Test User 2",
		firstName: "Test2",
		lastName: "User 2",
	},
	user3: {
		email: "testuser3@example.com",
		password: "testpass",
		name: "Test User 3",
		firstName: "Test3",
		lastName: "User 3",
	},
	user4: {
		email: "testuser4@example.com",
		password: "testpass",
		name: "Test User 4",
		firstName: "Test4",
		lastName: "User 4",
	},
} as const;

// Database setup and management utilities for tests

export function createMockRequest(
	method: string,
	body?: object,
	cookies?: string,
): Request {
	const headers: Record<string, string> = {
		"Content-Type": "application/json",
	};

	if (cookies) {
		// biome-ignore lint/complexity/useLiteralKeys: dynamic header assignment
		headers["Cookie"] = cookies;
	}

	// Don't include body for GET or HEAD requests
	const requestInit: RequestInit = {
		method,
		headers,
	};

	if (body && method !== "GET" && method !== "HEAD") {
		requestInit.body = JSON.stringify(body);
	}

	return new Request("https://localhost:8787/test", requestInit);
}

// Legacy function for backward compatibility with tests - now uses cookies
export function createTestRequest(
	endpoint: string,
	method = "POST",
	body?: unknown,
	cookies?: string,
	isNetlifyFunction = true,
): Request {
	const headers: Record<string, string> = {
		"Content-Type": "application/json",
	};

	if (cookies) {
		// biome-ignore lint/complexity/useLiteralKeys: dynamic header assignment
		headers["Cookie"] = cookies;
	}

	const url = isNetlifyFunction
		? `https://localhost:8787/.netlify/functions/${endpoint}`
		: `https://localhost:8787/api/${endpoint}`;

	return new Request(url, {
		method,
		headers,
		body: body ? JSON.stringify(body) : undefined,
	});
}

// Helper function to setup the database schema
export async function setupDatabase(env: Env): Promise<void> {
	// Create better-auth tables first (in correct order for foreign keys)

	// User table (better-auth)
	await env.DB.exec(
		"CREATE TABLE IF NOT EXISTS user (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, email_verified INTEGER NOT NULL DEFAULT 0, image TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, username TEXT UNIQUE, display_username TEXT, groupid TEXT, first_name TEXT NOT NULL, last_name TEXT NOT NULL, signup_complete INTEGER NOT NULL DEFAULT 1)",
	);

	// Session table (better-auth)
	await env.DB.exec(
		"CREATE TABLE IF NOT EXISTS session (id TEXT PRIMARY KEY, expires_at INTEGER NOT NULL, token TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, ip_address TEXT, user_agent TEXT, user_id TEXT NOT NULL, FOREIGN KEY (user_id) REFERENCES user(id) ON DELETE CASCADE)",
	);

	// Account table (better-auth)
	await env.DB.exec(
		"CREATE TABLE IF NOT EXISTS account (id TEXT PRIMARY KEY, account_id TEXT NOT NULL, provider_id TEXT NOT NULL, user_id TEXT NOT NULL, access_token TEXT, refresh_token TEXT, id_token TEXT, access_token_expires_at INTEGER, refresh_token_expires_at INTEGER, scope TEXT, password TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, FOREIGN KEY (user_id) REFERENCES user(id) ON DELETE CASCADE)",
	);

	// Verification table (better-auth)
	await env.DB.exec(
		"CREATE TABLE IF NOT EXISTS verification (id TEXT PRIMARY KEY, identifier TEXT NOT NULL, value TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER, updated_at INTEGER)",
	);

	// Create budget_entries table with new budgetId schema
	await env.DB.exec(
		"CREATE TABLE IF NOT EXISTS budget_entries (budget_entry_id VARCHAR(100) PRIMARY KEY, description VARCHAR(100) NOT NULL, added_time DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, price VARCHAR(100), amount REAL NOT NULL, budget_id TEXT NOT NULL, deleted DATETIME DEFAULT NULL, currency VARCHAR(10) DEFAULT 'GBP' NOT NULL, FOREIGN KEY (budget_id) REFERENCES group_budgets(id))",
	);
	await env.DB.exec(
		"CREATE TABLE IF NOT EXISTS groups (groupid TEXT PRIMARY KEY, group_name VARCHAR(50) NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP, userids VARCHAR(1000), metadata TEXT)",
	);
	
	// Create new group_budgets table
	await env.DB.exec(
		"CREATE TABLE IF NOT EXISTS group_budgets (id TEXT PRIMARY KEY, group_id TEXT NOT NULL, budget_name TEXT NOT NULL, description TEXT, created_at TEXT DEFAULT 'CURRENT_TIMESTAMP' NOT NULL, updated_at TEXT DEFAULT 'CURRENT_TIMESTAMP' NOT NULL, deleted TEXT, FOREIGN KEY (group_id) REFERENCES groups(groupid))",
	);
	
	// Create indexes for group_budgets table
	await env.DB.exec(
		"CREATE INDEX IF NOT EXISTS group_budgets_group_id_idx ON group_budgets (group_id)",
	);
	await env.DB.exec(
		"CREATE UNIQUE INDEX IF NOT EXISTS group_budgets_group_name_active_idx ON group_budgets (group_id, budget_name) WHERE deleted IS NULL",
	);
	await env.DB.exec(
		"CREATE TABLE IF NOT EXISTS sessions_old (username VARCHAR(255) NOT NULL, sessionid VARCHAR(255) NOT NULL, expiry_time DATETIME NOT NULL)",
	);
	await env.DB.exec(
		"CREATE TABLE IF NOT EXISTS transaction_users (transaction_id VARCHAR(100) NOT NULL, user_id TEXT NOT NULL, amount DECIMAL(10,2) NOT NULL, owed_to_user_id TEXT NOT NULL, group_id TEXT NOT NULL, currency VARCHAR(10) NOT NULL, deleted DATETIME DEFAULT NULL)",
	);
	await env.DB.exec(
		"CREATE TABLE IF NOT EXISTS transactions (id INTEGER PRIMARY KEY AUTOINCREMENT, description VARCHAR(255) NOT NULL, amount DECIMAL(10,2) NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, metadata TEXT, currency VARCHAR(10) NOT NULL, transaction_id VARCHAR(100), group_id TEXT NOT NULL, deleted DATETIME DEFAULT NULL)",
	);
	await env.DB.exec(
		"CREATE TABLE IF NOT EXISTS users_old (id INTEGER PRIMARY KEY AUTOINCREMENT, username VARCHAR(50) NOT NULL, password VARCHAR(255) NOT NULL, first_name VARCHAR(50), last_name VARCHAR(50), groupid TEXT NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL)",
	);

	// Create materialized views for performance
	await env.DB.exec(
		"CREATE TABLE IF NOT EXISTS user_balances (group_id TEXT NOT NULL, user_id TEXT NOT NULL, owed_to_user_id TEXT NOT NULL, currency VARCHAR(10) NOT NULL, balance REAL NOT NULL DEFAULT 0, updated_at DATETIME NOT NULL, PRIMARY KEY (group_id, user_id, owed_to_user_id, currency))",
	);

	// Create budget totals table with budgetId schema
	await env.DB.exec(
		"CREATE TABLE IF NOT EXISTS budget_totals (budget_id TEXT NOT NULL, currency VARCHAR(10) NOT NULL, total_amount REAL NOT NULL DEFAULT 0, updated_at DATETIME NOT NULL, PRIMARY KEY (budget_id, currency), FOREIGN KEY (budget_id) REFERENCES group_budgets(id))",
	);

	// Create scheduled actions tables
	await env.DB.exec(
		"CREATE TABLE IF NOT EXISTS scheduled_actions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, action_type TEXT NOT NULL, frequency TEXT NOT NULL, start_date TEXT NOT NULL, is_active INTEGER DEFAULT 1 NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, action_data TEXT NOT NULL, last_executed_at TEXT, next_execution_date TEXT NOT NULL, FOREIGN KEY (user_id) REFERENCES user(id) ON UPDATE no action ON DELETE no action)",
	);

	await env.DB.exec(
		"CREATE TABLE IF NOT EXISTS scheduled_action_history (id TEXT PRIMARY KEY, scheduled_action_id TEXT NOT NULL, user_id TEXT NOT NULL, action_type TEXT NOT NULL, executed_at TEXT NOT NULL, execution_status TEXT NOT NULL, workflow_instance_id TEXT, workflow_status TEXT, action_data TEXT NOT NULL, result_data TEXT, error_message TEXT, execution_duration_ms INTEGER, FOREIGN KEY (scheduled_action_id) REFERENCES scheduled_actions(id) ON UPDATE no action ON DELETE cascade, FOREIGN KEY (user_id) REFERENCES user(id) ON UPDATE no action ON DELETE no action)",
	);
	await env.DB.exec("CREATE TABLE IF NOT EXISTS bills (id TEXT PRIMARY KEY, group_id TEXT NOT NULL, title TEXT NOT NULL, amount_minor INTEGER NOT NULL, currency TEXT NOT NULL, first_due_date TEXT NOT NULL, recurrence TEXT NOT NULL, payer_user_id TEXT NOT NULL, split_basis_points TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 1, scheduled_action_id TEXT, scheduled_budget_action_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)");
	await env.DB.exec("CREATE INDEX IF NOT EXISTS bills_group_active_idx ON bills (group_id, is_active)");
	await env.DB.exec("CREATE UNIQUE INDEX IF NOT EXISTS bills_scheduled_action_unique_idx ON bills (scheduled_action_id)");
	await env.DB.exec("CREATE UNIQUE INDEX IF NOT EXISTS bills_scheduled_budget_action_unique_idx ON bills (scheduled_budget_action_id)");
	await env.DB.exec("CREATE TABLE IF NOT EXISTS bill_occurrences (id TEXT PRIMARY KEY, bill_id TEXT NOT NULL, group_id TEXT NOT NULL, title TEXT NOT NULL, due_date TEXT NOT NULL, amount_minor INTEGER NOT NULL, currency TEXT NOT NULL, payer_user_id TEXT NOT NULL, split_basis_points TEXT NOT NULL, paid_at TEXT, linked_transaction_id TEXT, created_at TEXT NOT NULL, FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE)");
	await env.DB.exec("CREATE UNIQUE INDEX IF NOT EXISTS bill_occurrences_bill_date_idx ON bill_occurrences (bill_id, due_date)");
	await env.DB.exec("CREATE INDEX IF NOT EXISTS bill_occurrences_group_date_idx ON bill_occurrences (group_id, due_date)");
	await env.DB.exec("CREATE UNIQUE INDEX IF NOT EXISTS bill_occurrences_linked_transaction_unique_idx ON bill_occurrences (linked_transaction_id)");
	await env.DB.exec("CREATE TABLE IF NOT EXISTS bill_reminders (id TEXT PRIMARY KEY, occurrence_id TEXT NOT NULL, user_id TEXT NOT NULL, kind TEXT NOT NULL, created_at TEXT NOT NULL, read_at TEXT, FOREIGN KEY (occurrence_id) REFERENCES bill_occurrences(id) ON DELETE CASCADE)");
	await env.DB.exec("CREATE UNIQUE INDEX IF NOT EXISTS bill_reminders_unique_idx ON bill_reminders (occurrence_id, user_id, kind)");
	await env.DB.exec("CREATE INDEX IF NOT EXISTS bill_reminders_user_read_idx ON bill_reminders (user_id, read_at)");
	await env.DB.exec("CREATE TABLE IF NOT EXISTS bank_connections (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, group_id TEXT NOT NULL, plaid_item_id TEXT NOT NULL UNIQUE, provider_connection_id TEXT, provider TEXT NOT NULL DEFAULT 'plaid', sync_lock TEXT, sync_lock_expires_at INTEGER, last_synced_at TEXT, last_background_attempt_at TEXT, last_error TEXT, institution_name TEXT NOT NULL, access_token_encrypted TEXT NOT NULL, cursor TEXT, status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)");
	await env.DB.exec("CREATE TABLE IF NOT EXISTS bank_pending_snapshots (id TEXT PRIMARY KEY, snapshot_id TEXT NOT NULL, connection_id TEXT NOT NULL REFERENCES bank_connections(id) ON DELETE CASCADE, account_id TEXT NOT NULL REFERENCES bank_accounts(id) ON DELETE CASCADE, user_id TEXT NOT NULL, date TEXT NOT NULL, name TEXT NOT NULL, merchant_name TEXT, amount_minor INTEGER NOT NULL, currency TEXT NOT NULL, created_at TEXT NOT NULL)");
    await env.DB.exec("CREATE TABLE IF NOT EXISTS bank_review_drafts (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, connection_id TEXT NOT NULL REFERENCES bank_connections(id) ON DELETE CASCADE, account_id TEXT NOT NULL REFERENCES bank_accounts(id) ON DELETE CASCADE, bank_row_id TEXT NOT NULL, source_version INTEGER NOT NULL, date TEXT NOT NULL, name TEXT NOT NULL, amount_minor INTEGER NOT NULL, currency TEXT NOT NULL, transaction_id TEXT, budget_entry_id TEXT, status TEXT NOT NULL DEFAULT 'active', version INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(user_id,bank_row_id))");
	await env.DB.exec("CREATE TABLE IF NOT EXISTS bank_transactions (id TEXT PRIMARY KEY, connection_id TEXT NOT NULL, user_id TEXT NOT NULL, account_id TEXT NOT NULL, provider_transaction_id TEXT NOT NULL DEFAULT '', source_changed INTEGER NOT NULL DEFAULT 0, row_version INTEGER NOT NULL DEFAULT 0, date TEXT NOT NULL, name TEXT NOT NULL, merchant_name TEXT, amount_minor INTEGER NOT NULL, raw_amount_minor INTEGER, currency TEXT NOT NULL, pending INTEGER NOT NULL, pending_transaction_id TEXT, removed_at TEXT, linked_transaction_id TEXT, linked_budget_entry_id TEXT, review_status TEXT NOT NULL DEFAULT 'unreviewed', created_at TEXT NOT NULL, updated_at TEXT NOT NULL)");
	await env.DB.exec("CREATE UNIQUE INDEX IF NOT EXISTS bank_transactions_linked_budget_idx ON bank_transactions(linked_budget_entry_id) WHERE linked_budget_entry_id IS NOT NULL");
	await env.DB.exec("CREATE TABLE IF NOT EXISTS bank_accounts (pending_snapshot_id TEXT, id TEXT PRIMARY KEY, connection_id TEXT NOT NULL, provider_account_id TEXT NOT NULL DEFAULT '', amount_multiplier INTEGER, status TEXT NOT NULL DEFAULT 'ACTIVE', currency TEXT, institution_name TEXT, name TEXT NOT NULL, mask TEXT, type TEXT NOT NULL, subtype TEXT, selected INTEGER NOT NULL DEFAULT 1)");

	// Create indexes for performance
	await env.DB.exec(
		"CREATE INDEX IF NOT EXISTS user_balances_group_user_idx ON user_balances (group_id, user_id, currency)",
	);
	await env.DB.exec(
		"CREATE INDEX IF NOT EXISTS transaction_users_balances_idx ON transaction_users (group_id, deleted, user_id, owed_to_user_id, currency)",
	);
	await env.DB.exec(
		"CREATE INDEX IF NOT EXISTS budget_totals_budget_id_idx ON budget_totals (budget_id)",
	);
	await env.DB.exec(
		"CREATE INDEX IF NOT EXISTS scheduled_actions_user_next_execution_idx ON scheduled_actions (user_id, next_execution_date)",
	);
	await env.DB.exec(
		"CREATE INDEX IF NOT EXISTS scheduled_actions_user_active_idx ON scheduled_actions (user_id, is_active)",
	);
	await env.DB.exec(
		"CREATE INDEX IF NOT EXISTS scheduled_action_history_user_executed_idx ON scheduled_action_history (user_id, executed_at)",
	);
	await env.DB.exec(
		"CREATE INDEX IF NOT EXISTS scheduled_action_history_scheduled_action_idx ON scheduled_action_history (scheduled_action_id, executed_at)",
	);
	await env.DB.exec(
		"CREATE INDEX IF NOT EXISTS scheduled_action_history_status_idx ON scheduled_action_history (execution_status)",
	);
	await env.DB.exec(
		"CREATE INDEX IF NOT EXISTS scheduled_action_history_workflow_instance_idx ON scheduled_action_history (workflow_instance_id)",
	);

	// Create expense_budget_links table
	// Note: FK constraints omitted because the test-utils transactions table uses
	// an INTEGER autoincrement primary key (not the production transaction_id primary
	// key), so a SQLite FK to transactions(transaction_id) without a unique index
	// triggers a "foreign key mismatch" error.
	await env.DB.exec(
		"CREATE TABLE IF NOT EXISTS expense_budget_links (id TEXT PRIMARY KEY, transaction_id VARCHAR(100) NOT NULL, budget_entry_id VARCHAR(100) NOT NULL, group_id TEXT NOT NULL, created_at TEXT NOT NULL)",
	);
	await env.DB.exec(
		"CREATE UNIQUE INDEX IF NOT EXISTS expense_budget_links_pair_idx ON expense_budget_links (transaction_id, budget_entry_id)",
	);
	await env.DB.exec(
		"CREATE INDEX IF NOT EXISTS expense_budget_links_transaction_idx ON expense_budget_links (transaction_id)",
	);
	await env.DB.exec(
		"CREATE INDEX IF NOT EXISTS expense_budget_links_budget_entry_idx ON expense_budget_links (budget_entry_id)",
	);
	await env.DB.exec(
		"CREATE INDEX IF NOT EXISTS expense_budget_links_group_idx ON expense_budget_links (group_id)",
	);
 const ddl = (categoryMigration+"\n"+categoryPagingMigration+"\n"+categoryJobsMigration).replace(/--[^\n]*/g, "").split(";").map(q => q.trim()).filter(Boolean);
 for (const query of ddl) await env.DB.prepare(query.replace("CREATE UNIQUE INDEX ", "CREATE UNIQUE INDEX IF NOT EXISTS ").replace("CREATE TABLE ", "CREATE TABLE IF NOT EXISTS ").replace(/CREATE INDEX (?!IF NOT EXISTS )/, "CREATE INDEX IF NOT EXISTS ")).run();
 for(const query of budgetTransfersMigration.split("--> statement-breakpoint").map(q=>q.trim()).filter(Boolean)) await env.DB.prepare(query.replace("CREATE TABLE ","CREATE TABLE IF NOT EXISTS ").replace("CREATE TRIGGER ","CREATE TRIGGER IF NOT EXISTS ")).run();
 const categoryColumns=await env.DB.prepare("PRAGMA table_info(group_categories)").all<{name:string}>();
 if(!categoryColumns.results.some(column=>column.name==="exclude_from_insights"))await env.DB.prepare(categoryInsightsExclusionMigration.replace(/--[^\n]*/g, "").trim()).run();
 const recordCategoryColumns=await env.DB.prepare("PRAGMA table_info(record_categories)").all<{name:string}>();
 const recordCategoryNames=new Set(recordCategoryColumns.results.map(column=>column.name));
 for(const [column,definition] of [["confidence","INTEGER"],["review_state","TEXT NOT NULL DEFAULT 'trusted'"],["reviewed_at","TEXT"]] as const)
  if(!recordCategoryNames.has(column))await env.DB.prepare(`ALTER TABLE record_categories ADD COLUMN ${column} ${definition}`).run();
 await env.DB.prepare("CREATE INDEX IF NOT EXISTS record_categories_review_idx ON record_categories(group_id,review_state)").run();
 for(const query of categoryAuditMigration.split("--> statement-breakpoint").map(q=>q.trim()).filter(Boolean)) await env.DB.prepare(query.replace("CREATE TABLE ","CREATE TABLE IF NOT EXISTS ").replace(/CREATE INDEX (?!IF NOT EXISTS )/,"CREATE INDEX IF NOT EXISTS ")).run();
}

// Complete database cleanup - ensures total isolation between tests
export async function completeCleanupDatabase(env: Env): Promise<void> {
	const db = getDb(env);
	// Delete data from all tables in reverse order of creation/dependency
 await env.DB.exec("DELETE FROM budget_transfer_entries");
 await env.DB.exec("DELETE FROM budget_transfers");
 await env.DB.exec("DELETE FROM category_job_items");
 await env.DB.exec("DELETE FROM category_jobs");
 await env.DB.exec("DELETE FROM category_audit");
 await env.DB.exec("DELETE FROM record_categories");
 await env.DB.exec("DELETE FROM category_rules");
 await env.DB.exec("DELETE FROM group_categories");
	await env.DB.exec("DELETE FROM bank_pending_snapshots");
	await env.DB.exec("DELETE FROM bank_review_drafts");
	await db.delete(bankTransactions);
	await db.delete(bankAccounts);
	await db.delete(bankConnections);
	await db.delete(billReminders);
	await db.delete(billOccurrences);
	await db.delete(bills);
	await db.delete(scheduledActionHistory);
	await db.delete(scheduledActions);
	await db.delete(session); // Delete sessions before users
	await db.delete(account);
	await db.delete(verification);
	await db.delete(user);
	await db.delete(budgetTotals);
	await db.delete(userBalances);
	await db.delete(expenseBudgetLinks); // Delete links before transactions and budget entries
	await db.delete(transactionUsers);
	await db.delete(transactions);
	await db.delete(budgetEntries);
	await db.delete(groupBudgets); // Delete group budgets before groups
	await db.delete(groups);

	// Reset autoincrement sequence for tables that have it
	try {
		await db.run(
			sql`DELETE FROM sqlite_sequence WHERE name IN ('budget_entries', 'groups', 'transactions')`,
		);
	} catch (_error) {
		// Ignore if sqlite_sequence doesn't exist (e.g., first run)
	}
}

// Setup and clean database for testing - convenience function
export async function setupAndCleanDatabase(env: Env): Promise<void> {
	// This function is now simplified to just set up the database.
	// Cleanup is handled by completeCleanupDatabase in beforeEach.
	await setupDatabase(env);
}

// Create test user and group data
export async function createTestUserData(
	env: Env,
): Promise<{
	user1: Record<string, string>;
	user2: Record<string, string>;
	user3: Record<string, string>;
	user4: Record<string, string>;
	testGroupId: string;
	budgetIds: {
		house: string;
		food: string;
	};
}> {
	const authInstance = auth(env);
	const emails = [
		generateEmail(),
		generateEmail(),
		generateEmail(),
		generateEmail(),
	];
	const testGroupId = ulid();
	try {
		const user1 = await authInstance.api.signUpEmail({
			body: {
				...TEST_USERS.user1,
				groupid: testGroupId,
				email: emails[0],
				// biome-ignore lint/suspicious/noExplicitAny: test user type assertion
			} as any,
		});
		const user2 = await authInstance.api.signUpEmail({
			body: {
				...TEST_USERS.user2,
				groupid: testGroupId,
				email: emails[1],
				// biome-ignore lint/suspicious/noExplicitAny: test user type assertion
			} as any,
		});
		const user3 = await authInstance.api.signUpEmail({
			body: {
				...TEST_USERS.user3,
				groupid: testGroupId,
				email: emails[2],
				// biome-ignore lint/suspicious/noExplicitAny: test user type assertion
			} as any,
		});
		const user4 = await authInstance.api.signUpEmail({
			body: {
				...TEST_USERS.user4,
				groupid: testGroupId,
				email: emails[3],
				// biome-ignore lint/suspicious/noExplicitAny: test user type assertion
			} as any,
		});

		const db = getDb(env);

		await db.insert(groups).values({
			groupid: testGroupId,
			groupName: "Test Group",
			userids: `["${user1.user.id}", "${user2.user.id}", "${user3.user.id}", "${user4.user.id}"]`,
			metadata: `{"defaultShare": {"${user1.user.id}": 25, "${user2.user.id}": 25, "${user3.user.id}": 25, "${user4.user.id}": 25}, "defaultCurrency": "USD"}`,
		});

		// Insert budgets into the new group_budgets table with predictable IDs for testing
		const houseBudgetId = `budget_house_${testGroupId}`;
		const foodBudgetId = `budget_food_${testGroupId}`;
		
		await db.insert(groupBudgets).values([
			{
				id: houseBudgetId,
				groupId: testGroupId,
				budgetName: "house",
				createdAt: new Date().toISOString(),
				updatedAt: new Date().toISOString(),
			},
			{
				id: foodBudgetId,
				groupId: testGroupId,
				budgetName: "food",
				createdAt: new Date().toISOString(),
				updatedAt: new Date().toISOString(),
			},
		]);

		return {
			user1: { ...TEST_USERS.user1, id: user1.user.id, email: emails[0] },
			user2: { ...TEST_USERS.user2, id: user2.user.id, email: emails[1] },
			user3: { ...TEST_USERS.user3, id: user3.user.id, email: emails[2] },
			user4: { ...TEST_USERS.user4, id: user4.user.id, email: emails[3] },
			testGroupId,
			budgetIds: {
				house: houseBudgetId,
				food: foodBudgetId,
			},
		};
	} catch (error) {
		console.error("Failed to create test user data:", error);
		// biome-ignore lint/suspicious/noExplicitAny: custom error class
		throw new (Error as any)("Failed to create user", { cause: error });
	}
}

// Populate materialized tables for balance calculation
export async function populateMaterializedTables(env: Env): Promise<void> {
	const db = getDb(env);

	// Clear existing data
	await db.delete(userBalances);
	await db.delete(budgetTotals);

	// Rebuild user balances from transaction data
	await db.run(sql`
    INSERT INTO user_balances (group_id, user_id, owed_to_user_id, currency, balance, updated_at)
    SELECT
      group_id,
      user_id,
      owed_to_user_id,
      currency,
      SUM(amount) as balance,
      datetime('now') as updated_at
    FROM transaction_users
    WHERE deleted IS NULL
    GROUP BY group_id, user_id, owed_to_user_id, currency
    HAVING SUM(amount) != 0
  `);

	// Rebuild budget totals
	await db.run(sql`
    INSERT INTO budget_totals (budget_id, currency, total_amount, updated_at)
    SELECT
      budget_id,
      currency,
      SUM(amount) as total_amount,
      datetime('now') as updated_at
    FROM budget_entries
    WHERE deleted IS NULL
    GROUP BY budget_id, currency
  `);
}

// Better-auth sign-in and cookie extraction utility
export async function signInAndGetCookies(
	env: Env,
	email: string,
	password: string,
): Promise<string> {
	const authInstance = auth(env);
	const signInRequest = new Request(
		"http://localhost:8787/auth/sign-in/email",
		{
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				email,
				password,
			}),
		},
	);

	const signInResponse = await authInstance.handler(signInRequest);

	if (signInResponse.status !== 200) {
		throw new Error(
			`Sign-in failed with status ${signInResponse.status} for user ${email}`,
		);
	}

	// Extract session cookies from the sign-in response
	const setCookieHeaders = signInResponse.headers.get("Set-Cookie");
	if (!setCookieHeaders) {
		throw new Error("No session cookies received from sign in");
	}

	return setCookieHeaders;
}
function generateEmail() {
	return `testuser${Math.floor(Math.random() * 1000000)}@example.com`;
}
