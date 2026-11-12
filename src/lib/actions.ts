"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { parseDateInput } from "@/lib/format";
import { currentMonthSlot } from "@/lib/finance";
import { CATEGORIES, type CategoryKey } from "@/lib/constants";
import {
  budgetSchema,
  fieldErrorsOf,
  goalFundSchema,
  goalSchema,
  investmentSchema,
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

/* -------------------------------------------------------------------------- */
/* Transactions                                                                */
/* -------------------------------------------------------------------------- */

export async function createTransaction(input: unknown): Promise<ActionResult> {
  const { user } = await requireUser();
  const parsed = transactionSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  const data = parsed.data;
  const meta = CATEGORIES[data.category as CategoryKey];
  if (!meta || meta.type !== data.type) {
    return failure("دسته‌بندی انتخاب‌شده با نوع تراکنش هم‌خوانی ندارد");
  }

  const date = parseDateInput(data.date);
  if (!date) return invalid({ date: "تاریخ معتبر نیست" });

  await prisma.transaction.create({
    data: {
      userId: user.id,
      title: data.title,
      amount: BigInt(data.amount),
      type: data.type,
      category: data.category,
      date,
      note: data.note ?? null,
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

  const data = parsed.data;
  const meta = CATEGORIES[data.category as CategoryKey];
  if (!meta || meta.type !== data.type) {
    return failure("دسته‌بندی انتخاب‌شده با نوع تراکنش هم‌خوانی ندارد");
  }

  const date = parseDateInput(data.date);
  if (!date) return invalid({ date: "تاریخ معتبر نیست" });

  const result = await prisma.transaction.updateMany({
    where: { id, userId: user.id },
    data: {
      title: data.title,
      amount: BigInt(data.amount),
      type: data.type,
      category: data.category,
      date,
      note: data.note ?? null,
    },
  });

  if (result.count === 0) return failure("این تراکنش پیدا نشد");
  revalidateFinance();
  return { ok: true };
}

export async function deleteTransaction(id: string): Promise<ActionResult> {
  const { user } = await requireUser();
  const transaction = await prisma.transaction.findFirst({
    where: { id, userId: user.id },
    select: { id: true, paymentId: true },
  });
  if (!transaction) return failure("این تراکنش پیدا نشد");

  await prisma.$transaction(async (tx) => {
    await tx.transaction.delete({ where: { id: transaction.id } });
    if (transaction.paymentId) {
      // The settlement expense is gone, so the payment is no longer settled.
      await tx.payment.updateMany({
        where: { id: transaction.paymentId, userId: user.id },
        data: { paidAt: null },
      });
    }
  });

  revalidateFinance();
  return { ok: true };
}

/* -------------------------------------------------------------------------- */
/* Payments                                                                    */
/* -------------------------------------------------------------------------- */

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

  const result = await prisma.payment.updateMany({
    where: { id, userId: user.id },
    data: {
      title: data.title,
      amount: BigInt(data.amount),
      dueDate,
      kind: data.kind,
      note: data.note ?? null,
    },
  });

  if (result.count === 0) return failure("این پرداخت پیدا نشد");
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

/** Settling a payment records a real expense transaction. */
export async function markPaymentPaid(id: string): Promise<ActionResult> {
  const { user } = await requireUser();
  const payment = await prisma.payment.findFirst({
    where: { id, userId: user.id },
  });
  if (!payment) return failure("این پرداخت پیدا نشد");
  if (payment.paidAt) return failure("این پرداخت قبلاً تسویه شده است");

  const paidAt = new Date();

  try {
    await prisma.$transaction(async (tx) => {
      const transaction = await tx.transaction.create({
        data: {
          userId: user.id,
          title: payment.title,
          amount: payment.amount,
          type: "EXPENSE",
          category: payment.kind === "DEBT" ? "other" : "services",
          date: todayNoon(),
          note: "تسویه پرداخت",
          paymentId: payment.id,
        },
      });

      await tx.payment.update({
        where: { id: payment.id },
        data: { paidAt, transaction: { connect: { id: transaction.id } } },
      });
    });
  } catch {
    return failure("تسویه پرداخت انجام نشد، دوباره تلاش کنید");
  }

  revalidateFinance();
  return { ok: true };
}

/** Reverts a settlement and removes its linked expense transaction. */
export async function markPaymentUnpaid(id: string): Promise<ActionResult> {
  const { user } = await requireUser();
  const payment = await prisma.payment.findFirst({
    where: { id, userId: user.id },
    select: { id: true, paidAt: true },
  });
  if (!payment) return failure("این پرداخت پیدا نشد");
  if (!payment.paidAt) return failure("این پرداخت تسویه نشده است");

  await prisma.$transaction([
    prisma.transaction.deleteMany({ where: { paymentId: id, userId: user.id } }),
    prisma.payment.update({ where: { id }, data: { paidAt: null } }),
  ]);

  revalidateFinance();
  return { ok: true };
}

/* -------------------------------------------------------------------------- */
/* Goals                                                                       */
/* -------------------------------------------------------------------------- */

export async function createGoal(input: unknown): Promise<ActionResult> {
  const { user } = await requireUser();
  const parsed = goalSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  const data = parsed.data;
  const targetDate = data.targetDate ? parseDateInput(data.targetDate) : null;

  await prisma.goal.create({
    data: {
      userId: user.id,
      title: data.title,
      targetAmount: BigInt(data.targetAmount),
      targetDate,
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

export async function addGoalFunds(input: unknown): Promise<ActionResult> {
  const { user } = await requireUser();
  const parsed = goalFundSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  const goal = await prisma.goal.findFirst({
    where: { id: parsed.data.goalId, userId: user.id },
    select: { id: true },
  });
  if (!goal) return failure("این هدف پیدا نشد");

  await prisma.goal.update({
    where: { id: goal.id },
    data: { savedAmount: { increment: BigInt(parsed.data.amount) } },
  });

  revalidateFinance();
  return { ok: true };
}

/* -------------------------------------------------------------------------- */
/* Budgets                                                                     */
/* -------------------------------------------------------------------------- */

export async function saveBudget(input: unknown): Promise<ActionResult> {
  const { user } = await requireUser();
  const parsed = budgetSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  const { key } = currentMonthSlot(new Date());
  const { category, limitAmount } = parsed.data;

  await prisma.budget.upsert({
    where: {
      userId_category_month: { userId: user.id, category, month: key },
    },
    create: {
      userId: user.id,
      category,
      month: key,
      limitAmount: BigInt(limitAmount),
    },
    update: { limitAmount: BigInt(limitAmount) },
  });

  revalidateFinance();
  return { ok: true };
}

export async function updateBudget(
  id: string,
  input: unknown,
): Promise<ActionResult> {
  const { user } = await requireUser();
  const parsed = budgetSchema.safeParse(input);
  if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

  const budget = await prisma.budget.findFirst({
    where: { id, userId: user.id },
    select: { id: true, month: true },
  });
  if (!budget) return failure("این بودجه پیدا نشد");

  const duplicate = await prisma.budget.findFirst({
    where: {
      userId: user.id,
      month: budget.month,
      category: parsed.data.category,
      id: { not: budget.id },
    },
    select: { id: true },
  });
  if (duplicate) {
    return failure("برای این دسته در ماه جاری بودجه ثبت شده است؛ همان را ویرایش کنید");
  }

  await prisma.budget.update({
    where: { id: budget.id },
    data: {
      category: parsed.data.category,
      limitAmount: BigInt(parsed.data.limitAmount),
    },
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
