import { ratio } from "@/lib/finance";
import { parseDateInput } from "@/lib/format";
import { toSafeNumber } from "@/lib/ledger";
import type { Entitlements } from "@/lib/plan-defs";
import {
  fieldErrorsOf,
  goalFundSchema,
  goalSchema,
  goalStatusSchema,
  type ActionResult,
} from "@/lib/validations";
import { dateToDb, moneyFromDb, moneyToDb, optDateFromDb, requireDateFromDb } from "./codec";
import { getLocalWalletSnapshot } from "./envelopes";
import { LOCAL_USER_ID } from "./tables";
import type { SqlDriver, SqlRow } from "./types";

export type LocalGoalStatus = "ACTIVE" | "COMPLETED" | "PAUSED" | "ARCHIVED";

export interface LocalGoalContributionDto {
  id: string;
  amount: number;
  direction: "DEPOSIT" | "WITHDRAW";
  date: string;
  note: string | null;
}

export interface LocalGoalDto {
  id: string;
  title: string;
  targetAmount: number;
  savedAmount: number;
  progress: number;
  color: string;
  targetDate: string | null;
  status: LocalGoalStatus;
  priority: number;
  monthlyTarget: number | null;
  description: string | null;
  createdAt: string;
  contributions: LocalGoalContributionDto[];
}

interface GoalRowDb extends SqlRow {
  id: string;
  title: string;
  targetAmount: string;
  savedAmount: string;
  targetDate: number | null;
  color: string;
  status: string;
  priority: number;
  monthlyTarget: string | null;
  description: string | null;
  archivedAt: number | null;
  createdAt: number;
}

interface ContributionRowDb extends SqlRow {
  id: string;
  goalId: string;
  amount: string;
  direction: string;
  note: string | null;
  date: number;
}

export interface LocalGoalsStoreOptions {
  driver: SqlDriver;
  userId?: string;
  now?: () => Date;
  getEntitlements?: () => Promise<Entitlements> | Entitlements;
  onChange?: (scope: string) => void;
}

function fail(error: string): ActionResult {
  return { ok: false, error };
}

function invalid(fieldErrors: Record<string, string>): ActionResult {
  return { ok: false, error: "اطلاعات وارد شده معتبر نیست", fieldErrors };
}

