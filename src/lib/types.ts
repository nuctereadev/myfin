import type { InvestmentKind, TransactionType } from "./constants";
import type { BudgetPeriodType } from "./accounting";
import type { CategorySlice, MonthSeriesPoint } from "./finance";
import type { DebtDisplayStatus, WalletRole } from "./ledger";
import type { PaymentStatus } from "./payment-status";
import type {
  TaskBucket,
  TaskKind,
  TaskPriority,
  TaskRecurrence,
  TaskStatus,
} from "./task-defs";

export interface CategoryOption {
  key: string;
  label: string;
  icon: string;
  color: string;
  type: TransactionType;
  custom: boolean;
  excludeFromReports?: boolean;
}

export type RangeKey = "month" | "3m" | "year" | "all";

export interface TransactionFilters {
  q?: string;
  category?: string;
  range?: RangeKey;
  page?: number;
}

export type PaymentKind =
  | "BILL"
  | "DEBT"
  | "INSTALLMENT"
  | "SUBSCRIPTION"
  | "RECEIVABLE";

export interface TransactionDto {
  id: string;
  title: string;
  amount: number;
  type: "INCOME" | "EXPENSE";
  category: string;
  categoryLabel: string;
  categoryColor: string;
  categoryIcon: string;
  budgetId: string | null;
  date: string;
  /** Moment the transaction was recorded; its local time is the transaction clock. */
  createdAt: string;
  note: string | null;
  kind?: string;
  paymentSource?: string;
  walletName?: string | null;
  affectsCash?: boolean;
  affectsReports?: boolean;
}

export interface TransactionListResult {
  rows: TransactionDto[];
  total: number;
  page: number;
  pageCount: number;
}

export interface PaymentDto {
  id: string;
  title: string;
  amount: number;
  paidAmount: number;
  remaining: number;
  dueDate: string;
  kind: PaymentKind;
  status: PaymentStatus;
  paidAt: string | null;
  cancelledAt: string | null;
  recurring: boolean;
  note: string | null;
}

export type GoalStatus = "ACTIVE" | "COMPLETED" | "PAUSED" | "ARCHIVED";

export interface GoalContributionDto {
  id: string;
  amount: number;
  direction: "DEPOSIT" | "WITHDRAW";
  date: string;
  note: string | null;
}

export interface GoalDto {
  id: string;
  title: string;
  targetAmount: number;
  savedAmount: number;
  progress: number;
  color: string;
  targetDate: string | null;
  status: GoalStatus;
  priority: number;
  monthlyTarget: number | null;
  description: string | null;
  createdAt: string;
  contributions: GoalContributionDto[];
}

export interface InvestmentDto {
  id: string;
  name: string;
  kind: InvestmentKind;
  amountInvested: number;
  currentValue: number;
  profit: number;
  profitPercent: number | null;
  purchasedAt: string;
  note: string | null;
}

export interface NotificationItem {
  id: string;
  icon: string;
  text: string;
  time: string;
  tone: "info" | "warn" | "ok";
}

export interface DashboardData {
  balance: number;
  balanceTitle: string;
  monthLabel: string;
  monthIncome: number;
  monthExpense: number;
  monthSavings: number;
  balanceChangePct: number | null;
  previousMonthIncome: number;
  previousMonthExpense: number;
  series: MonthSeriesPoint[];
  sparkline: number[] | null;
  categories: CategorySlice[];
  upcoming: PaymentDto[];
  topGoal: GoalDto | null;
  hasAnyTransaction: boolean;
  allocatedTotal: number;
  budgetCommitted: number;
  goalCommitted: number;
  availableBalance: number;
  activeBudgets: number;
}

export interface EnvelopeRow {
  id: string;
  category: string;
  label: string;
  color: string;
  icon: string;
  allocated: number;
  limit: number;
  spent: number;
  remaining: number;
  percent: number;
  periodType: BudgetPeriodType;
  periodLabel: string;
  rollover: boolean;
  isRecurring: boolean;
  note: string | null;
}

export type BudgetRow = EnvelopeRow;

export interface BudgetsData {
  monthLabel: string;
  rows: BudgetRow[];
  totalAllocated: number;
  totalSpent: number;
  totalRemaining: number;
  balance: number;
  available: number;
  goalCommitted: number;
  categoryOptions: CategoryOption[];
  overspent: number;
  warning: number;
}

export interface InvestmentsData {
  investments: InvestmentDto[];
  totalInvested: number;
  totalValue: number;
  totalProfit: number;
  totalProfitPercent: number | null;
  allocation: CategorySlice[];
}

export interface ReportsData {
  series: MonthSeriesPoint[];
  monthLabel: string;
  income: number;
  expense: number;
  savings: number;
  incomeChange: number | null;
  expenseChange: number | null;
  savingsChange: number | null;
  categories: CategorySlice[];
  hasData: boolean;
}

