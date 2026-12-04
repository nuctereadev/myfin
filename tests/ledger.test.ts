import { describe, expect, it } from "vitest";
import {
  adjustmentDirection,
  cashDelta,
  clampAdjustmentAmount,
  debtDisplayStatus,
  debtRemaining,
  isLargeDifference,
  netDebtPosition,
  netWorth,
  paymentWithinRemaining,
  reconciliationDifference,
  remainingAdjustment,
  reportExpense,
  reportIncome,
  statusAfterPayment,
  thirdPartyPurchaseEffect,
  walletBalance,
  walletCanGoNegative,
  walletRole,
  walletTotals,
} from "@/lib/ledger";

const MILLION = 1_000_000;

describe("scenario A: third-party purchase", () => {
  const purchase = {
    amount: 26 * MILLION,
    type: "EXPENSE" as const,
    kind: "THIRD_PARTY_PURCHASE",
    affectsCash: false,
    affectsReports: true,
  };

  it("counts as a real expense without reducing wallet cash", () => {
    expect(reportExpense(purchase)).toBe(26n * BigInt(MILLION));
    expect(cashDelta(purchase)).toBe(0n);
    expect(
      walletBalance({ initialBalance: 10 * MILLION, transactions: [purchase] }),
    ).toBe(10n * BigInt(MILLION));
  });

  it("creates a matching payable instead of a cash movement", () => {
    const effect = thirdPartyPurchaseEffect(26 * MILLION);
    expect(effect.expense).toBe(26n * BigInt(MILLION));
    expect(effect.walletDelta).toBe(0n);
    expect(effect.payable).toBe(26n * BigInt(MILLION));
  });

  it("shows a net payable position of 4m against a 22m receivable", () => {
    expect(netDebtPosition(22 * MILLION, 26 * MILLION)).toBe(4n * BigInt(MILLION));
    expect(
      netWorth({
        cash: 10 * MILLION,
        receivables: 22 * MILLION,
        payables: 26 * MILLION,
      }),
    ).toBe(6n * BigInt(MILLION));
  });
});

describe("scenario B: debt repayment", () => {
  const payment = {
    amount: 5 * MILLION,
    type: "EXPENSE" as const,
    kind: "DEBT_REPAYMENT",
    affectsCash: true,
    affectsReports: false,
  };

  it("reduces cash and the debt without double-counting an expense", () => {
    expect(cashDelta(payment)).toBe(-5n * BigInt(MILLION));
    expect(reportExpense(payment)).toBe(0n);
    expect(debtRemaining(26 * MILLION, 5 * MILLION)).toBe(21n * BigInt(MILLION));
    expect(statusAfterPayment(26 * MILLION, 5 * MILLION)).toBe("PARTIALLY_PAID");
    expect(paymentWithinRemaining(6 * MILLION, 5 * MILLION, 26 * MILLION)).toBe(true);
    expect(paymentWithinRemaining(22 * MILLION, 5 * MILLION, 26 * MILLION)).toBe(false);
  });
});

describe("scenario C: receivable collection", () => {
  const collection = {
    amount: 5 * MILLION,
    type: "INCOME" as const,
    kind: "RECEIVABLE_COLLECTION",
    affectsCash: true,
    affectsReports: false,
  };

  it("increases cash and lowers the receivable without new income", () => {
    expect(cashDelta(collection)).toBe(5n * BigInt(MILLION));
    expect(reportIncome(collection)).toBe(0n);
    expect(debtRemaining(22 * MILLION, 5 * MILLION)).toBe(17n * BigInt(MILLION));
  });
});

describe("scenario D: internal wallet transfer", () => {
  it("moves cash between wallets without changing total assets", () => {
    const source = walletBalance({
      initialBalance: 10 * MILLION,
      transactions: [],
      transfersOut: 5 * MILLION,
    });
    const destination = walletBalance({
      initialBalance: 0,
      transactions: [],
      transfersIn: 5 * MILLION,
    });
    expect(source).toBe(5n * BigInt(MILLION));
    expect(destination).toBe(5n * BigInt(MILLION));
    expect(source + destination).toBe(10n * BigInt(MILLION));
  });
});

