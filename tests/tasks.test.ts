import { describe, expect, it } from "vitest";
import {
  isTaskDone,
  jalaliDayKey,
  jalaliMonthKey,
  jalaliWeekKey,
  matchesTaskView,
  normalizeToday,
  taskBucket,
  taskHistory,
  taskOccurrenceKey,
  taskProgress,
  taskStreak,
  type TaskSchedule,
} from "@/lib/task-defs";
import { toGregorian } from "@/lib/jalali";

const NOW = toGregorian(1405, 9, 13);
const TODAY_KEY = jalaliDayKey(NOW);

function schedule(overrides: Partial<TaskSchedule> = {}): TaskSchedule {
  return {
    kind: "TASK",
    recurrence: "NONE",
    dueDate: NOW,
    status: "OPEN",
    targetCount: null,
    ...overrides,
  };
}

describe("task occurrence keys", () => {
  it("uses a Jalali day for daily tasks and the month for monthly ones", () => {
    expect(taskOccurrenceKey({ recurrence: "DAILY" }, NOW)).toBe(TODAY_KEY);
    expect(taskOccurrenceKey({ recurrence: "MONTHLY" }, NOW)).toBe(
      jalaliMonthKey(NOW),
    );
    expect(jalaliMonthKey(NOW)).toMatch(/^\d{4}-\d{2}$/);
  });

  it("keeps every day of an Iranian week under the same weekly key", () => {
    let saturday = toGregorian(1405, 9, 1);
    while (saturday.getUTCDay() !== 6) {
      saturday = new Date(saturday.getTime() + 86_400_000);
    }
    const sameWeek = Array.from({ length: 7 }, (_, index) =>
      jalaliWeekKey(new Date(saturday.getTime() + index * 86_400_000)),
    );
    expect(new Set(sameWeek).size).toBe(1);
    expect(sameWeek[0]).toBe(jalaliDayKey(saturday));
  });
});

describe("task completion state", () => {
  it("treats a daily task as done only for the current day", () => {
    const task = schedule({ recurrence: "DAILY" });
    expect(isTaskDone(task, [{ dateKey: TODAY_KEY }], NOW)).toBe(true);
    expect(isTaskDone(task, [{ dateKey: "1405-09-12" }], NOW)).toBe(false);
  });

  it("keeps one-shot work done until it is reverted", () => {
    const task = schedule({ status: "DONE" });
    expect(isTaskDone(task, [], NOW)).toBe(true);
    expect(isTaskDone(schedule(), [], NOW)).toBe(false);
  });

  it("counts monthly goal check-ins against the target", () => {
    const goal = schedule({
      kind: "GOAL",
      targetCount: 3,
      dueDate: null,
    });
    const completions = [
      { dateKey: "1405-09-02" },
      { dateKey: "1405-09-05" },
    ];
    expect(taskProgress(goal, completions, NOW)).toEqual({
      done: 2,
      target: 3,
      percent: 67,
    });
    expect(isTaskDone(goal, completions, NOW)).toBe(false);
    expect(
      isTaskDone(goal, [...completions, { dateKey: "1405-09-11" }], NOW),
    ).toBe(true);
  });

  it("buckets one-shot tasks by due date but keeps recurring ones in today", () => {
    const yesterday = new Date(NOW.getTime() - 86_400_000);
    expect(taskBucket(schedule({ dueDate: yesterday }), [], NOW)).toBe("overdue");
    expect(taskBucket(schedule({ dueDate: null }), [], NOW)).toBe("later");
    expect(
      taskBucket(schedule({ recurrence: "WEEKLY", dueDate: yesterday }), [], NOW),
    ).toBe("today");
  });
});

describe("views, streak and history", () => {
  it("matches view filters", () => {
    expect(
      matchesTaskView("overdue", {
        kind: "TASK",
        bucket: "overdue",
        recurrence: "NONE",
      }),
    ).toBe(true);
    expect(
      matchesTaskView("today", {
        kind: "TASK",
        bucket: "overdue",
        recurrence: "NONE",
      }),
    ).toBe(true);
    expect(
      matchesTaskView("goals", {
        kind: "GOAL",
        bucket: "done",
        recurrence: "NONE",
      }),
    ).toBe(true);
    expect(
      matchesTaskView("done", {
        kind: "TASK",
        bucket: "today",
        recurrence: "DAILY",
      }),
    ).toBe(false);
  });

  it("counts a consecutive streak ending today or yesterday", () => {
    const today = normalizeToday(NOW);
    const keys = [0, 1, 2].map((offset) =>
      jalaliDayKey(new Date(today.getTime() - offset * 86_400_000)),
    );
    expect(taskStreak(keys, NOW)).toBe(3);
    // A missing today still keeps yesterday's run alive.
    expect(taskStreak(keys.slice(1), NOW)).toBe(2);
    expect(taskStreak([], NOW)).toBe(0);
  });

  it("builds a 14-day activity strip ending today", () => {
    const history = taskHistory([{ dateKey: TODAY_KEY }], NOW);
    expect(history).toHaveLength(14);
    expect(history[history.length - 1]?.isToday).toBe(true);
    expect(history[history.length - 1]?.count).toBe(1);
  });
});
