/**
 * Single source of truth for MyFin's financial arithmetic.
 *
 * Money is stored as whole Toman in PostgreSQL BIGINT. These helpers use
 * bigint for every aggregation so reports, debt balances and wallet balances
 * cannot drift through floating point arithmetic.
 */

export type LedgerType = "INCOME" | "EXPENSE";

export interface LedgerTransaction {
  amount: bigint | number;
  type: LedgerType | string;
  affectsCash?: boolean;
  affectsReports?: boolean;
  kind?: string;
  deletedAt?: Date | null;
}

export function toBigInt(value: bigint | number): bigint {
  return typeof value === "bigint" ? value : BigInt(Math.round(value));
}

export function toSafeNumber(value: bigint): number {
  // Amounts are validated below one trillion Toman, well inside Number's
  // exact-integer range. BigInt remains the storage and aggregation type.
  return Number(value);
}

export function sumBigInt(values: Iterable<bigint>): bigint {
  let total = 0n;
  for (const value of values) total += value;
  return total;
}

/** Signed effect on real cash. Third-party purchases must stay at zero. */
export function cashDelta(transaction: LedgerTransaction): bigint {
  if (transaction.deletedAt) return 0n;
  if (transaction.affectsCash === false) return 0n;
  const amount = toBigInt(transaction.amount);
  return transaction.type === "INCOME" ? amount : -amount;
}

/** True when the row belongs in income/expense reporting totals. */
export function affectsReports(transaction: LedgerTransaction): boolean {
  if (transaction.deletedAt) return false;
  return transaction.affectsReports !== false;
}

export function reportIncome(transaction: LedgerTransaction): bigint {
  if (!affectsReports(transaction) || transaction.type !== "INCOME") return 0n;
  return toBigInt(transaction.amount);
}

export function reportExpense(transaction: LedgerTransaction): bigint {
  if (!affectsReports(transaction) || transaction.type !== "EXPENSE") return 0n;
  return toBigInt(transaction.amount);
}

export function walletBalance(input: {
  initialBalance: bigint | number;
  transactions: LedgerTransaction[];
  transfersIn?: bigint | number;
  transfersOut?: bigint | number;
}): bigint {
  let balance = toBigInt(input.initialBalance);
  for (const transaction of input.transactions) {
    balance += cashDelta(transaction);
  }
  balance += toBigInt(input.transfersIn ?? 0);
  balance -= toBigInt(input.transfersOut ?? 0);
  return balance;
}

/** Cash-like wallets hold money; investments are assets; credit cards are debt. */
export type WalletRole = "cash" | "investment" | "credit";

export function walletRole(type: string): WalletRole {
  if (type === "INVESTMENT") return "investment";
  if (type === "CREDIT_CARD") return "credit";
  return "cash";
}

export interface WalletTotalInput {
  type: string;
  balance: bigint | number;
  archived?: boolean;
}

export interface WalletTotals {
  totalCash: bigint;
  totalBank: bigint;
  totalSavings: bigint;
  totalInvestments: bigint;
  totalAssets: bigint;
  totalLiabilities: bigint;
  activeCount: number;
  archivedCount: number;
}

/**
 * Aggregate wallet totals with the correct semantics:
 * - Available cash only contains cash-like wallets plus the legacy unassigned pool.
 * - Credit card limits and outstanding debt are never added to cash.
 * - Investment wallets are tracked separately as assets.
 */
export function walletTotals(
  wallets: WalletTotalInput[],
  unassignedCash: bigint | number = 0,
): WalletTotals {
  let totalCash = toBigInt(unassignedCash);
  let totalBank = 0n;
  let totalSavings = 0n;
  let totalInvestments = 0n;
  let totalLiabilities = 0n;
  let activeCount = 0;
  let archivedCount = 0;

  for (const wallet of wallets) {
    if (wallet.archived) {
      archivedCount += 1;
      continue;
    }
    activeCount += 1;
    const balance = toBigInt(wallet.balance);
    const role = walletRole(wallet.type);
    if (role === "credit") {
      if (balance < 0n) totalLiabilities += -balance;
      continue;
    }
    if (role === "investment") {
      totalInvestments += balance;
      continue;
    }
    totalCash += balance;
    if (wallet.type === "BANK") totalBank += balance;
    if (wallet.type === "SAVINGS" || wallet.type === "EMERGENCY") {
      totalSavings += balance;
    }
  }

  return {
    totalCash,
    totalBank,
    totalSavings,
    totalInvestments,
    totalAssets: totalCash + totalInvestments,
    totalLiabilities,
    activeCount,
    archivedCount,
  };
}

/** Credit cards may go negative. Other wallets need `allowNegative` to do so. */
export function walletCanGoNegative(input: {
  type: string;
  allowNegative?: boolean;
}): boolean {
  return input.type === "CREDIT_CARD" || Boolean(input.allowNegative);
}

export function debtRemaining(amount: bigint | number, paidAmount: bigint | number): bigint {
  const remaining = toBigInt(amount) - toBigInt(paidAmount);
  return remaining > 0n ? remaining : 0n;
}