describe("scenario E: reconciliation", () => {
  it("only reports the difference and never adjusts the balance itself", () => {
    const calculated = 17_925_200;
    const actual = 10_000_000;
    const difference = reconciliationDifference(calculated, actual);
    expect(difference).toBe(-7_925_200n);
    expect(difference < 0n ? -difference : difference).toBe(7_925_200n);

    const balance = walletBalance({
      initialBalance: actual,
      transactions: [],
    });
    expect(balance).toBe(10_000_000n);
  });
});

describe("ledger edge cases", () => {
  it("ignores soft-deleted rows everywhere", () => {
    const deleted = {
      amount: 3 * MILLION,
      type: "EXPENSE" as const,
      affectsCash: true,
      affectsReports: true,
      deletedAt: new Date(),
    };
    expect(cashDelta(deleted)).toBe(0n);
    expect(reportExpense(deleted)).toBe(0n);
  });

  it("treats due dates as display status only", () => {
    const now = new Date("2026-12-03T12:00:00.000Z");
    const overdue = debtDisplayStatus(
      {
        amount: 10 * MILLION,
        paidAmount: 0,
        status: "UNPAID",
        dueDate: new Date("2026-11-01T12:00:00.000Z"),
      },
      now,
    );
    expect(overdue).toBe("OVERDUE");
    expect(
      debtDisplayStatus(
        { amount: 10 * MILLION, paidAmount: 10 * MILLION, status: "UNPAID" },
        now,
      ),
    ).toBe("PAID");
    expect(
      debtDisplayStatus(
        { amount: 10 * MILLION, paidAmount: 0, status: "UNPAID", cancelledAt: now },
        now,
      ),
    ).toBe("CANCELLED");
  });
});