export function createLocalGoalsStore(options: LocalGoalsStoreOptions) {
  const { driver } = options;
  const userId = options.userId ?? LOCAL_USER_ID;
  const now = options.now ?? (() => new Date());
  const resolveEntitlements =
    options.getEntitlements ??
    (async () => (await import("./entitlements")).resolveLocalEntitlements(null));
  const notify = (scope: string) => options.onChange?.(scope);

  let lock: Promise<void> = Promise.resolve();
  function serialize<T>(fn: () => Promise<T>): Promise<T> {
    const run = lock.then(fn, fn);
    lock = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  return {
    async list(): Promise<LocalGoalDto[]> {
      const [goals, contributions] = await Promise.all([
        driver.query<GoalRowDb>(
          `SELECT * FROM "goal"
           WHERE "userId" = ?
           ORDER BY "status" ASC, "priority" ASC, "createdAt" ASC`,
          [userId],
        ),
        driver.query<ContributionRowDb>(
          `SELECT * FROM "goal_contribution"
           WHERE "userId" = ?
           ORDER BY "date" DESC`,
          [userId],
        ),
      ]);

      const byGoal = new Map<string, LocalGoalContributionDto[]>();
      for (const c of contributions) {
        const list = byGoal.get(c.goalId) ?? [];
        list.push({
          id: c.id,
          amount: toSafeNumber(moneyFromDb(c.amount, "amount")),
          direction: c.direction as "DEPOSIT" | "WITHDRAW",
          date: requireDateFromDb(c.date, "date").toISOString(),
          note: c.note,
        });
        byGoal.set(c.goalId, list);
      }

      return goals.map((g) => {
        const targetAmount = toSafeNumber(moneyFromDb(g.targetAmount, "targetAmount"));
        const savedAmount = toSafeNumber(moneyFromDb(g.savedAmount, "savedAmount"));
        return {
          id: g.id,
          title: g.title,
          targetAmount,
          savedAmount,
          progress: ratio(savedAmount, targetAmount),
          color: g.color,
          targetDate: optDateFromDb(g.targetDate, "targetDate")?.toISOString() ?? null,
          status: g.status as LocalGoalStatus,
          priority: g.priority,
          monthlyTarget: g.monthlyTarget !== null ? toSafeNumber(moneyFromDb(g.monthlyTarget, "monthlyTarget")) : null,
          description: g.description,
          createdAt: requireDateFromDb(g.createdAt, "createdAt").toISOString(),
          contributions: byGoal.get(g.id) ?? [],
        };
      });
    },

    create(input: unknown): Promise<ActionResult> {
      return serialize(async () => {
        const entitlements = await resolveEntitlements();
        const parsed = goalSchema.safeParse(input);
        if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

        if (entitlements.goals !== null) {
          const rows = await driver.query<{ cnt: number }>(
            `SELECT COUNT(*) AS "cnt" FROM "goal"
             WHERE "userId" = ? AND "status" IN ('ACTIVE', 'PAUSED')`,
            [userId],
          );
          const count = Number(rows[0]?.cnt ?? 0);
          if (count >= entitlements.goals) {
            return fail(`در نسخه رایگان حداکثر ${entitlements.goals} هدف فعال می‌توانی بسازی`);
          }
        }

        const data = parsed.data;
        const targetDate = data.targetDate ? parseDateInput(data.targetDate) : null;
        const nowMs = now().getTime();
        await driver.execute(
          `INSERT INTO "goal" (
             "id", "userId", "title", "targetAmount", "savedAmount", "targetDate",
             "color", "status", "priority", "monthlyTarget", "description",
             "archivedAt", "createdAt", "updatedAt"
           ) VALUES (?, ?, ?, ?, '0', ?, ?, 'ACTIVE', ?, ?, ?, NULL, ?, ?)`,
          [
            crypto.randomUUID(),
            userId,
            data.title,
            moneyToDb(BigInt(data.targetAmount)),
            targetDate ? dateToDb(targetDate) : null,
            data.color ?? "#6D5EF0",
            data.priority ?? 2,
            data.monthlyTarget ? moneyToDb(BigInt(data.monthlyTarget)) : null,
            data.description ?? null,
            nowMs,
            nowMs,
          ],
        );
        notify("goals");
        return { ok: true };
      });
    },

    update(id: string, input: unknown): Promise<ActionResult> {
      return serialize(async () => {
        const parsed = goalSchema.safeParse(input);
        if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
        const data = parsed.data;
        const targetDate = data.targetDate ? parseDateInput(data.targetDate) : null;
        const nowMs = now().getTime();

        const result = await driver.execute(
          `UPDATE "goal"
           SET "title" = ?, "targetAmount" = ?, "targetDate" = ?,
               "monthlyTarget" = ?, "priority" = ?, "description" = ?,
               "color" = ?, "updatedAt" = ?
           WHERE "id" = ? AND "userId" = ?`,
          [
            data.title,
            moneyToDb(BigInt(data.targetAmount)),
            targetDate ? dateToDb(targetDate) : null,
            data.monthlyTarget ? moneyToDb(BigInt(data.monthlyTarget)) : null,
            data.priority ?? 2,
            data.description ?? null,
            data.color ?? "#6D5EF0",
            nowMs,
            id,
            userId,
          ],
        );
        if (result.changes === 0) return fail("این هدف پیدا نشد");
        notify("goals");
        return { ok: true };
      });
    },

    remove(id: string): Promise<ActionResult> {
      return serialize(async () => {
        const result = await driver.execute(
          `DELETE FROM "goal" WHERE "id" = ? AND "userId" = ?`,
          [id, userId],
        );
        if (result.changes === 0) return fail("این هدف پیدا نشد");
        notify("goals");
        return { ok: true };
      });
    },

    setStatus(input: unknown): Promise<ActionResult> {
      return serialize(async () => {
        const parsed = goalStatusSchema.safeParse(input);
        if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
        const rows = await driver.query<{ id: string }>(
          `SELECT "id" FROM "goal" WHERE "id" = ? AND "userId" = ? LIMIT 1`,
          [parsed.data.id, userId],
        );
        if (!rows[0]) return fail("این هدف پیدا نشد");
        const nowMs = now().getTime();
        await driver.execute(
          `UPDATE "goal" SET "status" = ?, "archivedAt" = ?, "updatedAt" = ? WHERE "id" = ? AND "userId" = ?`,
          [
            parsed.data.status,
            parsed.data.status === "ARCHIVED" ? nowMs : null,
            nowMs,
            parsed.data.id,
            userId,
          ],
        );
        notify("goals");
        return { ok: true };
      });
    },

    addFunds(input: unknown): Promise<ActionResult> {
      return serialize(async () => {
        const parsed = goalFundSchema.safeParse(input);
        if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

        const rows = await driver.query<GoalRowDb>(
          `SELECT * FROM "goal" WHERE "id" = ? AND "userId" = ? LIMIT 1`,
          [parsed.data.goalId, userId],
        );
        const goal = rows[0];
        if (!goal) return fail("این هدف پیدا نشد");
        if (goal.status === "ARCHIVED") return fail("این هدف بایگانی شده است");

        const direction = parsed.data.direction ?? "DEPOSIT";
        const amountBig = BigInt(parsed.data.amount);
        const savedBig = moneyFromDb(goal.savedAmount, "savedAmount");
        const targetBig = moneyFromDb(goal.targetAmount, "targetAmount");

        if (direction === "DEPOSIT") {
          const snapshot = await getLocalWalletSnapshot(driver, userId);
          if (parsed.data.amount > snapshot.available) {
            return fail("موجودی آزاد کافی برای این پس‌انداز وجود ندارد");
          }
        } else if (amountBig > savedBig) {
          return fail("مبلغ برداشت از پس‌انداز هدف بیشتر است");
        }

        const nextSavedBig = direction === "DEPOSIT" ? savedBig + amountBig : savedBig - amountBig;
        const nextStatus =
          goal.status === "COMPLETED" && nextSavedBig < targetBig
            ? "ACTIVE"
            : nextSavedBig >= targetBig
              ? "COMPLETED"
              : goal.status;
        const nowMs = now().getTime();

        await driver.transaction([
          {
            sql: `INSERT INTO "goal_contribution" (
                    "id", "goalId", "userId", "amount", "direction", "note", "date", "createdAt"
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            params: [
              crypto.randomUUID(),
              goal.id,
              userId,
              moneyToDb(amountBig),
              direction,
              parsed.data.note ?? null,
              nowMs,
              nowMs,
            ],
          },
          {
            sql: `UPDATE "goal" SET "savedAmount" = ?, "status" = ?, "updatedAt" = ?
                  WHERE "id" = ? AND "userId" = ?`,
            params: [moneyToDb(nextSavedBig), nextStatus, nowMs, goal.id, userId],
          },
        ]);
        notify("goals");
        return { ok: true };
      });
    },

    withdrawFunds(input: unknown): Promise<ActionResult> {
      const parsed = goalFundSchema.safeParse(input);
      if (!parsed.success) return Promise.resolve(invalid(fieldErrorsOf(parsed.error)));
      return this.addFunds({ ...parsed.data, direction: "WITHDRAW" });
    },
  };
}

export type LocalGoalsStore = ReturnType<typeof createLocalGoalsStore>;
