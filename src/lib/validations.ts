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

/** Like `money`, but zero is accepted (wallet opening balance etc.). */
const nonNegativeMoney = (message: string) =>
  z
    .any()
    .optional()
    .transform((value, ctx) => {
      if (value === undefined || value === null || value === "") return 0;
      const n = parseAmountInput(value);
      if (!Number.isFinite(n)) {
        ctx.addIssue({ code: "custom", message });
        return z.NEVER;
      }
      if (n < 0) {
        ctx.addIssue({ code: "custom", message: "مبلغ نمی‌تواند منفی باشد" });
        return z.NEVER;
      }
      if (n > MAX_AMOUNT) {
        ctx.addIssue({ code: "custom", message: "مبلغ وارد شده بسیار بزرگ است" });
        return z.NEVER;
      }
      if (!Number.isInteger(n)) {
        ctx.addIssue({ code: "custom", message: "مبلغ را بدون اعشار وارد کنید" });
        return z.NEVER;
      }
      return Math.round(n);
    });

const optionalDate = (label: string) =>
  z
    .string()
    .trim()
    .optional()
    .transform((value, ctx) => {
      if (!value) return undefined;
      if (!parseDateInput(value)) {
        ctx.addIssue({ code: "custom", message: `${label} معتبر نیست` });
        return z.NEVER;
      }
      return value;
    });

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `حداکثر ${max} کاراکتر مجاز است`)
    // Forms commonly send `null` for an untouched optional field; treat it the
    // same as an omitted value instead of failing validation.
    .nullish()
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

export const TRANSACTION_KINDS = [
  "INCOME",
  "EXPENSE",
  "TRANSFER",
  "DEBT_GIVEN",
  "DEBT_RECEIVED",
  "DEBT_REPAYMENT",
  "RECEIVABLE_COLLECTION",
  "THIRD_PARTY_PURCHASE",
  "REFUND",
  "ADJUSTMENT",
] as const;

export const PAYMENT_SOURCES = [
  "OWN_WALLET",
  "THIRD_PARTY",
  "BORROWED",
  "OTHER",
] as const;

export const transactionSchema = z.object({
  title: requiredText("عنوان", 80),
  amount: money("مبلغ را وارد کنید"),
  type: z.enum(["INCOME", "EXPENSE"]),
  category: requiredText("دسته‌بندی", 80),
  date: dateInput("تاریخ"),
  note: optionalText(300),
  /** Pro-only ledger fields; ignored by the Free flow unless supplied. */
  kind: z.enum(TRANSACTION_KINDS).optional(),
  paymentSource: z.enum(PAYMENT_SOURCES).optional(),
  walletId: optionalText(40),
  bankCardId: optionalText(40),
  personName: optionalText(80),
  createDebt: z.boolean().optional(),
});

export const WALLET_TYPE_VALUES = [
  "BANK",
  "CASH",
  "SAVINGS",
  "EMERGENCY",
  "BUSINESS",
  "INVESTMENT",
  "CREDIT_CARD",
  "DIGITAL",
  "OTHER",
  "CUSTOM",
] as const;

const walletColor = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "رنگ معتبر نیست")
  .optional()
  .transform((value) => (value ? value : undefined));

export const walletSchema = z.object({
  name: requiredText("نام کیف پول", 60),
  type: z.enum(WALLET_TYPE_VALUES),
  customType: optionalText(40),
  icon: optionalText(40),
  color: walletColor,
  initialBalance: nonNegativeMoney("موجودی اولیه را وارد کنید"),
  currency: z.enum(["TOMAN", "RIAL"]).optional(),
  description: optionalText(300),
  accountNumber: optionalText(60),
  groupId: optionalText(40),
  isPrimary: z.boolean().optional(),
  isHidden: z.boolean().optional(),
  allowNegative: z.boolean().optional(),
  creditLimit: nonNegativeMoney("سقف اعتبار را وارد کنید"),
  sortOrder: z.coerce.number().int().min(0).max(1_000_000).optional(),
});

export const walletGroupSchema = z.object({
  name: requiredText("نام گروه", 40),
  icon: optionalText(40),
  color: walletColor,
  sortOrder: z.coerce.number().int().min(0).max(1_000_000).optional(),
});

export const walletGroupUpdateSchema = walletGroupSchema.extend({
  id: z.string().min(1),
});

export const walletReorderSchema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(500),
});

export const walletUpdateSchema = walletSchema.extend({
  id: z.string().min(1),
});

export const walletTransferSchema = z.object({
  fromWalletId: z.string().min(1),
  toWalletId: z.string().min(1),
  amount: money("مبلغ انتقال را وارد کنید"),
  date: dateInput("تاریخ"),
  note: optionalText(200),
  reference: optionalText(80),
});

export const walletTransferUpdateSchema = walletTransferSchema.extend({
  id: z.string().min(1),
});

