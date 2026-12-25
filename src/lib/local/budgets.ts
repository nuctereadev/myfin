import { periodBounds } from "@/lib/accounting";
import { currentMonthSlot } from "@/lib/finance";
import { tehranCalendarDate } from "@/lib/format";
import { toSafeNumber } from "@/lib/ledger";
import type { Entitlements } from "@/lib/plan-defs";
import type { CategoryOption } from "@/lib/types";
import {
  budgetSchema,
  budgetTransferSchema,
  fieldErrorsOf,
  type ActionResult,
} from "@/lib/validations";
import { getLocalCategoryMap, resolveCategory } from "./categories";
import { boolToDb, dateToDb, moneyFromDb, moneyToDb } from "./codec";
import {
  getLocalWalletSnapshot,
  loadLocalEnvelopeData,
  type LocalEnvelopeRow,
} from "./envelopes";
import { LOCAL_USER_ID } from "./tables";
import type { SqlDriver, SqlRow } from "./types";

export interface LocalBudgetsData {
  monthLabel: string;
  rows: LocalEnvelopeRow[];
  totalAllocated: number;
  totalSpent: number;
  totalRemaining: number;
  balance: number;
  available: number;
  goalCommitted: number;
  categoryOptions: CategoryOption[];
  overspent: number;
  warning: number;
}

interface BudgetRowDb extends SqlRow {
  id: string;
  category: string;
  month: string;
  allocatedAmount: string;
  archivedAt: number | null;
}

