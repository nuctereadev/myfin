"use client";

import { useMemo, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import * as actions from "@/lib/actions";
import * as proActions from "@/lib/pro-actions";
import * as featureActions from "@/lib/feature-actions";
import * as taskActions from "@/lib/task-actions";
import { DataAdapterProvider } from "./context";
import type { DataAdapter } from "./types";

/**
 * Web data adapter: executes mutations through Next.js Server Actions backed
 * by Prisma/PostgreSQL and refreshes Server Components via router.refresh().
 * Never imports local SQLite or Capacitor modules.
 */
export function WebAdapterProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const adapter = useMemo<DataAdapter>(
    () => ({
      mode: "web",
      refresh: () => router.refresh(),
      signOut: async () => {
        const result = await authClient.signOut();
        return !result.error;
      },
      exportEndpoints: {
        backupUrl: "/api/backup",
        exportUrl: "/api/export",
      },
      transactions: {
        list: async () => {
          throw new Error(
            "Web transactions list is loaded on the server via Server Components",
          );
        },
        subscribe: () => () => {},
        create: (input) => actions.createTransaction(input),
        update: (id, input) => actions.updateTransaction(id, input),
        remove: (id) => actions.deleteTransaction(id),
      },
      payments: {
        create: (input) => actions.createPayment(input),
        update: (id, input) => actions.updatePayment(id, input),
        remove: (id) => actions.deletePayment(id),
        pay: (id, input) => actions.payPayment(id, input),
        markPaid: (id) => actions.markPaymentPaid(id),
        markUnpaid: (id) => actions.markPaymentUnpaid(id),
        cancel: (id) => actions.cancelPayment(id),
      },
      goals: {
        create: (input) => actions.createGoal(input),
        update: (id, input) => actions.updateGoal(id, input),
        remove: (id) => actions.deleteGoal(id),
        setStatus: (input) => actions.setGoalStatus(input),
        addFunds: (input) => actions.addGoalFunds(input),
        withdrawFunds: (input) => actions.withdrawGoalFunds(input),
      },
      budgets: {
        save: (input) => actions.saveBudget(input),
        update: (id, input) => actions.updateBudget(id, input),
        transferFunds: (input) => actions.transferBudgetFunds(input),
        archive: (id) => actions.archiveBudget(id),
        remove: (id) => actions.deleteBudget(id),
      },
      categories: {
        create: (input) => actions.createCategory(input),
        remove: (id) => actions.deleteCategory(id),
      },
      investments: {
        create: (input) => actions.createInvestment(input),
        update: (id, input) => actions.updateInvestment(id, input),
        remove: (id) => actions.deleteInvestment(id),
      },
      settings: {
        updatePreferences: (input) => actions.updatePreferences(input),
        setHideBalance: (hidden) => actions.setHideBalance(hidden),
        updateThemePreference: (input) => actions.updateThemePreference(input),
        updateProfile: (input) => actions.updateProfile(input),
        toggleFeature: async (input) => {
          const result = await featureActions.toggleFeature(input);
          return result.ok
            ? { ok: true }
            : { ok: false, error: result.error ?? "خطا در تغییر وضعیت قابلیت" };
        },
      },
      wallets: {
        createWallet: (input) => proActions.createWallet(input),
        updateWallet: (id, input) => proActions.updateWallet(id, input),
        archiveWallet: (id) => proActions.archiveWallet(id),
        restoreWallet: (id) => proActions.restoreWallet(id),
        deleteWallet: (id) => proActions.deleteWallet(id),
        adoptUnassignedCash: () => proActions.adoptUnassignedCash(),
        setPrimaryWallet: (id) => proActions.setPrimaryWallet(id),
        setWalletVisibility: (id, hidden) => proActions.setWalletVisibility(id, hidden),
        reorderWallets: (input) => proActions.reorderWallets(input),
        createWalletGroup: (input) => proActions.createWalletGroup(input),
        updateWalletGroup: (input) => proActions.updateWalletGroup(input),
        deleteWalletGroup: (id) => proActions.deleteWalletGroup(id),
        createWalletTransfer: (input) => proActions.createWalletTransfer(input),
        updateWalletTransfer: (input) => proActions.updateWalletTransfer(input),
        cancelWalletTransfer: (id) => proActions.cancelWalletTransfer(id),
        upsertBankAccountProfile: (input) => proActions.upsertBankAccountProfile(input),
        createBankCard: (input) => proActions.createBankCard(input),
        updateBankCard: (input) => proActions.updateBankCard(input),
        archiveBankCard: (id) => proActions.archiveBankCard(id),
        restoreBankCard: (id) => proActions.restoreBankCard(id),
        setDefaultBankCard: (id) => proActions.setDefaultBankCard(id),
        removeDefaultBankCard: (id) => proActions.removeDefaultBankCard(id),
      },
      debts: {
        createDebt: (input) => proActions.createDebt(input),
        updateDebt: (id, input) => proActions.updateDebt(id, input),
        cancelDebt: (id) => proActions.cancelDebt(id),
        payDebt: (input) => proActions.payDebt(input),
        collectReceivable: (input) => proActions.collectReceivable(input),
        reverseDebtPayment: (paymentId) => proActions.reverseDebtPayment(paymentId),
      },
      reconciliation: {
        record: (input) => proActions.recordReconciliation(input),
        verify: (id) => proActions.verifyReconciliation(id),
        adjust: (input) => proActions.adjustReconciliation(input),
        reverse: (input) => proActions.reverseReconciliation(input),
        updateDraft: (input) => proActions.updateReconciliationDraft(input),
        deleteDraft: (id) => proActions.deleteReconciliationDraft(id),
        dismiss: (id) => proActions.dismissReconciliation(id),
        verifyTransaction: (input) => proActions.verifyTransaction(input),
      },
      tasks: {
        setFeature: (enabled) => taskActions.setTasksFeature(enabled),
        create: (input) => taskActions.createTask(input),
        update: (input) => taskActions.updateTask(input),
        toggle: (taskId) => taskActions.toggleTask(taskId),
        remove: (taskId) => taskActions.deleteTask(taskId),
        reschedule: (taskId, days) => taskActions.rescheduleTask(taskId, days),
        duplicate: (taskId) => taskActions.duplicateTask(taskId),
      },
    }),
    [router],
  );

  return <DataAdapterProvider adapter={adapter}>{children}</DataAdapterProvider>;
}
