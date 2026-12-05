"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { getEntitlements } from "@/lib/plans";
import { setFeatureEnabled } from "@/lib/features";
import { taskOccurrenceKey, jalaliDayKey, normalizeToday } from "@/lib/task-defs";
import {
  fieldErrorsOf,
  taskSchema,
  taskUpdateSchema,
  type ActionResult,
} from "@/lib/validations";

const TASK_KEY = "tasks";

/**
 * The module is off by default, so every mutation verifies the user actually
 * enabled it. Reading the page checks the same flag.
 */
async function tasksEnabled(userId: string): Promise<boolean> {
  const row = await prisma.userFeature.findUnique({
    where: { userId_key: { userId, key: TASK_KEY } },
    select: { enabled: true },
  });
  return row?.enabled === true;
}

function revalidateTasks() {
  revalidatePath("/tasks");
  revalidatePath("/dashboard");
}

function disabled<T = unknown>(): ActionResult<T> {
  return { ok: false, error: "ماژول تسک‌ها غیرفعال است. ابتدا آن را فعال کنید." };
}

export async function setTasksFeature(enabled: boolean): Promise<ActionResult> {
  const { user } = await requireUser();
  const { entitlements } = await getEntitlements(user.id, user.role);
  const result = await setFeatureEnabled(
    user.id,
    entitlements.plan,
    TASK_KEY,
    Boolean(enabled),
  );
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/", "layout");
  revalidatePath("/settings");
  revalidatePath("/tasks");
  return { ok: true };
}

export async function createTask(input: unknown): Promise<ActionResult<{ id: string }>> {
  const { user } = await requireUser();
  if (!(await tasksEnabled(user.id))) return disabled();

  const parsed = taskSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "اطلاعات وارد شده معتبر نیست",
      fieldErrors: fieldErrorsOf(parsed.error),
    };
  }

  const data = parsed.data;
  const task = await prisma.task.create({
    data: {
      userId: user.id,
      title: data.title,
      description: data.description ?? null,
      kind: data.kind ?? "TASK",
      priority: data.priority ?? "MEDIUM",
      recurrence: data.recurrence ?? "NONE",
      dueDate: data.dueDate ? new Date(`${data.dueDate}T12:00:00.000Z`) : null,
      dueTime: data.dueTime ?? null,
      reminderDays: data.reminderDays ?? 0,
      targetCount: data.kind === "GOAL" ? (data.targetCount ?? 1) : null,
      color: data.color ?? null,
      tags: data.tags ?? [],
    },
    select: { id: true },
  });

  revalidateTasks();
  return { ok: true, data: { id: task.id } };
}

export async function updateTask(input: unknown): Promise<ActionResult> {
  const { user } = await requireUser();
  if (!(await tasksEnabled(user.id))) return disabled();

  const parsed = taskUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "اطلاعات وارد شده معتبر نیست",
      fieldErrors: fieldErrorsOf(parsed.error),
    };
  }

  const existing = await prisma.task.findFirst({
    where: { id: parsed.data.id, userId: user.id },
    select: { id: true },
  });
  if (!existing) return { ok: false, error: "تسک پیدا نشد" };

  const data = parsed.data;
  await prisma.task.update({
    where: { id: existing.id },
    data: {
      title: data.title,
      description: data.description ?? null,
      kind: data.kind ?? "TASK",
      priority: data.priority ?? "MEDIUM",
      recurrence: data.recurrence ?? "NONE",
      dueDate: data.dueDate ? new Date(`${data.dueDate}T12:00:00.000Z`) : null,
      dueTime: data.dueTime ?? null,
      reminderDays: data.reminderDays ?? 0,
      targetCount: data.kind === "GOAL" ? (data.targetCount ?? 1) : null,
      color: data.color ?? null,
      tags: data.tags ?? [],
    },
  });

  revalidateTasks();
  return { ok: true };
}

/**
 * Toggles one occurrence. Recurring tasks only add/remove a period row, so the
 * next day/week/month starts fresh without any scheduled job.
 */
