import { describe, it, expect } from "vitest";
import { bankCardSchema } from "@/lib/validations";
import { z } from "zod";

describe("BankCard Validation", () => {
  it("should validate valid bank card data", () => {
    const validData = {
      walletId: "wallet-123",
      title: "Test Card",
      last4: "1234",
      cardHolderName: "John Doe",
      cardType: "DEBIT" as const,
      cardNetwork: "Visa",
      color: "#FF5733",
    };

    const result = bankCardSchema.safeParse(validData);
    expect(result.success).toBe(true);
    expect(result.data).toBeDefined();
    expect(result.data?.last4).toBe("1234");
  });

  it("should reject last4 that is not exactly 4 digits", () => {
    const invalidData = {
      walletId: "wallet-123",
      title: "Test Card",
      last4: "123",
    };

    const result = bankCardSchema.safeParse(invalidData);
    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
  });

  it("should reject last4 with non-digit characters", () => {
    const invalidData = {
      walletId: "wallet-123",
      title: "Test Card",
      last4: "abcd",
    };

    const result = bankCardSchema.safeParse(invalidData);
    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
  });

  it("should reject last4 that is too long", () => {
    const invalidData = {
      walletId: "wallet-123",
      title: "Test Card",
      last4: "12345",
    };

    const result = bankCardSchema.safeParse(invalidData);
    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
  });

  it("should accept optional expiryMonth", () => {
    const validData = {
      walletId: "wallet-123",
      title: "Test Card",
      last4: "1234",
      expiryMonth: 6,
    };

    const result = bankCardSchema.safeParse(validData);
    expect(result.success).toBe(true);
  });

  it("should reject expiryMonth outside 1-12", () => {
    const invalidData = {
      walletId: "wallet-123",
      title: "Test Card",
      last4: "1234",
      expiryMonth: 13,
    };

    const result = bankCardSchema.safeParse(invalidData);
    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
  });

  it("should accept optional expiryYear", () => {
    const validData = {
      walletId: "wallet-123",
      title: "Test Card",
      last4: "1234",
      expiryYear: 1400,
    };

    const result = bankCardSchema.safeParse(validData);
    expect(result.success).toBe(true);
  });

  it("should accept cardType enum values", () => {
    const validData = {
      walletId: "wallet-123",
      title: "Test Card",
      last4: "1234",
      cardType: "CREDIT" as const,
    };

    const result = bankCardSchema.safeParse(validData);
    expect(result.success).toBe(true);

    const validData2 = {
      walletId: "wallet-123",
      title: "Test Card",
      last4: "1234",
      cardType: "PREPAID" as const,
    };

    const result2 = bankCardSchema.safeParse(validData2);
    expect(result2.success).toBe(true);

    const validData3 = {
      walletId: "wallet-123",
      title: "Test Card",
      last4: "1234",
      cardType: "OTHER" as const,
    };

    const result3 = bankCardSchema.safeParse(validData3);
    expect(result3.success).toBe(true);
  });

  it("should accept color as hex", () => {
    const validData = {
      walletId: "wallet-123",
      title: "Test Card",
      last4: "1234",
      color: "#FF5733",
    };

    const result = bankCardSchema.safeParse(validData);
    expect(result.success).toBe(true);
  });

  it("should reject invalid color format", () => {
    const invalidData = {
      walletId: "wallet-123",
      title: "Test Card",
      last4: "1234",
      color: "not-a-color",
    };

    const result = bankCardSchema.safeParse(invalidData);
    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
  });

  it("should accept isDefault as optional boolean", () => {
    const validData = {
      walletId: "wallet-123",
      title: "Test Card",
      last4: "1234",
      isDefault: true,
    };

    const result = bankCardSchema.safeParse(validData);
    expect(result.success).toBe(true);

    const validData2 = {
      walletId: "wallet-123",
      title: "Test Card",
      last4: "1234",
      isDefault: false,
    };

    const result2 = bankCardSchema.safeParse(validData2);
    expect(result2.success).toBe(true);

    const validData3 = {
      walletId: "wallet-123",
      title: "Test Card",
      last4: "1234",
    };

    const result3 = bankCardSchema.safeParse(validData3);
    expect(result3.success).toBe(true);
  });
});
