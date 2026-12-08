"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { parseDateInput } from "@/lib/format";
import { periodBounds } from "@/lib/accounting";
import {
  activeBudgetForCategory,
  getWalletSnapshot,
  loadEnvelopeData,
} from "@/lib/envelopes";
import { getCategoryOptions, resolveCategory, isAllowedCategoryKey } from "@/lib/categories";
import { getEntitlements } from "@/lib/plans";
import { themePreferenceSchema } from "@/lib/validations";
import { logFinancialActivity } from "@/lib/activity";
import { debtRemaining, statusAfterPayment, walletCanGoNegative, toBigInt } from "@/lib/ledger";
import type { TransactionKind } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";
import {
  budgetSchema,
  budgetTransferSchema,
  categorySchema,
  fieldErrorsOf,
  goalFundSchema,
  goalSchema,
  goalStatusSchema,
  investmentSchema,
  paymentPaySchema,
  paymentSchema,
  preferencesSchema,
  profileSchema,
  transactionSchema,
  type ActionResult,
} from "@/lib/validations";

const FINANCE_PATHS = [
  "/dashboard",
  "/transactions",
  "/payments",
  "/goals",
  "/budgets",
  "/investments",
  "/reports",
  "/debts",
  "/wallets",
  "/reconciliation",
  "/net-worth",
  "/reports/pro",
  "/activity",
] as const;

function revalidateFinance() {
  for (const path of FINANCE_PATHS) revalidatePath(path);
}

function invalid(fieldErrors: Record<string, string>): ActionResult {
  return { ok: false, error: "ط§ط·ظ„ط§ط¹ط§طھ ظˆط§ط±ط¯ ط´ط¯ظ‡ ظ…ط¹طھط¨ط± ظ†غŒط³طھ", fieldErrors };
}

function failure(message: string): ActionResult {
  return { ok: false, error: message };
}

function todayNoon(): Date {
  const now = new Date();
  return new Date(
    Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0),
  );
}

async function validCategory(userId: string, key: string) {
  const options = await getCategoryOptions(userId);
  if (!isAllowedCategoryKey(key, options)) return null;
  return resolveCategory(new Map(options.map((option) => [option.key, option])), key);
}

async function ownsWallet(userId: string, walletId: string): Promise<boolean> {
  const wallet = await prisma.wallet.findFirst({
    where: { id: walletId, userId, archivedAt: null },
    select: { id: true },
  });
  return Boolean(wallet);
}

/** Live wallet balance from initial balance + cash transactions + transfers. */
async function walletBalanceIn(
  tx: Prisma.TransactionClient,
  userId: string,
  walletId: string,
): Promise<{ balance: bigint; name: string; type: string; allowNegative: boolean } | null> {
  const wallet = await tx.wallet.findFirst({
    where: { id: walletId, userId, deletedAt: null },
    select: { name: true, type: true, allowNegative: true, initialBalance: true },
  });
  if (!wallet) return null;

  const [transactions, transfers] = await Promise.all([
    tx.transaction.findMany({
      where: { userId, walletId, deletedAt: null, affectsCash: true },
      select: { type: true, amount: true },
    }),
    tx.walletTransfer.findMany({
      where: {
        userId,
        cancelledAt: null,
        OR: [{ fromWalletId: walletId }, { toWalletId: walletId }],
      },
      select: { fromWalletId: true, toWalletId: true, amount: true },
    }),
  ]);

  let balance = wallet.initialBalance;
  for (const transaction of transactions) {
    balance += transaction.type === "INCOME" ? transaction.amount : -transaction.amount;
  }
  for (const transfer of transfers) {
    if (transfer.fromWalletId === walletId) balance -= transfer.amount;
    if (transfer.toWalletId === walletId) balance += transfer.amount;
  }

  return {
    balance,
    name: wallet.name,
    type: wallet.type,
    allowNegative: wallet.allowNegative,
  };
}

/** Returns an error message when a cash movement would push a wallet negative. */
async function walletCashGuard(
  tx: Prisma.TransactionClient,
  userId: string,
  walletId: string,
  delta: bigint,
): Promise<string | null> {
  if (delta >= 0n) return null;
  const state = await walletBalanceIn(tx, userId, walletId);
  if (!state) return "ع©غŒظپ ظ¾ظˆظ„ ط§ظ†طھط®ط§ط¨â€Œط´ط¯ظ‡ ظ…ط¹طھط¨ط± ظ†غŒط³طھ";
  const canGoNegative = walletCanGoNegative({
    type: state.type,
    allowNegative: state.allowNegative,
  });
  if (canGoNegative) return null;
  if (state.balance + delta < 0n) {
    return `ظ…ظˆط¬ظˆط¯غŒ ع©غŒظپ ظ¾ظˆظ„ آ«${state.name}آ» ط¨ط±ط§غŒ ط§غŒظ† ط¹ظ…ظ„غŒط§طھ ع©ط§ظپغŒ ظ†غŒط³طھ. ط«ط¨طھ ظ…ظˆط¬ظˆط¯غŒ ظ…ظ†ظپغŒ ط¨ط±ط§غŒ ط§غŒظ† ع©غŒظپ ظ¾ظˆظ„ ط؛غŒط±ظپط¹ط§ظ„ ط§ط³طھ.`;
  }
  return null;
}

function advancedTransactionRequested(data: {
  kind?: string;
  paymentSource?: string;
  walletId?: string;
  bankCardId?: string;
  personName?: string;
  createDebt?: boolean;
}): boolean {
  return Boolean(
    data.walletId ||
      data.bankCardId ||
      data.personName ||
      data.createDebt ||
      (data.paymentSource && data.paymentSource !== "OWN_WALLET") ||
      (data.kind && data.kind !== "INCOME" && data.kind !== "EXPENSE"),
  );
}

function transactionAuditValue(transaction: {
  id: string;
  title: string;
  amount: bigint;
  type: string;
  kind: string;
  category: string;
  date: Date;
  note: string | null;
  paymentSource: string;
  walletId: string | null;
  bankCardId: string | null;
  linkedDebtId: string | null;
  affectsCash: boolean;
  affectsReports: boolean;
}) {
  return {
    id: transaction.id,
    title: transaction.title,
    amount: transaction.amount,
    type: transaction.type,
    kind: transaction.kind,
    category: transaction.category,
    date: transaction.date,
    note: transaction.note,
    paymentSource: transaction.paymentSource,
    walletId: transaction.walletId,
    bankCardId: transaction.bankCardId,
    linkedDebtId: transaction.linkedDebtId,
    affectsCash: transaction.affectsCash,
    affectsReports: transaction.affectsReports,
  };
}

async function resolveBankCardId(
  tx: any,
  userId: string,
  walletId: string | null,
  bankCardId: string | null | undefined,
): Promise<string | null | "INVALID" | "MISMATCH" | "ARCHIVED"> {
  if (!bankCardId) return null;
  if (!walletId) return "MISMATCH";
  const card = await tx.bankCard.findFirst({
    where: { id: bankCardId, userId, walletId },
    select: { id: true, isArchived: true },
  });
  if (!card) {
    const exists = await tx.bankCard.findFirst({ where: { id: bankCardId, userId }, select: { id: true } });
    return exists ? "MISMATCH" : "INVALID";
  }
  if (card.isArchived) return "ARCHIVED";
  return card.id;
}

/* -------------------------------------------------------------------------- */
/* Transactions                                                                */
/* -------------------------------------------------------------------------- */

/**
 * Kinds a user may pick directly from the transaction form. Ledger-only kinds
 * (debt principal, repayments, collections, transfers, adjustments) are created
 * exclusively by their dedicated server action so the two sides stay in sync.
 */
const DIRECT_TRANSACTION_KINDS = new Set([
  "INCOME",
  "EXPENSE",
  "REFUND",
  "THIRD_PARTY_PURCHASE",
]);

const SYSTEM_TRANSACTION_KINDS = new Set([
  "TRANSFER",
  "DEBT_GIVEN",
  "DEBT_RECEIVED",
  "DEBT_REPAYMENT",
  "RECEIVABLE_COLLECTION",
  "ADJUSTMENT",
]);

function isThirdPartySource(source: string, kind?: string): boolean {
  return (
    source === "THIRD_PARTY" ||
    source === "BORROWED" ||
    kind === "THIRD_PARTY_PURCHASE"
  );
}

