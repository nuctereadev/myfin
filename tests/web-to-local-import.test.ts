import { describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { openLocalDatabase } from "@/lib/local/database";
import { createLocalStore } from "@/lib/local/store";
import { NodeSqlDriver } from "./helpers/node-sql-driver";

describe("Phase 10 web-backup -> local SQLite migration & persistence", () => {
  it("imports a realistic Web /api/backup JSON payload with BigInt precision and preserves everything across close/reopen", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "myfin-web-import-"));
    const dbPath = path.join(dir, "myfin.db");

    const webExport = {
      meta: {
        app: "myfin",
        version: 1,
        exportedAt: "2026-12-25T10:00:00.000Z",
        plan: "PRO",
      },
      walletGroups: [{ id: "wg1", name: "بانکی", sortOrder: 0 }],
      wallets: [
        {
          id: "w1",
          name: "ملت اصلی",
          type: "BANK",
          currency: "TOMAN",
          initialBalance: "950000000000",
          groupId: "wg1",
          isPrimary: true,
        },
        {
          id: "w2",
          name: "نقدی",
          type: "CASH",
          currency: "TOMAN",
          initialBalance: "2000000",
        },
      ],
      transactions: [
        {
          id: "tx1",
          title: "حقوق ماهانه",
          amount: "50000000",
          type: "INCOME",
          kind: "INCOME",
          category: "salary",
          date: "2026-12-20T12:00:00.000Z",
          walletId: "w1",
          affectsCash: true,
          affectsReports: true,
        },
        {
          id: "tx2",
          title: "خرید روزانه",
          amount: "1500000",
          type: "EXPENSE",
          kind: "EXPENSE",
          category: "food",
          date: "2026-12-22T12:00:00.000Z",
          walletId: "w1",
          affectsCash: true,
          affectsReports: true,
        },
      ],
      walletTransfers: [
        {
          id: "wt1",
          fromWalletId: "w1",
          toWalletId: "w2",
          amount: "500000",
          date: "2026-12-23T12:00:00.000Z",
        },
      ],
      budgets: [
        {
          id: "b1",
          category: "food",
          limitAmount: "4000000",
          allocatedAmount: "3000000",
          month: "1405-10",
        },
      ],
      goals: [
        {
          id: "g1",
          title: "صندوق اضطراری",
          targetAmount: "100000000",
          savedAmount: "25000000",
          color: "#10B981",
          status: "ACTIVE",
        },
      ],
      debts: [
        {
          id: "d1",
          type: "PAYABLE",
          title: "وام قرض‌الحسنه",
          amount: "10000000",
          paidAmount: "2000000",
          personName: "بانک",
          status: "PARTIALLY_PAID",
          createdDate: "2026-12-01T12:00:00.000Z",
        },
      ],
      investments: [
        {
          id: "inv1",
          name: "سکه",
          kind: "GOLD",
          amountInvested: "40000000",
          currentValue: "48000000",
          purchasedAt: "2026-11-01T12:00:00.000Z",
        },
      ],
      payments: [
        {
          id: "p1",
          title: "قبض اینترنت",
          amount: "350000",
          dueDate: "2026-12-28T12:00:00.000Z",
          kind: "BILL",
        },
      ],
    };

    try {
      const driver1 = new NodeSqlDriver(dbPath);
      await openLocalDatabase({ driver: driver1 });
      const store1 = createLocalStore({
        driver: driver1,
        now: () => new Date("2026-12-25T10:00:00Z"),
        getLicense: () => ({ plan: "PRO", valid: true, reason: "valid" }),
      });

      const restoreRes = await store1.importJsonBackup(webExport);
      expect(restoreRes.rows).toBeGreaterThanOrEqual(10);
      await driver1.close();

      // Reopen in fresh driver instance (simulating app restart after APK update/reopen)
      const driver2 = new NodeSqlDriver(dbPath);
      await openLocalDatabase({ driver: driver2 });
      const store2 = createLocalStore({
        driver: driver2,
        now: () => new Date("2026-12-25T10:00:00Z"),
        getLicense: () => ({ plan: "PRO", valid: true, reason: "valid" }),
      });

      const walletOverview = await store2.wallets.getOverview();
      const w1 = walletOverview.wallets.find((w) => w.id === "w1")!;
      const w2 = walletOverview.wallets.find((w) => w.id === "w2")!;
      // 950_000_000_000 + 50_000_000 - 1_500_000 - 500_000 = 950_048_000_000
      expect(w1.balance).toBe(950_048_000_000);
      // 2_000_000 + 500_000 = 2_500_000
      expect(w2.balance).toBe(2_500_000);

      expect((await store2.transactions.list()).total).toBe(2);
      expect((await store2.goals.list())[0]!.title).toBe("صندوق اضطراری");
      expect((await store2.debts.list()).debts[0]!.remaining).toBe(8_000_000);
      expect((await store2.investments.list()).totalValue).toBe(48_000_000);
      expect((await store2.payments.list())[0]!.title).toBe("قبض اینترنت");
      await driver2.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
