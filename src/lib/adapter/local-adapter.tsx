"use client";

import { useMemo, type ReactNode } from "react";
import {
  createTransaction,
  deleteTransaction,
  getTransactions,
  subscribeTransactions,
  updateTransaction,
} from "@/lib/local/transaction-client";
import { emitLocalChange, getLocalClientStore } from "@/lib/local/client-store";
import { DataAdapterProvider } from "./context";
import type { DataAdapter } from "./types";

const LOCAL_NAME_STORAGE_KEY = "myfin:local-profile-name";

export function readLocalProfileName(): string {
  if (typeof window === "undefined") return "کاربر محلی";
  try {
    const raw = window.localStorage.getItem(LOCAL_NAME_STORAGE_KEY)?.trim();
    return raw || "کاربر محلی";
  } catch {
    return "کاربر محلی";
  }
}

/**
 * Local data adapter: executes reads and writes against on-device encrypted
 * SQLite and pushes live updates through in-memory subscriptions.
 * Never imports Prisma, Better Auth, or Server Actions.
 */
export function LocalAdapterProvider({ children }: { children: ReactNode }) {
  const adapter = useMemo<DataAdapter>(
    () => ({
      mode: "local",
      refresh: () => emitLocalChange("manual"),
      transactions: {
        list: (filters) => getTransactions(filters),
        subscribe: (listener) => subscribeTransactions(listener),
        create: (input, options) => createTransaction(input, options),
        update: (id, input, options) => updateTransaction(id, input, options),
        remove: (id) => deleteTransaction(id),
      },
      payments: {
        create: async (input) => (await getLocalClientStore()).payments.create(input),
        update: async (id, input) => (await getLocalClientStore()).payments.update(id, input),
        remove: async (id) => (await getLocalClientStore()).payments.remove(id),
        pay: async (id, input) => (await getLocalClientStore()).payments.pay(id, input),
        markPaid: async (id) => (await getLocalClientStore()).payments.markPaid(id),
        markUnpaid: async (id) => (await getLocalClientStore()).payments.markUnpaid(id),
        cancel: async (id) => (await getLocalClientStore()).payments.cancel(id),
      },
      goals: {
        create: async (input) => (await getLocalClientStore()).goals.create(input),
        update: async (id, input) => (await getLocalClientStore()).goals.update(id, input),
        remove: async (id) => (await getLocalClientStore()).goals.remove(id),
        setStatus: async (input) => (await getLocalClientStore()).goals.setStatus(input),
        addFunds: async (input) => (await getLocalClientStore()).goals.addFunds(input),
        withdrawFunds: async (input) => (await getLocalClientStore()).goals.withdrawFunds(input),
      },
      budgets: {
        save: async (input) => (await getLocalClientStore()).budgets.save(input),
        update: async (id, input) => (await getLocalClientStore()).budgets.update(id, input),
        transferFunds: async (input) => (await getLocalClientStore()).budgets.transferFunds(input),
        archive: async (id) => (await getLocalClientStore()).budgets.archive(id),
        remove: async (id) => (await getLocalClientStore()).budgets.remove(id),
      },
      categories: {
        create: async (input) => (await getLocalClientStore()).settings.createCategory(input),
        remove: async (id) => (await getLocalClientStore()).settings.deleteCategory(id),
      },
      investments: {
        create: async (input) => (await getLocalClientStore()).investments.create(input),
        update: async (id, input) => (await getLocalClientStore()).investments.update(id, input),
        remove: async (id) => (await getLocalClientStore()).investments.remove(id),
      },
      settings: {
        updatePreferences: async (input) =>
          (await getLocalClientStore()).settings.updatePreferences(input),
        setHideBalance: async (hidden) =>
          (await getLocalClientStore()).settings.setHideBalance(hidden),
        updateThemePreference: async (input) =>
          (await getLocalClientStore()).settings.updateThemePreference(input),
        updateProfile: async (input) => {
          const candidate =
            input && typeof input === "object" && "name" in input
              ? String((input as { name?: unknown }).name ?? "").trim()
              : "";
          if (candidate.length < 2 || candidate.length > 60) {
            return {
              ok: false,
              error: "اطلاعات وارد شده معتبر نیست",
              fieldErrors: { name: "نام نمایشی باید بین ۲ تا ۶۰ کاراکتر باشد" },
            };
          }
          if (typeof window !== "undefined") {
            try {
              window.localStorage.setItem(LOCAL_NAME_STORAGE_KEY, candidate);
            } catch {
              // Ignore storage quota / private mode issues.
            }
          }
          emitLocalChange("profile");
          return { ok: true };
        },
        toggleFeature: async (input) => {
          const res = await (await getLocalClientStore()).settings.setFeatureEnabled(
            input.key,
            input.enabled,
          );
          return res.ok ? { ok: true } : { ok: false, error: res.error };
        },
      },
      wallets: {
        createWallet: async (input) => (await getLocalClientStore()).wallets.createWallet(input),
        updateWallet: async (id, input) =>
          (await getLocalClientStore()).wallets.updateWallet(id, input),
        archiveWallet: async (id) => (await getLocalClientStore()).wallets.archiveWallet(id),
        restoreWallet: async (id) => (await getLocalClientStore()).wallets.restoreWallet(id),
        deleteWallet: async (id) => (await getLocalClientStore()).wallets.deleteWallet(id),
        adoptUnassignedCash: async () =>
          (await getLocalClientStore()).wallets.adoptUnassignedCash(),
        setPrimaryWallet: async (id) => (await getLocalClientStore()).wallets.setPrimaryWallet(id),
        setWalletVisibility: async (id, hidden) =>
          (await getLocalClientStore()).wallets.setWalletVisibility(id, hidden),
        reorderWallets: async (input) =>
          (await getLocalClientStore()).wallets.reorderWallets(input),
        createWalletGroup: async (input) =>
          (await getLocalClientStore()).wallets.createWalletGroup(input),
        updateWalletGroup: async (input) =>
          (await getLocalClientStore()).wallets.updateWalletGroup(input),
        deleteWalletGroup: async (id) =>
          (await getLocalClientStore()).wallets.deleteWalletGroup(id),
        createWalletTransfer: async (input) =>
          (await getLocalClientStore()).wallets.createWalletTransfer(input),
        updateWalletTransfer: async (input) =>
          (await getLocalClientStore()).wallets.updateWalletTransfer(input),
        cancelWalletTransfer: async (id) =>
          (await getLocalClientStore()).wallets.cancelWalletTransfer(id),
        upsertBankAccountProfile: async (input) =>
          (await getLocalClientStore()).wallets.upsertBankAccountProfile(input),
        createBankCard: async (input) =>
          (await getLocalClientStore()).wallets.createBankCard(input),
        updateBankCard: async (input) =>
          (await getLocalClientStore()).wallets.updateBankCard(input),
        archiveBankCard: async (id) => (await getLocalClientStore()).wallets.archiveBankCard(id),
        restoreBankCard: async (id) => (await getLocalClientStore()).wallets.restoreBankCard(id),
        setDefaultBankCard: async (id) =>
          (await getLocalClientStore()).wallets.setDefaultBankCard(id),
        removeDefaultBankCard: async (id) =>
          (await getLocalClientStore()).wallets.removeDefaultBankCard(id),
      },
      debts: {
        createDebt: async (input) => (await getLocalClientStore()).debts.createDebt(input),
        updateDebt: async (id, input) => (await getLocalClientStore()).debts.updateDebt(id, input),
        cancelDebt: async (id) => (await getLocalClientStore()).debts.cancelDebt(id),
        payDebt: async (input) => (await getLocalClientStore()).debts.payDebt(input),
        collectReceivable: async (input) =>
          (await getLocalClientStore()).debts.collectReceivable(input),
        reverseDebtPayment: async (paymentId) =>
          (await getLocalClientStore()).debts.reverseDebtPayment(paymentId),
      },
      reconciliation: {
        record: async (input) => (await getLocalClientStore()).reconciliation.record(input),
        verify: async (id) => (await getLocalClientStore()).reconciliation.verify(id),
        adjust: async (input) => (await getLocalClientStore()).reconciliation.adjust(input),
        reverse: async (input) => (await getLocalClientStore()).reconciliation.reverse(input),
        updateDraft: async (input) =>
          (await getLocalClientStore()).reconciliation.updateDraft(input),
        deleteDraft: async (id) => (await getLocalClientStore()).reconciliation.deleteDraft(id),
        dismiss: async (id) => (await getLocalClientStore()).reconciliation.dismiss(id),
        verifyTransaction: async (input) =>
          (await getLocalClientStore()).reconciliation.verifyTransaction(input),
      },
      tasks: {
        setFeature: async (enabled) => (await getLocalClientStore()).tasks.setFeature(enabled),
        create: async (input) => (await getLocalClientStore()).tasks.create(input),
        update: async (input) => (await getLocalClientStore()).tasks.update(input),
        toggle: async (taskId) => (await getLocalClientStore()).tasks.toggle(taskId),
        remove: async (taskId) => (await getLocalClientStore()).tasks.remove(taskId),
        reschedule: async (taskId, days) =>
          (await getLocalClientStore()).tasks.reschedule(taskId, days),
        duplicate: async (taskId) => (await getLocalClientStore()).tasks.duplicate(taskId),
      },
    }),
    [],
  );

  return <DataAdapterProvider adapter={adapter}>{children}</DataAdapterProvider>;
}