function ledgerKindFor(input: {
  type: "INCOME" | "EXPENSE";
  kind?: string;
  paymentSource: string;
}): { kind: TransactionKind; affectsCash: boolean } | { error: string } {
  if (input.kind && !DIRECT_TRANSACTION_KINDS.has(input.kind)) {
    return {
      error:
        "ط§غŒظ† ظ†ظˆط¹ طھط±ط§ع©ظ†ط´ ط¨ط§غŒط¯ ط§ط² طµظپط­ظ‡ ط¨ط¯ظ‡غŒطŒ ع©غŒظپ ظ¾ظˆظ„ غŒط§ طھط·ط¨غŒظ‚ ظ…ظˆط¬ظˆط¯غŒ ط«ط¨طھ ط´ظˆط¯",
    };
  }

  if (isThirdPartySource(input.paymentSource, input.kind)) {
    if (input.type !== "EXPENSE") {
      return { error: "ط®ط±غŒط¯ ظ¾ط±ط¯ط§ط®طھâ€Œط´ط¯ظ‡ طھظˆط³ط· ط´ط®طµ ط¯غŒع¯ط± ظپظ‚ط· ط¨ط±ط§غŒ ظ‡ط²غŒظ†ظ‡ ط§ط³طھ" };
    }
    return { kind: "THIRD_PARTY_PURCHASE", affectsCash: false };
  }

  return {
    kind: (input.kind === "REFUND" ? "REFUND" : input.type) as TransactionKind,
    affectsCash: true,
  };
}

async function syncLegacyPayment(
  tx: Prisma.TransactionClient,
  paymentId: string,
  userId: string,
  delta: number,
) {
  if (delta === 0) return;
  const payment = await tx.payment.findFirst({
    where: { id: paymentId, userId },
    select: { id: true, amount: true, paidAmount: true },
  });
  if (!payment) return;
  const paid = Math.max(0, Number(payment.paidAmount) + delta);
  await tx.payment.update({
    where: { id: payment.id },
    data: {
      paidAmount: BigInt(paid),
      paidAt: paid >= Number(payment.amount) ? new Date() : null,
    },
  });
}

export async function createTransaction(input: unknown): Promise<ActionResult> {
  const { user } = await requireUser();
  const parsed = transactionSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  const data = parsed.data;
  const { entitlements } = await getEntitlements(user.id, user.role);

  const advanced = advancedTransactionRequested(data);
  if (advanced && !entitlements.advancedTransactionTypes) {
    return failure("ط«ط¨طھ طھط±ط§ع©ظ†ط´â€Œظ‡ط§غŒ ظ¾غŒط´ط±ظپطھظ‡ ظ…ط®طµظˆطµ ط§ط´طھط±ط§ع© ط­ط±ظپظ‡â€Œط§غŒ ط§ط³طھ");
  }

  const meta = await validCategory(user.id, data.category);
  if (!meta) return failure("ط¯ط³طھظ‡â€Œط¨ظ†ط¯غŒ ط§ظ†طھط®ط§ط¨â€Œط´ط¯ظ‡ ظ…ط¹طھط¨ط± ظ†غŒط³طھ");
  if (meta.type !== data.type) {
    return failure("ط¯ط³طھظ‡â€Œط¨ظ†ط¯غŒ ط§ظ†طھط®ط§ط¨â€Œط´ط¯ظ‡ ط¨ط§ ظ†ظˆط¹ طھط±ط§ع©ظ†ط´ ظ‡ظ…â€Œط®ظˆط§ظ†غŒ ظ†ط¯ط§ط±ط¯");
  }

  const date = parseDateInput(data.date);
  if (!date) return invalid({ date: "طھط§ط±غŒط® ظ…ط¹طھط¨ط± ظ†غŒط³طھ" });

  let walletId: string | null = null;
  if (data.walletId) {
    if (!entitlements.multipleWallets) {
      return failure("ط§طھطµط§ظ„ طھط±ط§ع©ظ†ط´ ط¨ظ‡ ع©غŒظپ ظ¾ظˆظ„ ظ…ط®طµظˆطµ ط§ط´طھط±ط§ع© ط­ط±ظپظ‡â€Œط§غŒ ط§ط³طھ");
    }
    if (!(await ownsWallet(user.id, data.walletId))) {
      return failure("ع©غŒظپ ظ¾ظˆظ„ ط§ظ†طھط®ط§ط¨â€Œط´ط¯ظ‡ ظ…ط¹طھط¨ط± ظ†غŒط³طھ");
    }
    walletId = data.walletId;
  }

  const paymentSource = data.paymentSource ?? "OWN_WALLET";
  if (paymentSource !== "OWN_WALLET" && !entitlements.thirdPartyPurchases) {
    return failure("ط«ط¨طھ ط®ط±غŒط¯ ظ¾ط±ط¯ط§ط®طھâ€Œط´ط¯ظ‡ طھظˆط³ط· ط´ط®طµ ط¯غŒع¯ط± ظ…ط®طµظˆطµ ط§ط´طھط±ط§ع© ط­ط±ظپظ‡â€Œط§غŒ ط§ط³طھ");
  }

  const ledger = ledgerKindFor({
    type: data.type,
    kind: data.kind,
    paymentSource,
  });
  if ("error" in ledger) return failure(ledger.error);

  const thirdParty = ledger.kind === "THIRD_PARTY_PURCHASE";
  if (thirdParty && !data.personName) {
    return invalid({ personName: "ظ†ط§ظ… ط´ط®طµ غŒط§ ط³ط§ط²ظ…ط§ظ† ظ¾ط±ط¯ط§ط®طھâ€Œع©ظ†ظ†ط¯ظ‡ ط±ط§ ظˆط§ط±ط¯ ع©ظ†غŒط¯" });
  }

  const amount = BigInt(data.amount);

  let created: { id: string };
  try {
    created = await prisma.$transaction(async (tx) => {
      let linkedDebtId: string | null = null;
      const bankCardId = await resolveBankCardId(tx, user.id, walletId ?? null, data.bankCardId);
      if (bankCardId === "INVALID") throw new Error("کارت انتخاب‌شده معتبر نیست");
      if (bankCardId === "MISMATCH") throw new Error("کارت انتخاب‌شده متعلق به این کیف پول نیست");
      if (bankCardId === "ARCHIVED") throw new Error("کارت بایگانی‌شده برای تراکنش جدید قابل انتخاب نیست");
      const budget =
        data.type === "EXPENSE"
          ? await activeBudgetForCategory(user.id, data.category)
          : null;

      if (thirdParty) {
        const debt = await tx.debt.create({
          data: {
            userId: user.id,
            type: "PAYABLE",
            title: data.title,
            amount,
            personName: data.personName!,
            description:
              "ط®ط±غŒط¯ ظ¾ط±ط¯ط§ط®طھâ€Œط´ط¯ظ‡ طھظˆط³ط· ط´ط®طµ ط¯غŒع¯ط±ط› ط§غŒظ† ط¨ط¯ظ‡غŒ ط¨ظ‡â€Œطµظˆط±طھ ط®ظˆط¯ع©ط§ط± ط«ط¨طھ ط´ط¯.",
            createdDate: date,
            walletId,
          },
          select: { id: true },
        });
        linkedDebtId = debt.id;
      }

      if (ledger.affectsCash && data.type === "EXPENSE" && walletId) {
        const guard = await walletCashGuard(tx, user.id, walletId, -amount);
        if (guard) throw new Error(guard);
      }

      const transaction = await tx.transaction.create({
        data: {
          userId: user.id,
          title: data.title,
          amount,
          type: data.type,
          kind: ledger.kind,
          category: data.category,
          date,
          note: data.note ?? null,
          budgetId: budget?.id ?? null,
          paymentSource,
          walletId,
          bankCardId,
          linkedDebtId,
          affectsCash: ledger.affectsCash,
          affectsReports: true,
        },
      });

      await logFinancialActivity(tx, {
        userId: user.id,
        actorId: user.id,
        actorEmail: user.email,
        action: "transaction.created",
        targetType: "transaction",
        targetId: transaction.id,
        after: transactionAuditValue(transaction),
      });

      return transaction;
    });
  } catch (error) {
    if (error instanceof Error) return failure(error.message);
    throw error;
  }

  revalidateFinance();
  return { ok: true, data: { id: created.id } };
}

