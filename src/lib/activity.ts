import type { Prisma } from "@/generated/prisma/client";

export type FinancialAction =
  | "transaction.created"
  | "transaction.updated"
  | "transaction.deleted"
  | "transaction.verified"
  | "wallet.created"
  | "wallet.updated"
  | "wallet.archived"
  | "wallet.restored"
  | "wallet.deleted"
  | "wallet.primary.changed"
  | "wallet.visibility.changed"
  | "wallet.reordered"
  | "wallet.group.created"
  | "wallet.group.updated"
  | "wallet.group.deleted"
  | "wallet.transfer.created"
  | "wallet.transfer.updated"
  | "wallet.transfer.cancelled"
  | "debt.created"
  | "debt.updated"
  | "debt.cancelled"
  | "debt.payment.created"
  | "debt.payment.reversed"
  | "receivable.collected"
  | "reconciliation.created"
  | "reconciliation.verified"
  | "reconciliation.adjusted"
  | "reconciliation.reversed"
  | "reconciliation.dismissed"
  | "reconciliation.draft_updated"
  | "reconciliation.draft_deleted"
  | "bank_profile.created"
  | "bank_profile.updated"
  | "bank_profile.deleted"
  | "bank_card.created"
  | "bank_card.updated"
  | "bank_card.archived"
  | "bank_card.restored"
  | "bank_card.default_set";

export interface ActivityInput {
  userId: string;
  actorId: string;
  actorEmail?: string | null;
  action: FinancialAction;
  targetType:
    | "transaction"
    | "wallet"
    | "wallet_group"
    | "wallet_transfer"
    | "debt"
    | "debt_payment"
    | "reconciliation"
    | "bank_account_profile"
    | "bank_card";
  targetId: string;
  before?: unknown;
  after?: unknown;
  note?: string;
}

/**
 * Audit values are plain JSON. BigInt and Date are converted explicitly so the
 * append-only audit trail can be rendered without losing precision.
 */
export function auditJson(value: unknown): unknown {
  if (value === null || value === undefined) return value ?? null;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(auditJson);
  if (typeof value === "object") {
    const source = value as Record<string, unknown>;
    const result: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(source)) {
      result[key] = auditJson(child);
    }
    return result;
  }
  return value;
}

export async function logFinancialActivity(
  db: Prisma.TransactionClient,
  input: ActivityInput,
): Promise<void> {
  await db.auditLog.create({
    data: {
      actorId: input.actorId,
      actorEmail: input.actorEmail ?? null,
      userId: input.userId,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId,
      metadata: {
        before: auditJson(input.before ?? null),
        after: auditJson(input.after ?? null),
        note: input.note ?? null,
      } as Prisma.InputJsonValue,
    },
  });
}

