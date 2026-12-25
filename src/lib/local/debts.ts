import { parseDateInput, tehranCalendarDate } from "@/lib/format";
import {
  debtDisplayStatus,
  debtRemaining,
  netDebtPosition,
  netWorth,
  statusAfterPayment,
  toBigInt,
  toSafeNumber,
  type DebtDisplayStatus,
} from "@/lib/ledger";
import type { Entitlements } from "@/lib/plan-defs";
import {
  debtPaymentSchema,
  debtSchema,
  fieldErrorsOf,
  type ActionResult,
} from "@/lib/validations";
import { boolFromDb, dateToDb, moneyFromDb, moneyToDb, optDateFromDb, requireDateFromDb } from "./codec";
import { LOCAL_USER_ID } from "./tables";
import type { SqlDriver, SqlRow } from "./types";
import { createLocalWalletsStore } from "./wallets";

export interface LocalDebtDto {
  id: string;
  type: "PAYABLE" | "RECEIVABLE";
  title: string;
  amount: number;
  paidAmount: number;
  remaining: number;
  personName: string;
  personType: string;
  status: DebtDisplayStatus;
  storedStatus: string;
  createdDate: string;
  dueDate: string | null;
  description: string | null;
  walletId: string | null;
  walletName: string | null;
  attachmentName: string | null;
  attachmentUrl: string | null;
  paymentCount: number;
  lastPaymentDate: string | null;
}

export interface LocalDebtOverviewDto {
  debts: LocalDebtDto[];
  summary: {
    totalPayable: number;
    totalReceivable: number;
    overdueCount: number;
    openCount: number;
    netPosition: number;
  };
  wallets: { id: string; name: string }[];
}

interface DebtRowDb extends SqlRow {
  id: string;
  type: string;
  title: string;
  amount: string;
  paidAmount: string;
  personName: string;
  personType: string;
  description: string | null;
  status: string;
  createdDate: number;
  dueDate: number | null;
  walletId: string | null;
  attachmentName: string | null;
  attachmentUrl: string | null;
  cancelledAt: number | null;
}

interface DebtPaymentRowDb extends SqlRow {
  id: string;
  debtId: string;
  amount: string;
  date: number;
  walletId: string | null;
  transactionId: string | null;
  note: string | null;
  reversedAt: number | null;
}