export interface LocalBudgetsStoreOptions {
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

export function createLocalBudgetsStore(options: LocalBudgetsStoreOptions) {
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

  async function validCategory(key: string) {
    const map = await getLocalCategoryMap(driver, userId);
    const meta = resolveCategory(map, key);
    return map.has(key) ? meta : null;
  }

  return {
    async list(): Promise<LocalBudgetsData> {
      const refNow = tehranCalendarDate(now());
      const data = await loadLocalEnvelopeData(driver, userId, refNow);
      const label = currentMonthSlot(refNow).label;
      return {
        monthLabel: label,
        rows: data.rows,
        totalAllocated: data.totalAllocated,
        totalSpent: data.totalSpent,
        totalRemaining: data.totalRemaining,
        balance: data.balance,
        available: data.available,
        goalCommitted: data.goalCommitted,
        categoryOptions: [...data.categoryOptions.values()],
        overspent: data.rows.filter((row) => row.remaining < 0).length,
        warning: data.rows.filter(
          (row) => row.remaining >= 0 && row.allocated > 0 && row.percent >= 80,
        ).length,
      };
    },

    save(input: unknown): Promise<ActionResult> {
      return serialize(async () => {
        const entitlements = await resolveEntitlements();
        const parsed = budgetSchema.safeParse(input);
        if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

        const data = parsed.data;
        const category = await validCategory(data.category);
        if (!category || category.type !== "EXPENSE") {
          return fail("دسته‌بندی بودجه باید یک دسته هزینه معتبر باشد");
        }

        const refNow = now();
        const nowMs = refNow.getTime();
        if (entitlements.budgets !== null) {
          const rows = await driver.query<{ cnt: number }>(
            `SELECT COUNT(*) AS "cnt" FROM "budget"
             WHERE "userId" = ? AND "archivedAt" IS NULL
               AND ("periodEnd" IS NULL OR "periodEnd" > ?)`,
            [userId, nowMs],
          );
          if (Number(rows[0]?.cnt ?? 0) >= entitlements.budgets) {
            return fail(`در نسخه رایگان حداکثر ${entitlements.budgets} بودجه فعال می‌توانی داشته باشی`);
          }
        }

        if (data.isRecurring && !entitlements.recurringBudgets) {
          return fail("بودجه تکرارشونده مخصوص اشتراک حرفه‌ای است");
        }
        if (data.rollover && !entitlements.rollover) {
          return fail("انتقال باقی‌مانده بودجه مخصوص اشتراک حرفه‌ای است");
        }

        const type = data.periodType ?? "MONTHLY";
        const period = periodBounds(type, refNow);
        const allocated = data.allocatedAmount ?? 0;

        const existing = await driver.query<{ id: string }>(
          `SELECT "id" FROM "budget" WHERE "userId" = ? AND "category" = ? AND "month" = ? LIMIT 1`,
          [userId, data.category, period.key],
        );
        if (existing[0]) {
          return fail("برای این دسته در دوره جاری بودجه ثبت شده است؛ آن را ویرایش کنید");
        }

        if (allocated > 0) {
          const wallet = await getLocalWalletSnapshot(driver, userId, tehranCalendarDate(refNow));
          if (allocated > wallet.available) {
            return fail(
              `موجودی آزاد کافی نیست؛ حداکثر ${wallet.available.toLocaleString("en-US")} تومان قابل تخصیص است`,
            );
          }
        }

        await driver.execute(
          `INSERT INTO "budget" (
             "id", "userId", "category", "limitAmount", "allocatedAmount", "month",
             "periodType", "periodStart", "periodEnd", "rollover", "isRecurring",
             "note", "archivedAt", "createdAt", "updatedAt"
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
          [
            crypto.randomUUID(),
            userId,
            data.category,
            moneyToDb(BigInt(data.limitAmount)),
            moneyToDb(BigInt(allocated)),
            period.key,
            type,
            dateToDb(period.start),
            dateToDb(period.end),
            boolToDb(data.rollover ?? false),
            boolToDb(data.isRecurring ?? false),
            data.note ?? null,
            nowMs,
            nowMs,
          ],
        );
        notify("budgets");
        return { ok: true };
      });
    },

    update(id: string, input: unknown): Promise<ActionResult> {
      return serialize(async () => {
        const entitlements = await resolveEntitlements();
        const parsed = budgetSchema.safeParse(input);
        if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

        const rows = await driver.query<BudgetRowDb>(
          `SELECT * FROM "budget" WHERE "id" = ? AND "userId" = ? LIMIT 1`,
          [id, userId],
        );
        const budget = rows[0];
        if (!budget) return fail("این بودجه پیدا نشد");
        if (budget.archivedAt !== null) return fail("این بودجه بایگانی شده است");

        const data = parsed.data;
        const category = await validCategory(data.category);
        if (!category || category.type !== "EXPENSE") {
          return fail("دسته‌بندی بودجه باید یک دسته هزینه معتبر باشد");
        }
        if (data.isRecurring && !entitlements.recurringBudgets) {
          return fail("بودجه تکرارشونده مخصوص اشتراک حرفه‌ای است");
        }
        if (data.rollover && !entitlements.rollover) {
          return fail("انتقال باقی‌مانده بودجه مخصوص اشتراک حرفه‌ای است");
        }

        const allocated = data.allocatedAmount ?? 0;
        const prevAllocated = toSafeNumber(moneyFromDb(budget.allocatedAmount, "allocatedAmount"));
        const delta = allocated - prevAllocated;
        const refNow = now();
        if (delta > 0) {
          const wallet = await getLocalWalletSnapshot(driver, userId, tehranCalendarDate(refNow));
          if (delta > wallet.available) {
            return fail("موجودی آزاد کافی برای افزایش تخصیص نیست");
          }
        }

        const dup = await driver.query<{ id: string }>(
          `SELECT "id" FROM "budget"
           WHERE "userId" = ? AND "month" = ? AND "category" = ? AND "id" <> ? LIMIT 1`,
          [userId, budget.month, data.category, budget.id],
        );
        if (dup[0]) {
          return fail("برای این دسته در دوره جاری بودجه ثبت شده است");
        }

        await driver.execute(
          `UPDATE "budget"
           SET "category" = ?, "limitAmount" = ?, "allocatedAmount" = ?,
               "rollover" = ?, "isRecurring" = ?, "note" = ?, "updatedAt" = ?
           WHERE "id" = ? AND "userId" = ?`,
          [
            data.category,
            moneyToDb(BigInt(data.limitAmount)),
            moneyToDb(BigInt(allocated)),
            boolToDb(data.rollover ?? false),
            boolToDb(data.isRecurring ?? false),
            data.note ?? null,
            refNow.getTime(),
            budget.id,
            userId,
          ],
        );
        notify("budgets");
        return { ok: true };
      });
    },

    transferFunds(input: unknown): Promise<ActionResult> {
      return serialize(async () => {
        const entitlements = await resolveEntitlements();
        if (!entitlements.budgetTransfers) {
          return fail("انتقال بین بودجه‌ها مخصوص اشتراک حرفه‌ای است");
        }
        const parsed = budgetTransferSchema.safeParse(input);
        if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

        const { fromBudgetId, toBudgetId, amount, note } = parsed.data;
        if (fromBudgetId === toBudgetId) {
          return fail("بودجه مبدأ و مقصد باید متفاوت باشند");
        }

        const [fromRows, toRows] = await Promise.all([
          driver.query<BudgetRowDb>(`SELECT * FROM "budget" WHERE "id" = ? AND "userId" = ? LIMIT 1`, [
            fromBudgetId,
            userId,
          ]),
          driver.query<BudgetRowDb>(`SELECT * FROM "budget" WHERE "id" = ? AND "userId" = ? LIMIT 1`, [
            toBudgetId,
            userId,
          ]),
        ]);
        const from = fromRows[0];
        const to = toRows[0];
        if (!from || !to) return fail("بودجه انتخاب‌شده پیدا نشد");
        if (from.archivedAt !== null || to.archivedAt !== null) {
          return fail("بودجه بایگانی‌شده قابل انتقال نیست");
        }

        const refNow = now();
        const data = await loadLocalEnvelopeData(driver, userId, tehranCalendarDate(refNow));
        const fromRow = data.rows.find((row) => row.id === from.id);
        if (!fromRow) return fail("بودجه مبدأ در دوره جاری فعال نیست");
        if (amount > Math.max(0, fromRow.remaining)) {
          return fail("مبلغ انتقال از باقی‌مانده بودجه مبدأ بیشتر است");
        }

        const amountBig = BigInt(amount);
        const fromNext = moneyFromDb(from.allocatedAmount, "allocatedAmount") - amountBig;
        const toNext = moneyFromDb(to.allocatedAmount, "allocatedAmount") + amountBig;
        const nowMs = refNow.getTime();

        await driver.transaction([
          {
            sql: `UPDATE "budget" SET "allocatedAmount" = ?, "updatedAt" = ? WHERE "id" = ? AND "userId" = ?`,
            params: [moneyToDb(fromNext), nowMs, from.id, userId],
          },
          {
            sql: `UPDATE "budget" SET "allocatedAmount" = ?, "updatedAt" = ? WHERE "id" = ? AND "userId" = ?`,
            params: [moneyToDb(toNext), nowMs, to.id, userId],
          },
          {
            sql: `INSERT INTO "budget_transfer" (
                    "id", "userId", "fromBudgetId", "toBudgetId", "amount", "note", "createdAt"
                  ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
            params: [
              crypto.randomUUID(),
              userId,
              from.id,
              to.id,
              moneyToDb(amountBig),
              note ?? null,
              nowMs,
            ],
          },
        ]);
        notify("budgets");
        return { ok: true };
      });
    },

    archive(id: string): Promise<ActionResult> {
      return serialize(async () => {
        const rows = await driver.query<{ id: string }>(
          `SELECT "id" FROM "budget" WHERE "id" = ? AND "userId" = ? LIMIT 1`,
          [id, userId],
        );
        if (!rows[0]) return fail("این بودجه پیدا نشد");
        const nowMs = now().getTime();
        await driver.execute(
          `UPDATE "budget" SET "archivedAt" = ?, "isRecurring" = 0, "updatedAt" = ? WHERE "id" = ? AND "userId" = ?`,
          [nowMs, nowMs, id, userId],
        );
        notify("budgets");
        return { ok: true };
      });
    },

    remove(id: string): Promise<ActionResult> {
      return serialize(async () => {
        const result = await driver.execute(
          `DELETE FROM "budget" WHERE "id" = ? AND "userId" = ?`,
          [id, userId],
        );
        if (result.changes === 0) return fail("این بودجه پیدا نشد");
        notify("budgets");
        return { ok: true };
      });
    },
  };
}

export type LocalBudgetsStore = ReturnType<typeof createLocalBudgetsStore>;