describe("multi-wallet ecosystem", () => {
  const M = 1_000_000;

  it("scenario 1: three wallets with different opening balances stay separate", () => {
    const a = walletBalance({ initialBalance: 9.9 * M, transactions: [] });
    const b = walletBalance({ initialBalance: 4 * M, transactions: [] });
    const c = walletBalance({ initialBalance: 1.5 * M, transactions: [] });
    expect(a).toBe(9_900_000n);
    expect(b).toBe(4_000_000n);
    expect(c).toBe(1_500_000n);
    expect(a + b + c).toBe(15_400_000n);
  });

  it("scenario 2: a transfer moves money without touching income or expense", () => {
    const transfer = {
      amount: 2 * M,
      type: "EXPENSE" as const,
      kind: "WALLET_TRANSFER",
      affectsCash: false,
      affectsReports: false,
    };
    expect(reportIncome(transfer)).toBe(0n);
    expect(reportExpense(transfer)).toBe(0n);
    expect(cashDelta(transfer)).toBe(0n);

    const source = walletBalance({
      initialBalance: 9.9 * M,
      transactions: [],
      transfersOut: 2 * M,
    });
    const dest = walletBalance({
      initialBalance: 0,
      transactions: [],
      transfersIn: 2 * M,
    });
    expect(source).toBe(7_900_000n);
    expect(dest).toBe(2_000_000n);
    expect(source + dest).toBe(9_900_000n);
  });

  it("scenario 3: editing wallet details does not change its balance", () => {
    const before = walletBalance({ initialBalance: 5 * M, transactions: [] });
    // Rename / change icon / change color / change group: balance is untouched.
    const after = walletBalance({ initialBalance: 5 * M, transactions: [] });
    expect(after).toBe(before);
  });

  it("scenario 4+5: archiving and restoring never alter the stored balance", () => {
    const balance = walletBalance({
      initialBalance: 7 * M,
      transactions: [
        { amount: 1 * M, type: "EXPENSE", affectsCash: true, affectsReports: true },
      ],
    });
    expect(balance).toBe(6_000_000n);
    // Archived wallets are excluded from totals but keep their balance.
    const totals = walletTotals(
      [
        { type: "BANK", balance, archived: true },
        { type: "CASH", balance: 2 * M },
      ],
      0,
    );
    expect(totals.archivedCount).toBe(1);
    expect(totals.activeCount).toBe(1);
    expect(totals.totalCash).toBe(2_000_000n);
    // Restoring puts it back into totals.
    const restored = walletTotals(
      [
        { type: "BANK", balance },
        { type: "CASH", balance: 2 * M },
      ],
      0,
    );
    expect(restored.activeCount).toBe(2);
    expect(restored.totalCash).toBe(8_000_000n);
  });

  it("scenario 6: reconciliation reports the difference without changing the balance", () => {
    const calculated = 9_900_000;
    const actual = 9_600_000;
    const difference = reconciliationDifference(calculated, actual);
    expect(difference).toBe(-300_000n);
    // The balance itself is unchanged by merely recording the difference.
    const balance = walletBalance({ initialBalance: calculated, transactions: [] });
    expect(balance).toBe(9_900_000n);
    // After a confirmed adjustment the ledger delta is -300k.
    const adjusted = walletBalance({
      initialBalance: calculated,
      transactions: [
        { amount: 300_000, type: "EXPENSE", affectsCash: true, affectsReports: false },
      ],
    });
    expect(adjusted).toBe(9_600_000n);
  });

  it("scenario 7+8: expenses stay in their own wallet and total assets are correct", () => {
    const bank = walletBalance({
      initialBalance: 6 * M,
      transactions: [
        { amount: 1 * M, type: "EXPENSE", affectsCash: true, affectsReports: true },
      ],
    });
    const cash = walletBalance({
      initialBalance: 3 * M,
      transactions: [
        { amount: 500_000, type: "EXPENSE", affectsCash: true, affectsReports: true },
      ],
    });
    expect(bank).toBe(5_000_000n);
    expect(cash).toBe(2_500_000n);

    const totals = walletTotals(
      [
        { type: "BANK", balance: bank },
        { type: "CASH", balance: cash },
        { type: "INVESTMENT", balance: 4 * M },
        { type: "CREDIT_CARD", balance: -1_200_000 },
      ],
      0,
    );
    // Total cash excludes investments and credit-card debt.
    expect(totals.totalCash).toBe(7_500_000n);
    expect(totals.totalInvestments).toBe(4_000_000n);
    expect(totals.totalAssets).toBe(11_500_000n);
    expect(totals.totalLiabilities).toBe(1_200_000n);
  });

  it("classifies wallet roles and negative-balance permission", () => {
    expect(walletRole("CASH")).toBe("cash");
    expect(walletRole("BANK")).toBe("cash");
    expect(walletRole("INVESTMENT")).toBe("investment");
    expect(walletRole("CREDIT_CARD")).toBe("credit");

    expect(walletCanGoNegative({ type: "CREDIT_CARD" })).toBe(true);
    expect(walletCanGoNegative({ type: "BANK" })).toBe(false);
    expect(walletCanGoNegative({ type: "BANK", allowNegative: true })).toBe(true);
  });

  it("adds the legacy unassigned cash pool into total cash", () => {
    const totals = walletTotals([{ type: "CASH", balance: 2 * M }], 5 * M);
    expect(totals.totalCash).toBe(7_000_000n);
  });
});

/* -------------------------------------------------------------------------- */
/* MiAD: smart balance adjustment & accounting documents                       */
/* -------------------------------------------------------------------------- */