export async function updateTransaction(
  id: string,
  input: unknown,
): Promise<ActionResult> {
  const { user } = await requireUser();
  const parsed = transactionSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  const existing = await prisma.transaction.findFirst({
    where: { id, userId: user.id, deletedAt: null },
  });
  if (!existing) return failure("ط§غŒظ† طھط±ط§ع©ظ†ط´ ظ¾غŒط¯ط§ ظ†ط´ط¯");

  if (SYSTEM_TRANSACTION_KINDS.has(existing.kind)) {
    return failure(
      "ط§غŒظ† طھط±ط§ع©ظ†ط´ ط³غŒط³طھظ…غŒ ط§ط³طھ ظˆ ط¨ط§غŒط¯ ط§ط² طµظپط­ظ‡ ط¨ط¯ظ‡غŒطŒ ع©غŒظپ ظ¾ظˆظ„ غŒط§ طھط·ط¨غŒظ‚ ظ…ظˆط¬ظˆط¯غŒ ظ…ط¯غŒط±غŒطھ ط´ظˆط¯",
    );
  }

  const data = parsed.data;
  const { entitlements } = await getEntitlements(user.id, user.role);

  const advanced =
    advancedTransactionRequested(data) ||
    existing.kind === "THIRD_PARTY_PURCHASE" ||
    existing.walletId !== null ||
    existing.linkedDebtId !== null ||
    existing.paymentSource !== "OWN_WALLET";
  if (advanced && !entitlements.advancedTransactionTypes) {
    return failure("ظˆغŒط±ط§غŒط´ طھط±ط§ع©ظ†ط´â€Œظ‡ط§غŒ ظ¾غŒط´ط±ظپطھظ‡ ظ…ط®طµظˆطµ ط§ط´طھط±ط§ع© ط­ط±ظپظ‡â€Œط§غŒ ط§ط³طھ");
  }

  const meta = await validCategory(user.id, data.category);
  if (!meta) return failure("ط¯ط³طھظ‡â€Œط¨ظ†ط¯غŒ ط§ظ†طھط®ط§ط¨â€Œط´ط¯ظ‡ ظ…ط¹طھط¨ط± ظ†غŒط³طھ");
  if (meta.type !== data.type) {
    return failure("ط¯ط³طھظ‡â€Œط¨ظ†ط¯غŒ ط§ظ†طھط®ط§ط¨â€Œط´ط¯ظ‡ ط¨ط§ ظ†ظˆط¹ طھط±ط§ع©ظ†ط´ ظ‡ظ…â€Œط®ظˆط§ظ†غŒ ظ†ط¯ط§ط±ط¯");
  }

  const date = parseDateInput(data.date);
  if (!date) return invalid({ date: "طھط§ط±غŒط® ظ…ط¹طھط¨ط± ظ†غŒط³طھ" });

  const walletId = data.walletId ?? existing.walletId;
  if (walletId && !(await ownsWallet(user.id, walletId))) {
    return failure("ع©غŒظپ ظ¾ظˆظ„ ط§ظ†طھط®ط§ط¨â€Œط´ط¯ظ‡ ظ…ط¹طھط¨ط± ظ†غŒط³طھ");
  }
  if (walletId && !entitlements.multipleWallets) {
    return failure("ط§طھطµط§ظ„ طھط±ط§ع©ظ†ط´ ط¨ظ‡ ع©غŒظپ ظ¾ظˆظ„ ظ…ط®طµظˆطµ ط§ط´طھط±ط§ع© ط­ط±ظپظ‡â€Œط§غŒ ط§ط³طھ");
  }

  const paymentSource = data.paymentSource ?? existing.paymentSource;
  if (paymentSource !== "OWN_WALLET" && !entitlements.thirdPartyPurchases) {
    return failure("ط«ط¨طھ ط®ط±غŒط¯ ظ¾ط±ط¯ط§ط®طھâ€Œط´ط¯ظ‡ طھظˆط³ط· ط´ط®طµ ط¯غŒع¯ط± ظ…ط®طµظˆطµ ط§ط´طھط±ط§ع© ط­ط±ظپظ‡â€Œط§غŒ ط§ط³طھ");
  }

  const ledger = ledgerKindFor({
    type: data.type,
    kind: data.kind,
    paymentSource,
  });
  if ("error" in ledger) return failure(ledger.error);

  const thirdParty = ledger.kind === "THIRD_PARTY_PURCHASE";
  const amount = BigInt(data.amount);

  const budget =
    data.type === "EXPENSE"
      ? await activeBudgetForCategory(user.id, data.category)
      : null;

  let outcome: null | string;
  try {
    outcome = await prisma.$transaction(async (tx) => {
      let linkedDebtId = existing.linkedDebtId;
        const requestedCardId = data.bankCardId === undefined ? existing.bankCardId : (data.bankCardId || null);
    const nextWalletId = walletId ?? null;
    let bankCardId: string | null | "INVALID" | "MISMATCH" | "ARCHIVED";
    if (!nextWalletId) {
      bankCardId = requestedCardId ? "MISMATCH" : null;
    } else if (requestedCardId && requestedCardId === existing.bankCardId && nextWalletId === existing.walletId) {
      // Keep historical association (including archived card) when unchanged.
      const existingCard = await tx.bankCard.findFirst({ where: { id: requestedCardId, userId: user.id, walletId: nextWalletId }, select: { id: true } });
      bankCardId = existingCard ? existingCard.id : "INVALID";
    } else {
      bankCardId = await resolveBankCardId(tx, user.id, nextWalletId, requestedCardId);
    }
    if (bankCardId === "INVALID") return "کارت انتخاب‌شده معتبر نیست";
    if (bankCardId === "MISMATCH") return "کارت انتخاب‌شده متعلق به این کیف پول نیست";
    if (bankCardId === "ARCHIVED") return "کارت بایگانی‌شده برای تراکنش جدید قابل انتخاب نیست";
    let personName = data.personName;

    if (existing.linkedDebtId) {
      const debt = await tx.debt.findFirst({
        where: { id: existing.linkedDebtId, userId: user.id },
        select: { id: true, amount: true, paidAmount: true, status: true },
      });

      if (!thirdParty) {
        // The purchase is no longer paid by a third party: cancel the automatic
        // payable, but never if money has already been repaid against it.
        if (debt && debt.paidAmount > 0n) {
          return "ط§غŒظ† طھط±ط§ع©ظ†ط´ ط¨ط¯ظ‡غŒ ظ…ط±طھط¨ط· ط¯ط§ط±ط¯ ع©ظ‡ ط¨ط®ط´غŒ ط§ط² ط¢ظ† ظ¾ط±ط¯ط§ط®طھ ط´ط¯ظ‡ ط§ط³طھط› ط§ط¨طھط¯ط§ ط§ط² طµظپط­ظ‡ ط¨ط¯ظ‡غŒâ€Œظ‡ط§ ط§ط³طھظپط§ط¯ظ‡ ع©ظ†غŒط¯";
        }
        if (debt) {
          await tx.debt.update({
            where: { id: debt.id },
            data: { status: "CANCELLED", cancelledAt: new Date() },
          });
        }
        linkedDebtId = null;
      } else if (debt) {
        const nextPaid = debt.paidAmount;
        if (amount < nextPaid) {
          return "ظ…ط¨ظ„ط؛ ط¬ط¯غŒط¯ ط§ط² ظ…ط¨ظ„ط؛ ظ¾ط±ط¯ط§ط®طھâ€Œط´ط¯ظ‡ ط¨ط§ط¨طھ ط¨ط¯ظ‡غŒ ع©ظ…طھط± ط§ط³طھ";
        }
        await tx.debt.update({
          where: { id: debt.id },
          data: {
            title: data.title,
            amount,
            personName: personName ?? undefined,
            status: statusAfterPayment(amount, nextPaid),
          },
        });
      }
    }

    if (thirdParty && !linkedDebtId) {
      if (!personName) {
        return "ظ†ط§ظ… ط´ط®طµ غŒط§ ط³ط§ط²ظ…ط§ظ† ظ¾ط±ط¯ط§ط®طھâ€Œع©ظ†ظ†ط¯ظ‡ ط±ط§ ظˆط§ط±ط¯ ع©ظ†غŒط¯";
      }
      const debt = await tx.debt.create({
        data: {
          userId: user.id,
          type: "PAYABLE",
          title: data.title,
          amount,
          personName,
          description:
            "ط®ط±غŒط¯ ظ¾ط±ط¯ط§ط®طھâ€Œط´ط¯ظ‡ طھظˆط³ط· ط´ط®طµ ط¯غŒع¯ط±ط› ط§غŒظ† ط¨ط¯ظ‡غŒ ط¨ظ‡â€Œطµظˆط±طھ ط®ظˆط¯ع©ط§ط± ط«ط¨طھ ط´ط¯.",
          createdDate: date,
          walletId,
        },
        select: { id: true },
      });
      linkedDebtId = debt.id;
    }

    if (thirdParty && !personName && existing.linkedDebtId) {
      const debt = await tx.debt.findUnique({
        where: { id: existing.linkedDebtId },
        select: { personName: true },
      });
      personName = debt?.personName;
    }

    if (personName && linkedDebtId) {
      await tx.debt.update({
        where: { id: linkedDebtId },
        data: { personName },
      });
    }

    const targetWalletId = walletId ?? existing.walletId;
    if (targetWalletId && ledger.affectsCash) {
      const newDelta = data.type === "INCOME" ? amount : -amount;
      let effectiveDelta: bigint;
      if (targetWalletId === existing.walletId) {
        const oldDelta = existing.affectsCash
          ? existing.type === "INCOME"
            ? existing.amount
            : -existing.amount
          : 0n;
        effectiveDelta = newDelta - oldDelta;
      } else {
        effectiveDelta = newDelta;
      }
      if (effectiveDelta < 0n) {
        const guard = await walletCashGuard(tx, user.id, targetWalletId, effectiveDelta);
        if (guard) throw new Error(guard);
      }
    }

    await tx.transaction.update({
      where: { id: existing.id },
      data: {
        title: data.title,
        amount,
        type: data.type,
        kind: ledger.kind,
        category: data.category,
        date,
        note: data.note ?? null,
        budgetId: budget?.id ?? null,
        paymentSource,
        walletId: walletId ?? null,
        linkedDebtId,
        affectsCash: ledger.affectsCash,
        affectsReports: true,
      },
    });

    if (existing.paymentId) {
      await syncLegacyPayment(
        tx,
        existing.paymentId,
        user.id,
        data.amount - Number(existing.amount),
      );
    }

    const after = await tx.transaction.findUniqueOrThrow({
      where: { id: existing.id },
    });

    await logFinancialActivity(tx, {
      userId: user.id,
      actorId: user.id,
      actorEmail: user.email,
      action: "transaction.updated",
      targetType: "transaction",
      targetId: existing.id,
      before: transactionAuditValue(existing),
      after: transactionAuditValue(after),
    });

    return null;
  });
  } catch (error) {
    if (error instanceof Error) return failure(error.message);
    throw error;
  }

  if (typeof outcome === "string") return failure(outcome);

  revalidateFinance();
  return { ok: true };
}

