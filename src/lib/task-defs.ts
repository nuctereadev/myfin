import { toJalali } from "./jalali";

/**
 * Pure definitions for the Tasks module ("تسک‌ها و یادآورها").
 *
 * No Prisma import here: the client board and unit tests use these helpers
 * directly. Every date calculation is based on a 12:00 UTC instant so the
 * Jalali calendar day stays stable on both server and browser.
 */

export type TaskKind = "TASK" | "GOAL";
export type TaskStatus = "OPEN" | "DONE";
export type TaskPriority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";
export type TaskRecurrence = "NONE" | "DAILY" | "WEEKLY" | "MONTHLY";

export type TaskBucket = "overdue" | "today" | "upcoming" | "later" | "done";
export type TaskView = "today" | "upcoming" | "overdue" | "goals" | "done" | "all";

export const TASK_VIEWS: { key: TaskView; label: string }[] = [
  { key: "today", label: "امروز" },
  { key: "upcoming", label: "پیش رو" },
  { key: "overdue", label: "عقب‌افتاده" },
  { key: "goals", label: "اهداف ماه" },
  { key: "done", label: "انجام‌شده" },
  { key: "all", label: "همه" },
];

export const TASK_KINDS: TaskKind[] = ["TASK", "GOAL"];
export const TASK_RECURRENCES: TaskRecurrence[] = ["NONE", "DAILY", "WEEKLY", "MONTHLY"];
export const TASK_PRIORITIES: TaskPriority[] = ["URGENT", "HIGH", "MEDIUM", "LOW"];

export const TASK_KIND_LABELS: Record<TaskKind, string> = {
  TASK: "کار",
  GOAL: "هدف ماه",
};

export const TASK_RECURRENCE_LABELS: Record<TaskRecurrence, string> = {
  NONE: "یک‌بار",
  DAILY: "هر روز",
  WEEKLY: "هر هفته",
  MONTHLY: "هر ماه",
};

export const TASK_PRIORITY_META: Record<
  TaskPriority,
  { label: string; color: string; tone: "r" | "n" | "b" | "" }
> = {
  URGENT: { label: "فوری", color: "#f05270", tone: "r" },
  HIGH: { label: "زیاد", color: "#f59e0b", tone: "n" },
  MEDIUM: { label: "متوسط", color: "#2563eb", tone: "b" },
  LOW: { label: "کم", color: "#78839b", tone: "" },
};

export const TASK_COLORS = [
  "#2563eb",
  "#6d5ef0",
  "#10b981",
  "#f59e0b",
  "#f05270",
  "#14b8a6",
] as const;

export interface TaskSchedule {
  kind: TaskKind;
  recurrence: TaskRecurrence;
  dueDate: Date | string | null;
  status: TaskStatus;
  targetCount: number | null;
  completedAt?: Date | string | null;
}

export interface TaskCompletionLike {
  dateKey: string;
}

const pad2 = (value: number) => String(value).padStart(2, "0");

/** 12:00 UTC of the local calendar day, matching the rest of the app. */
export function normalizeToday(now = new Date()): Date {
  return new Date(
    Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0),
  );
}

export function toDate(value: Date | string): Date {
  return typeof value === "string" ? new Date(value) : value;
}

export function jalaliDayKey(date: Date | string): string {
  const j = toJalali(toDate(date));
  return `${j.year}-${pad2(j.month)}-${pad2(j.day)}`;
}

export function jalaliMonthKey(date: Date | string): string {
  const j = toJalali(toDate(date));
  return `${j.year}-${pad2(j.month)}`;
}

/** Iranian week starts on Saturday (getUTCDay: Sat = 6). */
export function jalaliWeekKey(date: Date | string): string {
  const d = toDate(date);
  const daysBack = (d.getUTCDay() + 1) % 7;
  const start = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - daysBack, 12),
  );
  return jalaliDayKey(start);
}

/**
 * The key of the occurrence happening today. Recurring tasks store this key in
 * `TaskCompletion`, so “done” resets itself when the day/week/month changes.
 */
export function taskOccurrenceKey(
  task: Pick<TaskSchedule, "recurrence">,
  now = new Date(),
): string {
  const today = normalizeToday(now);
  if (task.recurrence === "MONTHLY") return jalaliMonthKey(today);
  if (task.recurrence === "WEEKLY") return jalaliWeekKey(today);
  return jalaliDayKey(today);
}

export function isRecurring(task: Pick<TaskSchedule, "recurrence">): boolean {
  return task.recurrence !== "NONE";
}

/** Number of days from today to `dueDate` (negative means overdue). */
export function taskDaysUntil(
  dueDate: Date | string | null,
  now = new Date(),
): number | null {
  if (!dueDate) return null;
  const due = toDate(dueDate);
  const today = normalizeToday(now);
  const a = Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate());
  const b = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  return Math.round((a - b) / 86_400_000);
}