export async function toggleTask(taskId: string): Promise<ActionResult<{ done: boolean }>> {
  const { user } = await requireUser();
  if (!(await tasksEnabled(user.id))) return disabled();

  const task = await prisma.task.findFirst({
    where: { id: taskId, userId: user.id, archivedAt: null },
    include: { completions: { select: { id: true, dateKey: true } } },
  });
  if (!task) return { ok: false, error: "تسک پیدا نشد" };

  const now = new Date();
  const todayKey = jalaliDayKey(normalizeToday(now));

  // Monthly goals (and anything with a target count) keep a per-day check-in.
  if (task.targetCount && task.kind === "GOAL") {
    const existing = task.completions.find((row) => row.dateKey === todayKey);
    if (existing) {
      await prisma.taskCompletion.delete({ where: { id: existing.id } });
    } else {
      await prisma.taskCompletion.create({
        data: { taskId: task.id, userId: user.id, dateKey: todayKey },
      });
    }
    await prisma.task.update({
      where: { id: task.id },
      data: {
        lastCompletedAt: existing ? task.lastCompletedAt : new Date(),
      },
    });
    revalidateTasks();
    return { ok: true, data: { done: !existing } };
  }

  if (task.recurrence !== "NONE") {
    const key = taskOccurrenceKey(task, now);
    const existing = task.completions.find((row) => row.dateKey === key);
    if (existing) {
      await prisma.taskCompletion.delete({ where: { id: existing.id } });
    } else {
      await prisma.taskCompletion.create({
        data: { taskId: task.id, userId: user.id, dateKey: key },
      });
    }
    await prisma.task.update({
      where: { id: task.id },
      data: {
        lastCompletedAt: existing ? task.lastCompletedAt : new Date(),
      },
    });
    revalidateTasks();
    return { ok: true, data: { done: !existing } };
  }

  const nextStatus = task.status === "DONE" ? "OPEN" : "DONE";
  await prisma.task.update({
    where: { id: task.id },
    data: {
      status: nextStatus,
      completedAt: nextStatus === "DONE" ? new Date() : null,
      lastCompletedAt: nextStatus === "DONE" ? new Date() : task.lastCompletedAt,
    },
  });
  revalidateTasks();
  return { ok: true, data: { done: nextStatus === "DONE" } };
}

export async function deleteTask(taskId: string): Promise<ActionResult> {
  const { user } = await requireUser();
  if (!(await tasksEnabled(user.id))) return disabled();

  const deleted = await prisma.task.deleteMany({
    where: { id: taskId, userId: user.id },
  });
  if (deleted.count === 0) return { ok: false, error: "تسک پیدا نشد" };

  revalidateTasks();
  return { ok: true };
}

/**
 * Moves the due date to `days` from today (0 = today, 1 = tomorrow, 7 = next
 * week). Used by the quick snooze buttons so an overdue task can be cleared
 * without opening the full editor.
 */
export async function rescheduleTask(
  taskId: string,
  days: number,
): Promise<ActionResult> {
  const { user } = await requireUser();
  if (!(await tasksEnabled(user.id))) return disabled();

  const offset = Math.trunc(days);
  if (!Number.isFinite(offset) || offset < 0 || offset > 365) {
    return { ok: false, error: "زمان انتخابی معتبر نیست" };
  }

  const task = await prisma.task.findFirst({
    where: { id: taskId, userId: user.id, archivedAt: null },
    select: { id: true },
  });
  if (!task) return { ok: false, error: "تسک پیدا نشد" };

  const base = normalizeToday(new Date());
  await prisma.task.update({
    where: { id: task.id },
    data: { dueDate: new Date(base.getTime() + offset * 86_400_000) },
  });

  revalidateTasks();
  return { ok: true };
}

/** Creates an independent copy of a task, without its completion history. */
export async function duplicateTask(
  taskId: string,
): Promise<ActionResult<{ id: string }>> {
  const { user } = await requireUser();
  if (!(await tasksEnabled(user.id))) return disabled();

  const task = await prisma.task.findFirst({
    where: { id: taskId, userId: user.id, archivedAt: null },
  });
  if (!task) return { ok: false, error: "تسک پیدا نشد" };

  const suffix = " (کپی)";
  const title =
    task.title.length + suffix.length > 120
      ? `${task.title.slice(0, 120 - suffix.length).trimEnd()}${suffix}`
      : `${task.title}${suffix}`;

  const copy = await prisma.task.create({
    data: {
      userId: user.id,
      title,
      description: task.description,
      kind: task.kind,
      priority: task.priority,
      recurrence: task.recurrence,
      dueDate: task.dueDate,
      dueTime: task.dueTime,
      reminderDays: task.reminderDays,
      targetCount: task.targetCount,
      color: task.color,
      tags: task.tags,
    },
    select: { id: true },
  });

  revalidateTasks();
  return { ok: true, data: { id: copy.id } };
}
