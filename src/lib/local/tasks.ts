import {
  isTaskDone,
  jalaliDayKey,
  jalaliMonthKey,
  normalizeToday,
  taskBucket,
  taskDaysUntil,
  taskDoneToday,
  taskHistory,
  taskOccurrenceKey,
  taskProgress,
  taskStreak,
  type TaskBucket,
  type TaskKind,
  type TaskPriority,
  type TaskRecurrence,
  type TaskStatus,
} from "@/lib/task-defs";
import type { Entitlements } from "@/lib/plan-defs";
import {
  fieldErrorsOf,
  taskSchema,
  taskUpdateSchema,
  type ActionResult,
} from "@/lib/validations";
import { dateToDb, optDateFromDb, requireDateFromDb } from "./codec";
import { createLocalSettingsStore } from "./settings";
import { LOCAL_USER_ID } from "./tables";
import type { SqlDriver, SqlRow } from "./types";

export interface LocalTaskDto {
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

export interface LocalTaskBoardData {
  tasks: LocalTaskDto[];
  stats: {
    open: number;
    today: number;
    overdue: number;
    doneToday: number;
    goals: number;
    goalsDone: number;
    streak: number;
    total: number;
  };
  history: { key: string; label: number; count: number; isToday: boolean }[];
  todayKey: string;
  todayISO: string;
  monthLabel: string;
}

interface TaskRowDb extends SqlRow {
  id: string;
  title: string;
  description: string | null;
  kind: string;
  status: string;
  priority: string;
  recurrence: string;
  dueDate: number | null;
  dueTime: string | null;
  reminderDays: number;
  targetCount: number | null;
  color: string | null;
  tags: string;
  completedAt: number | null;
  lastCompletedAt: number | null;
  archivedAt: number | null;
  createdAt: number;
}

interface CompletionRowDb extends SqlRow {
  id: string;
  taskId: string;
  dateKey: string;
  completedAt: number;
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

function parseTags(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export interface LocalTasksStoreOptions {
  driver: SqlDriver;
  userId?: string;
  now?: () => Date;
  getEntitlements?: () => Promise<Entitlements> | Entitlements;
  onChange?: (scope: string) => void;
}

function disabled<T = unknown>(): ActionResult<T> {
  return { ok: false, error: "ماژول تسک‌ها غیرفعال است. ابتدا آن را فعال کنید." };
}

export function createLocalTasksStore(options: LocalTasksStoreOptions) {
  const { driver } = options;
  const userId = options.userId ?? LOCAL_USER_ID;
  const now = options.now ?? (() => new Date());
  const settingsStore = createLocalSettingsStore(options);
  const notify = (scope: string) => options.onChange?.(scope);

  async function tasksEnabled(): Promise<boolean> {
    const rows = await driver.query<{ enabled: number }>(
      `SELECT "enabled" FROM "user_feature" WHERE "userId" = ? AND "key" = 'tasks' LIMIT 1`,
      [userId],
    );
    return rows[0]?.enabled === 1;
  }

  return {
    async list(): Promise<LocalTaskBoardData> {
      const refNow = now();
      const [rows, completions] = await Promise.all([
        driver.query<TaskRowDb>(
          `SELECT * FROM "task" WHERE "userId" = ? AND "archivedAt" IS NULL`,
          [userId],
        ),
        driver.query<CompletionRowDb>(
          `SELECT "id", "taskId", "dateKey", "completedAt" FROM "task_completion"
           WHERE "userId" = ? ORDER BY "dateKey" DESC`,
          [userId],
        ),
      ]);

      const byTask = new Map<string, CompletionRowDb[]>();
      for (const c of completions) {
        const list = byTask.get(c.taskId) ?? [];
        list.push(c);
        byTask.set(c.taskId, list);
      }

      const tasks: LocalTaskDto[] = rows.map((row) => {
        const taskCompletions = (byTask.get(row.id) ?? []).slice(0, 500);
        const dueDate = optDateFromDb(row.dueDate, "dueDate");
        const completedAt = optDateFromDb(row.completedAt, "completedAt");
        const schedule = {
          kind: (row.kind ?? "TASK") as TaskKind,
          recurrence: (row.recurrence ?? "NONE") as TaskRecurrence,
          dueDate,
          status: (row.status ?? "OPEN") as TaskStatus,
          targetCount: row.targetCount,
          completedAt,
        };
        const compKeys = taskCompletions.map((c) => ({ dateKey: c.dateKey }));
        const lastCompletedMs = row.lastCompletedAt ?? taskCompletions[0]?.completedAt ?? null;
        return {
          id: row.id,
          title: row.title,
          description: row.description,
          kind: (row.kind ?? "TASK") as TaskKind,
          status: (row.status ?? "OPEN") as TaskStatus,
          priority: (row.priority ?? "MEDIUM") as TaskPriority,
          recurrence: (row.recurrence ?? "NONE") as TaskRecurrence,
          dueDate: dueDate ? dueDate.toISOString() : null,
          dueTime: row.dueTime,
          reminderDays: row.reminderDays,
          targetCount: row.targetCount,
          tags: parseTags(row.tags),
          color: row.color,
          createdAt: requireDateFromDb(row.createdAt, "createdAt").toISOString(),
          lastCompletedAt:
            lastCompletedMs !== null ? requireDateFromDb(lastCompletedMs, "lastCompletedAt").toISOString() : null,
          completionCount: taskCompletions.length,
          bucket: taskBucket(schedule, compKeys, refNow),
          done: isTaskDone(schedule, compKeys, refNow),
          doneToday: taskDoneToday(schedule, compKeys, refNow),
          progress: taskProgress(schedule, compKeys, refNow),
          streak:
            row.recurrence === "DAILY"
              ? taskStreak(
                  compKeys.map((c) => c.dateKey),
                  refNow,
                )
              : null,
          daysUntil: taskDaysUntil(dueDate, refNow),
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

      const allComp = completions.map((c) => ({ dateKey: c.dateKey }));
      const goals = tasks.filter((t) => t.kind === "GOAL");
      return {
        tasks,
        stats: {
          total: tasks.length,
          open: tasks.filter((t) => !t.done).length,
          today: tasks.filter((t) => !t.done && (t.bucket === "today" || t.bucket === "overdue")).length,
          overdue: tasks.filter((t) => t.bucket === "overdue").length,
          doneToday: tasks.filter((t) => t.doneToday).length,
          goals: goals.length,
          goalsDone: goals.filter((t) => t.progress && t.progress.percent >= 100).length,
          streak: taskStreak(
            allComp.map((c) => c.dateKey),
            refNow,
          ),
        },
        history: taskHistory(allComp, refNow),
        todayKey: jalaliDayKey(normalizeToday(refNow)),
        todayISO: normalizeToday(refNow).toISOString(),
        monthLabel: jalaliMonthKey(normalizeToday(refNow)),
      };
    },

    async setFeature(enabled: boolean): Promise<ActionResult> {
      const res = await settingsStore.setFeatureEnabled("tasks", Boolean(enabled));
      if (!res.ok) return { ok: false, error: res.error };
      notify("tasks");
      return { ok: true };
    },

    async create(input: unknown): Promise<ActionResult<{ id: string }>> {
      if (!(await tasksEnabled())) return disabled();
      const parsed = taskSchema.safeParse(input);
      if (!parsed.success) {
        return {
          ok: false,
          error: "اطلاعات وارد شده معتبر نیست",
          fieldErrors: fieldErrorsOf(parsed.error),
        };
      }
      const data = parsed.data;
      const id = crypto.randomUUID();
      const nowMs = now().getTime();
      const dueMs = data.dueDate ? dateToDb(new Date(`${data.dueDate}T12:00:00.000Z`)) : null;
      await driver.execute(
        `INSERT INTO "task" (
           "id", "userId", "title", "description", "kind", "status", "priority",
           "recurrence", "dueDate", "dueTime", "reminderDays", "targetCount",
           "color", "tags", "createdAt", "updatedAt"
         ) VALUES (?, ?, ?, ?, ?, 'OPEN', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          userId,
          data.title,
          data.description ?? null,
          data.kind ?? "TASK",
          data.priority ?? "MEDIUM",
          data.recurrence ?? "NONE",
          dueMs,
          data.dueTime ?? null,
          data.reminderDays ?? 0,
          data.kind === "GOAL" ? (data.targetCount ?? 1) : null,
          data.color ?? null,
          JSON.stringify(data.tags ?? []),
          nowMs,
          nowMs,
        ],
      );
      notify("tasks");
      return { ok: true, data: { id } };
    },

    async update(input: unknown): Promise<ActionResult> {
      if (!(await tasksEnabled())) return disabled();
      const parsed = taskUpdateSchema.safeParse(input);
      if (!parsed.success) {
        return {
          ok: false,
          error: "اطلاعات وارد شده معتبر نیست",
          fieldErrors: fieldErrorsOf(parsed.error),
        };
      }
      const data = parsed.data;
      const dueMs = data.dueDate ? dateToDb(new Date(`${data.dueDate}T12:00:00.000Z`)) : null;
      const result = await driver.execute(
        `UPDATE "task"
         SET "title" = ?, "description" = ?, "kind" = ?, "priority" = ?,
             "recurrence" = ?, "dueDate" = ?, "dueTime" = ?, "reminderDays" = ?,
             "targetCount" = ?, "color" = ?, "tags" = ?, "updatedAt" = ?
         WHERE "id" = ? AND "userId" = ?`,
        [
          data.title,
          data.description ?? null,
          data.kind ?? "TASK",
          data.priority ?? "MEDIUM",
          data.recurrence ?? "NONE",
          dueMs,
          data.dueTime ?? null,
          data.reminderDays ?? 0,
          data.kind === "GOAL" ? (data.targetCount ?? 1) : null,
          data.color ?? null,
          JSON.stringify(data.tags ?? []),
          now().getTime(),
          data.id,
          userId,
        ],
      );
      if (result.changes === 0) return { ok: false, error: "تسک پیدا نشد" };
      notify("tasks");
      return { ok: true };
    },

    async toggle(taskId: string): Promise<ActionResult<{ done: boolean }>> {
      if (!(await tasksEnabled())) return disabled();
      const rows = await driver.query<TaskRowDb>(
        `SELECT * FROM "task" WHERE "id" = ? AND "userId" = ? AND "archivedAt" IS NULL LIMIT 1`,
        [taskId, userId],
      );
      const task = rows[0];
      if (!task) return { ok: false, error: "تسک پیدا نشد" };

      const refNow = now();
      const nowMs = refNow.getTime();
      const todayKey = jalaliDayKey(normalizeToday(refNow));

      if (task.targetCount && task.kind === "GOAL") {
        const existing = await driver.query<{ id: string }>(
          `SELECT "id" FROM "task_completion" WHERE "taskId" = ? AND "dateKey" = ? LIMIT 1`,
          [task.id, todayKey],
        );
        if (existing[0]) {
          await driver.execute(`DELETE FROM "task_completion" WHERE "id" = ?`, [existing[0].id]);
          notify("tasks");
          return { ok: true, data: { done: false } };
        }
        await driver.transaction([
          {
            sql: `INSERT INTO "task_completion" ("id", "taskId", "userId", "dateKey", "completedAt")
                  VALUES (?, ?, ?, ?, ?)`,
            params: [crypto.randomUUID(), task.id, userId, todayKey, nowMs],
          },
          {
            sql: `UPDATE "task" SET "lastCompletedAt" = ?, "updatedAt" = ? WHERE "id" = ?`,
            params: [nowMs, nowMs, task.id],
          },
        ]);
        notify("tasks");
        return { ok: true, data: { done: true } };
      }

      if (task.recurrence !== "NONE") {
        const key = taskOccurrenceKey({ recurrence: task.recurrence as TaskRecurrence }, refNow);
        const existing = await driver.query<{ id: string }>(
          `SELECT "id" FROM "task_completion" WHERE "taskId" = ? AND "dateKey" = ? LIMIT 1`,
          [task.id, key],
        );
        if (existing[0]) {
          await driver.execute(`DELETE FROM "task_completion" WHERE "id" = ?`, [existing[0].id]);
          notify("tasks");
          return { ok: true, data: { done: false } };
        }
        await driver.transaction([
          {
            sql: `INSERT INTO "task_completion" ("id", "taskId", "userId", "dateKey", "completedAt")
                  VALUES (?, ?, ?, ?, ?)`,
            params: [crypto.randomUUID(), task.id, userId, key, nowMs],
          },
          {
            sql: `UPDATE "task" SET "lastCompletedAt" = ?, "updatedAt" = ? WHERE "id" = ?`,
            params: [nowMs, nowMs, task.id],
          },
        ]);
        notify("tasks");
        return { ok: true, data: { done: true } };
      }

      const nextStatus = task.status === "DONE" ? "OPEN" : "DONE";
      await driver.execute(
        `UPDATE "task" SET "status" = ?, "completedAt" = ?, "lastCompletedAt" = ?, "updatedAt" = ?
         WHERE "id" = ?`,
        [
          nextStatus,
          nextStatus === "DONE" ? nowMs : null,
          nextStatus === "DONE" ? nowMs : task.lastCompletedAt,
          nowMs,
          task.id,
        ],
      );
      notify("tasks");
      return { ok: true, data: { done: nextStatus === "DONE" } };
    },

    async remove(taskId: string): Promise<ActionResult> {
      if (!(await tasksEnabled())) return disabled();
      const result = await driver.execute(
        `DELETE FROM "task" WHERE "id" = ? AND "userId" = ?`,
        [taskId, userId],
      );
      if (result.changes === 0) return { ok: false, error: "تسک پیدا نشد" };
      notify("tasks");
      return { ok: true };
    },

    async reschedule(taskId: string, days: number): Promise<ActionResult> {
      if (!(await tasksEnabled())) return disabled();
      const offset = Math.trunc(days);
      if (!Number.isFinite(offset) || offset < 0 || offset > 365) {
        return { ok: false, error: "زمان انتخابی معتبر نیست" };
      }
      const base = normalizeToday(now());
      const nowMs = now().getTime();
      const result = await driver.execute(
        `UPDATE "task" SET "dueDate" = ?, "updatedAt" = ?
         WHERE "id" = ? AND "userId" = ? AND "archivedAt" IS NULL`,
        [base.getTime() + offset * 86_400_000, nowMs, taskId, userId],
      );
      if (result.changes === 0) return { ok: false, error: "تسک پیدا نشد" };
      notify("tasks");
      return { ok: true };
    },

    async duplicate(taskId: string): Promise<ActionResult<{ id: string }>> {
      if (!(await tasksEnabled())) return disabled();
      const rows = await driver.query<TaskRowDb>(
        `SELECT * FROM "task" WHERE "id" = ? AND "userId" = ? AND "archivedAt" IS NULL LIMIT 1`,
        [taskId, userId],
      );
      const task = rows[0];
      if (!task) return { ok: false, error: "تسک پیدا نشد" };

      const suffix = " (کپی)";
      const title =
        task.title.length + suffix.length > 120
          ? `${task.title.slice(0, 120 - suffix.length).trimEnd()}${suffix}`
          : `${task.title}${suffix}`;
      const id = crypto.randomUUID();
      const nowMs = now().getTime();
      await driver.execute(
        `INSERT INTO "task" (
           "id", "userId", "title", "description", "kind", "status", "priority",
           "recurrence", "dueDate", "dueTime", "reminderDays", "targetCount",
           "color", "tags", "createdAt", "updatedAt"
         ) VALUES (?, ?, ?, ?, ?, 'OPEN', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          userId,
          title,
          task.description,
          task.kind,
          task.priority,
          task.recurrence,
          task.dueDate,
          task.dueTime,
          task.reminderDays,
          task.targetCount,
          task.color,
          task.tags,
          nowMs,
          nowMs,
        ],
      );
      notify("tasks");
      return { ok: true, data: { id } };
    },
  };
}

export type LocalTasksStore = ReturnType<typeof createLocalTasksStore>;
