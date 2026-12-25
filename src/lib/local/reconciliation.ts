import { parseDateInput, tehranCalendarDate, todayInput } from "@/lib/format";
import { toJalali } from "@/lib/jalali";
import {
  clampAdjustmentAmount,
  isLargeDifference,
  reconciliationDifference,
  remainingAdjustment,
  toSafeNumber,
} from "@/lib/ledger";
import type { Entitlements } from "@/lib/plan-defs";
import {
  ADJUSTMENT_REASON_LABELS,
  fieldErrorsOf,
  parseAmountInput,
  reconciliationAdjustSchema,
  reconciliationDraftDeleteSchema,
  reconciliationDraftUpdateSchema,
  reconciliationReverseSchema,
  reconciliationSchema,
  transactionVerifySchema,
  type ActionResult,
} from "@/lib/validations";
import { dateToDb, moneyFromDb, moneyToDb, optDateFromDb, requireDateFromDb } from "./codec";
import { LOCAL_USER_ID } from "./tables";
import type { SqlDriver, SqlRow } from "./types";
import { createLocalWalletsStore } from "./wallets";

interface RecRowDb extends SqlRow {
  id: string;
  walletId: string;
  calculatedBalance: string;
  actualBalance: string;
  difference: string;
  status: string;
  reason: string | null;
  adjustedAmount: string;
  documentNumber: string | null;
  adjustmentTransactionId: string | null;
  reversalTransactionId: string | null;
  reversedAt: number | null;
  confirmedAt: number | null;
  note: string | null;
  reconciliationDate: number | null;
  createdAt: number;
}

export interface LocalReconciliationStoreOptions {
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

function dateNoon(value: string): Date | null {
  const parsed = parseDateInput(value);
  if (!parsed) return null;
  return new Date(
    Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate(), 12, 0, 0, 0),
  );
}

function todayNoon(ref: Date): Date {
  return dateNoon(todayInput(ref)) ?? ref;
}

