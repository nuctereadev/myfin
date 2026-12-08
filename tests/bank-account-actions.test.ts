import { describe, it, expect, beforeEach } from "vitest";
import { bankAccountProfileSchema } from "@/lib/validations";
import { z } from "zod";

describe("BankAccountProfile Validation", () => {
  beforeEach(() => {
    // Schema validation tests don't need Prisma setup
  });

  it("should validate valid bank account profile data", () => {
    const validData = {
      walletId: "wallet-123",
      bankName: "Test Bank",
      accountHolderName: "John Doe",
      accountNumber: "123456789",
      iban: "IR29A000012345678910111213141516",
      branchName: "Main Branch",
      accountType: "CHECKING",
      description: "Personal checking account",
    };

    const result = bankAccountProfileSchema.safeParse(validData);
    expect(result.success).toBe(true);
    expect(result.data).toBeDefined();
  });

  it("should reject missing walletId", () => {
    const invalidData = {
      bankName: "Test Bank",
    };

    const result = bankAccountProfileSchema.safeParse(invalidData);
    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
  });

  it("should reject missing bankName", () => {
    const invalidData = {
      walletId: "wallet-123",
    };

    const result = bankAccountProfileSchema.safeParse(invalidData);
    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
  });

  it("should reject invalid IBAN format", () => {
    const invalidData = {
      walletId: "wallet-123",
      bankName: "Test Bank",
      iban: "invalid-iban",
    };

    const result = bankAccountProfileSchema.safeParse(invalidData);
    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
  });

  it("should accept optional fields", () => {
    const validData = {
      walletId: "wallet-123",
      bankName: "Test Bank",
      accountHolderName: "John Doe",
    };

    const result = bankAccountProfileSchema.safeParse(validData);
    expect(result.success).toBe(true);
  });
});
