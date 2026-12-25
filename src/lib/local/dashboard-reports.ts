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
} from "@/lib/finance";
import { jalaliMonthName, parseDateInput, tehranCalendarDate } from "@/lib/format";
import { endOfJalaliMonth, shiftJalaliMonth, startOfJalaliMonth, toJalali } from "@/lib/jalali";
import { debtDisplayStatus, debtRemaining, netWorth, toBigInt, toSafeNumber } from "@/lib/ledger";
import { getLocalCategoryMap, resolveCategory } from "./categories";
import { boolFromDb, moneyFromDb, optDateFromDb, requireDateFromDb } from "./codec";
import { getLocalWalletSnapshot } from "./envelopes";
import { createLocalGoalsStore } from "./goals";
import { createLocalPaymentsStore, type LocalPaymentDto } from "./payments";
import { LOCAL_USER_ID } from "./tables";
import type { SqlDriver, SqlRow } from "./types";
import { createLocalWalletsStore, type LocalWalletDto } from "./wallets";

const DAY = 86_400_000;

export interface LocalDashboardData {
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
  upcoming: LocalPaymentDto[];
  topGoal: Awaited<ReturnType<ReturnType<typeof createLocalGoalsStore>["list"]>>[number] | null;
  hasAnyTransaction: boolean;
  allocatedTotal: number;
  budgetCommitted: number;
  goalCommitted: number;
  availableBalance: number;
  activeBudgets: number;
}

export interface LocalReportsData {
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

export interface LocalAdvancedRange {
  key: "today" | "week" | "month" | "last-month" | "year" | "custom";
  label: string;
  start: Date;
  end: Date;
}

export interface LocalAdvancedReportsData {
  range: LocalAdvancedRange;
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
  history: {
    key: string;
    label: string;
    cash: number;
    receivables: number;
    payables: number;
    netWorth: number;
  }[];
  receivables: number;
  payables: number;
  outstandingLiabilities: number;
  debtCreated: number;
  debtPayments: number;
  receivableCreated: number;
  receivableCollected: number;
  walletBalances: LocalWalletDto[];
}

export interface LocalActivityRow {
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

function atNoon(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 12));
}

