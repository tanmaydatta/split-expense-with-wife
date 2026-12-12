import {
	render,
	screen,
	fireEvent,
	configure,
	within,
	waitFor,
} from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { configureStore } from "@reduxjs/toolkit";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "styled-components";
import { theme } from "@/components/theme";
import Dashboard from "./index";
import { typedApi } from "@/utils/api";

jest.mock("@/utils/api", () => ({
	__esModule: true,
	default: {
		get: jest.fn().mockResolvedValue({ data: {} }),
		post: jest.fn().mockResolvedValue({ data: {} }),
	},
	typedApi: {
		get: jest.fn().mockResolvedValue({}),
		post: jest.fn().mockResolvedValue({}),
	},
}));

type TestBudget = { id: string; budgetName: string; name: string };
type TestUser = { id: string; firstName: string };

function createDashboardStore(
	budgets: TestBudget[],
	usersById: Record<string, TestUser>,
	defaultShare: Record<string, number> = { u1: 100 },
) {
	return configureStore({
		reducer: () => ({
			value: {
				user: { id: "u1" },
				extra: {
					currentUser: { id: "u1", firstName: "Alice" },
					group: {
						groupid: "g1",
						budgets,
						metadata: {
							defaultCurrency: "GBP",
							defaultShare,
						},
					},
					usersById,
				},
			},
		}),
	});
}

function renderDashboard(
	budgets: TestBudget[] = [{ id: "b1", budgetName: "House", name: "House" }],
	usersById: Record<string, TestUser> = {
		u1: { id: "u1", firstName: "Alice" },
		u2: { id: "u2", firstName: "Bob" },
	},
	defaultShare: Record<string, number> = { u1: 100 },
) {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	const store = createDashboardStore(budgets, usersById, defaultShare);

	return render(
		<Provider store={store}>
			<ThemeProvider theme={theme}>
				<QueryClientProvider client={queryClient}>
					<MemoryRouter>
						<Dashboard />
					</MemoryRouter>
				</QueryClientProvider>
			</ThemeProvider>
		</Provider>,
	);
}

beforeAll(() => configure({ testIdAttribute: "data-test-id" }));
afterAll(() => configure({ testIdAttribute: "data-testid" }));

describe("Dashboard - Purchase-first transaction entry", () => {

	it("renders purchase-first UI without legacy Add Expense / Update Budget checkboxes", async () => {
		renderDashboard();

		// Header reflects transaction entry
		expect(
			await screen.findByRole("heading", { name: /Add a transaction|Add an expense/i }),
		).toBeInTheDocument();

		// Legacy checkboxes should NOT exist in the normal transaction form
		expect(
			screen.queryByTestId("add-expense-checkbox"),
		).not.toBeInTheDocument();
		expect(
			screen.queryByTestId("update-budget-checkbox"),
		).not.toBeInTheDocument();

		// Purchase form core fields are visible
		expect(screen.getByTestId("description-input")).toBeInTheDocument();
		expect(screen.getByTestId("amount-input")).toBeInTheDocument();
		expect(screen.getByTestId("currency-select")).toBeInTheDocument();
		expect(screen.getByTestId("paid-by-select")).toBeInTheDocument();
		expect(screen.getByTestId("submit-button")).toBeInTheDocument();

		// Mode selector or other actions control is present
		expect(screen.getByTestId("transaction-mode-selector")).toBeInTheDocument();
	});

	it("switches to split-only mode and hides budget fields", async () => {
		renderDashboard();

		const modeSelector = await screen.findByTestId("transaction-mode-selector");
		fireEvent.change(modeSelector, { target: { value: "split_only" } });

		expect(screen.getByTestId("paid-by-select")).toBeInTheDocument();
		expect(screen.queryByTestId("budget-selector")).not.toBeInTheDocument();
	});

	it("switches to budget adjustment mode and hides split fields", async () => {
		renderDashboard();

		const modeSelector = await screen.findByTestId("transaction-mode-selector");
		fireEvent.change(modeSelector, { target: { value: "budget_adjustment" } });

		// Budget selection and Credit/Debit toggle should be visible
		expect(screen.getByTestId("credit-debit-toggle")).toBeInTheDocument();
		// Split-only fields should be hidden
		expect(screen.queryByTestId("paid-by-select")).not.toBeInTheDocument();
	});

	it("switches to transfer mode and renders transfer form", async () => {
		renderDashboard([
			{ id: "b1", budgetName: "House", name: "House" },
			{ id: "b2", budgetName: "Vacation", name: "Vacation" },
		]);

		const modeSelector = await screen.findByTestId("transaction-mode-selector");
		fireEvent.change(modeSelector, { target: { value: "transfer" } });

		// Transfer container and Transfer form are visible
		expect(
			await screen.findByTestId("dashboard-transfer-container"),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: /Transfer/i }),
		).toBeInTheDocument();
	});

});

