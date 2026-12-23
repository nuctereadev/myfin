import { prisma } from "./db";
import {
  buildMonthSeries,
  cumulativeSeries,
  currentMonthSlot,
  expenseBreakdown,
  lastJalaliMonths,
  monthSlotOf,
  percentChange,
  ratio,
  sumByType,
  type CategorySlice,
  type MonthSeriesPoint,
} from "./finance";
import { daysUntil, fa, formatJalali, relativeDueLabel, tehranCalendarDate } from "./format";
import { isTaskDone } from "./task-defs";
import { paymentStatus, type PaymentStatus } from "./payment-status";

export { paymentStatus };
export type { PaymentStatus };
import { toJalali, startOfJalaliMonth, endOfJalaliMonth } from "./jalali";
import { categoryMeta, PAGE_SIZE, type InvestmentKind, investmentMeta } from "./constants";
import { getWalletSnapshot, loadEnvelopeData, type EnvelopeRow } from "./envelopes";
import { getCashSummary } from "./pro-data";
import {
  getCategoryMap,
  resolveCategory,
  type CategoryOption,
} from "./categories";

const DAY = 86_400_000;

function startOfToday(now = tehranCalendarDate()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/* -------------------------------------------------------------------------- */
/* DTOs                                                                        */
/* -------------------------------------------------------------------------- */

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

/* -------------------------------------------------------------------------- */
/* Helpers                                                                     */
/* -------------------------------------------------------------------------- */

function toPaymentDto(
  payment: {
    id: string;
    title: string;
    amount: bigint;
    paidAmount: bigint;
    dueDate: Date;
    kind: string;
    paidAt: Date | null;
    cancelledAt: Date | null;
    recurring: boolean;
    note: string | null;
  },
  now = tehranCalendarDate(),
): PaymentDto {
  const amount = Number(payment.amount);
  const paid = payment.paidAt ? amount : Number(payment.paidAmount);
  return {
    id: payment.id,
    title: payment.title,
    amount,
    paidAmount: paid,
    remaining: Math.max(0, amount - paid),
    dueDate: payment.dueDate.toISOString(),
    kind: payment.kind as PaymentKind,
    status: paymentStatus(payment, now),
    paidAt: payment.paidAt ? payment.paidAt.toISOString() : null,
    cancelledAt: payment.cancelledAt ? payment.cancelledAt.toISOString() : null,
    recurring: payment.recurring,
    note: payment.note,
  };
}

/* -------------------------------------------------------------------------- */
/* Dashboard                                                                   */
/* -------------------------------------------------------------------------- */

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

export async function getDashboardData(
  userId: string,
  balanceMode = "PRIMARY",
): Promise<DashboardData> {
  const now = tehranCalendarDate();
  const current = currentMonthSlot(now);
  const months = lastJalaliMonths(12, now);
  const firstMonth = months[0] ?? current;

  const [transactions, lifetime, payments, goals, wallet, cash] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        userId,
        deletedAt: null,
        affectsReports: true,
        date: { gte: firstMonth.startsAt, lt: current.endsAt },
      },
      select: { amount: true, type: true, category: true, date: true },
      orderBy: { date: "asc" },
    }),
    prisma.transaction.groupBy({
      by: ["type"],
      where: { userId, deletedAt: null, affectsReports: true },
      _sum: { amount: true },
      _count: { _all: true },
    }),
    prisma.payment.findMany({
      where: { userId, paidAt: null, cancelledAt: null },
      orderBy: { dueDate: "asc" },
      take: 4,
    }),
    prisma.goal.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
    getWalletSnapshot(userId),
    getCashSummary(userId),
  ]);

  const mapped = transactions.map((tx) => ({
    amount: Number(tx.amount),
    type: tx.type,
    category: tx.category,
    date: tx.date,
  }));

  let totalCount = 0;
  for (const group of lifetime) {
    totalCount += group._count._all;
  }

  const series = buildMonthSeries(mapped, months);
  const currentPoints = mapped.filter(
    (tx) => monthSlotOf(tx.date).key === current.key,
  );
  const previousSlot = monthSlotOf(new Date(current.startsAt.getTime() - DAY * 5));
  const previousPoints = mapped.filter(
    (tx) => monthSlotOf(tx.date).key === previousSlot.key,
  );

  const currentTotals = sumByType(currentPoints);
  const previousTotals = sumByType(previousPoints);

  // The dashboard balance can follow the total of all cash wallets, the
  // primary wallet, or any single active wallet chosen by the user.
  let balanceSelection = "TOTAL";
  if (balanceMode === "PRIMARY") {
    if (cash.primary) balanceSelection = cash.primary.id;
  } else if (cash.wallets.some((item) => item.id === balanceMode)) {
    balanceSelection = balanceMode;
  }
  const selectedWallet =
    balanceSelection === "TOTAL"
      ? null
      : cash.wallets.find((item) => item.id === balanceSelection) ?? null;
  const balance = selectedWallet ? Number(selectedWallet.balance) : wallet.balance;
  const balanceTitle = selectedWallet
    ? `موجودی «${selectedWallet.name}»`
    : "موجودی کل";
  const balanceBeforeMonth =
    balance - (currentTotals.income - currentTotals.expense);

  const activeMonths = series.filter((p) => p.income > 0 || p.expense > 0);
  const sparkStart = balance - series.reduce((acc, p) => acc + p.net, 0);
  const sparkline =
    activeMonths.length >= 2
      ? cumulativeSeries(series, sparkStart).slice(-8)
      : null;

  const topGoal = goals[0]
    ? {
        id: goals[0].id,
        title: goals[0].title,
        targetAmount: Number(goals[0].targetAmount),
        savedAmount: Number(goals[0].savedAmount),
        progress: ratio(Number(goals[0].savedAmount), Number(goals[0].targetAmount)),
        color: goals[0].color,
        targetDate: goals[0].targetDate ? goals[0].targetDate.toISOString() : null,
        status: goals[0].status,
        priority: goals[0].priority,
        monthlyTarget: goals[0].monthlyTarget ? Number(goals[0].monthlyTarget) : null,
        description: goals[0].description,
        createdAt: goals[0].createdAt.toISOString(),
        contributions: [],
      }
    : null;

  return {
    balance,
    balanceTitle,
    monthLabel: current.label,
    monthIncome: currentTotals.income,
    monthExpense: currentTotals.expense,
    monthSavings: currentTotals.income - currentTotals.expense,
    balanceChangePct: percentChange(balance, balanceBeforeMonth),
    previousMonthIncome: previousTotals.income,
    previousMonthExpense: previousTotals.expense,
    series,
    sparkline,
    categories: expenseBreakdown(currentPoints),
    upcoming: payments.map((p) => toPaymentDto(p, now)),
    topGoal,
    hasAnyTransaction: totalCount > 0,
    allocatedTotal: wallet.allocated,
    budgetCommitted: wallet.budgetCommitted,
    goalCommitted: wallet.goalCommitted,
    availableBalance: wallet.available,
    activeBudgets: wallet.activeBudgets,
  };
}

