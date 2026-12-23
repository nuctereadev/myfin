import { prisma } from "./db";
import type { Prisma } from "@/generated/prisma/client";
import {
  cashDelta,
  debtDisplayStatus,
  debtRemaining,
  isLargeDifference,
  netWorth,
  netDebtPosition,
  remainingAdjustment,
  toBigInt,
  toSafeNumber,
  walletBalance,
  walletRole,
  walletTotals,
  type DebtDisplayStatus,
  type WalletRole,
} from "./ledger";
import {
  endOfJalaliMonth,
  shiftJalaliMonth,
  startOfJalaliMonth,
  toJalali,
} from "./jalali";
import { jalaliMonthName, parseDateInput, tehranCalendarDate } from "./format";
import type { MonthSeriesPoint } from "./finance";
import { getCategoryMap, resolveCategory } from "./categories";

const DAY = 86_400_000;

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
  /** Reason chosen by the user for the correction (MiAD reason list). */
  reason: string | null;
  /** Cumulative amount already corrected; `difference - adjustedAmount` remains. */
  adjustedAmount: number;
  /** What is still outstanding on this document (0 when fully adjusted). */
  remaining: number;
  /** Unique accounting-document number, assigned on first confirmation. */
  documentNumber: string | null;
  reversalTransactionId: string | null;
  /** Difference is big enough that the UI must warn before adjusting. */
  largeDifference: boolean;
  note: string | null;
  reconciliationDate: string;
  adjustmentTransactionId: string | null;
  createdAt: string;
  /** Drafts (no posted adjustment) can still be edited or deleted. */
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

/* -------------------------------------------------------------------------- */
/* Wallet detail models                                                        */
/* -------------------------------------------------------------------------- */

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

function atNoon(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 12));
}

function startOfToday(now = tehranCalendarDate()): Date {
  return atNoon(now);
}

function iso(date: Date | null | undefined): string | null {
  return date ? date.toISOString() : null;
}

export function resolveRange(
  key: string | undefined,
  from?: string | null,
  to?: string | null,
  now = tehranCalendarDate(),
): AdvancedRange {
  const today = startOfToday(now);
  const j = toJalali(today);

  if (key === "today") {
    return {
      key: "today",
      label: "امروز",
      start: today,
      end: new Date(today.getTime() + DAY),
    };
  }

  if (key === "week") {
    const offset = (today.getUTCDay() + 1) % 7;
    const start = new Date(today.getTime() - offset * DAY);
    return { key: "week", label: "این هفته", start, end: new Date(start.getTime() + 7 * DAY) };
  }

  if (key === "last-month") {
    const shifted = shiftJalaliMonth(j.year, j.month, -1);
    return {
      key: "last-month",
      label: `ماه ${jalaliMonthName(shifted.month)}`,
      start: startOfJalaliMonth(shifted.year, shifted.month),
      end: endOfJalaliMonth(shifted.year, shifted.month),
    };
  }

  if (key === "year") {
    return {
      key: "year",
      label: `سال ${j.year}`,
      start: startOfJalaliMonth(j.year, 1),
      end: endOfJalaliMonth(j.year, 12),
    };
  }

  if (key === "custom") {
    const start = from ? new Date(`${from}T00:00:00.000Z`) : null;
    const rawEnd = to ? new Date(`${to}T00:00:00.000Z`) : null;
    if (start && rawEnd && Number.isFinite(start.getTime()) && Number.isFinite(rawEnd.getTime())) {
      return {
        key: "custom",
        label: "بازه سفارشی",
        start,
        end: new Date(rawEnd.getTime() + DAY),
      };
    }
  }

  return {
    key: "month",
    label: `ماه ${jalaliMonthName(j.month)}`,
    start: startOfJalaliMonth(j.year, j.month),
    end: endOfJalaliMonth(j.year, j.month),
  };
}

/* -------------------------------------------------------------------------- */
/* Wallets                                                                     */
/* -------------------------------------------------------------------------- */

export interface CashSummary {
  totalCash: bigint;
  unassignedCash: bigint;
  primary: { id: string; name: string; balance: bigint } | null;
  wallets: { id: string; name: string; type: string; isPrimary: boolean; balance: bigint }[];
}

/**
 * Unified wallet arithmetic used by the dashboard, budgets and the sidebar.
 * Total cash = active cash-like wallet balances + legacy cash without a wallet.
 * Initial balances and wallet transfers are included; archived, investment and
 * credit wallets are excluded from total cash. The primary wallet balance is
 * returned separately so the dashboard can show either view.
 */
export async function getCashSummary(userId: string): Promise<CashSummary> {
  const [wallets, transactions, transfers] = await Promise.all([
    prisma.wallet.findMany({
      where: { userId, deletedAt: null, archivedAt: null },
      select: { id: true, name: true, type: true, isPrimary: true, initialBalance: true },
    }),
    prisma.transaction.findMany({
      where: { userId, deletedAt: null, affectsCash: true },
      select: {
        walletId: true,
        type: true,
        amount: true,
        affectsCash: true,
        deletedAt: true,
      },
    }),
    prisma.walletTransfer.findMany({
      where: { userId, cancelledAt: null },
      select: { fromWalletId: true, toWalletId: true, amount: true },
    }),
  ]);

  const balances = new Map<string, bigint>();
  for (const wallet of wallets) {
    balances.set(wallet.id, wallet.initialBalance);
  }

  let unassigned = 0n;
  for (const transaction of transactions) {
    if (!transaction.walletId) {
      unassigned += cashDelta(transaction);
      continue;
    }
    const current = balances.get(transaction.walletId);
    if (current === undefined) continue;
    balances.set(transaction.walletId, current + cashDelta(transaction));
  }

  for (const transfer of transfers) {
    const from = balances.get(transfer.fromWalletId);
    if (from !== undefined) {
      balances.set(transfer.fromWalletId, from - transfer.amount);
    }
    const to = balances.get(transfer.toWalletId);
    if (to !== undefined) {
      balances.set(transfer.toWalletId, to + transfer.amount);
    }
  }

  let total = unassigned;
  for (const wallet of wallets) {
    if (walletRole(wallet.type) !== "cash") continue;
    total += balances.get(wallet.id) ?? 0n;
  }

  const primaryWallet =
    wallets.find((wallet) => wallet.isPrimary) ??
    (unassigned === 0n ? wallets[0] : undefined);
  const primary = primaryWallet
    ? {
        id: primaryWallet.id,
        name: primaryWallet.name,
        balance: balances.get(primaryWallet.id) ?? 0n,
      }
    : null;

  const walletList = wallets.map((wallet) => ({
    id: wallet.id,
    name: wallet.name,
    type: wallet.type as string,
    isPrimary: wallet.isPrimary,
    balance: balances.get(wallet.id) ?? 0n,
  }));

  return { totalCash: total, unassignedCash: unassigned, primary, wallets: walletList };
}

