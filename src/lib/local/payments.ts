import { parseDateInput, tehranCalendarDate, todayInput } from "@/lib/format";
import { toSafeNumber } from "@/lib/ledger";
import { paymentStatus, type PaymentStatus } from "@/lib/payment-status";
import {
  fieldErrorsOf,
  paymentPaySchema,
  paymentSchema,
  type ActionResult,
} from "@/lib/validations";
import type { Entitlements } from "@/lib/plan-defs";
import { boolFromDb, boolToDb, dateToDb, moneyFromDb, moneyToDb, optDateFromDb, requireDateFromDb } from "./codec";
import { activeLocalBudgetForCategory } from "./envelopes";
import { LOCAL_USER_ID } from "./tables";
import type { SqlDriver, SqlRow, Statement } from "./types";

export type LocalPaymentKind =
  | "BILL"
  | "DEBT"
  | "INSTALLMENT"
  | "SUBSCRIPTION"
  | "RECEIVABLE";

export interface LocalPaymentDto {
  id: string;
  title: string;
  amount: number;
  paidAmount: number;
  remaining: number;
  dueDate: string;
  kind: LocalPaymentKind;
  status: PaymentStatus;
  paidAt: string | null;
  cancelledAt: string | null;
  recurring: boolean;
  note: string | null;
}

interface PaymentRowDb extends SqlRow {
  id: string;
  title: string;
  amount: string;
  dueDate: number;
  kind: string;
  paidAt: number | null;
  paidAmount: string;
  cancelledAt: number | null;
  recurring: number;
  note: string | null;
}

export interface LocalPaymentsStoreOptions {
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

function todayNoon(nowDate: Date): Date {
  const parsed = parseDateInput(todayInput(nowDate)) ?? nowDate;
  return new Date(
    Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate(), 12, 0, 0, 0),
  );
}

