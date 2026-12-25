import { jalaliMonthName, parseDateInput, tehranCalendarDate } from "@/lib/format";
import { endOfJalaliMonth, shiftJalaliMonth, startOfJalaliMonth, toJalali } from "@/lib/jalali";
import type { MonthSeriesPoint } from "@/lib/finance";
import {
  cashDelta,
  remainingAdjustment,
  toSafeNumber,
  walletBalance,
  walletCanGoNegative,
  walletRole,
  walletTotals,
  type WalletRole,
} from "@/lib/ledger";
import type { Entitlements } from "@/lib/plan-defs";
import {
  bankAccountProfileSchema,
  bankCardSchema,
  bankCardUpdateSchema,
  fieldErrorsOf,
  walletGroupSchema,
  walletGroupUpdateSchema,
  walletReorderSchema,
  walletSchema,
  walletTransferSchema,
  walletTransferUpdateSchema,
  type ActionResult,
} from "@/lib/validations";
import { getLocalCategoryMap, resolveCategory } from "./categories";
import { boolFromDb, boolToDb, dateToDb, moneyFromDb, moneyToDb, optDateFromDb, requireDateFromDb } from "./codec";
import { LOCAL_USER_ID } from "./tables";
import type { SqlDriver, SqlRow } from "./types";

const DAY = 86_400_000;

export interface LocalWalletDto {
  id: string;
  name: string;
  type: string;
  customType: string | null;
  icon: string | null;
  color: string | null;
  currency: string;
  initialBalance: number;
  balance: number;
  outstanding: number;
  description: string | null;
  accountNumber: string | null;
  groupId: string | null;
  groupName: string | null;
  isPrimary: boolean;
  isHidden: boolean;
  allowNegative: boolean;
  creditLimit: number | null;
  sortOrder: number;
  role: WalletRole;
  archivedAt: string | null;
  createdAt: string;
  transactionCount: number;
  canDelete: boolean;
}

export interface LocalWalletGroupDto {
  id: string;
  name: string;
  icon: string | null;
  color: string | null;
  sortOrder: number;
  walletCount: number;
}

export interface LocalWalletOverviewDto {
  wallets: LocalWalletDto[];
  groups: LocalWalletGroupDto[];
  unassignedCash: number;
  totalCash: number;
  totalBank: number;
  totalSavings: number;
  totalInvestments: number;
  totalAssets: number;
  totalLiabilities: number;
  activeCount: number;
  archivedCount: number;
  primaryWalletId: string | null;
}

export interface LocalWalletOptionDto {
  id: string;
  name: string;
  type: string;
  currency: string;
  balance: number;
  isPrimary: boolean;
}

export interface LocalBankAccountProfileDto {
  id: string;
  walletId: string;
  bankName: string;
  accountHolderName: string | null;
  accountNumber: string | null;
  iban: string | null;
  branchName: string | null;
  accountType: string | null;
  description: string | null;
}

export interface LocalBankCardDto {
  id: string;
  walletId: string;
  title: string;
  last4: string;
  cardHolderName: string | null;
  expiryMonth: number | null;
  expiryYear: number | null;
  cardType: string;
  cardNetwork: string | null;
  color: string | null;
  isDefault: boolean;
  isArchived: boolean;
  archivedAt: string | null;
}

interface WalletRowDb extends SqlRow {
  id: string;
  name: string;
  type: string;
  customType: string | null;
  icon: string | null;
  color: string | null;
  currency: string;
  initialBalance: string;
  description: string | null;
  accountNumber: string | null;
  groupId: string | null;
  isPrimary: number;
  isHidden: number;
  allowNegative: number;
  creditLimit: string | null;
  sortOrder: number;
  archivedAt: number | null;
  deletedAt: number | null;
  createdAt: number;
}

interface WalletGroupRowDb extends SqlRow {
  id: string;
  name: string;
  icon: string | null;
  color: string | null;
  sortOrder: number;
}

interface TxRowDb extends SqlRow {
  id: string;
  title: string;
  amount: string;
  type: string;
  kind: string;
  category: string;
  date: number;
  note: string | null;
  verifiedAt: number | null;
  walletId: string | null;
  affectsCash: number;
  affectsReports: number;
}

interface TransferRowDb extends SqlRow {
  id: string;
  fromWalletId: string;
  toWalletId: string;
  amount: string;
  date: number;
  note: string | null;
  reference: string | null;
  cancelledAt: number | null;
}