/** Total cash across all active cash wallets plus unassigned legacy cash. */
export async function getCashBalance(userId: string): Promise<bigint> {
  return (await getCashSummary(userId)).totalCash;
}

export async function getWalletOverview(userId: string): Promise<WalletOverview> {
  const [
    wallets,
    transactions,
    transfers,
    groups,
    txHistory,
    outHistory,
    inHistory,
    debtHistory,
    payHistory,
    recHistory,
  ] = await Promise.all([
    prisma.wallet.findMany({
      where: { userId, deletedAt: null },
      include: { group: { select: { name: true } } },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    }),
    prisma.transaction.findMany({
      where: { userId, deletedAt: null, affectsCash: true },
      select: { walletId: true, type: true, amount: true, affectsCash: true, deletedAt: true },
    }),
    prisma.walletTransfer.findMany({
      where: { userId, cancelledAt: null },
      select: { fromWalletId: true, toWalletId: true, amount: true },
    }),
    prisma.walletGroup.findMany({
      where: { userId },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    }),
    prisma.transaction.groupBy({
      by: ["walletId"],
      where: { userId, walletId: { not: null } },
      _count: { _all: true },
    }),
    prisma.walletTransfer.groupBy({
      by: ["fromWalletId"],
      where: { userId },
      _count: { _all: true },
    }),
    prisma.walletTransfer.groupBy({
      by: ["toWalletId"],
      where: { userId },
      _count: { _all: true },
    }),
    prisma.debt.groupBy({
      by: ["walletId"],
      where: { userId, walletId: { not: null } },
      _count: { _all: true },
    }),
    prisma.debtPayment.groupBy({
      by: ["walletId"],
      where: { userId, walletId: { not: null } },
      _count: { _all: true },
    }),
    prisma.walletReconciliation.groupBy({
      by: ["walletId"],
      where: { userId },
      _count: { _all: true },
    }),
  ]);

  // Permanent deletion is only safe when nothing references the wallet.
  const walletsWithHistory = new Set<string>();
  for (const row of txHistory) {
    if (row.walletId) walletsWithHistory.add(row.walletId);
  }
  for (const row of outHistory) {
    if (row.fromWalletId) walletsWithHistory.add(row.fromWalletId);
  }
  for (const row of inHistory) {
    if (row.toWalletId) walletsWithHistory.add(row.toWalletId);
  }
  for (const row of debtHistory) {
    if (row.walletId) walletsWithHistory.add(row.walletId);
  }
  for (const row of payHistory) {
    if (row.walletId) walletsWithHistory.add(row.walletId);
  }
  for (const row of recHistory) {
    if (row.walletId) walletsWithHistory.add(row.walletId);
  }

  const byWallet = new Map<string, typeof transactions>();
  let unassigned = 0n;
  for (const transaction of transactions) {
    if (!transaction.walletId) {
      unassigned += cashDelta(transaction);
      continue;
    }
    const list = byWallet.get(transaction.walletId) ?? [];
    list.push(transaction);
    byWallet.set(transaction.walletId, list);
  }

  const transfersIn = new Map<string, bigint>();
  const transfersOut = new Map<string, bigint>();
  for (const transfer of transfers) {
    transfersIn.set(
      transfer.toWalletId,
      (transfersIn.get(transfer.toWalletId) ?? 0n) + transfer.amount,
    );
    transfersOut.set(
      transfer.fromWalletId,
      (transfersOut.get(transfer.fromWalletId) ?? 0n) + transfer.amount,
    );
  }

  const mapped: WalletDto[] = wallets.map((wallet) => {
    const list = byWallet.get(wallet.id) ?? [];
    const balance = walletBalance({
      initialBalance: wallet.initialBalance,
      transactions: list,
      transfersIn: transfersIn.get(wallet.id) ?? 0n,
      transfersOut: transfersOut.get(wallet.id) ?? 0n,
    });
    const role = walletRole(wallet.type);
    return {
      id: wallet.id,
      name: wallet.name,
      type: wallet.type,
      customType: wallet.customType,
      icon: wallet.icon,
      color: wallet.color,
      currency: wallet.currency,
      initialBalance: toSafeNumber(wallet.initialBalance),
      balance: toSafeNumber(balance),
      outstanding: role === "credit" && balance < 0n ? toSafeNumber(-balance) : 0,
      description: wallet.description,
      accountNumber: wallet.accountNumber,
      groupId: wallet.groupId,
      groupName: wallet.group?.name ?? null,
      isPrimary: wallet.isPrimary,
      isHidden: wallet.isHidden,
      allowNegative: wallet.allowNegative,
      creditLimit: wallet.creditLimit === null ? null : toSafeNumber(wallet.creditLimit),
      sortOrder: wallet.sortOrder,
      role,
      archivedAt: iso(wallet.archivedAt),
      createdAt: wallet.createdAt.toISOString(),
      transactionCount: list.length,
      canDelete: !walletsWithHistory.has(wallet.id),
    };
  });

  const totals = walletTotals(
    mapped.map((wallet) => ({
      type: wallet.type,
      balance: wallet.balance,
      archived: Boolean(wallet.archivedAt),
    })),
    unassigned,
  );

  const groupCounts = new Map<string, number>();
  for (const wallet of mapped) {
    if (!wallet.groupId || wallet.archivedAt) continue;
    groupCounts.set(wallet.groupId, (groupCounts.get(wallet.groupId) ?? 0) + 1);
  }

  return {
    wallets: mapped,
    groups: groups.map((group) => ({
      id: group.id,
      name: group.name,
      icon: group.icon,
      color: group.color,
      sortOrder: group.sortOrder,
      walletCount: groupCounts.get(group.id) ?? 0,
    })),
    unassignedCash: toSafeNumber(unassigned),
    totalCash: toSafeNumber(totals.totalCash),
    totalBank: toSafeNumber(totals.totalBank),
    totalSavings: toSafeNumber(totals.totalSavings),
    totalInvestments: toSafeNumber(totals.totalInvestments),
    totalAssets: toSafeNumber(totals.totalAssets),
    totalLiabilities: toSafeNumber(totals.totalLiabilities),
    activeCount: totals.activeCount,
    archivedCount: totals.archivedCount,
    primaryWalletId: mapped.find((wallet) => wallet.isPrimary && !wallet.archivedAt)?.id ?? null,
  };
}

