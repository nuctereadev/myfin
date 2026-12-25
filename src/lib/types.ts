import type { TransactionType } from "./constants";

export interface CategoryOption {
  key: string;
  label: string;
  icon: string;
  color: string;
  type: TransactionType;
  custom: boolean;
  excludeFromReports?: boolean;
}

export type RangeKey = "month" | "3m" | "year" | "all";

export interface TransactionFilters {
  q?: string;
  category?: string;
  range?: RangeKey;
  page?: number;
}

export interface TransactionDto {
  id: string;
  title: string;
  amount: number;
  type: "INCOME" | "EXPENSE";
  category: string;
  categoryLabel: string;
  categoryColor: string;
  categoryIcon: string;
  budgetId: string | null;
  date: string;
  /** Moment the transaction was recorded; its local time is the transaction clock. */
  createdAt: string;
  note: string | null;
  kind?: string;
  paymentSource?: string;
  walletName?: string | null;
  affectsCash?: boolean;
  affectsReports?: boolean;
}

export interface TransactionListResult {
  rows: TransactionDto[];
  total: number;
  page: number;
  pageCount: number;
}