export async function deleteTransaction(id: string): Promise<ActionResult> {
  const { user } = await requireUser();
  const transaction = await prisma.transaction.findFirst({
    where: { id, userId: user.id, deletedAt: null },
  });
  if (!transaction) return failure("ط§غŒظ† طھط±ط§ع©ظ†ط´ ظ¾غŒط¯ط§ ظ†ط´ط¯");

  if (SYSTEM_TRANSACTION_KINDS.has(transaction.kind)) {
    return failure(
      "ط§غŒظ† طھط±ط§ع©ظ†ط´ ط³غŒط³طھظ…غŒ ط§ط³طھط› ط¨ط±ط§غŒ ط¨ط±ع¯ط´طھ ط¢ظ† ط§ط² طµظپط­ظ‡ ط¨ط¯ظ‡غŒطŒ ع©غŒظپ ظ¾ظˆظ„ غŒط§ طھط·ط¨غŒظ‚ ظ…ظˆط¬ظˆط¯غŒ ط§ط³طھظپط§ط¯ظ‡ ع©ظ†غŒط¯",
    );
  }

  if (transaction.linkedDebtId) {
    const debt = await prisma.debt.findFirst({
      where: { id: transaction.linkedDebtId, userId: user.id },
      select: { amount: true, paidAmount: true, status: true, cancelledAt: true },
    });
    if (debt && debt.status !== "CANCELLED" && debtDisplayOpen(debt)) {
      return failure(
        "ط§غŒظ† طھط±ط§ع©ظ†ط´ ط¨ظ‡ غŒع© ط¨ط¯ظ‡غŒ ط¨ط§ط² ظ…طھطµظ„ ط§ط³طھط› ط§ط¨طھط¯ط§ ط¨ط¯ظ‡غŒ ط±ط§ طھط³ظˆغŒظ‡ غŒط§ ظ„ط؛ظˆ ع©ظ†غŒط¯",
      );
    }
  }

  await prisma.$transaction(async (tx) => {
    if (transaction.paymentId) {
      await syncLegacyPayment(
        tx,
        transaction.paymentId,
        user.id,
        -Number(transaction.amount),
      );
    }

    await tx.transaction.update({
      where: { id: transaction.id },
      data: { deletedAt: new Date() },
    });

    await logFinancialActivity(tx, {
      userId: user.id,
      actorId: user.id,
      actorEmail: user.email,
      action: "transaction.deleted",
      targetType: "transaction",
      targetId: transaction.id,
      before: transactionAuditValue(transaction),
      note: "ط­ط°ظپ ظ†ط±ظ…ط› ط³ط§ط¨ظ‚ظ‡ ظ…ط§ظ„غŒ ط­ظپط¸ ظ…غŒâ€Œط´ظˆط¯",
    });
  });

  revalidateFinance();
  return { ok: true };
}

function debtDisplayOpen(debt: {
  amount: bigint;
  paidAmount: bigint;
  status: string;
  cancelledAt?: Date | null;
}): boolean {
  if (debt.status === "PAID" || debt.status === "CANCELLED" || debt.cancelledAt) {
    return false;
  }
  return debtRemaining(debt.amount, debt.paidAmount) > 0n;
}

/* -------------------------------------------------------------------------- */
/* Payments                                                                    */
/* -------------------------------------------------------------------------- */

const PAYABLE_KINDS = new Set(["BILL", "DEBT", "INSTALLMENT", "SUBSCRIPTION"]);

export async function createPayment(input: unknown): Promise<ActionResult> {
  const { user } = await requireUser();
  const parsed = paymentSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  const data = parsed.data;
  const dueDate = parseDateInput(data.dueDate);
  if (!dueDate) return invalid({ dueDate: "طھط§ط±غŒط® ط³ط±ط±ط³غŒط¯ ظ…ط¹طھط¨ط± ظ†غŒط³طھ" });

  await prisma.payment.create({
    data: {
      userId: user.id,
      title: data.title,
      amount: BigInt(data.amount),
      dueDate,
      kind: data.kind,
      recurring: data.recurring ?? false,
      note: data.note ?? null,
    },
  });

  revalidateFinance();
  return { ok: true };
}

export async function updatePayment(
  id: string,
  input: unknown,
): Promise<ActionResult> {
  const { user } = await requireUser();
  const parsed = paymentSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  const data = parsed.data;
  const dueDate = parseDateInput(data.dueDate);
  if (!dueDate) return invalid({ dueDate: "طھط§ط±غŒط® ط³ط±ط±ط³غŒط¯ ظ…ط¹طھط¨ط± ظ†غŒط³طھ" });

  const current = await prisma.payment.findFirst({
    where: { id, userId: user.id },
    select: { paidAt: true, paidAmount: true },
  });
  if (!current) return failure("ط§غŒظ† ظ¾ط±ط¯ط§ط®طھ ظ¾غŒط¯ط§ ظ†ط´ط¯");
  if (current.paidAt) return failure("ظ¾ط±ط¯ط§ط®طھ طھط³ظˆغŒظ‡â€Œط´ط¯ظ‡ ظ‚ط§ط¨ظ„ ظˆغŒط±ط§غŒط´ ظ†غŒط³طھ");
  if (BigInt(data.amount) < current.paidAmount) {
    return failure("ظ…ط¨ظ„ط؛ ط¬ط¯غŒط¯ ط§ط² ظ…ط¨ظ„ط؛ ظ¾ط±ط¯ط§ط®طھâ€Œط´ط¯ظ‡ ع©ظ…طھط± ط§ط³طھ");
  }

  const result = await prisma.payment.updateMany({
    where: { id, userId: user.id, cancelledAt: null },
    data: {
      title: data.title,
      amount: BigInt(data.amount),
      dueDate,
      kind: data.kind,
      recurring: data.recurring ?? false,
      note: data.note ?? null,
    },
  });

  if (result.count === 0) return failure("ط§غŒظ† ظ¾ط±ط¯ط§ط®طھ ظ¾غŒط¯ط§ ظ†ط´ط¯ غŒط§ ظ„ط؛ظˆ ط´ط¯ظ‡ ط§ط³طھ");
  revalidateFinance();
  return { ok: true };
}

