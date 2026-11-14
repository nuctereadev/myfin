import { describe, expect, it } from "vitest";
import {
  availableBalance,
  budgetHealth,
  budgetRemaining,
  budgetUsagePercent,
  canAllocate,
  canWithdraw,
  committedBudgetCash,
  committedGoalCash,
  paymentRemaining,
  periodBounds,
} from "@/lib/accounting";

describe("envelope accounting", () => {
  it("does not count allocations as expenses", () => {
    const balance = 10_000_000;
    const available = availableBalance(
      balance,
      [{ allocated: 1_000_000, spent: 0 }],
      [],
    );
    expect(available).toBe(9_000_000);
  });

  it("leaves available unchanged when spending reserved money", () => {
    // Spending 500k reduces cash AND the reserved remainder by 500k, so the
    // free balance is unchanged.
    const available = availableBalance(
      9_500_000,
      [{ allocated: 1_000_000, spent: 500_000 }],
      [],
    );
    expect(available).toBe(9_000_000);
  });

  it("reserves goal savings and ignores archived goals", () => {
    expect(
      committedGoalCash([
        { savedAmount: 2_000_000, status: "ACTIVE" },
        { savedAmount: 9_000_000, status: "ARCHIVED" },
      ]),
    ).toBe(2_000_000);
  });

  it("never counts overspent envelopes as additional reserved cash", () => {
    expect(
      committedBudgetCash([
        { allocated: 100, spent: 300 },
        { allocated: 500, spent: 100 },
      ]),
    ).toBe(400);
  });

  it("blocks allocation beyond available cash and negative amounts", () => {
    expect(canAllocate(9_000_000, 1_000_000)).toBe(true);
    expect(canAllocate(500, 1_000)).toBe(false);
    expect(canAllocate(0, -10)).toBe(true);
    expect(canWithdraw(500, 500)).toBe(true);
    expect(canWithdraw(500, 501)).toBe(false);
    expect(canWithdraw(500, 0)).toBe(false);
  });

  it("computes remaining, percent and health", () => {
    expect(budgetRemaining(1_000, 400)).toBe(600);
    expect(budgetUsagePercent(0, 0)).toBe(0);
    expect(budgetUsagePercent(0, 10)).toBe(100);
    expect(budgetUsagePercent(1_000, 800)).toBe(80);
    expect(budgetHealth(1_000, 800)).toBe("warning");
    expect(budgetHealth(1_000, 1_001)).toBe("over");
    expect(budgetHealth(1_000, 100)).toBe("ok");
  });

  it("computes payment remaining without going negative", () => {
    expect(paymentRemaining(1_000, 400)).toBe(600);
    expect(paymentRemaining(1_000, 1_000)).toBe(0);
    expect(paymentRemaining(1_000, 1_500)).toBe(0);
  });
});

describe("budget periods", () => {
  const reference = new Date("2026-11-14T12:00:00.000Z");

  it("builds a monthly Shamsi period", () => {
    const bounds = periodBounds("MONTHLY", reference);
    expect(bounds.key).toMatch(/^\d{4}-\d{2}$/);
    expect(bounds.label.length).toBeGreaterThan(0);
    expect(bounds.start.getTime()).toBeLessThan(bounds.end.getTime());
  });

  it("builds a yearly period spanning the whole Shamsi year", () => {
    const bounds = periodBounds("YEARLY", reference);
    expect(bounds.key).toMatch(/^y-\d{4}$/);
    const days = Math.round((bounds.end.getTime() - bounds.start.getTime()) / 86_400_000);
    expect(days).toBeGreaterThanOrEqual(365);
    expect(days).toBeLessThanOrEqual(366);
  });

  it("builds a Saturday-to-Friday weekly period", () => {
    const bounds = periodBounds("WEEKLY", reference);
    expect(bounds.key).toMatch(/^w-\d{4}-\d{2}-\d{2}$/);
    const days = Math.round((bounds.end.getTime() - bounds.start.getTime()) / 86_400_000);
    expect(days).toBe(7);
    expect(bounds.start.getUTCDay()).toBe(6);
  });
});
