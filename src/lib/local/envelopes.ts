import {
  budgetUsagePercent,
  periodBounds,
  type BudgetPeriodType,
} from "@/lib/accounting";
import { categoryMeta } from "@/lib/constants";
import { tehranCalendarDate } from "@/lib/format";
import { cashDelta, toSafeNumber, walletTotals } from "@/lib/ledger";
import type { CategoryOption } from "@/lib/types";
import { getLocalCategoryMap, resolveCategory } from "./categories";
import { boolFromDb, dateToDb, moneyFromDb, moneyToDb, optDateFromDb } from "./codec";
import { LOCAL_USER_ID } from "./tables";
import type { SqlDriver, SqlRow } from "./types";

export interface LocalEnvelopePeriod {
  type: BudgetPeriodType;
  label: string;
  key: string;
  start: Date;
  end: Date;
}

export interface LocalEnvelopeRow {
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

export interface LocalEnvelopeData {
  rows: LocalEnvelopeRow[];
  totalAllocated: number;
  totalSpent: number;
  totalRemaining: number;
  balance: number;
  available: number;
  goalCommitted: number;
  categoryOptions: Map<string, CategoryOption>;
}

interface WalletRow extends SqlRow {
  id: string;
  type: string;
  initialBalance: string;
  archivedAt: number | null;
}

interface CashTxRow extends SqlRow {
  walletId: string | null;
  type: string;
  amount: string;
}

interface TransferRow extends SqlRow {
  fromWalletId: string;
  toWalletId: string;
  amount: string;
}

interface BudgetRowDb extends SqlRow {
  id: string;
  category: string;
  limitAmount: string;
  allocatedAmount: string;
  month: string;
  periodType: string;
  periodStart: number | null;
  periodEnd: number | null;
  rollover: number;
  isRecurring: number;
  note: string | null;
  archivedAt: number | null;
  createdAt: number;
}

interface ExpenseTxRow extends SqlRow {
  amount: string;
  category: string;
  budgetId: string | null;
  date: number;
}

export async function getLocalCashBalance(
  driver: SqlDriver,
  userId = LOCAL_USER_ID,
): Promise<bigint> {
  const [wallets, transactions, transfers] = await Promise.all([
    driver.query<WalletRow>(
      `SELECT "id", "type", "initialBalance", "archivedAt" FROM "wallet"
       WHERE "userId" = ? AND "deletedAt" IS NULL`,
      [userId],
    ),
    driver.query<CashTxRow>(
      `SELECT "walletId", "type", "amount" FROM "transaction"
       WHERE "userId" = ? AND "deletedAt" IS NULL AND "affectsCash" = 1`,
      [userId],
    ),
    driver.query<TransferRow>(
      `SELECT "fromWalletId", "toWalletId", "amount" FROM "wallet_transfer"
       WHERE "userId" = ? AND "cancelledAt" IS NULL`,
      [userId],
    ),
  ]);

  const byWallet = new Map<string, bigint>();
  let unassignedCash = 0n;

  for (const w of wallets) {
    byWallet.set(w.id, moneyFromDb(w.initialBalance, "initialBalance"));
  }

  for (const tx of transactions) {
    const delta = cashDelta({ type: tx.type, amount: moneyFromDb(tx.amount, "amount") });
    if (tx.walletId && byWallet.has(tx.walletId)) {
      byWallet.set(tx.walletId, (byWallet.get(tx.walletId) ?? 0n) + delta);
    } else {
      unassignedCash += delta;
    }
  }

  for (const transfer of transfers) {
    const amt = moneyFromDb(transfer.amount, "amount");
    if (byWallet.has(transfer.fromWalletId)) {
      byWallet.set(transfer.fromWalletId, (byWallet.get(transfer.fromWalletId) ?? 0n) - amt);
    }
    if (byWallet.has(transfer.toWalletId)) {
      byWallet.set(transfer.toWalletId, (byWallet.get(transfer.toWalletId) ?? 0n) + amt);
    }
  }

    const totals = walletTotals(
    wallets.map((w) => ({
      type: w.type,
      archived: w.archivedAt !== null,
      balance: byWallet.get(w.id) ?? 0n,
    })),
    unassignedCash,
  );
  return totals.totalCash;
}

function periodOf(budget: {
  periodType: string;
  periodStart: Date | null;
  periodEnd: Date | null;
}, now: Date): LocalEnvelopePeriod {
  const type = budget.periodType as BudgetPeriodType;
  if (budget.periodStart && budget.periodEnd) {
    const bounds = periodBounds(type, budget.periodStart);
    return {
      type,
      label: bounds.label,
      key: bounds.key,
      start: budget.periodStart,
      end: budget.periodEnd,
    };
  }
  return { type, ...periodBounds(type, now) };
}

export async function spentByLocalBudget(
  driver: SqlDriver,
  userId = LOCAL_USER_ID,
  now = tehranCalendarDate(),
): Promise<Map<string, number>> {
  const budgets = await driver.query<BudgetRowDb>(
    `SELECT "id", "category", "periodType", "periodStart", "periodEnd"
     FROM "budget" WHERE "userId" = ?`,
    [userId],
  );
  if (budgets.length === 0) return new Map();

  const starts = budgets
    .map((b) => (b.periodStart !== null ? b.periodStart : Date.UTC(2000, 0, 1)))
    .sort((a, b) => a - b);
  const ends = budgets
    .map((b) => (b.periodEnd !== null ? b.periodEnd : Date.UTC(2100, 0, 1)))
    .sort((a, b) => b - a);

  const transactions = await driver.query<ExpenseTxRow>(
    `SELECT "amount", "category", "budgetId", "date" FROM "transaction"
     WHERE "userId" = ? AND "type" = 'EXPENSE' AND "deletedAt" IS NULL
       AND "affectsReports" = 1 AND "date" >= ? AND "date" < ?`,
    [userId, starts[0]!, ends[0]!],
  );

  const result = new Map<string, number>();
  for (const budget of budgets) {
    let spent = 0;
    const fallback = periodBounds(budget.periodType as BudgetPeriodType, now);
    const startMs = budget.periodStart ?? fallback.start.getTime();
    const endMs = budget.periodEnd ?? fallback.end.getTime();
    for (const tx of transactions) {
      const amount = toSafeNumber(moneyFromDb(tx.amount, "amount"));
      if (tx.budgetId === budget.id) {
        spent += amount;
        continue;
      }
      if (tx.budgetId) continue;
      if (tx.category !== budget.category) continue;
      if (tx.date >= startMs && tx.date < endMs) {
        spent += amount;
      }
    }
    result.set(budget.id, spent);
  }
  return result;
}

async function ensureCurrentLocalPeriods(
  driver: SqlDriver,
  userId: string,
  now: Date,
): Promise<void> {
  const budgets = await driver.query<BudgetRowDb>(
    `SELECT * FROM "budget"
     WHERE "userId" = ? AND "isRecurring" = 1 AND "archivedAt" IS NULL
     ORDER BY "periodStart" ASC`,
    [userId],
  );
  if (budgets.length === 0) return;

  const spent = await spentByLocalBudget(driver, userId, now);
  const nowMs = now.getTime();

  for (const budget of budgets) {
    const type = budget.periodType as BudgetPeriodType;
    const current = periodBounds(type, now);
    const startMs = budget.periodStart;
    if (startMs === null) continue;
    if (startMs >= current.start.getTime()) continue;

    const allocatedNum = toSafeNumber(moneyFromDb(budget.allocatedAmount, "allocatedAmount"));
    const remaining = Math.max(0, allocatedNum - (spent.get(budget.id) ?? 0));
    const nextAllocated = boolFromDb(budget.rollover, "rollover") ? remaining : 0;

    await driver.execute(
      `INSERT OR IGNORE INTO "budget" (
         "id", "userId", "category", "limitAmount", "allocatedAmount", "month",
         "periodType", "periodStart", "periodEnd", "rollover", "isRecurring",
         "note", "archivedAt", "createdAt", "updatedAt"
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, NULL, ?, ?)`,
      [
        crypto.randomUUID(),
        userId,
        budget.category,
        budget.limitAmount,
        moneyToDb(BigInt(nextAllocated)),
        current.key,
        budget.periodType,
        dateToDb(current.start),
        dateToDb(current.end),
        budget.rollover,
        budget.note,
        nowMs,
        nowMs,
      ],
    );
  }
}

export async function loadLocalEnvelopeData(
  driver: SqlDriver,
  userId = LOCAL_USER_ID,
  now = tehranCalendarDate(),
): Promise<LocalEnvelopeData> {
  await ensureCurrentLocalPeriods(driver, userId, now);

  const nowMs = now.getTime();
  const [budgets, totalCash, goals, categoryMap] = await Promise.all([
    driver.query<BudgetRowDb>(
      `SELECT * FROM "budget"
       WHERE "userId" = ? AND "archivedAt" IS NULL
         AND ("periodEnd" IS NULL OR "periodEnd" > ?)
       ORDER BY "createdAt" ASC`,
      [userId, nowMs],
    ),
    getLocalCashBalance(driver, userId),
    driver.query<{ savedAmount: string }>(
      `SELECT "savedAmount" FROM "goal"
       WHERE "userId" = ? AND "status" IN ('ACTIVE', 'PAUSED')`,
      [userId],
    ),
    getLocalCategoryMap(driver, userId),
  ]);

  const spent = await spentByLocalBudget(driver, userId, now);
  const balance = toSafeNumber(totalCash);
  const currentMonthlyKey = periodBounds("MONTHLY", now).key;
  const activeBudgets = budgets.filter(
    (b) => b.periodEnd !== null || b.month === currentMonthlyKey,
  );

  const rows: LocalEnvelopeRow[] = activeBudgets.map((budget) => {
    const meta = resolveCategory(categoryMap, budget.category);
    const allocated = toSafeNumber(moneyFromDb(budget.allocatedAmount, "allocatedAmount"));
    const limit = toSafeNumber(moneyFromDb(budget.limitAmount, "limitAmount"));
    const spentAmount = spent.get(budget.id) ?? 0;
    const period = periodOf(
      {
        periodType: budget.periodType,
        periodStart: optDateFromDb(budget.periodStart, "periodStart"),
        periodEnd: optDateFromDb(budget.periodEnd, "periodEnd"),
      },
      now,
    );
    return {
      id: budget.id,
      category: budget.category,
      label: meta.label,
      color: meta.color,
      icon: meta.icon,
      allocated,
      limit,
      spent: spentAmount,
      remaining: allocated - spentAmount,
      percent: budgetUsagePercent(allocated, spentAmount),
      periodType: budget.periodType as BudgetPeriodType,
      periodLabel: period.label || categoryMeta(budget.category).label,
      rollover: boolFromDb(budget.rollover, "rollover"),
      isRecurring: boolFromDb(budget.isRecurring, "isRecurring"),
      note: budget.note,
    };
  });

  const goalCommitted = goals.reduce(
    (total, g) => total + Math.max(0, toSafeNumber(moneyFromDb(g.savedAmount, "savedAmount"))),
    0,
  );
  const committed = rows.reduce((total, row) => total + Math.max(0, row.remaining), 0);

  return {
    rows,
    totalAllocated: rows.reduce((total, row) => total + row.allocated, 0),
    totalSpent: rows.reduce((total, row) => total + row.spent, 0),
    totalRemaining: rows.reduce((total, row) => total + row.remaining, 0),
    balance,
    available: balance - committed - goalCommitted,
    goalCommitted,
    categoryOptions: categoryMap,
  };
}

export async function getLocalWalletSnapshot(
  driver: SqlDriver,
  userId = LOCAL_USER_ID,
  now = tehranCalendarDate(),
) {
  const data = await loadLocalEnvelopeData(driver, userId, now);
  return {
    balance: data.balance,
    allocated: data.totalAllocated,
    budgetCommitted: data.rows.reduce((total, row) => total + Math.max(0, row.remaining), 0),
    goalCommitted: data.goalCommitted,
    available: data.available,
    activeBudgets: data.rows.length,
  };
}

export async function activeLocalBudgetForCategory(
  driver: SqlDriver,
  category: string,
  userId = LOCAL_USER_ID,
  now = tehranCalendarDate(),
): Promise<{ id: string; remaining: number } | null> {
  const rows = await driver.query<BudgetRowDb>(
    `SELECT * FROM "budget"
     WHERE "userId" = ? AND "category" = ? AND "archivedAt" IS NULL
       AND ("periodEnd" IS NULL OR "periodEnd" > ?)
     ORDER BY "createdAt" DESC
     LIMIT 1`,
    [userId, category, now.getTime()],
  );
  const budget = rows[0];
  if (!budget) return null;
  const spent = await spentByLocalBudget(driver, userId, now);
  return {
    id: budget.id,
    remaining:
      toSafeNumber(moneyFromDb(budget.allocatedAmount, "allocatedAmount")) -
      (spent.get(budget.id) ?? 0),
  };
}