export async function deletePayment(id: string): Promise<ActionResult> {
  const { user } = await requireUser();
  const payment = await prisma.payment.findFirst({
    where: { id, userId: user.id },
    select: { id: true },
  });
  if (!payment) return failure("ط§غŒظ† ظ¾ط±ط¯ط§ط®طھ ظ¾غŒط¯ط§ ظ†ط´ط¯");

  await prisma.$transaction([
    prisma.transaction.deleteMany({ where: { paymentId: id, userId: user.id } }),
    prisma.payment.delete({ where: { id } }),
  ]);

  revalidateFinance();
  return { ok: true };
}

/**
 * Settles a payment fully or partially. The linked transaction is the only
 * cash movement; duplicate settlements are rejected from the paid amount.
 */
export async function payPayment(id: string, input?: unknown): Promise<ActionResult> {
  const { user } = await requireUser();
  const { entitlements } = await getEntitlements(user.id, user.role);

  const payment = await prisma.payment.findFirst({
    where: { id, userId: user.id },
  });
  if (!payment) return failure("ط§غŒظ† ظ¾ط±ط¯ط§ط®طھ ظ¾غŒط¯ط§ ظ†ط´ط¯");
  if (payment.cancelledAt) return failure("ط§غŒظ† ظ¾ط±ط¯ط§ط®طھ ظ„ط؛ظˆ ط´ط¯ظ‡ ط§ط³طھ");
  if (payment.paidAt) return failure("ط§غŒظ† ظ¾ط±ط¯ط§ط®طھ ظ‚ط¨ظ„ط§ظ‹ طھط³ظˆغŒظ‡ ط´ط¯ظ‡ ط§ط³طھ");

  const total = Number(payment.amount);
  const alreadyPaid = Number(payment.paidAmount);
  const remaining = total - alreadyPaid;
  if (remaining <= 0) return failure("ط§غŒظ† ظ¾ط±ط¯ط§ط®طھ طھط³ظˆغŒظ‡ ط´ط¯ظ‡ ط§ط³طھ");

  let amount = remaining;
  let note: string | undefined;

  if (input !== undefined) {
    const parsed = paymentPaySchema.safeParse({ ...(input as object), id });
    if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
    amount = parsed.data.amount;
    note = parsed.data.note;
  }

  if (amount <= 0) return failure("ظ…ط¨ظ„ط؛ ظ¾ط±ط¯ط§ط®طھ ط¨ط§غŒط¯ ط¨غŒط´طھط± ط§ط² طµظپط± ط¨ط§ط´ط¯");
  if (amount > remaining) return failure("ظ…ط¨ظ„ط؛ ظ¾ط±ط¯ط§ط®طھ ط§ط² ط¨ط§ظ‚غŒâ€Œظ…ط§ظ†ط¯ظ‡ ط¨غŒط´طھط± ط§ط³طھ");
  if (amount < remaining && !entitlements.partialPayments) {
    return failure("ظ¾ط±ط¯ط§ط®طھ ظ…ط±ط­ظ„ظ‡â€Œط§غŒ ظ…ط®طµظˆطµ ط§ط´طھط±ط§ع© ط­ط±ظپظ‡â€Œط§غŒ ط§ط³طھ");
  }

  const isReceivable = payment.kind === "RECEIVABLE";
  const category = isReceivable
    ? "income"
    : payment.kind === "BILL" || payment.kind === "SUBSCRIPTION"
      ? "services"
      : "other";

  const budget = isReceivable
    ? null
    : await activeBudgetForCategory(user.id, category);

  const nextPayment = payment.recurring
    ? {
        dueDate: new Date(
          Math.max(payment.dueDate.getTime(), Date.now()) + 30 * 24 * 60 * 60 * 1000,
        ),
      }
    : null;

  const settled = await prisma.$transaction(async (tx) => {
    // Compare-and-set on paidAmount makes concurrent settlements idempotent:
    // the second request can no longer match the row.
    const claim = await tx.payment.updateMany({
      where: {
        id: payment.id,
        userId: user.id,
        paidAt: null,
        paidAmount: BigInt(alreadyPaid),
      },
      data: { paidAmount: BigInt(alreadyPaid + amount) },
    });

    if (claim.count === 0) return false;

    await tx.transaction.create({
      data: {
        userId: user.id,
        title: payment.title,
        amount: BigInt(amount),
        type: isReceivable ? "INCOME" : "EXPENSE",
        category,
        date: todayNoon(),
        note: note ?? (amount === remaining ? "طھط³ظˆغŒظ‡ ظ¾ط±ط¯ط§ط®طھ" : "ظ¾ط±ط¯ط§ط®طھ ظ…ط±ط­ظ„ظ‡â€Œط§غŒ"),
        paymentId: payment.id,
        budgetId: budget?.id ?? null,
      },
    });

    if (alreadyPaid + amount >= total) {
      await tx.payment.update({
        where: { id: payment.id },
        data: { paidAt: new Date() },
      });

      if (nextPayment) {
        const duplicate = await tx.payment.findFirst({
          where: {
            userId: user.id,
            title: payment.title,
            recurring: true,
            paidAt: null,
            cancelledAt: null,
          },
          select: { id: true },
        });
        if (!duplicate) {
          await tx.payment.create({
            data: {
              userId: user.id,
              title: payment.title,
              amount: payment.amount,
              dueDate: nextPayment.dueDate,
              kind: payment.kind,
              recurring: true,
              note: payment.note,
            },
          });
        }
      }
    }

    return true;
  });

  if (!settled) {
    return failure("ط§غŒظ† ظ¾ط±ط¯ط§ط®طھ ظ‡ظ…â€Œط²ظ…ط§ظ† طھظˆط³ط· ط¯ط±ط®ظˆط§ط³طھ ط¯غŒع¯ط±غŒ طھط؛غŒغŒط± ع©ط±ط¯ط› ط¯ظˆط¨ط§ط±ظ‡ طھظ„ط§ط´ ع©ظ†غŒط¯");
  }

  revalidateFinance();
  return { ok: true };
}

export async function markPaymentPaid(id: string): Promise<ActionResult> {
  return payPayment(id);
}

/** Reverts every settlement transaction of a payment. */
export async function markPaymentUnpaid(id: string): Promise<ActionResult> {
  const { user } = await requireUser();
  const payment = await prisma.payment.findFirst({
    where: { id, userId: user.id },
    select: { id: true, paidAmount: true },
  });
  if (!payment) return failure("ط§غŒظ† ظ¾ط±ط¯ط§ط®طھ ظ¾غŒط¯ط§ ظ†ط´ط¯");
  if (Number(payment.paidAmount) === 0) return failure("ط§غŒظ† ظ¾ط±ط¯ط§ط®طھ طھط³ظˆغŒظ‡ ظ†ط´ط¯ظ‡ ط§ط³طھ");

  await prisma.$transaction([
    prisma.transaction.deleteMany({ where: { paymentId: id, userId: user.id } }),
    prisma.payment.update({
      where: { id },
      data: { paidAmount: BigInt(0), paidAt: null },
    }),
  ]);

  revalidateFinance();
  return { ok: true };
}

export async function cancelPayment(id: string): Promise<ActionResult> {
  const { user } = await requireUser();
  const payment = await prisma.payment.findFirst({
    where: { id, userId: user.id },
    select: { id: true, paidAt: true, cancelledAt: true },
  });
  if (!payment) return failure("ط§غŒظ† ظ¾ط±ط¯ط§ط®طھ ظ¾غŒط¯ط§ ظ†ط´ط¯");
  if (payment.cancelledAt) return failure("ط§غŒظ† ظ¾ط±ط¯ط§ط®طھ ظ‚ط¨ظ„ط§ظ‹ ظ„ط؛ظˆ ط´ط¯ظ‡ ط§ط³طھ");
  if (payment.paidAt) return failure("ظ¾ط±ط¯ط§ط®طھ طھط³ظˆغŒظ‡â€Œط´ط¯ظ‡ ط±ط§ ظ†ظ…غŒâ€Œطھظˆط§ظ† ظ„ط؛ظˆ ع©ط±ط¯");

  await prisma.payment.update({
    where: { id: payment.id },
    data: { cancelledAt: new Date() },
  });

  revalidateFinance();
  return { ok: true };
}