export function resolveLocalRange(
  key: string | undefined,
  from?: string | null,
  to?: string | null,
  now = tehranCalendarDate(),
): LocalAdvancedRange {
  const today = atNoon(now);
  const j = toJalali(today);

  if (key === "today") {
    return { key: "today", label: "امروز", start: today, end: new Date(today.getTime() + DAY) };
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

export function createLocalDashboardReportsStore(options: {
  driver: SqlDriver;
  userId?: string;
  now?: () => Date;
}) {
  const { driver } = options;
  const userId = options.userId ?? LOCAL_USER_ID;
  const now = options.now ?? (() => new Date());
  const walletsStore = createLocalWalletsStore(options);
  const paymentsStore = createLocalPaymentsStore(options);
  const goalsStore = createLocalGoalsStore(options);

  return {
    async getDashboard(balanceMode = "PRIMARY"): Promise<LocalDashboardData> {
      const refNow = tehranCalendarDate(now());
      const current = currentMonthSlot(refNow);
      const months = lastJalaliMonths(12, refNow);
      const firstMonth = months[0] ?? current;

      const [transactions, lifetime, payments, goals, wallet, walletOverview] = await Promise.all([
        driver.query<{ amount: string; type: string; category: string; date: number }>(
          `SELECT "amount", "type", "category", "date" FROM "transaction"
           WHERE "userId" = ? AND "deletedAt" IS NULL AND "affectsReports" = 1
             AND "date" >= ? AND "date" < ?
           ORDER BY "date" ASC`,
          [userId, firstMonth.startsAt.getTime(), current.endsAt.getTime()],
        ),
        driver.query<{ cnt: number }>(
          `SELECT COUNT(*) AS "cnt" FROM "transaction"
           WHERE "userId" = ? AND "deletedAt" IS NULL AND "affectsReports" = 1`,
          [userId],
        ),
        paymentsStore.list(),
        goalsStore.list(),
        getLocalWalletSnapshot(driver, userId, refNow),
        walletsStore.getOverview(),
      ]);

      const mapped = transactions.map((tx) => ({
        amount: toSafeNumber(moneyFromDb(tx.amount, "amount")),
        type: tx.type as "INCOME" | "EXPENSE",
        category: tx.category,
        date: requireDateFromDb(tx.date, "date"),
      }));

      const series = buildMonthSeries(mapped, months);
      const currentPoints = mapped.filter((tx) => monthSlotOf(tx.date).key === current.key);
      const prevSlot = monthSlotOf(new Date(current.startsAt.getTime() - DAY * 5));
      const previousPoints = mapped.filter((tx) => monthSlotOf(tx.date).key === prevSlot.key);
      const currentTotals = sumByType(currentPoints);
      const previousTotals = sumByType(previousPoints);

      const activeWallets = walletOverview.wallets.filter((w) => !w.archivedAt);
      const primary = activeWallets.find((w) => w.isPrimary) ?? (walletOverview.unassignedCash === 0 ? activeWallets[0] : undefined);
      let balanceSelection = "TOTAL";
      if (balanceMode === "PRIMARY") {
        if (primary) balanceSelection = primary.id;
      } else if (activeWallets.some((w) => w.id === balanceMode)) {
        balanceSelection = balanceMode;
      }
      const selectedWallet =
        balanceSelection === "TOTAL" ? null : (activeWallets.find((w) => w.id === balanceSelection) ?? null);
      const balance = selectedWallet ? selectedWallet.balance : wallet.balance;
      const balanceTitle = selectedWallet ? `موجودی «${selectedWallet.name}»` : "موجودی کل";
      const balanceBeforeMonth = balance - (currentTotals.income - currentTotals.expense);

      const activeMonths = series.filter((p) => p.income > 0 || p.expense > 0);
      const sparkStart = balance - series.reduce((acc, p) => acc + p.net, 0);
      const sparkline =
        activeMonths.length >= 2 ? cumulativeSeries(series, sparkStart).slice(-8) : null;

      const upcoming = payments.filter((p) => !p.paidAt && !p.cancelledAt).slice(0, 4);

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
        upcoming,
        topGoal: goals[0] ?? null,
        hasAnyTransaction: Number(lifetime[0]?.cnt ?? 0) > 0,
        allocatedTotal: wallet.allocated,
        budgetCommitted: wallet.budgetCommitted,
        goalCommitted: wallet.goalCommitted,
        availableBalance: wallet.available,
        activeBudgets: wallet.activeBudgets,
      };
    },

    async getReports(historyMonths = 12): Promise<LocalReportsData> {
      const refNow = tehranCalendarDate(now());
      const months = lastJalaliMonths(Math.max(2, Math.min(historyMonths, 12)), refNow);
      const first = months[0] ?? currentMonthSlot(refNow);
      const current = currentMonthSlot(refNow);

      const rows = await driver.query<{ amount: string; type: string; category: string; date: number }>(
        `SELECT "amount", "type", "category", "date" FROM "transaction"
         WHERE "userId" = ? AND "deletedAt" IS NULL AND "affectsReports" = 1
           AND "date" >= ? AND "date" < ?
         ORDER BY "date" ASC`,
        [userId, first.startsAt.getTime(), current.endsAt.getTime()],
      );

      const mapped = rows.map((tx) => ({
        amount: toSafeNumber(moneyFromDb(tx.amount, "amount")),
        type: tx.type as "INCOME" | "EXPENSE",
        category: tx.category,
        date: requireDateFromDb(tx.date, "date"),
      }));

      const series = buildMonthSeries(mapped, months);
      const currentPoint = series[series.length - 1];
      const previousPoint = series[series.length - 2];
      const income = currentPoint?.income ?? 0;
      const expense = currentPoint?.expense ?? 0;
      const previousIncome = previousPoint?.income ?? 0;
      const previousExpense = previousPoint?.expense ?? 0;

      const currentMonthTx = mapped.filter((tx) => monthSlotOf(tx.date).key === current.key);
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
    },

    async getAdvancedReports(opts: { range?: string; from?: string; to?: string } = {}): Promise<LocalAdvancedReportsData> {
      const refNow = tehranCalendarDate(now());
      const range = resolveLocalRange(opts.range, opts.from, opts.to, refNow);

      const [rangeTx, allCashTx, debts, debtPayments, investments, walletData, categoryMap] =
        await Promise.all([
          driver.query<SqlRow>(
            `SELECT * FROM "transaction"
             WHERE "userId" = ? AND "deletedAt" IS NULL AND "date" >= ? AND "date" < ?
             ORDER BY "date" ASC`,
            [userId, range.start.getTime(), range.end.getTime()],
          ),
          driver.query<SqlRow>(
            `SELECT "amount", "type", "date", "affectsReports", "kind" FROM "transaction"
             WHERE "userId" = ? AND "deletedAt" IS NULL AND "affectsCash" = 1`,
            [userId],
          ),
          driver.query<SqlRow>(`SELECT * FROM "debt" WHERE "userId" = ?`, [userId]),
          driver.query<SqlRow>(
            `SELECT * FROM "debt_payment" WHERE "userId" = ? AND "reversedAt" IS NULL`,
            [userId],
          ),
          driver.query<{ currentValue: string }>(
            `SELECT "currentValue" FROM "investment" WHERE "userId" = ?`,
            [userId],
          ),
          walletsStore.getOverview(),
          getLocalCategoryMap(driver, userId),
        ]);

      const paymentsByDebt = new Map<string, { amount: bigint; date: Date }[]>();
      for (const p of debtPayments) {
        const list = paymentsByDebt.get(String(p.debtId)) ?? [];
        list.push({
          amount: moneyFromDb(p.amount ?? "0", "amount"),
          date: requireDateFromDb(p.date, "date"),
        });
        paymentsByDebt.set(String(p.debtId), list);
      }

      let income = 0n;
      let expense = 0n;
      let cashFlow = 0n;
      let thirdPartyExpenses = 0n;
      const categoryTotals = new Map<string, number>();
      const debtNames = new Map(debts.map((d) => [String(d.id), String(d.personName)]));
      const thirdPartyList: LocalAdvancedReportsData["thirdPartyList"] = [];

      for (const tx of rangeTx) {
        const amt = moneyFromDb(tx.amount ?? "0", "amount");
        const affectsReports = boolFromDb(tx.affectsReports ?? 1, "affectsReports");
        const affectsCash = boolFromDb(tx.affectsCash ?? 1, "affectsCash");
        if (affectsReports && tx.type === "INCOME") income += amt;
        if (affectsReports && tx.type === "EXPENSE") {
          expense += amt;
          const cat = String(tx.category);
          categoryTotals.set(cat, (categoryTotals.get(cat) ?? 0) + toSafeNumber(amt));
          if (!affectsCash) {
            thirdPartyExpenses += amt;
            thirdPartyList.push({
              id: String(tx.id),
              title: String(tx.title),
              amount: toSafeNumber(amt),
              date: requireDateFromDb(tx.date, "date").toISOString(),
              personName: tx.linkedDebtId ? (debtNames.get(String(tx.linkedDebtId)) ?? null) : null,
            });
          }
        }
        if (affectsCash) {
          cashFlow += tx.type === "INCOME" ? amt : -amt;
        }
      }

      const expenseNumber = toSafeNumber(expense);
      const categories = [...categoryTotals.entries()]
        .map(([key, amount]) => {
          const meta = resolveCategory(categoryMap, key);
          return {
            key,
            label: meta.label,
            color: meta.color,
            amount,
            percent: expenseNumber > 0 ? (amount / expenseNumber) * 100 : 0,
          };
        })
        .sort((a, b) => b.amount - a.amount);

      const slots = monthSlotsEndingAt(refNow, 12);
      const series: MonthSeriesPoint[] = slots.map((slot) => {
        let monthIncome = 0;
        let monthExpense = 0;
        for (const tx of allCashTx) {
          if (monthKeyOf(requireDateFromDb(tx.date, "date")) !== slot.key) continue;
          if (!boolFromDb(tx.affectsReports ?? 1, "affectsReports")) continue;
          const amt = toSafeNumber(moneyFromDb(tx.amount ?? "0", "amount"));
          if (tx.type === "INCOME") monthIncome += amt;
          else monthExpense += amt;
        }
        return { key: slot.key, label: slot.label, income: monthIncome, expense: monthExpense, net: monthIncome - monthExpense };
      });

      const currentCash = toBigInt(walletData.totalCash);
      const investmentsValue = investments.reduce(
        (acc, i) => acc + moneyFromDb(i.currentValue, "currentValue"),
        0n,
      );
      const allInvestments = investmentsValue + toBigInt(walletData.totalInvestments);
      const creditLiabilities = toBigInt(walletData.totalLiabilities);

      const cashAtEnd = new Map<string, bigint>();
      let running = currentCash;
      for (let i = slots.length - 1; i >= 0; i -= 1) {
        const slot = slots[i]!;
        cashAtEnd.set(slot.key, running);
        let monthNet = 0n;
        for (const tx of allCashTx) {
          if (monthKeyOf(requireDateFromDb(tx.date, "date")) !== slot.key) continue;
          const amt = moneyFromDb(tx.amount ?? "0", "amount");
          monthNet += tx.type === "INCOME" ? amt : -amt;
        }
        running -= monthNet;
      }

      const history = slots.map((slot) => {
        const endMs = Math.min(slot.end.getTime(), refNow.getTime() + DAY);
        let rec = 0n;
        let pay = 0n;
        for (const d of debts) {
          const createdMs = Number(d.createdDate);
          if (createdMs >= endMs) continue;
          if (d.cancelledAt !== null && d.cancelledAt !== undefined && Number(d.cancelledAt) < endMs) continue;
          let paid = 0n;
          for (const p of paymentsByDebt.get(String(d.id)) ?? []) {
            if (p.date.getTime() < endMs) paid += p.amount;
          }
          const remaining = debtRemaining(moneyFromDb(d.amount ?? "0", "amount"), paid);
          if (remaining <= 0n) continue;
          if (d.type === "RECEIVABLE") rec += remaining;
          else pay += remaining;
        }
        const cash = cashAtEnd.get(slot.key) ?? 0n;
        return {
          key: slot.key,
          label: slot.label,
          cash: toSafeNumber(cash),
          receivables: toSafeNumber(rec),
          payables: toSafeNumber(pay + creditLiabilities),
          netWorth: toSafeNumber(
            netWorth({ cash, investments: allInvestments, receivables: rec, payables: pay + creditLiabilities }),
          ),
        };
      });

      let debtCreated = 0n;
      let receivableCreated = 0n;
      let debtPaymentsSum = 0n;
      let receivableCollected = 0n;
      let receivables = 0n;
      let payables = 0n;

      for (const d of debts) {
        const createdMs = Number(d.createdDate);
        const amt = moneyFromDb(d.amount ?? "0", "amount");
        const paidAmt = moneyFromDb(d.paidAmount ?? "0", "paidAmount");
        if (createdMs >= range.start.getTime() && createdMs < range.end.getTime() && d.status !== "CANCELLED") {
          if (d.type === "PAYABLE") debtCreated += amt;
          else receivableCreated += amt;
        }
        for (const p of paymentsByDebt.get(String(d.id)) ?? []) {
          const pMs = p.date.getTime();
          if (pMs >= range.start.getTime() && pMs < range.end.getTime()) {
            if (d.type === "PAYABLE") debtPaymentsSum += p.amount;
            else receivableCollected += p.amount;
          }
        }
        const status = debtDisplayStatus(
          {
            amount: amt,
            paidAmount: paidAmt,
            status: String(d.status),
            dueDate: optDateFromDb(d.dueDate, "dueDate"),
            cancelledAt: optDateFromDb(d.cancelledAt, "cancelledAt"),
          },
          refNow,
        );
        if (status === "PAID" || status === "CANCELLED") continue;
        const rem = debtRemaining(amt, paidAmt);
        if (d.type === "PAYABLE") payables += rem;
        else receivables += rem;
      }

      return {
        range,
        income: toSafeNumber(income),
        expense: toSafeNumber(expense),
        savings: toSafeNumber(income - expense),
        cashFlow: toSafeNumber(cashFlow),
        thirdPartyExpenses: toSafeNumber(thirdPartyExpenses),
        categories,
        thirdPartyList,
        series,
        history,
        receivables: toSafeNumber(receivables),
        payables: toSafeNumber(payables),
        outstandingLiabilities: toSafeNumber(payables + creditLiabilities),
        debtCreated: toSafeNumber(debtCreated),
        debtPayments: toSafeNumber(debtPaymentsSum),
        receivableCreated: toSafeNumber(receivableCreated),
        receivableCollected: toSafeNumber(receivableCollected),
        walletBalances: walletData.wallets,
      };
    },

    async getFinancialActivity(opts: { action?: string; limit?: number } = {}): Promise<LocalActivityRow[]> {
      // Derive an offline chronological activity feed from local financial records
      // (transactions, wallet transfers, debts, reconciliations) since audit_log is server-only.
      const limit = Math.min(Math.max(opts.limit ?? 100, 1), 300);
      const [txs, transfers, debts, recs] = await Promise.all([
        driver.query<SqlRow>(
          `SELECT "id", "title", "amount", "type", "kind", "deletedAt", "verifiedAt", "createdAt", "updatedAt"
           FROM "transaction" WHERE "userId" = ? ORDER BY "updatedAt" DESC LIMIT 100`,
          [userId],
        ),
        driver.query<SqlRow>(
          `SELECT "id", "amount", "cancelledAt", "createdAt" FROM "wallet_transfer"
           WHERE "userId" = ? ORDER BY "createdAt" DESC LIMIT 50`,
          [userId],
        ),
        driver.query<SqlRow>(
          `SELECT "id", "title", "amount", "type", "status", "cancelledAt", "createdAt", "updatedAt"
           FROM "debt" WHERE "userId" = ? ORDER BY "updatedAt" DESC LIMIT 50`,
          [userId],
        ),
        driver.query<SqlRow>(
          `SELECT "id", "documentNumber", "difference", "adjustedAmount", "status", "createdAt", "updatedAt"
           FROM "wallet_reconciliation" WHERE "userId" = ? ORDER BY "updatedAt" DESC LIMIT 50`,
          [userId],
        ),
      ]);

      const feed: LocalActivityRow[] = [];
      for (const t of txs) {
        const action = t.deletedAt !== null ? "transaction.deleted" : t.verifiedAt !== null ? "transaction.verified" : "transaction.created";
        feed.push({
          id: `tx-${t.id}`,
          action,
          targetType: "transaction",
          targetId: String(t.id),
          actorEmail: null,
          before: null,
          after: { title: t.title, amount: String(t.amount), type: t.type, kind: t.kind },
          note: null,
          createdAt: requireDateFromDb(t.updatedAt ?? t.createdAt, "updatedAt").toISOString(),
        });
      }
      for (const tr of transfers) {
        feed.push({
          id: `tr-${tr.id}`,
          action: "wallet.transfer.created",
          targetType: "wallet_transfer",
          targetId: String(tr.id),
          actorEmail: null,
          before: null,
          after: { amount: String(tr.amount) },
          note: null,
          createdAt: requireDateFromDb(tr.createdAt, "createdAt").toISOString(),
        });
      }
      for (const d of debts) {
        feed.push({
          id: `debt-${d.id}`,
          action: d.cancelledAt !== null ? "debt.cancelled" : "debt.created",
          targetType: "debt",
          targetId: String(d.id),
          actorEmail: null,
          before: null,
          after: { title: d.title, amount: String(d.amount), status: d.status },
          note: null,
          createdAt: requireDateFromDb(d.updatedAt ?? d.createdAt, "updatedAt").toISOString(),
        });
      }
      for (const r of recs) {
        const action =
          r.status === "ADJUSTED" || r.status === "PARTIALLY_ADJUSTED"
            ? "reconciliation.adjusted"
            : r.status === "VERIFIED"
              ? "reconciliation.verified"
              : r.status === "DISMISSED"
                ? "reconciliation.dismissed"
                : "reconciliation.created";
        feed.push({
          id: `rec-${r.id}`,
          action,
          targetType: "reconciliation",
          targetId: String(r.id),
          actorEmail: null,
          before: null,
          after: { documentNumber: r.documentNumber, difference: String(r.difference), status: r.status },
          note: null,
          createdAt: requireDateFromDb(r.updatedAt ?? r.createdAt, "updatedAt").toISOString(),
        });
      }

      const filtered = opts.action ? feed.filter((row) => row.action.startsWith(opts.action!)) : feed;
      filtered.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      return filtered.slice(0, limit);
    },
  };
}

export type LocalDashboardReportsStore = ReturnType<typeof createLocalDashboardReportsStore>;
