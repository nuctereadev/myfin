import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NodeSqlDriver } from "./helpers/node-sql-driver";
import { openLocalDatabase } from "../src/lib/local/database";
import { SCHEMA_VERSION } from "../src/lib/local/schema";
import { LOCAL_USER_ID } from "../src/lib/local/tables";
import {
  NOW,
  PRO,
  makeStore,
  seedTransactionsFixture,
} from "./helpers/local-transaction-fixtures";

const drivers: NodeSqlDriver[] = [];
const dirs: string[] = [];

async function freshDb() {
  const dir = mkdtempSync(path.join(tmpdir(), "myfin-tx-persist-"));
  dirs.push(dir);
  const driver = new NodeSqlDriver(dir);
  drivers.push(driver);
  await openLocalDatabase({ driver });
  return { dir, driver };
}

afterEach(async () => {
  for (const driver of drivers.splice(0)) await driver.close().catch(() => undefined);
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("local transactions persistence", () => {
  it("keeps created, updated and deleted rows after closing and reopening", async () => {
    const { dir, driver } = await freshDb();
    await seedTransactionsFixture(driver);
    const store = makeStore(driver, { entitlements: PRO });

    const created = await store.createTransaction({
      title: "تراکنش ماندگار",
      amount: "123456",
      type: "EXPENSE",
      category: "food",
      date: "2026-12-25",
      walletId: "w_cash",
    });
    expect(created.ok).toBe(true);
    const newId = (created as { ok: true; data?: { id: string } }).data!.id;
    expect(
      await store.updateTransaction("t_month_food", {
        title: "ویرایش قبل از بستن",
        amount: "175000",
        type: "EXPENSE",
        category: "food",
        date: "2026-12-24",
        note: "دائم",
      }),
    ).toEqual({ ok: true });
    expect(await store.deleteTransaction("t_duplicate_title")).toEqual({ ok: true });

    const listBefore = await store.getTransactions(LOCAL_USER_ID);
    const bankBefore = await store.getWalletBalance(LOCAL_USER_ID, "w_bank");
    const cashBefore = await store.getWalletBalance(LOCAL_USER_ID, "w_cash");
    expect(cashBefore).toBe(176_544n);
    expect(listBefore.rows.some((row) => row.id === "t_duplicate_title")).toBe(false);
    expect(listBefore.rows.some((row) => row.id === newId)).toBe(true);

    await driver.close();
    const reopened = new NodeSqlDriver(dir);
    drivers.push(reopened);
    const opened = await openLocalDatabase({ driver: reopened });
    expect(opened.migration.applied).toEqual([]);
    expect(opened.migration.to).toBe(SCHEMA_VERSION);
    const reopenedStore = makeStore(reopened, { entitlements: PRO });

    const listAfter = await reopenedStore.getTransactions(LOCAL_USER_ID);
    expect(listAfter).toEqual(listBefore);
    expect(await reopenedStore.getWalletBalance(LOCAL_USER_ID, "w_bank")).toBe(bankBefore);
    expect(await reopenedStore.getWalletBalance(LOCAL_USER_ID, "w_cash")).toBe(cashBefore);
    const updated = listAfter.rows.find((row) => row.id === "t_month_food")!;
    expect(updated).toMatchObject({
      title: "ویرایش قبل از بستن",
      amount: 175000,
      note: "دائم",
      createdAt: new Date(1000).toISOString(),
    });
    expect(updated.date).toBe(new Date(Date.parse("2026-12-24T12:00:00.000Z")).toISOString());
    const createdAfter = listAfter.rows.find((row) => row.id === newId)!;
    expect(createdAfter).toMatchObject({
      title: "تراکنش ماندگار",
      amount: 123456,
      walletName: "نقدی",
    });
    const softDeleted = await reopened.query(`SELECT "deletedAt" FROM "transaction" WHERE "id" = ?`, [
      "t_duplicate_title",
    ]);
    expect(softDeleted[0]?.deletedAt).toBe(NOW.getTime());
  });

  it("serializes concurrent writes without losing or duplicating rows", async () => {
    const { driver } = await freshDb();
    await seedTransactionsFixture(driver);
    const store = makeStore(driver, { entitlements: PRO });
    const results = await Promise.all(
      Array.from({ length: 5 }, (_, index) =>
        store.createTransaction({
          title: `همزمان ${index}`,
          amount: String(1000 + index),
          type: "EXPENSE",
          category: "food",
          date: "2026-12-25",
        }),
      ),
    );
    expect(results.every((result) => result.ok)).toBe(true);
    const ids = new Set(
      results.map((result) => (result as { ok: true; data?: { id: string } }).data!.id),
    );
    expect(ids.size).toBe(5);
    const list = await store.getTransactions(LOCAL_USER_ID, { q: "همزمان" });
    expect(list.total).toBe(5);
    expect(new Set(list.rows.map((row) => row.id))).toEqual(ids);
  });
});