/* -------------------------------------------------------------------------- */
/* Goals                                                                       */
/* -------------------------------------------------------------------------- */

async function activeGoalCount(userId: string): Promise<number> {
  return prisma.goal.count({
    where: { userId, status: { in: ["ACTIVE", "PAUSED"] } },
  });
}

export async function createGoal(input: unknown): Promise<ActionResult> {
  const { user } = await requireUser();
  const { entitlements } = await getEntitlements(user.id, user.role);
  const parsed = goalSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  if (entitlements.goals !== null) {
    const count = await activeGoalCount(user.id);
    if (count >= entitlements.goals) {
      return failure(
        `ط¯ط± ظ†ط³ط®ظ‡ ط±ط§غŒع¯ط§ظ† ط­ط¯ط§ع©ط«ط± ${entitlements.goals} ظ‡ط¯ظپ ظپط¹ط§ظ„ ظ…غŒâ€Œطھظˆط§ظ†غŒ ط¨ط³ط§ط²غŒ`,
      );
    }
  }

  const data = parsed.data;
  const targetDate = data.targetDate ? parseDateInput(data.targetDate) : null;

  await prisma.goal.create({
    data: {
      userId: user.id,
      title: data.title,
      targetAmount: BigInt(data.targetAmount),
      targetDate,
      monthlyTarget: data.monthlyTarget ? BigInt(data.monthlyTarget) : null,
      priority: data.priority ?? 2,
      description: data.description ?? null,
      color: data.color ?? "#6D5EF0",
    },
  });

  revalidateFinance();
  return { ok: true };
}

export async function updateGoal(id: string, input: unknown): Promise<ActionResult> {
  const { user } = await requireUser();
  const parsed = goalSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  const data = parsed.data;
  const targetDate = data.targetDate ? parseDateInput(data.targetDate) : null;

  const result = await prisma.goal.updateMany({
    where: { id, userId: user.id },
    data: {
      title: data.title,
      targetAmount: BigInt(data.targetAmount),
      targetDate,
      monthlyTarget: data.monthlyTarget ? BigInt(data.monthlyTarget) : null,
      priority: data.priority ?? 2,
      description: data.description ?? null,
      color: data.color ?? "#6D5EF0",
    },
  });

  if (result.count === 0) return failure("ط§غŒظ† ظ‡ط¯ظپ ظ¾غŒط¯ط§ ظ†ط´ط¯");
  revalidateFinance();
  return { ok: true };
}

export async function deleteGoal(id: string): Promise<ActionResult> {
  const { user } = await requireUser();
  const result = await prisma.goal.deleteMany({ where: { id, userId: user.id } });
  if (result.count === 0) return failure("ط§غŒظ† ظ‡ط¯ظپ ظ¾غŒط¯ط§ ظ†ط´ط¯");
  revalidateFinance();
  return { ok: true };
}

export async function setGoalStatus(input: unknown): Promise<ActionResult> {
  const { user } = await requireUser();
  const parsed = goalStatusSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  const goal = await prisma.goal.findFirst({
    where: { id: parsed.data.id, userId: user.id },
    select: { id: true },
  });
  if (!goal) return failure("ط§غŒظ† ظ‡ط¯ظپ ظ¾غŒط¯ط§ ظ†ط´ط¯");

  await prisma.goal.update({
    where: { id: goal.id },
    data: {
      status: parsed.data.status,
      archivedAt: parsed.data.status === "ARCHIVED" ? new Date() : null,
    },
  });

  revalidateFinance();
  return { ok: true };
}

/**
 * Goal contributions are internal transfers: cash leaves "available" and is
 * reserved in the goal, but no income/expense is created.
 */
export async function addGoalFunds(input: unknown): Promise<ActionResult> {
  const { user } = await requireUser();
  const parsed = goalFundSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  const goal = await prisma.goal.findFirst({
    where: { id: parsed.data.goalId, userId: user.id },
  });
  if (!goal) return failure("ط§غŒظ† ظ‡ط¯ظپ ظ¾غŒط¯ط§ ظ†ط´ط¯");
  if (goal.status === "ARCHIVED") return failure("ط§غŒظ† ظ‡ط¯ظپ ط¨ط§غŒع¯ط§ظ†غŒ ط´ط¯ظ‡ ط§ط³طھ");

  const direction = parsed.data.direction ?? "DEPOSIT";
  const amount = parsed.data.amount;
  const saved = Number(goal.savedAmount);

  if (direction === "DEPOSIT") {
    const wallet = await getWalletSnapshot(user.id);
    if (amount > wallet.available) {
      return failure("ظ…ظˆط¬ظˆط¯غŒ ط¢ط²ط§ط¯ ع©ط§ظپغŒ ط¨ط±ط§غŒ ط§غŒظ† ظ¾ط³â€Œط§ظ†ط¯ط§ط² ظˆط¬ظˆط¯ ظ†ط¯ط§ط±ط¯");
    }
  } else if (amount > saved) {
    return failure("ظ…ط¨ظ„ط؛ ط¨ط±ط¯ط§ط´طھ ط§ط² ظ¾ط³â€Œط§ظ†ط¯ط§ط² ظ‡ط¯ظپ ط¨غŒط´طھط± ط§ط³طھ");
  }

  await prisma.$transaction(async (tx) => {
    await tx.goalContribution.create({
      data: {
        goalId: goal.id,
        userId: user.id,
        amount: BigInt(amount),
        direction,
        note: parsed.data.note ?? null,
      },
    });

    const nextSaved = direction === "DEPOSIT" ? saved + amount : saved - amount;
    const target = Number(goal.targetAmount);
    await tx.goal.update({
      where: { id: goal.id },
      data: {
        savedAmount: BigInt(nextSaved),
        status:
          goal.status === "COMPLETED" && nextSaved < target
            ? "ACTIVE"
            : nextSaved >= target
              ? "COMPLETED"
              : goal.status,
      },
    });
  });

  revalidateFinance();
  return { ok: true };
}

export async function withdrawGoalFunds(input: unknown): Promise<ActionResult> {
  const parsed = goalFundSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
  return addGoalFunds({ ...parsed.data, direction: "WITHDRAW" });
}

/* -------------------------------------------------------------------------- */
/* Budgets (envelopes)                                                         */
/* -------------------------------------------------------------------------- */

async function activeBudgetCount(userId: string): Promise<number> {
  const now = new Date();
  return prisma.budget.count({
    where: {
      userId,
      archivedAt: null,
      OR: [{ periodEnd: null }, { periodEnd: { gt: now } }],
    },
  });
}