describe("Dashboard - multi-budget allocation", () => {
	it("adds a second budget allocation row with an empty amount", async () => {
		renderDashboard([
			{ id: "b1", budgetName: "House", name: "House" },
			{ id: "b2", budgetName: "Vacation", name: "Vacation" },
		]);

		fireEvent.change(await screen.findByTestId("amount-input"), {
			target: { value: "100" },
		});

		const firstRow = await screen.findByTestId("budget-allocation-row-0");
		expect(within(firstRow).getByTestId("budget-radio-House")).toHaveAttribute(
			"aria-checked",
			"true",
		);
		expect(screen.getByTestId("budget-allocation-amount-0")).toHaveValue(100);
		expect(screen.getByTestId("budget-allocation-remove-0")).toBeDisabled();
		expect(
			screen.queryByTestId("budget-allocation-row-1"),
		).not.toBeInTheDocument();

		fireEvent.click(screen.getByTestId("budget-allocation-add"));

		const secondRow = await screen.findByTestId("budget-allocation-row-1");
		expect(within(secondRow).getByTestId("budget-radio-House")).toHaveAttribute(
			"aria-checked",
			"false",
		);
		expect(screen.getByTestId("budget-allocation-amount-1")).toHaveValue(null);
		expect(screen.getByTestId("budget-allocation-amount-0")).toHaveValue(100);
		expect(
			screen.getByTestId("budget-allocation-remove-0"),
		).not.toBeDisabled();
	});

	it("gives each allocation row unique radio ids and a row-specific group label", async () => {
		renderDashboard([
			{ id: "b1", budgetName: "House", name: "House" },
			{ id: "b2", budgetName: "Vacation", name: "Vacation" },
		]);

		await screen.findByTestId("budget-allocation-row-0");
		fireEvent.click(screen.getByTestId("budget-allocation-add"));
		await screen.findByTestId("budget-allocation-row-1");

		// Duplicate ids would make the second row's labels point at the first row.
		const radioIds = screen
			.getAllByTestId(/^budget-radio-/)
			.map((el) => el.id);
		expect(new Set(radioIds).size).toBe(radioIds.length);
		expect(radioIds).toEqual([
			"radio-allocation-1-House",
			"radio-allocation-1-Vacation",
			"radio-allocation-2-House",
			"radio-allocation-2-Vacation",
		]);

		// Screen readers need to tell the two groups apart.
		const groupLabels = screen
			.getAllByRole("radiogroup")
			.map((el) => el.getAttribute("aria-label"));
		expect(groupLabels).toEqual([
			"Budget for allocation 1",
			"Budget for allocation 2",
		]);
	});

	it("shows the remaining amount as allocations are entered", async () => {
		renderDashboard([
			{ id: "b1", budgetName: "House", name: "House" },
			{ id: "b2", budgetName: "Vacation", name: "Vacation" },
		]);

		fireEvent.change(await screen.findByTestId("amount-input"), {
			target: { value: "100" },
		});
		expect(screen.getByTestId("budget-allocation-remaining")).toHaveTextContent(
			/Remaining:.*0\.00/,
		);

		fireEvent.click(screen.getByTestId("budget-allocation-add"));
		fireEvent.change(screen.getByTestId("budget-allocation-amount-1"), {
			target: { value: "40" },
		});
		expect(screen.getByTestId("budget-allocation-remaining")).toHaveTextContent(
			/Remaining:.*-.*40\.00/,
		);

		fireEvent.change(screen.getByTestId("budget-allocation-amount-0"), {
			target: { value: "60" },
		});
		expect(screen.getByTestId("budget-allocation-remaining")).toHaveTextContent(
			/Remaining:.*0\.00/,
		);
	});

	it("blocks submit until the allocations match the transaction amount", async () => {
		renderDashboard([
			{ id: "b1", budgetName: "House", name: "House" },
			{ id: "b2", budgetName: "Vacation", name: "Vacation" },
		]);

		fireEvent.change(await screen.findByTestId("description-input"), {
			target: { value: "Weekly shop" },
		});
		fireEvent.change(screen.getByTestId("amount-input"), {
			target: { value: "100" },
		});

		// One prefilled allocation covers the amount, so the form can submit.
		expect(screen.getByTestId("submit-button")).not.toBeDisabled();

		fireEvent.click(screen.getByTestId("budget-allocation-add"));
		const secondRow = await screen.findByTestId("budget-allocation-row-1");
		fireEvent.click(within(secondRow).getByTestId("budget-radio-Vacation"));
		fireEvent.change(screen.getByTestId("budget-allocation-amount-1"), {
			target: { value: "40" },
		});

		expect(screen.getByTestId("budget-allocation-warning")).toHaveTextContent(
			"Budget allocations must add up to the transaction amount",
		);
		expect(screen.getByTestId("submit-button")).toBeDisabled();

		fireEvent.change(screen.getByTestId("budget-allocation-amount-0"), {
			target: { value: "60" },
		});

		expect(
			screen.queryByTestId("budget-allocation-warning"),
		).not.toBeInTheDocument();
		expect(screen.getByTestId("submit-button")).not.toBeDisabled();
	});

	it("submits one signed budget allocation per row when balanced", async () => {
		const post = typedApi.post as jest.Mock;
		post.mockClear();
		renderDashboard(
			[
				{ id: "b1", budgetName: "House", name: "House" },
				{ id: "b2", budgetName: "Vacation", name: "Vacation" },
			],
			{ u1: { id: "u1", firstName: "Alice" } },
		);

		fireEvent.change(await screen.findByTestId("description-input"), {
			target: { value: "Weekly shop" },
		});
		fireEvent.change(screen.getByTestId("amount-input"), {
			target: { value: "100" },
		});

		fireEvent.click(screen.getByTestId("budget-allocation-add"));
		const secondRow = await screen.findByTestId("budget-allocation-row-1");
		fireEvent.click(within(secondRow).getByTestId("budget-radio-Vacation"));
		fireEvent.change(screen.getByTestId("budget-allocation-amount-1"), {
			target: { value: "40" },
		});
		fireEvent.change(screen.getByTestId("budget-allocation-amount-0"), {
			target: { value: "60" },
		});

		fireEvent.click(screen.getByTestId("submit-button"));

		await waitFor(() => expect(post).toHaveBeenCalled());
		const [url, payload] = post.mock.calls[0];
		expect(url).toBe("/dashboard_submit");
		expect(payload.budgets).toEqual([
			{ budgetId: "b1", amount: -60 },
			{ budgetId: "b2", amount: -40 },
		]);
		expect(payload.budget).toBeUndefined();
	});
});

