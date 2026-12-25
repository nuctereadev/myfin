import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NodeSqlDriver } from "./helpers/node-sql-driver";
import { openLocalDatabase } from "../src/lib/local/database";
import { insertRow } from "./helpers/local-fixtures";
import { LOCAL_USER_ID } from "../src/lib/local/tables";
import { moneyFromDb } from "../src/lib/local/codec";
import { CATEGORIES } from "../src/lib/constants";
import { tehranCalendarDate } from "../src/lib/format";
import {
  buildMonthSeries,
  expenseBreakdown,
  lastJalaliMonths,
  monthSlotOf,
  sumByType,
} from "../src/lib/finance";
import { walletTotals } from "../src/lib/ledger";
import {
  NOW,
  atNoon,
  makeStore,
  seedTransactionsFixture,
} from "./helpers/local-transaction-fixtures";

const drivers: NodeSqlDriver[] = [];
const dirs: string[] = [];

async function freshDb() {
  const dir = mkdtempSync(path.join(tmpdir(), "myfin-tx-read-"));
  dirs.push(dir);
  const driver = new NodeSqlDriver(dir);
  drivers.push(driver);
  await openLocalDatabase({ driver });
  return driver;
}

afterEach(async () => {
  for (const driver of drivers.splice(0)) await driver.close().catch(() => undefined);
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function setup() {
  const driver = await freshDb();
  await seedTransactionsFixture(driver);
  return { driver, store: makeStore(driver) };
}

describe("local transactions read path", () => {
  it("returns the server DTO shape, ordering and soft-delete scope", async () => {
    const { store } = await setup();
    const result = await store.getTransactions(LOCAL_USER_ID);
    expect(result.total).toBe(12);
    expect(result.page).toBe(1);
    expect(result.pageCount).toBe(1);
    expect(result.rows.map((row) => row.id)).toEqual([
      "t_duplicate_title",
      "t_month_food",
      "t_month_salary",
      "t_transfer",
      "t_third_party_open",
      "t_third_party_paid",
      "t_excluded",
      "t_refund",
      "t_payment",
      "t_3m_food",
      "t_year_travel",
      "t_last_year",
    ]);
    expect(result.rows.some((row) => row.id === "t_deleted")).toBe(false);

    const first = result.rows[0]!;
    expect(Object.keys(first).sort()).toEqual([
      "affectsCash",
      "affectsReports",
      "amount",
      "budgetId",
      "category",
      "categoryColor",
      "categoryIcon",
      "categoryLabel",
      "createdAt",
      "date",
      "id",
      "kind",
      "note",
      "paymentSource",
      "title",
      "type",
      "walletName",
    ]);
    expect(first).toEqual({
      id: "t_duplicate_title",
      title: "coffee COLD",
      amount: 10000,
      type: "EXPENSE",
      category: "food",
      categoryLabel: CATEGORIES.food.label,
      categoryColor: CATEGORIES.food.color,
      categoryIcon: CATEGORIES.food.icon,
      budgetId: null,
      date: new Date(atNoon("2026-12-24")).toISOString(),
      createdAt: new Date(1005).toISOString(),
      note: null,
      kind: "EXPENSE",
      paymentSource: "OWN_WALLET",
      walletName: "کارت بانکی",
      affectsCash: true,
      affectsReports: true,
    });

    const salary = result.rows.find((row) => row.id === "t_month_salary")!;
    expect(salary.type).toBe("INCOME");
    expect(salary.amount).toBe(3000000);
    const food = result.rows.find((row) => row.id === "t_month_food")!;
    expect(food.budgetId).toBe("b_food");
    expect(food.note).toBe("With Milk");
    const legacy = result.rows.find((row) => row.id === "t_payment")!;
    expect(legacy.walletName).toBeNull();
  });

  it("applies search, category and Jalali range filters like the server", async () => {
    const { store } = await setup();

    expect((await store.getTransactions(LOCAL_USER_ID, { range: "month" })).total).toBe(3);
    expect((await store.getTransactions(LOCAL_USER_ID, { range: "3m" })).total).toBe(10);
    expect((await store.getTransactions(LOCAL_USER_ID, { range: "year" })).total).toBe(11);
    expect((await store.getTransactions(LOCAL_USER_ID, { range: "all" })).total).toBe(12);
    expect((await store.getTransactions(LOCAL_USER_ID, { category: "food" })).total).toBe(5);
    expect(
      (await store.getTransactions(LOCAL_USER_ID, { category: "not-a-category" })).total,
    ).toBe(0);

    const coffee = await store.getTransactions(LOCAL_USER_ID, { q: "coffee" });
    expect(coffee.rows.map((row) => row.id)).toEqual([
      "t_duplicate_title",
      "t_month_food",
    ]);
    const noteSearch = await store.getTransactions(LOCAL_USER_ID, { q: "Milk" });
    expect(noteSearch.rows.map((row) => row.id)).toEqual(["t_month_food"]);
    const persian = await store.getTransactions(LOCAL_USER_ID, { q: "نان" });
    expect(persian.rows.map((row) => row.id)).toEqual(["t_3m_food"]);

    const combined = await store.getTransactions(LOCAL_USER_ID, {
      q: "coffee",
      category: "food",
      range: "month",
    });
    expect(combined.total).toBe(2);
    expect(combined.rows.map((row) => row.id)).toEqual([
      "t_duplicate_title",
      "t_month_food",
    ]);

    // LIKE wildcards from user input must be treated as literal text.
    expect((await store.getTransactions(LOCAL_USER_ID, { q: "%" })).total).toBe(0);
    expect((await store.getTransactions(LOCAL_USER_ID, { q: "_" })).total).toBe(0);

    const beyond = await store.getTransactions(LOCAL_USER_ID, { page: 99 });
    expect(beyond).toEqual({ rows: [], total: 12, page: 99, pageCount: 1 });
  });

  it("paginates with the same page size as the server", async () => {
    const driver = await freshDb();
    for (let i = 0; i < 25; i += 1) {
      await insertRow(driver, "transaction", {
        id: `p_${String(i).padStart(2, "0")}`,
        title: `تراکنش ${i}`,
        amount: String(1000 + i),
        type: "EXPENSE",
        kind: "EXPENSE",
        category: "food",
        date: atNoon(`2026-12-${String((i % 20) + 1).padStart(2, "0")}`),
        createdAt: 1000 + i,
        updatedAt: 1000 + i,
      });
    }
    const store = makeStore(driver);
    const first = await store.getTransactions(LOCAL_USER_ID, { page: 1 });
    const second = await store.getTransactions(LOCAL_USER_ID, { page: 2 });
    expect(first.total).toBe(25);
    expect(first.pageCount).toBe(2);
    expect(first.rows).toHaveLength(20);
    expect(second.rows).toHaveLength(5);
    expect(new Set([...first.rows, ...second.rows].map((row) => row.id)).size).toBe(25);
    expect(second.page).toBe(2);
    expect(second.pageCount).toBe(2);
  });

  it("resolves custom categories and falls back for unknown keys", async () => {
    const driver = await freshDb();
    await insertRow(driver, "category", {
      id: "cat_pet",
      name: "حیوان خانگی",
      icon: "HeartPulse",
      color: "#EC4899",
      type: "EXPENSE",
      createdAt: 1,
    });
    await insertRow(driver, "transaction", {
      id: "c1",
      title: "ویزیت",
      amount: "120000",
      type: "EXPENSE",
      kind: "EXPENSE",
      category: "custom:cat_pet",
      date: atNoon("2026-12-24"),
      createdAt: 1,
      updatedAt: 1,
    });
    await insertRow(driver, "transaction", {
      id: "c2",
      title: "قدیمی",
      amount: "5000",
      type: "EXPENSE",
      kind: "EXPENSE",
      category: "removed_key",
      date: atNoon("2026-12-23"),
      createdAt: 2,
      updatedAt: 2,
    });
    const store = makeStore(driver);
    const result = await store.getTransactions(LOCAL_USER_ID);
    const pet = result.rows.find((row) => row.id === "c1")!;
    expect(pet.categoryLabel).toBe("حیوان خانگی");
    expect(pet.categoryColor).toBe("#EC4899");
    expect(pet.categoryIcon).toBe("HeartPulse");
    const unknown = result.rows.find((row) => row.id === "c2")!;
    expect(unknown.categoryLabel).toBe("سایر موارد");
    expect(unknown.categoryColor).toBe("#78839B");
    expect(unknown.categoryIcon).toBe("MoreHorizontal");
  });

  it("matches the current version metrics for the same data", async () => {
    const { driver, store } = await setup();
    const raw = await driver.query<{
      id: string;
      type: string;
      amount: string;
      affectsReports: number;
      affectsCash: number;
      kind: string;
      linkedDebtId: string | null;
      category: string;
      date: number;
      walletId: string | null;
    }>(
      `SELECT "id", "type", "amount", "affectsReports", "affectsCash", "kind", "linkedDebtId", "category", "date", "walletId" FROM "transaction" WHERE "deletedAt" IS NULL`,
    );
    const list = await store.getTransactions(LOCAL_USER_ID);
    expect(list.total).toBe(raw.length);
    expect(list.total).toBe(12);

    const reportRows = raw.filter((row) => row.affectsReports === 1);
    let income = 0n;
    let expense = 0n;
    for (const row of reportRows) {
      const amount = moneyFromDb(row.amount, "amount");
      if (row.type === "INCOME") income += amount;
      else expense += amount;
    }
    expect(income).toBe(3_000_000n);
    expect(expense).toBe(1_550_000n);

    const reportPoints = reportRows.map((row) => ({
      amount: Number(moneyFromDb(row.amount, "amount")),
      type: row.type as "INCOME" | "EXPENSE",
      category: row.category,
      date: new Date(row.date),
    }));
    expect(sumByType(reportPoints)).toEqual({ income: 3_000_000, expense: 1_550_000 });
    const now = tehranCalendarDate(NOW);
    const months = lastJalaliMonths(12, now);
    const series = buildMonthSeries(reportPoints, months);
    const currentKey = monthSlotOf(now).key;
    const currentPoints = reportPoints.filter(
      (point) => monthSlotOf(point.date).key === currentKey,
    );
    expect(series[series.length - 1]).toMatchObject({
      key: currentKey,
      income: 3_000_000,
      expense: 210_000,
      net: 2_790_000,
    });
    expect(expenseBreakdown(currentPoints)).toEqual([
      expect.objectContaining({ key: "food", amount: 210_000, percent: 100 }),
    ]);

    // Wallet balances: initial + cash transactions + non-cancelled transfers.
    const cashRows = raw.filter(
      (row) => row.walletId === "w_bank" && row.affectsCash === 1,
    );
    let expectedBank = 10_000_000n;
    for (const row of cashRows) {
      const amount = moneyFromDb(row.amount, "amount");
      expectedBank += row.type === "INCOME" ? amount : -amount;
    }
    const transfers = await driver.query<{
      fromWalletId: string;
      toWalletId: string;
      amount: string;
    }>(
      `SELECT "fromWalletId", "toWalletId", "amount" FROM "wallet_transfer" WHERE "cancelledAt" IS NULL`,
    );
    for (const transfer of transfers) {
      const amount = moneyFromDb(transfer.amount, "amount");
      if (transfer.fromWalletId === "w_bank") expectedBank -= amount;
      if (transfer.toWalletId === "w_bank") expectedBank += amount;
    }
    expect(expectedBank).toBe(12_710_000n);
    expect(await store.getWalletBalance(LOCAL_USER_ID, "w_bank")).toBe(expectedBank);
    expect(await store.getWalletBalance(LOCAL_USER_ID, "w_cash")).toBe(300_000n);
    expect(await store.getWalletBalance(LOCAL_USER_ID, "w_credit")).toBe(0n);
    expect(await store.getWalletBalance(LOCAL_USER_ID, "w_neg")).toBe(100_000n);
    expect(await store.getWalletBalance(LOCAL_USER_ID, "w_archived")).toBe(1_000n);
    expect(await store.getWalletBalance(LOCAL_USER_ID, "missing")).toBeNull();

    const walletSummary = walletTotals([
      { type: "BANK", balance: 12_710_000n, archived: false },
      { type: "CASH", balance: 300_000n, archived: false },
      { type: "CASH", balance: 100_000n, archived: false },
      { type: "CREDIT_CARD", balance: 0n, archived: false },
      { type: "BANK", balance: 1_000n, archived: true },
    ]);
    expect(walletSummary.totalCash).toBe(13_110_000n);
    expect(walletSummary.totalBank).toBe(12_710_000n);
    expect(walletSummary.activeCount).toBe(4);
    expect(walletSummary.archivedCount).toBe(1);

    // Transfer, debt-linked and report-excluded transactions keep their flags.
    const transferRow = list.rows.find((row) => row.id === "t_transfer")!;
    expect(transferRow.kind).toBe("TRANSFER");
    expect(transferRow.affectsReports).toBe(false);
    expect(transferRow.affectsCash).toBe(true);
    expect(raw.filter((row) => row.linkedDebtId !== null).map((row) => row.linkedDebtId).sort()).toEqual([
      "debt_open",
      "debt_paid",
    ]);
    for (const id of ["t_third_party_open", "t_third_party_paid"]) {
      const row = list.rows.find((item) => item.id === id)!;
      expect(row.kind).toBe("THIRD_PARTY_PURCHASE");
      expect(row.affectsCash).toBe(false);
      expect(row.affectsReports).toBe(true);
    }
    const excluded = list.rows.find((row) => row.id === "t_excluded")!;
    expect(excluded.affectsReports).toBe(false);
    expect(excluded.affectsCash).toBe(true);
  });
});
