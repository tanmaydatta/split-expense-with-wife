import { useCallback, useMemo } from "react";
import styled from "styled-components";
import { useStore } from "@tanstack/react-form";
import { Button } from "@/components/Button";
import { Input } from "@/components/Form/Input";
import { Select } from "@/components/Form/Select";
import {
	SplitPercentageContainer,
	SplitPercentageInputContainer,
} from "@/components/Form/Layout";
import { SelectBudget } from "@/SelectBudget";
import { CreditDebit } from "./CreditDebit";
import { CURRENCIES } from "split-expense-shared-types";
import type {
	BudgetAllocation,
	Currency,
	DashboardUser,
} from "split-expense-shared-types";
import type { TransactionEntryMode } from "./transactionModes";
import { isBalanced, newAllocation, sumAllocations } from "./helpers";

interface FormFieldsProps {
	form: any;
	loading: boolean;
	addExpense: boolean;
	updateBudget: boolean;
	users: DashboardUser[];
	usersState: DashboardUser[];
	updateUserPercentage: (userId: string, percentage: number) => void;
}

export function DescriptionField({
	form,
	loading,
}: Pick<FormFieldsProps, "form" | "loading">) {
	return (
		<>
			<label>Description</label>
			<form.Field name="description">
				{(field: any) => (
					<Input
						type="text"
						placeholder="Enter description"
						name="description"
						data-test-id="description-input"
						value={field.state.value}
						onChange={(e) => field.handleChange(e.target.value)}
						disabled={loading}
						required
						minLength={2}
						maxLength={100}
						title="Please enter a description between 2-100 characters"
					/>
				)}
			</form.Field>
		</>
	);
}

export function AmountField({
	form,
	loading,
}: Pick<FormFieldsProps, "form" | "loading">) {
	return (
		<>
			<label>Amount</label>
			<form.Field name="amount">
				{(field: any) => (
					<Input
						type="number"
						placeholder="Enter amount"
						name="amount"
						data-test-id="amount-input"
						step="0.01"
						min="0.01"
						max="999999"
						value={field.state.value ? field.state.value.toString() : ""}
						onChange={(e) => {
							const value = e.target.value;
							field.handleChange(
								value ? parseFloat(value) : (undefined as any),
							);
						}}
						disabled={loading}
						required
						title="Please enter a valid amount greater than 0"
					/>
				)}
			</form.Field>
		</>
	);
}

const SplitTotalWarning = styled.p`
	grid-column: 1 / -1;
	margin: 0.25rem 0 0;
	font-size: ${({ theme }) => theme.fontSizes.small};
	line-height: 1.4;
	color: ${({ theme }) => theme.colors.danger};
`;

export function SplitPercentageFields({
	className,
	users,
	updateUserPercentage,
	loading,
	addExpense,
}: Pick<
	FormFieldsProps,
	"users" | "updateUserPercentage" | "loading" | "addExpense"
> & { className?: string }) {
	if (!addExpense) return null;

	// The form-level validator blocks submit on a bad total, so say why rather
	// than letting the click silently do nothing.
	const totalPercentage = users.reduce(
		(sum, user) => sum + (user.percentage || 0),
		0,
	);
	const totalLabel = Math.round(totalPercentage * 100) / 100;

	return (
		<SplitPercentageContainer className={className}>
			{users.map((u: DashboardUser) => (
				<SplitPercentageInputContainer key={u.Id}>
					<label>{u.FirstName}</label>
					<Input
						type="number"
						placeholder="Percentage"
						data-test-id={`percentage-input-${u.Id}`}
						step="0.01"
						min="0"
						max="100"
						value={u.percentage?.toString() || ""}
						onChange={(e) =>
							updateUserPercentage(u.Id, parseFloat(e.target.value) || 0)
						}
						disabled={loading}
						required={addExpense}
						title="Please enter a percentage between 0-100"
					/>
				</SplitPercentageInputContainer>
			))}
			{Math.abs(totalPercentage - 100) > 0.01 && (
				<SplitTotalWarning
					role="alert"
					data-test-id="split-percentage-warning"
				>
					Split percentages must total 100% (currently {totalLabel}%)
				</SplitTotalWarning>
			)}
		</SplitPercentageContainer>
	);
}

