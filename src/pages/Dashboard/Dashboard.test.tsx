import { render, screen, fireEvent, configure } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { configureStore } from "@reduxjs/toolkit";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "styled-components";
import { theme } from "@/components/theme";
import Dashboard from "./index";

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

function renderDashboard(budgets = [{ id: "b1", budgetName: "House", name: "House" }]) {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});

	const store = configureStore({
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
							defaultShare: { u1: 100 },
						},
					},
					usersById: {
						u1: { id: "u1", firstName: "Alice" },
						u2: { id: "u2", firstName: "Bob" },
					},
				},
			},
		}),
	});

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

describe("Dashboard - Purchase-first transaction entry", () => {
	beforeAll(() => configure({ testIdAttribute: "data-test-id" }));
	afterAll(() => configure({ testIdAttribute: "data-testid" }));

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

	it("defaults selected budgets to an equal split and updates amounts", async () => {
		renderDashboard([
			{ id: "b1", budgetName: "Food", name: "Food" },
			{ id: "b2", budgetName: "House", name: "House" },
		]);

		await screen.findByTestId("budget-split-fields");
		fireEvent.change(screen.getByTestId("amount-input"), {
			target: { value: "100" },
		});
		fireEvent.click(screen.getByRole("checkbox", { name: "House" }));

		expect(screen.getByLabelText("Food budget percentage")).toHaveValue(50);
		expect(screen.getByLabelText("House budget percentage")).toHaveValue(50);
		expect(screen.getByTestId("budget-split-amount-b1")).toHaveTextContent(
			"£50.00",
		);
		expect(screen.getByTestId("budget-split-amount-b2")).toHaveTextContent(
			"£50.00",
		);

		fireEvent.change(screen.getByLabelText("Food budget percentage"), {
			target: { value: "30" },
		});
		fireEvent.change(screen.getByLabelText("House budget percentage"), {
			target: { value: "70" },
		});

		expect(screen.getByTestId("budget-split-amount-b1")).toHaveTextContent(
			"£30.00",
		);
		expect(screen.getByTestId("budget-split-amount-b2")).toHaveTextContent(
			"£70.00",
		);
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

	it("renders the transfer form outside the transaction form", async () => {
		renderDashboard([
			{ id: "b1", budgetName: "House", name: "House" },
			{ id: "b2", budgetName: "Vacation", name: "Vacation" },
		]);

		const modeSelector = await screen.findByTestId("transaction-mode-selector");
		fireEvent.change(modeSelector, { target: { value: "transfer" } });
		await screen.findByTestId("dashboard-transfer-container");

		expect(screen.getByLabelText("From budget")).toBeInTheDocument();
		// Nested forms stop the submit event before React's root listener, so the
		// browser navigates instead of calling the transfer mutation.
		expect(screen.getByTestId("expense-form")).toBeInstanceOf(HTMLDivElement);
		expect(screen.getByTestId("expense-form")).not.toBeInstanceOf(
			HTMLFormElement,
		);
	});
});
