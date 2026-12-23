"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { parseDateInput, todayInput } from "@/lib/format";
import { getEntitlements, type Entitlements } from "@/lib/plans";
import { logFinancialActivity } from "@/lib/activity";
import {
  clampAdjustmentAmount,
  debtRemaining,
  isLargeDifference,
  reconciliationDifference,
  remainingAdjustment,
  statusAfterPayment,
  toSafeNumber,
  walletCanGoNegative,
} from "@/lib/ledger";
import {
  ADJUSTMENT_REASON_LABELS,
  debtPaymentSchema,
  debtSchema,
  fieldErrorsOf,
  parseAmountInput,
  reconciliationAdjustSchema,
  reconciliationDraftDeleteSchema,
  reconciliationDraftUpdateSchema,
  reconciliationReverseSchema,
  reconciliationSchema,
  transactionVerifySchema,
  walletGroupSchema,
  walletGroupUpdateSchema,
  walletReorderSchema,
  walletSchema,
  walletTransferSchema,
  walletTransferUpdateSchema,
  type ActionResult,
} from "@/lib/validations";
import { bankAccountProfileSchema, bankCardSchema, bankCardUpdateSchema } from "@/lib/validations";
export type { ActionResult };
import { getWalletOverview } from "@/lib/pro-data";
import type { Prisma } from "@/generated/prisma/client";

const PRO_PATHS = [
  "/dashboard",
  "/transactions",
  "/debts",
  "/wallets",
  "/reconciliation",
  "/documents",
  "/net-worth",
  "/reports",
  "/reports/pro",
  "/activity",
] as const;

function revalidatePro() {
  for (const path of PRO_PATHS) revalidatePath(path);
  revalidatePath("/wallets", "layout");
  // The app layout renders the primary wallet in the sidebar; refresh it when
  // the default wallet or any balance changes.
  revalidatePath("/", "layout");
}

function failure(message: string): ActionResult {
  return { ok: false, error: message };
}

function invalid(fieldErrors: Record<string, string>): ActionResult {
  return { ok: false, error: "اطلاعات وارد شده معتبر نیست", fieldErrors };
}

type ProFlag = keyof Pick<
  Entitlements,
  | "debts"
  | "receivables"
  | "multipleWallets"
  | "walletGroups"
  | "reconciliation"
  | "thirdPartyPurchases"
  | "auditHistory"
>;

type ProContextResult =
  | { ok: true; user: Awaited<ReturnType<typeof requireUser>>["user"]; entitlements: Entitlements }
  | { ok: false; error: ActionResult };

async function proContext(
  flag: ProFlag,
  message: string,
): Promise<ProContextResult> {
  const { user } = await requireUser();
  const { entitlements } = await getEntitlements(user.id, user.role);
  if (!entitlements[flag]) return { ok: false, error: failure(message) };
  return { ok: true, user, entitlements };
}

function dateNoon(value: string): Date | null {
  const parsed = parseDateInput(value);
  if (!parsed) return null;
  return new Date(
    Date.UTC(
      parsed.getUTCFullYear(),
      parsed.getUTCMonth(),
      parsed.getUTCDate(),
      12,
      0,
      0,
      0,
    ),
  );
}

function todayNoon(): Date {
  const parsed = parseDateInput(todayInput()) ?? new Date();
  return new Date(
    Date.UTC(
      parsed.getUTCFullYear(),
      parsed.getUTCMonth(),
      parsed.getUTCDate(),
      12,
      0,
      0,
      0,
    ),
  );
}

async function ownedWallet(userId: string, walletId: string) {
  return prisma.wallet.findFirst({
    where: { id: walletId, userId, deletedAt: null },
    select: {
      id: true,
      name: true,
      type: true,
      allowNegative: true,
      archivedAt: true,
      initialBalance: true,
      isPrimary: true,
    },
  });
}