export const debtSchema = z.object({
  type: z.enum(["PAYABLE", "RECEIVABLE"]),
  title: requiredText("عنوان", 80),
  amount: money("مبلغ را وارد کنید"),
  personName: requiredText("نام شخص یا سازمان", 80),
  personType: z.enum(["PERSON", "ORGANIZATION"]).optional(),
  createdDate: dateInput("تاریخ ثبت"),
  dueDate: optionalDate("تاریخ سررسید"),
  description: optionalText(500),
  walletId: optionalText(40),
  attachmentName: optionalText(120),
  attachmentUrl: z
    .string()
    .trim()
    .max(600, "آدرس فایل طولانی است")
    .optional()
    .transform((value) => (value ? value : undefined)),
  cashMovement: z.enum(["NONE", "RECEIVE", "PAY"]).optional(),
  relatedTransactionId: optionalText(40),
});

export const debtUpdateSchema = debtSchema.extend({
  id: z.string().min(1),
});

export const debtPaymentSchema = z.object({
  debtId: z.string().min(1),
  amount: money("مبلغ پرداخت را وارد کنید"),
  date: dateInput("تاریخ پرداخت"),
  walletId: optionalText(40),
  note: optionalText(200),
});

export const reconciliationSchema = z.object({
  walletId: z.string().min(1),
  actualBalance: nonNegativeMoney("موجودی واقعی را وارد کنید"),
  reconciliationDate: optionalDate("تاریخ تطبیق"),
  reason: z
    .enum(
      [
        "UNRECORDED_EXPENSE",
        "UNRECORDED_INCOME",
        "OPENING_BALANCE_CORRECTION",
        "OTHER",
      ],
      { message: "دلیل اصلاح را انتخاب کنید" },
    )
    .optional(),
  note: optionalText(300),
});

export const ADJUSTMENT_REASON_VALUES = [
  "UNRECORDED_EXPENSE",
  "UNRECORDED_INCOME",
  "OPENING_BALANCE_CORRECTION",
  "OTHER",
] as const;

export const ADJUSTMENT_REASON_LABELS: Record<
  (typeof ADJUSTMENT_REASON_VALUES)[number],
  string
> = {
  UNRECORDED_EXPENSE: "هزینه‌ای رخ داده ولی ثبت نشده",
  UNRECORDED_INCOME: "درآمدی رخ داده ولی ثبت نشده",
  OPENING_BALANCE_CORRECTION: "اصلاح موجودی اولیه / اول دوره",
  OTHER: "دلیل دیگر",
};

/**
 * Confirming an adjustment requires the reason and an explicit confirmation.
 * `amount` enables a partial correction: only that much is posted now and the
 * remainder stays visible on the same document.
 */
export const reconciliationAdjustSchema = z
  .object({
    id: z.string().min(1),
    confirm: z.literal(true),
    reason: z.enum(ADJUSTMENT_REASON_VALUES, {
      message: "دلیل اصلاح را انتخاب کنید",
    }),
    /** Raw so an empty field means "adjust the full difference". */
    amount: z.any().optional(),
    /** Required when the difference is large; forces the user to acknowledge. */
    acknowledgeLargeDifference: z.boolean().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.amount === undefined || value.amount === null || value.amount === "") {
      return;
    }
    const n = parseAmountInput(value.amount);
    if (!Number.isFinite(n) || n <= 0) {
      ctx.addIssue({
        code: "custom",
        path: ["amount"],
        message: "مبلغ اصلاح باید بیشتر از صفر باشد",
      });
      return;
    }
    if (!Number.isInteger(n)) {
      ctx.addIssue({
        code: "custom",
        path: ["amount"],
        message: "مبلغ را بدون اعشار وارد کنید",
      });
    }
  });

export const reconciliationReverseSchema = z.object({
  id: z.string().min(1),
  confirm: z.literal(true),
});

/** Editing a reconciliation draft before any adjustment is confirmed. */
export const reconciliationDraftUpdateSchema = z.object({
  id: z.string().min(1),
  actualBalance: nonNegativeMoney("موجودی واقعی را وارد کنید"),
  reconciliationDate: optionalDate("تاریخ تطبیق"),
  reason: z.enum(ADJUSTMENT_REASON_VALUES).optional(),
  note: optionalText(300),
});

/** Deleting a draft document (never allowed once an adjustment exists). */
export const reconciliationDraftDeleteSchema = z.object({
  id: z.string().min(1),
});

/** Accounting-document center search. */
export const documentSearchSchema = z.object({
  number: optionalText(60),
  walletId: optionalText(40),
  reason: z.enum(ADJUSTMENT_REASON_VALUES).optional(),
  status: z
    .enum([
      "PENDING",
      "VERIFIED",
      "ADJUSTED",
      "PARTIALLY_ADJUSTED",
      "DISMISSED",
    ])
    .optional(),
  dateFrom: optionalDate("تاریخ از"),
  dateTo: optionalDate("تاریخ تا"),
  minAmount: nonNegativeMoney("مبلغ حداقل").optional(),
  maxAmount: nonNegativeMoney("مبلغ حداکثر").optional(),
  direction: z.enum(["ALL", "INCREASE", "DECREASE"]).optional(),
});

