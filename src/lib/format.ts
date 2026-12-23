import { toJalali, type JalaliDate } from "./jalali";

export const TEHRAN_TIME_ZONE = "Asia/Tehran";

const tehranFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: TEHRAN_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export interface TehranParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

/** Calendar/clock parts of an instant in Tehran time. */
export function tehranParts(date: Date = new Date()): TehranParts {
  const parts: Record<string, string> = {};
  for (const part of tehranFormatter.formatToParts(date)) {
    if (part.type !== "literal") parts[part.type] = part.value;
  }
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  };
}

/** 12:00 UTC of the current calendar day in Tehran (the app's date-only convention). */
export function tehranCalendarDate(date: Date = new Date()): Date {
  const p = tehranParts(date);
  return new Date(Date.UTC(p.year, p.month - 1, p.day, 12, 0, 0, 0));
}

const FA_DIGITS = ["۰", "۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹"];

export function toFaDigits(value: string | number): string {
  return String(value).replace(/[0-9]/g, (d) => FA_DIGITS[Number(d)] ?? d);
}

/** Format a number with Persian digits and the Persian thousands separator. */
export function fa(value: number, maxFractions = 0): string {
  const safe = Number.isFinite(value) ? value : 0;
  const formatted = safe.toLocaleString("en-US", {
    maximumFractionDigits: maxFractions,
    minimumFractionDigits: 0,
  });
  return toFaDigits(formatted).replace(/,/g, "٬").replace(/\./g, "٫");
}

export function faPercent(value: number, maxFractions = 1): string {
  return `${fa(value, maxFractions)}٪`;
}

/** Compact "millions" representation used in tight card layouts. */
export function faMillions(value: number): string {
  return `${fa(value / 1_000_000, 1)}M`;
}

export const JALALI_MONTHS = [
  "فروردین",
  "اردیبهشت",
  "خرداد",
  "تیر",
  "مرداد",
  "شهریور",
  "مهر",
  "آبان",
  "آذر",
  "دی",
  "بهمن",
  "اسفند",
];

export function jalaliMonthName(month: number): string {
  return JALALI_MONTHS[month - 1] ?? "";
}

const WEEKDAYS = ["یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه", "شنبه"];

export function formatJalali(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const j = toJalali(tehranCalendarDate(d));
  return `${toFaDigits(j.year)}/${toFaDigits(String(j.month).padStart(2, "0"))}/${toFaDigits(
    String(j.day).padStart(2, "0"),
  )}`;
}

/** Tehran wall-clock time as HH:mm with Persian digits (e.g. ۱۴:۳۵). */
export function formatClock(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "—";
  const p = tehranParts(d);
  return `${toFaDigits(String(p.hour).padStart(2, "0"))}:${toFaDigits(
    String(p.minute).padStart(2, "0"),
  )}`;
}

export function formatJalaliLong(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const j = toJalali(tehranCalendarDate(d));
  return `${toFaDigits(j.day)} ${jalaliMonthName(j.month)} ${toFaDigits(j.year)}`;
}

export function weekdayName(date: Date): string {
  return WEEKDAYS[tehranCalendarDate(date).getUTCDay()] ?? "";
}

export function monthKey(j: Pick<JalaliDate, "year" | "month">): string {
  return `${j.year}-${String(j.month).padStart(2, "0")}`;
}

/** yyyy-mm-dd in UTC, suitable for <input type="date"> */
export function toISODateInput(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function parseDateInput(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split("-").map(Number);
  if (!y || !m || !d) return null;
  const date = new Date(Date.UTC(y, m - 1, d, 12, 0, 0, 0));
  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  ) {
    return null;
  }
  return date;
}

export function todayInput(now = new Date()): string {
  return toISODateInput(tehranCalendarDate(now));
}

/** Days from today in Tehran (day precision). Negative means overdue. */
export function daysUntil(target: Date, now = new Date()): number {
  const a = tehranCalendarDate(target).getTime();
  const b = tehranCalendarDate(now).getTime();
  return Math.round((a - b) / 86_400_000);
}

export function relativeDueLabel(target: Date, now = new Date()): string {
  const days = daysUntil(target, now);
  if (days === 0) return "امروز";
  if (days === 1) return "فردا";
  if (days === -1) return "دیروز";
  if (days > 0) return `${fa(days)} روز دیگر`;
  return `${fa(Math.abs(days))} روز پیش`;
}