/** Stored status is never allowed to say PAID before the amount is covered. */
export function statusAfterPayment(
  amount: bigint | number,
  paidAmount: bigint | number,
): "UNPAID" | "PARTIALLY_PAID" | "PAID" {
  const total = toBigInt(amount);
  const paid = toBigInt(paidAmount);
  if (paid <= 0n) return "UNPAID";
  if (paid >= total) return "PAID";
  return "PARTIALLY_PAID";
}

export type DebtDisplayStatus =
  | "UNPAID"
  | "PARTIALLY_PAID"
  | "PAID"
  | "OVERDUE"
  | "CANCELLED";

export function debtDisplayStatus(
  debt: {
    amount: bigint | number;
    paidAmount: bigint | number;
    status: string;
    dueDate?: Date | null;
    cancelledAt?: Date | null;
  },
  now = new Date(),
): DebtDisplayStatus {
  if (debt.status === "CANCELLED" || debt.cancelledAt) return "CANCELLED";
  const remaining = debtRemaining(debt.amount, debt.paidAmount);
  if (remaining <= 0n) return "PAID";
  if (debt.dueDate && debt.dueDate.getTime() < now.getTime()) return "OVERDUE";
  if (debt.paidAmount > 0) return "PARTIALLY_PAID";
  return "UNPAID";
}

export function isDebtOpen(status: string): boolean {
  return status !== "PAID" && status !== "CANCELLED";
}

/** Positive means money actually owed by the user, negative means net credit. */
export function netDebtPosition(
  receivables: bigint | number,
  payables: bigint | number,
): bigint {
  return toBigInt(payables) - toBigInt(receivables);
}

export function netWorth(input: {
  cash: bigint | number;
  investments?: bigint | number;
  receivables: bigint | number;
  payables: bigint | number;
}): bigint {
  return (
    toBigInt(input.cash) +
    toBigInt(input.investments ?? 0) +
    toBigInt(input.receivables) -
    toBigInt(input.payables)
  );
}

/** Actual minus calculated; never mutates a balance by itself. */
export function reconciliationDifference(
  calculatedBalance: bigint | number,
  actualBalance: bigint | number,
): bigint {
  return toBigInt(actualBalance) - toBigInt(calculatedBalance);
}

/**
 * A difference is "large" when it is at least 10% of the calculated balance
 * (and not trivially small in absolute terms) or exceeds 5,000,000 Toman.
 * The UI must make the user acknowledge it before any adjustment is posted.
 */
export const LARGE_DIFFERENCE_RATIO = 10n; // percent
export const LARGE_DIFFERENCE_MINIMUM = 5_000_000n; // Toman

export function isLargeDifference(
  difference: bigint | number,
  calculatedBalance: bigint | number,
): boolean {
  const diff = absBigInt(difference);
  if (diff === 0n) return false;
  if (diff >= LARGE_DIFFERENCE_MINIMUM) return true;
  const base = absBigInt(calculatedBalance);
  if (base === 0n) return diff > 0n;
  return diff * 100n >= base * LARGE_DIFFERENCE_RATIO;
}

function absBigInt(value: bigint | number): bigint {
  const n = toBigInt(value);
  return n < 0n ? -n : n;
}

/**
 * The part of the difference that has not been corrected yet.
 * Partial adjustments reduce this; the remainder stays visible on the document.
 */
export function remainingAdjustment(
  difference: bigint | number,
  adjustedAmount: bigint | number,
): bigint {
  return toBigInt(difference) - toBigInt(adjustedAmount);
}

/** Signed correction still owed: positive = raise balance, negative = lower it. */
export function adjustmentDirection(
  difference: bigint | number,
  adjustedAmount: bigint | number,
): 1 | -1 | 0 {
  const remaining = remainingAdjustment(difference, adjustedAmount);
  if (remaining > 0n) return 1;
  if (remaining < 0n) return -1;
  return 0;
}

/**
 * Clamps a requested partial correction to the outstanding remainder.
 * Returns `null` when nothing can be adjusted.
 */
export function clampAdjustmentAmount(
  requested: bigint | number | null,
  difference: bigint | number,
  adjustedAmount: bigint | number,
): bigint | null {
  const remaining = remainingAdjustment(difference, adjustedAmount);
  if (remaining === 0n) return null;
  const magnitude = remaining < 0n ? -remaining : remaining;
  if (requested === null || requested === undefined) return magnitude;
  const value = toBigInt(requested);
  if (value <= 0n) return null;
  return value > magnitude ? magnitude : value;
}


export function paymentWithinRemaining(
  amount: bigint | number,
  paidAmount: bigint | number,
  total: bigint | number,
): boolean {
  const value = toBigInt(amount);
  if (value <= 0n) return false;
  return value <= debtRemaining(total, paidAmount);
}

/** A third-party purchase is an expense but has no wallet cash effect. */
export function thirdPartyPurchaseEffect(amount: bigint | number) {
  return {
    expense: toBigInt(amount),
    walletDelta: 0n,
    payable: toBigInt(amount),
  };
}
