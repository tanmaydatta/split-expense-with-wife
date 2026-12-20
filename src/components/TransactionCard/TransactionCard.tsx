import { CategoryBadge, CategoryEditor } from "@/components/Categories";
import { BankRecordLinks } from "@/pages/BankImport/BankRecordLinks";
import { Card } from "@/components/Card";
import { ArrowDownUp, Calendar, CardText, Coin, XLg } from "@/components/Icons";
import { useTransaction } from "@/hooks/useTransaction";
import { getCurrencySymbol } from "@/utils/currency";
import { dateToFullStr } from "@/utils/date";
import React from "react";
import { Link } from "react-router-dom";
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
	/** Pre-fetched linked budget entry (used by TransactionDetail page to avoid double fetch) */
	linkedBudgetEntry?: BudgetEntry;
	/** Pre-fetched linked budget entries for split-budget expenses */
	linkedBudgetEntries?: BudgetEntry[];
}

export const TransactionCard: React.FC<TransactionCardProps> = ({
	transaction,
 selectionMode = false,
	isSelected = false,
	onSelect,
	onDelete,
	children,
	expanded = false,
	linkedBudgetEntry: linkedBudgetEntryProp,
	linkedBudgetEntries: linkedBudgetEntriesProp,
}) => {
	const isExpanded = !selectionMode && (expanded || isSelected);

	// Fetch full transaction detail when expanded so we can show linked budget entries.
	// Skip if linked entries were already supplied via props (TransactionDetail page pre-fetches them).
	const hasPrefetchedLinked = Boolean(
		linkedBudgetEntriesProp || linkedBudgetEntryProp,
	);
	const { data: txDetail } = useTransaction(
		isExpanded && !hasPrefetchedLinked
			? transaction.transactionId
			: undefined,
	);

	const linkedBudgetEntries = linkedBudgetEntriesProp ??
		(linkedBudgetEntryProp
			? [linkedBudgetEntryProp]
			: txDetail?.linkedBudgetEntries ??
				(txDetail?.linkedBudgetEntry ? [txDetail.linkedBudgetEntry] : []));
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

			{/* Linked budget entries section */}
			{isExpanded && linkedBudgetEntries.length > 0 && (
				<section
					className="linked-sibling"
					data-test-id="transaction-card-linked-budget"
				>
					<h4>
						{linkedBudgetEntries.length === 1
							? "Linked budget entry"
							: "Linked budget entries"}
					</h4>
					{linkedBudgetEntries.map((entry) => (
						<div
							key={entry.id}
							className="linked-sibling-entry"
							data-test-id="transaction-card-linked-budget-entry"
							data-budget-entry-id={entry.id}
						>
							<p className="linked-sibling-date">
								<Calendar />
								<span>{dateToFullStr(new Date(entry.addedTime))}</span>
							</p>
							<p>
								<strong>{entry.name}</strong>: {entry.description}
							</p>
							<p
								className={`linked-budget-amount ${
									entry.amount >= 0 ? "positive" : "negative"
								}`}
							>
								Amount: {entry.amount >= 0 ? "+" : "-"}
								{getCurrencySymbol(entry.currency)}
								{Math.abs(entry.amount).toFixed(2)}
							</p>
							<Link
								to={`/budget-entry/${entry.id}`}
								data-test-id="view-linked-budget-entry"
								data-budget-entry-id={entry.id}
							>
								View budget entry →
							</Link>
						</div>
					))}
				</section>
			)}
		</Card>
	);
};
