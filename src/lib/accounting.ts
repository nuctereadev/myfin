import {
  endOfJalaliMonth,
  startOfJalaliMonth,
  toJalali,
} from "./jalali";
import { fa, formatJalali, jalaliMonthName } from "./format";

/**
 * Envelope accounting rules used across the app.
 *
 * - `balance` is the sum of real cash movements (income - expenses).
 * - Allocating cash to a budget or goal does NOT create an expense; it only
 *   reserves part of the balance, so `available` shrinks.
 * - Spending from an envelope creates an expense, which reduces both `balance`
 *   and the envelope's remaining (`allocated - spent`); `available` stays the
 *   same because the reserved cash was already excluded.
 */

export type BudgetPeriodType = "WEEKLY" | "MONTHLY" | "YEARLY";

export interface PeriodBounds {
  start: Date;
  end: Date;
  key: string;
  label: string;
}

const DAY_MS = 86_400_000;

function atNoon(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 12, 0, 0, 0),
  );
}

export function periodBounds(period: BudgetPeriodType, ref = new Date()): PeriodBounds {
  const today = atNoon(ref);
  const j = toJalali(today);

  if (period === "MONTHLY") {
    return {
      start: startOfJalaliMonth(j.year, j.month),
      end: endOfJalaliMonth(j.year, j.month),
      key: `${j.year}-${String(j.month).padStart(2, "0")}`,
      label: `${jalaliMonthName(j.month)} ${fa(j.year)}`,
    };
  }

  if (period === "YEARLY") {
    return {
      start: startOfJalaliMonth(j.year, 1),
      end: endOfJalaliMonth(j.year, 12),
      key: `y-${j.year}`,
      label: `سال ${fa(j.year)}`,
    };
  }

  const offset = (today.getUTCDay() + 1) % 7;
  const start = new Date(today.getTime() - offset * DAY_MS);
  const end = new Date(start.getTime() + 7 * DAY_MS);
  return {
    start,
    end,
    key: `w-${start.toISOString().slice(0, 10)}`,
    label: `${formatJalali(start)} تا ${formatJalali(new Date(end.getTime() - DAY_MS))}`,
  };
}

export function journalVoucher(): number {
  return 0;
}

export function budgetRemaining(allocated: number, spent: number): number {
  return allocated - spent;
}

export function budgetUsagePercent(allocated: number, spent: number): number {
  if (allocated <= 0) return spent > 0 ? 100 : 0;
  return (spent / allocated) * 100;
}

export type BudgetHealth = "ok" | "warning" | "over";

export function budgetHealth(allocated: number, spent: number): BudgetHealth {
  if (spent > allocated) return "over";
  if (allocated > 0 && spent / allocated >= 0.8) return "warning";
  return "ok";
}

/** Money already reserved in envelopes that still has cash behind it. */
export function committedBudgetCash(
  budgets: { allocated: number; spent: number; archived?: boolean }[],
): number {
  return budgets.reduce((total, budget) => {
    if (budget.archived) return total;
    return total + Math.max(0, budgetRemaining(budget.allocated, budget.spent));
  }, 0);
}

/** Cash reserved in goals (goal savings are internal transfers, not expenses). */
export function committedGoalCash(goals: { savedAmount: number; status?: string }[]): number {
  return goals.reduce((total, goal) => {
    if (goal.status === "ARCHIVED") return total;
    return total + Math.max(0, goal.savedAmount);
  }, 0);
}

export function availableBalance(
  balance: number,
  budgets: { allocated: number; spent: number; archived?: boolean }[],
  goals: { savedAmount: number; status?: string }[],
): number {
  return balance - committedBudgetCash(budgets) - committedGoalCash(goals);
}

export function paymentRemaining(amount: number, paidAmount: number): number {
  return Math.max(0, amount - paidAmount);
}

export function canAllocate(available: number, delta: number): boolean {
  if (delta <= 0) return true;
  return delta <= available;
}

export function canWithdraw(remaining: number, amount: number): boolean {
  return amount > 0 && amount <= remaining;
}

export function percentOf(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.max(0, Math.min(100, (part / whole) * 100));
}
