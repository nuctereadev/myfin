import { z } from "zod";
import {
  CATEGORY_KEYS,
  EXPENSE_CATEGORIES,
  INVESTMENT_KIND_KEYS,
  type InvestmentKind,
} from "./constants";
import { parseDateInput } from "./format";

const PERSIAN = "۰۱۲۳۴۵۶۷۸۹";
const ARABIC = "٠١٢٣٤٥٦٧٨٩";

/** Accept Persian/Arabic digits and thousand separators from user input. */
export function parseAmountInput(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value !== "string") return Number.NaN;
  const normalized = value
    .trim()
    .replace(/[۰-۹]/g, (d) => String(PERSIAN.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(ARABIC.indexOf(d)))
    .replace(/[٬,\s]/g, "")
    .replace(/٫/g, ".");
  if (normalized === "") return Number.NaN;
  return Number(normalized);
}

const MAX_AMOUNT = 1_000_000_000_000;

const money = (requiredMessage: string) =>
  z
    .any()
    .superRefine((value, ctx) => {
      const n = parseAmountInput(value);
      if (!Number.isFinite(n)) {
        ctx.addIssue({ code: "custom", message: requiredMessage });
        return;
      }
      if (n <= 0) {
        ctx.addIssue({ code: "custom", message: "مبلغ باید بیشتر از صفر باشد" });
        return;
      }
      if (n > MAX_AMOUNT) {
        ctx.addIssue({ code: "custom", message: "مبلغ وارد شده بسیار بزرگ است" });
        return;
      }
      if (!Number.isInteger(n)) {
        ctx.addIssue({ code: "custom", message: "مبلغ را بدون اعشار وارد کنید" });
      }
    })
    .transform((value) => Math.round(parseAmountInput(value)));

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `حداکثر ${max} کاراکتر مجاز است`)
    .optional()
    .transform((value) => (value ? value : undefined));

const requiredText = (label: string, max = 80) =>
  z
    .string()
    .trim()
    .min(1, `${label} را وارد کنید`)
    .max(max, `حداکثر ${max} کاراکتر مجاز است`);

const dateInput = (label: string) =>
  z
    .string()
    .trim()
    .refine((value) => parseDateInput(value) !== null, `${label} را انتخاب کنید`);

export const transactionSchema = z.object({
  title: requiredText("عنوان", 80),
  amount: money("مبلغ را وارد کنید"),
  type: z.enum(["INCOME", "EXPENSE"]),
  category: z.enum(CATEGORY_KEYS as [string, ...string[]]),
  date: dateInput("تاریخ"),
  note: optionalText(300),
});

export const paymentSchema = z.object({
  title: requiredText("عنوان پرداخت", 80),
  amount: money("مبلغ را وارد کنید"),
  dueDate: dateInput("سررسید"),
  kind: z.enum([
    "BILL",
    "DEBT",
    "INSTALLMENT",
    "SUBSCRIPTION",
    "RECEIVABLE",
  ]),
  recurring: z.boolean().optional(),
  note: optionalText(300),
});

export const paymentPaySchema = z.object({
  id: z.string().min(1),
  amount: money("مبلغ پرداخت را وارد کنید"),
  note: optionalText(200),
});

export const goalSchema = z.object({
  title: requiredText("نام هدف", 80),
  targetAmount: money("مبلغ هدف را وارد کنید"),
  targetDate: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value && parseDateInput(value) ? value : undefined)),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "رنگ معتبر نیست")
    .optional(),
  monthlyTarget: z
    .any()
    .optional()
    .transform((value) => {
      if (value === undefined || value === null || value === "") return undefined;
      const parsed = parseAmountInput(value);
      return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : undefined;
    }),
  priority: z.coerce.number().int().min(1).max(3).optional(),
  description: optionalText(500),
});

export const goalFundSchema = z.object({
  goalId: z.string().min(1),
  amount: money("مبلغ را وارد کنید"),
  direction: z.enum(["DEPOSIT", "WITHDRAW"]).optional(),
  note: optionalText(200),
});

export const goalStatusSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["ACTIVE", "COMPLETED", "PAUSED", "ARCHIVED"]),
});

export const budgetSchema = z.object({
  category: requiredText("دسته‌بندی", 60),
  limitAmount: money("سقف بودجه را وارد کنید"),
  allocatedAmount: z
    .any()
    .optional()
    .transform((value) => {
      if (value === undefined || value === null || value === "") return 0;
      const parsed = parseAmountInput(value);
      return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0;
    }),
  periodType: z.enum(["WEEKLY", "MONTHLY", "YEARLY"]).optional(),
  rollover: z.boolean().optional(),
  isRecurring: z.boolean().optional(),
  note: optionalText(300),
});

export const budgetTransferSchema = z.object({
  fromBudgetId: z.string().min(1),
  toBudgetId: z.string().min(1),
  amount: money("مبلغ انتقال را وارد کنید"),
  note: optionalText(200),
});

export const categorySchema = z.object({
  name: requiredText("نام دسته", 40),
  icon: z.string().trim().max(40).optional(),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "رنگ معتبر نیست")
    .optional(),
  type: z.enum(["INCOME", "EXPENSE"]),
});

export const adminUserSchema = z.object({
  userId: z.string().min(1),
  action: z.enum([
    "ACTIVATE",
    "SUSPEND",
    "GRANT_PRO",
    "REVOKE_PRO",
    "SET_ROLE",
  ]),
  role: z.enum(["USER", "ADMIN", "SUPER_ADMIN"]).optional(),
  days: z.coerce.number().int().min(1).max(3650).optional(),
  note: optionalText(200),
});

export const investmentSchema = z.object({
  name: requiredText("نام دارایی", 80),
  kind: z.enum(INVESTMENT_KIND_KEYS as [InvestmentKind, ...InvestmentKind[]]),
  amountInvested: money("مبلغ سرمایه‌گذاری را وارد کنید"),
  currentValue: money("ارزش فعلی را وارد کنید"),
  purchasedAt: dateInput("تاریخ خرید"),
  note: optionalText(300),
});

export const preferencesSchema = z.object({
  currency: z.enum(["TOMAN", "RIAL"]),
  hideBalance: z.boolean(),
  reduceMotion: z.boolean(),
  notifyPayments: z.boolean(),
  notifyWeekly: z.boolean(),
  notifyGoals: z.boolean(),
});

export const profileSchema = z.object({
  name: requiredText("نام", 60),
});

export type TransactionInput = z.infer<typeof transactionSchema>;
export type PaymentInput = z.infer<typeof paymentSchema>;
export type GoalInput = z.infer<typeof goalSchema>;
export type BudgetInput = z.infer<typeof budgetSchema>;
export type InvestmentInput = z.infer<typeof investmentSchema>;
export type PreferencesInput = z.infer<typeof preferencesSchema>;

export interface ActionError {
  ok: false;
  error: string;
  fieldErrors?: Record<string, string>;
}

export type ActionResult<T = unknown> = { ok: true; data?: T } | ActionError;

/** Flatten a ZodError into per-field Persian messages. */
export function fieldErrorsOf(error: z.ZodError): Record<string, string> {
  const result: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (typeof key === "string" && !result[key]) {
      result[key] = issue.message;
    }
  }
  return result;
}