export async function getWalletOptions(userId: string): Promise<WalletOptionDto[]> {
  const overview = await getWalletOverview(userId);
  return overview.wallets
    .filter((wallet) => !wallet.archivedAt)
    .map((wallet) => ({
      id: wallet.id,
      name: wallet.name,
      type: wallet.type,
      currency: wallet.currency,
      balance: wallet.balance,
      isPrimary: wallet.isPrimary,
    }));
}

/**
 * Balance query used by server actions before allowing cash movements.
 * Credit cards and wallets that explicitly allow negatives are exempt.
 */
export async function getWalletFundsState(
  userId: string,
  walletId: string,
): Promise<{
  balance: bigint;
  allowNegative: boolean;
  type: string;
  archivedAt: Date | null;
} | null> {
  const wallet = await prisma.wallet.findFirst({
    where: { id: walletId, userId, deletedAt: null },
    select: { initialBalance: true, allowNegative: true, type: true, archivedAt: true },
  });
  if (!wallet) return null;

  const [transactions, transfers] = await Promise.all([
    prisma.transaction.findMany({
      where: { userId, walletId, deletedAt: null, affectsCash: true },
      select: { type: true, amount: true },
    }),
    prisma.walletTransfer.findMany({
      where: {
        userId,
        cancelledAt: null,
        OR: [{ fromWalletId: walletId }, { toWalletId: walletId }],
      },
      select: { fromWalletId: true, toWalletId: true, amount: true },
    }),
  ]);

  let balance = wallet.initialBalance;
  for (const transaction of transactions) {
    balance += transaction.type === "INCOME" ? transaction.amount : -transaction.amount;
  }
  for (const transfer of transfers) {
    if (transfer.fromWalletId === walletId) balance -= transfer.amount;
    if (transfer.toWalletId === walletId) balance += transfer.amount;
  }

  return {
    balance,
    allowNegative: wallet.allowNegative,
    type: wallet.type,
    archivedAt: wallet.archivedAt,
  };
}

