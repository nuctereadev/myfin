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

export interface PaymentsAdapter {
  create(input: unknown): Promise<ActionResult>;
  update(id: string, input: unknown): Promise<ActionResult>;
  remove(id: string): Promise<ActionResult>;
  pay(id: string, input?: unknown): Promise<ActionResult>;
  markPaid(id: string): Promise<ActionResult>;
  markUnpaid(id: string): Promise<ActionResult>;
  cancel(id: string): Promise<ActionResult>;
}

export interface GoalsAdapter {
  create(input: unknown): Promise<ActionResult>;
  update(id: string, input: unknown): Promise<ActionResult>;
  remove(id: string): Promise<ActionResult>;
  setStatus(input: unknown): Promise<ActionResult>;
  addFunds(input: unknown): Promise<ActionResult>;
  withdrawFunds(input: unknown): Promise<ActionResult>;
}

export interface BudgetsAdapter {
  save(input: unknown): Promise<ActionResult>;
  update(id: string, input: unknown): Promise<ActionResult>;
  transferFunds(input: unknown): Promise<ActionResult>;
  archive(id: string): Promise<ActionResult>;
  remove(id: string): Promise<ActionResult>;
}

export interface CategoriesAdapter {
  create(input: unknown): Promise<ActionResult>;
  remove(id: string): Promise<ActionResult>;
}

export interface InvestmentsAdapter {
  create(input: unknown): Promise<ActionResult>;
  update(id: string, input: unknown): Promise<ActionResult>;
  remove(id: string): Promise<ActionResult>;
}

export interface SettingsAdapter {
  updatePreferences(input: unknown): Promise<ActionResult>;
  setHideBalance(hidden: boolean): Promise<ActionResult>;
  updateThemePreference(input: unknown): Promise<ActionResult>;
  updateProfile(input: unknown): Promise<ActionResult>;
  toggleFeature(input: { key: string; enabled: boolean }): Promise<ActionResult>;
}

export interface WalletsAdapter {
  createWallet(input: unknown): Promise<ActionResult>;
  updateWallet(id: string, input: unknown): Promise<ActionResult>;
  archiveWallet(id: string): Promise<ActionResult>;
  restoreWallet(id: string): Promise<ActionResult>;
  deleteWallet(id: string): Promise<ActionResult>;
  adoptUnassignedCash(): Promise<ActionResult>;
  setPrimaryWallet(id: string): Promise<ActionResult>;
  setWalletVisibility(id: string, hidden: boolean): Promise<ActionResult>;
  reorderWallets(input: unknown): Promise<ActionResult>;
  createWalletGroup(input: unknown): Promise<ActionResult>;
  updateWalletGroup(input: unknown): Promise<ActionResult>;
  deleteWalletGroup(id: string): Promise<ActionResult>;
  createWalletTransfer(input: unknown): Promise<ActionResult>;
  updateWalletTransfer(input: unknown): Promise<ActionResult>;
  cancelWalletTransfer(id: string): Promise<ActionResult>;
  upsertBankAccountProfile(input: unknown): Promise<ActionResult>;
  createBankCard(input: unknown): Promise<ActionResult<{ id: string }>>;
  updateBankCard(input: unknown): Promise<ActionResult>;
  archiveBankCard(id: string): Promise<ActionResult>;
  restoreBankCard(id: string): Promise<ActionResult>;
  setDefaultBankCard(id: string): Promise<ActionResult>;
  removeDefaultBankCard(id: string): Promise<ActionResult>;
}

export interface DebtsAdapter {
  createDebt(input: unknown): Promise<ActionResult>;
  updateDebt(id: string, input: unknown): Promise<ActionResult>;
  cancelDebt(id: string): Promise<ActionResult>;
  payDebt(input: unknown): Promise<ActionResult>;
  collectReceivable(input: unknown): Promise<ActionResult>;
  reverseDebtPayment(paymentId: string): Promise<ActionResult>;
}

export interface ReconciliationAdapter {
  record(input: unknown): Promise<ActionResult>;
  verify(id: string): Promise<ActionResult>;
  adjust(input: unknown): Promise<ActionResult>;
  reverse(input: unknown): Promise<ActionResult>;
  updateDraft(input: unknown): Promise<ActionResult>;
  deleteDraft(id: string): Promise<ActionResult>;
  dismiss(id: string): Promise<ActionResult>;
  verifyTransaction(input: unknown): Promise<ActionResult>;
}

export interface TasksAdapter {
  setFeature(enabled: boolean): Promise<ActionResult>;
  create(input: unknown): Promise<ActionResult<{ id: string }>>;
  update(input: unknown): Promise<ActionResult>;
  toggle(taskId: string): Promise<ActionResult<{ done: boolean }>>;
  remove(taskId: string): Promise<ActionResult>;
  reschedule(taskId: string, days: number): Promise<ActionResult>;
  duplicate(taskId: string): Promise<ActionResult<{ id: string }>>;
}

export interface DataAdapter {
  mode: AppMode;
  refresh(): void;
  signOut?: () => Promise<boolean>;
  exportEndpoints?: {
    backupUrl: string;
    exportUrl: string;
  };
  transactions: TransactionsAdapter;
  payments: PaymentsAdapter;
  goals: GoalsAdapter;
  budgets: BudgetsAdapter;
  categories: CategoriesAdapter;
  investments: InvestmentsAdapter;
  settings: SettingsAdapter;
  wallets: WalletsAdapter;
  debts: DebtsAdapter;
  reconciliation: ReconciliationAdapter;
  tasks: TasksAdapter;
}
