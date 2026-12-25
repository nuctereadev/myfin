import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NodeSqlDriver } from "./helpers/node-sql-driver";
import { insertRow } from "./helpers/local-fixtures";
import { openLocalDatabase } from "../src/lib/local/database";
import { LOCAL_USER_ID } from "../src/lib/local/tables";
import { FEATURES } from "../src/lib/feature-defs";
import {
  DEFAULT_LOCAL_ENTITLEMENTS,
  DEFAULT_LOCAL_SETTINGS,
  getLocalFeatureKeys,
  getLocalNotifications,
  getLocalReferenceSnapshot,
  getLocalSettings,
  getLocalWalletOptions,
  getLocalWalletOverview,
  setLocalHideBalance,
} from "../src/lib/local/reference";
import { NOW, seedTransactionsFixture } from "./helpers/local-transaction-fixtures";

const drivers: NodeSqlDriver[] = [];
const dirs: string[] = [];

async function freshDb() {
  const dir = mkdtempSync(path.join(tmpdir(), "myfin-ref-"));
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

describe("local reference reads", () => {
  it("reads settings with server defaults and maps stored flags", async () => {
    const { driver } = await freshDb();
    expect(await getLocalSettings(driver)).toEqual(DEFAULT_LOCAL_SETTINGS);

    await insertRow(driver, "user_settings", {
      id: "us1",
      currency: "RIAL",
      hideBalance: 1,
      dashboardBalanceMode: "TOTAL",
      reduceMotion: 1,
      notifyPayments: 0,
      notifyWeekly: 1,
      notifyGoals: 0,
    });
    expect(await getLocalSettings(driver, LOCAL_USER_ID)).toEqual({
      currency: "RIAL",
      hideBalance: true,
      dashboardBalanceMode: "TOTAL",
      reduceMotion: true,
      notifyPayments: false,
      notifyWeekly: true,
      notifyGoals: false,
    });

    await setLocalHideBalance(driver, false, { now: NOW });
    expect((await getLocalSettings(driver)).hideBalance).toBe(false);
    expect((await getLocalSettings(driver)).currency).toBe("RIAL");
  });

  it("reads built-in and custom categories in the server order", async () => {
    const { driver } = await freshDb();
    await seedTransactionsFixture(driver);
    const snapshot = await getLocalReferenceSnapshot(driver, { now: NOW });
    const builtin = snapshot.categories.filter((item) => !item.custom);
    const custom = snapshot.categories.filter((item) => item.custom);
    expect(builtin.find((item) => item.key === "food")).toMatchObject({
      label: "خوراک و نوشیدنی",
      type: "EXPENSE",
      custom: false,
    });
    expect(custom.map((item) => item.key)).toEqual([
      "custom:cat_food_custom",
      "custom:cat_pet",
    ]);
    expect(custom[0]).toMatchObject({
      label: "خوراک",
      icon: "Utensils",
      color: "#F59E0B",
      type: "EXPENSE",
      custom: true,
    });
  });

  it("computes wallet options and balances with the ledger helpers", async () => {
    const { driver } = await freshDb();
    await seedTransactionsFixture(driver);
    const overview = await getLocalWalletOverview(driver);
    const options = await getLocalWalletOptions(driver);
    expect(options).toEqual(overview.walletOptions);
    expect(options.map((wallet) => wallet.id)).toEqual([
      "w_bank",
      "w_cash",
      "w_credit",
      "w_neg",
    ]);
    const byId = new Map(options.map((wallet) => [wallet.id, wallet]));
    expect(byId.get("w_bank")).toMatchObject({
      name: "کارت بانکی",
      type: "BANK",
      currency: "TOMAN",
      balance: 12_710_000,
      isPrimary: true,
    });
    expect(byId.get("w_cash")?.balance).toBe(300_000);
    expect(byId.get("w_credit")?.balance).toBe(0);
    expect(byId.get("w_neg")?.balance).toBe(100_000);
    expect(overview.wallets).toHaveLength(5);
    expect(overview.wallets.find((wallet) => wallet.id === "w_archived")).toMatchObject({
      archivedAt: 100,
      balance: 1_000,
    });
    expect(overview.unassignedCash).toBe(-460_000);
    expect(overview.totalCash).toBe(12_650_000);
    expect(overview.primaryWallet).toEqual({
      id: "w_bank",
      name: "کارت بانکی",
      balance: 12_710_000,
      currency: "TOMAN",
    });
    expect(overview.cashBalance).toBeNull();
  });

  it("falls back to legacy cash or the first active wallet like the server layout", async () => {
    const { driver } = await freshDb();
    await insertRow(driver, "transaction", {
      id: "legacy",
      title: "قدیمی",
      amount: "250000",
      type: "INCOME",
      kind: "INCOME",
      category: "salary",
      date: NOW.getTime(),
      walletId: null,
      affectsCash: 1,
      affectsReports: 1,
      createdAt: 1,
      updatedAt: 1,
    });
    let overview = await getLocalWalletOverview(driver);
    expect(overview.primaryWallet).toBeNull();
    expect(overview.unassignedCash).toBe(250_000);
    expect(overview.cashBalance).toBe(250_000);
    expect(overview.totalCash).toBe(250_000);

    await insertRow(driver, "wallet", {
      id: "w_only",
      name: "کیف اول",
      type: "CASH",
      initialBalance: "50000",
      isPrimary: 0,
    });
    await insertRow(driver, "transaction", {
      id: "assigned",
      title: "واریز",
      amount: "50000",
      type: "INCOME",
      kind: "INCOME",
      category: "salary",
      date: NOW.getTime(),
      walletId: "w_only",
      affectsCash: 1,
      affectsReports: 1,
      createdAt: 2,
      updatedAt: 2,
    });
    overview = await getLocalWalletOverview(driver);
    // Legacy unassigned cash still wins over the fallback wallet.
    expect(overview.primaryWallet).toBeNull();
    expect(overview.cashBalance).toBe(250_000);
    expect(overview.totalCash).toBe(350_000);

    await driver.execute(`DELETE FROM "transaction" WHERE "id" = ?`, ["legacy"]);
    overview = await getLocalWalletOverview(driver);
    expect(overview.primaryWallet).toMatchObject({ id: "w_only", balance: 100_000 });
    expect(overview.cashBalance).toBeNull();
  });

  it("merges stored feature flags with pure defaults", async () => {
    const { driver } = await freshDb();
    const defaults = await getLocalFeatureKeys(driver);
    for (const feature of FEATURES) {
      expect(defaults[feature.key]).toBe(feature.defaultEnabled);
    }
    await insertRow(driver, "user_feature", { id: "uf1", key: "tasks", enabled: 1 });
    const merged = await getLocalFeatureKeys(driver);
    expect(merged.tasks).toBe(true);
    const other = FEATURES.find((feature) => feature.key !== "tasks")!;
    expect(merged[other.key]).toBe(other.defaultEnabled);
  });

  it("returns the full local snapshot with fail-closed entitlements", async () => {
    const { driver } = await freshDb();
    await seedTransactionsFixture(driver);
    const snapshot = await getLocalReferenceSnapshot(driver, { now: NOW });
    expect(snapshot.entitlements).toEqual(DEFAULT_LOCAL_ENTITLEMENTS);
    expect(snapshot.settings).toEqual(DEFAULT_LOCAL_SETTINGS);
    expect(snapshot.walletOptions).toHaveLength(4);
    expect(snapshot.primaryWallet?.id).toBe("w_bank");
    const custom = await getLocalReferenceSnapshot(driver, {
      now: NOW,
      entitlements: { plan: "PRO", multipleWallets: true },
    });
    expect(custom.entitlements.plan).toBe("PRO");
    expect(custom.entitlements.multipleWallets).toBe(true);
    expect(custom.entitlements.thirdPartyPurchases).toBe(false);
  });

  it("builds local shell notifications from SQLite rows", async () => {
    const { driver } = await freshDb();
    await insertRow(driver, "user_settings", {
      id: "us1",
      notifyPayments: 1,
      notifyWeekly: 1,
      notifyGoals: 1,
    });
    await insertRow(driver, "payment", {
      id: "pay_soon",
      title: "اجاره",
      amount: "100",
      dueDate: Date.parse("2026-12-28T12:00:00.000Z"),
      kind: "BILL",
      paidAt: null,
      cancelledAt: null,
    });
    await insertRow(driver, "goal", {
      id: "goal_done",
      title: "پس‌انداز",
      targetAmount: "1000",
      savedAmount: "1000",
    });
    await insertRow(driver, "task", {
      id: "task_today",
      title: "تماس",
      kind: "TASK",
      status: "OPEN",
      recurrence: "NONE",
      dueDate: Date.parse("2026-12-25T12:00:00.000Z"),
      reminderDays: 1,
    });
    const notifications = await getLocalNotifications(driver, { now: NOW });
    const ids = notifications.map((item) => item.id);
    expect(ids).toContain("weekly-review");
    expect(ids).toContain("pay-soon-pay_soon");
    expect(ids).toContain("goal-goal_done");
    expect(ids).toContain("task-today-task_today");
    expect(notifications.length).toBeLessThanOrEqual(6);
  });
});
