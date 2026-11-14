import { describe, expect, it } from "vitest";
import { PLAN_ENTITLEMENTS, PRO_FEATURES, isSubscriptionUsable } from "@/lib/plans";

describe("plan entitlements", () => {
  it("keeps the free plan limited and the pro plan unlimited", () => {
    expect(PLAN_ENTITLEMENTS.FREE.budgets).toBe(5);
    expect(PLAN_ENTITLEMENTS.FREE.goals).toBe(3);
    expect(PLAN_ENTITLEMENTS.PRO.budgets).toBeNull();
    expect(PLAN_ENTITLEMENTS.PRO.goals).toBeNull();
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
    ] as const) {
      expect(PLAN_ENTITLEMENTS.FREE[key], key).toBe(false);
      expect(PLAN_ENTITLEMENTS.PRO[key], key).toBe(true);
    }
  });

  it("documents each pro capability in the pricing matrix", () => {
    expect(PRO_FEATURES.length).toBeGreaterThanOrEqual(8);
    expect(PRO_FEATURES.every((row) => row.pro.length > 0)).toBe(true);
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
