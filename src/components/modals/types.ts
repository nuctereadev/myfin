import type { ActionResult } from "@/lib/validations";

export interface TransactionFormData {
  id: string;
  title: string;
  amount: number;
  type: "INCOME" | "EXPENSE";
  category: string;
  date: string;
  note: string | null;
  kind?: string | null;
  paymentSource?: string | null;
  walletId?: string | null;
  personName?: string | null;
  affectsCash?: boolean;
}

export interface TransactionDetailData {
  id: string;
  title: string;
  amount: number;
  type: "INCOME" | "EXPENSE";
  category: string;
  date: string;
  createdAt: string;
  note: string | null;
  walletName?: string | null;
}

export type PaymentKindValue =
  | "BILL"
  | "DEBT"
  | "INSTALLMENT"
  | "SUBSCRIPTION"
  | "RECEIVABLE";

export interface PaymentFormData {
  id: string;
  title: string;
  amount: number;
  dueDate: string;
  kind: PaymentKindValue;
  recurring: boolean;
  note: string | null;
}

export interface PayPaymentFormData {
  id: string;
  title: string;
  amount: number;
  paidAmount: number;
  remaining: number;
}

export interface GoalFormData {
  id: string;
  title: string;
  targetAmount: number;
  targetDate: string | null;
  color: string;
  monthlyTarget: number | null;
  priority: number;
  description: string | null;
}

export interface FundFormData {
  goalId: string;
  title: string;
  remaining: number;
  saved?: number;
  direction?: "DEPOSIT" | "WITHDRAW";
}

export type BudgetPeriodValue = "WEEKLY" | "MONTHLY" | "YEARLY";

export interface BudgetFormData {
  id: string;
  category: string;
  limitAmount: number;
  allocatedAmount: number;
  periodType: BudgetPeriodValue;
  rollover: boolean;
  isRecurring: boolean;
  note: string | null;
}

export interface InvestmentFormData {
  id: string;
  name: string;
  kind: "GOLD" | "STOCK" | "CRYPTO" | "DEPOSIT" | "OTHER";
  amountInvested: number;
  currentValue: number;
  purchasedAt: string;
  note: string | null;
}

export interface DeleteFormData {
  title: string;
  message: string;
  run: () => Promise<ActionResult>;
  /** Local writes refresh from SQLite; no server refresh is needed. */
  local?: boolean;
}

export interface TransferFormData {
  fromBudgetId: string;
  budgets: { id: string; label: string; remaining: number }[];
}

export interface CategoryFormState {
  type: "INCOME" | "EXPENSE";
}

export type ModalState =
  | { kind: "transaction"; data?: TransactionFormData; presetWalletId?: string }
  | { kind: "transactionDetail"; data: TransactionDetailData }
  | { kind: "payment"; data?: PaymentFormData }
  | { kind: "pay"; data: PayPaymentFormData }
  | { kind: "goal"; data?: GoalFormData }
  | { kind: "fund"; data: FundFormData }
  | { kind: "withdraw"; data: FundFormData }
  | { kind: "budget"; data?: BudgetFormData }
  | { kind: "transfer"; data: TransferFormData }
  | { kind: "category" }
  | { kind: "investment"; data?: InvestmentFormData }
  | { kind: "delete"; data: DeleteFormData };

export const MODAL_TITLES: Record<ModalState["kind"], string> = {
  transaction: "ثبت تراکنش",
  transactionDetail: "جزئیات تراکنش",
  payment: "ثبت پرداخت",
  pay: "پرداخت قسط",
  goal: "هدف مالی جدید",
  fund: "ثبت پس‌انداز",
  withdraw: "برداشت از هدف",
  budget: "بودجه ماهانه",
  transfer: "انتقال بین بودجه‌ها",
  category: "دسته‌بندی سفارشی",
  investment: "سرمایه‌گذاری جدید",
  delete: "تأیید حذف",
};
