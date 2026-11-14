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
] as const;

function revalidateFinance() {
  for (const path of FINANCE_PATHS) revalidatePath(path);
}

function invalid(fieldErrors: Record<string, string>): ActionResult {
  return { ok: false, error: "اطلاعات وارد شده معتبر نیست", fieldErrors };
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

/* -------------------------------------------------------------------------- */
/* Transactions                                                                */
/* -------------------------------------------------------------------------- */

export async function createTransaction(input: unknown): Promise<ActionResult> {
  const { user } = await requireUser();
  const parsed = transactionSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  const data = parsed.data;
  const meta = await validCategory(user.id, data.category);
  if (!meta) return failure("دسته‌بندی انتخاب‌شده معتبر نیست");
  if (meta.type !== data.type) {
    return failure("دسته‌بندی انتخاب‌شده با نوع تراکنش هم‌خوانی ندارد");
  }

  const date = parseDateInput(data.date);
  if (!date) return invalid({ date: "تاریخ معتبر نیست" });

  const budget =
    data.type === "EXPENSE"
      ? await activeBudgetForCategory(user.id, data.category)
      : null;

  await prisma.transaction.create({
    data: {
      userId: user.id,
      title: data.title,
      amount: BigInt(data.amount),
      type: data.type,
      category: data.category,
      date,
      note: data.note ?? null,
      budgetId: budget?.id ?? null,
    },
  });

  revalidateFinance();
  return { ok: true };
}

export async function updateTransaction(
  id: string,
  input: unknown,
): Promise<ActionResult> {
  const { user } = await requireUser();
  const parsed = transactionSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  const existing = await prisma.transaction.findFirst({
    where: { id, userId: user.id },
    select: { id: true, amount: true, type: true, paymentId: true },
  });
  if (!existing) return failure("این تراکنش پیدا نشد");

  const data = parsed.data;
  const meta = await validCategory(user.id, data.category);
  if (!meta) return failure("دسته‌بندی انتخاب‌شده معتبر نیست");
  if (meta.type !== data.type) {
    return failure("دسته‌بندی انتخاب‌شده با نوع تراکنش هم‌خوانی ندارد");
  }

  const date = parseDateInput(data.date);
  if (!date) return invalid({ date: "تاریخ معتبر نیست" });

  const budget =
    data.type === "EXPENSE"
      ? await activeBudgetForCategory(user.id, data.category)
      : null;

  await prisma.$transaction(async (tx) => {
    await tx.transaction.update({
      where: { id: existing.id },
      data: {
        title: data.title,
        amount: BigInt(data.amount),
        type: data.type,
        category: data.category,
        date,
        note: data.note ?? null,
        budgetId: budget?.id ?? null,
      },
    });

    if (existing.paymentId) {
      const delta = data.amount - Number(existing.amount);
      const payment = await tx.payment.findFirst({
        where: { id: existing.paymentId, userId: user.id },
        select: { id: true, amount: true, paidAmount: true },
      });
      if (payment) {
        const paid = Math.max(0, Number(payment.paidAmount) + delta);
        await tx.payment.update({
          where: { id: payment.id },
          data: {
            paidAmount: BigInt(paid),
            paidAt: paid >= Number(payment.amount) ? new Date() : null,
          },
        });
      }
    }
  });

  revalidateFinance();
  return { ok: true };
}

export async function deleteTransaction(id: string): Promise<ActionResult> {
  const { user } = await requireUser();
  const transaction = await prisma.transaction.findFirst({
    where: { id, userId: user.id },
    select: { id: true, amount: true, paymentId: true },
  });
  if (!transaction) return failure("این تراکنش پیدا نشد");

  await prisma.$transaction(async (tx) => {
    await tx.transaction.delete({ where: { id: transaction.id } });

    if (transaction.paymentId) {
      const payment = await tx.payment.findFirst({
        where: { id: transaction.paymentId, userId: user.id },
        select: { id: true, amount: true, paidAmount: true },
      });
      if (payment) {
        const paid = Math.max(
          0,
          Number(payment.paidAmount) - Number(transaction.amount),
        );
        await tx.payment.update({
          where: { id: payment.id },
          data: {
            paidAmount: BigInt(paid),
            paidAt: paid >= Number(payment.amount) ? new Date() : null,
          },
        });
      }
    }
  });

  revalidateFinance();
  return { ok: true };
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

  await prisma.userSettings.upsert({
    where: { userId: user.id },
    create: { userId: user.id, ...parsed.data },
    update: parsed.data,
  });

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

