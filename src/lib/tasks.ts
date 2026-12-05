import { prisma } from "./db";
import {
  isTaskDone,
  jalaliDayKey,
  jalaliMonthKey,
  normalizeToday,
  taskBucket,
  taskDaysUntil,
  taskDoneToday,
  taskHistory,
  taskProgress,
  taskStreak,
  type TaskBucket,
  type TaskKind,
  type TaskPriority,
  type TaskRecurrence,
  type TaskStatus,
} from "./task-defs";

/**
 * Read model for the Tasks module. Mutations live in `task-actions.ts`.
 */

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

const BUCKET_ORDER: Record<TaskBucket, number> = {
  overdue: 0,
  today: 1,
  upcoming: 2,
  later: 3,
  done: 4,
};

const PRIORITY_ORDER: Record<TaskPriority, number> = {
  URGENT: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
};

export async function getTaskBoard(
  userId: string,
  now = new Date(),
): Promise<TaskBoardData> {
  const rows = await prisma.task.findMany({
    where: { userId, archivedAt: null },
    include: {
      completions: { orderBy: { dateKey: "desc" }, take: 500 },
    },
  });

  const tasks: TaskDto[] = rows.map((row) => {
    const schedule = {
      kind: (row.kind ?? "TASK") as TaskKind,
      recurrence: (row.recurrence ?? "NONE") as TaskRecurrence,
      dueDate: row.dueDate,
      status: (row.status ?? "OPEN") as TaskStatus,
      targetCount: row.targetCount,
      completedAt: row.completedAt,
    };
    const completions = row.completions.map((c) => ({ dateKey: c.dateKey }));
    const lastCompletedAt =
      row.lastCompletedAt ?? row.completions[0]?.completedAt ?? null;
    return {
      id: row.id,
      title: row.title,
      description: row.description,
      kind: (row.kind ?? "TASK") as TaskKind,
      status: (row.status ?? "OPEN") as TaskStatus,
      priority: (row.priority ?? "MEDIUM") as TaskPriority,
      recurrence: (row.recurrence ?? "NONE") as TaskRecurrence,
      dueDate: row.dueDate ? row.dueDate.toISOString() : null,
      dueTime: row.dueTime,
      reminderDays: row.reminderDays,
      targetCount: row.targetCount,
      tags: row.tags ?? [],
      color: row.color,
      createdAt: row.createdAt.toISOString(),
      lastCompletedAt: lastCompletedAt ? lastCompletedAt.toISOString() : null,
      completionCount: row.completions.length,
      bucket: taskBucket(schedule, completions, now),
      done: isTaskDone(schedule, completions, now),
      doneToday: taskDoneToday(schedule, completions, now),
      progress: taskProgress(schedule, completions, now),
      streak:
        row.recurrence === "DAILY"
          ? taskStreak(
              completions.map((c) => c.dateKey),
              now,
            )
          : null,
      daysUntil: taskDaysUntil(row.dueDate, now),
    };
  });

  tasks.sort((a, b) => {
    if (BUCKET_ORDER[a.bucket] !== BUCKET_ORDER[b.bucket]) {
      return BUCKET_ORDER[a.bucket] - BUCKET_ORDER[b.bucket];
    }
    if (PRIORITY_ORDER[a.priority] !== PRIORITY_ORDER[b.priority]) {
      return PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
    }
    const aTime = a.dueDate ? new Date(a.dueDate).getTime() : Number.MAX_SAFE_INTEGER;
    const bTime = b.dueDate ? new Date(b.dueDate).getTime() : Number.MAX_SAFE_INTEGER;
    return aTime - bTime;
  });

  const allCompletions = rows.flatMap((row) =>
    row.completions.map((completion) => ({ dateKey: completion.dateKey })),
  );

  const goals = tasks.filter((task) => task.kind === "GOAL");
  const monthKey = jalaliMonthKey(normalizeToday(now));

  return {
    tasks,
    stats: {
      total: tasks.length,
      open: tasks.filter((task) => !task.done).length,
      today: tasks.filter(
        (task) => !task.done && (task.bucket === "today" || task.bucket === "overdue"),
      ).length,
      overdue: tasks.filter((task) => task.bucket === "overdue").length,
      doneToday: tasks.filter((task) => task.doneToday).length,
      goals: goals.length,
      goalsDone: goals.filter((task) => task.progress && task.progress.percent >= 100)
        .length,
      streak: taskStreak(
        allCompletions.map((completion) => completion.dateKey),
        now,
      ),
    },
    history: taskHistory(allCompletions, now),
    todayKey: jalaliDayKey(normalizeToday(now)),
    todayISO: normalizeToday(now).toISOString(),
    monthLabel: monthKey,
  };
}