describe("Dashboard - split percentages", () => {
	it("submits a purchase without editing percentages when the default share covers only some members", async () => {
		const post = typedApi.post as jest.Mock;
		post.mockClear();
		renderDashboard();

		// The group pins only u1, so u2 defaults to the leftover 0%.
		expect(
			screen.queryByTestId("split-percentage-warning"),
		).not.toBeInTheDocument();

		fireEvent.change(await screen.findByTestId("description-input"), {
			target: { value: "Weekly shop" },
		});
		fireEvent.change(screen.getByTestId("amount-input"), {
			target: { value: "100" },
		});

		fireEvent.click(screen.getByTestId("submit-button"));

		await waitFor(() => expect(post).toHaveBeenCalled());
		const [url, payload] = post.mock.calls[0];
		expect(url).toBe("/dashboard_submit");
		expect(payload.expense.splitPctShares).toEqual({ u1: 100, u2: 0 });
	});

	it("clears the split total error after the percentages are corrected", async () => {
		const post = typedApi.post as jest.Mock;
		post.mockClear();
		renderDashboard();

		fireEvent.change(await screen.findByTestId("description-input"), {
			target: { value: "Weekly shop" },
		});
		fireEvent.change(screen.getByTestId("amount-input"), {
			target: { value: "100" },
		});

		// u1 40 + u2 0 leaves the split short of 100%.
		fireEvent.change(screen.getByTestId("percentage-input-u1"), {
			target: { value: "40" },
		});
		expect(screen.getByTestId("split-percentage-warning")).toHaveTextContent(
			"Split percentages must total 100% (currently 40%)",
		);

		// The form-level validator blocks the submit, so nothing is posted.
		fireEvent.click(screen.getByTestId("submit-button"));
		expect(post).not.toHaveBeenCalled();

		fireEvent.change(screen.getByTestId("percentage-input-u2"), {
			target: { value: "60" },
		});
		expect(
			screen.queryByTestId("split-percentage-warning"),
		).not.toBeInTheDocument();

		fireEvent.click(screen.getByTestId("submit-button"));

		await waitFor(() => expect(post).toHaveBeenCalled());
		const [, payload] = post.mock.calls[0];
		expect(payload.expense.splitPctShares).toEqual({ u1: 40, u2: 60 });
	});
});
