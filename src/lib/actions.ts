"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { parseDateInput, tehranCalendarDate } from "@/lib/format";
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
  // Keep the sidebar (primary wallet / balance) in sync after money changes.
  revalidatePath("/", "layout");
}

function invalid(fieldErrors: Record<string, string>): ActionResult {
  return { ok: false, error: "اطلاعات وارد شده معتبر نیست", fieldErrors };
}

function failure(message: string): ActionResult {
  return { ok: false, error: message };
}

function todayNoon(): Date {
  return tehranCalendarDate();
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
  if (!state) return "کیف پول انتخاب‌شده معتبر نیست";
  const canGoNegative = walletCanGoNegative({
    type: state.type,
    allowNegative: state.allowNegative,
  });
  if (canGoNegative) return null;
  if (state.balance + delta < 0n) {
    return `موجودی کیف پول «${state.name}» برای این عملیات کافی نیست. ثبت موجودی منفی برای این کیف پول غیرفعال است.`;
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
        "این نوع تراکنش باید از صفحه بدهی، کیف پول یا تطبیق موجودی ثبت شود",
    };
  }

  if (isThirdPartySource(input.paymentSource, input.kind)) {
    if (input.type !== "EXPENSE") {
      return { error: "خرید پرداخت‌شده توسط شخص دیگر فقط برای هزینه است" };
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
    return failure("ثبت تراکنش‌های پیشرفته مخصوص اشتراک حرفه‌ای است");
  }

  const meta = await validCategory(user.id, data.category);
  if (!meta) return failure("دسته‌بندی انتخاب‌شده معتبر نیست");
  if (meta.type !== data.type) {
    return failure("دسته‌بندی انتخاب‌شده با نوع تراکنش هم‌خوانی ندارد");
  }

  const date = parseDateInput(data.date);
  if (!date) return invalid({ date: "تاریخ معتبر نیست" });

  let walletId: string | null = null;
  if (data.walletId) {
    if (!entitlements.multipleWallets) {
      return failure("اتصال تراکنش به کیف پول مخصوص اشتراک حرفه‌ای است");
    }
    if (!(await ownsWallet(user.id, data.walletId))) {
      return failure("کیف پول انتخاب‌شده معتبر نیست");
    }
    walletId = data.walletId;
  }

  const paymentSource = data.paymentSource ?? "OWN_WALLET";
  if (paymentSource !== "OWN_WALLET" && !entitlements.thirdPartyPurchases) {
    return failure("ثبت خرید پرداخت‌شده توسط شخص دیگر مخصوص اشتراک حرفه‌ای است");
  }

  const ledger = ledgerKindFor({
    type: data.type,
    kind: data.kind,
    paymentSource,
  });
  if ("error" in ledger) return failure(ledger.error);

  const thirdParty = ledger.kind === "THIRD_PARTY_PURCHASE";
  if (thirdParty && !data.personName) {
    return invalid({ personName: "نام شخص یا سازمان پرداخت‌کننده را وارد کنید" });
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
              "خرید پرداخت‌شده توسط شخص دیگر؛ این بدهی به‌صورت خودکار ثبت شد.",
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
          affectsReports: !meta.excludeFromReports,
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
  if (!existing) return failure("این تراکنش پیدا نشد");

  if (SYSTEM_TRANSACTION_KINDS.has(existing.kind)) {
    return failure(
      "این تراکنش سیستمی است و باید از صفحه بدهی، کیف پول یا تطبیق موجودی مدیریت شود",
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
    return failure("ویرایش تراکنش‌های پیشرفته مخصوص اشتراک حرفه‌ای است");
  }

  const meta = await validCategory(user.id, data.category);
  if (!meta) return failure("دسته‌بندی انتخاب‌شده معتبر نیست");
  if (meta.type !== data.type) {
    return failure("دسته‌بندی انتخاب‌شده با نوع تراکنش هم‌خوانی ندارد");
  }

  const date = parseDateInput(data.date);
  if (!date) return invalid({ date: "تاریخ معتبر نیست" });

  const walletId = data.walletId ?? existing.walletId;
  if (walletId && !(await ownsWallet(user.id, walletId))) {
    return failure("کیف پول انتخاب‌شده معتبر نیست");
  }
  if (walletId && !entitlements.multipleWallets) {
    return failure("اتصال تراکنش به کیف پول مخصوص اشتراک حرفه‌ای است");
  }

  const paymentSource = data.paymentSource ?? existing.paymentSource;
  if (paymentSource !== "OWN_WALLET" && !entitlements.thirdPartyPurchases) {
    return failure("ثبت خرید پرداخت‌شده توسط شخص دیگر مخصوص اشتراک حرفه‌ای است");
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
          return "این تراکنش بدهی مرتبط دارد که بخشی از آن پرداخت شده است؛ ابتدا از صفحه بدهی‌ها استفاده کنید";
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
          return "مبلغ جدید از مبلغ پرداخت‌شده بابت بدهی کمتر است";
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
        return "نام شخص یا سازمان پرداخت‌کننده را وارد کنید";
      }
      const debt = await tx.debt.create({
        data: {
          userId: user.id,
          type: "PAYABLE",
          title: data.title,
          amount,
          personName,
          description:
            "خرید پرداخت‌شده توسط شخص دیگر؛ این بدهی به‌صورت خودکار ثبت شد.",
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
        affectsReports: !meta.excludeFromReports,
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
  if (!transaction) return failure("این تراکنش پیدا نشد");

  if (SYSTEM_TRANSACTION_KINDS.has(transaction.kind)) {
    return failure(
      "این تراکنش سیستمی است؛ برای برگشت آن از صفحه بدهی، کیف پول یا تطبیق موجودی استفاده کنید",
    );
  }

  if (transaction.linkedDebtId) {
    const debt = await prisma.debt.findFirst({
      where: { id: transaction.linkedDebtId, userId: user.id },
      select: { amount: true, paidAmount: true, status: true, cancelledAt: true },
    });
    if (debt && debt.status !== "CANCELLED" && debtDisplayOpen(debt)) {
      return failure(
        "این تراکنش به یک بدهی باز متصل است؛ ابتدا بدهی را تسویه یا لغو کنید",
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
      note: "حذف نرم؛ سابقه مالی حفظ می‌شود",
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
  if (!dueDate) return invalid({ dueDate: "تاریخ سررسید معتبر نیست" });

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
  if (!dueDate) return invalid({ dueDate: "تاریخ سررسید معتبر نیست" });

  const current = await prisma.payment.findFirst({
    where: { id, userId: user.id },
    select: { paidAt: true, paidAmount: true },
  });
  if (!current) return failure("این پرداخت پیدا نشد");
  if (current.paidAt) return failure("پرداخت تسویه‌شده قابل ویرایش نیست");
  if (BigInt(data.amount) < current.paidAmount) {
    return failure("مبلغ جدید از مبلغ پرداخت‌شده کمتر است");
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

  if (result.count === 0) return failure("این پرداخت پیدا نشد یا لغو شده است");
  revalidateFinance();
  return { ok: true };
}

export async function deletePayment(id: string): Promise<ActionResult> {
  const { user } = await requireUser();
  const payment = await prisma.payment.findFirst({
    where: { id, userId: user.id },
    select: { id: true },
  });
  if (!payment) return failure("این پرداخت پیدا نشد");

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
  if (!payment) return failure("این پرداخت پیدا نشد");
  if (payment.cancelledAt) return failure("این پرداخت لغو شده است");
  if (payment.paidAt) return failure("این پرداخت قبلاً تسویه شده است");

  const total = Number(payment.amount);
  const alreadyPaid = Number(payment.paidAmount);
  const remaining = total - alreadyPaid;
  if (remaining <= 0) return failure("این پرداخت تسویه شده است");

  let amount = remaining;
  let note: string | undefined;

  if (input !== undefined) {
    const parsed = paymentPaySchema.safeParse({ ...(input as object), id });
    if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
    amount = parsed.data.amount;
    note = parsed.data.note;
  }

  if (amount <= 0) return failure("مبلغ پرداخت باید بیشتر از صفر باشد");
  if (amount > remaining) return failure("مبلغ پرداخت از باقی‌مانده بیشتر است");
  if (amount < remaining && !entitlements.partialPayments) {
    return failure("پرداخت مرحله‌ای مخصوص اشتراک حرفه‌ای است");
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
        note: note ?? (amount === remaining ? "تسویه پرداخت" : "پرداخت مرحله‌ای"),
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
    return failure("این پرداخت هم‌زمان توسط درخواست دیگری تغییر کرد؛ دوباره تلاش کنید");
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
  if (!payment) return failure("این پرداخت پیدا نشد");
  if (Number(payment.paidAmount) === 0) return failure("این پرداخت تسویه نشده است");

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
  if (!payment) return failure("این پرداخت پیدا نشد");
  if (payment.cancelledAt) return failure("این پرداخت قبلاً لغو شده است");
  if (payment.paidAt) return failure("پرداخت تسویه‌شده را نمی‌توان لغو کرد");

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
        `در نسخه رایگان حداکثر ${entitlements.goals} هدف فعال می‌توانی بسازی`,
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

  if (result.count === 0) return failure("این هدف پیدا نشد");
  revalidateFinance();
  return { ok: true };
}

export async function deleteGoal(id: string): Promise<ActionResult> {
  const { user } = await requireUser();
  const result = await prisma.goal.deleteMany({ where: { id, userId: user.id } });
  if (result.count === 0) return failure("این هدف پیدا نشد");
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
  if (!goal) return failure("این هدف پیدا نشد");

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
  if (!goal) return failure("این هدف پیدا نشد");
  if (goal.status === "ARCHIVED") return failure("این هدف بایگانی شده است");

  const direction = parsed.data.direction ?? "DEPOSIT";
  const amount = parsed.data.amount;
  const saved = Number(goal.savedAmount);

  if (direction === "DEPOSIT") {
    const wallet = await getWalletSnapshot(user.id);
    if (amount > wallet.available) {
      return failure("موجودی آزاد کافی برای این پس‌انداز وجود ندارد");
    }
  } else if (amount > saved) {
    return failure("مبلغ برداشت از پس‌انداز هدف بیشتر است");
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
    return failure("دسته‌بندی بودجه باید یک دسته هزینه معتبر باشد");
  }

  if (entitlements.budgets !== null) {
    const count = await activeBudgetCount(user.id);
    if (count >= entitlements.budgets) {
      return failure(
        `در نسخه رایگان حداکثر ${entitlements.budgets} بودجه فعال می‌توانی داشته باشی`,
      );
    }
  }

  if (data.isRecurring && !entitlements.recurringBudgets) {
    return failure("بودجه تکرارشونده مخصوص اشتراک حرفه‌ای است");
  }
  if (data.rollover && !entitlements.rollover) {
    return failure("انتقال باقی‌مانده بودجه مخصوص اشتراک حرفه‌ای است");
  }

  const type = data.periodType ?? "MONTHLY";
  const period = periodBounds(type, new Date());
  const allocated = data.allocatedAmount ?? 0;

  const existing = await prisma.budget.findFirst({
    where: { userId: user.id, category: data.category, month: period.key },
    select: { id: true },
  });
  if (existing) {
    return failure("برای این دسته در دوره جاری بودجه ثبت شده است؛ آن را ویرایش کنید");
  }

  if (allocated > 0) {
    const wallet = await getWalletSnapshot(user.id);
    if (allocated > wallet.available) {
      return failure(
        `موجودی آزاد کافی نیست؛ حداکثر ${wallet.available.toLocaleString("en-US")} تومان قابل تخصیص است`,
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
  if (!budget) return failure("این بودجه پیدا نشد");
  if (budget.archivedAt) return failure("این بودجه بایگانی شده است");

  const data = parsed.data;
  const category = await validCategory(user.id, data.category);
  if (!category || category.type !== "EXPENSE") {
    return failure("دسته‌بندی بودجه باید یک دسته هزینه معتبر باشد");
  }

  if (data.isRecurring && !entitlements.recurringBudgets) {
    return failure("بودجه تکرارشونده مخصوص اشتراک حرفه‌ای است");
  }
  if (data.rollover && !entitlements.rollover) {
    return failure("انتقال باقی‌مانده بودجه مخصوص اشتراک حرفه‌ای است");
  }

  const allocated = data.allocatedAmount ?? 0;
  const previousAllocated = Number(budget.allocatedAmount);
  const delta = allocated - previousAllocated;

  if (delta > 0) {
    const wallet = await getWalletSnapshot(user.id);
    if (delta > wallet.available) {
      return failure("موجودی آزاد کافی برای افزایش تخصیص نیست");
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
    return failure("برای این دسته در دوره جاری بودجه ثبت شده است");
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
    return failure("انتقال بین بودجه‌ها مخصوص اشتراک حرفه‌ای است");
  }

  const parsed = budgetTransferSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  const { fromBudgetId, toBudgetId, amount, note } = parsed.data;
  if (fromBudgetId === toBudgetId) {
    return failure("بودجه مبدأ و مقصد باید متفاوت باشند");
  }

  const [from, to] = await Promise.all([
    prisma.budget.findFirst({ where: { id: fromBudgetId, userId: user.id } }),
    prisma.budget.findFirst({ where: { id: toBudgetId, userId: user.id } }),
  ]);
  if (!from || !to) return failure("بودجه انتخاب‌شده پیدا نشد");
  if (from.archivedAt || to.archivedAt) return failure("بودجه بایگانی‌شده قابل انتقال نیست");

  const data = await loadEnvelopeData(user.id);
  const fromRow = data.rows.find((row) => row.id === from.id);
  if (!fromRow) return failure("بودجه مبدأ در دوره جاری فعال نیست");
  if (amount > Math.max(0, fromRow.remaining)) {
    return failure("مبلغ انتقال از باقی‌مانده بودجه مبدأ بیشتر است");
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
  if (!budget) return failure("این بودجه پیدا نشد");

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
  if (result.count === 0) return failure("این بودجه پیدا نشد");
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
    return failure("دسته‌بندی سفارشی مخصوص اشتراک حرفه‌ای است");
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
    return failure("دسته‌ای با این نام از قبل وجود دارد");
  }

  revalidateFinance();
  return { ok: true };
}

export async function deleteCategory(id: string): Promise<ActionResult> {
  const { user } = await requireUser();
  const result = await prisma.category.deleteMany({
    where: { id, userId: user.id },
  });
  if (result.count === 0) return failure("این دسته پیدا نشد");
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
  if (!purchasedAt) return invalid({ purchasedAt: "تاریخ خرید معتبر نیست" });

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
  if (!purchasedAt) return invalid({ purchasedAt: "تاریخ خرید معتبر نیست" });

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

  if (result.count === 0) return failure("این سرمایه‌گذاری پیدا نشد");
  revalidateFinance();
  return { ok: true };
}

export async function deleteInvestment(id: string): Promise<ActionResult> {
  const { user } = await requireUser();
  const result = await prisma.investment.deleteMany({
    where: { id, userId: user.id },
  });
  if (result.count === 0) return failure("این سرمایه‌گذاری پیدا نشد");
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

  const mode = parsed.data.dashboardBalanceMode;
  if (mode !== "TOTAL" && mode !== "PRIMARY") {
    const wallet = await prisma.wallet.findFirst({
      where: { id: mode, userId: user.id, deletedAt: null, archivedAt: null },
      select: { id: true },
    });
    if (!wallet) return failure("کیف پول انتخاب‌شده معتبر نیست");
  }

  await prisma.userSettings.upsert({
    where: { userId: user.id },
    create: { userId: user.id, ...parsed.data },
    update: parsed.data,
  });

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function setDashboardBalanceMode(mode: string): Promise<ActionResult> {
  const { user } = await requireUser();
  if (typeof mode !== "string" || !mode.trim() || mode.length > 64) {
    return failure("حالت نمایش موجودی معتبر نیست");
  }
  if (mode !== "PRIMARY" && mode !== "TOTAL") {
    const wallet = await prisma.wallet.findFirst({
      where: { id: mode, userId: user.id, deletedAt: null, archivedAt: null },
      select: { id: true },
    });
    if (!wallet) return failure("کیف پول انتخاب‌شده معتبر نیست");
  }

  await prisma.userSettings.upsert({
    where: { userId: user.id },
    create: { userId: user.id, dashboardBalanceMode: mode },
    update: { dashboardBalanceMode: mode },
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
    return failure("تم‌های ویژه فقط برای نسخه حرفه‌ای قابل استفاده هستند");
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







