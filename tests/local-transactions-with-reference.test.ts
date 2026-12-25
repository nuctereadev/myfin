import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NodeSqlDriver } from "./helpers/node-sql-driver";
import { openLocalDatabase } from "../src/lib/local/database";
import { getLocalReferenceSnapshot } from "../src/lib/local/reference";
import { notifyReferenceChanged } from "../src/lib/local/reference-events";
import { createLocalReferenceStore } from "../src/lib/local/reference-store";
import { createLocalTransactions } from "../src/lib/local/transactions";
import { LOCAL_USER_ID } from "../src/lib/local/tables";
import {
  NOW,
  PRO,
  seedTransactionsFixture,
} from "./helpers/local-transaction-fixtures";

const drivers: NodeSqlDriver[] = [];
const dirs: string[] = [];

async function freshDb() {
  const dir = mkdtempSync(path.join(tmpdir(), "myfin-tx-ref-"));
  dirs.push(dir);
  const driver = new NodeSqlDriver(dir);
  drivers.push(driver);
  await openLocalDatabase({ driver });
  return { dir, driver };
}

async function waitFor(check: () => boolean, timeout = 1500): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeout) throw new Error("waitFor timed out");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

afterEach(async () => {
  for (const driver of drivers.splice(0)) await driver.close().catch(() => undefined);
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function balanceOf(snapshot: Awaited<ReturnType<typeof getLocalReferenceSnapshot>>, id: string) {
  return snapshot.walletOptions.find((wallet) => wallet.id === id)?.balance;
}

describe("local transactions with local reference data", () => {
  it("creates, updates and deletes using local categories, wallets and settings", async () => {
    const { driver } = await freshDb();
    await seedTransactionsFixture(driver);

    const reference = createLocalReferenceStore({ driver, now: NOW });
    const store = createLocalTransactions({
      driver,
      now: () => NOW,
      entitlements: PRO,
      onChange: () => notifyReferenceChanged("transactions"),
    });

    try {
      const initial = await getLocalReferenceSnapshot(driver, { now: NOW });
      expect(initial.settings.currency).toBe("TOMAN");
      expect(initial.categories.some((item) => item.key === "custom:cat_food_custom")).toBe(true);
      expect(initial.walletOptions.map((wallet) => wallet.id)).toContain("w_cash");
      expect(balanceOf(initial, "w_cash")).toBe(300_000);
      expect(balanceOf(initial, "w_bank")).toBe(12_710_000);

      await reference.refresh();

      const created = await store.createTransaction({
        title: "ناهار کاری",
        amount: "123456",
        type: "EXPENSE",
        category: "custom:cat_food_custom",
        date: "2026-12-25",
        walletId: "w_cash",
      });
      expect(created.ok).toBe(true);
      const id = (created as { ok: true; data?: { id: string } }).data!.id;

      const list = await store.getTransactions(LOCAL_USER_ID, { q: "ناهار" });
      expect(list.total).toBe(1);
      expect(list.rows[0]).toMatchObject({
        id,
        title: "ناهار کاری",
        amount: 123_456,
        category: "custom:cat_food_custom",
        categoryLabel: "خوراک",
        walletName: "نقدی",
      });
      await waitFor(() => balanceOf(reference.getSnapshot()!, "w_cash") === 176_544);
      expect(balanceOf(reference.getSnapshot()!, "w_bank")).toBe(12_710_000);

      const updated = await store.updateTransaction(id, {
        title: "ناهار جلسه",
        amount: "200000",
        type: "EXPENSE",
        category: "food",
        date: "2026-12-24",
        walletId: "w_bank",
        note: "با کارت",
      });
      expect(updated).toEqual({ ok: true });
      const updatedRow = (await store.getTransactions(LOCAL_USER_ID, { q: "ناهار جلسه" })).rows[0];
      expect(updatedRow).toMatchObject({
        title: "ناهار جلسه",
        amount: 200_000,
        categoryLabel: "خوراک و نوشیدنی",
        walletName: "کارت بانکی",
      });
      await waitFor(() => balanceOf(reference.getSnapshot()!, "w_bank") === 12_510_000);
      expect(balanceOf(reference.getSnapshot()!, "w_cash")).toBe(300_000);

      const removed = await store.deleteTransaction(id);
      expect(removed).toEqual({ ok: true });
      expect((await store.getTransactions(LOCAL_USER_ID, { q: "ناهار جلسه" })).total).toBe(0);
      await waitFor(() => balanceOf(reference.getSnapshot()!, "w_bank") === 12_710_000);
      expect(balanceOf(reference.getSnapshot()!, "w_cash")).toBe(300_000);
      expect(reference.getSnapshot()!.primaryWallet?.id).toBe("w_bank");
    } finally {
      reference.dispose();
    }
  });
});