export interface LocalWalletsStoreOptions {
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

function monthKeyOf(date: Date): string {
  const j = toJalali(date);
  return `${j.year}-${String(j.month).padStart(2, "0")}`;
}

function monthSlotsEndingAt(end: Date, count: number) {
  const j = toJalali(end);
  const slots: { key: string; label: string; start: Date; end: Date }[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const shifted = shiftJalaliMonth(j.year, j.month, -i);
    slots.push({
      key: `${shifted.year}-${String(shifted.month).padStart(2, "0")}`,
      label: jalaliMonthName(shifted.month),
      start: startOfJalaliMonth(shifted.year, shifted.month),
      end: endOfJalaliMonth(shifted.year, shifted.month),
    });
  }
  return slots;
}

export function createLocalWalletsStore(options: LocalWalletsStoreOptions) {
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

  async function assertPro(
    flag: "multipleWallets" | "walletGroups",
    message: string,
  ): Promise<ActionResult | null> {
    const ent = await resolveEntitlements();
    return ent[flag] ? null : fail(message);
  }

  async function validGroupId(groupId?: string | null): Promise<string | null> {
    if (!groupId) return null;
    const rows = await driver.query<{ id: string }>(
      `SELECT "id" FROM "wallet_group" WHERE "id" = ? AND "userId" = ? LIMIT 1`,
      [groupId, userId],
    );
    return rows[0] ? groupId : null;
  }

  async function walletFunds(walletId: string): Promise<{
    balance: bigint;
    allowNegative: boolean;
    type: string;
    name: string;
    archivedAt: number | null;
  } | null> {
    const rows = await driver.query<WalletRowDb>(
      `SELECT "id", "name", "type", "allowNegative", "archivedAt", "initialBalance"
       FROM "wallet" WHERE "id" = ? AND "userId" = ? AND "deletedAt" IS NULL LIMIT 1`,
      [walletId, userId],
    );
    const w = rows[0];
    if (!w) return null;
    const [txs, transfers] = await Promise.all([
      driver.query<{ type: string; amount: string }>(
        `SELECT "type", "amount" FROM "transaction"
         WHERE "userId" = ? AND "walletId" = ? AND "deletedAt" IS NULL AND "affectsCash" = 1`,
        [userId, walletId],
      ),
      driver.query<{ fromWalletId: string; toWalletId: string; amount: string }>(
        `SELECT "fromWalletId", "toWalletId", "amount" FROM "wallet_transfer"
         WHERE "userId" = ? AND "cancelledAt" IS NULL AND ("fromWalletId" = ? OR "toWalletId" = ?)`,
        [userId, walletId, walletId],
      ),
    ]);
    let balance = moneyFromDb(w.initialBalance, "initialBalance");
    for (const t of txs) {
      const amt = moneyFromDb(t.amount, "amount");
      balance += t.type === "INCOME" ? amt : -amt;
    }
    for (const tr of transfers) {
      const amt = moneyFromDb(tr.amount, "amount");
      if (tr.fromWalletId === walletId) balance -= amt;
      if (tr.toWalletId === walletId) balance += amt;
    }
    return {
      balance,
      allowNegative: boolFromDb(w.allowNegative, "allowNegative"),
      type: w.type,
      name: w.name,
      archivedAt: w.archivedAt,
    };
  }

  async function ensurePrimaryWallet(): Promise<void> {
    const current = await driver.query<{ id: string }>(
      `SELECT "id" FROM "wallet"
       WHERE "userId" = ? AND "deletedAt" IS NULL AND "archivedAt" IS NULL AND "isPrimary" = 1 LIMIT 1`,
      [userId],
    );
    if (current[0]) return;
    const next = await driver.query<{ id: string }>(
      `SELECT "id" FROM "wallet"
       WHERE "userId" = ? AND "deletedAt" IS NULL AND "archivedAt" IS NULL
       ORDER BY "createdAt" ASC LIMIT 1`,
      [userId],
    );
    if (next[0]) {
      await driver.execute(`UPDATE "wallet" SET "isPrimary" = 1 WHERE "id" = ?`, [next[0].id]);
    }
  }

  async function getOverview(): Promise<LocalWalletOverviewDto> {
    const [wallets, transactions, transfers, groups, txHist, trHist, debtHist, payHist, recHist] =
      await Promise.all([
        driver.query<WalletRowDb>(
          `SELECT * FROM "wallet" WHERE "userId" = ? AND "deletedAt" IS NULL
           ORDER BY "sortOrder" ASC, "createdAt" ASC`,
          [userId],
        ),
        driver.query<{ walletId: string | null; type: string; amount: string }>(
          `SELECT "walletId", "type", "amount" FROM "transaction"
           WHERE "userId" = ? AND "deletedAt" IS NULL AND "affectsCash" = 1`,
          [userId],
        ),
        driver.query<{ fromWalletId: string; toWalletId: string; amount: string }>(
          `SELECT "fromWalletId", "toWalletId", "amount" FROM "wallet_transfer"
           WHERE "userId" = ? AND "cancelledAt" IS NULL`,
          [userId],
        ),
        driver.query<WalletGroupRowDb>(
          `SELECT * FROM "wallet_group" WHERE "userId" = ? ORDER BY "sortOrder" ASC, "createdAt" ASC`,
          [userId],
        ),
        driver.query<{ walletId: string }>(
          `SELECT DISTINCT "walletId" FROM "transaction" WHERE "userId" = ? AND "walletId" IS NOT NULL`,
          [userId],
        ),
        driver.query<{ fromWalletId: string; toWalletId: string }>(
          `SELECT "fromWalletId", "toWalletId" FROM "wallet_transfer" WHERE "userId" = ?`,
          [userId],
        ),
        driver.query<{ walletId: string }>(
          `SELECT DISTINCT "walletId" FROM "debt" WHERE "userId" = ? AND "walletId" IS NOT NULL`,
          [userId],
        ),
        driver.query<{ walletId: string }>(
          `SELECT DISTINCT "walletId" FROM "debt_payment" WHERE "userId" = ? AND "walletId" IS NOT NULL`,
          [userId],
        ),
        driver.query<{ walletId: string }>(
          `SELECT DISTINCT "walletId" FROM "wallet_reconciliation" WHERE "userId" = ?`,
          [userId],
        ),
      ]);

    const groupNames = new Map(groups.map((g) => [g.id, g.name]));
    const withHistory = new Set<string>();
    for (const r of txHist) withHistory.add(r.walletId);
    for (const r of trHist) {
      withHistory.add(r.fromWalletId);
      withHistory.add(r.toWalletId);
    }
    for (const r of debtHist) withHistory.add(r.walletId);
    for (const r of payHist) withHistory.add(r.walletId);
    for (const r of recHist) withHistory.add(r.walletId);

    const byWallet = new Map<string, { type: string; amount: bigint }[]>();
    let unassigned = 0n;
    for (const tx of transactions) {
      const amt = moneyFromDb(tx.amount, "amount");
      if (!tx.walletId) {
        unassigned += cashDelta({ type: tx.type, amount: amt });
        continue;
      }
      const list = byWallet.get(tx.walletId) ?? [];
      list.push({ type: tx.type, amount: amt });
      byWallet.set(tx.walletId, list);
    }

    const transfersIn = new Map<string, bigint>();
    const transfersOut = new Map<string, bigint>();
    for (const tr of transfers) {
      const amt = moneyFromDb(tr.amount, "amount");
      transfersIn.set(tr.toWalletId, (transfersIn.get(tr.toWalletId) ?? 0n) + amt);
      transfersOut.set(tr.fromWalletId, (transfersOut.get(tr.fromWalletId) ?? 0n) + amt);
    }

    const mapped: LocalWalletDto[] = wallets.map((w) => {
      const list = byWallet.get(w.id) ?? [];
      const initialBig = moneyFromDb(w.initialBalance, "initialBalance");
      const balanceBig = walletBalance({
        initialBalance: initialBig,
        transactions: list,
        transfersIn: transfersIn.get(w.id) ?? 0n,
        transfersOut: transfersOut.get(w.id) ?? 0n,
      });
      const role = walletRole(w.type);
      return {
        id: w.id,
        name: w.name,
        type: w.type,
        customType: w.customType,
        icon: w.icon,
        color: w.color,
        currency: w.currency,
        initialBalance: toSafeNumber(initialBig),
        balance: toSafeNumber(balanceBig),
        outstanding: role === "credit" && balanceBig < 0n ? toSafeNumber(-balanceBig) : 0,
        description: w.description,
        accountNumber: w.accountNumber,
        groupId: w.groupId,
        groupName: w.groupId ? (groupNames.get(w.groupId) ?? null) : null,
        isPrimary: boolFromDb(w.isPrimary, "isPrimary"),
        isHidden: boolFromDb(w.isHidden, "isHidden"),
        allowNegative: boolFromDb(w.allowNegative, "allowNegative"),
        creditLimit: w.creditLimit !== null ? toSafeNumber(moneyFromDb(w.creditLimit, "creditLimit")) : null,
        sortOrder: w.sortOrder,
        role,
        archivedAt: optDateFromDb(w.archivedAt, "archivedAt")?.toISOString() ?? null,
        createdAt: requireDateFromDb(w.createdAt, "createdAt").toISOString(),
        transactionCount: list.length,
        canDelete: !withHistory.has(w.id),
      };
    });

    const totals = walletTotals(
      mapped.map((w) => ({ type: w.type, balance: w.balance, archived: Boolean(w.archivedAt) })),
      unassigned,
    );

    const groupCounts = new Map<string, number>();
    for (const w of mapped) {
      if (!w.groupId || w.archivedAt) continue;
      groupCounts.set(w.groupId, (groupCounts.get(w.groupId) ?? 0) + 1);
    }

    return {
      wallets: mapped,
      groups: groups.map((g) => ({
        id: g.id,
        name: g.name,
        icon: g.icon,
        color: g.color,
        sortOrder: g.sortOrder,
        walletCount: groupCounts.get(g.id) ?? 0,
      })),
      unassignedCash: toSafeNumber(unassigned),
      totalCash: toSafeNumber(totals.totalCash),
      totalBank: toSafeNumber(totals.totalBank),
      totalSavings: toSafeNumber(totals.totalSavings),
      totalInvestments: toSafeNumber(totals.totalInvestments),
      totalAssets: toSafeNumber(totals.totalAssets),
      totalLiabilities: toSafeNumber(totals.totalLiabilities),
      activeCount: totals.activeCount,
      archivedCount: totals.archivedCount,
      primaryWalletId: mapped.find((w) => w.isPrimary && !w.archivedAt)?.id ?? null,
    };
  }

  return {
    getOverview,

    async getOptions(): Promise<LocalWalletOptionDto[]> {
      const overview = await getOverview();
      return overview.wallets
        .filter((w) => !w.archivedAt)
        .map((w) => ({
          id: w.id,
          name: w.name,
          type: w.type,
          currency: w.currency,
          balance: w.balance,
          isPrimary: w.isPrimary,
        }));
    },

    async getBankProfileAndCards(walletId: string): Promise<{
      profile: LocalBankAccountProfileDto | null;
      cards: LocalBankCardDto[];
    }> {
      const [profiles, cards] = await Promise.all([
        driver.query<SqlRow>(
          `SELECT * FROM "bank_account_profile" WHERE "userId" = ? AND "walletId" = ? LIMIT 1`,
          [userId, walletId],
        ),
        driver.query<SqlRow>(
          `SELECT * FROM "bank_card" WHERE "userId" = ? AND "walletId" = ?
           ORDER BY "isArchived" ASC, "isDefault" DESC, "createdAt" ASC`,
          [userId, walletId],
        ),
      ]);
      const p = profiles[0];
      return {
        profile: p
          ? {
              id: String(p.id),
              walletId: String(p.walletId),
              bankName: String(p.bankName),
              accountHolderName: (p.accountHolderName as string | null) ?? null,
              accountNumber: (p.accountNumber as string | null) ?? null,
              iban: (p.iban as string | null) ?? null,
              branchName: (p.branchName as string | null) ?? null,
              accountType: (p.accountType as string | null) ?? null,
              description: (p.description as string | null) ?? null,
            }
          : null,
        cards: cards.map((c) => ({
          id: String(c.id),
          walletId: String(c.walletId),
          title: String(c.title),
          last4: String(c.last4),
          cardHolderName: (c.cardHolderName as string | null) ?? null,
          expiryMonth: (c.expiryMonth as number | null) ?? null,
          expiryYear: (c.expiryYear as number | null) ?? null,
          cardType: String(c.cardType),
          cardNetwork: (c.cardNetwork as string | null) ?? null,
          color: (c.color as string | null) ?? null,
          isDefault: boolFromDb(c.isDefault ?? 0, "isDefault"),
          isArchived: boolFromDb(c.isArchived ?? 0, "isArchived"),
          archivedAt: optDateFromDb(c.archivedAt, "archivedAt")?.toISOString() ?? null,
        })),
      };
    },

    async getDetail(
      walletId: string,
      filters: { from?: string; to?: string; type?: string; category?: string; min?: number; max?: number } = {},
    ) {
      const overview = await getOverview();
      const dto = overview.wallets.find((w) => w.id === walletId);
      if (!dto) return null;

      const [allTransactions, outgoing, incoming, reconciliations, categoryMap, allWallets] =
        await Promise.all([
          driver.query<TxRowDb>(
            `SELECT "id", "title", "amount", "type", "kind", "category", "date", "note",
                    "verifiedAt", "affectsCash", "affectsReports"
             FROM "transaction"
             WHERE "userId" = ? AND "walletId" = ? AND "deletedAt" IS NULL
             ORDER BY "date" DESC, "createdAt" DESC`,
            [userId, walletId],
          ),
          driver.query<TransferRowDb>(
            `SELECT * FROM "wallet_transfer" WHERE "userId" = ? AND "fromWalletId" = ?
             ORDER BY "date" DESC LIMIT 50`,
            [userId, walletId],
          ),
          driver.query<TransferRowDb>(
            `SELECT * FROM "wallet_transfer" WHERE "userId" = ? AND "toWalletId" = ?
             ORDER BY "date" DESC LIMIT 50`,
            [userId, walletId],
          ),
          driver.query<SqlRow>(
            `SELECT * FROM "wallet_reconciliation" WHERE "userId" = ? AND "walletId" = ?
             ORDER BY "createdAt" DESC LIMIT 30`,
            [userId, walletId],
          ),
          getLocalCategoryMap(driver, userId),
          driver.query<{ id: string; name: string }>(
            `SELECT "id", "name" FROM "wallet" WHERE "userId" = ?`,
            [userId],
          ),
        ]);

      const walletNames = new Map(allWallets.map((w) => [w.id, w.name]));
      const refNow = tehranCalendarDate(now());
      const monthSlots = monthSlotsEndingAt(refNow, 12);
      const monthKeys = new Set(monthSlots.map((s) => s.key));

      let income = 0n;
      let expenses = 0n;
      let monthIncome = 0n;
      let monthExpense = 0n;
      const seriesMap = new Map<string, { income: bigint; expense: bigint }>();
      const categoryTotals = new Map<string, bigint>();

      for (const tx of allTransactions) {
        if (!boolFromDb(tx.affectsCash, "affectsCash")) continue;
        if (!boolFromDb(tx.affectsReports, "affectsReports")) continue;
        const amount = moneyFromDb(tx.amount, "amount");
        if (tx.type === "INCOME") income += amount;
        else expenses += amount;

        const txDate = requireDateFromDb(tx.date, "date");
        const key = monthKeyOf(txDate);
        if (monthKeys.has(key)) {
          const slot = seriesMap.get(key) ?? { income: 0n, expense: 0n };
          if (tx.type === "INCOME") slot.income += amount;
          else slot.expense += amount;
          seriesMap.set(key, slot);
        }
        if (tx.type === "EXPENSE") {
          categoryTotals.set(tx.category, (categoryTotals.get(tx.category) ?? 0n) + amount);
          if (key === monthKeyOf(refNow)) monthExpense += amount;
        } else if (key === monthKeyOf(refNow)) {
          monthIncome += amount;
        }
      }

      const transfersInBig = incoming
        .filter((t) => t.cancelledAt === null)
        .reduce((acc, t) => acc + moneyFromDb(t.amount, "amount"), 0n);
      const transfersOutBig = outgoing
        .filter((t) => t.cancelledAt === null)
        .reduce((acc, t) => acc + moneyFromDb(t.amount, "amount"), 0n);

      const series: MonthSeriesPoint[] = monthSlots.map((slot) => {
        const values = seriesMap.get(slot.key) ?? { income: 0n, expense: 0n };
        return {
          key: slot.key,
          label: slot.label,
          income: toSafeNumber(values.income),
          expense: toSafeNumber(values.expense),
          net: toSafeNumber(values.income - values.expense),
        };
      });

      const expenseNumber = toSafeNumber(expenses);
      const categories = [...categoryTotals.entries()]
        .map(([key, amt]) => {
          const meta = resolveCategory(categoryMap, key);
          const num = toSafeNumber(amt);
          return {
            key,
            label: meta.label,
            color: meta.color,
            amount: num,
            percent: expenseNumber > 0 ? (num / expenseNumber) * 100 : 0,
          };
        })
        .sort((a, b) => b.amount - a.amount);

      const filterFrom = filters.from ? parseDateInput(filters.from) : null;
      const filterTo = filters.to ? parseDateInput(filters.to) : null;
      const filtered = allTransactions.filter((tx) => {
        if (filterFrom && tx.date < filterFrom.getTime()) return false;
        if (filterTo && tx.date > filterTo.getTime() + DAY) return false;
        if (filters.type && tx.type !== filters.type) return false;
        if (filters.category && tx.category !== filters.category) return false;
        const num = toSafeNumber(moneyFromDb(tx.amount, "amount"));
        if (filters.min !== undefined && num < filters.min) return false;
        if (filters.max !== undefined && num > filters.max) return false;
        return true;
      });

      const duplicates = new Map<string, { title: string; amount: number; date: string; count: number }>();
      for (const tx of allTransactions) {
        const isoDate = requireDateFromDb(tx.date, "date").toISOString();
        const key = `${tx.type}|${tx.title}|${tx.amount}|${isoDate.slice(0, 10)}`;
        const existing = duplicates.get(key);
        if (existing) existing.count += 1;
        else {
          duplicates.set(key, {
            title: tx.title,
            amount: toSafeNumber(moneyFromDb(tx.amount, "amount")),
            date: isoDate,
            count: 1,
          });
        }
      }

      return {
        wallet: dto,
        stats: {
          opening: dto.initialBalance,
          income: toSafeNumber(income),
          expenses: toSafeNumber(expenses),
          transfersIn: toSafeNumber(transfersInBig),
          transfersOut: toSafeNumber(transfersOutBig),
          netCashFlow: dto.balance - dto.initialBalance,
          monthIncome: toSafeNumber(monthIncome),
          monthExpense: toSafeNumber(monthExpense),
        },
        transactions: filtered.slice(0, 200).map((tx) => {
          const meta = resolveCategory(categoryMap, tx.category);
          return {
            id: tx.id,
            title: tx.title,
            amount: toSafeNumber(moneyFromDb(tx.amount, "amount")),
            type: tx.type,
            kind: tx.kind,
            category: tx.category,
            categoryLabel: meta.label,
            categoryColor: meta.color,
            date: requireDateFromDb(tx.date, "date").toISOString(),
            note: tx.note,
            verifiedAt: optDateFromDb(tx.verifiedAt, "verifiedAt")?.toISOString() ?? null,
            affectsCash: boolFromDb(tx.affectsCash, "affectsCash"),
            affectsReports: boolFromDb(tx.affectsReports, "affectsReports"),
          };
        }),
        totalTransactions: allTransactions.length,
        outgoingTransfers: outgoing.map((t) => ({
          id: t.id,
          direction: "OUT" as const,
          otherWalletId: t.toWalletId,
          otherWalletName: walletNames.get(t.toWalletId) ?? "کیف پول",
          amount: toSafeNumber(moneyFromDb(t.amount, "amount")),
          date: requireDateFromDb(t.date, "date").toISOString(),
          note: t.note,
          reference: t.reference,
          cancelledAt: optDateFromDb(t.cancelledAt, "cancelledAt")?.toISOString() ?? null,
        })),
        incomingTransfers: incoming.map((t) => ({
          id: t.id,
          direction: "IN" as const,
          otherWalletId: t.fromWalletId,
          otherWalletName: walletNames.get(t.fromWalletId) ?? "کیف پول",
          amount: toSafeNumber(moneyFromDb(t.amount, "amount")),
          date: requireDateFromDb(t.date, "date").toISOString(),
          note: t.note,
          reference: t.reference,
          cancelledAt: optDateFromDb(t.cancelledAt, "cancelledAt")?.toISOString() ?? null,
        })),
        reconciliations: reconciliations.map((r) => {
          const diff = moneyFromDb(r.difference ?? "0", "difference");
          const adj = moneyFromDb(r.adjustedAmount ?? "0", "adjustedAmount");
          const recDate = r.reconciliationDate ?? r.createdAt;
          return {
            id: String(r.id),
            calculatedBalance: toSafeNumber(moneyFromDb(r.calculatedBalance ?? "0", "calculatedBalance")),
            actualBalance: toSafeNumber(moneyFromDb(r.actualBalance ?? "0", "actualBalance")),
            difference: toSafeNumber(diff),
            status: String(r.status),
            reason: (r.reason as string | null) ?? null,
            adjustedAmount: toSafeNumber(adj),
            remaining: toSafeNumber(remainingAdjustment(diff, adj)),
            documentNumber: (r.documentNumber as string | null) ?? null,
            reversalTransactionId: (r.reversalTransactionId as string | null) ?? null,
            note: (r.note as string | null) ?? null,
            reconciliationDate: requireDateFromDb(recDate, "reconciliationDate").toISOString(),
            adjustmentTransactionId: (r.adjustmentTransactionId as string | null) ?? null,
            createdAt: requireDateFromDb(r.createdAt, "createdAt").toISOString(),
          };
        }),
        series,
        categories,
        categoryOptions: [...categoryMap.values()]
          .filter((c) => c.type === "EXPENSE")
          .map((c) => ({ key: c.key, label: c.label })),
        filters,
        suggestedDuplicates: [...duplicates.values()]
          .filter((i) => i.count > 1)
          .sort((a, b) => b.count - a.count)
          .slice(0, 5),
      };
    },

    createWallet(input: unknown): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await assertPro("multipleWallets", "ساخت کیف پول مخصوص اشتراک حرفه‌ای است");
        if (denied) return denied;
        const parsed = walletSchema.safeParse(input);
        if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
        const data = parsed.data;

        const dup = await driver.query<{ id: string }>(
          `SELECT "id" FROM "wallet" WHERE "userId" = ? AND "name" = ? AND "deletedAt" IS NULL LIMIT 1`,
          [userId, data.name],
        );
        if (dup[0]) return invalid({ name: "کیف پولی با این نام وجود دارد" });

        const ent = await resolveEntitlements();
        const countRows = await driver.query<{ cnt: number }>(
          `SELECT COUNT(*) AS "cnt" FROM "wallet" WHERE "userId" = ? AND "deletedAt" IS NULL`,
          [userId],
        );
        const walletCount = Number(countRows[0]?.cnt ?? 0);
        if (ent.wallets !== null && walletCount >= ent.wallets) {
          return fail(
            `سقف اشتراک فعلی شما ${ent.wallets} کیف پول است. برای ساخت کیف پول بیشتر به اشتراک حرفه‌ای ارتقا دهید.`,
          );
        }

        const groupId = await validGroupId(data.groupId);
        if (data.groupId && !groupId) return fail("گروه انتخاب‌شده معتبر نیست");

        const maxRows = await driver.query<{ maxSort: number | null }>(
          `SELECT MAX("sortOrder") AS "maxSort" FROM "wallet" WHERE "userId" = ? AND "deletedAt" IS NULL`,
          [userId],
        );
        const sortOrder = data.sortOrder ?? (maxRows[0]?.maxSort ?? -1) + 1;

        const legacyCash =
          walletCount === 0
            ? await driver.query<{ cnt: number }>(
                `SELECT COUNT(*) AS "cnt" FROM "transaction"
                 WHERE "userId" = ? AND "walletId" IS NULL AND "affectsCash" = 1 AND "deletedAt" IS NULL`,
                [userId],
              )
            : [{ cnt: 0 }];
        const legacyCashCount = Number(legacyCash[0]?.cnt ?? 0);
        const shouldBePrimary = data.isPrimary === true || (walletCount === 0 && legacyCashCount === 0);
        const creditLimit =
          data.type === "CREDIT_CARD" && data.creditLimit > 0 ? moneyToDb(BigInt(data.creditLimit)) : null;

        const walletId = crypto.randomUUID();
        const openingId = crypto.randomUUID();
        const nowMs = now().getTime();
        const initialStr = moneyToDb(BigInt(data.initialBalance));

        const stmts = [];
        if (shouldBePrimary) {
          stmts.push({
            sql: `UPDATE "wallet" SET "isPrimary" = 0, "updatedAt" = ? WHERE "userId" = ? AND "isPrimary" = 1`,
            params: [nowMs, userId],
          });
        }
        stmts.push(
          {
            sql: `INSERT INTO "wallet" (
                    "id", "userId", "name", "type", "customType", "icon", "color", "currency",
                    "initialBalance", "description", "accountNumber", "groupId",
                    "isPrimary", "isHidden", "allowNegative", "creditLimit", "sortOrder",
                    "createdAt", "updatedAt"
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            params: [
              walletId,
              userId,
              data.name,
              data.type,
              data.type === "CUSTOM" ? data.customType ?? "سفارشی" : null,
              data.icon ?? null,
              data.color ?? null,
              data.currency ?? "TOMAN",
              initialStr,
              data.description ?? null,
              data.accountNumber ?? null,
              groupId,
              boolToDb(shouldBePrimary),
              boolToDb(data.isHidden ?? false),
              boolToDb(data.allowNegative ?? false),
              creditLimit,
              sortOrder,
              nowMs,
              nowMs,
            ],
          },
          {
            sql: `INSERT INTO "wallet_opening_balance" (
                    "id", "userId", "walletId", "amount", "date", "note", "createdAt"
                  ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
            params: [
              openingId,
              userId,
              walletId,
              initialStr,
              nowMs,
              "موجودی افتتاحیه هنگام ساخت کیف پول",
              nowMs,
            ],
          },
        );
        await driver.transaction(stmts);
        notify("wallets");
        return { ok: true, data: { id: walletId } };
      });
    },

