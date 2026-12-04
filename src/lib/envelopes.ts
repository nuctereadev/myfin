import { prisma } from "./db";
import {
  availableBalance as computeAvailable,
  budgetUsagePercent,
  periodBounds,
  type BudgetPeriodType,
} from "./accounting";
import { getCategoryMap, resolveCategory } from "./categories";
import { categoryMeta } from "./constants";

export interface EnvelopePeriod {
  type: BudgetPeriodType;
  label: string;
  key: string;
  start: Date;
  end: Date;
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

export interface EnvelopeData {
  rows: EnvelopeRow[];
  totalAllocated: number;
  totalSpent: number;
  totalRemaining: number;
  balance: number;
  available: number;
  goalCommitted: number;
  categoryOptions: Awaited<ReturnType<typeof getCategoryMap>>;
}

function periodOf(budget: {
  periodType: string;
  periodStart: Date | null;
  periodEnd: Date | null;
}): EnvelopePeriod {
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
  return { type, ...periodBounds(type) };
}

/** Spent amounts for one budget: linked transactions win over category matches. */
async function spentByBudget(userId: string): Promise<Map<string, number>> {
  const budgets = await prisma.budget.findMany({
    where: { userId },
    select: {
      id: true,
      category: true,
      periodType: true,
      periodStart: true,
      periodEnd: true,
    },
  });

  if (budgets.length === 0) return new Map();

  const starts = budgets
    .map((budget) => budget.periodStart ?? new Date("2000-01-01"))
    .sort((a, b) => a.getTime() - b.getTime());
  const ends = budgets
    .map((budget) => budget.periodEnd ?? new Date("2100-01-01"))
    .sort((a, b) => b.getTime() - a.getTime());

  const transactions = await prisma.transaction.findMany({
    where: {
      userId,
      type: "EXPENSE",
      deletedAt: null,
      affectsReports: true,
      date: { gte: starts[0]!, lt: ends[0]! },
    },
    select: { amount: true, category: true, budgetId: true, date: true },
  });

  const result = new Map<string, number>();
  for (const budget of budgets) {
    let spent = 0;
    // Legacy budgets created before envelope periods existed fall back to the
    // current period for their category, so old spending is still counted.
    const fallback = periodBounds(budget.periodType as BudgetPeriodType);
    const start = budget.periodStart ?? fallback.start;
    const end = budget.periodEnd ?? fallback.end;
    for (const transaction of transactions) {
      const amount = Number(transaction.amount);
      if (transaction.budgetId === budget.id) {
        spent += amount;
        continue;
      }
      if (transaction.budgetId) continue;
      if (transaction.category !== budget.category) continue;
      if (transaction.date >= start && transaction.date < end) {
        spent += amount;
      }
    }
    result.set(budget.id, spent);
  }
  return result;
}

/**
 * Creates the current period's copy of recurring budgets (idempotent through
 * the (userId, category, month) unique key) and optionally rolls over unused
 * cash. Runs on read so no external scheduler is required.
 */
async function ensureCurrentPeriods(userId: string): Promise<void> {
  const now = new Date();
  const budgets = await prisma.budget.findMany({
    where: { userId, isRecurring: true, archivedAt: null },
    orderBy: { periodStart: "asc" },
  });

  const spent = await spentByBudget(userId);

  for (const budget of budgets) {
    const type = budget.periodType as BudgetPeriodType;
    const current = periodBounds(type, now);
    const start = budget.periodStart;
    if (start && start >= current.start) continue;
    if (!start) continue;

    const remaining = Math.max(
      0,
      Number(budget.allocatedAmount) - (spent.get(budget.id) ?? 0),
    );
    const allocated = budget.rollover ? remaining : 0;

    await prisma.budget.upsert({
      where: {
        userId_category_month: {
          userId,
          category: budget.category,
          month: current.key,
        },
      },
      create: {
        userId,
        category: budget.category,
        month: current.key,
        limitAmount: budget.limitAmount,
        allocatedAmount: BigInt(allocated),
        periodType: budget.periodType,
        periodStart: current.start,
        periodEnd: current.end,
        rollover: budget.rollover,
        isRecurring: true,
        note: budget.note,
      },
      update: {},
    });
  }
}

export async function loadEnvelopeData(userId: string): Promise<EnvelopeData> {
  await ensureCurrentPeriods(userId);

  const now = new Date();
  const [budgets, lifetime, goals, categoryMap] = await Promise.all([
    prisma.budget.findMany({
      where: {
        userId,
        archivedAt: null,
        OR: [{ periodEnd: null }, { periodEnd: { gt: now } }],
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.transaction.groupBy({
      by: ["type"],
      where: { userId, deletedAt: null, affectsCash: true },
      _sum: { amount: true },
    }),
    prisma.goal.findMany({
      where: { userId, status: { in: ["ACTIVE", "PAUSED"] } },
      select: { savedAmount: true, status: true },
    }),
    getCategoryMap(userId),
  ]);

  const spent = await spentByBudget(userId);

  let income = 0;
  let expense = 0;
  for (const group of lifetime) {
    if (group.type === "INCOME") income = Number(group._sum.amount ?? 0);
    else expense = Number(group._sum.amount ?? 0);
  }
  const balance = income - expense;

  // Legacy rows have no period; only keep the one matching the current month.
  const currentMonthlyKey = periodBounds("MONTHLY", now).key;
  const activeBudgets = budgets.filter(
    (budget) => budget.periodEnd !== null || budget.month === currentMonthlyKey,
  );

  const rows: EnvelopeRow[] = activeBudgets.map((budget) => {
    const meta = resolveCategory(categoryMap, budget.category);
    const allocated = Number(budget.allocatedAmount);
    const spentAmount = spent.get(budget.id) ?? 0;
    const period = periodOf(budget);
    return {
      id: budget.id,
      category: budget.category,
      label: meta.label,
      color: meta.color,
      icon: meta.icon,
      allocated,
      limit: Number(budget.limitAmount),
      spent: spentAmount,
      remaining: allocated - spentAmount,
      percent: budgetUsagePercent(allocated, spentAmount),
      periodType: budget.periodType as BudgetPeriodType,
      periodLabel:
        period.label ||
        `${categoryMeta(budget.category).label}`,
      rollover: budget.rollover,
      isRecurring: budget.isRecurring,
      note: budget.note,
    };
  });

  const goalCommitted = goals.reduce(
    (total, goal) => total + Math.max(0, Number(goal.savedAmount)),
    0,
  );
  const committed = rows.reduce(
    (total, row) => total + Math.max(0, row.remaining),
    0,
  );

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

export async function getWalletSnapshot(userId: string) {
  const data = await loadEnvelopeData(userId);
  return {
    balance: data.balance,
    allocated: data.totalAllocated,
    budgetCommitted: data.rows.reduce(
      (total, row) => total + Math.max(0, row.remaining),
      0,
    ),
    goalCommitted: data.goalCommitted,
    available: data.available,
    activeBudgets: data.rows.length,
  };
}

/** The active envelope for a category, used to link new expenses. */
export async function activeBudgetForCategory(
  userId: string,
  category: string,
): Promise<{ id: string; remaining: number } | null> {
  const now = new Date();
  const budget = await prisma.budget.findFirst({
    where: {
      userId,
      category,
      archivedAt: null,
      OR: [{ periodEnd: null }, { periodEnd: { gt: now } }],
    },
    orderBy: { createdAt: "desc" },
  });
  if (!budget) return null;

  const spent = await spentByBudget(userId);
  return {
    id: budget.id,
    remaining: Number(budget.allocatedAmount) - (spent.get(budget.id) ?? 0),
  };
}