export interface WalletDto {
  id: string;
  name: string;
  type: string;
  customType: string | null;
  icon: string | null;
  color: string | null;
  currency: string;
  initialBalance: number;
  balance: number;
  /** Outstanding credit-card debt (never part of available cash). */
  outstanding: number;
  description: string | null;
  accountNumber: string | null;
  groupId: string | null;
  groupName: string | null;
  isPrimary: boolean;
  isHidden: boolean;
  allowNegative: boolean;
  creditLimit: number | null;
  sortOrder: number;
  role: WalletRole;
  archivedAt: string | null;
  createdAt: string;
  transactionCount: number;
  /** True when the wallet has no financial history and can be deleted forever. */
  canDelete: boolean;
}

export interface WalletGroupDto {
  id: string;
  name: string;
  icon: string | null;
  color: string | null;
  sortOrder: number;
  walletCount: number;
}

export interface WalletOverview {
  wallets: WalletDto[];
  groups: WalletGroupDto[];
  unassignedCash: number;
  totalCash: number;
  totalBank: number;
  totalSavings: number;
  totalInvestments: number;
  totalAssets: number;
  totalLiabilities: number;
  activeCount: number;
  archivedCount: number;
  primaryWalletId: string | null;
}

export interface WalletOptionDto {
  id: string;
  name: string;
  type: string;
  currency: string;
  balance: number;
  isPrimary: boolean;
}

export interface DebtDto {
  id: string;
  type: "PAYABLE" | "RECEIVABLE";
  title: string;
  amount: number;
  paidAmount: number;
  remaining: number;
  personName: string;
  personType: string;
  status: DebtDisplayStatus;
  storedStatus: string;
  createdDate: string;
  dueDate: string | null;
  description: string | null;
  walletId: string | null;
  walletName: string | null;
  attachmentName: string | null;
  attachmentUrl: string | null;
  paymentCount: number;
  lastPaymentDate: string | null;
}

export interface DebtSummary {
  totalPayable: number;
  totalReceivable: number;
  overdueCount: number;
  openCount: number;
  netPosition: number;
}

export interface DebtOverview {
  debts: DebtDto[];
  summary: DebtSummary;
  wallets: { id: string; name: string }[];
}

export interface DebtPaymentDto {
  id: string;
  amount: number;
  date: string;
  walletId: string | null;
  walletName: string | null;
  transactionId: string | null;
  note: string | null;
  reversedAt: string | null;
}

export interface DebtDetail {
  debt: DebtDto;
  payments: DebtPaymentDto[];
  linkedTransactions: {
    id: string;
    title: string;
    amount: number;
    date: string;
    type: string;
    kind: string;
    affectsCash: boolean;
    deletedAt: string | null;
  }[];
  wallets: { id: string; name: string }[];
}

export interface NetWorthOverview {
  totalCash: number;
  unassignedCash: number;
  investments: number;
  investmentWallets: number;
  creditCardLiabilities: number;
  totalAssets: number;
  totalLiabilities: number;
  receivables: number;
  payables: number;
  netPosition: number;
  netWorth: number;
  wallets: WalletDto[];
  receivableCount: number;
  payableCount: number;
  overdueCount: number;
}

export interface ReconciliationRow {
  id: string;
  walletId: string;
  walletName: string;
  calculatedBalance: number;
  actualBalance: number;
  difference: number;
  status: string;
  reason: string | null;
  adjustedAmount: number;
  remaining: number;
  documentNumber: string | null;
  reversalTransactionId: string | null;
  largeDifference: boolean;
  note: string | null;
  reconciliationDate: string;
  adjustmentTransactionId: string | null;
  createdAt: string;
  isDraft: boolean;
}

export interface ReconciliationTransaction {
  id: string;
  title: string;
  amount: number;
  type: string;
  kind: string;
  category: string;
  date: string;
  verifiedAt: string | null;
  walletId: string | null;
}

export interface ReconciliationDuplicate {
  title: string;
  amount: number;
  type: string;
  date: string;
  count: number;
}

export interface ReconciliationData {
  wallets: WalletDto[];
  selected: WalletDto | null;
  transactions: ReconciliationTransaction[];
  history: ReconciliationRow[];
  unverifiedCount: number;
  duplicates: ReconciliationDuplicate[];
  lastReconciliation: ReconciliationRow | null;
}

export interface AdvancedRange {
  key: "today" | "week" | "month" | "last-month" | "year" | "custom";
  label: string;
  start: Date;
  end: Date;
}

export interface WalletHistoryPoint {
  key: string;
  label: string;
  cash: number;
  receivables: number;
  payables: number;
  netWorth: number;
}