export const transactionVerifySchema = z.object({
  id: z.string().min(1),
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
    "EXTEND_PRO",
    "REVOKE_PRO",
    "SET_ROLE",
    "DELETE_USER",
  ]),
  role: z.enum(["USER", "ADMIN", "SUPER_ADMIN"]).optional(),
  days: z.coerce.number().int().min(1).max(3650).optional(),
  note: optionalText(200),
});

export const platformSettingsSchema = z.object({
  trialDays: z.coerce.number().int().min(0).max(365),
});

export const investmentSchema = z.object({
  name: requiredText("نام دارایی", 80),
  kind: z.enum(INVESTMENT_KIND_KEYS as [InvestmentKind, ...InvestmentKind[]]),
  amountInvested: money("مبلغ سرمایه‌گذاری را وارد کنید"),
  currentValue: money("ارزش فعلی را وارد کنید"),
  purchasedAt: dateInput("تاریخ خرید"),
  note: optionalText(300),
});

const TASK_PRIORITY_VALUES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
const TASK_RECURRENCE_VALUES = ["NONE", "DAILY", "WEEKLY", "MONTHLY"] as const;

export const taskSchema = z.object({
  title: requiredText("عنوان تسک", 120),
  description: optionalText(500),
  kind: z.enum(["TASK", "GOAL"]).optional(),
  priority: z.enum(TASK_PRIORITY_VALUES).optional(),
  recurrence: z.enum(TASK_RECURRENCE_VALUES).optional(),
  dueDate: optionalDate("تاریخ"),
  dueTime: z
    .string()
    .trim()
    .optional()
    .transform((value, ctx) => {
      if (!value) return undefined;
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
        ctx.addIssue({ code: "custom", message: "ساعت معتبر نیست" });
        return z.NEVER;
      }
      return value;
    }),
  reminderDays: z.coerce.number().int().min(0).max(30).optional(),
  targetCount: z.coerce.number().int().min(1).max(366).optional(),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "رنگ معتبر نیست")
    .optional(),
  tags: z.array(z.string().trim().min(1).max(24)).max(6).optional(),
});

export const taskUpdateSchema = taskSchema.extend({
  id: z.string().min(1),
});

export type TaskInput = z.infer<typeof taskSchema>;

export const preferencesSchema = z.object({
  currency: z.enum(["TOMAN", "RIAL"]),
  hideBalance: z.boolean(),
  dashboardBalanceMode: z.string().trim().min(1).max(64).default("PRIMARY"),
  reduceMotion: z.boolean(),
  notifyPayments: z.boolean(),
  notifyWeekly: z.boolean(),
  notifyGoals: z.boolean(),
});

export const themePreferenceSchema = z.object({
  themeName: z.enum(["ocean", "emerald", "graphite", "teal", "ruby"]).default("ocean"),
  themeMode: z.enum(["light", "dark"]).default("light"),
});

export const profileSchema = z.object({
  name: requiredText("نام", 60),
});



const ibanValue = z
  .string()
  .trim()
  .max(34)
  .optional()
  .transform((v) => (v ? v.replace(/\s+/g, "").toUpperCase() : undefined))
  .refine((v) => !v || /^[A-Z]{2}[0-9A-Z]{2,32}$/.test(v), "شماره شبا معتبر نیست");

export const bankAccountProfileSchema = z.object({
  walletId: z.string().min(1),
  bankName: requiredText("نام بانک", 60),
  accountHolderName: optionalText(80),
  accountNumber: optionalText(40),
  iban: ibanValue,
  branchName: optionalText(60),
  accountType: optionalText(40),
  description: optionalText(300),
});

export const bankCardSchema = z.object({
  walletId: z.string().min(1),
  title: requiredText("نام کارت", 60),
  last4: z.string().trim().regex(/^\d{4}$/, "چهار رقم آخر کارت را وارد کنید"),
  cardHolderName: optionalText(80),
  expiryMonth: z.union([z.coerce.number().int().min(1).max(12), z.literal(""), z.undefined()]).optional().transform((v)=> (v === "" || v === undefined ? undefined : Number(v))),
  expiryYear: z.union([z.coerce.number().int().min(1300).max(1500), z.literal(""), z.undefined()]).optional().transform((v)=> (v === "" || v === undefined ? undefined : Number(v))),
  cardType: z.enum(["DEBIT","CREDIT","PREPAID","OTHER"]).optional(),
  cardNetwork: optionalText(30),
  color: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/,"رنگ معتبر نیست").optional().or(z.literal("")).transform((v)=> v || undefined),
  isDefault: z.boolean().optional(),
});
export const bankCardUpdateSchema = bankCardSchema.extend({ id: z.string().min(1) });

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