export async function getWalletDetail(
  userId: string,
  walletId: string,
  filters: WalletDetailFilters = {},
): Promise<WalletDetail | null> {
  const wallet = await prisma.wallet.findFirst({
    where: { id: walletId, userId, deletedAt: null },
  });
  if (!wallet) return null;

  const overview = await getWalletOverview(userId);
  const dto = overview.wallets.find((row) => row.id === wallet.id);
  if (!dto) return null;

  const [allTransactions, outgoing, incoming, reconciliations, categoryMap] =
    await Promise.all([
      prisma.transaction.findMany({
        where: { userId, walletId, deletedAt: null },
        orderBy: [{ date: "desc" }, { createdAt: "desc" }],
        select: {
          id: true,
          title: true,
          amount: true,
          type: true,
          kind: true,
          category: true,
          date: true,
          note: true,
          verifiedAt: true,
          affectsCash: true,
          affectsReports: true,
        },
      }),
      prisma.walletTransfer.findMany({
        where: { userId, fromWalletId: walletId },
        include: { toWallet: { select: { id: true, name: true } } },
        orderBy: { date: "desc" },
        take: 50,
      }),
      prisma.walletTransfer.findMany({
        where: { userId, toWalletId: walletId },
        include: { fromWallet: { select: { id: true, name: true } } },
        orderBy: { date: "desc" },
        take: 50,
      }),
      prisma.walletReconciliation.findMany({
        where: { userId, walletId },
        orderBy: { createdAt: "desc" },
        take: 30,
      }),
      getCategoryMap(userId),
    ]);

  const now = tehranCalendarDate();
  const monthSlots = monthSlotsEndingAt(now, 12);
  const monthKeys = new Set(monthSlots.map((slot) => slot.key));

  let income = 0n;
  let expenses = 0n;
  let monthIncome = 0n;
  let monthExpense = 0n;
  const seriesMap = new Map<string, { income: bigint; expense: bigint }>();
  const categoryTotals = new Map<string, bigint>();

  for (const transaction of allTransactions) {
    if (!transaction.affectsCash) continue;
    // Custody/loan inflows and internal adjustments move cash but are not
    // income or expense, so they stay out of the wallet income/expense stats.
    if (!transaction.affectsReports) continue;
    const amount = transaction.amount;
    if (transaction.type === "INCOME") income += amount;
    else expenses += amount;

    const key = monthKeyOf(transaction.date);
    if (monthKeys.has(key)) {
      const slot = seriesMap.get(key) ?? { income: 0n, expense: 0n };
      if (transaction.type === "INCOME") slot.income += amount;
      else slot.expense += amount;
      seriesMap.set(key, slot);
    }

    if (transaction.type === "EXPENSE") {
      categoryTotals.set(
        transaction.category,
        (categoryTotals.get(transaction.category) ?? 0n) + amount,
      );
      if (monthKeyOf(transaction.date) === monthKeyOf(now)) monthExpense += amount;
    } else {
      if (monthKeyOf(transaction.date) === monthKeyOf(now)) monthIncome += amount;
    }
  }

  // Cancelled transfers stay visible in history but never affect balances or totals.
  const transfersIn = incoming
    .filter((transfer) => !transfer.cancelledAt)
    .reduce((total, transfer) => total + transfer.amount, 0n);
  const transfersOut = outgoing
    .filter((transfer) => !transfer.cancelledAt)
    .reduce((total, transfer) => total + transfer.amount, 0n);

  const series: MonthSeriesPoint[] = monthSlots.map((slot) => {
    const values = seriesMap.get(slot.key) ?? { income: 0n, expense: 0n };
    return {
      key: slot.key,
      label: slot.label,
      income: toSafeNumber(values.income),
      expense: toSafeNumber(values.expense),
      net: toSafeNumber(values.income - values.expense),
    };
  });

  const expenseNumber = Number(expenses);
  const categories: WalletCategorySlice[] = [...categoryTotals.entries()]
    .map(([key, amount]) => {
      const meta = resolveCategory(categoryMap, key);
      return {
        key,
        label: meta.label,
        color: meta.color,
        amount: toSafeNumber(amount),
        percent: expenseNumber > 0 ? (toSafeNumber(amount) / expenseNumber) * 100 : 0,
      };
    })
    .sort((a, b) => b.amount - a.amount);

  const filterFrom = filters.from ? parseDateInput(filters.from) : null;
  const filterTo = filters.to ? parseDateInput(filters.to) : null;
  const filtered = allTransactions.filter((transaction) => {
    if (filterFrom && transaction.date.getTime() < filterFrom.getTime()) return false;
    if (filterTo && transaction.date.getTime() > filterTo.getTime() + DAY) return false;
    if (filters.type && transaction.type !== filters.type) return false;
    if (filters.category && transaction.category !== filters.category) return false;
    if (filters.min !== undefined && Number(transaction.amount) < filters.min) return false;
    if (filters.max !== undefined && Number(transaction.amount) > filters.max) return false;
    return true;
  });

  const duplicates = new Map<string, WalletDuplicate>();
  for (const transaction of allTransactions) {
    const key = `${transaction.type}|${transaction.title}|${transaction.amount}|${transaction.date
      .toISOString()
      .slice(0, 10)}`;
    const existing = duplicates.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      duplicates.set(key, {
        title: transaction.title,
        amount: Number(transaction.amount),
        date: transaction.date.toISOString(),
        count: 1,
      });
    }
  }

  const stats: WalletStats = {
    opening: toSafeNumber(wallet.initialBalance),
    income: toSafeNumber(income),
    expenses: toSafeNumber(expenses),
    transfersIn: toSafeNumber(transfersIn),
    transfersOut: toSafeNumber(transfersOut),
    // Actual change in this wallet's balance (includes transfers, custody
    // inflows and balance adjustments, not only reported income/expenses).
    netCashFlow: toSafeNumber(BigInt(dto.balance) - wallet.initialBalance),
    monthIncome: toSafeNumber(monthIncome),
    monthExpense: toSafeNumber(monthExpense),
  };

  return {
    wallet: dto,
    stats,
    transactions: filtered.slice(0, 200).map((transaction) => {
      const meta = resolveCategory(categoryMap, transaction.category);
      return {
        id: transaction.id,
        title: transaction.title,
        amount: toSafeNumber(transaction.amount),
        type: transaction.type,
        kind: transaction.kind,
        category: transaction.category,
        categoryLabel: meta.label,
        categoryColor: meta.color,
        date: transaction.date.toISOString(),
        note: transaction.note,
        verifiedAt: iso(transaction.verifiedAt),
        affectsCash: transaction.affectsCash,
        affectsReports: transaction.affectsReports,
      };
    }),
    totalTransactions: allTransactions.length,
    outgoingTransfers: outgoing.map((transfer) => ({
      id: transfer.id,
      direction: "OUT",
      otherWalletId: transfer.toWallet.id,
      otherWalletName: transfer.toWallet.name,
      amount: toSafeNumber(transfer.amount),
      date: transfer.date.toISOString(),
      note: transfer.note,
      reference: transfer.reference,
      cancelledAt: iso(transfer.cancelledAt),
    })),
    incomingTransfers: incoming.map((transfer) => ({
      id: transfer.id,
      direction: "IN",
      otherWalletId: transfer.fromWallet.id,
      otherWalletName: transfer.fromWallet.name,
      amount: toSafeNumber(transfer.amount),
      date: transfer.date.toISOString(),
      note: transfer.note,
      reference: transfer.reference,
      cancelledAt: iso(transfer.cancelledAt),
    })),
    reconciliations: reconciliations.map((row) => ({
      id: row.id,
      calculatedBalance: toSafeNumber(row.calculatedBalance),
      actualBalance: toSafeNumber(row.actualBalance),
      difference: toSafeNumber(row.difference),
      status: row.status,
      reason: row.reason,
      adjustedAmount: toSafeNumber(row.adjustedAmount),
      remaining: toSafeNumber(remainingAdjustment(row.difference, row.adjustedAmount)),
      documentNumber: row.documentNumber,
      reversalTransactionId: row.reversalTransactionId,
      note: row.note,
      reconciliationDate: (row.reconciliationDate ?? row.createdAt).toISOString(),
      adjustmentTransactionId: row.adjustmentTransactionId,
      createdAt: row.createdAt.toISOString(),
    })),
    series,
    categories,
    categoryOptions: [...categoryMap.values()]
      .filter((category) => category.type === "EXPENSE")
      .map((category) => ({ key: category.key, label: category.label })),
    filters,
    suggestedDuplicates: [...duplicates.values()]
      .filter((item) => item.count > 1)
      .sort((a, b) => b.count - a.count)
      .slice(0, 5),
  };
}