/* -------------------------------------------------------------------------- */
/* Transactions                                                                */
/* -------------------------------------------------------------------------- */

export type RangeKey = "month" | "3m" | "year" | "all";

export interface TransactionFilters {
  q?: string;
  category?: string;
  range?: RangeKey;
  page?: number;
}

export interface TransactionListResult {
  rows: TransactionDto[];
  total: number;
  page: number;
  pageCount: number;
}

function rangeBounds(range: RangeKey, now = tehranCalendarDate()): { gte?: Date; lt?: Date } {
  const current = currentMonthSlot(now);
  if (range === "month") {
    return { gte: current.startsAt, lt: current.endsAt };
  }
  if (range === "3m") {
    const shifted = lastJalaliMonths(3, now)[0];
    return { gte: shifted?.startsAt ?? current.startsAt, lt: current.endsAt };
  }
  if (range === "year") {
    const j = toJalali(now);
    return {
      gte: startOfJalaliMonth(j.year, 1),
      lt: endOfJalaliMonth(j.year, 12),
    };
  }
  return {};
}

export async function getTransactions(
  userId: string,
  filters: TransactionFilters = {},
): Promise<TransactionListResult> {
  const now = tehranCalendarDate();
  const page = Math.max(1, Math.floor(filters.page ?? 1));
  const bounds = rangeBounds(filters.range ?? "all", now);
  const where = {
    userId,
    deletedAt: null,
    ...(filters.category ? { category: filters.category } : {}),
    ...(bounds.gte || bounds.lt
      ? {
          date: {
            ...(bounds.gte ? { gte: bounds.gte } : {}),
            ...(bounds.lt ? { lt: bounds.lt } : {}),
          },
        }
      : {}),
    ...(filters.q
      ? {
          OR: [
            { title: { contains: filters.q, mode: "insensitive" as const } },
            { note: { contains: filters.q, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const [rows, total, categoryMap] = await Promise.all([
    prisma.transaction.findMany({
      where,
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { wallet: { select: { name: true } } },
    }),
    prisma.transaction.count({ where }),
    getCategoryMap(userId),
  ]);

  return {
    rows: rows.map((tx) => {
      const meta = resolveCategory(categoryMap, tx.category);
      return {
        id: tx.id,
        title: tx.title,
        amount: Number(tx.amount),
        type: tx.type,
        category: tx.category,
        categoryLabel: meta.label,
        categoryColor: meta.color,
        categoryIcon: meta.icon,
        budgetId: tx.budgetId,
        date: tx.date.toISOString(),
        createdAt: tx.createdAt.toISOString(),
        note: tx.note,
        kind: tx.kind,
        paymentSource: tx.paymentSource,
        walletName: tx.wallet?.name ?? null,
        affectsCash: tx.affectsCash,
        affectsReports: tx.affectsReports,
      };
    }),
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)),
  };
}

/* -------------------------------------------------------------------------- */
/* Payments                                                                    */
/* -------------------------------------------------------------------------- */

export async function getPayments(userId: string): Promise<PaymentDto[]> {
  const now = tehranCalendarDate();
  const rows = await prisma.payment.findMany({
    where: { userId },
    orderBy: [{ paidAt: "asc" }, { dueDate: "asc" }],
  });
  return rows.map((p) => toPaymentDto(p, now));
}

/* -------------------------------------------------------------------------- */
/* Goals                                                                      */
/* -------------------------------------------------------------------------- */

export async function getGoals(userId: string): Promise<GoalDto[]> {
  const rows = await prisma.goal.findMany({
    where: { userId },
    orderBy: [{ status: "asc" }, { priority: "asc" }, { createdAt: "asc" }],
    include: { contributions: { orderBy: { date: "desc" } } },
  });
  return rows.map((goal) => {
    const target = Number(goal.targetAmount);
    const saved = Number(goal.savedAmount);
    return {
      id: goal.id,
      title: goal.title,
      targetAmount: target,
      savedAmount: saved,
      progress: ratio(saved, target),
      color: goal.color,
      targetDate: goal.targetDate ? goal.targetDate.toISOString() : null,
      status: goal.status,
      priority: goal.priority,
      monthlyTarget: goal.monthlyTarget ? Number(goal.monthlyTarget) : null,
      description: goal.description,
      createdAt: goal.createdAt.toISOString(),
      contributions: goal.contributions.map((contribution) => ({
        id: contribution.id,
        amount: Number(contribution.amount),
        direction: contribution.direction,
        date: contribution.date.toISOString(),
        note: contribution.note,
      })),
    };
  });
}

/* -------------------------------------------------------------------------- */
/* Budgets                                                                     */
/* -------------------------------------------------------------------------- */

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

export async function getBudgets(userId: string): Promise<BudgetsData> {
  const data = await loadEnvelopeData(userId);
  const label = currentMonthSlot(tehranCalendarDate()).label;

  return {
    monthLabel: label,
    rows: data.rows,
    totalAllocated: data.totalAllocated,
    totalSpent: data.totalSpent,
    totalRemaining: data.totalRemaining,
    balance: data.balance,
    available: data.available,
    goalCommitted: data.goalCommitted,
    categoryOptions: [...data.categoryOptions.values()],
    overspent: data.rows.filter((row) => row.remaining < 0).length,
    warning: data.rows.filter(
      (row) => row.remaining >= 0 && row.allocated > 0 && row.percent >= 80,
    ).length,
  };
}

/* -------------------------------------------------------------------------- */
/* Investments                                                                 */
/* -------------------------------------------------------------------------- */

export interface InvestmentsData {
  investments: InvestmentDto[];
  totalInvested: number;
  totalValue: number;
  totalProfit: number;
  totalProfitPercent: number | null;
  allocation: CategorySlice[];
}

export async function getInvestments(userId: string): Promise<InvestmentsData> {
  const rows = await prisma.investment.findMany({
    where: { userId },
    orderBy: [{ purchasedAt: "desc" }, { createdAt: "desc" }],
  });

  const investments: InvestmentDto[] = rows.map((row) => {
    const invested = Number(row.amountInvested);
    const value = Number(row.currentValue);
    const profit = value - invested;
    return {
      id: row.id,
      name: row.name,
      kind: row.kind,
      amountInvested: invested,
      currentValue: value,
      profit,
      profitPercent: invested > 0 ? (profit / invested) * 100 : null,
      purchasedAt: row.purchasedAt.toISOString(),
      note: row.note,
    };
  });

  const totalInvested = investments.reduce((acc, i) => acc + i.amountInvested, 0);
  const totalValue = investments.reduce((acc, i) => acc + i.currentValue, 0);

  const byKind = new Map<string, number>();
  for (const investment of investments) {
    byKind.set(
      investment.kind,
      (byKind.get(investment.kind) ?? 0) + investment.currentValue,
    );
  }

  const allocation: CategorySlice[] = [...byKind.entries()]
    .map(([kind, amount]) => {
      const meta = investmentMeta(kind as InvestmentKind);
      return {
        key: kind,
        label: meta.label,
        color: meta.color,
        amount,
        percent: totalValue > 0 ? (amount / totalValue) * 100 : 0,
      };
    })
    .sort((a, b) => b.amount - a.amount);

  return {
    investments,
    totalInvested,
    totalValue,
    totalProfit: totalValue - totalInvested,
    totalProfitPercent:
      totalInvested > 0 ? ((totalValue - totalInvested) / totalInvested) * 100 : null,
    allocation,
  };
}

/* -------------------------------------------------------------------------- */
/* Reports                                                                     */
/* -------------------------------------------------------------------------- */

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

export async function getReports(
  userId: string,
  historyMonths = 12,
): Promise<ReportsData> {
  const now = tehranCalendarDate();
  const months = lastJalaliMonths(
    Math.max(2, Math.min(historyMonths, 12)),
    now,
  );
  const first = months[0] ?? currentMonthSlot(now);
  const current = currentMonthSlot(now);

  const rows = await prisma.transaction.findMany({
    where: {
      userId,
      deletedAt: null,
      affectsReports: true,
      date: { gte: first.startsAt, lt: current.endsAt },
    },
    select: { amount: true, type: true, category: true, date: true },
    orderBy: { date: "asc" },
  });

  const mapped = rows.map((tx) => ({
    amount: Number(tx.amount),
    type: tx.type,
    category: tx.category,
    date: tx.date,
  }));

  const series = buildMonthSeries(mapped, months);
  const currentPoint = series[series.length - 1];
  const previousPoint = series[series.length - 2];

  const income = currentPoint?.income ?? 0;
  const expense = currentPoint?.expense ?? 0;
  const previousIncome = previousPoint?.income ?? 0;
  const previousExpense = previousPoint?.expense ?? 0;

  const currentMonthTx = mapped.filter(
    (tx) => monthSlotOf(tx.date).key === current.key,
  );

  return {
    series,
    monthLabel: current.label,
    income,
    expense,
    savings: income - expense,
    incomeChange: percentChange(income, previousIncome),
    expenseChange: percentChange(expense, previousExpense),
    savingsChange: percentChange(income - expense, previousIncome - previousExpense),
    categories: expenseBreakdown(currentMonthTx),
    hasData: mapped.length > 0,
  };
}

/* -------------------------------------------------------------------------- */
/* Notifications                                                               */
/* -------------------------------------------------------------------------- */

export async function getNotifications(userId: string): Promise<NotificationItem[]> {
  const now = tehranCalendarDate();
  const current = currentMonthSlot(now);
  const previous = monthSlotOf(new Date(current.startsAt.getTime() - DAY * 2));

  const [payments, goals, currentIncome, previousIncome, covered, tasks, settings] =
    await Promise.all([
    prisma.payment.findMany({
      where: { userId, paidAt: null, cancelledAt: null },
      orderBy: { dueDate: "asc" },
      take: 8,
    }),
    prisma.goal.findMany({ where: { userId }, orderBy: { updatedAt: "desc" }, take: 5 }),
    prisma.transaction.aggregate({
      where: {
        userId,
        deletedAt: null,
        affectsReports: true,
        type: "INCOME",
        date: { gte: current.startsAt, lt: current.endsAt },
      },
      _sum: { amount: true },
    }),
    prisma.transaction.aggregate({
      where: {
        userId,
        deletedAt: null,
        affectsReports: true,
        type: "INCOME",
        date: { gte: previous.startsAt, lt: previous.endsAt },
      },
      _sum: { amount: true },
    }),
    prisma.payment.count({
      where: { userId, paidAt: { not: null } },
    }),
    prisma.task.findMany({
      where: { userId, archivedAt: null, status: "OPEN", dueDate: { not: null } },
      include: { completions: { select: { dateKey: true } } },
      orderBy: { dueDate: "asc" },
      take: 12,
    }),
    prisma.userSettings.findUnique({
      where: { userId },
      select: { notifyPayments: true, notifyGoals: true, notifyWeekly: true },
    }),
  ]);

  const notifyPayments = settings?.notifyPayments ?? true;
  const notifyGoals = settings?.notifyGoals ?? true;
  const notifyWeekly = settings?.notifyWeekly ?? false;

  const items: NotificationItem[] = [];

  if (notifyWeekly) {
    items.push({
      id: "weekly-review",
      icon: "CalendarClock",
      text: "یادآوری هفتگی: درآمد و هزینه‌های این هفته را مرور کن",
      time: "این هفته",
      tone: "info",
    });
  }

  if (notifyPayments) {
    for (const payment of payments) {
      const days = daysUntil(payment.dueDate, now);
      if (days < 0) {
        items.push({
          id: `pay-late-${payment.id}`,
          icon: "CalendarClock",
          text: `${payment.title} سررسید گذشته — ${formatJalali(payment.dueDate)}`,
          time: relativeDueLabel(payment.dueDate, now),
          tone: "warn",
        });
      } else if (days <= 7) {
        items.push({
          id: `pay-soon-${payment.id}`,
          icon: "CalendarClock",
          text: `${payment.title} ${relativeDueLabel(payment.dueDate, now)} سررسید می‌شود`,
          time: formatJalali(payment.dueDate),
          tone: "info",
        });
      }
    }
  }

  // Tasks module reminders: only when the user has enabled it (the layout
  // suppresses `task-` items otherwise).
  for (const task of tasks) {
    if (!task.dueDate) continue;
    const schedule = {
      kind: task.kind,
      recurrence: task.recurrence,
      dueDate: task.dueDate,
      status: task.status,
      targetCount: task.targetCount,
      completedAt: task.completedAt,
    };
    if (isTaskDone(schedule, task.completions, now)) continue;

    const days = daysUntil(task.dueDate, now);
    const lead = Math.max(1, task.reminderDays);
    if (days < 0) {
      // A recurring row only becomes "late" for one-shot work.
      if (task.recurrence !== "NONE") continue;
      items.push({
        id: `task-late-${task.id}`,
        icon: "ListChecks",
        text: `«${task.title}» ${fa(Math.abs(days))} روز از موعد گذشته است`,
        time: formatJalali(task.dueDate),
        tone: "warn",
      });
    } else if (days === 0) {
      items.push({
        id: `task-today-${task.id}`,
        icon: "ListChecks",
        text: `«${task.title}» برای امروز است`,
        time: "امروز",
        tone: "info",
      });
    } else if (task.recurrence === "NONE" && days <= lead) {
      items.push({
        id: `task-soon-${task.id}`,
        icon: "ListChecks",
        text: `«${task.title}» ${relativeDueLabel(task.dueDate, now)} سررسید می‌شود`,
        time: formatJalali(task.dueDate),
        tone: "info",
      });
    }
  }

  if (notifyGoals) {
    for (const goal of goals) {
      if (
        Number(goal.targetAmount) > 0 &&
        Number(goal.savedAmount) >= Number(goal.targetAmount)
      ) {
        items.push({
          id: `goal-${goal.id}`,
          icon: "Target",
          text: `هدف «${goal.title}» تکمیل شد`,
          time: "تکمیل شده",
          tone: "ok",
        });
      }
    }
  }

  const incomeNow = Number(currentIncome._sum.amount ?? 0);
  const incomeBefore = Number(previousIncome._sum.amount ?? 0);
  if (incomeBefore > 0 && incomeNow > 0) {
    const change = percentChange(incomeNow, incomeBefore);
    if (change !== null && change >= 1) {
      items.push({
        id: "income-growth",
        icon: "TrendingUp",
        text: `درآمد ${current.label} نسبت به ماه قبل ${Math.round(change)}٪ رشد کرده است`,
        time: "این ماه",
        tone: "ok",
      });
    }
  }

  if (notifyPayments && items.length === 0 && covered > 0) {
    items.push({
      id: "all-clear",
      icon: "CheckCircle2",
      text: "همه پرداخت‌های ثبت‌شده تسویه شده‌اند",
      time: "امروز",
      tone: "ok",
    });
  }

  return items.slice(0, 6);
}
