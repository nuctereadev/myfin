import { describe, expect, it } from "vitest";
import { paymentStatus } from "@/lib/payment-status";

const now = new Date("2026-11-14T12:00:00.000Z");
const future = new Date("2026-12-01T12:00:00.000Z");
const soon = new Date("2026-11-16T12:00:00.000Z");
const past = new Date("2026-11-01T12:00:00.000Z");

describe("payment status", () => {
  it("marks future payments as upcoming or due soon", () => {
    expect(paymentStatus({ dueDate: future, paidAt: null, amount: 100 }, now)).toBe(
      "UPCOMING",
    );
    expect(paymentStatus({ dueDate: soon, paidAt: null, amount: 100 }, now)).toBe(
      "DUE_SOON",
    );
  });

  it("marks past unpaid payments as overdue", () => {
    expect(paymentStatus({ dueDate: past, paidAt: null, amount: 100 }, now)).toBe(
      "OVERDUE",
    );
  });

  it("never double-counts a settled payment", () => {
    expect(
      paymentStatus(
        { dueDate: past, paidAt: new Date(), amount: 100, paidAmount: 100 },
        now,
      ),
    ).toBe("PAID");
  });

  it("treats partially paid payments as partial until overdue", () => {
    expect(
      paymentStatus({ dueDate: future, paidAt: null, amount: 100, paidAmount: 40 }, now),
    ).toBe("PARTIAL");
    expect(
      paymentStatus({ dueDate: past, paidAt: null, amount: 100, paidAmount: 40 }, now),
    ).toBe("OVERDUE");
  });

  it("keeps cancelled payments cancelled regardless of dates", () => {
    expect(
      paymentStatus(
        { dueDate: past, paidAt: null, amount: 100, cancelledAt: now },
        now,
      ),
    ).toBe("CANCELLED");
  });

  it("marks fully paid amounts as paid even without paidAt", () => {
    expect(
      paymentStatus({ dueDate: future, paidAt: null, amount: 100, paidAmount: 100 }, now),
    ).toBe("PAID");
  });
});
