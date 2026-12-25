import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NodeSqlDriver } from "./helpers/node-sql-driver";
import { insertRow } from "./helpers/local-fixtures";
import { openLocalDatabase } from "../src/lib/local/database";
import { notifyReferenceChanged, subscribeReferenceChanges } from "../src/lib/local/reference-events";
import { createLocalReferenceStore } from "../src/lib/local/reference-store";
import { NOW, seedTransactionsFixture } from "./helpers/local-transaction-fixtures";

const drivers: NodeSqlDriver[] = [];
const dirs: string[] = [];

async function freshDb() {
  const dir = mkdtempSync(path.join(tmpdir(), "myfin-ref-events-"));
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

describe("local reference events", () => {
  it("reloads categories and wallets for subscribers after local changes", async () => {
    const { driver } = await freshDb();
    await seedTransactionsFixture(driver);
    const store = createLocalReferenceStore({ driver, now: NOW });
    try {
      await store.refresh();
      let updates = 0;
      const changes: string[] = [];
      const unsubscribeStore = store.subscribe(() => {
        updates += 1;
      });
      const unsubscribeBus = subscribeReferenceChanges((change) => changes.push(change));

      await insertRow(driver, "category", {
        id: "cat_new",
        name: "اشتراک",
        icon: "Repeat",
        color: "#2563EB",
        type: "EXPENSE",
        createdAt: 9000,
      });
      notifyReferenceChanged("categories");
      await waitFor(() =>
        Boolean(store.getSnapshot()?.categories.some((item) => item.key === "custom:cat_new")),
      );
      expect(store.getSnapshot()?.categories.find((item) => item.key === "custom:cat_new"))
        .toMatchObject({ label: "اشتراک", custom: true });
      expect(updates).toBeGreaterThan(0);
      expect(changes).toContain("categories");

      await insertRow(driver, "wallet", {
        id: "w_new",
        name: "کیف جدید",
        type: "CASH",
        initialBalance: "75000",
        sortOrder: 9,
      });
      notifyReferenceChanged("wallets");
      await waitFor(() =>
        Boolean(store.getSnapshot()?.walletOptions.some((item) => item.id === "w_new")),
      );
      expect(store.getSnapshot()?.walletOptions.find((item) => item.id === "w_new")).toMatchObject({
        name: "کیف جدید",
        balance: 75_000,
      });

      await driver.execute(`UPDATE "wallet" SET "name" = ? WHERE "id" = ?`, ["کیف اصلی", "w_bank"]);
      notifyReferenceChanged("wallets");
      await waitFor(() =>
        store.getSnapshot()?.walletOptions.find((item) => item.id === "w_bank")?.name === "کیف اصلی",
      );

      unsubscribeStore();
      unsubscribeBus();
    } finally {
      store.dispose();
    }
  });

  it("persists the balance-privacy toggle locally and notifies listeners", async () => {
    const { driver } = await freshDb();
    const store = createLocalReferenceStore({ driver, now: NOW });
    try {
      await store.refresh();
      expect(store.getSnapshot()?.settings.hideBalance).toBe(false);
      let updates = 0;
      const unsubscribe = store.subscribe(() => {
        updates += 1;
      });
      const changes: string[] = [];
      const unsubscribeBus = subscribeReferenceChanges((change) => changes.push(change));

      const next = await store.setHideBalance(true);
      expect(next.settings.hideBalance).toBe(true);
      expect(store.getSnapshot()?.settings.hideBalance).toBe(true);
      expect(updates).toBeGreaterThan(0);
      expect(changes).toContain("settings");

      const rows = await driver.query<{ hideBalance: number }>(
        `SELECT "hideBalance" FROM "user_settings" WHERE "userId" = ?`,
        ["local"],
      );
      expect(rows[0]?.hideBalance).toBe(1);

      const after = await store.setHideBalance(false);
      expect(after.settings.hideBalance).toBe(false);
      unsubscribe();
      unsubscribeBus();
    } finally {
      store.dispose();
    }
  });

  it("reloads wallet balances when a transaction event fires", async () => {
    const { driver } = await freshDb();
    await seedTransactionsFixture(driver);
    const store = createLocalReferenceStore({ driver, now: NOW });
    try {
      await store.refresh();
      expect(store.getSnapshot()?.walletOptions.find((item) => item.id === "w_cash")?.balance)
        .toBe(300_000);

      await insertRow(driver, "transaction", {
        id: "t_new_cash",
        title: "خرید نقدی",
        amount: "40000",
        type: "EXPENSE",
        kind: "EXPENSE",
        category: "food",
        date: NOW.getTime(),
        walletId: "w_cash",
        affectsCash: 1,
        affectsReports: 1,
        paymentSource: "OWN_WALLET",
        createdAt: 5000,
        updatedAt: 5000,
      });
      notifyReferenceChanged("transactions");
      await waitFor(
        () =>
          store.getSnapshot()?.walletOptions.find((item) => item.id === "w_cash")?.balance ===
          260_000,
      );
      expect(store.getSnapshot()?.walletOptions.find((item) => item.id === "w_cash")?.balance)
        .toBe(260_000);
    } finally {
      store.dispose();
    }
  });
});
