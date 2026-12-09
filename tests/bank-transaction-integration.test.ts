import { describe, it, expect } from "vitest";
import { transactionSchema } from "@/lib/validations";

describe("Transaction BankCardId Schema Integration", () => {
  it("should accept transaction without bankCardId", () => {
    const validData = {
      title: "Test Expense",
      amount: "1000",
      type: "EXPENSE" as const,
      category: "Shopping",
      date: "2024-01-01",
      kind: "EXPENSE" as const,
      paymentSource: "OWN_WALLET" as const,
      walletId: "wallet-123",
    };

    const result = transactionSchema.safeParse(validData);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.bankCardId).toBeUndefined();
  });

  it("should accept transaction with bankCardId", () => {
    const validData = {
      title: "Test Expense",
      amount: "1000",
      type: "EXPENSE" as const,
      category: "Shopping",
      date: "2024-01-01",
      kind: "EXPENSE" as const,
      paymentSource: "OWN_WALLET" as const,
      walletId: "wallet-123",
      bankCardId: "card-123",
    };

    const result = transactionSchema.safeParse(validData);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.bankCardId).toBe("card-123");
  });

  it("should accept transaction with null bankCardId", () => {
    const validData = {
      title: "Test Income",
      amount: "5000",
      type: "INCOME" as const,
      category: "Salary",
      date: "2024-01-15",
      kind: "INCOME" as const,
      paymentSource: "OWN_WALLET" as const,
      walletId: "wallet-123",
      bankCardId: null,
    };

    const result = transactionSchema.safeParse(validData);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.bankCardId).toBeUndefined();
  });
});