/* -------------------------------------------------------------------------- */
/* Debts and receivables                                                       */
/* -------------------------------------------------------------------------- */

function mapDebt(
  debt: {
    id: string;
    type: string;
    title: string;
    amount: bigint;
    paidAmount: bigint;
    personName: string;
    personType: string;
    status: string;
    createdDate: Date;
    dueDate: Date | null;
    description: string | null;
    walletId: string | null;
    wallet?: { name: string } | null;
    attachmentName: string | null;
    attachmentUrl: string | null;
    cancelledAt: Date | null;
    payments?: { date: Date; reversedAt: Date | null }[];
  },
  now = tehranCalendarDate(),
): DebtDto {
  const payments = debt.payments ?? [];
  const activePayments = payments.filter((payment) => !payment.reversedAt);
  return {
    id: debt.id,
    type: debt.type as "PAYABLE" | "RECEIVABLE",
    title: debt.title,
    amount: toSafeNumber(debt.amount),
    paidAmount: toSafeNumber(debt.paidAmount),
    remaining: toSafeNumber(debtRemaining(debt.amount, debt.paidAmount)),
    personName: debt.personName,
    personType: debt.personType,
    status: debtDisplayStatus(debt, now),
    storedStatus: debt.status,
    createdDate: debt.createdDate.toISOString(),
    dueDate: iso(debt.dueDate),
    description: debt.description,
    walletId: debt.walletId,
    walletName: debt.wallet?.name ?? null,
    attachmentName: debt.attachmentName,
    attachmentUrl: debt.attachmentUrl,
    paymentCount: activePayments.length,
    lastPaymentDate: iso(
      activePayments.sort((a, b) => b.date.getTime() - a.date.getTime())[0]?.date ?? null,
    ),
  };
}

