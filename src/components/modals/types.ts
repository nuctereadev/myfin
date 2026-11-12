import type { ActionResult } from "@/lib/validations";

export interface TransactionFormData {
  id: string;
  title: string;
  amount: number;
  type: "INCOME" | "EXPENSE";
  category: string;
  date: string;
  note: string | null;
}

export interface PaymentFormData {
  id: string;
  title: string;
  amount: number;
  dueDate: string;
  kind: "BILL" | "DEBT";
  note: string | null;
}

export interface GoalFormData {
  id: string;
  title: string;
  targetAmount: number;
  targetDate: string | null;
  color: string;
}

export interface FundFormData {
  goalId: string;
  title: string;
  remaining: number;
}

export interface BudgetFormData {
  id: string;
  category: string;
  limitAmount: number;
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
}

export type ModalState =
  | { kind: "transaction"; data?: TransactionFormData }
  | { kind: "payment"; data?: PaymentFormData }
  | { kind: "goal"; data?: GoalFormData }
  | { kind: "fund"; data: FundFormData }
  | { kind: "budget"; data?: BudgetFormData }
  | { kind: "investment"; data?: InvestmentFormData }
  | { kind: "delete"; data: DeleteFormData };

export const MODAL_TITLES: Record<ModalState["kind"], string> = {
  transaction: "ثبت تراکنش",
  payment: "ثبت پرداخت",
  goal: "هدف مالی جدید",
  fund: "ثبت پس‌انداز",
  budget: "بودجه ماهانه",
  investment: "سرمایه‌گذاری جدید",
  delete: "تأیید حذف",
};