export function createLocalReconciliationStore(options: LocalReconciliationStoreOptions) {
  const { driver } = options;
  const userId = options.userId ?? LOCAL_USER_ID;
  const now = options.now ?? (() => new Date());
  const resolveEntitlements =
    options.getEntitlements ??
    (async () => (await import("./entitlements")).resolveLocalEntitlements(null));
  const notify = (scope: string) => options.onChange?.(scope);
  const walletsStore = createLocalWalletsStore(options);

  let lock: Promise<void> = Promise.resolve();
  function serialize<T>(fn: () => Promise<T>): Promise<T> {
    const run = lock.then(fn, fn);
    lock = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async function requireReconciliation(): Promise<ActionResult | null> {
    const ent = await resolveEntitlements();
    return ent.reconciliation ? null : fail("تطبیق موجودی مخصوص اشتراک حرفه‌ای است");
  }

  async function nextDocumentNumber(when: Date): Promise<string> {
    const year = toJalali(when).year;
    const rows = await driver.query<{ id: string; lastNumber: number }>(
      `SELECT "id", "lastNumber" FROM "wallet_document_sequence" WHERE "userId" = ? AND "year" = ? LIMIT 1`,
      [userId, year],
    );
    const nowMs = now().getTime();
    let num = 1;
    if (rows[0]) {
      num = rows[0].lastNumber + 1;
      await driver.execute(
        `UPDATE "wallet_document_sequence" SET "lastNumber" = ?, "updatedAt" = ? WHERE "id" = ?`,
        [num, nowMs, rows[0].id],
      );
    } else {
      await driver.execute(
        `INSERT INTO "wallet_document_sequence" ("id", "userId", "year", "lastNumber", "updatedAt")
         VALUES (?, ?, ?, 1, ?)`,
        [crypto.randomUUID(), userId, year, nowMs],
      );
    }
    return `ADJ-${year}-${String(num).padStart(5, "0")}`;
  }

  return {
    async getData(walletId?: string) {
      const overview = await walletsStore.getOverview();
      const activeWallets = overview.wallets.filter((w) => !w.archivedAt);
      const selected = activeWallets.find((w) => w.id === walletId) ?? activeWallets[0] ?? null;

      if (!selected) {
        return {
          wallets: activeWallets,
          selected: null,
          transactions: [],
          history: [],
          unverifiedCount: 0,
          duplicates: [],
          lastReconciliation: null,
        };
      }

      const [transactions, history, unverifiedRows] = await Promise.all([
        driver.query<SqlRow>(
          `SELECT "id", "title", "amount", "type", "kind", "category", "date", "verifiedAt", "walletId"
           FROM "transaction"
           WHERE "userId" = ? AND "walletId" = ? AND "deletedAt" IS NULL
           ORDER BY "date" DESC, "createdAt" DESC LIMIT 60`,
          [userId, selected.id],
        ),
        driver.query<RecRowDb>(
          `SELECT * FROM "wallet_reconciliation" WHERE "userId" = ? AND "walletId" = ?
           ORDER BY "createdAt" DESC LIMIT 20`,
          [userId, selected.id],
        ),
        driver.query<{ cnt: number }>(
          `SELECT COUNT(*) AS "cnt" FROM "transaction"
           WHERE "userId" = ? AND "walletId" = ? AND "deletedAt" IS NULL AND "verifiedAt" IS NULL`,
          [userId, selected.id],
        ),
      ]);

      const dupMap = new Map<string, { title: string; amount: number; type: string; date: string; count: number }>();
      for (const tx of transactions) {
        const isoDate = requireDateFromDb(tx.date, "date").toISOString();
        const key = `${tx.type}|${tx.title}|${tx.amount}|${isoDate.slice(0, 10)}`;
        const existing = dupMap.get(key);
        if (existing) existing.count += 1;
        else {
          dupMap.set(key, {
            title: String(tx.title),
            amount: toSafeNumber(moneyFromDb(tx.amount ?? "0", "amount")),
            type: String(tx.type),
            date: isoDate,
            count: 1,
          });
        }
      }

      const mappedHistory = history.map((row) => {
        const calc = moneyFromDb(row.calculatedBalance, "calculatedBalance");
        const act = moneyFromDb(row.actualBalance, "actualBalance");
        const diff = moneyFromDb(row.difference, "difference");
        const adj = moneyFromDb(row.adjustedAmount, "adjustedAmount");
        const rem = remainingAdjustment(diff, adj);
        return {
          id: row.id,
          walletId: row.walletId,
          walletName: selected.name,
          calculatedBalance: toSafeNumber(calc),
          actualBalance: toSafeNumber(act),
          difference: toSafeNumber(diff),
          status: row.status,
          reason: row.reason,
          adjustedAmount: toSafeNumber(adj),
          remaining: toSafeNumber(rem),
          documentNumber: row.documentNumber,
          reversalTransactionId: row.reversalTransactionId,
          largeDifference: isLargeDifference(diff, calc),
          note: row.note,
          reconciliationDate: requireDateFromDb(row.reconciliationDate ?? row.createdAt, "reconciliationDate").toISOString(),
          adjustmentTransactionId: row.adjustmentTransactionId,
          createdAt: requireDateFromDb(row.createdAt, "createdAt").toISOString(),
          isDraft: adj === 0n && row.adjustmentTransactionId === null,
        };
      });

      return {
        wallets: activeWallets,
        selected,
        transactions: transactions.map((tx) => ({
          id: String(tx.id),
          title: String(tx.title),
          amount: toSafeNumber(moneyFromDb(tx.amount ?? "0", "amount")),
          type: String(tx.type),
          kind: String(tx.kind),
          category: String(tx.category),
          date: requireDateFromDb(tx.date, "date").toISOString(),
          verifiedAt: optDateFromDb(tx.verifiedAt, "verifiedAt")?.toISOString() ?? null,
          walletId: (tx.walletId as string | null) ?? null,
        })),
        history: mappedHistory,
        unverifiedCount: Number(unverifiedRows[0]?.cnt ?? 0),
        duplicates: [...dupMap.values()]
          .filter((item) => item.count > 1)
          .sort((a, b) => b.count - a.count)
          .slice(0, 5),
        lastReconciliation: mappedHistory[0] ?? null,
      };
    },

    async getDocuments(search: {
      number?: string;
      walletId?: string;
      reason?: string;
      status?: string;
      dateFrom?: string;
      dateTo?: string;
      minAmount?: number;
      maxAmount?: number;
      direction?: "ALL" | "INCREASE" | "DECREASE";
    } = {}) {
      const dateFrom = search.dateFrom ? parseDateInput(search.dateFrom) : null;
      const dateTo = search.dateTo ? parseDateInput(search.dateTo) : null;

      const [rows, wallets] = await Promise.all([
        driver.query<RecRowDb>(
          `SELECT * FROM "wallet_reconciliation" WHERE "userId" = ?
           ORDER BY COALESCE("reconciliationDate", "createdAt") DESC, "createdAt" DESC LIMIT 300`,
          [userId],
        ),
        driver.query<{ id: string; name: string }>(
          `SELECT "id", "name" FROM "wallet" WHERE "userId" = ? AND "deletedAt" IS NULL
           ORDER BY CASE WHEN "archivedAt" IS NULL THEN 0 ELSE 1 END ASC, "sortOrder" ASC, "name" ASC`,
          [userId],
        ),
      ]);

      const walletNames = new Map(wallets.map((w) => [w.id, w.name]));
      const documents = [];
      let adjustedTotal = 0;
      let outstandingTotal = 0;

      for (const row of rows) {
        if (search.walletId && row.walletId !== search.walletId) continue;
        if (search.reason && row.reason !== search.reason) continue;
        if (search.status && row.status !== search.status) continue;
        if (search.number) {
          if (!(row.documentNumber ?? "").toLowerCase().includes(search.number.toLowerCase())) {
            continue;
          }
        }
        const recDateMs = row.reconciliationDate ?? row.createdAt;
        if (dateFrom && recDateMs < dateFrom.getTime()) continue;
        if (dateTo && recDateMs > dateTo.getTime()) continue;

        const diff = moneyFromDb(row.difference, "difference");
        const adj = moneyFromDb(row.adjustedAmount, "adjustedAmount");
        const rem = remainingAdjustment(diff, adj);
        const direction: "INCREASE" | "DECREASE" | "NONE" =
          diff > 0n ? "INCREASE" : diff < 0n ? "DECREASE" : "NONE";

        if (search.direction && search.direction !== "ALL" && direction !== search.direction) continue;
        const absDiff = diff < 0n ? -diff : diff;
        if (search.minAmount !== undefined && absDiff < BigInt(search.minAmount)) continue;
        if (search.maxAmount !== undefined && absDiff > BigInt(search.maxAmount)) continue;

        adjustedTotal += Math.abs(toSafeNumber(adj));
        outstandingTotal += toSafeNumber(rem < 0n ? -rem : rem);

        documents.push({
          id: row.id,
          documentNumber: row.documentNumber,
          walletId: row.walletId,
          walletName: walletNames.get(row.walletId) ?? "کیف پول",
          calculatedBalance: toSafeNumber(moneyFromDb(row.calculatedBalance, "calculatedBalance")),
          actualBalance: toSafeNumber(moneyFromDb(row.actualBalance, "actualBalance")),
          difference: toSafeNumber(diff),
          adjustedAmount: toSafeNumber(adj),
          remaining: toSafeNumber(rem),
          direction,
          reason: row.reason,
          status: row.status,
          note: row.note,
          date: requireDateFromDb(recDateMs, "reconciliationDate").toISOString(),
          createdAt: requireDateFromDb(row.createdAt, "createdAt").toISOString(),
          isDraft: adj === 0n && row.adjustmentTransactionId === null,
          isReversed: row.reversalTransactionId !== null,
          adjustmentTransactionId: row.adjustmentTransactionId,
          reversalTransactionId: row.reversalTransactionId,
        });
      }

      return {
        documents,
        wallets,
        totals: {
          count: documents.length,
          adjusted: adjustedTotal,
          outstanding: outstandingTotal,
        },
      };
    },

    record(input: unknown): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await requireReconciliation();
        if (denied) return denied;
        const parsed = reconciliationSchema.safeParse(input);
        if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
        const data = parsed.data;

        const overview = await walletsStore.getOverview();
        const selected = overview.wallets.find((w) => w.id === data.walletId && !w.archivedAt);
        if (!selected) return fail("این کیف پول معتبر نیست");

        const refNow = tehranCalendarDate(now());
        const recDate = data.reconciliationDate ? dateNoon(data.reconciliationDate) : todayNoon(refNow);
        if (!recDate) return invalid({ reconciliationDate: "تاریخ تطبیق معتبر نیست" });

        const calculated = BigInt(selected.balance);
        const actual = BigInt(data.actualBalance);
        const difference = reconciliationDifference(calculated, actual);
        const id = crypto.randomUUID();
        const nowMs = now().getTime();

        await driver.execute(
          `INSERT INTO "wallet_reconciliation" (
             "id", "userId", "walletId", "calculatedBalance", "actualBalance", "difference",
             "status", "reason", "adjustedAmount", "note", "reconciliationDate", "createdAt", "updatedAt"
           ) VALUES (?, ?, ?, ?, ?, ?, 'PENDING', ?, '0', ?, ?, ?, ?)`,
          [
            id,
            userId,
            selected.id,
            moneyToDb(calculated),
            moneyToDb(actual),
            moneyToDb(difference),
            data.reason ?? null,
            data.note ?? null,
            dateToDb(recDate),
            nowMs,
            nowMs,
          ],
        );
        notify("reconciliation");
        return { ok: true, data: { id } };
      });
    },

    verify(id: string): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await requireReconciliation();
        if (denied) return denied;
        const rows = await driver.query<RecRowDb>(
          `SELECT * FROM "wallet_reconciliation" WHERE "id" = ? AND "userId" = ? LIMIT 1`,
          [id, userId],
        );
        const row = rows[0];
        if (!row) return fail("این تطبیق پیدا نشد");
        if (
          row.status === "ADJUSTED" ||
          row.status === "DISMISSED" ||
          row.status === "PARTIALLY_ADJUSTED" ||
          moneyFromDb(row.adjustedAmount, "adjustedAmount") !== 0n ||
          row.adjustmentTransactionId !== null
        ) {
          return fail("این تطبیق اصلاح یا بسته شده و قابل تأیید دوباره نیست");
        }
        const nowMs = now().getTime();
        await driver.transaction([
          {
            sql: `UPDATE "wallet_reconciliation" SET "status" = 'VERIFIED', "updatedAt" = ? WHERE "id" = ? AND "userId" = ?`,
            params: [nowMs, id, userId],
          },
          {
            sql: `UPDATE "transaction" SET "verifiedAt" = ?, "updatedAt" = ?
                  WHERE "userId" = ? AND "walletId" = ? AND "deletedAt" IS NULL AND "verifiedAt" IS NULL`,
            params: [nowMs, nowMs, userId, row.walletId],
          },
        ]);
        notify("reconciliation");
        notify("transactions");
        return { ok: true };
      });
    },

    adjust(input: unknown): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await requireReconciliation();
        if (denied) return denied;
        const parsed = reconciliationAdjustSchema.safeParse(input);
        if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

        const rows = await driver.query<RecRowDb>(
          `SELECT * FROM "wallet_reconciliation" WHERE "id" = ? AND "userId" = ? LIMIT 1`,
          [parsed.data.id, userId],
        );
        const row = rows[0];
        if (!row) return fail("این تطبیق پیدا نشد");
        if (row.status === "DISMISSED") return fail("این سند بسته شده است");
        if (row.reversalTransactionId) return fail("این سند برگشت داده شده و قابل اصلاح دوباره نیست");
        if (row.status === "ADJUSTED") return fail("اختلاف این سند به طور کامل اصلاح شده است");

        const diffBig = moneyFromDb(row.difference, "difference");
        const adjBig = moneyFromDb(row.adjustedAmount, "adjustedAmount");
        const calcBig = moneyFromDb(row.calculatedBalance, "calculatedBalance");
        const outstanding = remainingAdjustment(diffBig, adjBig);
        if (outstanding === 0n) return fail("اختلافی باقی نمانده است");

        const rawAmount = parsed.data.amount;
        const requested =
          rawAmount === undefined || rawAmount === null || rawAmount === ""
            ? null
            : (() => {
                const n = parseAmountInput(rawAmount);
                return Number.isFinite(n) && Number.isInteger(n) && n > 0 ? BigInt(n) : null;
              })();
        if (rawAmount !== undefined && rawAmount !== null && rawAmount !== "" && requested === null) {
          return invalid({ amount: "مبلغ اصلاح معتبر نیست" });
        }
        const amount = clampAdjustmentAmount(requested, diffBig, adjBig);
        if (amount === null) return fail("مبلغ اصلاح معتبر نیست");

        const large = isLargeDifference(diffBig, calcBig);
        if (large && !parsed.data.acknowledgeLargeDifference) {
          return fail("اختلاف موجودی بزرگ است؛ پیش از اصلاح باید هشدار اختلاف را تأیید کنید");
        }

        const wRows = await driver.query<{ name: string }>(
          `SELECT "name" FROM "wallet" WHERE "id" = ? AND "userId" = ? LIMIT 1`,
          [row.walletId, userId],
        );
        const walletName = wRows[0]?.name ?? "کیف پول";
        const refNow = tehranCalendarDate(now());
        const docDate = row.reconciliationDate !== null ? requireDateFromDb(row.reconciliationDate, "reconciliationDate") : todayNoon(refNow);
        const documentNumber = row.documentNumber ?? (await nextDocumentNumber(docDate));
        const isIncrease = outstanding > 0n;
        const txId = crypto.randomUUID();
        const nowMs = now().getTime();

        const nextAdjusted = adjBig + (isIncrease ? amount : -amount);
        const nextRemaining = remainingAdjustment(diffBig, nextAdjusted);
        const fullyAdjusted = nextRemaining === 0n;
        const nextStatus = fullyAdjusted ? "ADJUSTED" : "PARTIALLY_ADJUSTED";

        await driver.transaction([
          {
            sql: `INSERT INTO "transaction" (
                    "id", "userId", "title", "amount", "type", "kind", "category",
                    "date", "note", "walletId", "paymentSource", "affectsCash", "affectsReports",
                    "createdAt", "updatedAt"
                  ) VALUES (?, ?, ?, ?, ?, 'ADJUSTMENT', ?, ?, ?, ?, 'OWN_WALLET', 1, 0, ?, ?)`,
            params: [
              txId,
              userId,
              `اصلاح موجودی ${walletName} (${documentNumber})`,
              moneyToDb(amount),
              isIncrease ? "INCOME" : "EXPENSE",
              isIncrease ? "income" : "other",
              dateToDb(docDate),
              `${ADJUSTMENT_REASON_LABELS[parsed.data.reason]}${row.note ? ` — ${row.note}` : ""}`,
              row.walletId,
              nowMs,
              nowMs,
            ],
          },
          {
            sql: `UPDATE "wallet_reconciliation"
                  SET "status" = ?, "reason" = ?, "adjustedAmount" = ?, "documentNumber" = ?,
                      "adjustmentTransactionId" = ?, "confirmedAt" = ?, "updatedAt" = ?
                  WHERE "id" = ? AND "userId" = ?`,
            params: [
              nextStatus,
              parsed.data.reason,
              moneyToDb(nextAdjusted),
              documentNumber,
              row.adjustmentTransactionId ?? txId,
              row.confirmedAt ?? dateToDb(docDate),
              nowMs,
              row.id,
              userId,
            ],
          },
        ]);

        const overview = await walletsStore.getOverview();
        const wallet = overview.wallets.find((w) => w.id === row.walletId);
        notify("reconciliation");
        notify("transactions");
        notify("wallets");
        return {
          ok: true,
          data: {
            documentNumber,
            transactionId: txId,
            status: nextStatus,
            adjustedAmount: toSafeNumber(nextAdjusted),
            remaining: toSafeNumber(nextRemaining),
            largeDifference: large,
            newBalance: wallet ? wallet.balance : 0,
          },
        };
      });
    },

    reverse(input: unknown): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await requireReconciliation();
        if (denied) return denied;
        const parsed = reconciliationReverseSchema.safeParse(input);
        if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

        const rows = await driver.query<RecRowDb>(
          `SELECT * FROM "wallet_reconciliation" WHERE "id" = ? AND "userId" = ? LIMIT 1`,
          [parsed.data.id, userId],
        );
        const row = rows[0];
        if (!row) return fail("این تطبیق پیدا نشد");
        if (row.reversalTransactionId) return fail("این سند قبلاً برگشت داده شده است");
        const adjBig = moneyFromDb(row.adjustedAmount, "adjustedAmount");
        if (adjBig === 0n || !row.adjustmentTransactionId) {
          return fail("فقط اصلاح تأییدشده قابل برگشت است");
        }

        const origRows = await driver.query<{ id: string; category: string }>(
          `SELECT "id", "category" FROM "transaction" WHERE "id" = ? AND "userId" = ? AND "deletedAt" IS NULL LIMIT 1`,
          [row.adjustmentTransactionId, userId],
        );
        if (!origRows[0]) return fail("تراکنش اصلاح اصلی پیدا نشد");

        const wRows = await driver.query<{ name: string }>(
          `SELECT "name" FROM "wallet" WHERE "id" = ? AND "userId" = ? LIMIT 1`,
          [row.walletId, userId],
        );
        const walletName = wRows[0]?.name ?? "کیف پول";
        const refNow = tehranCalendarDate(now());
        const docDate = row.reconciliationDate !== null ? requireDateFromDb(row.reconciliationDate, "reconciliationDate") : todayNoon(refNow);
        const revId = crypto.randomUUID();
        const nowMs = now().getTime();

        await driver.transaction([
          {
            sql: `INSERT INTO "transaction" (
                    "id", "userId", "title", "amount", "type", "kind", "category",
                    "date", "note", "walletId", "paymentSource", "affectsCash", "affectsReports",
                    "createdAt", "updatedAt"
                  ) VALUES (?, ?, ?, ?, ?, 'ADJUSTMENT', ?, ?, ?, ?, 'OWN_WALLET', 1, 0, ?, ?)`,
            params: [
              revId,
              userId,
              `برگشت اصلاح موجودی ${walletName}${row.documentNumber ? ` (${row.documentNumber})` : ""}`,
              moneyToDb(adjBig < 0n ? -adjBig : adjBig),
              adjBig > 0n ? "EXPENSE" : "INCOME",
              origRows[0].category,
              dateToDb(docDate),
              "برگشت تأییدشده اصلاح موجودی؛ تراکنش اصلی حفظ می‌شود و اثر خالص صفر است",
              row.walletId,
              nowMs,
              nowMs,
            ],
          },
          {
            sql: `UPDATE "wallet_reconciliation"
                  SET "status" = 'DISMISSED', "reversalTransactionId" = ?, "reversedAt" = ?, "updatedAt" = ?
                  WHERE "id" = ? AND "userId" = ?`,
            params: [revId, dateToDb(docDate), nowMs, row.id, userId],
          },
        ]);

        const overview = await walletsStore.getOverview();
        const wallet = overview.wallets.find((w) => w.id === row.walletId);
        notify("reconciliation");
        notify("transactions");
        notify("wallets");
        return {
          ok: true,
          data: {
            documentNumber: row.documentNumber,
            reversalTransactionId: revId,
            newBalance: wallet ? wallet.balance : 0,
          },
        };
      });
    },

    updateDraft(input: unknown): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await requireReconciliation();
        if (denied) return denied;
        const parsed = reconciliationDraftUpdateSchema.safeParse(input);
        if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
        const data = parsed.data;

        const rows = await driver.query<RecRowDb>(
          `SELECT * FROM "wallet_reconciliation" WHERE "id" = ? AND "userId" = ? LIMIT 1`,
          [data.id, userId],
        );
        const row = rows[0];
        if (!row) return fail("این سند پیدا نشد");
        if (moneyFromDb(row.adjustedAmount, "adjustedAmount") !== 0n || row.adjustmentTransactionId) {
          return fail("این سند اصلاح شده و دیگر قابل ویرایش نیست");
        }
        if (row.status === "DISMISSED" || row.reversalTransactionId) {
          return fail("این سند بسته شده و قابل ویرایش نیست");
        }

        const overview = await walletsStore.getOverview();
        const selected = overview.wallets.find((w) => w.id === row.walletId);
        if (!selected) return fail("کیف پول این سند پیدا نشد");

        const actual = BigInt(data.actualBalance);
        const calculated = BigInt(selected.balance);
        const difference = reconciliationDifference(calculated, actual);
        const recDate = data.reconciliationDate
          ? dateNoon(data.reconciliationDate)
          : requireDateFromDb(row.reconciliationDate ?? row.createdAt, "reconciliationDate");

        await driver.execute(
          `UPDATE "wallet_reconciliation"
           SET "actualBalance" = ?, "calculatedBalance" = ?, "difference" = ?,
               "reconciliationDate" = ?, "reason" = ?, "note" = ?, "updatedAt" = ?
           WHERE "id" = ? AND "userId" = ?`,
          [
            moneyToDb(actual),
            moneyToDb(calculated),
            moneyToDb(difference),
            recDate ? dateToDb(recDate) : row.reconciliationDate,
            data.reason ?? row.reason,
            data.note ?? null,
            now().getTime(),
            row.id,
            userId,
          ],
        );
        notify("reconciliation");
        return { ok: true, data: { difference: toSafeNumber(difference) } };
      });
    },

    deleteDraft(id: string): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await requireReconciliation();
        if (denied) return denied;
        const parsed = reconciliationDraftDeleteSchema.safeParse({ id });
        if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

        const rows = await driver.query<RecRowDb>(
          `SELECT * FROM "wallet_reconciliation" WHERE "id" = ? AND "userId" = ? LIMIT 1`,
          [parsed.data.id, userId],
        );
        const row = rows[0];
        if (!row) return fail("این سند پیدا نشد");
        if (moneyFromDb(row.adjustedAmount, "adjustedAmount") !== 0n || row.adjustmentTransactionId) {
          return fail("سند اصلاح‌شده هرگز حذف نمی‌شود؛ از برگشت اصلاح استفاده کنید");
        }
        if (row.reversalTransactionId) {
          return fail("این سند برگشت داده شده و قابل حذف نیست");
        }
        await driver.execute(`DELETE FROM "wallet_reconciliation" WHERE "id" = ? AND "userId" = ?`, [
          row.id,
          userId,
        ]);
        notify("reconciliation");
        return { ok: true };
      });
    },

    dismiss(id: string): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await requireReconciliation();
        if (denied) return denied;
        const rows = await driver.query<RecRowDb>(
          `SELECT * FROM "wallet_reconciliation" WHERE "id" = ? AND "userId" = ? LIMIT 1`,
          [id, userId],
        );
        const row = rows[0];
        if (!row) return fail("این تطبیق پیدا نشد");
        if (row.status === "ADJUSTED" || row.status === "DISMISSED") {
          return fail("این تطبیق قبلاً بسته شده است");
        }
        if (moneyFromDb(row.adjustedAmount, "adjustedAmount") !== 0n || row.adjustmentTransactionId) {
          return fail("این سند اصلاح دارد؛ برای برگشت آن از گزینه برگشت اصلاح استفاده کنید");
        }
        await driver.execute(
          `UPDATE "wallet_reconciliation" SET "status" = 'DISMISSED', "updatedAt" = ? WHERE "id" = ? AND "userId" = ?`,
          [now().getTime(), id, userId],
        );
        notify("reconciliation");
        return { ok: true };
      });
    },

    verifyTransaction(input: unknown): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await requireReconciliation();
        if (denied) return denied;
        const parsed = transactionVerifySchema.safeParse(input);
        if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
        const rows = await driver.query<{ id: string; verifiedAt: number | null }>(
          `SELECT "id", "verifiedAt" FROM "transaction" WHERE "id" = ? AND "userId" = ? AND "deletedAt" IS NULL LIMIT 1`,
          [parsed.data.id, userId],
        );
        if (!rows[0]) return fail("این تراکنش پیدا نشد");
        const nowMs = now().getTime();
        await driver.execute(
          `UPDATE "transaction" SET "verifiedAt" = ?, "updatedAt" = ? WHERE "id" = ? AND "userId" = ?`,
          [rows[0].verifiedAt ?? nowMs, nowMs, rows[0].id, userId],
        );
        notify("reconciliation");
        notify("transactions");
        return { ok: true };
      });
    },
  };
}

export type LocalReconciliationStore = ReturnType<typeof createLocalReconciliationStore>;
