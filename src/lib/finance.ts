import { categoryMeta } from "./constants";
import { jalaliMonthName } from "./format";
import {
  currentJalaliMonth,
  endOfJalaliMonth,
  shiftJalaliMonth,
  startOfJalaliMonth,
  toJalali,
} from "./jalali";

export type TxType = "INCOME" | "EXPENSE";

export interface TxLike {
  amount: number;
  type: TxType;
  date: Date;
  category: string;
}

export interface MonthSlot {
  year: number;
  month: number;
  key: string;
  label: string;
  startsAt: Date;
  endsAt: Date;
}

export interface MonthSeriesPoint {
  key: string;
  label: string;
  income: number;
  expense: number;
  net: number;
}

export interface CategorySlice {
  key: string;
  label: string;
  color: string;
  amount: number;
  percent: number;
}

/** Oldest → newest list of Jalali months ending with the current one. */
export function lastJalaliMonths(count: number, now = new Date()): MonthSlot[] {
  const current = currentJalaliMonth(now);
  const slots: MonthSlot[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const shifted = shiftJalaliMonth(current.year, current.month, -i);
    slots.push({
      year: shifted.year,
      month: shifted.month,
      key: `${shifted.year}-${String(shifted.month).padStart(2, "0")}`,
      label: jalaliMonthName(shifted.month),
      startsAt: startOfJalaliMonth(shifted.year, shifted.month),
      endsAt: endOfJalaliMonth(shifted.year, shifted.month),
    });
  }
  return slots;
}

export function currentMonthSlot(now = new Date()): MonthSlot {
  const current = currentJalaliMonth(now);
  return {
    year: current.year,
    month: current.month,
    key: `${current.year}-${String(current.month).padStart(2, "0")}`,
    label: jalaliMonthName(current.month),
    startsAt: startOfJalaliMonth(current.year, current.month),
    endsAt: endOfJalaliMonth(current.year, current.month),
  };
}

export function monthSlotOf(date: Date): MonthSlot {
  const j = toJalali(date);
  return {
    year: j.year,
    month: j.month,
    key: `${j.year}-${String(j.month).padStart(2, "0")}`,
    label: jalaliMonthName(j.month),
    startsAt: startOfJalaliMonth(j.year, j.month),
    endsAt: endOfJalaliMonth(j.year, j.month),
  };
}

export function buildMonthSeries(
  transactions: TxLike[],
  slots: MonthSlot[],
): MonthSeriesPoint[] {
  const buckets = new Map<string, MonthSeriesPoint>();
  for (const slot of slots) {
    buckets.set(slot.key, {
      key: slot.key,
      label: slot.label,
      income: 0,
      expense: 0,
      net: 0,
    });
  }

  for (const tx of transactions) {
    const key = monthSlotOf(tx.date).key;
    const bucket = buckets.get(key);
    if (!bucket) continue;
    if (tx.type === "INCOME") bucket.income += tx.amount;
    else bucket.expense += tx.amount;
    bucket.net = bucket.income - bucket.expense;
  }

  return slots.map(
    (slot) =>
      buckets.get(slot.key) ?? {
        key: slot.key,
        label: slot.label,
        income: 0,
        expense: 0,
        net: 0,
      },
  );
}

export function sumByType(transactions: TxLike[]): { income: number; expense: number } {
  let income = 0;
  let expense = 0;
  for (const tx of transactions) {
    if (tx.type === "INCOME") income += tx.amount;
    else expense += tx.amount;
  }
  return { income, expense };
}

export function expenseBreakdown(transactions: TxLike[]): CategorySlice[] {
  const totals = new Map<string, number>();
  let all = 0;
  for (const tx of transactions) {
    if (tx.type !== "EXPENSE") continue;
    totals.set(tx.category, (totals.get(tx.category) ?? 0) + tx.amount);
    all += tx.amount;
  }

  return [...totals.entries()]
    .map(([key, amount]) => {
      const meta = categoryMeta(key);
      return {
        key,
        label: meta.label,
        color: meta.color,
        amount,
        percent: all > 0 ? (amount / all) * 100 : 0,
      };
    })
    .sort((a, b) => b.amount - a.amount);
}

/** Percentage change; null when there is no comparable previous value. */
export function percentChange(current: number, previous: number): number | null {
  if (!Number.isFinite(previous) || previous <= 0) return null;
  return ((current - previous) / previous) * 100;
}

export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

/** Safe division for progress bars. */
export function ratio(part: number, whole: number): number {
  if (!Number.isFinite(whole) || whole <= 0) return 0;
  return (part / whole) * 100;
}

/** Running balance at the end of each month, given a starting balance. */
export function cumulativeSeries(
  series: MonthSeriesPoint[],
  startingBalance: number,
): number[] {
  let running = startingBalance;
  return series.map((point) => {
    running += point.net;
    return running;
  });
}

export function savingsRate(income: number, expense: number): number | null {
  if (income <= 0) return null;
  return ((income - expense) / income) * 100;
}
