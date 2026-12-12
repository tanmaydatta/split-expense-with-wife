import { CategoryBadge, CategoryEditor } from "@/components/Categories";
import { BankRecordLinks } from "@/pages/BankImport/BankRecordLinks";
import { Card } from "@/components/Card";
import { ArrowDownUp, Calendar, CardText, Coin, XLg } from "@/components/Icons";
import { LinkedBudgetEntries } from "@/components/LinkedBudgetEntries";
import { useTransaction } from "@/hooks/useTransaction";
import { getCurrencySymbol } from "@/utils/currency";
import { dateToFullStr } from "@/utils/date";
import { resolveLinkedBudgetEntries } from "@/utils/linkedBudgetEntries";
import React from "react";
import type {
	BudgetEntry,
	FrontendTransaction,
} from "split-expense-shared-types";
import "./TransactionCard.css";

interface TransactionCardProps {
 selectionMode?: boolean;
	transaction: FrontendTransaction;
	isSelected?: boolean;
	onSelect?: (transaction: FrontendTransaction) => void;
	onDelete?: (id: string) => void;
	children?: React.ReactNode; // For expanded details
	/** When true the card renders in "always expanded" mode (used by TransactionDetail page) */
	expanded?: boolean;
	/** Pre-fetched linked budget entries (used by TransactionDetail page to avoid double fetch) */
	linkedBudgetEntries?: BudgetEntry[];
	/** Pre-fetched first linked budget entry, kept for callers that only know the legacy field */
	linkedBudgetEntry?: BudgetEntry;
}

export const TransactionCard: React.FC<TransactionCardProps> = ({
	transaction,
 selectionMode = false,
	isSelected = false,
	onSelect,
	onDelete,
	children,
	expanded = false,
	linkedBudgetEntries: linkedBudgetEntriesProp,
	linkedBudgetEntry: linkedBudgetEntryProp,
}) => {
	const isExpanded = !selectionMode && (expanded || isSelected);

	// Fetch full transaction detail when expanded so we can show the linked budget entries.
	// Skip when the TransactionDetail page already pre-fetched them.
	const hasPrefetchedLinks =
		(linkedBudgetEntriesProp?.length ?? 0) > 0 || !!linkedBudgetEntryProp;
	const { data: txDetail } = useTransaction(
		isExpanded && !hasPrefetchedLinks ? transaction.transactionId : undefined,
	);

	const fetchedEntries = resolveLinkedBudgetEntries(txDetail);
	const linkedBudgetEntries =
		linkedBudgetEntriesProp?.length
			? linkedBudgetEntriesProp
			: fetchedEntries.length
				? fetchedEntries
				: linkedBudgetEntryProp
					? [linkedBudgetEntryProp]
					: [];
	// Category inheritance still follows the first link; splitting categories per
	// budget entry is a separate concern.
	const linkedBudgetEntry = linkedBudgetEntries[0];

	const handleClick = () => {
		if (onSelect) {
			onSelect(transaction);
		}
	};

	return (
		<Card
			className="transaction-card"
			data-test-id="transaction-card"
			data-transaction-id={transaction.transactionId}
			onClick={handleClick}
		>
			<CategoryBadge record={transaction}/>
			<div className="transaction-card-header">
				<div className="transaction-date">
					<Calendar />
					<span>{dateToFullStr(new Date(transaction.date))}</span>
				</div>
				{!selectionMode && onDelete && (
					<button
						className="delete-button"
						data-test-id="delete-button"
						onClick={(e) => {
							e.stopPropagation();
							onDelete(transaction.transactionId);
						}}
						aria-label="Delete transaction"
					>
						<XLg />
					</button>
				)}
			</div>

			<div className="transaction-card-content">
				<div className="transaction-description">
					<CardText />
					<span>{transaction.description}</span>
				</div>

				<div className="transaction-amounts">
					<div className="transaction-total">
						<Coin />
						<span className="total-value">
							{getCurrencySymbol(transaction.currency)}
							{Math.abs(transaction.totalAmount).toFixed(2)}
						</span>
					</div>

					<div
						className={`transaction-share-container ${
							transaction.totalOwed > 0
								? "positive"
								: transaction.totalOwed < 0
									? "negative"
									: "zero"
						}`}
					>
						<div className="share-icon">
							<ArrowDownUp />
						</div>
						<span className="share-value">
							{transaction.totalOwed !== 0 &&
								(transaction.totalOwed > 0 ? "+" : "-")}
							{getCurrencySymbol(transaction.currency)}
							{Math.abs(transaction.totalOwed).toFixed(2)}
						</span>
					</div>
				</div>
			</div>

			{/* Expandable Details */}
			{isExpanded && children && (
				<div className="transaction-card-details">{children}</div>
			)}

			{isExpanded && <CategoryEditor kind="expense" id={transaction.transactionId} record={txDetail?.transaction ?? transaction} linked={linkedBudgetEntry}/>}
 {isExpanded && <BankRecordLinks transactionId={transaction.transactionId} />}

			{/* Linked budget entries: one row per budget the expense was paid from */}
			{isExpanded && (
				<LinkedBudgetEntries entries={linkedBudgetEntries} withDateIcon />
			)}
		</Card>
	);
};
