import { BudgetSelectActions } from "./components/BudgetSelectActions";
import { useSelector } from "react-redux";
import type { GroupBudgetData, ReduxState } from "split-expense-shared-types";
import {
	ToggleButton,
	ToggleButtonGroup,
} from "./components/ToggleButtonGroup";

interface SelectBudgetProps {
	budgetId: string;
	handleChangeBudget: (val: string) => void;
	disabled?: boolean;
	renameEnabled?: boolean;
	/**
	 * Zero-based row index when several instances are rendered at once (the
	 * multi-budget allocation list). Makes radio ids unique and names the
	 * radiogroup after the row; omit it for the single-selector callers.
	 */
	rowIndex?: number;
}

export const SelectBudget: React.FC<SelectBudgetProps> = ({
	budgetId,
	handleChangeBudget,
	disabled = false,
	renameEnabled = false,
	rowIndex,
}) => {
	const data = useSelector((state: ReduxState) => state.value);

	// Row-scoped ids and group name: without them every allocation row would
	// reuse "radio-{name}" and announce itself as plain "budget".
	const rowPrefix = rowIndex === undefined ? "" : `allocation-${rowIndex + 1}-`;
	const groupLabel =
		rowIndex === undefined ? "budget" : `Budget for allocation ${rowIndex + 1}`;

	// Handle case where data or metadata might not be loaded yet
	const budgets = data?.extra?.group?.budgets || [];

	if (renameEnabled)
		return (
			<BudgetSelectActions
				budgetId={budgetId}
				handleChangeBudget={handleChangeBudget}
				disabled={disabled}
			/>
		);
	return (
		<ToggleButtonGroup
			style={{ width: "100%" }}
			className="mb-2 BudgetSelectionGroup"
			data-test-id="budget-selection-group"
			name="budget"
			ariaLabel={groupLabel}
			value={budgetId}
			onChange={handleChangeBudget}
			disabled={disabled}
		>
			{budgets.map((b: GroupBudgetData) => (
				<ToggleButton
					key={b.id}
					id={`radio-${rowPrefix}${b.budgetName}`}
					data-test-id={`budget-radio-${b.budgetName}`}
					type="radio"
					variant="outline-primary"
					value={b.id}
					checked={budgetId === b.id}
				>
					{b.budgetName}
				</ToggleButton>
			))}
		</ToggleButtonGroup>
	);
};