export async function getDebts(
  userId: string,
  filters: { type?: "PAYABLE" | "RECEIVABLE"; status?: string; q?: string } = {},
): Promise<DebtOverview> {
  const now = tehranCalendarDate();
  const [debts, wallets] = await Promise.all([
    prisma.debt.findMany({
      where: {
        userId,
        ...(filters.type ? { type: filters.type } : {}),
        ...(filters.q
          ? {
              OR: [
                { title: { contains: filters.q, mode: "insensitive" } },
                { personName: { contains: filters.q, mode: "insensitive" } },
                { description: { contains: filters.q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      include: {
        wallet: { select: { name: true } },
        payments: { select: { date: true, reversedAt: true } },
      },
      orderBy: [{ status: "asc" }, { dueDate: "asc" }, { createdDate: "desc" }],
    }),
    getWalletOptions(userId),
  ]);

  const mapped = debts.map((debt) => mapDebt(debt, now));
  const filtered = filters.status
    ? mapped.filter((debt) => debt.status === filters.status)
    : mapped;

  const payable = mapped
    .filter((debt) => debt.type === "PAYABLE" && debt.status !== "CANCELLED")
    .reduce((total, debt) => total + debt.remaining, 0);
  const receivable = mapped
    .filter((debt) => debt.type === "RECEIVABLE" && debt.status !== "CANCELLED")
    .reduce((total, debt) => total + debt.remaining, 0);

  return {
    debts: filtered,
    summary: {
      totalPayable: payable,
      totalReceivable: receivable,
      overdueCount: mapped.filter((debt) => debt.status === "OVERDUE").length,
      openCount: mapped.filter((debt) => debt.status === "UNPAID" || debt.status === "PARTIALLY_PAID" || debt.status === "OVERDUE").length,
      netPosition: toSafeNumber(netDebtPosition(receivable, payable)),
    },
    wallets,
  };
}

export async function getDebtDetail(userId: string, debtId: string): Promise<DebtDetail | null> {
  const now = tehranCalendarDate();
  const [debt, wallets] = await Promise.all([
    prisma.debt.findFirst({
      where: { id: debtId, userId },
      include: {
        wallet: { select: { name: true } },
        payments: {
          include: { wallet: { select: { name: true } } },
          orderBy: { date: "desc" },
        },
        transactions: {
          orderBy: { date: "desc" },
          select: {
            id: true,
            title: true,
            amount: true,
            date: true,
            type: true,
            kind: true,
            affectsCash: true,
            deletedAt: true,
          },
        },
      },
    }),
    getWalletOptions(userId),
  ]);
  if (!debt) return null;

  return {
    debt: mapDebt(debt, now),
    payments: debt.payments.map((payment) => ({
      id: payment.id,
      amount: toSafeNumber(payment.amount),
      date: payment.date.toISOString(),
      walletId: payment.walletId,
      walletName: payment.wallet?.name ?? null,
      transactionId: payment.transactionId,
      note: payment.note,
      reversedAt: iso(payment.reversedAt),
    })),
    linkedTransactions: debt.transactions.map((transaction) => ({
      id: transaction.id,
      title: transaction.title,
      amount: toSafeNumber(transaction.amount),
      date: transaction.date.toISOString(),
      type: transaction.type,
      kind: transaction.kind,
      affectsCash: transaction.affectsCash,
      deletedAt: iso(transaction.deletedAt),
    })),
    wallets,
  };
}

/* -------------------------------------------------------------------------- */
/* Net worth                                                                   */
/* -------------------------------------------------------------------------- */

export async function getNetWorthOverview(userId: string): Promise<NetWorthOverview> {
  const now = tehranCalendarDate();
  const [walletData, debts, investments] = await Promise.all([
    getWalletOverview(userId),
    prisma.debt.findMany({
      where: { userId, status: { not: "CANCELLED" } },
      select: {
        type: true,
        amount: true,
        paidAmount: true,
        status: true,
        dueDate: true,
        cancelledAt: true,
      },
    }),
    prisma.investment.aggregate({ where: { userId }, _sum: { currentValue: true } }),
  ]);

  let receivables = 0n;
  let payables = 0n;
  let receivableCount = 0;
  let payableCount = 0;
  let overdueCount = 0;

  for (const debt of debts) {
    const status = debtDisplayStatus(debt, now);
    if (status === "PAID" || status === "CANCELLED") continue;
    const remaining = debtRemaining(debt.amount, debt.paidAmount);
    if (remaining <= 0n) continue;
    if (debt.type === "RECEIVABLE") {
      receivables += remaining;
      receivableCount += 1;
    } else {
      payables += remaining;
      payableCount += 1;
    }
    if (status === "OVERDUE") overdueCount += 1;
  }

  const investmentsValue = investments._sum.currentValue ?? 0n;
  const investmentWallets = toBigInt(walletData.totalInvestments);
  const creditCardLiabilities = toBigInt(walletData.totalLiabilities);
  const totalLiabilities = payables + creditCardLiabilities;
  const total = netWorth({
    cash: walletData.totalCash,
    investments: investmentsValue + investmentWallets,
    receivables,
    payables: totalLiabilities,
  });

  return {
    totalCash: walletData.totalCash,
    unassignedCash: walletData.unassignedCash,
    investments: toSafeNumber(investmentsValue),
    investmentWallets: toSafeNumber(investmentWallets),
    creditCardLiabilities: toSafeNumber(creditCardLiabilities),
    totalAssets: walletData.totalAssets + toSafeNumber(investmentsValue),
    totalLiabilities: toSafeNumber(totalLiabilities),
    receivables: toSafeNumber(receivables),
    payables: toSafeNumber(payables),
    netPosition: toSafeNumber(netDebtPosition(receivables, payables)),
    netWorth: toSafeNumber(total),
    wallets: walletData.wallets,
    receivableCount,
    payableCount,
    overdueCount,
  };
}

/* -------------------------------------------------------------------------- */
/* Reconciliation                                                              */
/* -------------------------------------------------------------------------- */

export async function getReconciliationData(
  userId: string,
  walletId?: string,
): Promise<ReconciliationData> {
  const overview = await getWalletOverview(userId);
  const activeWallets = overview.wallets.filter((wallet) => !wallet.archivedAt);
  const selected =
    activeWallets.find((wallet) => wallet.id === walletId) ?? activeWallets[0] ?? null;

  if (!selected) {
    return {
      wallets: activeWallets,
      selected: null,
      transactions: [],
      history: [],
      unverifiedCount: 0,
      duplicates: [],
      lastReconciliation: null,
    };
  }

  const [transactions, history, unverifiedCount] = await Promise.all([
    prisma.transaction.findMany({
      where: { userId, walletId: selected.id, deletedAt: null },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: 60,
      select: {
        id: true,
        title: true,
        amount: true,
        type: true,
        kind: true,
        category: true,
        date: true,
        verifiedAt: true,
        walletId: true,
      },
    }),
    prisma.walletReconciliation.findMany({
      where: { userId, walletId: selected.id },
      orderBy: { createdAt: "desc" },
      take: 20,
      include: { wallet: { select: { name: true } } },
    }),
    prisma.transaction.count({
      where: { userId, walletId: selected.id, deletedAt: null, verifiedAt: null },
    }),
  ]);

  const duplicateMap = new Map<string, ReconciliationDuplicate>();
  for (const transaction of transactions) {
    const key = `${transaction.type}|${transaction.title}|${transaction.amount}|${transaction.date
      .toISOString()
      .slice(0, 10)}`;
    const existing = duplicateMap.get(key);
    if (existing) existing.count += 1;
    else
      duplicateMap.set(key, {
        title: transaction.title,
        amount: toSafeNumber(transaction.amount),
        type: transaction.type,
        date: transaction.date.toISOString(),
        count: 1,
      });
  }

  const mappedHistory: ReconciliationRow[] = history.map((row) => {
    const remaining = remainingAdjustment(row.difference, row.adjustedAmount);
    return {
      id: row.id,
      walletId: row.walletId,
      walletName: row.wallet.name,
      calculatedBalance: toSafeNumber(row.calculatedBalance),
      actualBalance: toSafeNumber(row.actualBalance),
      difference: toSafeNumber(row.difference),
      status: row.status,
      reason: row.reason,
      adjustedAmount: toSafeNumber(row.adjustedAmount),
      remaining: toSafeNumber(remaining),
      documentNumber: row.documentNumber,
      reversalTransactionId: row.reversalTransactionId,
      largeDifference: isLargeDifference(row.difference, row.calculatedBalance),
      note: row.note,
      reconciliationDate: (row.reconciliationDate ?? row.createdAt).toISOString(),
      adjustmentTransactionId: row.adjustmentTransactionId,
      createdAt: row.createdAt.toISOString(),
      isDraft: row.adjustedAmount === 0n && row.adjustmentTransactionId === null,
    };
  });

  return {
    wallets: activeWallets,
    selected,
    transactions: transactions.map((transaction) => ({
      id: transaction.id,
      title: transaction.title,
      amount: toSafeNumber(transaction.amount),
      type: transaction.type,
      kind: transaction.kind,
      category: transaction.category,
      date: transaction.date.toISOString(),
      verifiedAt: iso(transaction.verifiedAt),
      walletId: transaction.walletId,
    })),
    history: mappedHistory,
    unverifiedCount,
    duplicates: [...duplicateMap.values()]
      .filter((item) => item.count > 1)
      .sort((a, b) => b.count - a.count)
      .slice(0, 5),
    lastReconciliation: mappedHistory[0] ?? null,
  };
}

/* -------------------------------------------------------------------------- */
/* Accounting documents (MiAD: documents center)                              */
/* -------------------------------------------------------------------------- */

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

/** Searchable, filterable list of reconciliation accounting documents. */
export async function getAccountingDocuments(
  userId: string,
  search: DocumentSearchInput = {},
): Promise<AccountingDocumentCenter> {
  const dateFrom = search.dateFrom ? parseDateInput(search.dateFrom) : null;
  const dateTo = search.dateTo ? parseDateInput(search.dateTo) : null;

  const where: Prisma.WalletReconciliationWhereInput = {
    userId,
    ...(search.walletId ? { walletId: search.walletId } : {}),
    ...(search.reason ? { reason: search.reason as never } : {}),
    ...(search.status ? { status: search.status as never } : {}),
    ...(search.number
      ? { documentNumber: { contains: search.number, mode: "insensitive" } }
      : {}),
    ...(dateFrom || dateTo
      ? {
          reconciliationDate: {
            ...(dateFrom ? { gte: dateFrom } : {}),
            ...(dateTo ? { lte: dateTo } : {}),
          },
        }
      : {}),
  };

  const [rows, wallets] = await Promise.all([
    prisma.walletReconciliation.findMany({
      where,
      orderBy: [{ reconciliationDate: "desc" }, { createdAt: "desc" }],
      take: 300,
      include: { wallet: { select: { id: true, name: true } } },
    }),
    prisma.wallet.findMany({
      where: { userId, deletedAt: null },
      orderBy: [{ archivedAt: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true },
    }),
  ]);

  const documents: AccountingDocument[] = [];
  let adjustedTotal = 0;
  let outstandingTotal = 0;

  for (const row of rows) {
    const remaining = remainingAdjustment(row.difference, row.adjustedAmount);
    const direction: AccountingDocument["direction"] =
      row.difference > 0n ? "INCREASE" : row.difference < 0n ? "DECREASE" : "NONE";

    if (search.direction && search.direction !== "ALL" && direction !== search.direction) {
      continue;
    }
    const absDifference = row.difference < 0n ? -row.difference : row.difference;
    if (
      search.minAmount !== undefined &&
      absDifference < BigInt(search.minAmount)
    ) {
      continue;
    }
    if (
      search.maxAmount !== undefined &&
      absDifference > BigInt(search.maxAmount)
    ) {
      continue;
    }

    adjustedTotal += Math.abs(toSafeNumber(row.adjustedAmount));
    outstandingTotal += toSafeNumber(remaining < 0n ? -remaining : remaining);

    documents.push({
      id: row.id,
      documentNumber: row.documentNumber,
      walletId: row.walletId,
      walletName: row.wallet.name,
      calculatedBalance: toSafeNumber(row.calculatedBalance),
      actualBalance: toSafeNumber(row.actualBalance),
      difference: toSafeNumber(row.difference),
      adjustedAmount: toSafeNumber(row.adjustedAmount),
      remaining: toSafeNumber(remaining),
      direction,
      reason: row.reason,
      status: row.status,
      note: row.note,
      date: (row.reconciliationDate ?? row.createdAt).toISOString(),
      createdAt: row.createdAt.toISOString(),
      isDraft: row.adjustedAmount === 0n && row.adjustmentTransactionId === null,
      isReversed: row.reversalTransactionId !== null,
      adjustmentTransactionId: row.adjustmentTransactionId,
      reversalTransactionId: row.reversalTransactionId,
    });
  }

  return {
    documents,
    wallets,
    totals: {
      count: documents.length,
      adjusted: adjustedTotal,
      outstanding: outstandingTotal,
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Advanced reports                                                            */
/* -------------------------------------------------------------------------- */

function monthKeyOf(date: Date): string {
  const j = toJalali(date);
  return `${j.year}-${String(j.month).padStart(2, "0")}`;
}

function monthSlotsEndingAt(end: Date, count: number) {
  const j = toJalali(end);
  const slots: { key: string; label: string; start: Date; end: Date }[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const shifted = shiftJalaliMonth(j.year, j.month, -i);
    slots.push({
      key: `${shifted.year}-${String(shifted.month).padStart(2, "0")}`,
      label: jalaliMonthName(shifted.month),
      start: startOfJalaliMonth(shifted.year, shifted.month),
      end: endOfJalaliMonth(shifted.year, shifted.month),
    });
  }
  return slots;
}

export async function getAdvancedReports(
  userId: string,
  options: { range?: string; from?: string; to?: string },
): Promise<AdvancedReportsData> {
  const range = resolveRange(options.range, options.from, options.to);
  const now = tehranCalendarDate();

  const [rangeTransactions, allCashTransactions, debts, investments, walletData] =
    await Promise.all([
      prisma.transaction.findMany({
        where: {
          userId,
          deletedAt: null,
          date: { gte: range.start, lt: range.end },
        },
        orderBy: { date: "asc" },
      }),
      prisma.transaction.findMany({
        where: { userId, deletedAt: null, affectsCash: true },
        select: { amount: true, type: true, date: true, affectsReports: true, kind: true },
      }),
      prisma.debt.findMany({
        where: { userId },
        include: {
          payments: {
            where: { reversedAt: null },
            select: { amount: true, date: true },
          },
        },
      }),
      prisma.investment.aggregate({ where: { userId }, _sum: { currentValue: true } }),
      getWalletOverview(userId),
    ]);

  let income = 0n;
  let expense = 0n;
  let cashFlow = 0n;
  let thirdPartyExpenses = 0n;
  const categoryTotals = new Map<string, number>();
  const thirdPartyList: AdvancedReportsData["thirdPartyList"] = [];

  for (const transaction of rangeTransactions) {
    if (transaction.affectsReports && transaction.type === "INCOME") {
      income += transaction.amount;
    }
    if (transaction.affectsReports && transaction.type === "EXPENSE") {
      expense += transaction.amount;
      categoryTotals.set(
        transaction.category,
        (categoryTotals.get(transaction.category) ?? 0) + Number(transaction.amount),
      );
      if (!transaction.affectsCash) {
        thirdPartyExpenses += transaction.amount;
        thirdPartyList.push({
          id: transaction.id,
          title: transaction.title,
          amount: Number(transaction.amount),
          date: transaction.date.toISOString(),
          personName: null,
        });
      }
    }
    if (transaction.affectsCash) {
      cashFlow += transaction.type === "INCOME" ? transaction.amount : -transaction.amount;
    }
  }

  const expenseNumber = Number(expense);
  const categories = [...categoryTotals.entries()]
    .map(([key, amount]) => ({
      key,
      label: key,
      color: "#78839B",
      amount,
      percent: expenseNumber > 0 ? (amount / expenseNumber) * 100 : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  // Resolve category labels through the same built-in/custom category source.
  const categoryMap = await getCategoryMap(userId);
  for (const category of categories) {
    const meta = resolveCategory(categoryMap, category.key);
    category.label = meta.label;
    category.color = meta.color;
  }

  for (const item of thirdPartyList) {
    const tx = rangeTransactions.find((row) => row.id === item.id);
    if (!tx?.linkedDebtId) continue;
    const debt = debts.find((row) => row.id === tx.linkedDebtId);
    item.personName = debt?.personName ?? null;
  }

  const slots = monthSlotsEndingAt(now, 12);
  const series: MonthSeriesPoint[] = slots.map((slot) => {
    let monthIncome = 0;
    let monthExpense = 0;
    for (const transaction of allCashTransactions) {
      if (monthKeyOf(transaction.date) !== slot.key) continue;
      if (!transaction.affectsReports) continue;
      if (transaction.type === "INCOME") monthIncome += Number(transaction.amount);
      else monthExpense += Number(transaction.amount);
    }
    return {
      key: slot.key,
      label: slot.label,
      income: monthIncome,
      expense: monthExpense,
      net: monthIncome - monthExpense,
    };
  });

  const currentCash = toBigInt(walletData.totalCash);
  const investmentsValue = investments._sum.currentValue ?? 0n;
  const allInvestments = investmentsValue + toBigInt(walletData.totalInvestments);
  const creditLiabilities = toBigInt(walletData.totalLiabilities);

  const cashAtEnd = new Map<string, bigint>();
  let running = currentCash;
  for (let index = slots.length - 1; index >= 0; index -= 1) {
    const slot = slots[index]!;
    cashAtEnd.set(slot.key, running);
    // Walk backwards: remove the cash movement of this month to get the
    // balance at the end of the previous month.
    let monthNet = 0n;
    for (const transaction of allCashTransactions) {
      if (monthKeyOf(transaction.date) !== slot.key) continue;
      monthNet += transaction.type === "INCOME" ? transaction.amount : -transaction.amount;
    }
    running -= monthNet;
  }

  const history: WalletHistoryPoint[] = slots.map((slot) => {
    const end = new Date(Math.min(slot.end.getTime(), now.getTime() + DAY));
    let receivables = 0n;
    let payables = 0n;
    for (const debt of debts) {
      if (debt.createdDate.getTime() >= end.getTime()) continue;
      if (debt.cancelledAt && debt.cancelledAt.getTime() < end.getTime()) continue;
      let paid = 0n;
      for (const payment of debt.payments) {
        if (payment.date.getTime() < end.getTime()) paid += payment.amount;
      }
      const remaining = debtRemaining(debt.amount, paid);
      if (remaining <= 0n) continue;
      if (debt.type === "RECEIVABLE") receivables += remaining;
      else payables += remaining;
    }
    const cash = cashAtEnd.get(slot.key) ?? 0n;
    return {
      key: slot.key,
      label: slot.label,
      cash: toSafeNumber(cash),
      receivables: toSafeNumber(receivables),
      payables: toSafeNumber(payables + creditLiabilities),
      netWorth: toSafeNumber(
        netWorth({
          cash,
          investments: allInvestments,
          receivables,
          payables: payables + creditLiabilities,
        }),
      ),
    };
  });

  let debtCreated = 0n;
  let receivableCreated = 0n;
  let debtPayments = 0n;
  let receivableCollected = 0n;
  let receivables = 0n;
  let payables = 0n;

  for (const debt of debts) {
    if (
      debt.createdDate >= range.start &&
      debt.createdDate < range.end &&
      debt.status !== "CANCELLED"
    ) {
      if (debt.type === "PAYABLE") debtCreated += debt.amount;
      else receivableCreated += debt.amount;
    }
    for (const payment of debt.payments) {
      if (payment.date >= range.start && payment.date < range.end) {
        if (debt.type === "PAYABLE") debtPayments += payment.amount;
        else receivableCollected += payment.amount;
      }
    }
    const status = debtDisplayStatus(debt, now);
    if (status === "PAID" || status === "CANCELLED") continue;
    const remaining = debtRemaining(debt.amount, debt.paidAmount);
    if (debt.type === "PAYABLE") payables += remaining;
    else receivables += remaining;
  }

  return {
    range,
    income: Number(income),
    expense: Number(expense),
    savings: Number(income - expense),
    cashFlow: Number(cashFlow),
    thirdPartyExpenses: Number(thirdPartyExpenses),
    categories,
    thirdPartyList,
    series,
    history,
    receivables: toSafeNumber(receivables),
    payables: toSafeNumber(payables),
    outstandingLiabilities: toSafeNumber(payables + creditLiabilities),
    debtCreated: toSafeNumber(debtCreated),
    debtPayments: toSafeNumber(debtPayments),
    receivableCreated: toSafeNumber(receivableCreated),
    receivableCollected: toSafeNumber(receivableCollected),
    walletBalances: walletData.wallets,
  };
}

/* -------------------------------------------------------------------------- */
/* Financial activity                                                          */
/* -------------------------------------------------------------------------- */

export async function getFinancialActivity(
  userId: string,
  options: { action?: string; limit?: number } = {},
): Promise<ActivityRow[]> {
  const rows = await prisma.auditLog.findMany({
    where: {
      userId,
      ...(options.action ? { action: { startsWith: options.action } } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(options.limit ?? 100, 1), 300),
  });

  return rows.map((row) => {
    const metadata = (row.metadata ?? {}) as Record<string, unknown>;
    return {
      id: row.id,
      action: row.action,
      targetType: row.targetType,
      targetId: row.targetId,
      actorEmail: row.actorEmail,
      before: metadata.before ?? null,
      after: metadata.after ?? null,
      note: typeof metadata.note === "string" ? metadata.note : null,
      createdAt: row.createdAt.toISOString(),
    };
  });
}