export function CurrencyField({
	form,
	loading,
}: Pick<FormFieldsProps, "form" | "loading">) {
	return (
		<>
			<label>Currency</label>
			<form.Field name="currency">
				{(field: any) => (
					<Select
						value={field.state.value}
						onChange={(e) =>
							field.handleChange(e.target.value as Currency)
						}
						className="currency-select"
						name="currency"
						data-test-id="currency-select"
						disabled={loading}
						required
						title="Please select a currency"
					>
						{CURRENCIES.map((currency) => (
							<option key={currency} value={currency}>
								{currency}
							</option>
						))}
					</Select>
				)}
			</form.Field>
		</>
	);
}

export function PaidByField({
	form,
	loading,
	addExpense,
	usersState,
}: Pick<FormFieldsProps, "form" | "loading" | "addExpense" | "usersState">) {
	if (!addExpense) return null;

	return (
		<>
			<label>Paid By</label>
			<form.Field name="paidBy">
				{(field: any) => (
					<Select
						value={field.state.value || ""}
						onChange={(e) => field.handleChange(e.target.value)}
						className="paid-by-select"
						name="paidBy"
						data-test-id="paid-by-select"
						disabled={loading}
						required={addExpense}
						title="Please select who paid for this expense"
					>
						<option value="">Select who paid</option>
						{usersState.map((user) => (
							<option key={user.Id} value={user.Id}>
								{user.FirstName}
							</option>
						))}
					</Select>
				)}
			</form.Field>
		</>
	);
}

export function BudgetFields({
	form,
	loading,
	updateBudget,
	showCreditDebit = true,
}: Pick<FormFieldsProps, "form" | "loading" | "updateBudget"> & {
	showCreditDebit?: boolean;
}) {
	if (!updateBudget) return null;

	return (
		<div className="budget-fields-container" data-test-id="budget-selector">
			{showCreditDebit && (
				<>
					<label>Adjustment Type</label>
					<form.Field name="creditDebit">
						{(field: any) => (
							<CreditDebit
								budget={field.state.value || "Debit"}
								handleChangeBudget={(value: string) =>
									field.handleChange(value as "Credit" | "Debit")
								}
								disabled={loading}
							/>
						)}
					</form.Field>
				</>
			)}
			<label>Budget</label>
			<form.Field name="budgetId">
				{(field: any) => (
					<SelectBudget
						budgetId={field.state.value || ""}
						handleChangeBudget={(value: string) => field.handleChange(value)}
						disabled={loading}
					/>
				)}
			</form.Field>
		</div>
	);
}

interface TransactionModeSelectorProps {
	mode: TransactionEntryMode;
	onModeChange: (mode: TransactionEntryMode) => void;
	disabled?: boolean;
	hasBudgets: boolean;
}

export function TransactionModeSelector({
	mode,
	onModeChange,
	disabled = false,
	hasBudgets,
}: TransactionModeSelectorProps) {
	return (
		<div
			className="transaction-mode-field"
			data-test-id="transaction-mode-section"
		>
			<label
				htmlFor="transaction-mode-selector"
				className="transaction-mode-label"
			>
				Action
			</label>
			<Select
				id="transaction-mode-selector"
				data-test-id="transaction-mode-selector"
				className="transaction-mode-select form-select"
				value={mode}
				onChange={(e) =>
					onModeChange(e.target.value as TransactionEntryMode)
				}
				disabled={disabled}
			>
				{hasBudgets && (
					<option value="purchase">Purchase (Expense + Budget)</option>
				)}
				<option value="split_only">Split only (No budget impact)</option>
				{hasBudgets && (
					<option value="budget_adjustment">
						Budget adjustment / Funding
					</option>
				)}
				{hasBudgets && (
					<option value="transfer">Transfer between budgets</option>
				)}
			</Select>
			{mode === "split_only" && (
				<small
					className="transaction-mode-hint"
					data-test-id="split-only-hint"
				>
					Splits costs between household members without deducting from any budget.
				</small>
			)}
			{mode === "budget_adjustment" && (
				<small
					className="transaction-mode-hint"
					data-test-id="budget-adjustment-hint"
				>
					Directly adjusts a budget (Credit to fund, Debit to deduct) without member debt splits.
				</small>
			)}
			{mode === "transfer" && (
				<small
					className="transaction-mode-hint"
					data-test-id="transfer-hint"
				>
					Moves funds between two budgets without creating an expense.
				</small>
			)}
		</div>
	);
}