export async function saveBudget(input: unknown): Promise<ActionResult> {
  const { user } = await requireUser();
  const { entitlements } = await getEntitlements(user.id, user.role);
  const parsed = budgetSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  const data = parsed.data;
  const category = await validCategory(user.id, data.category);
  if (!category || category.type !== "EXPENSE") {
    return failure("ط¯ط³طھظ‡â€Œط¨ظ†ط¯غŒ ط¨ظˆط¯ط¬ظ‡ ط¨ط§غŒط¯ غŒع© ط¯ط³طھظ‡ ظ‡ط²غŒظ†ظ‡ ظ…ط¹طھط¨ط± ط¨ط§ط´ط¯");
  }

  if (entitlements.budgets !== null) {
    const count = await activeBudgetCount(user.id);
    if (count >= entitlements.budgets) {
      return failure(
        `ط¯ط± ظ†ط³ط®ظ‡ ط±ط§غŒع¯ط§ظ† ط­ط¯ط§ع©ط«ط± ${entitlements.budgets} ط¨ظˆط¯ط¬ظ‡ ظپط¹ط§ظ„ ظ…غŒâ€Œطھظˆط§ظ†غŒ ط¯ط§ط´طھظ‡ ط¨ط§ط´غŒ`,
      );
    }
  }

  if (data.isRecurring && !entitlements.recurringBudgets) {
    return failure("ط¨ظˆط¯ط¬ظ‡ طھع©ط±ط§ط±ط´ظˆظ†ط¯ظ‡ ظ…ط®طµظˆطµ ط§ط´طھط±ط§ع© ط­ط±ظپظ‡â€Œط§غŒ ط§ط³طھ");
  }
  if (data.rollover && !entitlements.rollover) {
    return failure("ط§ظ†طھظ‚ط§ظ„ ط¨ط§ظ‚غŒâ€Œظ…ط§ظ†ط¯ظ‡ ط¨ظˆط¯ط¬ظ‡ ظ…ط®طµظˆطµ ط§ط´طھط±ط§ع© ط­ط±ظپظ‡â€Œط§غŒ ط§ط³طھ");
  }

  const type = data.periodType ?? "MONTHLY";
  const period = periodBounds(type, new Date());
  const allocated = data.allocatedAmount ?? 0;

  const existing = await prisma.budget.findFirst({
    where: { userId: user.id, category: data.category, month: period.key },
    select: { id: true },
  });
  if (existing) {
    return failure("ط¨ط±ط§غŒ ط§غŒظ† ط¯ط³طھظ‡ ط¯ط± ط¯ظˆط±ظ‡ ط¬ط§ط±غŒ ط¨ظˆط¯ط¬ظ‡ ط«ط¨طھ ط´ط¯ظ‡ ط§ط³طھط› ط¢ظ† ط±ط§ ظˆغŒط±ط§غŒط´ ع©ظ†غŒط¯");
  }

  if (allocated > 0) {
    const wallet = await getWalletSnapshot(user.id);
    if (allocated > wallet.available) {
      return failure(
        `ظ…ظˆط¬ظˆط¯غŒ ط¢ط²ط§ط¯ ع©ط§ظپغŒ ظ†غŒط³طھط› ط­ط¯ط§ع©ط«ط± ${wallet.available.toLocaleString("en-US")} طھظˆظ…ط§ظ† ظ‚ط§ط¨ظ„ طھط®طµغŒطµ ط§ط³طھ`,
      );
    }
  }

  await prisma.budget.upsert({
    where: {
      userId_category_month: {
        userId: user.id,
        category: data.category,
        month: period.key,
      },
    },
    create: {
      userId: user.id,
      category: data.category,
      month: period.key,
      limitAmount: BigInt(data.limitAmount),
      allocatedAmount: BigInt(allocated),
      periodType: type,
      periodStart: period.start,
      periodEnd: period.end,
      rollover: data.rollover ?? false,
      isRecurring: data.isRecurring ?? false,
      note: data.note ?? null,
    },
    update: {
      limitAmount: BigInt(data.limitAmount),
      allocatedAmount: BigInt(allocated),
      rollover: data.rollover ?? false,
      isRecurring: data.isRecurring ?? false,
      note: data.note ?? null,
    },
  });

  revalidateFinance();
  return { ok: true };
}

export async function updateBudget(
  id: string,
  input: unknown,
): Promise<ActionResult> {
  const { user } = await requireUser();
  const { entitlements } = await getEntitlements(user.id, user.role);
  const parsed = budgetSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  const budget = await prisma.budget.findFirst({
    where: { id, userId: user.id },
  });
  if (!budget) return failure("ط§غŒظ† ط¨ظˆط¯ط¬ظ‡ ظ¾غŒط¯ط§ ظ†ط´ط¯");
  if (budget.archivedAt) return failure("ط§غŒظ† ط¨ظˆط¯ط¬ظ‡ ط¨ط§غŒع¯ط§ظ†غŒ ط´ط¯ظ‡ ط§ط³طھ");

  const data = parsed.data;
  const category = await validCategory(user.id, data.category);
  if (!category || category.type !== "EXPENSE") {
    return failure("ط¯ط³طھظ‡â€Œط¨ظ†ط¯غŒ ط¨ظˆط¯ط¬ظ‡ ط¨ط§غŒط¯ غŒع© ط¯ط³طھظ‡ ظ‡ط²غŒظ†ظ‡ ظ…ط¹طھط¨ط± ط¨ط§ط´ط¯");
  }

  if (data.isRecurring && !entitlements.recurringBudgets) {
    return failure("ط¨ظˆط¯ط¬ظ‡ طھع©ط±ط§ط±ط´ظˆظ†ط¯ظ‡ ظ…ط®طµظˆطµ ط§ط´طھط±ط§ع© ط­ط±ظپظ‡â€Œط§غŒ ط§ط³طھ");
  }
  if (data.rollover && !entitlements.rollover) {
    return failure("ط§ظ†طھظ‚ط§ظ„ ط¨ط§ظ‚غŒâ€Œظ…ط§ظ†ط¯ظ‡ ط¨ظˆط¯ط¬ظ‡ ظ…ط®طµظˆطµ ط§ط´طھط±ط§ع© ط­ط±ظپظ‡â€Œط§غŒ ط§ط³طھ");
  }

  const allocated = data.allocatedAmount ?? 0;
  const previousAllocated = Number(budget.allocatedAmount);
  const delta = allocated - previousAllocated;

  if (delta > 0) {
    const wallet = await getWalletSnapshot(user.id);
    if (delta > wallet.available) {
      return failure("ظ…ظˆط¬ظˆط¯غŒ ط¢ط²ط§ط¯ ع©ط§ظپغŒ ط¨ط±ط§غŒ ط§ظپط²ط§غŒط´ طھط®طµغŒطµ ظ†غŒط³طھ");
    }
  }

  const duplicate = await prisma.budget.findFirst({
    where: {
      userId: user.id,
      month: budget.month,
      category: data.category,
      id: { not: budget.id },
    },
    select: { id: true },
  });
  if (duplicate) {
    return failure("ط¨ط±ط§غŒ ط§غŒظ† ط¯ط³طھظ‡ ط¯ط± ط¯ظˆط±ظ‡ ط¬ط§ط±غŒ ط¨ظˆط¯ط¬ظ‡ ط«ط¨طھ ط´ط¯ظ‡ ط§ط³طھ");
  }

  await prisma.budget.update({
    where: { id: budget.id },
    data: {
      category: data.category,
      limitAmount: BigInt(data.limitAmount),
      allocatedAmount: BigInt(allocated),
      rollover: data.rollover ?? false,
      isRecurring: data.isRecurring ?? false,
      note: data.note ?? null,
    },
  });

  revalidateFinance();
  return { ok: true };
}

export async function transferBudgetFunds(input: unknown): Promise<ActionResult> {
  const { user } = await requireUser();
  const { entitlements } = await getEntitlements(user.id, user.role);
  if (!entitlements.budgetTransfers) {
    return failure("ط§ظ†طھظ‚ط§ظ„ ط¨غŒظ† ط¨ظˆط¯ط¬ظ‡â€Œظ‡ط§ ظ…ط®طµظˆطµ ط§ط´طھط±ط§ع© ط­ط±ظپظ‡â€Œط§غŒ ط§ط³طھ");
  }

  const parsed = budgetTransferSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  const { fromBudgetId, toBudgetId, amount, note } = parsed.data;
  if (fromBudgetId === toBudgetId) {
    return failure("ط¨ظˆط¯ط¬ظ‡ ظ…ط¨ط¯ط£ ظˆ ظ…ظ‚طµط¯ ط¨ط§غŒط¯ ظ…طھظپط§ظˆطھ ط¨ط§ط´ظ†ط¯");
  }

  const [from, to] = await Promise.all([
    prisma.budget.findFirst({ where: { id: fromBudgetId, userId: user.id } }),
    prisma.budget.findFirst({ where: { id: toBudgetId, userId: user.id } }),
  ]);
  if (!from || !to) return failure("ط¨ظˆط¯ط¬ظ‡ ط§ظ†طھط®ط§ط¨â€Œط´ط¯ظ‡ ظ¾غŒط¯ط§ ظ†ط´ط¯");
  if (from.archivedAt || to.archivedAt) return failure("ط¨ظˆط¯ط¬ظ‡ ط¨ط§غŒع¯ط§ظ†غŒâ€Œط´ط¯ظ‡ ظ‚ط§ط¨ظ„ ط§ظ†طھظ‚ط§ظ„ ظ†غŒط³طھ");

  const data = await loadEnvelopeData(user.id);
  const fromRow = data.rows.find((row) => row.id === from.id);
  if (!fromRow) return failure("ط¨ظˆط¯ط¬ظ‡ ظ…ط¨ط¯ط£ ط¯ط± ط¯ظˆط±ظ‡ ط¬ط§ط±غŒ ظپط¹ط§ظ„ ظ†غŒط³طھ");
  if (amount > Math.max(0, fromRow.remaining)) {
    return failure("ظ…ط¨ظ„ط؛ ط§ظ†طھظ‚ط§ظ„ ط§ط² ط¨ط§ظ‚غŒâ€Œظ…ط§ظ†ط¯ظ‡ ط¨ظˆط¯ط¬ظ‡ ظ…ط¨ط¯ط£ ط¨غŒط´طھط± ط§ط³طھ");
  }

  await prisma.$transaction([
    prisma.budget.update({
      where: { id: from.id },
      data: { allocatedAmount: { decrement: BigInt(amount) } },
    }),
    prisma.budget.update({
      where: { id: to.id },
      data: { allocatedAmount: { increment: BigInt(amount) } },
    }),
    prisma.budgetTransfer.create({
      data: {
        userId: user.id,
        fromBudgetId: from.id,
        toBudgetId: to.id,
        amount: BigInt(amount),
        note: note ?? null,
      },
    }),
  ]);

  revalidateFinance();
  return { ok: true };
}