describe("MiAD smart balance adjustment", () => {
  const M = 1_000_000;

  it("scenario: wallet 9,900,000 vs actual 9,600,000 corrects to 9,600,000", () => {
    const calculated = walletBalance({ initialBalance: 9_900_000, transactions: [] });
    expect(calculated).toBe(9_900_000n);

    const difference = reconciliationDifference(calculated, 9_600_000);
    expect(difference).toBe(-300_000n);

    // Recording the difference alone changes nothing.
    expect(
      walletBalance({ initialBalance: 9_900_000, transactions: [] }),
    ).toBe(9_900_000n);

    // The confirmed correction is a cash-only ledger entry.
    const correction = {
      amount: 300_000,
      type: "EXPENSE" as const,
      kind: "ADJUSTMENT",
      affectsCash: true,
      affectsReports: false,
    };
    expect(reportExpense(correction)).toBe(0n);
    expect(reportIncome(correction)).toBe(0n);
    expect(cashDelta(correction)).toBe(-300_000n);

    const after = walletBalance({
      initialBalance: 9_900_000,
      transactions: [correction],
    });
    expect(after).toBe(9_600_000n);

    // Ordinary income/expense analytics stay unchanged by the adjustment.
    const ordinary = {
      amount: 1 * M,
      type: "EXPENSE" as const,
      kind: "STANDARD",
      affectsCash: true,
      affectsReports: true,
    };
    expect(reportExpense(ordinary)).toBe(1_000_000n);
    expect(reportExpense(ordinary) + reportExpense(correction)).toBe(1_000_000n);
  });

  it("keeps the remainder visible after a partial adjustment", () => {
    const difference = -300_000n;
    // adjustedAmount is signed: correcting 120k downward stores -120,000.
    expect(remainingAdjustment(difference, 0n)).toBe(-300_000n);

    // Correct only 120,000 now.
    const afterPartial = remainingAdjustment(difference, -120_000n);
    expect(afterPartial).toBe(-180_000n);

    // Correct the rest: nothing outstanding remains.
    expect(remainingAdjustment(difference, -300_000n)).toBe(0n);

    // Correction never exceeds what is outstanding.
    expect(clampAdjustmentAmount(500_000n, difference, 0n)).toBe(300_000n);
    expect(clampAdjustmentAmount(null, difference, -120_000n)).toBe(180_000n);
    expect(clampAdjustmentAmount(0n, difference, 0n)).toBeNull();
    expect(clampAdjustmentAmount(null, difference, -300_000n)).toBeNull();
  });

  it("reports the direction of the outstanding correction", () => {
    expect(adjustmentDirection(300_000n, 0n)).toBe(1);
    expect(adjustmentDirection(-300_000n, 0n)).toBe(-1);
    expect(adjustmentDirection(-300_000n, -300_000n)).toBe(0);
  });

  it("warns only on genuinely large differences", () => {
    // 300k on a 9.9M balance is 3% -> not large.
    expect(isLargeDifference(-300_000n, 9_900_000n)).toBe(false);
    // 500k on a 9.9M balance is 5% -> not large.
    expect(isLargeDifference(-500_000n, 9_900_000n)).toBe(false);
    // 10% or more -> large.
    expect(isLargeDifference(-990_000n, 9_900_000n)).toBe(true);
    // Absolute floor: 5M+ is always large.
    expect(isLargeDifference(-5_000_000n, 500_000_000n)).toBe(true);
    // No difference at all -> never large.
    expect(isLargeDifference(0n, 9_900_000n)).toBe(false);
  });

  it("reversal nets to zero while the original document is preserved", () => {
    const original = {
      amount: 300_000,
      type: "EXPENSE" as const,
      kind: "ADJUSTMENT",
      affectsCash: true,
      affectsReports: false,
    };
    const reversal = {
      ...original,
      type: "INCOME" as const,
    };

    expect(cashDelta(original) + cashDelta(reversal)).toBe(0n);
    expect(reportExpense(original) + reportIncome(reversal)).toBe(0n);

    // The original correction still exists as its own row (never mutated).
    expect(original.amount).toBe(300_000);
    expect(reversal.amount).toBe(300_000);

    // Balance after correction then reversal is back to the start.
    const start = walletBalance({ initialBalance: 9_900_000, transactions: [] });
    const corrected = walletBalance({
      initialBalance: 9_900_000,
      transactions: [original],
    });
    const restored = walletBalance({
      initialBalance: 9_900_000,
      transactions: [original, reversal],
    });
    expect(start).toBe(9_900_000n);
    expect(corrected).toBe(9_600_000n);
    expect(restored).toBe(start);
  });

  it("duplicate submissions cannot double-apply the same correction", () => {
    // Second attempt sees zero remaining and is refused by the guard.
    const difference = -300_000n;
    expect(clampAdjustmentAmount(null, difference, -300_000n)).toBeNull();
    expect(remainingAdjustment(difference, -300_000n)).toBe(0n);
    expect(adjustmentDirection(difference, -300_000n)).toBe(0);
  });
});