export interface LocalDebtsStoreOptions {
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

export function createLocalDebtsStore(options: LocalDebtsStoreOptions) {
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

  async function ownedActiveWallet(walletId: string): Promise<boolean> {
    const rows = await driver.query<{ id: string }>(
      `SELECT "id" FROM "wallet"
       WHERE "id" = ? AND "userId" = ? AND "deletedAt" IS NULL AND "archivedAt" IS NULL LIMIT 1`,
      [walletId, userId],
    );
    return Boolean(rows[0]);
  }

  function mapDebt(
    row: DebtRowDb,
    walletNames: Map<string, string>,
    payments: DebtPaymentRowDb[],
    refNow: Date,
  ): LocalDebtDto {
    const amountBig = moneyFromDb(row.amount, "amount");
    const paidBig = moneyFromDb(row.paidAmount, "paidAmount");
    const dueDate = optDateFromDb(row.dueDate, "dueDate");
    const cancelledAt = optDateFromDb(row.cancelledAt, "cancelledAt");
    const active = payments.filter((p) => p.reversedAt === null);
    active.sort((a, b) => b.date - a.date);
    return {
      id: row.id,
      type: row.type as "PAYABLE" | "RECEIVABLE",
      title: row.title,
      amount: toSafeNumber(amountBig),
      paidAmount: toSafeNumber(paidBig),
      remaining: toSafeNumber(debtRemaining(amountBig, paidBig)),
      personName: row.personName,
      personType: row.personType,
      status: debtDisplayStatus(
        { amount: amountBig, paidAmount: paidBig, status: row.status, dueDate, cancelledAt },
        refNow,
      ),
      storedStatus: row.status,
      createdDate: requireDateFromDb(row.createdDate, "createdDate").toISOString(),
      dueDate: dueDate ? dueDate.toISOString() : null,
      description: row.description,
      walletId: row.walletId,
      walletName: row.walletId ? (walletNames.get(row.walletId) ?? null) : null,
      attachmentName: row.attachmentName,
      attachmentUrl: row.attachmentUrl,
      paymentCount: active.length,
      lastPaymentDate: active[0] ? requireDateFromDb(active[0].date, "date").toISOString() : null,
    };
  }

  async function settleDebt(
    input: unknown,
    expectedType: "PAYABLE" | "RECEIVABLE",
  ): Promise<ActionResult> {
    return serialize(async () => {
      const parsed = debtPaymentSchema.safeParse(input);
      if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
      const data = parsed.data;

      const ent = await resolveEntitlements();
      const allowed = expectedType === "PAYABLE" ? ent.debts : ent.receivables;
      if (!allowed) {
        return fail(
          expectedType === "PAYABLE"
            ? "ثبت پرداخت بدهی مخصوص اشتراک حرفه‌ای است"
            : "ثبت وصول طلب مخصوص اشتراک حرفه‌ای است",
        );
      }

      const rows = await driver.query<DebtRowDb>(
        `SELECT * FROM "debt" WHERE "id" = ? AND "userId" = ? LIMIT 1`,
        [data.debtId, userId],
      );
      const debt = rows[0];
      if (!debt) return fail("این بدهی پیدا نشد");
      if (debt.type !== expectedType) {
        return fail("نوع این بدهی با عملیات انتخاب‌شده هم‌خوانی ندارد");
      }
      if (debt.cancelledAt !== null || debt.status === "CANCELLED") {
        return fail("این بدهی لغو شده است");
      }

      const debtAmount = moneyFromDb(debt.amount, "amount");
      const debtPaid = moneyFromDb(debt.paidAmount, "paidAmount");
      const remaining = debtRemaining(debtAmount, debtPaid);
      if (remaining <= 0n) return fail("این بدهی قبلاً تسویه شده است");

      const amount = BigInt(data.amount);
      if (amount > remaining) return fail("مبلغ واردشده از باقی‌مانده بدهی بیشتر است");

      if (data.walletId && !(await ownedActiveWallet(data.walletId))) {
        return fail("کیف پول انتخاب‌شده معتبر نیست");
      }
      const date = dateNoon(data.date);
      if (!date) return invalid({ date: "تاریخ معتبر نیست" });

      const nextPaid = debtPaid + amount;
      const nextStatus = statusAfterPayment(debtAmount, nextPaid);
      const isPayable = expectedType === "PAYABLE";
      const txId = crypto.randomUUID();
      const payId = crypto.randomUUID();
      const nowMs = now().getTime();

      await driver.transaction([
        {
          sql: `UPDATE "debt" SET "paidAmount" = ?, "status" = ?, "updatedAt" = ? WHERE "id" = ? AND "userId" = ?`,
          params: [moneyToDb(nextPaid), nextStatus, nowMs, debt.id, userId],
        },
        {
          sql: `INSERT INTO "transaction" (
                  "id", "userId", "title", "amount", "type", "kind", "category",
                  "date", "note", "walletId", "linkedDebtId", "paymentSource",
                  "affectsCash", "affectsReports", "createdAt", "updatedAt"
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`,
          params: [
            txId,
            userId,
            isPayable ? `پرداخت بدهی ${debt.title}` : `وصول طلب ${debt.title}`,
            moneyToDb(amount),
            isPayable ? "EXPENSE" : "INCOME",
            isPayable ? "DEBT_REPAYMENT" : "RECEIVABLE_COLLECTION",
            isPayable ? "other" : "income",
            dateToDb(date),
            data.note ?? "تسویه بدهی/طلب؛ در گزارش درآمد و هزینه محاسبه نمی‌شود",
            data.walletId ?? null,
            debt.id,
            data.walletId ? "OWN_WALLET" : "OTHER",
            nowMs,
            nowMs,
          ],
        },
        {
          sql: `INSERT INTO "debt_payment" (
                  "id", "userId", "debtId", "amount", "date", "walletId", "transactionId", "note", "createdAt"
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          params: [
            payId,
            userId,
            debt.id,
            moneyToDb(amount),
            dateToDb(date),
            data.walletId ?? null,
            txId,
            data.note ?? null,
            nowMs,
          ],
        },
      ]);
      notify("debts");
      notify("transactions");
      notify("wallets");
      return { ok: true };
    });
  }

  return {
    async list(
      filters: { type?: "PAYABLE" | "RECEIVABLE"; status?: string; q?: string } = {},
    ): Promise<LocalDebtOverviewDto> {
      const refNow = tehranCalendarDate(now());
      const [debts, payments, walletOptions, allWallets] = await Promise.all([
        driver.query<DebtRowDb>(
          `SELECT * FROM "debt" WHERE "userId" = ?
           ORDER BY "status" ASC, "dueDate" ASC, "createdDate" DESC`,
          [userId],
        ),
        driver.query<DebtPaymentRowDb>(
          `SELECT * FROM "debt_payment" WHERE "userId" = ?`,
          [userId],
        ),
        walletsStore.getOptions(),
        driver.query<{ id: string; name: string }>(
          `SELECT "id", "name" FROM "wallet" WHERE "userId" = ?`,
          [userId],
        ),
      ]);

      const walletNames = new Map(allWallets.map((w) => [w.id, w.name]));
      const payByDebt = new Map<string, DebtPaymentRowDb[]>();
      for (const p of payments) {
        const list = payByDebt.get(p.debtId) ?? [];
        list.push(p);
        payByDebt.set(p.debtId, list);
      }

      let scoped = debts;
      if (filters.type) scoped = scoped.filter((d) => d.type === filters.type);
      if (filters.q) {
        const needle = filters.q.toLowerCase();
        scoped = scoped.filter(
          (d) =>
            d.title.toLowerCase().includes(needle) ||
            d.personName.toLowerCase().includes(needle) ||
            (d.description ?? "").toLowerCase().includes(needle),
        );
      }

      const mapped = scoped.map((d) => mapDebt(d, walletNames, payByDebt.get(d.id) ?? [], refNow));
      const filtered = filters.status ? mapped.filter((d) => d.status === filters.status) : mapped;

      const payable = mapped
        .filter((d) => d.type === "PAYABLE" && d.status !== "CANCELLED")
        .reduce((total, d) => total + d.remaining, 0);
      const receivable = mapped
        .filter((d) => d.type === "RECEIVABLE" && d.status !== "CANCELLED")
        .reduce((total, d) => total + d.remaining, 0);

      return {
        debts: filtered,
        summary: {
          totalPayable: payable,
          totalReceivable: receivable,
          overdueCount: mapped.filter((d) => d.status === "OVERDUE").length,
          openCount: mapped.filter(
            (d) => d.status === "UNPAID" || d.status === "PARTIALLY_PAID" || d.status === "OVERDUE",
          ).length,
          netPosition: toSafeNumber(netDebtPosition(receivable, payable)),
        },
        wallets: walletOptions.map((w) => ({ id: w.id, name: w.name })),
      };
    },

    async getDetail(debtId: string) {
      const refNow = tehranCalendarDate(now());
      const [rows, payments, txs, walletOptions, allWallets] = await Promise.all([
        driver.query<DebtRowDb>(`SELECT * FROM "debt" WHERE "id" = ? AND "userId" = ? LIMIT 1`, [
          debtId,
          userId,
        ]),
        driver.query<DebtPaymentRowDb>(
          `SELECT * FROM "debt_payment" WHERE "debtId" = ? AND "userId" = ? ORDER BY "date" DESC`,
          [debtId, userId],
        ),
        driver.query<SqlRow>(
          `SELECT "id", "title", "amount", "date", "type", "kind", "affectsCash", "deletedAt"
           FROM "transaction" WHERE "linkedDebtId" = ? AND "userId" = ? ORDER BY "date" DESC`,
          [debtId, userId],
        ),
        walletsStore.getOptions(),
        driver.query<{ id: string; name: string }>(
          `SELECT "id", "name" FROM "wallet" WHERE "userId" = ?`,
          [userId],
        ),
      ]);
      const debt = rows[0];
      if (!debt) return null;
      const walletNames = new Map(allWallets.map((w) => [w.id, w.name]));

      return {
        debt: mapDebt(debt, walletNames, payments, refNow),
        payments: payments.map((p) => ({
          id: p.id,
          amount: toSafeNumber(moneyFromDb(p.amount, "amount")),
          date: requireDateFromDb(p.date, "date").toISOString(),
          walletId: p.walletId,
          walletName: p.walletId ? (walletNames.get(p.walletId) ?? null) : null,
          transactionId: p.transactionId,
          note: p.note,
          reversedAt: optDateFromDb(p.reversedAt, "reversedAt")?.toISOString() ?? null,
        })),
        linkedTransactions: txs.map((t) => ({
          id: String(t.id),
          title: String(t.title),
          amount: toSafeNumber(moneyFromDb(t.amount ?? "0", "amount")),
          date: requireDateFromDb(t.date, "date").toISOString(),
          type: String(t.type),
          kind: String(t.kind),
          affectsCash: boolFromDb(t.affectsCash ?? 1, "affectsCash"),
          deletedAt: optDateFromDb(t.deletedAt, "deletedAt")?.toISOString() ?? null,
        })),
        wallets: walletOptions.map((w) => ({ id: w.id, name: w.name })),
      };
    },

    async getNetWorthOverview() {
      const refNow = tehranCalendarDate(now());
      const [walletData, debts, investments] = await Promise.all([
        walletsStore.getOverview(),
        driver.query<DebtRowDb>(
          `SELECT "type", "amount", "paidAmount", "status", "dueDate", "cancelledAt"
           FROM "debt" WHERE "userId" = ? AND "status" <> 'CANCELLED'`,
          [userId],
        ),
        driver.query<{ currentValue: string }>(
          `SELECT "currentValue" FROM "investment" WHERE "userId" = ?`,
          [userId],
        ),
      ]);

      let receivables = 0n;
      let payables = 0n;
      let receivableCount = 0;
      let payableCount = 0;
      let overdueCount = 0;

      for (const d of debts) {
        const amount = moneyFromDb(d.amount, "amount");
        const paidAmount = moneyFromDb(d.paidAmount, "paidAmount");
        const dueDate = optDateFromDb(d.dueDate, "dueDate");
        const cancelledAt = optDateFromDb(d.cancelledAt, "cancelledAt");
        const status = debtDisplayStatus({ amount, paidAmount, status: d.status, dueDate, cancelledAt }, refNow);
        if (status === "PAID" || status === "CANCELLED") continue;
        const remaining = debtRemaining(amount, paidAmount);
        if (remaining <= 0n) continue;
        if (d.type === "RECEIVABLE") {
          receivables += remaining;
          receivableCount += 1;
        } else {
          payables += remaining;
          payableCount += 1;
        }
        if (status === "OVERDUE") overdueCount += 1;
      }

      const investmentsValue = investments.reduce(
        (acc, i) => acc + moneyFromDb(i.currentValue, "currentValue"),
        0n,
      );
      const investmentWallets = toBigInt(walletData.totalInvestments);
      const creditCardLiabilities = toBigInt(walletData.totalLiabilities);
      const totalLiabilities = payables + creditCardLiabilities;
      const total = netWorth({
        cash: walletData.totalCash,
        investments: investmentsValue + investmentWallets,
        receivables,
        payables: totalLiabilities,
      });

      return {
        totalCash: walletData.totalCash,
        unassignedCash: walletData.unassignedCash,
        investments: toSafeNumber(investmentsValue),
        investmentWallets: toSafeNumber(investmentWallets),
        creditCardLiabilities: toSafeNumber(creditCardLiabilities),
        totalAssets: walletData.totalAssets + toSafeNumber(investmentsValue),
        totalLiabilities: toSafeNumber(totalLiabilities),
        receivables: toSafeNumber(receivables),
        payables: toSafeNumber(payables),
        netPosition: toSafeNumber(netDebtPosition(receivables, payables)),
        netWorth: toSafeNumber(total),
        wallets: walletData.wallets,
        receivableCount,
        payableCount,
        overdueCount,
      };
    },

    createDebt(input: unknown): Promise<ActionResult> {
      return serialize(async () => {
        const parsed = debtSchema.safeParse(input);
        if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
        const data = parsed.data;

        const ent = await resolveEntitlements();
        const allowed = data.type === "PAYABLE" ? ent.debts : ent.receivables;
        if (!allowed) {
          return fail(
            data.type === "PAYABLE"
              ? "مدیریت بدهی مخصوص اشتراک حرفه‌ای است"
              : "مدیریت طلب مخصوص اشتراک حرفه‌ای است",
          );
        }

        const createdDate = dateNoon(data.createdDate);
        if (!createdDate) return invalid({ createdDate: "تاریخ ثبت معتبر نیست" });
        const dueDate = data.dueDate ? dateNoon(data.dueDate) : null;
        if (data.dueDate && !dueDate) return invalid({ dueDate: "تاریخ سررسید معتبر نیست" });
        if (data.walletId && !(await ownedActiveWallet(data.walletId))) {
          return fail("کیف پول انتخاب‌شده معتبر نیست");
        }

        const amountStr = moneyToDb(BigInt(data.amount));
        const cashMovement = data.cashMovement ?? "NONE";
        const hasCashMovement =
          (data.type === "PAYABLE" && cashMovement === "RECEIVE") ||
          (data.type === "RECEIVABLE" && cashMovement === "PAY");

        const debtId = crypto.randomUUID();
        const nowMs = now().getTime();
        const stmts = [
          {
            sql: `INSERT INTO "debt" (
                    "id", "userId", "type", "title", "amount", "paidAmount",
                    "personName", "personType", "description", "status",
                    "createdDate", "dueDate", "walletId", "attachmentName", "attachmentUrl",
                    "createdAt", "updatedAt"
                  ) VALUES (?, ?, ?, ?, ?, '0', ?, ?, ?, 'UNPAID', ?, ?, ?, ?, ?, ?, ?)`,
            params: [
              debtId,
              userId,
              data.type,
              data.title,
              amountStr,
              data.personName,
              data.personType ?? "PERSON",
              data.description ?? null,
              dateToDb(createdDate),
              dueDate ? dateToDb(dueDate) : null,
              data.walletId ?? null,
              data.attachmentName ?? null,
              data.attachmentUrl ?? null,
              nowMs,
              nowMs,
            ],
          },
        ];

        if (hasCashMovement) {
          const isReceiving = data.type === "PAYABLE";
          stmts.push({
            sql: `INSERT INTO "transaction" (
                    "id", "userId", "title", "amount", "type", "kind", "category",
                    "date", "note", "walletId", "linkedDebtId", "paymentSource",
                    "affectsCash", "affectsReports", "createdAt", "updatedAt"
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`,
            params: [
              crypto.randomUUID(),
              userId,
              isReceiving ? `دریافت ${data.title}` : `پرداخت ${data.title}`,
              amountStr,
              isReceiving ? "INCOME" : "EXPENSE",
              isReceiving ? "DEBT_RECEIVED" : "DEBT_GIVEN",
              isReceiving ? "income" : "other",
              dateToDb(createdDate),
              "جریان نقدی اصلی بدهی/طلب؛ در درآمد و هزینه گزارش نمی‌شود",
              data.walletId ?? null,
              debtId,
              data.walletId ? "OWN_WALLET" : "OTHER",
              nowMs,
              nowMs,
            ],
          });
        }
        await driver.transaction(stmts);
        notify("debts");
        if (hasCashMovement) {
          notify("transactions");
          notify("wallets");
        }
        return { ok: true, data: { id: debtId } };
      });
    },

    updateDebt(id: string, input: unknown): Promise<ActionResult> {
      return serialize(async () => {
        const parsed = debtSchema.safeParse(input);
        if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
        const data = parsed.data;

        const rows = await driver.query<DebtRowDb>(
          `SELECT * FROM "debt" WHERE "id" = ? AND "userId" = ? LIMIT 1`,
          [id, userId],
        );
        const existing = rows[0];
        if (!existing) return fail("این بدهی پیدا نشد");
        if (existing.cancelledAt !== null || existing.status === "CANCELLED") {
          return fail("بدهی لغو‌شده قابل ویرایش نیست");
        }

        const ent = await resolveEntitlements();
        const allowed = data.type === "PAYABLE" ? ent.debts : ent.receivables;
        if (!allowed) return fail("ویرایش این مورد مخصوص اشتراک حرفه‌ای است");
        if (data.type !== existing.type) {
          return fail("نوع بدهی/طلب پس از ثبت قابل تغییر نیست");
        }

        const createdDate = dateNoon(data.createdDate);
        if (!createdDate) return invalid({ createdDate: "تاریخ ثبت معتبر نیست" });
        const dueDate = data.dueDate ? dateNoon(data.dueDate) : null;
        if (data.dueDate && !dueDate) return invalid({ dueDate: "تاریخ سررسید معتبر نیست" });

        const amountBig = BigInt(data.amount);
        const paidBig = moneyFromDb(existing.paidAmount, "paidAmount");
        if (amountBig < paidBig) return fail("مبلغ جدید از مبلغ پرداخت‌شده کمتر است");
        if (data.walletId && !(await ownedActiveWallet(data.walletId))) {
          return fail("کیف پول انتخاب‌شده معتبر نیست");
        }

        await driver.execute(
          `UPDATE "debt"
           SET "title" = ?, "amount" = ?, "personName" = ?, "personType" = ?,
               "description" = ?, "createdDate" = ?, "dueDate" = ?, "walletId" = ?,
               "attachmentName" = ?, "attachmentUrl" = ?, "status" = ?, "updatedAt" = ?
           WHERE "id" = ? AND "userId" = ?`,
          [
            data.title,
            moneyToDb(amountBig),
            data.personName,
            data.personType ?? existing.personType,
            data.description ?? null,
            dateToDb(createdDate),
            dueDate ? dateToDb(dueDate) : null,
            data.walletId ?? null,
            data.attachmentName ?? null,
            data.attachmentUrl ?? null,
            statusAfterPayment(amountBig, paidBig),
            now().getTime(),
            id,
            userId,
          ],
        );
        notify("debts");
        return { ok: true };
      });
    },

    cancelDebt(id: string): Promise<ActionResult> {
      return serialize(async () => {
        const rows = await driver.query<DebtRowDb>(
          `SELECT * FROM "debt" WHERE "id" = ? AND "userId" = ? LIMIT 1`,
          [id, userId],
        );
        const debt = rows[0];
        if (!debt) return fail("این بدهی پیدا نشد");
        if (debt.cancelledAt !== null || debt.status === "CANCELLED") {
          return fail("این بدهی قبلاً لغو شده است");
        }
        const ent = await resolveEntitlements();
        const allowed = debt.type === "PAYABLE" ? ent.debts : ent.receivables;
        if (!allowed) return fail("لغو این مورد مخصوص اشتراک حرفه‌ای است");

        const activePayments = await driver.query<{ id: string }>(
          `SELECT "id" FROM "debt_payment" WHERE "debtId" = ? AND "reversedAt" IS NULL LIMIT 1`,
          [id],
        );
        if (activePayments[0] || moneyFromDb(debt.paidAmount, "paidAmount") > 0n) {
          return fail("بدهی دارای پرداخت ثبت‌شده را نمی‌توان لغو کرد؛ ابتدا پرداخت‌ها را برگشت بزنید");
        }
        const nowMs = now().getTime();
        await driver.execute(
          `UPDATE "debt" SET "status" = 'CANCELLED', "cancelledAt" = ?, "updatedAt" = ? WHERE "id" = ? AND "userId" = ?`,
          [nowMs, nowMs, id, userId],
        );
        notify("debts");
        return { ok: true };
      });
    },

    payDebt(input: unknown): Promise<ActionResult> {
      return settleDebt(input, "PAYABLE");
    },

    collectReceivable(input: unknown): Promise<ActionResult> {
      return settleDebt(input, "RECEIVABLE");
    },

    reverseDebtPayment(paymentId: string): Promise<ActionResult> {
      return serialize(async () => {
        const pRows = await driver.query<DebtPaymentRowDb>(
          `SELECT * FROM "debt_payment" WHERE "id" = ? AND "userId" = ? LIMIT 1`,
          [paymentId, userId],
        );
        const payment = pRows[0];
        if (!payment) return fail("این پرداخت پیدا نشد");
        if (payment.reversedAt !== null) return fail("این پرداخت قبلاً برگشت خورده است");

        const dRows = await driver.query<DebtRowDb>(
          `SELECT * FROM "debt" WHERE "id" = ? AND "userId" = ? LIMIT 1`,
          [payment.debtId, userId],
        );
        const debt = dRows[0];
        if (!debt) return fail("این پرداخت پیدا نشد");

        const ent = await resolveEntitlements();
        const allowed = debt.type === "PAYABLE" ? ent.debts : ent.receivables;
        if (!allowed) return fail("برگشت این پرداخت مخصوص اشتراک حرفه‌ای است");

        const debtAmt = moneyFromDb(debt.amount, "amount");
        const curPaid = moneyFromDb(debt.paidAmount, "paidAmount");
        const payAmt = moneyFromDb(payment.amount, "amount");
        const nextPaid = curPaid > payAmt ? curPaid - payAmt : 0n;
        const nowMs = now().getTime();

        const stmts = [
          {
            sql: `UPDATE "debt" SET "paidAmount" = ?, "status" = ?, "updatedAt" = ? WHERE "id" = ? AND "userId" = ?`,
            params: [moneyToDb(nextPaid), statusAfterPayment(debtAmt, nextPaid), nowMs, debt.id, userId],
          },
          {
            sql: `UPDATE "debt_payment" SET "reversedAt" = ? WHERE "id" = ? AND "userId" = ?`,
            params: [nowMs, payment.id, userId],
          },
        ];
        if (payment.transactionId) {
          stmts.push({
            sql: `UPDATE "transaction" SET "deletedAt" = ?, "updatedAt" = ? WHERE "id" = ? AND "userId" = ? AND "deletedAt" IS NULL`,
            params: [nowMs, nowMs, payment.transactionId, userId],
          });
        }
        await driver.transaction(stmts);
        notify("debts");
        notify("transactions");
        notify("wallets");
        return { ok: true };
      });
    },
  };
}

export type LocalDebtsStore = ReturnType<typeof createLocalDebtsStore>;
