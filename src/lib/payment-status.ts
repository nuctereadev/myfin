import { daysUntil } from "./format";

export type PaymentStatus =
  | "UPCOMING"
  | "DUE_SOON"
  | "OVERDUE"
  | "PARTIAL"
  | "PAID"
  | "CANCELLED";

export const DUE_SOON_DAYS = 7;

/**
 * Single source of truth for payment state. `paidAt` means a full settlement,
 * while `paidAmount` keeps partial payments honest.
 */
export function paymentStatus(
  payment: {
    paidAt: Date | null;
    dueDate: Date;
    amount?: bigint | number;
    paidAmount?: bigint | number;
    cancelledAt?: Date | null;
  },
  now = new Date(),
): PaymentStatus {
  if (payment.cancelledAt) return "CANCELLED";

  const amount = Number(payment.amount ?? 0);
  const paid = payment.paidAt ? amount : Number(payment.paidAmount ?? 0);

  if (payment.paidAt) return "PAID";
  if (amount > 0 && paid >= amount) return "PAID";

  const days = daysUntil(payment.dueDate, now);
  if (paid > 0) return days < 0 ? "OVERDUE" : "PARTIAL";
  if (days < 0) return "OVERDUE";
  if (days <= DUE_SOON_DAYS) return "DUE_SOON";
  return "UPCOMING";
}
