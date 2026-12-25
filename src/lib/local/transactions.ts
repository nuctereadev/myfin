import { PAGE_SIZE } from "@/lib/constants";
import { currentMonthSlot, lastJalaliMonths } from "@/lib/finance";
import { parseDateInput, tehranCalendarDate } from "@/lib/format";
import { endOfJalaliMonth, startOfJalaliMonth, toJalali } from "@/lib/jalali";
import { debtRemaining, statusAfterPayment, walletCanGoNegative } from "@/lib/ledger";
import {
  fieldErrorsOf,
  transactionSchema,
  type ActionResult,
} from "@/lib/validations";
import {
  getLocalCategoryMap,
  getLocalCategoryOptions,
  isAllowedCategoryKey,
  resolveCategory,
} from "./categories";
import { LOCAL_USER_ID } from "./tables";
import {
  boolFromDb,
  boolToDb,
  dateFromDb,
  dateToDb,
  moneyFromDb,
  moneyToDb,
} from "./codec";
import {
  DbError,
  type SqlDriver,
  type SqlParams,
  type SqlRow,
  type SqlValue,
  type Statement,
} from "./types";

/* -------------------------------------------------------------------------- */
/* DTOs (identical to the server data layer)                                   */
/* -------------------------------------------------------------------------- */

export type RangeKey = "month" | "3m" | "year" | "all";

export interface TransactionFilters {
  q?: string;
  category?: string;
  range?: RangeKey;
  page?: number;
}

export interface TransactionDto {
  id: string;
  title: string;
  amount: number;
  type: "INCOME" | "EXPENSE";
  category: string;
  categoryLabel: string;
  categoryColor: string;
  categoryIcon: string;
  budgetId: string | null;
  date: string;
  /** Moment the transaction was recorded; its local time is the transaction clock. */
  createdAt: string;
  note: string | null;
  kind?: string;
  paymentSource?: string;
  walletName?: string | null;
  affectsCash?: boolean;
  affectsReports?: boolean;
}

export interface TransactionListResult {
  rows: TransactionDto[];
  total: number;
  page: number;
  pageCount: number;
}

export interface TransactionEntitlements {
  advancedTransactionTypes: boolean;
  multipleWallets: boolean;
  thirdPartyPurchases: boolean;
}

/** Fail-closed default until the signed Pro licence is wired in Phase 6. */
export const DEFAULT_TRANSACTION_ENTITLEMENTS: TransactionEntitlements = {
  advancedTransactionTypes: false,
  multipleWallets: false,
  thirdPartyPurchases: false,
};

export type TransactionChangeType = "created" | "updated" | "deleted";

export interface TransactionChange {
  type: TransactionChangeType;
  id: string;
}

export interface LocalActivityEntry {
  userId: string;
  actorId: string;
  actorEmail: string | null;
  action: "transaction.created" | "transaction.updated" | "transaction.deleted";
  targetType: "transaction";
  targetId: string;
  before?: unknown;
  after?: unknown;
  note?: string;
}

export interface LocalTransactionsOptions {
  driver: SqlDriver;
  now?: () => Date;
  entitlements?: TransactionEntitlements;
  /** Audit-log sink. The local schema has no audit_log table yet. */
  logActivity?: (entry: LocalActivityEntry) => Promise<void> | void;
  onChange?: (change: TransactionChange) => void;
}

export interface TransactionCallOptions {
  entitlements?: TransactionEntitlements;
}

export interface LocalTransactions {
  getTransactions(
    userId: string,
    filters?: TransactionFilters,
  ): Promise<TransactionListResult>;
  createTransaction(
    input: unknown,
    options?: TransactionCallOptions,
  ): Promise<ActionResult>;
  updateTransaction(
    id: string,
    input: unknown,
    options?: TransactionCallOptions,
  ): Promise<ActionResult>;
  deleteTransaction(id: string): Promise<ActionResult>;
  /** Live wallet balance (initial + cash transactions + transfers). */
  getWalletBalance(userId: string, walletId: string): Promise<bigint | null>;
}

/* -------------------------------------------------------------------------- */
/* Rows and domain helpers                                                     */
/* -------------------------------------------------------------------------- */

interface TransactionRow extends SqlRow {
  id: string;
  title: string;
  amount: string;
  type: string;
  kind: string;
  category: string;
  date: number;
  note: string | null;
  paymentId: string | null;
  budgetId: string | null;
  paymentSource: string;
  walletId: string | null;
  bankCardId: string | null;
  linkedDebtId: string | null;
  affectsCash: number;
  affectsReports: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  walletName: string | null;
}

interface WalletRow extends SqlRow {
  name: string;
  type: string;
  allowNegative: number;
  initialBalance: string;
}

interface PaymentRow extends SqlRow {
  id: string;
  amount: string;
  paidAmount: string;
}

interface DebtRow extends SqlRow {
  id: string;
  amount: string;
  paidAmount: string;
  status: string;
  personName: string | null;
  cancelledAt: number | null;
}

