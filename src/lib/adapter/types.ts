import type { ActionResult } from "@/lib/validations";
import type { TransactionFilters, TransactionListResult } from "@/lib/types";

export type AppMode = "web" | "local";

export interface TransactionCallOptions {
  entitlements?: {
    advancedTransactionTypes: boolean;
    multipleWallets: boolean;
    thirdPartyPurchases: boolean;
  };
}

export interface TransactionsAdapter {
  list(filters?: TransactionFilters): Promise<TransactionListResult>;
  subscribe(listener: () => void): () => void;
  create(input: unknown, options?: TransactionCallOptions): Promise<ActionResult>;
  update(
    id: string,
    input: unknown,
    options?: TransactionCallOptions,
  ): Promise<ActionResult>;
  remove(id: string): Promise<ActionResult>;
}

export interface DataAdapter {
  mode: AppMode;
  transactions: TransactionsAdapter;
}