export function ActionSelection({
	form,
	loading,
}: Pick<FormFieldsProps, "form" | "loading">) {
	return (
		<div className="action-selection">
			<label>Actions to perform:</label>
			<div className="checkbox-group">
				<label className="checkbox-label">
					<form.Field name="addExpense">
						{(field: any) => (
							<input
								type="checkbox"
								data-test-id="add-expense-checkbox"
								checked={field.state.value}
								onChange={(e) => field.handleChange(e.target.checked)}
								disabled={loading}
							/>
						)}
					</form.Field>
					Add Expense
				</label>
				<label className="checkbox-label">
					<form.Field name="updateBudget">
						{(field: any) => (
							<input
								type="checkbox"
								data-test-id="update-budget-checkbox"
								checked={field.state.value}
								onChange={(e) => field.handleChange(e.target.checked)}
								disabled={loading}
							/>
						)}
					</form.Field>
					Update Budget
				</label>
			</div>
		</div>
	);
}

export interface BudgetAllocationControls {
	rows: BudgetAllocation[];
	remaining: number;
	issue: string;
	updateRow: (index: number, patch: Partial<BudgetAllocation>) => void;
	addRow: () => void;
	removeRow: (index: number) => void;
}

// Allocation rows live in the form so the submit mapper can sign and forward
// them. Until the user edits the list there is one implicit row mirroring
// budgetId/amount, which keeps an untouched purchase on the legacy payload.
export function useBudgetAllocations(form: any): BudgetAllocationControls {
	const stored = useStore(
		form.store,
		(state: any) =>
			state.values.budgetAllocations as BudgetAllocation[] | undefined,
	);
	const budgetId = useStore(
		form.store,
		(state: any) => state.values.budgetId as string | undefined,
	);
	const amount = useStore(
		form.store,
		(state: any) => state.values.amount as number | undefined,
	);

	const rows = useMemo<BudgetAllocation[]>(() => {
		if (stored && stored.length > 0) {
			return stored;
		}
		return [{ budgetId: budgetId ?? "", amount: amount ?? 0 }];
	}, [stored, budgetId, amount]);

	const commit = useCallback(
		(next: BudgetAllocation[]) => {
			form.setFieldValue("budgetAllocations", next);
			// The shared schema still requires a single budgetId while updateBudget is set.
			form.setFieldValue("budgetId", next[0]?.budgetId ?? "");
		},
		[form],
	);

	const updateRow = useCallback(
		(index: number, patch: Partial<BudgetAllocation>) => {
			commit(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
		},
		[commit, rows],
	);

	const addRow = useCallback(
		() => commit([...rows, newAllocation()]),
		[commit, rows],
	);

	const removeRow = useCallback(
		(index: number) => {
			if (rows.length <= 1) return;
			commit(rows.filter((_, i) => i !== index));
		},
		[commit, rows],
	);

	// Compare in integer cents so an exact split is not blocked by float drift.
	const remaining = useMemo(
		() =>
			(Math.round((amount ?? 0) * 100) -
				Math.round(sumAllocations(rows) * 100)) /
			100,
		[amount, rows],
	);

	const issue = useMemo(() => {
		if (rows.some((row) => !row.budgetId)) {
			return "Choose a budget for every allocation";
		}
		if (new Set(rows.map((row) => row.budgetId)).size !== rows.length) {
			return "Each budget can only be allocated once";
		}
		if (!isBalanced(rows, amount ?? 0)) {
			return "Budget allocations must add up to the transaction amount";
		}
		return "";
	}, [rows, amount]);

	return { rows, remaining, issue, updateRow, addRow, removeRow };
}

const AllocationRowLayout = styled.div`
	display: grid;
	grid-template-columns: minmax(0, 1fr) minmax(110px, 150px) auto;
	align-items: end;
	gap: ${({ theme }) => theme.spacing.small};
	margin-bottom: ${({ theme }) => theme.spacing.small};

	@media (max-width: 600px) {
		grid-template-columns: minmax(0, 1fr);
		align-items: stretch;
	}
`;

const AllocationAmountField = styled.div`
	display: flex;
	flex-direction: column;
	width: 100%;

	label {
		margin: 0 0 0.25rem;
		font-size: ${({ theme }) => theme.fontSizes.small};
		font-weight: 500;
		color: ${({ theme }) => theme.colors.secondary};
	}

	input {
		margin-bottom: 0;
	}
`;

const AllocationStatus = styled.p<{ $invalid?: boolean }>`
	margin: 0.25rem 0 0.5rem;
	font-size: ${({ theme }) => theme.fontSizes.small};
	line-height: 1.4;
	color: ${({ $invalid, theme }) =>
		$invalid ? theme.colors.danger : theme.colors.secondary};

	strong {
		color: ${({ $invalid, theme }) =>
			$invalid ? theme.colors.danger : theme.colors.dark};
	}
`;

const AllocationAddRow = styled.div`
	display: flex;
	justify-content: flex-start;
	margin-bottom: ${({ theme }) => theme.spacing.small};

	button {
		flex: 0 0 auto;
	}
`;

export function BudgetAllocationFields({
	form,
	loading,
}: Pick<FormFieldsProps, "form" | "loading">) {
	const { rows, remaining, issue, updateRow, addRow, removeRow } =
		useBudgetAllocations(form);
	const currency = useStore(
		form.store,
		(state: any) => state.values.currency as string | undefined,
	);

	const remainingLabel = useMemo(() => {
		try {
			return new Intl.NumberFormat("en", {
				style: "currency",
				currency: currency ?? "USD",
			}).format(remaining);
		} catch {
			return remaining.toFixed(2);
		}
	}, [remaining, currency]);

	return (
		<div className="budget-allocation-fields" data-test-id="budget-selector">
			<label>Budgets</label>
			{rows.map((row, index) => (
				<AllocationRowLayout
					key={index}
					data-test-id={`budget-allocation-row-${index}`}
				>
					<SelectBudget
						budgetId={row.budgetId}
						handleChangeBudget={(value: string) =>
							updateRow(index, { budgetId: value })
						}
						disabled={loading}
						rowIndex={index}
					/>
					<AllocationAmountField>
						<label htmlFor={`budget-allocation-amount-${index}`}>Amount</label>
						<Input
							id={`budget-allocation-amount-${index}`}
							type="number"
							inputMode="decimal"
							placeholder="0.00"
							step="0.01"
							min="0"
							data-test-id={`budget-allocation-amount-${index}`}
							value={row.amount ? row.amount.toString() : ""}
							onChange={(e) =>
								updateRow(index, {
									amount: e.target.value ? parseFloat(e.target.value) : 0,
								})
							}
							disabled={loading}
						/>
					</AllocationAmountField>
					<Button
						type="button"
						data-test-id={`budget-allocation-remove-${index}`}
						onClick={() => removeRow(index)}
						disabled={loading || rows.length <= 1}
						aria-label={`Remove budget allocation ${index + 1}`}
					>
						Remove
					</Button>
				</AllocationRowLayout>
			))}
			<AllocationAddRow>
				<Button
					type="button"
					data-test-id="budget-allocation-add"
					onClick={addRow}
					disabled={loading}
				>
					Add budget
				</Button>
			</AllocationAddRow>
			<AllocationStatus data-test-id="budget-allocation-remaining">
				Remaining: <strong>{remainingLabel}</strong>
			</AllocationStatus>
			{issue && (
				<AllocationStatus
					$invalid
					role="alert"
					data-test-id="budget-allocation-warning"
				>
					{issue}
				</AllocationStatus>
			)}
		</div>
	);
}