async function ensurePrimaryWallet(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<void> {
  const current = await tx.wallet.findFirst({
    where: { userId, deletedAt: null, archivedAt: null, isPrimary: true },
    select: { id: true },
  });
  if (current) return;
  const next = await tx.wallet.findFirst({
    where: { userId, deletedAt: null, archivedAt: null },
    orderBy: [{ createdAt: "asc" }],
    select: { id: true },
  });
  if (next) {
    await tx.wallet.update({ where: { id: next.id }, data: { isPrimary: true } });
  }
}

/** Recompute a wallet balance inside the same DB transaction as a movement. */
async function walletFundsIn(
  tx: Prisma.TransactionClient,
  userId: string,
  walletId: string,
): Promise<{
  balance: bigint;
  allowNegative: boolean;
  type: string;
  archivedAt: Date | null;
} | null> {
  const wallet = await tx.wallet.findFirst({
    where: { id: walletId, userId, deletedAt: null },
    select: { initialBalance: true, allowNegative: true, type: true, archivedAt: true },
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
    allowNegative: wallet.allowNegative,
    type: wallet.type,
    archivedAt: wallet.archivedAt,
  };
}

function insufficientFundsMessage(walletName: string): string {
  return `موجودی کیف پول «${walletName}» برای این عملیات کافی نیست. ثبت موجودی منفی برای این کیف پول غیرفعال است.`;
}

async function validGroupId(userId: string, groupId?: string | null) {
  if (!groupId) return null;
  const group = await prisma.walletGroup.findFirst({
    where: { id: groupId, userId },
    select: { id: true },
  });
  return group ? groupId : null;
}

/* -------------------------------------------------------------------------- */
/* Wallets                                                                     */
/* -------------------------------------------------------------------------- */

export async function createWallet(input: unknown): Promise<ActionResult> {
  const context = await proContext(
    "multipleWallets",
    "ساخت کیف پول مخصوص اشتراک حرفه‌ای است",
  );
  if (!context.ok) return context.error;

  const parsed = walletSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
  const data = parsed.data;

  const duplicate = await prisma.wallet.findFirst({
    where: { userId: context.user.id, name: data.name, deletedAt: null },
    select: { id: true },
  });
  if (duplicate) return invalid({ name: "کیف پولی با این نام وجود دارد" });

  const walletCount = await prisma.wallet.count({
    where: { userId: context.user.id, deletedAt: null },
  });
  if (
    context.entitlements.wallets !== null &&
    walletCount >= context.entitlements.wallets
  ) {
    return failure(
      `سقف اشتراک فعلی شما ${context.entitlements.wallets} کیف پول است. برای ساخت کیف پول بیشتر به اشتراک حرفه‌ای ارتقا دهید.`,
    );
  }

  const groupId = await validGroupId(context.user.id, data.groupId);
  if (data.groupId && !groupId) return failure("گروه انتخاب‌شده معتبر نیست");

  const maxSort = await prisma.wallet.aggregate({
    where: { userId: context.user.id, deletedAt: null },
    _max: { sortOrder: true },
  });
  const sortOrder = data.sortOrder ?? (maxSort._max.sortOrder ?? -1) + 1;
  // Legacy cash (transactions without a wallet) stays the default balance:
  // creating the first bank wallet must not silently replace it.
  const legacyCashCount =
    walletCount === 0
      ? await prisma.transaction.count({
          where: {
            userId: context.user.id,
            walletId: null,
            affectsCash: true,
            deletedAt: null,
          },
        })
      : 0;
  const shouldBePrimary =
    data.isPrimary === true || (walletCount === 0 && legacyCashCount === 0);
  const creditLimit =
    data.type === "CREDIT_CARD" && data.creditLimit > 0
      ? BigInt(data.creditLimit)
      : null;

  const wallet = await prisma.$transaction(async (tx) => {
    if (shouldBePrimary) {
      await tx.wallet.updateMany({
        where: { userId: context.user.id, isPrimary: true },
        data: { isPrimary: false },
      });
    }

    const created = await tx.wallet.create({
      data: {
        userId: context.user.id,
        name: data.name,
        type: data.type,
        customType: data.type === "CUSTOM" ? data.customType ?? "سفارشی" : null,
        icon: data.icon ?? null,
        color: data.color ?? null,
        currency: data.currency ?? "TOMAN",
        initialBalance: BigInt(data.initialBalance),
        description: data.description ?? null,
        accountNumber: data.accountNumber ?? null,
        groupId,
        isPrimary: shouldBePrimary,
        isHidden: data.isHidden ?? false,
        allowNegative: data.allowNegative ?? false,
        creditLimit,
        sortOrder,
      },
    });

    // The opening balance is an explicit initialization entry. Wallet.balance
    // still counts `initialBalance` exactly once, so it is never doubled.
    await tx.walletOpeningBalance.create({
      data: {
        userId: context.user.id,
        walletId: created.id,
        amount: created.initialBalance,
        date: created.createdAt,
        note: "موجودی افتتاحیه هنگام ساخت کیف پول",
      },
    });

    await logFinancialActivity(tx, {
      userId: context.user.id,
      actorId: context.user.id,
      actorEmail: context.user.email,
      action: "wallet.created",
      targetType: "wallet",
      targetId: created.id,
      after: {
        name: created.name,
        type: created.type,
        customType: created.customType,
        initialBalance: created.initialBalance,
        groupId: created.groupId,
        isPrimary: created.isPrimary,
      },
    });

    return created;
  });

  revalidatePro();
  return { ok: true, data: { id: wallet.id } };
}

export async function updateWallet(
  id: string,
  input: unknown,
): Promise<ActionResult> {
  const context = await proContext(
    "multipleWallets",
    "مدیریت کیف پول مخصوص اشتراک حرفه‌ای است",
  );
  if (!context.ok) return context.error;

  const parsed = walletSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
  const data = parsed.data;

  const existing = await prisma.wallet.findFirst({
    where: { id, userId: context.user.id, deletedAt: null },
  });
  if (!existing) return failure("این کیف پول پیدا نشد");
  if (existing.archivedAt) {
    return failure("کیف پول بایگانی‌شده قابل ویرایش نیست؛ ابتدا آن را بازگردانید");
  }

  const duplicate = await prisma.wallet.findFirst({
    where: {
      userId: context.user.id,
      name: data.name,
      id: { not: id },
      deletedAt: null,
    },
    select: { id: true },
  });
  if (duplicate) return invalid({ name: "کیف پولی با این نام وجود دارد" });

  const groupId = await validGroupId(context.user.id, data.groupId);
  if (data.groupId && !groupId) return failure("گروه انتخاب‌شده معتبر نیست");

  const creditLimit =
    data.type === "CREDIT_CARD" && data.creditLimit > 0
      ? BigInt(data.creditLimit)
      : null;

  await prisma.$transaction(async (tx) => {
    if (data.isPrimary === true) {
      await tx.wallet.updateMany({
        where: { userId: context.user.id, isPrimary: true, id: { not: id } },
        data: { isPrimary: false },
      });
    }

    await tx.wallet.update({
      where: { id },
      data: {
        name: data.name,
        type: data.type,
        customType: data.type === "CUSTOM" ? data.customType ?? "سفارشی" : null,
        icon: data.icon ?? null,
        color: data.color ?? null,
        currency: data.currency ?? existing.currency,
        // Opening balance is immutable after creation so historical wallet
        // balances cannot be rewritten through the edit form.
        initialBalance: existing.initialBalance,
        description: data.description ?? null,
        accountNumber: data.accountNumber ?? null,
        groupId,
        isPrimary: data.isPrimary ?? existing.isPrimary,
        isHidden: data.isHidden ?? existing.isHidden,
        allowNegative: data.allowNegative ?? existing.allowNegative,
        creditLimit,
        sortOrder: data.sortOrder ?? existing.sortOrder,
      },
    });

    await logFinancialActivity(tx, {
      userId: context.user.id,
      actorId: context.user.id,
      actorEmail: context.user.email,
      action: "wallet.updated",
      targetType: "wallet",
      targetId: id,
      before: {
        name: existing.name,
        type: existing.type,
        customType: existing.customType,
        icon: existing.icon,
        color: existing.color,
        initialBalance: existing.initialBalance,
        description: existing.description,
        accountNumber: existing.accountNumber,
        groupId: existing.groupId,
        isHidden: existing.isHidden,
        allowNegative: existing.allowNegative,
        creditLimit: existing.creditLimit,
      },
      after: {
        name: data.name,
        type: data.type,
        customType: data.customType ?? null,
        icon: data.icon ?? null,
        color: data.color ?? null,
        initialBalance: existing.initialBalance,
        description: data.description ?? null,
        accountNumber: data.accountNumber ?? null,
        groupId,
        isHidden: data.isHidden ?? existing.isHidden,
        allowNegative: data.allowNegative ?? existing.allowNegative,
        creditLimit,
      },
    });
  });

  revalidatePro();
  return { ok: true };
}

export async function archiveWallet(id: string): Promise<ActionResult> {
  const context = await proContext(
    "multipleWallets",
    "مدیریت کیف پول مخصوص اشتراک حرفه‌ای است",
  );
  if (!context.ok) return context.error;

  const existing = await prisma.wallet.findFirst({
    where: { id, userId: context.user.id, deletedAt: null },
    select: { id: true, name: true, archivedAt: true, isPrimary: true },
  });
  if (!existing) return failure("این کیف پول پیدا نشد");
  if (existing.archivedAt) return failure("این کیف پول قبلاً بایگانی شده است");

  await prisma.$transaction(async (tx) => {
    await tx.wallet.update({
      where: { id },
      data: { archivedAt: new Date(), isPrimary: false },
    });

    await logFinancialActivity(tx, {
      userId: context.user.id,
      actorId: context.user.id,
      actorEmail: context.user.email,
      action: "wallet.archived",
      targetType: "wallet",
      targetId: id,
      before: { archivedAt: null, isPrimary: existing.isPrimary },
      after: { archivedAt: new Date().toISOString(), isPrimary: false },
      note: "کیف پول بایگانی شد؛ موجودی و سابقه حذف نمی‌شود",
    });

    await ensurePrimaryWallet(tx, context.user.id);
  });

  revalidatePro();
  return { ok: true };
}

export async function restoreWallet(id: string): Promise<ActionResult> {
  const context = await proContext(
    "multipleWallets",
    "مدیریت کیف پول مخصوص اشتراک حرفه‌ای است",
  );
  if (!context.ok) return context.error;

  const existing = await prisma.wallet.findFirst({
    where: { id, userId: context.user.id, deletedAt: null },
    select: { id: true, name: true, archivedAt: true },
  });
  if (!existing) return failure("این کیف پول پیدا نشد");
  if (!existing.archivedAt) return failure("این کیف پول بایگانی نشده است");

  await prisma.$transaction(async (tx) => {
    await tx.wallet.update({
      where: { id },
      data: { archivedAt: null },
    });

    await logFinancialActivity(tx, {
      userId: context.user.id,
      actorId: context.user.id,
      actorEmail: context.user.email,
      action: "wallet.restored",
      targetType: "wallet",
      targetId: id,
      before: { archivedAt: existing.archivedAt?.toISOString() ?? null },
      after: { archivedAt: null },
    });

    await ensurePrimaryWallet(tx, context.user.id);
  });

  revalidatePro();
  return { ok: true };
}

export async function deleteWallet(id: string): Promise<ActionResult> {
  const context = await proContext(
    "multipleWallets",
    "مدیریت کیف پول مخصوص اشتراک حرفه‌ای است",
  );
  if (!context.ok) return context.error;

  const wallet = await prisma.wallet.findFirst({
    where: { id, userId: context.user.id, deletedAt: null },
  });
  if (!wallet) return failure("این کیف پول پیدا نشد");

  const [transactions, transfers, debts, payments, reconciliations] =
    await Promise.all([
      prisma.transaction.count({ where: { userId: context.user.id, walletId: id } }),
      prisma.walletTransfer.count({
        where: {
          userId: context.user.id,
          OR: [{ fromWalletId: id }, { toWalletId: id }],
        },
      }),
      prisma.debt.count({ where: { userId: context.user.id, walletId: id } }),
      prisma.debtPayment.count({ where: { userId: context.user.id, walletId: id } }),
      prisma.walletReconciliation.count({
        where: { userId: context.user.id, walletId: id },
      }),
    ]);

  if (transactions + transfers + debts + payments + reconciliations > 0) {
    return failure(
      "این کیف پول سابقه مالی دارد و قابل حذف نیست؛ برای حفظ تاریخچه آن را بایگانی کنید",
    );
  }

  await prisma.$transaction(async (tx) => {
    await tx.walletOpeningBalance.deleteMany({
      where: { userId: context.user.id, walletId: id },
    });

    await tx.wallet.update({
      where: { id },
      data: {
        deletedAt: new Date(),
        isPrimary: false,
        isHidden: true,
        // Free the unique wallet name for future wallets without deleting audit.
        name: `${wallet.name.slice(0, 40)} (حذف ${Date.now()})`,
      },
    });

    await logFinancialActivity(tx, {
      userId: context.user.id,
      actorId: context.user.id,
      actorEmail: context.user.email,
      action: "wallet.deleted",
      targetType: "wallet",
      targetId: id,
      before: { name: wallet.name, type: wallet.type },
      after: { deletedAt: new Date().toISOString() },
      note: "کیف پول بدون سابقه مالی به‌صورت نرم حذف شد",
    });

    await ensurePrimaryWallet(tx, context.user.id);
  });

  revalidatePro();
  return { ok: true };
}

/**
 * Turns the legacy balance (cash transactions with no wallet) into a real
 * "صندوق" wallet, moves those transactions into it, and makes it primary so
 * the existing balance stays the default in the sidebar.
 */
export async function adoptUnassignedCash(): Promise<ActionResult> {
  const context = await proContext(
    "multipleWallets",
    "مدیریت کیف پول مخصوص اشتراک حرفه‌ای است",
  );
  if (!context.ok) return context.error;

  const legacy = await prisma.transaction.findMany({
    where: {
      userId: context.user.id,
      walletId: null,
      affectsCash: true,
      deletedAt: null,
    },
    select: { amount: true, type: true },
  });
  if (legacy.length === 0) {
    return failure("موجودی بدون کیف پولی برای انتقال وجود ندارد");
  }

  let net = 0n;
  for (const transaction of legacy) {
    net +=
      transaction.type === "INCOME" ? transaction.amount : -transaction.amount;
  }

  try {
    await prisma.$transaction(async (tx) => {
      const existingNames = await tx.wallet.findMany({
        where: { userId: context.user.id },
        select: { name: true },
      });
      const taken = new Set(existingNames.map((row) => row.name));
      let name = "صندوق";
      let suffix = 2;
      while (taken.has(name)) {
        name = `صندوق ${suffix}`;
        suffix += 1;
      }

      const sortRow = await tx.wallet.aggregate({
        where: { userId: context.user.id, deletedAt: null },
        _min: { sortOrder: true },
      });
      const sortOrder = (sortRow._min.sortOrder ?? 0) - 1;

      await tx.wallet.updateMany({
        where: { userId: context.user.id, isPrimary: true },
        data: { isPrimary: false },
      });

      const wallet = await tx.wallet.create({
        data: {
          userId: context.user.id,
          name,
          type: "CASH",
          icon: "Wallet",
          color: "#10B981",
          initialBalance: 0n,
          isPrimary: true,
          allowNegative: net < 0n,
          sortOrder,
        },
      });

      await tx.walletOpeningBalance.create({
        data: {
          userId: context.user.id,
          walletId: wallet.id,
          amount: 0n,
          date: wallet.createdAt,
          note: "موجودی فعلی به کیف پول صندوق منتقل شد",
        },
      });

      await tx.transaction.updateMany({
        where: {
          userId: context.user.id,
          walletId: null,
          affectsCash: true,
          deletedAt: null,
        },
        data: { walletId: wallet.id },
      });

      await logFinancialActivity(tx, {
        userId: context.user.id,
        actorId: context.user.id,
        actorEmail: context.user.email,
        action: "wallet.created",
        targetType: "wallet",
        targetId: wallet.id,
        after: {
          name: wallet.name,
          type: wallet.type,
          isPrimary: true,
          movedTransactions: legacy.length,
          balance: net,
        },
        note: "موجودی بدون کیف پول به کیف پول صندوق منتقل و به‌عنوان حساب اصلی انتخاب شد",
      });
    });
  } catch (error) {
    console.error("adoptUnassignedCash failed", error);
    return failure("ساخت صندوق و انتقال موجودی انجام نشد؛ دوباره تلاش کن");
  }

  revalidatePro();
  return { ok: true };
}

export async function setPrimaryWallet(id: string): Promise<ActionResult> {
  const context = await proContext(
    "multipleWallets",
    "مدیریت کیف پول مخصوص اشتراک حرفه‌ای است",
  );
  if (!context.ok) return context.error;

  const wallet = await ownedWallet(context.user.id, id);
  if (!wallet || wallet.archivedAt) return failure("این کیف پول معتبر نیست");
  if (wallet.isPrimary) return { ok: true };

  await prisma.$transaction(async (tx) => {
    await tx.wallet.updateMany({
      where: { userId: context.user.id, isPrimary: true },
      data: { isPrimary: false },
    });
    await tx.wallet.update({ where: { id }, data: { isPrimary: true } });

    await logFinancialActivity(tx, {
      userId: context.user.id,
      actorId: context.user.id,
      actorEmail: context.user.email,
      action: "wallet.primary.changed",
      targetType: "wallet",
      targetId: id,
      after: { isPrimary: true, name: wallet.name },
    });
  });

  revalidatePro();
  return { ok: true };
}

export async function setWalletVisibility(
  id: string,
  hidden: boolean,
): Promise<ActionResult> {
  const context = await proContext(
    "multipleWallets",
    "مدیریت کیف پول مخصوص اشتراک حرفه‌ای است",
  );
  if (!context.ok) return context.error;

  const wallet = await ownedWallet(context.user.id, id);
  if (!wallet) return failure("این کیف پول پیدا نشد");

  await prisma.$transaction(async (tx) => {
    await tx.wallet.update({ where: { id }, data: { isHidden: hidden } });
    await logFinancialActivity(tx, {
      userId: context.user.id,
      actorId: context.user.id,
      actorEmail: context.user.email,
      action: "wallet.visibility.changed",
      targetType: "wallet",
      targetId: id,
      before: { isHidden: !hidden },
      after: { isHidden: hidden },
    });
  });

  revalidatePro();
  return { ok: true };
}

export async function reorderWallets(input: unknown): Promise<ActionResult> {
  const context = await proContext(
    "multipleWallets",
    "مرتب‌سازی کیف پول‌ها مخصوص اشتراک حرفه‌ای است",
  );
  if (!context.ok) return context.error;

  const parsed = walletReorderSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
  const ids = parsed.data.ids;

  const owned = await prisma.wallet.findMany({
    where: { userId: context.user.id, deletedAt: null, id: { in: ids } },
    select: { id: true },
  });
  if (owned.length !== ids.length) return failure("برخی کیف پول‌ها معتبر نیستند");

  await prisma.$transaction(async (tx) => {
    for (let index = 0; index < ids.length; index += 1) {
      await tx.wallet.update({
        where: { id: ids[index]! },
        data: { sortOrder: index },
      });
    }
    await logFinancialActivity(tx, {
      userId: context.user.id,
      actorId: context.user.id,
      actorEmail: context.user.email,
      action: "wallet.reordered",
      targetType: "wallet",
      targetId: ids[0]!,
      after: { ids },
    });
  });

  revalidatePro();
  return { ok: true };
}

/* -------------------------------------------------------------------------- */
/* Wallet groups                                                               */
/* -------------------------------------------------------------------------- */

export async function createWalletGroup(input: unknown): Promise<ActionResult> {
  const context = await proContext(
    "walletGroups",
    "گروه‌بندی کیف پول مخصوص اشتراک حرفه‌ای است",
  );
  if (!context.ok) return context.error;

  const parsed = walletGroupSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
  const data = parsed.data;

  const duplicate = await prisma.walletGroup.findFirst({
    where: { userId: context.user.id, name: data.name },
    select: { id: true },
  });
  if (duplicate) return invalid({ name: "گروهی با این نام وجود دارد" });

  const maxSort = await prisma.walletGroup.aggregate({
    where: { userId: context.user.id },
    _max: { sortOrder: true },
  });

  const group = await prisma.$transaction(async (tx) => {
    const created = await tx.walletGroup.create({
      data: {
        userId: context.user.id,
        name: data.name,
        icon: data.icon ?? null,
        color: data.color ?? null,
        sortOrder: data.sortOrder ?? (maxSort._max.sortOrder ?? -1) + 1,
      },
    });
    await logFinancialActivity(tx, {
      userId: context.user.id,
      actorId: context.user.id,
      actorEmail: context.user.email,
      action: "wallet.group.created",
      targetType: "wallet_group",
      targetId: created.id,
      after: { name: created.name },
    });
    return created;
  });

  revalidatePro();
  return { ok: true, data: { id: group.id } };
}

export async function updateWalletGroup(input: unknown): Promise<ActionResult> {
  const context = await proContext(
    "walletGroups",
    "گروه‌بندی کیف پول مخصوص اشتراک حرفه‌ای است",
  );
  if (!context.ok) return context.error;

  const parsed = walletGroupUpdateSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
  const data = parsed.data;

  const existing = await prisma.walletGroup.findFirst({
    where: { id: data.id, userId: context.user.id },
  });
  if (!existing) return failure("این گروه پیدا نشد");

  const duplicate = await prisma.walletGroup.findFirst({
    where: {
      userId: context.user.id,
      name: data.name,
      id: { not: data.id },
    },
    select: { id: true },
  });
  if (duplicate) return invalid({ name: "گروهی با این نام وجود دارد" });

  await prisma.$transaction(async (tx) => {
    await tx.walletGroup.update({
      where: { id: data.id },
      data: {
        name: data.name,
        icon: data.icon ?? null,
        color: data.color ?? null,
        sortOrder: data.sortOrder ?? existing.sortOrder,
      },
    });
    await logFinancialActivity(tx, {
      userId: context.user.id,
      actorId: context.user.id,
      actorEmail: context.user.email,
      action: "wallet.group.updated",
      targetType: "wallet_group",
      targetId: data.id,
      before: { name: existing.name, icon: existing.icon, color: existing.color },
      after: { name: data.name, icon: data.icon ?? null, color: data.color ?? null },
    });
  });

  revalidatePro();
  return { ok: true };
}

export async function deleteWalletGroup(id: string): Promise<ActionResult> {
  const context = await proContext(
    "walletGroups",
    "گروه‌بندی کیف پول مخصوص اشتراک حرفه‌ای است",
  );
  if (!context.ok) return context.error;

  const group = await prisma.walletGroup.findFirst({
    where: { id, userId: context.user.id },
    select: { id: true, name: true },
  });
  if (!group) return failure("این گروه پیدا نشد");

  await prisma.$transaction(async (tx) => {
    // Wallets are never deleted with their group; they simply become ungrouped.
    await tx.wallet.updateMany({
      where: { userId: context.user.id, groupId: id },
      data: { groupId: null },
    });
    await tx.walletGroup.delete({ where: { id } });

    await logFinancialActivity(tx, {
      userId: context.user.id,
      actorId: context.user.id,
      actorEmail: context.user.email,
      action: "wallet.group.deleted",
      targetType: "wallet_group",
      targetId: id,
      before: { name: group.name },
      note: "گروه حذف شد؛ کیف پول‌ها فقط بدون گروه شدند و حذف نشدند",
    });
  });

  revalidatePro();
  return { ok: true };
}

export async function createWalletTransfer(input: unknown): Promise<ActionResult> {
  const context = await proContext(
    "multipleWallets",
    "انتقال بین کیف پول‌ها مخصوص اشتراک حرفه‌ای است",
  );
  if (!context.ok) return context.error;

  const parsed = walletTransferSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
  const data = parsed.data;

  if (data.fromWalletId === data.toWalletId) {
    return failure("کیف پول مبدأ و مقصد باید متفاوت باشند");
  }

  const date = dateNoon(data.date);
  if (!date) return invalid({ date: "تاریخ معتبر نیست" });

  const amount = BigInt(data.amount);

  let transfer: { id: string };
  try {
    transfer = await prisma.$transaction(async (tx) => {
      const [from, to] = await Promise.all([
        tx.wallet.findFirst({
          where: { id: data.fromWalletId, userId: context.user.id, deletedAt: null },
          select: { id: true, name: true, type: true, allowNegative: true, archivedAt: true },
        }),
        tx.wallet.findFirst({
          where: { id: data.toWalletId, userId: context.user.id, deletedAt: null },
          select: { id: true, name: true, type: true, allowNegative: true, archivedAt: true },
        }),
      ]);
      if (!from || from.archivedAt) throw new Error("WALLET_FROM_INVALID");
      if (!to || to.archivedAt) throw new Error("WALLET_TO_INVALID");

      const fromFunds = await walletFundsIn(tx, context.user.id, from.id);
      if (!fromFunds) throw new Error("WALLET_FROM_INVALID");
      if (
        !walletCanGoNegative({ type: from.type, allowNegative: from.allowNegative }) &&
        fromFunds.balance - amount < 0n
      ) {
        throw new Error(`INSUFFICIENT:${from.name}`);
      }

      const created = await tx.walletTransfer.create({
        data: {
          userId: context.user.id,
          fromWalletId: from.id,
          toWalletId: to.id,
          amount,
          date,
          note: data.note ?? null,
          reference: data.reference ?? null,
        },
      });

      await logFinancialActivity(tx, {
        userId: context.user.id,
        actorId: context.user.id,
        actorEmail: context.user.email,
        action: "wallet.transfer.created",
        targetType: "wallet_transfer",
        targetId: created.id,
        after: {
          fromWalletId: from.id,
          fromWalletName: from.name,
          toWalletId: to.id,
          toWalletName: to.name,
          amount: created.amount,
          reference: created.reference,
          date: created.date,
        },
      });

      return { id: created.id };
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "WALLET_FROM_INVALID") return failure("کیف پول مبدأ معتبر نیست");
    if (message === "WALLET_TO_INVALID") return failure("کیف پول مقصد معتبر نیست");
    if (message.startsWith("INSUFFICIENT:")) {
      return failure(insufficientFundsMessage(message.slice("INSUFFICIENT:".length)));
    }
    throw error;
  }

  revalidatePro();
  return { ok: true, data: transfer };
}

export async function updateWalletTransfer(input: unknown): Promise<ActionResult> {
  const context = await proContext(
    "multipleWallets",
    "ویرایش انتقال بین کیف پول‌ها مخصوص اشتراک حرفه‌ای است",
  );
  if (!context.ok) return context.error;

  const parsed = walletTransferUpdateSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
  const data = parsed.data;

  if (data.fromWalletId === data.toWalletId) {
    return failure("کیف پول مبدأ و مقصد باید متفاوت باشند");
  }

  const date = dateNoon(data.date);
  if (!date) return invalid({ date: "تاریخ معتبر نیست" });

  const existing = await prisma.walletTransfer.findFirst({
    where: { id: data.id, userId: context.user.id },
    select: { id: true, fromWalletId: true, toWalletId: true, amount: true, cancelledAt: true },
  });
  if (!existing) return failure("این انتقال پیدا نشد");
  if (existing.cancelledAt) return failure("این انتقال قبلاً لغو شده است");

  const amount = BigInt(data.amount);

  try {
    await prisma.$transaction(async (tx) => {
      const [from, to] = await Promise.all([
        tx.wallet.findFirst({
          where: { id: data.fromWalletId, userId: context.user.id, deletedAt: null },
          select: { id: true, name: true, type: true, allowNegative: true, archivedAt: true },
        }),
        tx.wallet.findFirst({
          where: { id: data.toWalletId, userId: context.user.id, deletedAt: null },
          select: { id: true, name: true, type: true, allowNegative: true, archivedAt: true },
        }),
      ]);
      if (!from || from.archivedAt) throw new Error("WALLET_FROM_INVALID");
      if (!to || to.archivedAt) throw new Error("WALLET_TO_INVALID");

      // Reverse the old transfer first so the source balance is evaluated
      // without it, then apply the replacement in the same transaction.
      await tx.walletTransfer.update({
        where: { id: existing.id },
        data: { cancelledAt: new Date() },
      });

      const fromFunds = await walletFundsIn(tx, context.user.id, from.id);
      if (!fromFunds) throw new Error("WALLET_FROM_INVALID");
      if (
        !walletCanGoNegative({ type: from.type, allowNegative: from.allowNegative }) &&
        fromFunds.balance - amount < 0n
      ) {
        throw new Error(`INSUFFICIENT:${from.name}`);
      }

      const created = await tx.walletTransfer.create({
        data: {
          userId: context.user.id,
          fromWalletId: from.id,
          toWalletId: to.id,
          amount,
          date,
          note: data.note ?? null,
          reference: data.reference ?? null,
        },
      });

      await logFinancialActivity(tx, {
        userId: context.user.id,
        actorId: context.user.id,
        actorEmail: context.user.email,
        action: "wallet.transfer.updated",
        targetType: "wallet_transfer",
        targetId: created.id,
        before: {
          id: existing.id,
          fromWalletId: existing.fromWalletId,
          toWalletId: existing.toWalletId,
          amount: existing.amount,
        },
        after: {
          id: created.id,
          fromWalletId: from.id,
          fromWalletName: from.name,
          toWalletId: to.id,
          toWalletName: to.name,
          amount: created.amount,
          reference: created.reference,
          date: created.date,
        },
        note: "انتقال قبلی لغو و انتقال جدید ثبت شد",
      });
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "WALLET_FROM_INVALID") return failure("کیف پول مبدأ معتبر نیست");
    if (message === "WALLET_TO_INVALID") return failure("کیف پول مقصد معتبر نیست");
    if (message.startsWith("INSUFFICIENT:")) {
      return failure(insufficientFundsMessage(message.slice("INSUFFICIENT:".length)));
    }
    throw error;
  }

  revalidatePro();
  return { ok: true };
}

export async function cancelWalletTransfer(id: string): Promise<ActionResult> {
  const context = await proContext(
    "multipleWallets",
    "لغو انتقال بین کیف پول‌ها مخصوص اشتراک حرفه‌ای است",
  );
  if (!context.ok) return context.error;

  const existing = await prisma.walletTransfer.findFirst({
    where: { id, userId: context.user.id },
    include: {
      fromWallet: { select: { name: true } },
      toWallet: { select: { name: true } },
    },
  });
  if (!existing) return failure("این انتقال پیدا نشد");
  if (existing.cancelledAt) return failure("این انتقال قبلاً لغو شده است");

  await prisma.$transaction(async (tx) => {
    await tx.walletTransfer.update({
      where: { id },
      data: { cancelledAt: new Date() },
    });

    await logFinancialActivity(tx, {
      userId: context.user.id,
      actorId: context.user.id,
      actorEmail: context.user.email,
      action: "wallet.transfer.cancelled",
      targetType: "wallet_transfer",
      targetId: id,
      before: {
        fromWalletId: existing.fromWalletId,
        fromWalletName: existing.fromWallet.name,
        toWalletId: existing.toWalletId,
        toWalletName: existing.toWallet.name,
        amount: existing.amount,
      },
      after: { cancelledAt: new Date().toISOString() },
      note: "انتقال لغو شد و اثر آن از موجودی هر دو کیف پول برداشته شد",
    });
  });

  revalidatePro();
  return { ok: true };
}

/* -------------------------------------------------------------------------- */
/* Debts and receivables                                                       */
/* -------------------------------------------------------------------------- */

export async function createDebt(input: unknown): Promise<ActionResult> {
  const { user } = await requireUser();
  const parsed = debtSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
  const data = parsed.data;

  const { entitlements } = await getEntitlements(user.id, user.role);
  const allowed =
    data.type === "PAYABLE" ? entitlements.debts : entitlements.receivables;
  if (!allowed) {
    return failure(
      data.type === "PAYABLE"
        ? "مدیریت بدهی مخصوص اشتراک حرفه‌ای است"
        : "مدیریت طلب مخصوص اشتراک حرفه‌ای است",
    );
  }

  const createdDate = dateNoon(data.createdDate);
  if (!createdDate) return invalid({ createdDate: "تاریخ ثبت معتبر نیست" });
  const dueDate = data.dueDate ? dateNoon(data.dueDate) : null;
  if (data.dueDate && !dueDate) {
    return invalid({ dueDate: "تاریخ سررسید معتبر نیست" });
  }

  if (data.walletId) {
    const wallet = await ownedWallet(user.id, data.walletId);
    if (!wallet || wallet.archivedAt) {
      return failure("کیف پول انتخاب‌شده معتبر نیست");
    }
  }

  const amount = BigInt(data.amount);
  const cashMovement = data.cashMovement ?? "NONE";
  const hasCashMovement =
    (data.type === "PAYABLE" && cashMovement === "RECEIVE") ||
    (data.type === "RECEIVABLE" && cashMovement === "PAY");

  const debt = await prisma.$transaction(async (tx) => {
    const row = await tx.debt.create({
      data: {
        userId: user.id,
        type: data.type,
        title: data.title,
        amount,
        personName: data.personName,
        personType: data.personType ?? "PERSON",
        description: data.description ?? null,
        createdDate,
        dueDate,
        walletId: data.walletId ?? null,
        attachmentName: data.attachmentName ?? null,
        attachmentUrl: data.attachmentUrl ?? null,
      },
    });

    if (hasCashMovement) {
      const isReceiving = data.type === "PAYABLE";
      const transaction = await tx.transaction.create({
        data: {
          userId: user.id,
          title: isReceiving
            ? `دریافت ${data.title}`
            : `پرداخت ${data.title}`,
          amount,
          type: isReceiving ? "INCOME" : "EXPENSE",
          kind: isReceiving ? "DEBT_RECEIVED" : "DEBT_GIVEN",
          category: isReceiving ? "income" : "other",
          date: createdDate,
          note: "جریان نقدی اصلی بدهی/طلب؛ در درآمد و هزینه گزارش نمی‌شود",
          walletId: data.walletId ?? null,
          linkedDebtId: row.id,
          paymentSource: data.walletId ? "OWN_WALLET" : "OTHER",
          affectsCash: true,
          affectsReports: false,
        },
      });

      await logFinancialActivity(tx, {
        userId: user.id,
        actorId: user.id,
        actorEmail: user.email,
        action: "transaction.created",
        targetType: "transaction",
        targetId: transaction.id,
        after: {
          kind: transaction.kind,
          amount: transaction.amount,
          affectsCash: transaction.affectsCash,
          affectsReports: transaction.affectsReports,
        },
      });
    }

    await logFinancialActivity(tx, {
      userId: user.id,
      actorId: user.id,
      actorEmail: user.email,
      action: "debt.created",
      targetType: "debt",
      targetId: row.id,
      after: {
        type: row.type,
        title: row.title,
        amount: row.amount,
        personName: row.personName,
        dueDate: row.dueDate,
        cashMovement,
      },
    });

    return row;
  });

  revalidatePro();
  return { ok: true, data: { id: debt.id } };
}

export async function updateDebt(
  id: string,
  input: unknown,
): Promise<ActionResult> {
  const { user } = await requireUser();
  const parsed = debtSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
  const data = parsed.data;

  const existing = await prisma.debt.findFirst({
    where: { id, userId: user.id },
    include: { payments: { where: { reversedAt: null }, select: { id: true } } },
  });
  if (!existing) return failure("این بدهی پیدا نشد");
  if (existing.cancelledAt || existing.status === "CANCELLED") {
    return failure("بدهی لغو‌شده قابل ویرایش نیست");
  }

  const { entitlements } = await getEntitlements(user.id, user.role);
  const allowed =
    data.type === "PAYABLE" ? entitlements.debts : entitlements.receivables;
  if (!allowed) return failure("ویرایش این مورد مخصوص اشتراک حرفه‌ای است");

  if (data.type !== existing.type) {
    return failure("نوع بدهی/طلب پس از ثبت قابل تغییر نیست");
  }

  const createdDate = dateNoon(data.createdDate);
  if (!createdDate) return invalid({ createdDate: "تاریخ ثبت معتبر نیست" });
  const dueDate = data.dueDate ? dateNoon(data.dueDate) : null;
  if (data.dueDate && !dueDate) {
    return invalid({ dueDate: "تاریخ سررسید معتبر نیست" });
  }

  const amount = BigInt(data.amount);
  if (amount < existing.paidAmount) {
    return failure("مبلغ جدید از مبلغ پرداخت‌شده کمتر است");
  }

  if (data.walletId) {
    const wallet = await ownedWallet(user.id, data.walletId);
    if (!wallet || wallet.archivedAt) {
      return failure("کیف پول انتخاب‌شده معتبر نیست");
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.debt.update({
      where: { id },
      data: {
        title: data.title,
        amount,
        personName: data.personName,
        personType: data.personType ?? existing.personType,
        description: data.description ?? null,
        createdDate,
        dueDate,
        walletId: data.walletId ?? null,
        attachmentName: data.attachmentName ?? null,
        attachmentUrl: data.attachmentUrl ?? null,
        status: statusAfterPayment(amount, existing.paidAmount),
      },
    });

    await logFinancialActivity(tx, {
      userId: user.id,
      actorId: user.id,
      actorEmail: user.email,
      action: "debt.updated",
      targetType: "debt",
      targetId: id,
      before: {
        title: existing.title,
        amount: existing.amount,
        personName: existing.personName,
        dueDate: existing.dueDate,
        description: existing.description,
      },
      after: {
        title: data.title,
        amount,
        personName: data.personName,
        dueDate,
        description: data.description ?? null,
      },
    });
  });

  revalidatePro();
  return { ok: true };
}

export async function cancelDebt(id: string): Promise<ActionResult> {
  const { user } = await requireUser();
  const debt = await prisma.debt.findFirst({
    where: { id, userId: user.id },
    include: { payments: { where: { reversedAt: null }, select: { id: true } } },
  });
  if (!debt) return failure("این بدهی پیدا نشد");
  if (debt.cancelledAt || debt.status === "CANCELLED") {
    return failure("این بدهی قبلاً لغو شده است");
  }

  const { entitlements } = await getEntitlements(user.id, user.role);
  const allowed =
    debt.type === "PAYABLE" ? entitlements.debts : entitlements.receivables;
  if (!allowed) return failure("لغو این مورد مخصوص اشتراک حرفه‌ای است");

  if (debt.payments.length > 0 || debt.paidAmount > 0n) {
    return failure(
      "بدهی دارای پرداخت ثبت‌شده را نمی‌توان لغو کرد؛ ابتدا پرداخت‌ها را برگشت بزنید",
    );
  }

  await prisma.$transaction(async (tx) => {
    await tx.debt.update({
      where: { id },
      data: { status: "CANCELLED", cancelledAt: new Date() },
    });

    await logFinancialActivity(tx, {
      userId: user.id,
      actorId: user.id,
      actorEmail: user.email,
      action: "debt.cancelled",
      targetType: "debt",
      targetId: id,
      before: { status: debt.status },
      after: { status: "CANCELLED" },
    });
  });

  revalidatePro();
  return { ok: true };
}

async function settleDebt(
  input: unknown,
  expectedType: "PAYABLE" | "RECEIVABLE",
): Promise<ActionResult> {
  const { user } = await requireUser();
  const parsed = debtPaymentSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
  const data = parsed.data;

  const { entitlements } = await getEntitlements(user.id, user.role);
  const allowed =
    expectedType === "PAYABLE" ? entitlements.debts : entitlements.receivables;
  if (!allowed) {
    return failure(
      expectedType === "PAYABLE"
        ? "ثبت پرداخت بدهی مخصوص اشتراک حرفه‌ای است"
        : "ثبت وصول طلب مخصوص اشتراک حرفه‌ای است",
    );
  }

  const debt = await prisma.debt.findFirst({
    where: { id: data.debtId, userId: user.id },
  });
  if (!debt) return failure("این بدهی پیدا نشد");
  if (debt.type !== expectedType) {
    return failure("نوع این بدهی با عملیات انتخاب‌شده هم‌خوانی ندارد");
  }
  if (debt.cancelledAt || debt.status === "CANCELLED") {
    return failure("این بدهی لغو شده است");
  }
  if (debtRemaining(debt.amount, debt.paidAmount) <= 0n) {
    return failure("این بدهی قبلاً تسویه شده است");
  }

  const amount = BigInt(data.amount);
  if (amount > debtRemaining(debt.amount, debt.paidAmount)) {
    return failure("مبلغ واردشده از باقی‌مانده بدهی بیشتر است");
  }

  if (data.walletId) {
    const wallet = await ownedWallet(user.id, data.walletId);
    if (!wallet || wallet.archivedAt) {
      return failure("کیف پول انتخاب‌شده معتبر نیست");
    }
  }

  const date = dateNoon(data.date);
  if (!date) return invalid({ date: "تاریخ معتبر نیست" });

  const outcome = await prisma.$transaction(async (tx) => {
    const current = await tx.debt.findFirst({
      where: { id: debt.id, userId: user.id },
      select: { paidAmount: true },
    });
    if (!current) return false;

    const claim = await tx.debt.updateMany({
      where: {
        id: debt.id,
        userId: user.id,
        paidAmount: current.paidAmount,
        status: { not: "CANCELLED" },
      },
      data: { paidAmount: current.paidAmount + amount },
    });
    if (claim.count === 0) return false;

    const nextPaid = current.paidAmount + amount;
    const nextStatus = statusAfterPayment(debt.amount, nextPaid);

    await tx.debt.update({
      where: { id: debt.id },
      data: { status: nextStatus },
    });

    const isPayable = expectedType === "PAYABLE";
    const transaction = await tx.transaction.create({
      data: {
        userId: user.id,
        title: isPayable
          ? `پرداخت بدهی ${debt.title}`
          : `وصول طلب ${debt.title}`,
        amount,
        type: isPayable ? "EXPENSE" : "INCOME",
        kind: isPayable ? "DEBT_REPAYMENT" : "RECEIVABLE_COLLECTION",
        category: isPayable ? "other" : "income",
        date,
        note: data.note ?? "تسویه بدهی/طلب؛ در گزارش درآمد و هزینه محاسبه نمی‌شود",
        walletId: data.walletId ?? null,
        linkedDebtId: debt.id,
        paymentSource: data.walletId ? "OWN_WALLET" : "OTHER",
        affectsCash: true,
        affectsReports: false,
      },
    });

    await tx.debtPayment.create({
      data: {
        userId: user.id,
        debtId: debt.id,
        amount,
        date,
        walletId: data.walletId ?? null,
        transactionId: transaction.id,
        note: data.note ?? null,
      },
    });

    await logFinancialActivity(tx, {
      userId: user.id,
      actorId: user.id,
      actorEmail: user.email,
      action: isPayable ? "debt.payment.created" : "receivable.collected",
      targetType: "debt_payment",
      targetId: transaction.id,
      after: {
        debtId: debt.id,
        debtTitle: debt.title,
        amount,
        walletId: data.walletId ?? null,
        date,
      },
    });

    return true;
  });

  if (!outcome) {
    return failure("این بدهی هم‌زمان توسط درخواست دیگری تغییر کرد؛ دوباره تلاش کنید");
  }

  revalidatePro();
  return { ok: true };
}

export async function payDebt(input: unknown): Promise<ActionResult> {
  return settleDebt(input, "PAYABLE");
}

export async function collectReceivable(input: unknown): Promise<ActionResult> {
  return settleDebt(input, "RECEIVABLE");
}

/** Only the signed-in owner may reverse their own settlement. */
export async function reverseDebtPayment(paymentId: string): Promise<ActionResult> {
  const { user } = await requireUser();
  const payment = await prisma.debtPayment.findFirst({
    where: { id: paymentId, userId: user.id },
    include: { debt: true },
  });
  if (!payment) return failure("این پرداخت پیدا نشد");
  if (payment.reversedAt) return failure("این پرداخت قبلاً برگشت خورده است");

  const { entitlements } = await getEntitlements(user.id, user.role);
  const allowed =
    payment.debt.type === "PAYABLE"
      ? entitlements.debts
      : entitlements.receivables;
  if (!allowed) return failure("برگشت این پرداخت مخصوص اشتراک حرفه‌ای است");

  const outcome = await prisma.$transaction(async (tx) => {
    const current = await tx.debt.findFirst({
      where: { id: payment.debtId, userId: user.id },
      select: { paidAmount: true },
    });
    if (!current) return false;

    const nextPaid =
      current.paidAmount > payment.amount
        ? current.paidAmount - payment.amount
        : 0n;

    const claim = await tx.debt.updateMany({
      where: {
        id: payment.debtId,
        userId: user.id,
        paidAmount: current.paidAmount,
      },
      data: {
        paidAmount: nextPaid,
        status: statusAfterPayment(payment.debt.amount, nextPaid),
      },
    });
    if (claim.count === 0) return false;

    await tx.debtPayment.update({
      where: { id: payment.id },
      data: { reversedAt: new Date() },
    });

    if (payment.transactionId) {
      await tx.transaction.updateMany({
        where: {
          id: payment.transactionId,
          userId: user.id,
          deletedAt: null,
        },
        data: { deletedAt: new Date() },
      });
    }

    await logFinancialActivity(tx, {
      userId: user.id,
      actorId: user.id,
      actorEmail: user.email,
      action: "debt.payment.reversed",
      targetType: "debt_payment",
      targetId: payment.id,
      before: { amount: payment.amount, paidAmount: current.paidAmount },
      after: { amount: payment.amount, paidAmount: nextPaid },
    });

    return true;
  });

  if (!outcome) {
    return failure("این پرداخت هم‌زمان تغییر کرد؛ دوباره تلاش کنید");
  }

  revalidatePro();
  return { ok: true };
}

/* -------------------------------------------------------------------------- */
/* Reconciliation                                                              */
/* -------------------------------------------------------------------------- */

export async function recordReconciliation(
  input: unknown,
): Promise<ActionResult> {
  const context = await proContext(
    "reconciliation",
    "تطبیق موجودی مخصوص اشتراک حرفه‌ای است",
  );
  if (!context.ok) return context.error;

  const parsed = reconciliationSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
  const data = parsed.data;

  const wallet = await ownedWallet(context.user.id, data.walletId);
  if (!wallet || wallet.archivedAt) return failure("این کیف پول معتبر نیست");

  const reconciliationDate = data.reconciliationDate
    ? dateNoon(data.reconciliationDate)
    : todayNoon();
  if (!reconciliationDate) {
    return invalid({ reconciliationDate: "تاریخ تطبیق معتبر نیست" });
  }

  const overview = await getWalletOverview(context.user.id);
  const selected = overview.wallets.find((row) => row.id === wallet.id);
  if (!selected) return failure("موجودی محاسبه‌شده کیف پول پیدا نشد");

  const calculated = BigInt(selected.balance);
  const actual = BigInt(data.actualBalance);
  const difference = reconciliationDifference(calculated, actual);

  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.walletReconciliation.create({
      data: {
        userId: context.user.id,
        walletId: wallet.id,
        calculatedBalance: calculated,
        actualBalance: actual,
        difference,
        reconciliationDate,
        reason: data.reason ?? null,
        note: data.note ?? null,
      },
    });

    await logFinancialActivity(tx, {
      userId: context.user.id,
      actorId: context.user.id,
      actorEmail: context.user.email,
      action: "reconciliation.created",
      targetType: "reconciliation",
      targetId: created.id,
      after: {
        walletId: wallet.id,
        walletName: wallet.name,
        calculatedBalance: calculated,
        actualBalance: actual,
        difference,
        reconciliationDate,
      },
    });

    return created;
  });

  revalidatePro();
  return { ok: true, data: { id: row.id } };
}

export async function verifyReconciliation(id: string): Promise<ActionResult> {
  const context = await proContext(
    "reconciliation",
    "تأیید تطبیق موجودی مخصوص اشتراک حرفه‌ای است",
  );
  if (!context.ok) return context.error;

  const row = await prisma.walletReconciliation.findFirst({
    where: { id, userId: context.user.id },
  });
  if (!row) return failure("این تطبیق پیدا نشد");
  if (
    row.status === "ADJUSTED" ||
    row.status === "DISMISSED" ||
    row.status === "PARTIALLY_ADJUSTED" ||
    row.adjustedAmount !== 0n ||
    row.adjustmentTransactionId
  ) {
    return failure("این تطبیق اصلاح یا بسته شده و قابل تأیید دوباره نیست");
  }

  await prisma.$transaction(async (tx) => {
    await tx.walletReconciliation.update({
      where: { id },
      data: { status: "VERIFIED" },
    });

    await tx.transaction.updateMany({
      where: {
        userId: context.user.id,
        walletId: row.walletId,
        deletedAt: null,
        verifiedAt: null,
      },
      data: { verifiedAt: new Date() },
    });

    await logFinancialActivity(tx, {
      userId: context.user.id,
      actorId: context.user.id,
      actorEmail: context.user.email,
      action: "reconciliation.verified",
      targetType: "reconciliation",
      targetId: id,
      before: { status: row.status },
      after: { status: "VERIFIED" },
    });
  });

  revalidatePro();
  return { ok: true };
}

/**
 * Generates the next unique accounting-document number for a user inside the
 * current transaction. Numbering is per Jalali year: `ADJ-1405-00012`.
 */
async function nextDocumentNumber(
  tx: Prisma.TransactionClient,
  userId: string,
  when: Date,
): Promise<string> {
  const { toJalali } = await import("@/lib/jalali");
  const year = toJalali(when).year;

  const sequence = await tx.walletDocumentSequence.upsert({
    where: { userId_year: { userId, year } },
    create: { userId, year, lastNumber: 1 },
    update: { lastNumber: { increment: 1 } },
  });

  return `ADJ-${year}-${String(sequence.lastNumber).padStart(5, "0")}`;
}

/**
 * Posts an explicit, traceable correction for the outstanding difference.
 * Supports partial correction: only `amount` is posted, the remainder stays
 * visible on the same document as PARTIALLY_ADJUSTED.
 * Never touches income/expense reports (`affectsReports: false`).
 */
export async function adjustReconciliation(input: unknown): Promise<ActionResult> {
  const context = await proContext(
    "reconciliation",
    "اصلاح موجودی مخصوص اشتراک حرفه‌ای است",
  );
  if (!context.ok) return context.error;

  const parsed = reconciliationAdjustSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  const row = await prisma.walletReconciliation.findFirst({
    where: { id: parsed.data.id, userId: context.user.id },
    include: { wallet: { select: { id: true, name: true } } },
  });
  if (!row) return failure("این تطبیق پیدا نشد");
  if (row.status === "DISMISSED") return failure("این سند بسته شده است");
  if (row.reversalTransactionId) {
    return failure("این سند برگشت داده شده و قابل اصلاح دوباره نیست");
  }
  if (row.status === "ADJUSTED") {
    return failure("اختلاف این سند به طور کامل اصلاح شده است");
  }

  const outstanding = remainingAdjustment(row.difference, row.adjustedAmount);
  if (outstanding === 0n) return failure("اختلافی باقی نمانده است");

  const magnitude = outstanding < 0n ? -outstanding : outstanding;
  const rawAmount = parsed.data.amount;
  const requested =
    rawAmount === undefined || rawAmount === null || rawAmount === ""
      ? null
      : (() => {
          const n = parseAmountInput(rawAmount);
          return Number.isFinite(n) && Number.isInteger(n) && n > 0
            ? BigInt(n)
            : null;
        })();
  if (rawAmount !== undefined && rawAmount !== null && rawAmount !== "" && requested === null) {
    return invalid({ amount: "مبلغ اصلاح معتبر نیست" });
  }
  const amount = clampAdjustmentAmount(requested, row.difference, row.adjustedAmount);
  if (amount === null) return failure("مبلغ اصلاح معتبر نیست");

  const large = isLargeDifference(row.difference, row.calculatedBalance);
  if (large && !parsed.data.acknowledgeLargeDifference) {
    return failure(
      "اختلاف موجودی بزرگ است؛ پیش از اصلاح باید هشدار اختلاف را تأیید کنید",
    );
  }

  const isIncrease = outstanding > 0n;
  const documentDate = row.reconciliationDate ?? todayNoon();
  const isPartial = amount < magnitude;

  const result = await prisma.$transaction(async (tx) => {
    // The document number is assigned once, on the first confirmed adjustment.
    const documentNumber =
      row.documentNumber ?? (await nextDocumentNumber(tx, context.user.id, documentDate));

    const transaction = await tx.transaction.create({
      data: {
        userId: context.user.id,
        title: `اصلاح موجودی ${row.wallet.name} (${documentNumber})`,
        amount,
        type: isIncrease ? "INCOME" : "EXPENSE",
        kind: "ADJUSTMENT",
        category: isIncrease ? "income" : "other",
        date: documentDate,
        note: `${ADJUSTMENT_REASON_LABELS[parsed.data.reason]}${row.note ? ` — ${row.note}` : ""}`,
        walletId: row.walletId,
        paymentSource: "OWN_WALLET",
        affectsCash: true,
        affectsReports: false,
      },
    });

    // Signed: a negative difference must accumulate negatively so that
    // `difference - adjustedAmount` reaches exactly zero when fully corrected.
    const adjustedAmount =
      row.adjustedAmount + (isIncrease ? amount : -amount);
    const remaining = remainingAdjustment(row.difference, adjustedAmount);
    const fullyAdjusted = remaining === 0n;

    await tx.walletReconciliation.update({
      where: { id: row.id },
      data: {
        status: fullyAdjusted ? "ADJUSTED" : "PARTIALLY_ADJUSTED",
        reason: parsed.data.reason,
        adjustedAmount,
        documentNumber,
        adjustmentTransactionId: row.adjustmentTransactionId ?? transaction.id,
        confirmedAt: row.confirmedAt ?? documentDate,
      },
    });

    await logFinancialActivity(tx, {
      userId: context.user.id,
      actorId: context.user.id,
      actorEmail: context.user.email,
      action: "reconciliation.adjusted",
      targetType: "reconciliation",
      targetId: row.id,
      before: {
        difference: row.difference,
        adjustedAmount: row.adjustedAmount,
        status: row.status,
      },
      after: {
        difference: row.difference,
        adjustedAmount,
        status: fullyAdjusted ? "ADJUSTED" : "PARTIALLY_ADJUSTED",
        documentNumber,
        adjustmentTransactionId: transaction.id,
        reason: parsed.data.reason,
        remaining,
      },
      note: isPartial
        ? "اصلاح جزئی موجودی با تأیید صریح کاربر؛ باقی‌مانده روی همین سند باقی می‌ماند"
        : "اصلاح موجودی با تأیید صریح کاربر",
    });

    return {
      documentNumber,
      transactionId: transaction.id,
      status: (fullyAdjusted ? "ADJUSTED" : "PARTIALLY_ADJUSTED") as
        | "ADJUSTED"
        | "PARTIALLY_ADJUSTED",
      adjustedAmount: toSafeNumber(adjustedAmount),
      remaining: toSafeNumber(remaining),
      largeDifference: large,
    };
  });

  // Read the fresh balance only after the transaction has committed.
  const overview = await getWalletOverview(context.user.id);
  const wallet = overview.wallets.find((w) => w.id === row.walletId);
  const newBalance = wallet ? wallet.balance : 0;

  revalidatePro();
  return {
    ok: true,
    data: { ...result, newBalance },
  };
}

/**
 * Reverses a confirmed reconciliation adjustment without deleting history:
 * the original ADJUSTMENT stays, and an opposite ADJUSTMENT nets it to zero.
 * Reverses the whole adjusted amount (including partial corrections).
 */
export async function reverseReconciliation(input: unknown): Promise<ActionResult> {
  const context = await proContext(
    "reconciliation",
    "برگشت اصلاح موجودی مخصوص اشتراک حرفه‌ای است",
  );
  if (!context.ok) return context.error;

  const parsed = reconciliationReverseSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  const row = await prisma.walletReconciliation.findFirst({
    where: { id: parsed.data.id, userId: context.user.id },
    include: { wallet: { select: { id: true, name: true } } },
  });
  if (!row) return failure("این تطبیق پیدا نشد");
  if (row.reversalTransactionId) return failure("این سند قبلاً برگشت داده شده است");
  if (row.adjustedAmount === 0n || !row.adjustmentTransactionId) {
    return failure("فقط اصلاح تأییدشده قابل برگشت است");
  }

  const original = await prisma.transaction.findFirst({
    where: {
      id: row.adjustmentTransactionId,
      userId: context.user.id,
      deletedAt: null,
    },
  });
  if (!original) return failure("تراکنش اصلاح اصلی پیدا نشد");

  const documentDate = row.reconciliationDate ?? todayNoon();

  const result = await prisma.$transaction(async (tx) => {
    const reversal = await tx.transaction.create({
      data: {
        userId: context.user.id,
        title: `برگشت اصلاح موجودی ${row.wallet.name}${row.documentNumber ? ` (${row.documentNumber})` : ""}`,
        // adjustedAmount is signed; the ledger amount itself is always positive.
        amount: row.adjustedAmount < 0n ? -row.adjustedAmount : row.adjustedAmount,
        type: row.adjustedAmount > 0n ? "EXPENSE" : "INCOME",
        kind: "ADJUSTMENT",
        category: original.category,
        date: documentDate,
        note: "برگشت تأییدشده اصلاح موجودی؛ تراکنش اصلی حفظ می‌شود و اثر خالص صفر است",
        walletId: row.walletId,
        paymentSource: "OWN_WALLET",
        affectsCash: true,
        affectsReports: false,
      },
    });

    await tx.walletReconciliation.update({
      where: { id: row.id },
      data: {
        status: "DISMISSED",
        reversalTransactionId: reversal.id,
        reversedAt: documentDate,
      },
    });

    await logFinancialActivity(tx, {
      userId: context.user.id,
      actorId: context.user.id,
      actorEmail: context.user.email,
      action: "reconciliation.reversed",
      targetType: "reconciliation",
      targetId: row.id,
      before: {
        status: row.status,
        adjustmentTransactionId: original.id,
        adjustedAmount: row.adjustedAmount,
        documentNumber: row.documentNumber,
      },
      after: {
        status: "DISMISSED",
        reversalTransactionId: reversal.id,
      },
      note: "اصلاح موجودی با ثبت تراکنش معکوس برگشت داده شد",
    });

    return {
      documentNumber: row.documentNumber,
      reversalTransactionId: reversal.id,
    };
  });

  const overview = await getWalletOverview(context.user.id);
  const wallet = overview.wallets.find((w) => w.id === row.walletId);

  revalidatePro();
  return {
    ok: true,
    data: { ...result, newBalance: wallet ? wallet.balance : 0 },
  };
}

/**
 * Edits a reconciliation draft. Only allowed while no adjustment has been
 * posted, so an immutable ledger can never be rewritten.
 */
export async function updateReconciliationDraft(
  input: unknown,
): Promise<ActionResult> {
  const context = await proContext(
    "reconciliation",
    "ویرایش سند تطبیق مخصوص اشتراک حرفه‌ای است",
  );
  if (!context.ok) return context.error;

  const parsed = reconciliationDraftUpdateSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
  const data = parsed.data;

  const row = await prisma.walletReconciliation.findFirst({
    where: { id: data.id, userId: context.user.id },
  });
  if (!row) return failure("این سند پیدا نشد");
  if (row.adjustedAmount !== 0n || row.adjustmentTransactionId) {
    return failure("این سند اصلاح شده و دیگر قابل ویرایش نیست");
  }
  if (row.status === "DISMISSED" || row.reversalTransactionId) {
    return failure("این سند بسته شده و قابل ویرایش نیست");
  }

  const overview = await getWalletOverview(context.user.id);
  const selected = overview.wallets.find((w) => w.id === row.walletId);
  if (!selected) return failure("کیف پول این سند پیدا نشد");

  const actual = BigInt(data.actualBalance);
  const calculated = BigInt(selected.balance);
  const difference = reconciliationDifference(calculated, actual);
  const reconciliationDate = data.reconciliationDate
    ? dateNoon(data.reconciliationDate)
    : (row.reconciliationDate ?? row.createdAt);

  await prisma.$transaction(async (tx) => {
    await tx.walletReconciliation.update({
      where: { id: row.id },
      data: {
        actualBalance: actual,
        calculatedBalance: calculated,
        difference,
        reconciliationDate,
        reason: data.reason ?? row.reason,
        note: data.note ?? null,
      },
    });

    await logFinancialActivity(tx, {
      userId: context.user.id,
      actorId: context.user.id,
      actorEmail: context.user.email,
      action: "reconciliation.draft_updated",
      targetType: "reconciliation",
      targetId: row.id,
      before: {
        actualBalance: row.actualBalance,
        calculatedBalance: row.calculatedBalance,
        difference: row.difference,
        note: row.note,
      },
      after: { actualBalance: actual, calculatedBalance: calculated, difference },
      note: "ویرایش پیش‌نویس سند قبل از تأیید",
    });
  });

  revalidatePro();
  return { ok: true, data: { difference: toSafeNumber(difference) } };
}

/** Deletes a draft document; blocked for any document with a posted adjustment. */
export async function deleteReconciliationDraft(id: string): Promise<ActionResult> {
  const context = await proContext(
    "reconciliation",
    "حذف سند تطبیق مخصوص اشتراک حرفه‌ای است",
  );
  if (!context.ok) return context.error;

  const parsed = reconciliationDraftDeleteSchema.safeParse({ id });
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  const row = await prisma.walletReconciliation.findFirst({
    where: { id: parsed.data.id, userId: context.user.id },
  });
  if (!row) return failure("این سند پیدا نشد");
  if (row.adjustedAmount !== 0n || row.adjustmentTransactionId) {
    return failure("سند اصلاح‌شده هرگز حذف نمی‌شود؛ از برگشت اصلاح استفاده کنید");
  }
  if (row.reversalTransactionId) {
    return failure("این سند برگشت داده شده و قابل حذف نیست");
  }

  await prisma.$transaction(async (tx) => {
    // Audit first: the append-only log keeps the record of the removed draft.
    await logFinancialActivity(tx, {
      userId: context.user.id,
      actorId: context.user.id,
      actorEmail: context.user.email,
      action: "reconciliation.draft_deleted",
      targetType: "reconciliation",
      targetId: row.id,
      before: {
        walletId: row.walletId,
        actualBalance: row.actualBalance,
        calculatedBalance: row.calculatedBalance,
        difference: row.difference,
        status: row.status,
        note: row.note,
      },
      note: "حذف پیش‌نویس سند قبل از تأیید",
    });

    await tx.walletReconciliation.delete({ where: { id: row.id } });
  });

  revalidatePro();
  return { ok: true };
}

export async function dismissReconciliation(id: string): Promise<ActionResult> {
  const context = await proContext(
    "reconciliation",
    "مدیریت تطبیق موجودی مخصوص اشتراک حرفه‌ای است",
  );
  if (!context.ok) return context.error;

  const row = await prisma.walletReconciliation.findFirst({
    where: { id, userId: context.user.id },
    select: {
      id: true,
      status: true,
      adjustedAmount: true,
      adjustmentTransactionId: true,
    },
  });
  if (!row) return failure("این تطبیق پیدا نشد");
  if (row.status === "ADJUSTED" || row.status === "DISMISSED") {
    return failure("این تطبیق قبلاً بسته شده است");
  }
  if (row.adjustedAmount !== 0n || row.adjustmentTransactionId) {
    return failure("این سند اصلاح دارد؛ برای برگشت آن از گزینه برگشت اصلاح استفاده کنید");
  }

  await prisma.$transaction(async (tx) => {
    await tx.walletReconciliation.update({
      where: { id },
      data: { status: "DISMISSED" },
    });

    await logFinancialActivity(tx, {
      userId: context.user.id,
      actorId: context.user.id,
      actorEmail: context.user.email,
      action: "reconciliation.dismissed",
      targetType: "reconciliation",
      targetId: id,
      before: { status: row.status },
      after: { status: "DISMISSED" },
    });
  });

  revalidatePro();
  return { ok: true };
}

export async function verifyTransaction(input: unknown): Promise<ActionResult> {
  const context = await proContext(
    "reconciliation",
    "تأیید تراکنش مخصوص اشتراک حرفه‌ای است",
  );
  if (!context.ok) return context.error;

  const parsed = transactionVerifySchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  const transaction = await prisma.transaction.findFirst({
    where: { id: parsed.data.id, userId: context.user.id, deletedAt: null },
    select: { id: true, verifiedAt: true },
  });
  if (!transaction) return failure("این تراکنش پیدا نشد");

  await prisma.$transaction(async (tx) => {
    await tx.transaction.update({
      where: { id: transaction.id },
      data: { verifiedAt: transaction.verifiedAt ?? new Date() },
    });

    await logFinancialActivity(tx, {
      userId: context.user.id,
      actorId: context.user.id,
      actorEmail: context.user.email,
      action: "transaction.verified",
      targetType: "transaction",
      targetId: transaction.id,
      before: { verifiedAt: transaction.verifiedAt },
      after: { verifiedAt: new Date().toISOString() },
    });
  });

  revalidatePro();
  return { ok: true };
}

/* -------------------------------------------------------------------------- */
/* Bank account profile (1:1 with a BANK/CREDIT_CARD wallet)                   */
/* -------------------------------------------------------------------------- */

async function assertBankWallet(userId: string, walletId: string) {
  const wallet = await prisma.wallet.findFirst({
    where: { id: walletId, userId, deletedAt: null },
    select: { id: true, type: true },
  });
  if (!wallet) return { ok: false as const, error: failure("کیف پول پیدا نشد") };
  if (wallet.type !== "BANK" && wallet.type !== "CREDIT_CARD") {
    return { ok: false as const, error: failure("پروفایل بانکی فقط برای حساب بانکی یا کارت اعتباری مجاز است") };
  }
  return { ok: true as const, wallet };
}

export async function upsertBankAccountProfile(input: unknown): Promise<ActionResult> {
  const context = await proContext("multipleWallets", "مدیریت حساب بانکی محدود به اشتراک حرفه‌ای است");
  if (!context.ok) return context.error;
  const parsed = bankAccountProfileSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
  const data = parsed.data;
  const owned = await assertBankWallet(context.user.id, data.walletId);
  if (!owned.ok) return owned.error;

  const profile = await prisma.bankAccountProfile.upsert({
    where: { walletId: data.walletId },
    create: {
      userId: context.user.id,
      walletId: data.walletId,
      bankName: data.bankName,
      accountHolderName: data.accountHolderName || null,
      accountNumber: data.accountNumber || null,
      iban: data.iban || null,
      branchName: data.branchName || null,
      accountType: data.accountType || null,
      description: data.description || null,
    },
    update: {
      bankName: data.bankName,
      accountHolderName: data.accountHolderName || null,
      accountNumber: data.accountNumber || null,
      iban: data.iban || null,
      branchName: data.branchName || null,
      accountType: data.accountType || null,
      description: data.description || null,
    },
    select: { id: true },
  });
  revalidatePro();
  return { ok: true, data: { id: profile.id } };
}

/* -------------------------------------------------------------------------- */
/* Bank cards (belong to a wallet; no balance)                                 */
/* -------------------------------------------------------------------------- */

export async function createBankCard(input: unknown): Promise<ActionResult<{ id: string }>> {
  const context = await proContext("multipleWallets", "مدیریت کارت بانکی محدود به اشتراک حرفه‌ای است");
  if (!context.ok) return context.error as ActionResult<{ id: string }>;
  const parsed = bankCardSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error)) as ActionResult<{ id: string }>;
  const data = parsed.data;
  const owned = await assertBankWallet(context.user.id, data.walletId);
  if (!owned.ok) return owned.error as ActionResult<{ id: string }>;

  const card = await prisma.$transaction(async (tx) => {
    if (data.isDefault) {
      await tx.bankCard.updateMany({ where: { userId: context.user.id, walletId: data.walletId, isDefault: true }, data: { isDefault: false } });
    }
    return tx.bankCard.create({
      data: {
        userId: context.user.id,
        walletId: data.walletId,
        title: data.title,
        last4: data.last4,
        cardHolderName: data.cardHolderName || null,
        expiryMonth: data.expiryMonth ?? null,
        expiryYear: data.expiryYear ?? null,
        cardType: (data.cardType as any) ?? "DEBIT",
        cardNetwork: data.cardNetwork || null,
        color: data.color || null,
        isDefault: data.isDefault ?? false,
      },
      select: { id: true },
    });
  });
  revalidatePro();
  return { ok: true, data: { id: card.id } };
}