export async function archiveBudget(id: string): Promise<ActionResult> {
  const { user } = await requireUser();
  const budget = await prisma.budget.findFirst({
    where: { id, userId: user.id },
    select: { id: true },
  });
  if (!budget) return failure("ط§غŒظ† ط¨ظˆط¯ط¬ظ‡ ظ¾غŒط¯ط§ ظ†ط´ط¯");

  await prisma.budget.update({
    where: { id: budget.id },
    data: { archivedAt: new Date(), isRecurring: false },
  });

  revalidateFinance();
  return { ok: true };
}

export async function deleteBudget(id: string): Promise<ActionResult> {
  const { user } = await requireUser();
  const result = await prisma.budget.deleteMany({ where: { id, userId: user.id } });
  if (result.count === 0) return failure("ط§غŒظ† ط¨ظˆط¯ط¬ظ‡ ظ¾غŒط¯ط§ ظ†ط´ط¯");
  revalidateFinance();
  return { ok: true };
}

/* -------------------------------------------------------------------------- */
/* Custom categories                                                           */
/* -------------------------------------------------------------------------- */

export async function createCategory(input: unknown): Promise<ActionResult> {
  const { user } = await requireUser();
  const { entitlements } = await getEntitlements(user.id, user.role);
  if (!entitlements.customCategories) {
    return failure("ط¯ط³طھظ‡â€Œط¨ظ†ط¯غŒ ط³ظپط§ط±ط´غŒ ظ…ط®طµظˆطµ ط§ط´طھط±ط§ع© ط­ط±ظپظ‡â€Œط§غŒ ط§ط³طھ");
  }

  const parsed = categorySchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  try {
    await prisma.category.create({
      data: {
        userId: user.id,
        name: parsed.data.name,
        icon: parsed.data.icon ?? "MoreHorizontal",
        color: parsed.data.color ?? "#78839B",
        type: parsed.data.type,
      },
    });
  } catch {
    return failure("ط¯ط³طھظ‡â€Œط§غŒ ط¨ط§ ط§غŒظ† ظ†ط§ظ… ط§ط² ظ‚ط¨ظ„ ظˆط¬ظˆط¯ ط¯ط§ط±ط¯");
  }

  revalidateFinance();
  return { ok: true };
}

export async function deleteCategory(id: string): Promise<ActionResult> {
  const { user } = await requireUser();
  const result = await prisma.category.deleteMany({
    where: { id, userId: user.id },
  });
  if (result.count === 0) return failure("ط§غŒظ† ط¯ط³طھظ‡ ظ¾غŒط¯ط§ ظ†ط´ط¯");
  revalidateFinance();
  return { ok: true };
}

/* -------------------------------------------------------------------------- */
/* Investments                                                                 */
/* -------------------------------------------------------------------------- */

export async function createInvestment(input: unknown): Promise<ActionResult> {
  const { user } = await requireUser();
  const parsed = investmentSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  const data = parsed.data;
  const purchasedAt = parseDateInput(data.purchasedAt);
  if (!purchasedAt) return invalid({ purchasedAt: "طھط§ط±غŒط® ط®ط±غŒط¯ ظ…ط¹طھط¨ط± ظ†غŒط³طھ" });

  await prisma.investment.create({
    data: {
      userId: user.id,
      name: data.name,
      kind: data.kind,
      amountInvested: BigInt(data.amountInvested),
      currentValue: BigInt(data.currentValue),
      purchasedAt,
      note: data.note ?? null,
    },
  });

  revalidateFinance();
  return { ok: true };
}

export async function updateInvestment(
  id: string,
  input: unknown,
): Promise<ActionResult> {
  const { user } = await requireUser();
  const parsed = investmentSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  const data = parsed.data;
  const purchasedAt = parseDateInput(data.purchasedAt);
  if (!purchasedAt) return invalid({ purchasedAt: "طھط§ط±غŒط® ط®ط±غŒط¯ ظ…ط¹طھط¨ط± ظ†غŒط³طھ" });

  const result = await prisma.investment.updateMany({
    where: { id, userId: user.id },
    data: {
      name: data.name,
      kind: data.kind,
      amountInvested: BigInt(data.amountInvested),
      currentValue: BigInt(data.currentValue),
      purchasedAt,
      note: data.note ?? null,
    },
  });

  if (result.count === 0) return failure("ط§غŒظ† ط³ط±ظ…ط§غŒظ‡â€Œع¯ط°ط§ط±غŒ ظ¾غŒط¯ط§ ظ†ط´ط¯");
  revalidateFinance();
  return { ok: true };
}

export async function deleteInvestment(id: string): Promise<ActionResult> {
  const { user } = await requireUser();
  const result = await prisma.investment.deleteMany({
    where: { id, userId: user.id },
  });
  if (result.count === 0) return failure("ط§غŒظ† ط³ط±ظ…ط§غŒظ‡â€Œع¯ط°ط§ط±غŒ ظ¾غŒط¯ط§ ظ†ط´ط¯");
  revalidateFinance();
  return { ok: true };
}

/* -------------------------------------------------------------------------- */
/* Settings & profile                                                          */
/* -------------------------------------------------------------------------- */

export async function updatePreferences(input: unknown): Promise<ActionResult> {
  const { user } = await requireUser();
  const parsed = preferencesSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  await prisma.userSettings.upsert({
    where: { userId: user.id },
    create: { userId: user.id, ...parsed.data },
    update: parsed.data,
  });

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function updateThemePreference(input: unknown): Promise<ActionResult> {
  const { user } = await requireUser();
  const parsed = themePreferenceSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  const { entitlements } = await getEntitlements(user.id, user.role);
  // Curated palettes are Pro-exclusive; Free keeps Ocean Blue. Both plans can
  // switch Light/Dark, and a lapsed Pro's saved palette is preserved so it is
  // restored automatically when the subscription is renewed.
  if (entitlements.plan !== "PRO" && parsed.data.themeName !== "ocean") {
    return failure("طھظ…â€Œظ‡ط§غŒ ظˆغŒعکظ‡ ظپظ‚ط· ط¨ط±ط§غŒ ظ†ط³ط®ظ‡ ط­ط±ظپظ‡â€Œط§غŒ ظ‚ط§ط¨ظ„ ط§ط³طھظپط§ط¯ظ‡ ظ‡ط³طھظ†ط¯");
  }

  if (entitlements.plan === "PRO") {
    await prisma.userSettings.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        themeName: parsed.data.themeName,
        themeMode: parsed.data.themeMode,
      },
      update: {
        themeName: parsed.data.themeName,
        themeMode: parsed.data.themeMode,
      },
    });
  } else {
    // Do not overwrite a stored Pro palette while the plan is unavailable.
    await prisma.userSettings.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        themeName: "ocean",
        themeMode: parsed.data.themeMode,
      },
      update: { themeMode: parsed.data.themeMode },
    });
  }

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function updateProfile(input: unknown): Promise<ActionResult> {
  const { user } = await requireUser();
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  await prisma.user.update({
    where: { id: user.id },
    data: { name: parsed.data.name },
  });

  revalidatePath("/", "layout");
  return { ok: true };
}