/** Check-ins of the current month for goals (and monthly tasks). */
export function currentMonthCompletions(
  completions: TaskCompletionLike[],
  now = new Date(),
): number {
  const prefix = jalaliMonthKey(normalizeToday(now));
  return completions.filter((row) => row.dateKey.startsWith(prefix)).length;
}

export function taskProgress(
  task: Pick<TaskSchedule, "kind" | "targetCount">,
  completions: TaskCompletionLike[],
  now = new Date(),
): { done: number; target: number; percent: number } | null {
  if (task.kind !== "GOAL" || !task.targetCount || task.targetCount < 1) return null;
  const done = currentMonthCompletions(completions, now);
  return {
    done,
    target: task.targetCount,
    percent: Math.min(100, Math.round((done / task.targetCount) * 100)),
  };
}

export function isTaskDone(
  task: TaskSchedule,
  completions: TaskCompletionLike[],
  now = new Date(),
): boolean {
  const progress = taskProgress(task, completions, now);
  if (progress) return progress.done >= progress.target;
  if (task.kind === "GOAL") return task.status === "DONE";
  if (task.recurrence !== "NONE") {
    const key = taskOccurrenceKey(task, now);
    return completions.some((row) => row.dateKey === key);
  }
  return task.status === "DONE";
}

/** Whether something was completed during today's calendar day. */
export function taskDoneToday(
  task: TaskSchedule,
  completions: TaskCompletionLike[],
  now = new Date(),
): boolean {
  const todayKey = jalaliDayKey(normalizeToday(now));
  if (completions.some((row) => row.dateKey === todayKey)) return true;
  if (task.status === "DONE" && task.completedAt) {
    return jalaliDayKey(toDate(task.completedAt)) === todayKey;
  }
  return false;
}

export function taskBucket(
  task: TaskSchedule,
  completions: TaskCompletionLike[],
  now = new Date(),
): TaskBucket {
  if (isTaskDone(task, completions, now)) return "done";
  // A daily habit is always “today”, regardless of its start date.
  if (task.recurrence === "DAILY") return "today";

  const days = taskDaysUntil(task.dueDate, now);
  if (days === null) return isRecurring(task) ? "today" : "later";
  // Weekly/monthly rows repeat; a past start date is not an overdue failure.
  if (isRecurring(task)) return days <= 0 ? "today" : days <= 7 ? "upcoming" : "later";
  if (days < 0) return "overdue";
  if (days === 0) return "today";
  if (days <= 7) return "upcoming";
  return "later";
}

export function matchesTaskView(
  view: TaskView,
  task: {
    kind: TaskKind;
    bucket: TaskBucket;
    recurrence: TaskRecurrence;
  },
): boolean {
  if (view === "all") return true;
  if (view === "goals") return task.kind === "GOAL";
  if (view === "done") return task.bucket === "done";
  if (view === "overdue") return task.bucket === "overdue";
  if (view === "upcoming") return task.bucket === "upcoming" || task.bucket === "later";
  // "today" also keeps overdue work in front of the user.
  return task.bucket === "today" || task.bucket === "overdue";
}

/**
 * Consecutive days with at least one completion, counting back from today.
 * A gap-free run that starts yesterday still counts (today is not lost yet).
 */
export function taskStreak(dateKeys: string[], now = new Date()): number {
  const days = new Set(dateKeys.filter((key) => /^\d{4}-\d{2}-\d{2}$/.test(key)));
  if (days.size === 0) return 0;

  const today = normalizeToday(now);
  let cursor = today;
  if (!days.has(jalaliDayKey(today))) {
    cursor = new Date(today.getTime() - 86_400_000);
    if (!days.has(jalaliDayKey(cursor))) return 0;
  }

  let streak = 0;
  while (days.has(jalaliDayKey(cursor))) {
    streak += 1;
    cursor = new Date(cursor.getTime() - 86_400_000);
  }
  return streak;
}

/** The last `count` Jalali days, oldest first, for the activity strip. */
export function taskHistory(
  completions: TaskCompletionLike[],
  now = new Date(),
  count = 14,
): { key: string; label: number; count: number; isToday: boolean }[] {
  const today = normalizeToday(now);
  const todayKey = jalaliDayKey(today);
  const buckets = new Map<string, number>();
  for (const row of completions) {
    buckets.set(row.dateKey, (buckets.get(row.dateKey) ?? 0) + 1);
  }

  return Array.from({ length: count }, (_, index) => {
    const date = new Date(today.getTime() - (count - 1 - index) * 86_400_000);
    const key = jalaliDayKey(date);
    return {
      key,
      label: toJalali(date).day,
      count: buckets.get(key) ?? 0,
      isToday: key === todayKey,
    };
  });
}