export async function updateBankCard(input: unknown): Promise<ActionResult> {
  const context = await proContext("multipleWallets", "مدیریت کارت بانکی محدود به اشتراک حرفه‌ای است");
  if (!context.ok) return context.error;
  const parsed = bankCardUpdateSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
  const data = parsed.data;

  const existing = await prisma.bankCard.findFirst({
    where: { id: data.id, userId: context.user.id },
    select: { id: true, walletId: true, isArchived: true },
  });
  if (!existing) return failure("کارت پیدا نشد");
  const owned = await assertBankWallet(context.user.id, data.walletId);
  if (!owned.ok) return owned.error;
  if (existing.walletId !== data.walletId) return failure("انتقال کارت به کیف پول دیگر مجاز نیست");

  await prisma.$transaction(async (tx) => {
    if (data.isDefault && !existing.isArchived) {
      await tx.bankCard.updateMany({ where: { userId: context.user.id, walletId: data.walletId, isDefault: true, NOT: { id: data.id } }, data: { isDefault: false } });
    }
    await tx.bankCard.update({
      where: { id: data.id },
      data: {
        title: data.title,
        last4: data.last4,
        cardHolderName: data.cardHolderName || null,
        expiryMonth: data.expiryMonth ?? null,
        expiryYear: data.expiryYear ?? null,
        cardType: (data.cardType as any) ?? "DEBIT",
        cardNetwork: data.cardNetwork || null,
        color: data.color || null,
        isDefault: existing.isArchived ? false : (data.isDefault ?? false),
      },
    });
  });
  revalidatePro();
  return { ok: true };
}