export interface AdvancedReportsData {
  range: AdvancedRange;
  income: number;
  expense: number;
  savings: number;
  cashFlow: number;
  thirdPartyExpenses: number;
  categories: { key: string; label: string; color: string; amount: number; percent: number }[];
  thirdPartyList: {
    id: string;
    title: string;
    amount: number;
    date: string;
    personName: string | null;
  }[];
  series: MonthSeriesPoint[];
  history: WalletHistoryPoint[];
  receivables: number;
  payables: number;
  outstandingLiabilities: number;
  debtCreated: number;
  debtPayments: number;
  receivableCreated: number;
  receivableCollected: number;
  walletBalances: WalletDto[];
}

export interface ActivityRow {
  id: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  actorEmail: string | null;
  before: unknown;
  after: unknown;
  note: string | null;
  createdAt: string;
}

export interface WalletDetailFilters {
  from?: string;
  to?: string;
  type?: string;
  category?: string;
  min?: number;
  max?: number;
}

export interface WalletTransactionDto {
  id: string;
  title: string;
  amount: number;
  type: string;
  kind: string;
  category: string;
  categoryLabel: string;
  categoryColor: string;
  date: string;
  note: string | null;
  verifiedAt: string | null;
  affectsCash: boolean;
  affectsReports: boolean;
}

export interface WalletTransferItem {
  id: string;
  direction: "IN" | "OUT";
  otherWalletId: string;
  otherWalletName: string;
  amount: number;
  date: string;
  note: string | null;
  reference: string | null;
  cancelledAt: string | null;
}

export interface WalletReconciliationItem {
  id: string;
  calculatedBalance: number;
  actualBalance: number;
  difference: number;
  status: string;
  reason: string | null;
  adjustedAmount: number;
  remaining: number;
  documentNumber: string | null;
  reversalTransactionId: string | null;
  note: string | null;
  reconciliationDate: string;
  adjustmentTransactionId: string | null;
  createdAt: string;
}

export interface WalletStats {
  opening: number;
  income: number;
  expenses: number;
  transfersIn: number;
  transfersOut: number;
  netCashFlow: number;
  monthIncome: number;
  monthExpense: number;
}

export interface WalletCategorySlice {
  key: string;
  label: string;
  color: string;
  amount: number;
  percent: number;
}

export interface WalletDuplicate {
  title: string;
  amount: number;
  date: string;
  count: number;
}

export interface WalletDetail {
  wallet: WalletDto;
  stats: WalletStats;
  transactions: WalletTransactionDto[];
  totalTransactions: number;
  outgoingTransfers: WalletTransferItem[];
  incomingTransfers: WalletTransferItem[];
  reconciliations: WalletReconciliationItem[];
  series: MonthSeriesPoint[];
  categories: WalletCategorySlice[];
  categoryOptions: { key: string; label: string }[];
  filters: WalletDetailFilters;
  suggestedDuplicates: WalletDuplicate[];
}

export interface AccountingDocument {
  id: string;
  documentNumber: string | null;
  walletId: string;
  walletName: string;
  calculatedBalance: number;
  actualBalance: number;
  difference: number;
  adjustedAmount: number;
  remaining: number;
  direction: "INCREASE" | "DECREASE" | "NONE";
  reason: string | null;
  status: string;
  note: string | null;
  date: string;
  createdAt: string;
  isDraft: boolean;
  isReversed: boolean;
  adjustmentTransactionId: string | null;
  reversalTransactionId: string | null;
}

export interface DocumentSearchInput {
  number?: string;
  walletId?: string;
  reason?: string;
  status?: string;
  dateFrom?: string;
  dateTo?: string;
  minAmount?: number;
  maxAmount?: number;
  direction?: "ALL" | "INCREASE" | "DECREASE";
}

export interface AccountingDocumentCenter {
  documents: AccountingDocument[];
  wallets: { id: string; name: string }[];
  totals: {
    count: number;
    adjusted: number;
    outstanding: number;
  };
}

export interface TaskDto {
  id: string;
  title: string;
  description: string | null;
  kind: TaskKind;
  status: TaskStatus;
  priority: TaskPriority;
  recurrence: TaskRecurrence;
  dueDate: string | null;
  dueTime: string | null;
  reminderDays: number;
  targetCount: number | null;
  tags: string[];
  color: string | null;
  createdAt: string;
  lastCompletedAt: string | null;
  completionCount: number;
  bucket: TaskBucket;
  done: boolean;
  doneToday: boolean;
  progress: { done: number; target: number; percent: number } | null;
  streak: number | null;
  daysUntil: number | null;
}

export interface TaskStats {
  open: number;
  today: number;
  overdue: number;
  doneToday: number;
  goals: number;
  goalsDone: number;
  streak: number;
  total: number;
}

export interface TaskBoardData {
  tasks: TaskDto[];
  stats: TaskStats;
  history: { key: string; label: number; count: number; isToday: boolean }[];
  todayKey: string;
  todayISO: string;
  monthLabel: string;
}
