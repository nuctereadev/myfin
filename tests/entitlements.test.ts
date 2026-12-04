import { describe, expect, it } from "vitest";
import { PLAN_ENTITLEMENTS, PRO_FEATURES, isSubscriptionUsable } from "@/lib/plans";

describe("plan entitlements", () => {
  it("keeps the free plan limited and the pro plan unlimited", () => {
    expect(PLAN_ENTITLEMENTS.FREE.budgets).toBe(5);
    expect(PLAN_ENTITLEMENTS.FREE.goals).toBe(3);
    expect(PLAN_ENTITLEMENTS.PRO.budgets).toBeNull();
    expect(PLAN_ENTITLEMENTS.PRO.goals).toBeNull();
  });

  it("configures wallet limits per plan instead of hardcoding", () => {
    expect(PLAN_ENTITLEMENTS.FREE.wallets).toBe(1);
    expect(PLAN_ENTITLEMENTS.PRO.wallets).toBeNull();
    expect(PLAN_ENTITLEMENTS.FREE.walletGroups).toBe(false);
    expect(PLAN_ENTITLEMENTS.PRO.walletGroups).toBe(true);
  });

  it("gates every premium capability explicitly", () => {
    for (const key of [
      "customCategories",
      "recurringBudgets",
      "rollover",
      "budgetTransfers",
      "partialPayments",
      "advancedReports",
      "exports",
      "insights",
      "debts",
      "receivables",
      "thirdPartyPurchases",
      "multipleWallets",
      "reconciliation",
      "netWorth",
      "advancedAnalytics",
      "auditHistory",
      "advancedTransactionTypes",
    ] as const) {
      expect(PLAN_ENTITLEMENTS.FREE[key], key).toBe(false);
      expect(PLAN_ENTITLEMENTS.PRO[key], key).toBe(true);
    }
  });

  it("keeps report history short on free and long on pro", () => {
    expect(PLAN_ENTITLEMENTS.FREE.historyMonths).toBe(6);
    expect(PLAN_ENTITLEMENTS.PRO.historyMonths).toBe(60);
  });

  it("documents each pro capability in the pricing matrix", () => {
    expect(PRO_FEATURES.length).toBeGreaterThanOrEqual(20);
    expect(PRO_FEATURES.every((row) => row.pro.length > 0)).toBe(true);

    // Newer Pro tools must not silently disappear from the comparison table.
    const labels = PRO_FEATURES.map((row) => row.label);
    expect(labels).toEqual(
      expect.arrayContaining([
        "ماشین‌حساب شناور",
        "تم‌های اختصاصی",
        "اسناد حسابداری و اصلاح موجودی",
        "مدیریت امکانات و ماژول‌ها",
      ]),
    );
  });
});

describe("subscription validity", () => {
  const now = new Date("2026-11-14T12:00:00.000Z");

  it("rejects expired or inactive subscriptions", () => {
    expect(isSubscriptionUsable({ status: "ACTIVE", endsAt: new Date("2026-01-01") }, now)).toBe(false);
    expect(isSubscriptionUsable({ status: "CANCELED", endsAt: null }, now)).toBe(false);
  });

  it("accepts active and grace subscriptions", () => {
    expect(isSubscriptionUsable({ status: "ACTIVE", endsAt: null }, now)).toBe(true);
    expect(
      isSubscriptionUsable({ status: "GRACE", endsAt: new Date("2027-01-01") }, now),
    ).toBe(true);
  });
});
