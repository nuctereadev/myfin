import { describe, expect, it, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { openLocalDatabase } from "@/lib/local/database";
import { createLocalStore } from "@/lib/local/store";
import type { LocalLicenseSnapshot } from "@/lib/local/entitlements";
import { NodeSqlDriver } from "./helpers/node-sql-driver";

const dirs: string[] = [];

const openDrivers: NodeSqlDriver[] = [];

async function makeTempStore(license: LocalLicenseSnapshot | null = { plan: "PRO", valid: true, reason: "valid" }) {
  const dir = mkdtempSync(path.join(tmpdir(), "myfin-all-modules-"));
  dirs.push(dir);
  const driver = new NodeSqlDriver(path.join(dir, "myfin.db"));
  openDrivers.push(driver);
  await openLocalDatabase({ driver });
  let currentLicense = license;
  const changes: string[] = [];
  const store = createLocalStore({
    driver,
    now: () => new Date("2026-12-25T10:00:00.000Z"),
    getLicense: () => currentLicense,
    onChange: (scope) => changes.push(scope),
  });
  return {
    driver,
    store,
    changes,
    setLicense(next: LocalLicenseSnapshot | null) {
      currentLicense = next;
    },
    dbPath: path.join(dir, "myfin.db"),
  };
}

afterEach(async () => {
  while (openDrivers.length > 0) {
    const drv = openDrivers.pop()!;
    await drv.close().catch(() => undefined);
  }
  while (dirs.length > 0) {
    const dir = dirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("local all-modules SQLite stores", () => {
  it("enforces FREE vs PRO entitlements and preserves data on lapse", async () => {
    const { store, setLicense, driver } = await makeTempStore(null);

    // Default FREE: cannot create wallet (requires Pro multipleWallets), custom category, or Pro theme
    const wFail = await store.wallets.createWallet({
      name: "بانک",
      type: "BANK",
      initialBalance: 1000,
    });
    expect(wFail.ok).toBe(false);

    const catFail = await store.settings.createCategory({
      name: "تفریح ویژه",
      type: "EXPENSE",
    });
    expect(catFail.ok).toBe(false);

    const themeFail = await store.settings.updateThemePreference({
      themeName: "emerald",
      themeMode: "dark",
    });
    expect(themeFail.ok).toBe(false);

    // Can create up to 3 goals and 5 budgets on FREE
    for (let i = 1; i <= 3; i += 1) {
      const g = await store.goals.create({ title: `هدف ${i}`, targetAmount: 1_000_000 });
      expect(g.ok).toBe(true);
    }
    const g4 = await store.goals.create({ title: "هدف ۴", targetAmount: 1_000_000 });
    expect(g4.ok).toBe(false);

    // Upgrade to PRO -> unlimited goals, Pro themes, custom categories, wallets unlocked
    setLicense({ plan: "PRO", valid: true, reason: "valid" });
    expect((await store.goals.create({ title: "هدف ۴", targetAmount: 1_000_000 })).ok).toBe(true);
    expect(
      (await store.settings.updateThemePreference({ themeName: "emerald", themeMode: "dark" })).ok,
    ).toBe(true);
    expect((await store.settings.createCategory({ name: "کافه", type: "EXPENSE" })).ok).toBe(true);
    expect(
      (await store.wallets.createWallet({ name: "بانک ملت", type: "BANK", initialBalance: 5_000_000 })).ok,
    ).toBe(true);

    // Lapse back to FREE -> existing 4 goals, wallet, custom category, stored Pro theme remain intact!
    setLicense({ plan: "FREE", valid: false, reason: "expired" });
    const goalsAfterLapse = await store.goals.list();
    expect(goalsAfterLapse.length).toBe(4);
    const walletsAfterLapse = await store.wallets.getOverview();
    expect(walletsAfterLapse.wallets.length).toBe(1);
    const settingsAfterLapse = await store.settings.getSettings();
    expect(settingsAfterLapse.themeName).toBe("ocean");
    expect(settingsAfterLapse.storedThemeName).toBe("emerald");
    expect(settingsAfterLapse.themeMode).toBe("dark");

    await driver.close();
  });

  it("supports wallets, groups, transfers, bank cards, and reconciliation documents", async () => {
    const { store, driver } = await makeTempStore();

    const gRes = await store.wallets.createWalletGroup({ name: "حساب‌های روزمره" });
    expect(gRes.ok).toBe(true);
    if (!gRes.ok) throw new Error(gRes.error);
    const groupId = (gRes.data as { id: string }).id;

    const w1Res = await store.wallets.createWallet({
      name: "ملی",
      type: "BANK",
      initialBalance: 10_000_000,
      groupId,
    });
    const w2Res = await store.wallets.createWallet({
      name: "نقدی",
      type: "CASH",
      initialBalance: 1_000_000,
    });
    expect(w1Res.ok).toBe(true);
    expect(w2Res.ok).toBe(true);
    if (!w1Res.ok || !w2Res.ok) throw new Error("wallet create failed");
    const w1 = (w1Res.data as { id: string }).id;
    const w2 = (w2Res.data as { id: string }).id;

    const tr = await store.wallets.createWalletTransfer({
      fromWalletId: w1,
      toWalletId: w2,
      amount: 2_500_000,
      date: "2026-12-20",
      note: "انتقال کارت به نقد",
    });
    expect(tr.ok).toBe(true);

    const card = await store.wallets.createBankCard({
      walletId: w1,
      title: "کارت ملی",
      last4: "4321",
      isDefault: true,
    });
    expect(card.ok).toBe(true);

    let overview = await store.wallets.getOverview();
    expect(overview.wallets.find((w) => w.id === w1)?.balance).toBe(7_500_000);
    expect(overview.wallets.find((w) => w.id === w2)?.balance).toBe(3_500_000);
    expect(overview.totalCash).toBe(11_000_000);

    // Reconciliation: actual balance is 7,600,000 (+100,000 difference)
    const rec = await store.reconciliation.record({
      walletId: w1,
      actualBalance: 7_600_000,
      reconciliationDate: "2026-12-25",
    });
    expect(rec.ok).toBe(true);
    if (!rec.ok) throw new Error(rec.error);
    const recId = (rec.data as { id: string }).id;

    const adj = await store.reconciliation.adjust({
      id: recId,
      confirm: true,
      reason: "UNRECORDED_INCOME",
      acknowledgeLargeDifference: true,
    });
    expect(adj.ok).toBe(true);
    if (!adj.ok) throw new Error(adj.error);
    const adjData = adj.data as { documentNumber: string; newBalance: number };
    expect(adjData.documentNumber).toMatch(/^ADJ-\d{4}-00001$/);
    expect(adjData.newBalance).toBe(7_600_000);

    const docs = await store.reconciliation.getDocuments({});
    expect(docs.totals.count).toBe(1);
    expect(docs.documents[0]?.status).toBe("ADJUSTED");

    // Reverse adjustment -> balance returns to 7,500,000
    const rev = await store.reconciliation.reverse({ id: recId, confirm: true });
    expect(rev.ok).toBe(true);
    overview = await store.wallets.getOverview();
    expect(overview.wallets.find((w) => w.id === w1)?.balance).toBe(7_500_000);

    await driver.close();
  });

  it("supports budgets, goals, payments, debts, investments, tasks, dashboard & reports", async () => {
    const { store, driver, dbPath } = await makeTempStore();

    const wRes = await store.wallets.createWallet({
      name: "حساب اصلی",
      type: "BANK",
      initialBalance: 20_000_000,
      isPrimary: true,
    });
    if (!wRes.ok) throw new Error(wRes.error);
    const wId = (wRes.data as { id: string }).id;

    // Budgets + Transfer
    expect(
      (
        await store.budgets.save({
          category: "food",
          limitAmount: 5_000_000,
          allocatedAmount: 4_000_000,
          periodType: "MONTHLY",
          isRecurring: true,
          rollover: true,
        })
      ).ok,
    ).toBe(true);
    expect(
      (
        await store.budgets.save({
          category: "transport",
          limitAmount: 2_000_000,
          allocatedAmount: 1_000_000,
          periodType: "MONTHLY",
        })
      ).ok,
    ).toBe(true);
    const budgetsBefore = await store.budgets.list();
    const foodBudget = budgetsBefore.rows.find((r) => r.category === "food")!;
    const transportBudget = budgetsBefore.rows.find((r) => r.category === "transport")!;
    expect(
      (
        await store.budgets.transferFunds({
          fromBudgetId: foodBudget.id,
          toBudgetId: transportBudget.id,
          amount: 500_000,
        })
      ).ok,
    ).toBe(true);

    // Goal + Deposit
    expect((await store.goals.create({ title: "لپ‌تاپ", targetAmount: 10_000_000 })).ok).toBe(true);
    const goal = (await store.goals.list())[0]!;
    expect((await store.goals.addFunds({ goalId: goal.id, amount: 2_000_000 })).ok).toBe(true);

    // Payment + Partial settlement
    expect(
      (
        await store.payments.create({
          title: "قبض اینترنت",
          amount: 600_000,
          dueDate: "2026-12-28",
          kind: "BILL",
        })
      ).ok,
    ).toBe(true);
    const payment = (await store.payments.list())[0]!;
    expect((await store.payments.pay(payment.id, { amount: 200_000 })).ok).toBe(true);
    expect((await store.payments.list())[0]?.remaining).toBe(400_000);

    // Debt + Repayment + Net Worth
    const debtRes = await store.debts.createDebt({
      type: "PAYABLE",
      title: "وام کوتاه‌مدت",
      amount: 3_000_000,
      personName: "علی",
      createdDate: "2026-12-15",
      walletId: wId,
      cashMovement: "RECEIVE",
    });
    expect(debtRes.ok).toBe(true);
    if (!debtRes.ok) throw new Error(debtRes.error);
    const debtId = (debtRes.data as { id: string }).id;
    expect(
      (
        await store.debts.payDebt({
          debtId,
          amount: 1_000_000,
          date: "2026-12-22",
          walletId: wId,
        })
      ).ok,
    ).toBe(true);

    // Investment
    expect(
      (
        await store.investments.create({
          name: "طلا",
          kind: "GOLD",
          amountInvested: 5_000_000,
          currentValue: 6_500_000,
          purchasedAt: "2026-12-01",
        })
      ).ok,
    ).toBe(true);

    // Tasks
    expect((await store.tasks.setFeature(true)).ok).toBe(true);
    const taskRes = await store.tasks.create({
      title: "بررسی هزینه‌های هفته",
      priority: "HIGH",
      recurrence: "DAILY",
      dueDate: "2026-12-25",
    });
    expect(taskRes.ok).toBe(true);
    if (!taskRes.ok) throw new Error(taskRes.error);
    const taskId = (taskRes.data as { id: string }).id;
    expect((await store.tasks.toggle(taskId)).ok).toBe(true);
    const board = await store.tasks.list();
    expect(board.stats.doneToday).toBe(1);

    // Dashboard, Reports, Advanced Reports, Net Worth, Activity
    const dash = await store.dashboardReports.getDashboard("PRIMARY");
    expect(dash.hasAnyTransaction).toBe(true);
    const rep = await store.dashboardReports.getReports(12);
    expect(rep.hasData).toBe(true);
    const adv = await store.dashboardReports.getAdvancedReports({ range: "month" });
    expect(adv.payables).toBe(2_000_000);
    const nw = await store.debts.getNetWorthOverview();
    expect(nw.investments).toBe(6_500_000);
    expect(nw.payables).toBe(2_000_000);
    const act = await store.dashboardReports.getFinancialActivity();
    expect(act.length).toBeGreaterThan(0);

    // Backup JSON export -> reopen & restore verification
    const backup = await store.exportJsonBackup();
    await driver.close();

    const driver2 = new NodeSqlDriver(dbPath);
    openDrivers.push(driver2);
    await openLocalDatabase({ driver: driver2 });
    const store2 = createLocalStore({
      driver: driver2,
      getLicense: () => ({ plan: "PRO", valid: true, reason: "valid" }),
    });
    expect((await store2.debts.getNetWorthOverview()).investments).toBe(6_500_000);
    const restoreRes = await store2.importJsonBackup(backup);
    expect(restoreRes.tables).toBeGreaterThan(10);
    expect((await store2.investments.list()).totalValue).toBe(6_500_000);
    await driver2.close();
  });
});