    updateWallet(id: string, input: unknown): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await assertPro("multipleWallets", "مدیریت کیف پول مخصوص اشتراک حرفه‌ای است");
        if (denied) return denied;
        const parsed = walletSchema.safeParse(input);
        if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
        const data = parsed.data;

        const rows = await driver.query<WalletRowDb>(
          `SELECT * FROM "wallet" WHERE "id" = ? AND "userId" = ? AND "deletedAt" IS NULL LIMIT 1`,
          [id, userId],
        );
        const existing = rows[0];
        if (!existing) return fail("این کیف پول پیدا نشد");
        if (existing.archivedAt !== null) {
          return fail("کیف پول بایگانی‌شده قابل ویرایش نیست؛ ابتدا آن را بازگردانید");
        }

        const dup = await driver.query<{ id: string }>(
          `SELECT "id" FROM "wallet" WHERE "userId" = ? AND "name" = ? AND "id" <> ? AND "deletedAt" IS NULL LIMIT 1`,
          [userId, data.name, id],
        );
        if (dup[0]) return invalid({ name: "کیف پولی با این نام وجود دارد" });

        const groupId = await validGroupId(data.groupId);
        if (data.groupId && !groupId) return fail("گروه انتخاب‌شده معتبر نیست");

        const creditLimit =
          data.type === "CREDIT_CARD" && data.creditLimit > 0 ? moneyToDb(BigInt(data.creditLimit)) : null;
        const nowMs = now().getTime();
        const stmts = [];
        if (data.isPrimary === true) {
          stmts.push({
            sql: `UPDATE "wallet" SET "isPrimary" = 0, "updatedAt" = ? WHERE "userId" = ? AND "isPrimary" = 1 AND "id" <> ?`,
            params: [nowMs, userId, id],
          });
        }
        stmts.push({
          sql: `UPDATE "wallet"
                SET "name" = ?, "type" = ?, "customType" = ?, "icon" = ?, "color" = ?,
                    "currency" = ?, "description" = ?, "accountNumber" = ?, "groupId" = ?,
                    "isPrimary" = ?, "isHidden" = ?, "allowNegative" = ?, "creditLimit" = ?,
                    "sortOrder" = ?, "updatedAt" = ?
                WHERE "id" = ? AND "userId" = ?`,
          params: [
            data.name,
            data.type,
            data.type === "CUSTOM" ? data.customType ?? "سفارشی" : null,
            data.icon ?? null,
            data.color ?? null,
            data.currency ?? existing.currency,
            data.description ?? null,
            data.accountNumber ?? null,
            groupId,
            data.isPrimary !== undefined ? boolToDb(data.isPrimary) : existing.isPrimary,
            data.isHidden !== undefined ? boolToDb(data.isHidden) : existing.isHidden,
            data.allowNegative !== undefined ? boolToDb(data.allowNegative) : existing.allowNegative,
            creditLimit,
            data.sortOrder ?? existing.sortOrder,
            nowMs,
            id,
            userId,
          ],
        });
        await driver.transaction(stmts);
        notify("wallets");
        return { ok: true };
      });
    },

    archiveWallet(id: string): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await assertPro("multipleWallets", "مدیریت کیف پول مخصوص اشتراک حرفه‌ای است");
        if (denied) return denied;
        const rows = await driver.query<WalletRowDb>(
          `SELECT * FROM "wallet" WHERE "id" = ? AND "userId" = ? AND "deletedAt" IS NULL LIMIT 1`,
          [id, userId],
        );
        if (!rows[0]) return fail("این کیف پول پیدا نشد");
        if (rows[0].archivedAt !== null) return fail("این کیف پول قبلاً بایگانی شده است");
        const nowMs = now().getTime();
        await driver.execute(
          `UPDATE "wallet" SET "archivedAt" = ?, "isPrimary" = 0, "updatedAt" = ? WHERE "id" = ? AND "userId" = ?`,
          [nowMs, nowMs, id, userId],
        );
        await ensurePrimaryWallet();
        notify("wallets");
        return { ok: true };
      });
    },

    restoreWallet(id: string): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await assertPro("multipleWallets", "مدیریت کیف پول مخصوص اشتراک حرفه‌ای است");
        if (denied) return denied;
        const rows = await driver.query<WalletRowDb>(
          `SELECT * FROM "wallet" WHERE "id" = ? AND "userId" = ? AND "deletedAt" IS NULL LIMIT 1`,
          [id, userId],
        );
        if (!rows[0]) return fail("این کیف پول پیدا نشد");
        if (rows[0].archivedAt === null) return fail("این کیف پول بایگانی نشده است");
        const nowMs = now().getTime();
        await driver.execute(
          `UPDATE "wallet" SET "archivedAt" = NULL, "updatedAt" = ? WHERE "id" = ? AND "userId" = ?`,
          [nowMs, id, userId],
        );
        await ensurePrimaryWallet();
        notify("wallets");
        return { ok: true };
      });
    },

    deleteWallet(id: string): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await assertPro("multipleWallets", "مدیریت کیف پول مخصوص اشتراک حرفه‌ای است");
        if (denied) return denied;
        const rows = await driver.query<WalletRowDb>(
          `SELECT * FROM "wallet" WHERE "id" = ? AND "userId" = ? AND "deletedAt" IS NULL LIMIT 1`,
          [id, userId],
        );
        const wallet = rows[0];
        if (!wallet) return fail("این کیف پول پیدا نشد");

        const counts = await Promise.all([
          driver.query<{ cnt: number }>(`SELECT COUNT(*) AS "cnt" FROM "transaction" WHERE "userId" = ? AND "walletId" = ?`, [userId, id]),
          driver.query<{ cnt: number }>(`SELECT COUNT(*) AS "cnt" FROM "wallet_transfer" WHERE "userId" = ? AND ("fromWalletId" = ? OR "toWalletId" = ?)`, [userId, id, id]),
          driver.query<{ cnt: number }>(`SELECT COUNT(*) AS "cnt" FROM "debt" WHERE "userId" = ? AND "walletId" = ?`, [userId, id]),
          driver.query<{ cnt: number }>(`SELECT COUNT(*) AS "cnt" FROM "debt_payment" WHERE "userId" = ? AND "walletId" = ?`, [userId, id]),
          driver.query<{ cnt: number }>(`SELECT COUNT(*) AS "cnt" FROM "wallet_reconciliation" WHERE "userId" = ? AND "walletId" = ?`, [userId, id]),
        ]);
        const total = counts.reduce((acc, r) => acc + Number(r[0]?.cnt ?? 0), 0);
        if (total > 0) {
          return fail("این کیف پول سابقه مالی دارد و قابل حذف نیست؛ برای حفظ تاریخچه آن را بایگانی کنید");
        }
        const nowMs = now().getTime();
        await driver.transaction([
          { sql: `DELETE FROM "wallet_opening_balance" WHERE "userId" = ? AND "walletId" = ?`, params: [userId, id] },
          {
            sql: `UPDATE "wallet" SET "deletedAt" = ?, "isPrimary" = 0, "isHidden" = 1, "name" = ?, "updatedAt" = ?
                  WHERE "id" = ? AND "userId" = ?`,
            params: [nowMs, `${wallet.name.slice(0, 40)} (حذف ${nowMs})`, nowMs, id, userId],
          },
        ]);
        await ensurePrimaryWallet();
        notify("wallets");
        return { ok: true };
      });
    },

    adoptUnassignedCash(): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await assertPro("multipleWallets", "مدیریت کیف پول مخصوص اشتراک حرفه‌ای است");
        if (denied) return denied;
        const legacy = await driver.query<{ amount: string; type: string }>(
          `SELECT "amount", "type" FROM "transaction"
           WHERE "userId" = ? AND "walletId" IS NULL AND "affectsCash" = 1 AND "deletedAt" IS NULL`,
          [userId],
        );
        if (legacy.length === 0) return fail("موجودی بدون کیف پولی برای انتقال وجود ندارد");

        let net = 0n;
        for (const tx of legacy) {
          const amt = moneyFromDb(tx.amount, "amount");
          net += tx.type === "INCOME" ? amt : -amt;
        }

        const existingNames = await driver.query<{ name: string }>(
          `SELECT "name" FROM "wallet" WHERE "userId" = ?`,
          [userId],
        );
        const taken = new Set(existingNames.map((r) => r.name));
        let name = "صندوق";
        let suffix = 2;
        while (taken.has(name)) {
          name = `صندوق ${suffix}`;
          suffix += 1;
        }
        const minRow = await driver.query<{ minSort: number | null }>(
          `SELECT MIN("sortOrder") AS "minSort" FROM "wallet" WHERE "userId" = ? AND "deletedAt" IS NULL`,
          [userId],
        );
        const sortOrder = (minRow[0]?.minSort ?? 0) - 1;
        const walletId = crypto.randomUUID();
        const nowMs = now().getTime();

        await driver.transaction([
          { sql: `UPDATE "wallet" SET "isPrimary" = 0, "updatedAt" = ? WHERE "userId" = ? AND "isPrimary" = 1`, params: [nowMs, userId] },
          {
            sql: `INSERT INTO "wallet" (
                    "id", "userId", "name", "type", "icon", "color", "currency",
                    "initialBalance", "isPrimary", "isHidden", "allowNegative", "sortOrder", "createdAt", "updatedAt"
                  ) VALUES (?, ?, ?, 'CASH', 'Wallet', '#10B981', 'TOMAN', '0', 1, 0, ?, ?, ?, ?)`,
            params: [walletId, userId, name, boolToDb(net < 0n), sortOrder, nowMs, nowMs],
          },
          {
            sql: `INSERT INTO "wallet_opening_balance" ("id", "userId", "walletId", "amount", "date", "note", "createdAt")
                  VALUES (?, ?, ?, '0', ?, ?, ?)`,
            params: [crypto.randomUUID(), userId, walletId, nowMs, "موجودی فعلی به کیف پول صندوق منتقل شد", nowMs],
          },
          {
            sql: `UPDATE "transaction" SET "walletId" = ?, "updatedAt" = ?
                  WHERE "userId" = ? AND "walletId" IS NULL AND "affectsCash" = 1 AND "deletedAt" IS NULL`,
            params: [walletId, nowMs, userId],
          },
        ]);
        notify("wallets");
        notify("transactions");
        return { ok: true };
      });
    },

    setPrimaryWallet(id: string): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await assertPro("multipleWallets", "مدیریت کیف پول مخصوص اشتراک حرفه‌ای است");
        if (denied) return denied;
        const rows = await driver.query<WalletRowDb>(
          `SELECT * FROM "wallet" WHERE "id" = ? AND "userId" = ? AND "deletedAt" IS NULL LIMIT 1`,
          [id, userId],
        );
        if (!rows[0] || rows[0].archivedAt !== null) return fail("این کیف پول معتبر نیست");
        if (boolFromDb(rows[0].isPrimary, "isPrimary")) return { ok: true };
        const nowMs = now().getTime();
        await driver.transaction([
          { sql: `UPDATE "wallet" SET "isPrimary" = 0, "updatedAt" = ? WHERE "userId" = ? AND "isPrimary" = 1`, params: [nowMs, userId] },
          { sql: `UPDATE "wallet" SET "isPrimary" = 1, "updatedAt" = ? WHERE "id" = ? AND "userId" = ?`, params: [nowMs, id, userId] },
        ]);
        notify("wallets");
        return { ok: true };
      });
    },

    setWalletVisibility(id: string, hidden: boolean): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await assertPro("multipleWallets", "مدیریت کیف پول مخصوص اشتراک حرفه‌ای است");
        if (denied) return denied;
        const result = await driver.execute(
          `UPDATE "wallet" SET "isHidden" = ?, "updatedAt" = ? WHERE "id" = ? AND "userId" = ? AND "deletedAt" IS NULL`,
          [boolToDb(hidden), now().getTime(), id, userId],
        );
        if (result.changes === 0) return fail("این کیف پول پیدا نشد");
        notify("wallets");
        return { ok: true };
      });
    },

    reorderWallets(input: unknown): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await assertPro("multipleWallets", "مرتب‌سازی کیف پول‌ها مخصوص اشتراک حرفه‌ای است");
        if (denied) return denied;
        const parsed = walletReorderSchema.safeParse(input);
        if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
        const ids = parsed.data.ids;
        const placeholders = ids.map(() => "?").join(", ");
        const owned = await driver.query<{ id: string }>(
          `SELECT "id" FROM "wallet" WHERE "userId" = ? AND "deletedAt" IS NULL AND "id" IN (${placeholders})`,
          [userId, ...ids],
        );
        if (owned.length !== ids.length) return fail("برخی کیف پول‌ها معتبر نیستند");
        const nowMs = now().getTime();
        await driver.transaction(
          ids.map((wid, index) => ({
            sql: `UPDATE "wallet" SET "sortOrder" = ?, "updatedAt" = ? WHERE "id" = ? AND "userId" = ?`,
            params: [index, nowMs, wid, userId],
          })),
        );
        notify("wallets");
        return { ok: true };
      });
    },

    createWalletGroup(input: unknown): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await assertPro("walletGroups", "گروه‌بندی کیف پول مخصوص اشتراک حرفه‌ای است");
        if (denied) return denied;
        const parsed = walletGroupSchema.safeParse(input);
        if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
        const data = parsed.data;
        const dup = await driver.query<{ id: string }>(
          `SELECT "id" FROM "wallet_group" WHERE "userId" = ? AND "name" = ? LIMIT 1`,
          [userId, data.name],
        );
        if (dup[0]) return invalid({ name: "گروهی با این نام وجود دارد" });

        const maxRows = await driver.query<{ maxSort: number | null }>(
          `SELECT MAX("sortOrder") AS "maxSort" FROM "wallet_group" WHERE "userId" = ?`,
          [userId],
        );
        const id = crypto.randomUUID();
        const nowMs = now().getTime();
        await driver.execute(
          `INSERT INTO "wallet_group" ("id", "userId", "name", "icon", "color", "sortOrder", "createdAt", "updatedAt")
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, userId, data.name, data.icon ?? null, data.color ?? null, data.sortOrder ?? (maxRows[0]?.maxSort ?? -1) + 1, nowMs, nowMs],
        );
        notify("wallets");
        return { ok: true, data: { id } };
      });
    },

    updateWalletGroup(input: unknown): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await assertPro("walletGroups", "گروه‌بندی کیف پول مخصوص اشتراک حرفه‌ای است");
        if (denied) return denied;
        const parsed = walletGroupUpdateSchema.safeParse(input);
        if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
        const data = parsed.data;
        const rows = await driver.query<WalletGroupRowDb>(
          `SELECT * FROM "wallet_group" WHERE "id" = ? AND "userId" = ? LIMIT 1`,
          [data.id, userId],
        );
        if (!rows[0]) return fail("این گروه پیدا نشد");
        const dup = await driver.query<{ id: string }>(
          `SELECT "id" FROM "wallet_group" WHERE "userId" = ? AND "name" = ? AND "id" <> ? LIMIT 1`,
          [userId, data.name, data.id],
        );
        if (dup[0]) return invalid({ name: "گروهی با این نام وجود دارد" });
        await driver.execute(
          `UPDATE "wallet_group" SET "name" = ?, "icon" = ?, "color" = ?, "sortOrder" = ?, "updatedAt" = ?
           WHERE "id" = ? AND "userId" = ?`,
          [data.name, data.icon ?? null, data.color ?? null, data.sortOrder ?? rows[0].sortOrder, now().getTime(), data.id, userId],
        );
        notify("wallets");
        return { ok: true };
      });
    },

    deleteWalletGroup(id: string): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await assertPro("walletGroups", "گروه‌بندی کیف پول مخصوص اشتراک حرفه‌ای است");
        if (denied) return denied;
        const rows = await driver.query<{ id: string }>(
          `SELECT "id" FROM "wallet_group" WHERE "id" = ? AND "userId" = ? LIMIT 1`,
          [id, userId],
        );
        if (!rows[0]) return fail("این گروه پیدا نشد");
        await driver.transaction([
          { sql: `UPDATE "wallet" SET "groupId" = NULL WHERE "userId" = ? AND "groupId" = ?`, params: [userId, id] },
          { sql: `DELETE FROM "wallet_group" WHERE "id" = ? AND "userId" = ?`, params: [id, userId] },
        ]);
        notify("wallets");
        return { ok: true };
      });
    },

    createWalletTransfer(input: unknown): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await assertPro("multipleWallets", "انتقال بین کیف پول‌ها مخصوص اشتراک حرفه‌ای است");
        if (denied) return denied;
        const parsed = walletTransferSchema.safeParse(input);
        if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
        const data = parsed.data;
        if (data.fromWalletId === data.toWalletId) return fail("کیف پول مبدأ و مقصد باید متفاوت باشند");
        const date = dateNoon(data.date);
        if (!date) return invalid({ date: "تاریخ معتبر نیست" });

        const [from, to] = await Promise.all([
          walletFunds(data.fromWalletId),
          walletFunds(data.toWalletId),
        ]);
        if (!from || from.archivedAt !== null) return fail("کیف پول مبدأ معتبر نیست");
        if (!to || to.archivedAt !== null) return fail("کیف پول مقصد معتبر نیست");
        const amountBig = BigInt(data.amount);
        if (!walletCanGoNegative({ type: from.type, allowNegative: from.allowNegative }) && from.balance - amountBig < 0n) {
          return fail(`موجودی کیف پول «${from.name}» برای این عملیات کافی نیست. ثبت موجودی منفی برای این کیف پول غیرفعال است.`);
        }

        const id = crypto.randomUUID();
        const nowMs = now().getTime();
        await driver.execute(
          `INSERT INTO "wallet_transfer" (
             "id", "userId", "fromWalletId", "toWalletId", "amount", "date", "note", "reference", "createdAt"
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, userId, data.fromWalletId, data.toWalletId, moneyToDb(amountBig), dateToDb(date), data.note ?? null, data.reference ?? null, nowMs],
        );
        notify("wallets");
        return { ok: true, data: { id } };
      });
    },

    updateWalletTransfer(input: unknown): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await assertPro("multipleWallets", "ویرایش انتقال بین کیف پول‌ها مخصوص اشتراک حرفه‌ای است");
        if (denied) return denied;
        const parsed = walletTransferUpdateSchema.safeParse(input);
        if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
        const data = parsed.data;
        if (data.fromWalletId === data.toWalletId) return fail("کیف پول مبدأ و مقصد باید متفاوت باشند");
        const date = dateNoon(data.date);
        if (!date) return invalid({ date: "تاریخ معتبر نیست" });

        const rows = await driver.query<TransferRowDb>(
          `SELECT * FROM "wallet_transfer" WHERE "id" = ? AND "userId" = ? LIMIT 1`,
          [data.id, userId],
        );
        const existing = rows[0];
        if (!existing) return fail("این انتقال پیدا نشد");
        if (existing.cancelledAt !== null) return fail("این انتقال قبلاً لغو شده است");

        const [from, to] = await Promise.all([
          walletFunds(data.fromWalletId),
          walletFunds(data.toWalletId),
        ]);
        if (!from || from.archivedAt !== null) return fail("کیف پول مبدأ معتبر نیست");
        if (!to || to.archivedAt !== null) return fail("کیف پول مقصد معتبر نیست");

        const oldAmt = moneyFromDb(existing.amount, "amount");
        let adjustedFromBalance = from.balance;
        if (existing.fromWalletId === data.fromWalletId) adjustedFromBalance += oldAmt;
        if (existing.toWalletId === data.fromWalletId) adjustedFromBalance -= oldAmt;

        const amountBig = BigInt(data.amount);
        if (!walletCanGoNegative({ type: from.type, allowNegative: from.allowNegative }) && adjustedFromBalance - amountBig < 0n) {
          return fail(`موجودی کیف پول «${from.name}» برای این عملیات کافی نیست. ثبت موجودی منفی برای این کیف پول غیرفعال است.`);
        }

        const nowMs = now().getTime();
        const nextId = crypto.randomUUID();
        await driver.transaction([
          { sql: `UPDATE "wallet_transfer" SET "cancelledAt" = ? WHERE "id" = ? AND "userId" = ?`, params: [nowMs, existing.id, userId] },
          {
            sql: `INSERT INTO "wallet_transfer" (
                    "id", "userId", "fromWalletId", "toWalletId", "amount", "date", "note", "reference", "createdAt"
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            params: [nextId, userId, data.fromWalletId, data.toWalletId, moneyToDb(amountBig), dateToDb(date), data.note ?? null, data.reference ?? null, nowMs],
          },
        ]);
        notify("wallets");
        return { ok: true };
      });
    },

    cancelWalletTransfer(id: string): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await assertPro("multipleWallets", "لغو انتقال بین کیف پول‌ها مخصوص اشتراک حرفه‌ای است");
        if (denied) return denied;
        const rows = await driver.query<{ cancelledAt: number | null }>(
          `SELECT "cancelledAt" FROM "wallet_transfer" WHERE "id" = ? AND "userId" = ? LIMIT 1`,
          [id, userId],
        );
        if (!rows[0]) return fail("این انتقال پیدا نشد");
        if (rows[0].cancelledAt !== null) return fail("این انتقال قبلاً لغو شده است");
        await driver.execute(
          `UPDATE "wallet_transfer" SET "cancelledAt" = ? WHERE "id" = ? AND "userId" = ?`,
          [now().getTime(), id, userId],
        );
        notify("wallets");
        return { ok: true };
      });
    },

    upsertBankAccountProfile(input: unknown): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await assertPro("multipleWallets", "مدیریت حساب بانکی محدود به اشتراک حرفه‌ای است");
        if (denied) return denied;
        const parsed = bankAccountProfileSchema.safeParse(input);
        if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
        const data = parsed.data;
        const wRows = await driver.query<{ type: string }>(
          `SELECT "type" FROM "wallet" WHERE "id" = ? AND "userId" = ? AND "deletedAt" IS NULL LIMIT 1`,
          [data.walletId, userId],
        );
        if (!wRows[0]) return fail("کیف پول پیدا نشد");
        if (wRows[0].type !== "BANK" && wRows[0].type !== "CREDIT_CARD") {
          return fail("پروفایل بانکی فقط برای حساب بانکی یا کارت اعتباری مجاز است");
        }
        const nowMs = now().getTime();
        const existing = await driver.query<{ id: string }>(
          `SELECT "id" FROM "bank_account_profile" WHERE "walletId" = ? LIMIT 1`,
          [data.walletId],
        );
        if (existing[0]) {
          await driver.execute(
            `UPDATE "bank_account_profile"
             SET "bankName" = ?, "accountHolderName" = ?, "accountNumber" = ?, "iban" = ?,
                 "branchName" = ?, "accountType" = ?, "description" = ?, "updatedAt" = ?
             WHERE "id" = ?`,
            [
              data.bankName,
              data.accountHolderName || null,
              data.accountNumber || null,
              data.iban || null,
              data.branchName || null,
              data.accountType || null,
              data.description || null,
              nowMs,
              existing[0].id,
            ],
          );
          notify("wallets");
          return { ok: true, data: { id: existing[0].id } };
        }
        const id = crypto.randomUUID();
        await driver.execute(
          `INSERT INTO "bank_account_profile" (
             "id", "userId", "walletId", "bankName", "accountHolderName", "accountNumber",
             "iban", "branchName", "accountType", "description", "createdAt", "updatedAt"
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            userId,
            data.walletId,
            data.bankName,
            data.accountHolderName || null,
            data.accountNumber || null,
            data.iban || null,
            data.branchName || null,
            data.accountType || null,
            data.description || null,
            nowMs,
            nowMs,
          ],
        );
        notify("wallets");
        return { ok: true, data: { id } };
      });
    },

    createBankCard(input: unknown): Promise<ActionResult<{ id: string }>> {
      return serialize(async () => {
        const denied = await assertPro("multipleWallets", "مدیریت کارت بانکی محدود به اشتراک حرفه‌ای است");
        if (denied) return denied as ActionResult<{ id: string }>;
        const parsed = bankCardSchema.safeParse(input);
        if (!parsed.success) return invalid(fieldErrorsOf(parsed.error)) as ActionResult<{ id: string }>;
        const data = parsed.data;
        const wRows = await driver.query<{ type: string }>(
          `SELECT "type" FROM "wallet" WHERE "id" = ? AND "userId" = ? AND "deletedAt" IS NULL LIMIT 1`,
          [data.walletId, userId],
        );
        if (!wRows[0]) return fail("کیف پول پیدا نشد") as ActionResult<{ id: string }>;
        if (wRows[0].type !== "BANK" && wRows[0].type !== "CREDIT_CARD") {
          return fail("پروفایل بانکی فقط برای حساب بانکی یا کارت اعتباری مجاز است") as ActionResult<{ id: string }>;
        }
        const id = crypto.randomUUID();
        const nowMs = now().getTime();
        const stmts = [];
        if (data.isDefault) {
          stmts.push({
            sql: `UPDATE "bank_card" SET "isDefault" = 0, "updatedAt" = ? WHERE "userId" = ? AND "walletId" = ? AND "isDefault" = 1`,
            params: [nowMs, userId, data.walletId],
          });
        }
        stmts.push({
          sql: `INSERT INTO "bank_card" (
                  "id", "userId", "walletId", "title", "last4", "cardHolderName",
                  "expiryMonth", "expiryYear", "cardType", "cardNetwork", "color", "isDefault",
                  "isArchived", "createdAt", "updatedAt"
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
          params: [
            id,
            userId,
            data.walletId,
            data.title,
            data.last4,
            data.cardHolderName || null,
            data.expiryMonth ?? null,
            data.expiryYear ?? null,
            data.cardType ?? "DEBIT",
            data.cardNetwork || null,
            data.color || null,
            boolToDb(data.isDefault ?? false),
            nowMs,
            nowMs,
          ],
        });
        await driver.transaction(stmts);
        notify("wallets");
        return { ok: true, data: { id } };
      });
    },

    updateBankCard(input: unknown): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await assertPro("multipleWallets", "مدیریت کارت بانکی محدود به اشتراک حرفه‌ای است");
        if (denied) return denied;
        const parsed = bankCardUpdateSchema.safeParse(input);
        if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
        const data = parsed.data;
        const rows = await driver.query<{ id: string; walletId: string; isArchived: number }>(
          `SELECT "id", "walletId", "isArchived" FROM "bank_card" WHERE "id" = ? AND "userId" = ? LIMIT 1`,
          [data.id, userId],
        );
        const existing = rows[0];
        if (!existing) return fail("کارت پیدا نشد");
        if (existing.walletId !== data.walletId) return fail("انتقال کارت به کیف پول دیگر مجاز نیست");

        const archived = boolFromDb(existing.isArchived, "isArchived");
        const nowMs = now().getTime();
        const stmts = [];
        if (data.isDefault && !archived) {
          stmts.push({
            sql: `UPDATE "bank_card" SET "isDefault" = 0, "updatedAt" = ? WHERE "userId" = ? AND "walletId" = ? AND "isDefault" = 1 AND "id" <> ?`,
            params: [nowMs, userId, data.walletId, data.id],
          });
        }
        stmts.push({
          sql: `UPDATE "bank_card"
                SET "title" = ?, "last4" = ?, "cardHolderName" = ?, "expiryMonth" = ?,
                    "expiryYear" = ?, "cardType" = ?, "cardNetwork" = ?, "color" = ?,
                    "isDefault" = ?, "updatedAt" = ?
                WHERE "id" = ? AND "userId" = ?`,
          params: [
            data.title,
            data.last4,
            data.cardHolderName || null,
            data.expiryMonth ?? null,
            data.expiryYear ?? null,
            data.cardType ?? "DEBIT",
            data.cardNetwork || null,
            data.color || null,
            boolToDb(archived ? false : (data.isDefault ?? false)),
            nowMs,
            data.id,
            userId,
          ],
        });
        await driver.transaction(stmts);
        notify("wallets");
        return { ok: true };
      });
    },

    archiveBankCard(id: string): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await assertPro("multipleWallets", "مدیریت کارت بانکی محدود به اشتراک حرفه‌ای است");
        if (denied) return denied;
        const nowMs = now().getTime();
        const result = await driver.execute(
          `UPDATE "bank_card" SET "isArchived" = 1, "archivedAt" = ?, "isDefault" = 0, "updatedAt" = ?
           WHERE "id" = ? AND "userId" = ?`,
          [nowMs, nowMs, id, userId],
        );
        if (result.changes === 0) return fail("کارت پیدا نشد");
        notify("wallets");
        return { ok: true };
      });
    },

    restoreBankCard(id: string): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await assertPro("multipleWallets", "مدیریت کارت بانکی محدود به اشتراک حرفه‌ای است");
        if (denied) return denied;
        const result = await driver.execute(
          `UPDATE "bank_card" SET "isArchived" = 0, "archivedAt" = NULL, "updatedAt" = ?
           WHERE "id" = ? AND "userId" = ?`,
          [now().getTime(), id, userId],
        );
        if (result.changes === 0) return fail("کارت پیدا نشد");
        notify("wallets");
        return { ok: true };
      });
    },

    setDefaultBankCard(id: string): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await assertPro("multipleWallets", "مدیریت کارت بانکی محدود به اشتراک حرفه‌ای است");
        if (denied) return denied;
        const rows = await driver.query<{ id: string; walletId: string; isArchived: number }>(
          `SELECT "id", "walletId", "isArchived" FROM "bank_card" WHERE "id" = ? AND "userId" = ? LIMIT 1`,
          [id, userId],
        );
        const card = rows[0];
        if (!card) return fail("کارت پیدا نشد");
        if (boolFromDb(card.isArchived, "isArchived")) {
          return fail("کارت بایگانی‌شده را نمی‌توان پیش‌فرض کرد");
        }
        const nowMs = now().getTime();
        await driver.transaction([
          { sql: `UPDATE "bank_card" SET "isDefault" = 0, "updatedAt" = ? WHERE "userId" = ? AND "walletId" = ? AND "isDefault" = 1`, params: [nowMs, userId, card.walletId] },
          { sql: `UPDATE "bank_card" SET "isDefault" = 1, "updatedAt" = ? WHERE "id" = ? AND "userId" = ?`, params: [nowMs, id, userId] },
        ]);
        notify("wallets");
        return { ok: true };
      });
    },

    removeDefaultBankCard(id: string): Promise<ActionResult> {
      return serialize(async () => {
        const denied = await assertPro("multipleWallets", "مدیریت کارت بانکی محدود به اشتراک حرفه‌ای است");
        if (denied) return denied;
        const result = await driver.execute(
          `UPDATE "bank_card" SET "isDefault" = 0, "updatedAt" = ? WHERE "id" = ? AND "userId" = ?`,
          [now().getTime(), id, userId],
        );
        if (result.changes === 0) return fail("کارت پیدا نشد");
        notify("wallets");
        return { ok: true };
      });
    },
  };
}

export type LocalWalletsStore = ReturnType<typeof createLocalWalletsStore>;