export async function archiveBankCard(id: string): Promise<ActionResult> {
  const context = await proContext("multipleWallets", "مدیریت کارت بانکی محدود به اشتراک حرفه‌ای است");
  if (!context.ok) return context.error;
  const card = await prisma.bankCard.findFirst({ where: { id, userId: context.user.id }, select: { id: true } });
  if (!card) return failure("کارت پیدا نشد");
  await prisma.bankCard.update({ where: { id }, data: { isArchived: true, archivedAt: new Date(), isDefault: false } });
  revalidatePro();
  return { ok: true };
}

export async function restoreBankCard(id: string): Promise<ActionResult> {
  const context = await proContext("multipleWallets", "مدیریت کارت بانکی محدود به اشتراک حرفه‌ای است");
  if (!context.ok) return context.error;
  const card = await prisma.bankCard.findFirst({ where: { id, userId: context.user.id }, select: { id: true } });
  if (!card) return failure("کارت پیدا نشد");
  await prisma.bankCard.update({ where: { id }, data: { isArchived: false, archivedAt: null } });
  revalidatePro();
  return { ok: true };
}

export async function setDefaultBankCard(id: string): Promise<ActionResult> {
  const context = await proContext("multipleWallets", "مدیریت کارت بانکی محدود به اشتراک حرفه‌ای است");
  if (!context.ok) return context.error;
  const card = await prisma.bankCard.findFirst({ where: { id, userId: context.user.id }, select: { id: true, walletId: true, isArchived: true } });
  if (!card) return failure("کارت پیدا نشد");
  if (card.isArchived) return failure("کارت بایگانی‌شده را نمی‌توان پیش‌فرض کرد");
  await prisma.$transaction(async (tx) => {
    await tx.bankCard.updateMany({ where: { userId: context.user.id, walletId: card.walletId, isDefault: true }, data: { isDefault: false } });
    await tx.bankCard.update({ where: { id }, data: { isDefault: true } });
  });
  revalidatePro();
  return { ok: true };
}

export async function removeDefaultBankCard(id: string): Promise<ActionResult> {
  const context = await proContext("multipleWallets", "مدیریت کارت بانکی محدود به اشتراک حرفه‌ای است");
  if (!context.ok) return context.error;
  const card = await prisma.bankCard.findFirst({ where: { id, userId: context.user.id }, select: { id: true } });
  if (!card) return failure("کارت پیدا نشد");
  await prisma.bankCard.update({ where: { id }, data: { isDefault: false } });
  revalidatePro();
  return { ok: true };
}