export function createLocalPaymentsStore(options: LocalPaymentsStoreOptions) {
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
    async list(): Promise<LocalPaymentDto[]> {
      const refNow = tehranCalendarDate(now());
      const rows = await driver.query<PaymentRowDb>(
        `SELECT * FROM "payment"
         WHERE "userId" = ?
         ORDER BY CASE WHEN "paidAt" IS NULL THEN 0 ELSE 1 END ASC, "paidAt" ASC, "dueDate" ASC`,
        [userId],
      );
      return rows.map((row) => {
        const amountBig = moneyFromDb(row.amount, "amount");
        const paidBig = row.paidAt !== null ? amountBig : moneyFromDb(row.paidAmount, "paidAmount");
        const amount = toSafeNumber(amountBig);
        const paidAmount = toSafeNumber(paidBig);
        const dueDate = requireDateFromDb(row.dueDate, "dueDate");
        const paidAt = optDateFromDb(row.paidAt, "paidAt");
        const cancelledAt = optDateFromDb(row.cancelledAt, "cancelledAt");
        return {
          id: row.id,
          title: row.title,
          amount,
          paidAmount,
          remaining: Math.max(0, amount - paidAmount),
          dueDate: dueDate.toISOString(),
          kind: row.kind as LocalPaymentKind,
          status: paymentStatus({ amount: amountBig, dueDate, paidAt, cancelledAt }, refNow),
          paidAt: paidAt ? paidAt.toISOString() : null,
          cancelledAt: cancelledAt ? cancelledAt.toISOString() : null,
          recurring: boolFromDb(row.recurring, "recurring"),
          note: row.note,
        };
      });
    },

    create(input: unknown): Promise<ActionResult> {
      return serialize(async () => {
        const parsed = paymentSchema.safeParse(input);
        if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
        const dueDate = parseDateInput(parsed.data.dueDate);
        if (!dueDate) return invalid({ dueDate: "تاریخ سررسید معتبر نیست" });

        const nowMs = now().getTime();
        await driver.execute(
          `INSERT INTO "payment" (
             "id", "userId", "title", "amount", "dueDate", "kind",
             "paidAt", "paidAmount", "cancelledAt", "recurring", "note", "createdAt", "updatedAt"
           ) VALUES (?, ?, ?, ?, ?, ?, NULL, '0', NULL, ?, ?, ?, ?)`,
          [
            crypto.randomUUID(),
            userId,
            parsed.data.title,
            moneyToDb(BigInt(parsed.data.amount)),
            dateToDb(dueDate),
            parsed.data.kind,
            boolToDb(parsed.data.recurring ?? false),
            parsed.data.note ?? null,
            nowMs,
            nowMs,
          ],
        );
        notify("payments");
        return { ok: true };
      });
    },

    update(id: string, input: unknown): Promise<ActionResult> {
      return serialize(async () => {
        const parsed = paymentSchema.safeParse(input);
        if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
        const dueDate = parseDateInput(parsed.data.dueDate);
        if (!dueDate) return invalid({ dueDate: "تاریخ سررسید معتبر نیست" });

        const rows = await driver.query<PaymentRowDb>(
          `SELECT "paidAt", "paidAmount", "cancelledAt" FROM "payment"
           WHERE "id" = ? AND "userId" = ? LIMIT 1`,
          [id, userId],
        );
        const current = rows[0];
        if (!current) return fail("این پرداخت پیدا نشد");
        if (current.paidAt !== null) return fail("پرداخت تسویه‌شده قابل ویرایش نیست");
        if (current.cancelledAt !== null) return fail("این پرداخت پیدا نشد یا لغو شده است");
        const paidBig = moneyFromDb(current.paidAmount, "paidAmount");
        if (BigInt(parsed.data.amount) < paidBig) {
          return fail("مبلغ جدید از مبلغ پرداخت‌شده کمتر است");
        }

        const nowMs = now().getTime();
        const result = await driver.execute(
          `UPDATE "payment"
           SET "title" = ?, "amount" = ?, "dueDate" = ?, "kind" = ?,
               "recurring" = ?, "note" = ?, "updatedAt" = ?
           WHERE "id" = ? AND "userId" = ? AND "cancelledAt" IS NULL`,
          [
            parsed.data.title,
            moneyToDb(BigInt(parsed.data.amount)),
            dateToDb(dueDate),
            parsed.data.kind,
            boolToDb(parsed.data.recurring ?? false),
            parsed.data.note ?? null,
            nowMs,
            id,
            userId,
          ],
        );
        if (result.changes === 0) return fail("این پرداخت پیدا نشد یا لغو شده است");
        notify("payments");
        return { ok: true };
      });
    },

    remove(id: string): Promise<ActionResult> {
      return serialize(async () => {
        const rows = await driver.query<{ id: string }>(
          `SELECT "id" FROM "payment" WHERE "id" = ? AND "userId" = ? LIMIT 1`,
          [id, userId],
        );
        if (!rows[0]) return fail("این پرداخت پیدا نشد");

        await driver.transaction([
          { sql: `DELETE FROM "transaction" WHERE "paymentId" = ? AND "userId" = ?`, params: [id, userId] },
          { sql: `DELETE FROM "payment" WHERE "id" = ? AND "userId" = ?`, params: [id, userId] },
        ]);
        notify("payments");
        notify("transactions");
        return { ok: true };
      });
    },

    pay(id: string, input?: unknown): Promise<ActionResult> {
      return serialize(async () => {
        const entitlements = await resolveEntitlements();
        const rows = await driver.query<PaymentRowDb>(
          `SELECT * FROM "payment" WHERE "id" = ? AND "userId" = ? LIMIT 1`,
          [id, userId],
        );
        const payment = rows[0];
        if (!payment) return fail("این پرداخت پیدا نشد");
        if (payment.cancelledAt !== null) return fail("این پرداخت لغو شده است");
        if (payment.paidAt !== null) return fail("این پرداخت قبلاً تسویه شده است");

        const total = toSafeNumber(moneyFromDb(payment.amount, "amount"));
        const alreadyPaid = toSafeNumber(moneyFromDb(payment.paidAmount, "paidAmount"));
        const remaining = total - alreadyPaid;
        if (remaining <= 0) return fail("این پرداخت تسویه شده است");

        let amount = remaining;
        let note: string | undefined;
        if (input !== undefined) {
          const parsed = paymentPaySchema.safeParse({ ...(input as object), id });
          if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
          amount = parsed.data.amount;
          note = parsed.data.note;
        }

        if (amount <= 0) return fail("مبلغ پرداخت باید بیشتر از صفر باشد");
        if (amount > remaining) return fail("مبلغ پرداخت از باقی‌مانده بیشتر است");
        if (amount < remaining && !entitlements.partialPayments) {
          return fail("پرداخت مرحله‌ای مخصوص اشتراک حرفه‌ای است");
        }

        const isReceivable = payment.kind === "RECEIVABLE";
        const category = isReceivable
          ? "income"
          : payment.kind === "BILL" || payment.kind === "SUBSCRIPTION"
            ? "services"
            : "other";
        const refNow = now();
        const budget = isReceivable
          ? null
          : await activeLocalBudgetForCategory(driver, category, userId, tehranCalendarDate(refNow));

        const nowMs = refNow.getTime();
        const nextPaid = alreadyPaid + amount;
        const fullyPaid = nextPaid >= total;

        const statements: Statement[] = [
          {
            sql: `UPDATE "payment"
                  SET "paidAmount" = ?, "paidAt" = ?, "updatedAt" = ?
                  WHERE "id" = ? AND "userId" = ?`,
            params: [
              moneyToDb(BigInt(nextPaid)),
              fullyPaid ? nowMs : null,
              nowMs,
              payment.id,
              userId,
            ],
          },
          {
            sql: `INSERT INTO "transaction" (
                    "id", "userId", "title", "amount", "type", "kind", "category",
                    "date", "note", "paymentId", "budgetId", "paymentSource",
                    "affectsCash", "affectsReports", "createdAt", "updatedAt"
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OWN_WALLET', 1, 1, ?, ?)`,
            params: [
              crypto.randomUUID(),
              userId,
              payment.title,
              moneyToDb(BigInt(amount)),
              isReceivable ? "INCOME" : "EXPENSE",
              isReceivable ? "INCOME" : "EXPENSE",
              category,
              dateToDb(todayNoon(refNow)),
              note ?? (amount === remaining ? "تسویه پرداخت" : "پرداخت مرحله‌ای"),
              payment.id,
              budget?.id ?? null,
              nowMs,
              nowMs,
            ],
          },
        ];

        if (fullyPaid && boolFromDb(payment.recurring, "recurring")) {
          const dup = await driver.query<{ id: string }>(
            `SELECT "id" FROM "payment"
             WHERE "userId" = ? AND "title" = ? AND "recurring" = 1
               AND "paidAt" IS NULL AND "cancelledAt" IS NULL AND "id" <> ?
             LIMIT 1`,
            [userId, payment.title, payment.id],
          );
          if (!dup[0]) {
            const nextDueMs = Math.max(payment.dueDate, nowMs) + 30 * 24 * 60 * 60 * 1000;
            statements.push({
              sql: `INSERT INTO "payment" (
                      "id", "userId", "title", "amount", "dueDate", "kind",
                      "paidAt", "paidAmount", "cancelledAt", "recurring", "note", "createdAt", "updatedAt"
                    ) VALUES (?, ?, ?, ?, ?, ?, NULL, '0', NULL, 1, ?, ?, ?)`,
              params: [
                crypto.randomUUID(),
                userId,
                payment.title,
                payment.amount,
                nextDueMs,
                payment.kind,
                payment.note,
                nowMs,
                nowMs,
              ],
            });
          }
        }

        await driver.transaction(statements);
        notify("payments");
        notify("transactions");
        return { ok: true };
      });
    },

    markPaid(id: string): Promise<ActionResult> {
      return this.pay(id);
    },

    markUnpaid(id: string): Promise<ActionResult> {
      return serialize(async () => {
        const rows = await driver.query<{ id: string; paidAmount: string }>(
          `SELECT "id", "paidAmount" FROM "payment" WHERE "id" = ? AND "userId" = ? LIMIT 1`,
          [id, userId],
        );
        const payment = rows[0];
        if (!payment) return fail("این پرداخت پیدا نشد");
        if (moneyFromDb(payment.paidAmount, "paidAmount") === 0n) {
          return fail("این پرداخت تسویه نشده است");
        }
        const nowMs = now().getTime();
        await driver.transaction([
          { sql: `DELETE FROM "transaction" WHERE "paymentId" = ? AND "userId" = ?`, params: [id, userId] },
          {
            sql: `UPDATE "payment" SET "paidAmount" = '0', "paidAt" = NULL, "updatedAt" = ? WHERE "id" = ? AND "userId" = ?`,
            params: [nowMs, id, userId],
          },
        ]);
        notify("payments");
        notify("transactions");
        return { ok: true };
      });
    },

    cancel(id: string): Promise<ActionResult> {
      return serialize(async () => {
        const rows = await driver.query<{ id: string; paidAt: number | null; cancelledAt: number | null }>(
          `SELECT "id", "paidAt", "cancelledAt" FROM "payment" WHERE "id" = ? AND "userId" = ? LIMIT 1`,
          [id, userId],
        );
        const payment = rows[0];
        if (!payment) return fail("این پرداخت پیدا نشد");
        if (payment.cancelledAt !== null) return fail("این پرداخت قبلاً لغو شده است");
        if (payment.paidAt !== null) return fail("پرداخت تسویه‌شده را نمی‌توان لغو کرد");
        const nowMs = now().getTime();
        await driver.execute(
          `UPDATE "payment" SET "cancelledAt" = ?, "updatedAt" = ? WHERE "id" = ? AND "userId" = ?`,
          [nowMs, nowMs, id, userId],
        );
        notify("payments");
        return { ok: true };
      });
    },
  };
}

export type LocalPaymentsStore = ReturnType<typeof createLocalPaymentsStore>;