function requireDate(value: SqlValue, column: string): Date {
  const date = dateFromDb(value, column);
  if (!date) {
    throw new DbError("invalid_date", `Missing date in column ${column}`);
  }
  return date;
}

function toRecord(row: TransactionRow): {
  id: string;
  title: string;
  amount: bigint;
  type: string;
  kind: string;
  category: string;
  date: Date;
  note: string | null;
  paymentId: string | null;
  budgetId: string | null;
  paymentSource: string;
  walletId: string | null;
  bankCardId: string | null;
  linkedDebtId: string | null;
  affectsCash: boolean;
  affectsReports: boolean;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
} {
  return {
    id: row.id,
    title: row.title,
    amount: moneyFromDb(row.amount, "amount"),
    type: row.type,
    kind: row.kind,
    category: row.category,
    date: requireDate(row.date, "date"),
    note: row.note,
    paymentId: row.paymentId,
    budgetId: row.budgetId,
    paymentSource: row.paymentSource,
    walletId: row.walletId,
    bankCardId: row.bankCardId,
    linkedDebtId: row.linkedDebtId,
    affectsCash: boolFromDb(row.affectsCash, "affectsCash"),
    affectsReports: boolFromDb(row.affectsReports, "affectsReports"),
    createdAt: requireDate(row.createdAt, "createdAt"),
    updatedAt: requireDate(row.updatedAt, "updatedAt"),
    deletedAt: dateFromDb(row.deletedAt, "deletedAt"),
  };
}

type TransactionRecord = ReturnType<typeof toRecord>;

const SYSTEM_TRANSACTION_KINDS = new Set([
  "TRANSFER",
  "DEBT_GIVEN",
  "DEBT_RECEIVED",
  "DEBT_REPAYMENT",
  "RECEIVABLE_COLLECTION",
  "ADJUSTMENT",
]);

const DIRECT_TRANSACTION_KINDS = new Set([
  "INCOME",
  "EXPENSE",
  "REFUND",
  "THIRD_PARTY_PURCHASE",
]);

function invalid(fieldErrors: Record<string, string>): ActionResult {
  return { ok: false, error: "اطلاعات وارد شده معتبر نیست", fieldErrors };
}

function failure(message: string): ActionResult {
  return { ok: false, error: message };
}

function newId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === "function") {
    return cryptoApi.randomUUID();
  }
  return `loc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function advancedTransactionRequested(data: {
  kind?: string;
  paymentSource?: string;
  walletId?: string;
  bankCardId?: string;
  personName?: string;
  createDebt?: boolean;
}): boolean {
  return Boolean(
    data.walletId ||
      data.bankCardId ||
      data.personName ||
      data.createDebt ||
      (data.paymentSource && data.paymentSource !== "OWN_WALLET") ||
      (data.kind && data.kind !== "INCOME" && data.kind !== "EXPENSE"),
  );
}

function isThirdPartySource(source: string, kind?: string): boolean {
  return (
    source === "THIRD_PARTY" ||
    source === "BORROWED" ||
    kind === "THIRD_PARTY_PURCHASE"
  );
}

function ledgerKindFor(input: {
  type: "INCOME" | "EXPENSE";
  kind?: string;
  paymentSource: string;
}): { kind: string; affectsCash: boolean } | { error: string } {
  if (input.kind && !DIRECT_TRANSACTION_KINDS.has(input.kind)) {
    return {
      error:
        "این نوع تراکنش باید از صفحه بدهی، کیف پول یا تطبیق موجودی ثبت شود",
    };
  }
  if (isThirdPartySource(input.paymentSource, input.kind)) {
    if (input.type !== "EXPENSE") {
      return { error: "خرید پرداخت‌شده توسط شخص دیگر فقط برای هزینه است" };
    }
    return { kind: "THIRD_PARTY_PURCHASE", affectsCash: false };
  }
  return {
    kind: input.kind === "REFUND" ? "REFUND" : input.type,
    affectsCash: true,
  };
}

function transactionAuditValue(transaction: {
  id: string;
  title: string;
  amount: bigint;
  type: string;
  kind: string;
  category: string;
  date: Date;
  note: string | null;
  paymentSource: string;
  walletId: string | null;
  bankCardId: string | null;
  linkedDebtId: string | null;
  affectsCash: boolean;
  affectsReports: boolean;
}) {
  return {
    id: transaction.id,
    title: transaction.title,
    amount: transaction.amount,
    type: transaction.type,
    kind: transaction.kind,
    category: transaction.category,
    date: transaction.date,
    note: transaction.note,
    paymentSource: transaction.paymentSource,
    walletId: transaction.walletId,
    bankCardId: transaction.bankCardId,
    linkedDebtId: transaction.linkedDebtId,
    affectsCash: transaction.affectsCash,
    affectsReports: transaction.affectsReports,
  };
}

function escapeLike(value: string): string {
  return value.replace(/[!%_]/g, (char) => `!${char}`);
}

function rangeBounds(
  range: RangeKey,
  now: Date,
): { gte?: Date; lt?: Date } {
  const current = currentMonthSlot(now);
  if (range === "month") {
    return { gte: current.startsAt, lt: current.endsAt };
  }
  if (range === "3m") {
    const shifted = lastJalaliMonths(3, now)[0];
    return { gte: shifted?.startsAt ?? current.startsAt, lt: current.endsAt };
  }
  if (range === "year") {
    const j = toJalali(now);
    return {
      gte: startOfJalaliMonth(j.year, 1),
      lt: endOfJalaliMonth(j.year, 12),
    };
  }
  return {};
}

/* -------------------------------------------------------------------------- */
/* Local queries that replace the Prisma helpers of actions.ts                 */
/* -------------------------------------------------------------------------- */

async function readWalletBalance(
  driver: SqlDriver,
  userId: string,
  walletId: string,
): Promise<{
  balance: bigint;
  name: string;
  type: string;
  allowNegative: boolean;
} | null> {
  const wallets = await driver.query<WalletRow>(
    `SELECT "name", "type", "allowNegative", "initialBalance" FROM "wallet" WHERE "id" = ? AND "userId" = ? AND "deletedAt" IS NULL`,
    [walletId, userId],
  );
  const wallet = wallets[0];
  if (!wallet) return null;

  const transactions = await driver.query<{ type: string; amount: string }>(
    `SELECT "type", "amount" FROM "transaction" WHERE "userId" = ? AND "walletId" = ? AND "deletedAt" IS NULL AND "affectsCash" = 1`,
    [userId, walletId],
  );
  const transfers = await driver.query<{
    fromWalletId: string;
    toWalletId: string;
    amount: string;
  }>(
    `SELECT "fromWalletId", "toWalletId", "amount" FROM "wallet_transfer" WHERE "userId" = ? AND "cancelledAt" IS NULL AND ("fromWalletId" = ? OR "toWalletId" = ?)`,
    [userId, walletId, walletId],
  );

  let balance = moneyFromDb(wallet.initialBalance, "initialBalance");
  for (const transaction of transactions) {
    const amount = moneyFromDb(transaction.amount, "amount");
    balance += transaction.type === "INCOME" ? amount : -amount;
  }
  for (const transfer of transfers) {
    const amount = moneyFromDb(transfer.amount, "amount");
    if (transfer.fromWalletId === walletId) balance -= amount;
    if (transfer.toWalletId === walletId) balance += amount;
  }

  return {
    balance,
    name: wallet.name,
    type: wallet.type,
    allowNegative: boolFromDb(wallet.allowNegative, "allowNegative"),
  };
}

async function walletCashGuard(
  driver: SqlDriver,
  userId: string,
  walletId: string,
  delta: bigint,
): Promise<string | null> {
  if (delta >= 0n) return null;
  const state = await readWalletBalance(driver, userId, walletId);
  if (!state) return "کیف پول انتخاب‌شده معتبر نیست";
  const canGoNegative = walletCanGoNegative({
    type: state.type,
    allowNegative: state.allowNegative,
  });
  if (canGoNegative) return null;
  if (state.balance + delta < 0n) {
    return `موجودی کیف پول «${state.name}» برای این عملیات کافی نیست. ثبت موجودی منفی برای این کیف پول غیرفعال است.`;
  }
  return null;
}

async function ownsWallet(
  driver: SqlDriver,
  userId: string,
  walletId: string,
): Promise<boolean> {
  const rows = await driver.query<{ id: string }>(
    `SELECT "id" FROM "wallet" WHERE "id" = ? AND "userId" = ? AND "archivedAt" IS NULL`,
    [walletId, userId],
  );
  return rows.length > 0;
}

type CardResolution = string | "INVALID" | "MISMATCH" | "ARCHIVED";

async function resolveBankCardId(
  driver: SqlDriver,
  userId: string,
  walletId: string | null,
  bankCardId: string | null | undefined,
): Promise<CardResolution | null> {
  if (!bankCardId) return null;
  if (!walletId) return "MISMATCH";
  const cards = await driver.query<{ id: string; isArchived: number }>(
    `SELECT "id", "isArchived" FROM "bank_card" WHERE "id" = ? AND "userId" = ? AND "walletId" = ?`,
    [bankCardId, userId, walletId],
  );
  const card = cards[0];
  if (!card) {
    const exists = await driver.query<{ id: string }>(
      `SELECT "id" FROM "bank_card" WHERE "id" = ? AND "userId" = ?`,
      [bankCardId, userId],
    );
    return exists.length > 0 ? "MISMATCH" : "INVALID";
  }
  if (boolFromDb(card.isArchived, "isArchived")) return "ARCHIVED";
  return card.id;
}

async function activeBudgetForCategory(
  driver: SqlDriver,
  userId: string,
  category: string,
  now: Date,
): Promise<{ id: string } | null> {
  const rows = await driver.query<{ id: string }>(
    `SELECT "id" FROM "budget" WHERE "userId" = ? AND "category" = ? AND "archivedAt" IS NULL AND ("periodEnd" IS NULL OR "periodEnd" > ?) ORDER BY "createdAt" DESC LIMIT 1`,
    [userId, category, dateToDb(now) as number],
  );
  const budget = rows[0];
  return budget ? { id: budget.id } : null;
}

async function validCategoryLocally(
  driver: SqlDriver,
  userId: string,
  key: string,
) {
  const options = await getLocalCategoryOptions(driver, userId);
  if (!isAllowedCategoryKey(key, options)) return null;
  return resolveCategory(
    new Map(options.map((option) => [option.key, option])),
    key,
  );
}

/* -------------------------------------------------------------------------- */
/* Store                                                                       */
/* -------------------------------------------------------------------------- */

export function createLocalTransactions(
  options: LocalTransactionsOptions,
): LocalTransactions {
  const { driver } = options;
  const nowProvider = options.now ?? (() => new Date());
  const defaultEntitlements =
    options.entitlements ?? DEFAULT_TRANSACTION_ENTITLEMENTS;

  // The driver's transaction() runs a batch, so every write is serialized in
  // JavaScript while its checks are read, then committed atomically.
  let tail: Promise<void> = Promise.resolve();
  function locked<T>(task: () => Promise<T>): Promise<T> {
    const run = tail.then(task, task);
    tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  function nowMs(): number {
    return dateToDb(nowProvider()) as number;
  }

  function entitlementsFor(
    callOptions?: TransactionCallOptions,
  ): TransactionEntitlements {
    return callOptions?.entitlements ?? defaultEntitlements;
  }

  async function getTransactions(
    userId: string,
    filters: TransactionFilters = {},
  ): Promise<TransactionListResult> {
    return locked(async () => {
      const now = tehranCalendarDate(nowProvider());
      const page = Math.max(1, Math.floor(filters.page ?? 1));
      const bounds = rangeBounds(filters.range ?? "all", now);

      const clauses = [`t."userId" = ?`, `t."deletedAt" IS NULL`];
      const params: SqlParams = [userId];
      if (filters.category) {
        clauses.push(`t."category" = ?`);
        params.push(filters.category);
      }
      if (bounds.gte) {
        clauses.push(`t."date" >= ?`);
        params.push(dateToDb(bounds.gte) as number);
      }
      if (bounds.lt) {
        clauses.push(`t."date" < ?`);
        params.push(dateToDb(bounds.lt) as number);
      }
      if (filters.q) {
        const pattern = `%${escapeLike(filters.q)}%`;
        clauses.push(
          `(t."title" LIKE ? ESCAPE '!' OR t."note" LIKE ? ESCAPE '!')`,
        );
        params.push(pattern, pattern);
      }
      const where = clauses.join(" AND ");

      const countRows = await driver.query<{ count: number }>(
        `SELECT COUNT(*) AS "count" FROM "transaction" t WHERE ${where}`,
        params,
      );
      const total = Number(countRows[0]?.count ?? 0);

      const rows = await driver.query<TransactionRow>(
        `SELECT t.*, w."name" AS "walletName" FROM "transaction" t LEFT JOIN "wallet" w ON w."id" = t."walletId" WHERE ${where} ORDER BY t."date" DESC, t."createdAt" DESC LIMIT ? OFFSET ?`,
        [...params, PAGE_SIZE, (page - 1) * PAGE_SIZE],
      );
      const categoryMap = await getLocalCategoryMap(driver, userId);

      const mapped: TransactionDto[] = rows.map((tx) => {
        const meta = resolveCategory(categoryMap, tx.category);
        return {
          id: tx.id,
          title: tx.title,
          amount: Number(moneyFromDb(tx.amount, "amount")),
          type: tx.type as "INCOME" | "EXPENSE",
          category: tx.category,
          categoryLabel: meta.label,
          categoryColor: meta.color,
          categoryIcon: meta.icon,
          budgetId: tx.budgetId,
          date: requireDate(tx.date, "date").toISOString(),
          createdAt: requireDate(tx.createdAt, "createdAt").toISOString(),
          note: tx.note,
          kind: tx.kind,
          paymentSource: tx.paymentSource,
          walletName: tx.walletName ?? null,
          affectsCash: boolFromDb(tx.affectsCash, "affectsCash"),
          affectsReports: boolFromDb(tx.affectsReports, "affectsReports"),
        };
      });

      return {
        rows: mapped,
        total,
        page,
        pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)),
      };
    });
  }

  async function getWalletBalance(
    userId: string,
    walletId: string,
  ): Promise<bigint | null> {
    return locked(async () => {
      const state = await readWalletBalance(driver, userId, walletId);
      return state ? state.balance : null;
    });
  }

  async function createTransaction(
    input: unknown,
    callOptions?: TransactionCallOptions,
  ): Promise<ActionResult> {
    const parsed = transactionSchema.safeParse(input);
    if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

    const userId = LOCAL_USER_ID;
    const data = parsed.data;
    const entitlements = entitlementsFor(callOptions);

    const advanced = advancedTransactionRequested(data);
    if (advanced && !entitlements.advancedTransactionTypes) {
      return failure("ثبت تراکنش‌های پیشرفته مخصوص اشتراک حرفه‌ای است");
    }

    return locked(async () => {
      const meta = await validCategoryLocally(driver, userId, data.category);
      if (!meta) return failure("دسته‌بندی انتخاب‌شده معتبر نیست");
      if (meta.type !== data.type) {
        return failure("دسته‌بندی انتخاب‌شده با نوع تراکنش هم‌خوانی ندارد");
      }

      const date = parseDateInput(data.date);
      if (!date) return invalid({ date: "تاریخ معتبر نیست" });

      let walletId: string | null = null;
      if (data.walletId) {
        if (!entitlements.multipleWallets) {
          return failure("اتصال تراکنش به کیف پول مخصوص اشتراک حرفه‌ای است");
        }
        if (!(await ownsWallet(driver, userId, data.walletId))) {
          return failure("کیف پول انتخاب‌شده معتبر نیست");
        }
        walletId = data.walletId;
      }

      const paymentSource = data.paymentSource ?? "OWN_WALLET";
      if (paymentSource !== "OWN_WALLET" && !entitlements.thirdPartyPurchases) {
        return failure("ثبت خرید پرداخت‌شده توسط شخص دیگر مخصوص اشتراک حرفه‌ای است");
      }

      const ledger = ledgerKindFor({
        type: data.type,
        kind: data.kind,
        paymentSource,
      });
      if ("error" in ledger) return failure(ledger.error);

      const thirdParty = ledger.kind === "THIRD_PARTY_PURCHASE";
      if (thirdParty && !data.personName) {
        return invalid({
          personName: "نام شخص یا سازمان پرداخت‌کننده را وارد کنید",
        });
      }

      const amount = BigInt(data.amount);
      const nowValue = nowMs();
      const statements: Statement[] = [];
      const id = newId();

      try {
        let linkedDebtId: string | null = null;
        const bankCardId = await resolveBankCardId(
          driver,
          userId,
          walletId,
          data.bankCardId,
        );
        if (bankCardId === "INVALID") {
          return failure("کارت انتخاب‌شده معتبر نیست");
        }
        if (bankCardId === "MISMATCH") {
          return failure("کارت انتخاب‌شده متعلق به این کیف پول نیست");
        }
        if (bankCardId === "ARCHIVED") {
          return failure("کارت بایگانی‌شده برای تراکنش جدید قابل انتخاب نیست");
        }

        const budget =
          data.type === "EXPENSE"
            ? await activeBudgetForCategory(
                driver,
                userId,
                data.category,
                tehranCalendarDate(nowProvider()),
              )
            : null;

        if (thirdParty) {
          const debtId = newId();
          linkedDebtId = debtId;
          statements.push({
            sql: `INSERT INTO "debt" ("id","userId","type","title","amount","paidAmount","personName","personType","description","status","createdDate","walletId","createdAt","updatedAt") VALUES (?, ?, 'PAYABLE', ?, ?, '0', ?, 'PERSON', ?, 'UNPAID', ?, ?, ?, ?)`,
            params: [
              debtId,
              userId,
              data.title,
              moneyToDb(amount),
              data.personName as string,
              "خرید پرداخت‌شده توسط شخص دیگر؛ این بدهی به‌صورت خودکار ثبت شد.",
              dateToDb(date) as number,
              walletId,
              nowValue,
              nowValue,
            ],
          });
        }

        if (ledger.affectsCash && data.type === "EXPENSE" && walletId) {
          const guard = await walletCashGuard(driver, userId, walletId, -amount);
          if (guard) return failure(guard);
        }

        const record = {
          id,
          title: data.title,
          amount,
          type: data.type,
          kind: ledger.kind,
          category: data.category,
          date,
          note: data.note ?? null,
          paymentSource,
          walletId,
          bankCardId,
          linkedDebtId,
          affectsCash: ledger.affectsCash,
          affectsReports: !meta.excludeFromReports,
        };

        statements.push({
          sql: `INSERT INTO "transaction" ("id","userId","title","amount","type","kind","category","date","note","paymentId","budgetId","paymentSource","walletId","bankCardId","linkedDebtId","affectsCash","affectsReports","verifiedAt","deletedAt","createdAt","updatedAt") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)`,
          params: [
            id,
            userId,
            record.title,
            moneyToDb(amount),
            record.type,
            record.kind,
            record.category,
            dateToDb(date) as number,
            record.note,
            budget?.id ?? null,
            record.paymentSource,
            record.walletId,
            record.bankCardId,
            record.linkedDebtId,
            boolToDb(record.affectsCash),
            boolToDb(record.affectsReports),
            nowValue,
            nowValue,
          ],
        });

        await options.logActivity?.({
          userId,
          actorId: userId,
          actorEmail: null,
          action: "transaction.created",
          targetType: "transaction",
          targetId: id,
          after: transactionAuditValue(record),
        });

        await driver.transaction(statements);
      } catch (error) {
        if (error instanceof Error) return failure(error.message);
        throw error;
      }

      options.onChange?.({ type: "created", id });
      return { ok: true, data: { id } };
    });
  }

  async function updateTransaction(
    id: string,
    input: unknown,
    callOptions?: TransactionCallOptions,
  ): Promise<ActionResult> {
    const parsed = transactionSchema.safeParse(input);
    if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

    const userId = LOCAL_USER_ID;
    const data = parsed.data;
    const entitlements = entitlementsFor(callOptions);

    return locked(async () => {
      const existingRows = await driver.query<TransactionRow>(
        `SELECT * FROM "transaction" WHERE "id" = ? AND "userId" = ? AND "deletedAt" IS NULL`,
        [id, userId],
      );
      const existingRow = existingRows[0];
      if (!existingRow) return failure("این تراکنش پیدا نشد");
      const existing = toRecord(existingRow);

      if (SYSTEM_TRANSACTION_KINDS.has(existing.kind)) {
        return failure(
          "این تراکنش سیستمی است و باید از صفحه بدهی، کیف پول یا تطبیق موجودی مدیریت شود",
        );
      }

      const advanced =
        advancedTransactionRequested(data) ||
        existing.kind === "THIRD_PARTY_PURCHASE" ||
        existing.walletId !== null ||
        existing.linkedDebtId !== null ||
        existing.paymentSource !== "OWN_WALLET";
      if (advanced && !entitlements.advancedTransactionTypes) {
        return failure("ویرایش تراکنش‌های پیشرفته مخصوص اشتراک حرفه‌ای است");
      }

      const meta = await validCategoryLocally(driver, userId, data.category);
      if (!meta) return failure("دسته‌بندی انتخاب‌شده معتبر نیست");
      if (meta.type !== data.type) {
        return failure("دسته‌بندی انتخاب‌شده با نوع تراکنش هم‌خوانی ندارد");
      }

      const date = parseDateInput(data.date);
      if (!date) return invalid({ date: "تاریخ معتبر نیست" });

      const walletId = data.walletId ?? existing.walletId;
      if (walletId && !(await ownsWallet(driver, userId, walletId))) {
        return failure("کیف پول انتخاب‌شده معتبر نیست");
      }
      if (walletId && !entitlements.multipleWallets) {
        return failure("اتصال تراکنش به کیف پول مخصوص اشتراک حرفه‌ای است");
      }

      const paymentSource = data.paymentSource ?? existing.paymentSource;
      if (paymentSource !== "OWN_WALLET" && !entitlements.thirdPartyPurchases) {
        return failure("ثبت خرید پرداخت‌شده توسط شخص دیگر مخصوص اشتراک حرفه‌ای است");
      }

      const ledger = ledgerKindFor({
        type: data.type,
        kind: data.kind,
        paymentSource,
      });
      if ("error" in ledger) return failure(ledger.error);

      const thirdParty = ledger.kind === "THIRD_PARTY_PURCHASE";
      const amount = BigInt(data.amount);
      const nowValue = nowMs();
      const budget =
        data.type === "EXPENSE"
          ? await activeBudgetForCategory(
              driver,
              userId,
              data.category,
              tehranCalendarDate(nowProvider()),
            )
          : null;

      const statements: Statement[] = [];
      try {
        let linkedDebtId = existing.linkedDebtId;
        const requestedCardId =
          data.bankCardId === undefined
            ? existing.bankCardId
            : data.bankCardId || null;
        const nextWalletId = walletId ?? null;
        let bankCardId: string | null | "INVALID" | "MISMATCH" | "ARCHIVED";
        if (!nextWalletId) {
          bankCardId = requestedCardId ? "MISMATCH" : null;
        } else if (
          requestedCardId &&
          requestedCardId === existing.bankCardId &&
          nextWalletId === existing.walletId
        ) {
          // Keep historical association (including archived card) when unchanged.
          const existingCard = await driver.query<{ id: string }>(
            `SELECT "id" FROM "bank_card" WHERE "id" = ? AND "userId" = ? AND "walletId" = ?`,
            [requestedCardId, userId, nextWalletId],
          );
          bankCardId = existingCard[0] ? existingCard[0].id : "INVALID";
        } else {
          bankCardId = await resolveBankCardId(
            driver,
            userId,
            nextWalletId,
            requestedCardId,
          );
        }
        if (bankCardId === "INVALID") {
          return failure("کارت انتخاب‌شده معتبر نیست");
        }
        if (bankCardId === "MISMATCH") {
          return failure("کارت انتخاب‌شده متعلق به این کیف پول نیست");
        }
        if (bankCardId === "ARCHIVED") {
          return failure("کارت بایگانی‌شده برای تراکنش جدید قابل انتخاب نیست");
        }

        let personName = data.personName;
        const debtRows = existing.linkedDebtId
          ? await driver.query<DebtRow>(
              `SELECT "id", "amount", "paidAmount", "status", "personName", "cancelledAt" FROM "debt" WHERE "id" = ? AND "userId" = ?`,
              [existing.linkedDebtId, userId],
            )
          : [];
        const debt = debtRows[0];

        if (existing.linkedDebtId) {
          if (!thirdParty) {
            if (debt && moneyFromDb(debt.paidAmount, "paidAmount") > 0n) {
              return failure(
                "این تراکنش بدهی مرتبط دارد که بخشی از آن پرداخت شده است؛ ابتدا از صفحه بدهی‌ها استفاده کنید",
              );
            }
            if (debt) {
              statements.push({
                sql: `UPDATE "debt" SET "status" = 'CANCELLED', "cancelledAt" = ?, "updatedAt" = ? WHERE "id" = ? AND "userId" = ?`,
                params: [nowValue, nowValue, debt.id, userId],
              });
            }
            linkedDebtId = null;
          } else if (debt) {
            const nextPaid = moneyFromDb(debt.paidAmount, "paidAmount");
            if (amount < nextPaid) {
              return failure("مبلغ جدید از مبلغ پرداخت‌شده بابت بدهی کمتر است");
            }
            const sets = [
              `"title" = ?`,
              `"amount" = ?`,
              `"status" = ?`,
              `"updatedAt" = ?`,
            ];
            const params: SqlParams = [
              data.title,
              moneyToDb(amount),
              statusAfterPayment(amount, nextPaid),
              nowValue,
            ];
            if (personName !== undefined) {
              sets.push(`"personName" = ?`);
              params.push(personName);
            }
            params.push(debt.id, userId);
            statements.push({
              sql: `UPDATE "debt" SET ${sets.join(", ")} WHERE "id" = ? AND "userId" = ?`,
              params,
            });
          }
        }

        if (thirdParty && !linkedDebtId) {
          if (!personName) {
            return failure("نام شخص یا سازمان پرداخت‌کننده را وارد کنید");
          }
          const debtId = newId();
          linkedDebtId = debtId;
          statements.push({
            sql: `INSERT INTO "debt" ("id","userId","type","title","amount","paidAmount","personName","personType","description","status","createdDate","walletId","createdAt","updatedAt") VALUES (?, ?, 'PAYABLE', ?, ?, '0', ?, 'PERSON', ?, 'UNPAID', ?, ?, ?, ?)`,
            params: [
              debtId,
              userId,
              data.title,
              moneyToDb(amount),
              personName,
              "خرید پرداخت‌شده توسط شخص دیگر؛ این بدهی به‌صورت خودکار ثبت شد.",
              dateToDb(date) as number,
              walletId,
              nowValue,
              nowValue,
            ],
          });
        }

        if (thirdParty && !personName && existing.linkedDebtId) {
          const debtPersonRows = await driver.query<{ personName: string }>(
            `SELECT "personName" FROM "debt" WHERE "id" = ?`,
            [existing.linkedDebtId],
          );
          personName = debtPersonRows[0]?.personName;
        }

        if (personName && linkedDebtId) {
          statements.push({
            sql: `UPDATE "debt" SET "personName" = ?, "updatedAt" = ? WHERE "id" = ? AND "userId" = ?`,
            params: [personName, nowValue, linkedDebtId, userId],
          });
        }

        const targetWalletId = walletId ?? existing.walletId;
        if (targetWalletId && ledger.affectsCash) {
          const newDelta = data.type === "INCOME" ? amount : -amount;
          let effectiveDelta: bigint;
          if (targetWalletId === existing.walletId) {
            const oldDelta = existing.affectsCash
              ? existing.type === "INCOME"
                ? existing.amount
                : -existing.amount
              : 0n;
            effectiveDelta = newDelta - oldDelta;
          } else {
            effectiveDelta = newDelta;
          }
          if (effectiveDelta < 0n) {
            const guard = await walletCashGuard(
              driver,
              userId,
              targetWalletId,
              effectiveDelta,
            );
            if (guard) return failure(guard);
          }
        }

        statements.push({
          sql: `UPDATE "transaction" SET "title" = ?, "amount" = ?, "type" = ?, "kind" = ?, "category" = ?, "date" = ?, "note" = ?, "budgetId" = ?, "paymentSource" = ?, "walletId" = ?, "linkedDebtId" = ?, "affectsCash" = ?, "affectsReports" = ?, "updatedAt" = ? WHERE "id" = ? AND "userId" = ?`,
          params: [
            data.title,
            moneyToDb(amount),
            data.type,
            ledger.kind,
            data.category,
            dateToDb(date) as number,
            data.note ?? null,
            budget?.id ?? null,
            paymentSource,
            walletId ?? null,
            linkedDebtId,
            boolToDb(ledger.affectsCash),
            boolToDb(!meta.excludeFromReports),
            nowValue,
            existing.id,
            userId,
          ],
        });

        if (existing.paymentId) {
          const paymentStatement = await buildLegacyPaymentStatement(
            driver,
            existing.paymentId,
            userId,
            data.amount - Number(existing.amount),
            nowValue,
          );
          if (paymentStatement) statements.push(paymentStatement);
        }

        const auditAfter = {
          id: existing.id,
          title: data.title,
          amount,
          type: data.type,
          kind: ledger.kind,
          category: data.category,
          date,
          note: data.note ?? null,
          paymentSource,
          walletId: walletId ?? null,
          bankCardId: existing.bankCardId,
          linkedDebtId,
          affectsCash: ledger.affectsCash,
          affectsReports: !meta.excludeFromReports,
        };

        await options.logActivity?.({
          userId,
          actorId: userId,
          actorEmail: null,
          action: "transaction.updated",
          targetType: "transaction",
          targetId: existing.id,
          before: transactionAuditValue(existing),
          after: transactionAuditValue(auditAfter),
        });

        await driver.transaction(statements);
      } catch (error) {
        if (error instanceof Error) return failure(error.message);
        throw error;
      }

      options.onChange?.({ type: "updated", id: existing.id });
      return { ok: true };
    });
  }

  async function deleteTransaction(id: string): Promise<ActionResult> {
    const userId = LOCAL_USER_ID;
    return locked(async () => {
      const rows = await driver.query<TransactionRow>(
        `SELECT * FROM "transaction" WHERE "id" = ? AND "userId" = ? AND "deletedAt" IS NULL`,
        [id, userId],
      );
      const row = rows[0];
      if (!row) return failure("این تراکنش پیدا نشد");
      const transaction = toRecord(row);

      if (SYSTEM_TRANSACTION_KINDS.has(transaction.kind)) {
        return failure(
          "این تراکنش سیستمی است؛ برای برگشت آن از صفحه بدهی، کیف پول یا تطبیق موجودی استفاده کنید",
        );
      }

      if (transaction.linkedDebtId) {
        const debts = await driver.query<DebtRow>(
          `SELECT "amount", "paidAmount", "status", "cancelledAt" FROM "debt" WHERE "id" = ? AND "userId" = ?`,
          [transaction.linkedDebtId, userId],
        );
        const debt = debts[0];
        if (debt) {
          const remaining = debtRemaining(
            moneyFromDb(debt.amount, "amount"),
            moneyFromDb(debt.paidAmount, "paidAmount"),
          );
          const displayOpen =
            debt.status !== "PAID" &&
            debt.status !== "CANCELLED" &&
            !debt.cancelledAt &&
            remaining > 0n;
          if (debt.status !== "CANCELLED" && displayOpen) {
            return failure(
              "این تراکنش به یک بدهی باز متصل است؛ ابتدا بدهی را تسویه یا لغو کنید",
            );
          }
        }
      }

      const nowValue = nowMs();
      const statements: Statement[] = [];
      try {
        if (transaction.paymentId) {
          const paymentStatement = await buildLegacyPaymentStatement(
            driver,
            transaction.paymentId,
            userId,
            -Number(transaction.amount),
            nowValue,
          );
          if (paymentStatement) statements.push(paymentStatement);
        }

        statements.push({
          sql: `UPDATE "transaction" SET "deletedAt" = ?, "updatedAt" = ? WHERE "id" = ? AND "userId" = ?`,
          params: [nowValue, nowValue, transaction.id, userId],
        });

        await options.logActivity?.({
          userId,
          actorId: userId,
          actorEmail: null,
          action: "transaction.deleted",
          targetType: "transaction",
          targetId: transaction.id,
          before: transactionAuditValue(transaction),
          note: "حذف نرم؛ سابقه مالی حفظ می‌شود",
        });

        await driver.transaction(statements);
      } catch (error) {
        if (error instanceof Error) return failure(error.message);
        throw error;
      }

      options.onChange?.({ type: "deleted", id: transaction.id });
      return { ok: true };
    });
  }

  return {
    getTransactions,
    createTransaction,
    updateTransaction,
    deleteTransaction,
    getWalletBalance,
  };
}

/** Mirrors syncLegacyPayment from actions.ts with a batch-safe statement. */
async function buildLegacyPaymentStatement(
  driver: SqlDriver,
  paymentId: string,
  userId: string,
  delta: number,
  nowValue: number,
): Promise<Statement | null> {
  if (delta === 0) return null;
  const rows = await driver.query<PaymentRow>(
    `SELECT "id", "amount", "paidAmount" FROM "payment" WHERE "id" = ? AND "userId" = ?`,
    [paymentId, userId],
  );
  const payment = rows[0];
  if (!payment) return null;
  const total = Number(moneyFromDb(payment.amount, "amount"));
  const paid = Math.max(0, Number(moneyFromDb(payment.paidAmount, "paidAmount")) + delta);
  return {
    sql: `UPDATE "payment" SET "paidAmount" = ?, "paidAt" = ?, "updatedAt" = ? WHERE "id" = ? AND "userId" = ?`,
    params: [
      moneyToDb(BigInt(paid)),
      paid >= total ? nowValue : null,
      nowValue,
      payment.id,
      userId,
    ],
  };
}
