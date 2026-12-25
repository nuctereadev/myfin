import type { Entitlements } from "@/lib/plan-defs";
import { createLocalBackup, restoreLocalBackup } from "./backup";
import { isWebBackupFormat, normalizeWebBackupToLocal } from "./web-import";
import { createLocalBudgetsStore } from "./budgets";
import { createLocalDashboardReportsStore } from "./dashboard-reports";
import { createLocalDebtsStore } from "./debts";
import { resolveLocalEntitlements, type LocalLicenseSnapshot } from "./entitlements";
import { createLocalGoalsStore } from "./goals";
import { createLocalInvestmentsStore } from "./investments";
import { createLocalPaymentsStore } from "./payments";
import { createLocalReconciliationStore } from "./reconciliation";
import { createLocalSettingsStore } from "./settings";
import { getLocalCategoryOptions } from "./categories";
import { getLocalNotifications, type LocalNotification } from "./reference";
import { LOCAL_USER_ID } from "./tables";
import { createLocalTasksStore } from "./tasks";
import { createLocalTransactions } from "./transactions";
import type { SqlDriver } from "./types";
import { createLocalWalletsStore } from "./wallets";

export interface CreateLocalStoreOptions {
  driver: SqlDriver;
  userId?: string;
  now?: () => Date;
  getLicense?: () => Promise<LocalLicenseSnapshot | null> | LocalLicenseSnapshot | null;
  onChange?: (scope: string) => void;
}

/**
 * Composes every offline SQLite financial module around one SqlDriver and one
 * Entitlements resolver so all rules, cross-module links and event notifications
 * stay consistent.
 */
export function createLocalStore(options: CreateLocalStoreOptions) {
  const userId = options.userId ?? LOCAL_USER_ID;
  const now = options.now ?? (() => new Date());
  const onChange = options.onChange ?? (() => {});

  async function getEntitlements(): Promise<Entitlements> {
    const license = options.getLicense ? await options.getLicense() : null;
    return resolveLocalEntitlements(license);
  }

  const base = {
    driver: options.driver,
    userId,
    now,
    getEntitlements,
    onChange,
  };

  const txStore = createLocalTransactions({
    driver: options.driver,
    now,
    onChange: () => onChange("transactions"),
  });

  const settings = createLocalSettingsStore(base);
  const payments = createLocalPaymentsStore(base);
  const goals = createLocalGoalsStore(base);
  const budgets = createLocalBudgetsStore(base);
  const investments = createLocalInvestmentsStore(base);
  const wallets = createLocalWalletsStore(base);
  const debts = createLocalDebtsStore(base);
  const reconciliation = createLocalReconciliationStore(base);
  const tasks = createLocalTasksStore(base);
  const dashboardReports = createLocalDashboardReportsStore({
    driver: options.driver,
    userId,
    now,
  });

  return {
    getEntitlements,
    transactions: {
      list: (filters?: Parameters<typeof txStore.getTransactions>[1]) =>
        txStore.getTransactions(userId, filters),
      create: async (input: unknown) => {
        const ent = await getEntitlements();
        return txStore.createTransaction(input, { entitlements: ent });
      },
      update: async (id: string, input: unknown) => {
        const ent = await getEntitlements();
        return txStore.updateTransaction(id, input, { entitlements: ent });
      },
      remove: (id: string) => txStore.deleteTransaction(id),
    },
    settings,
    payments,
    goals,
    budgets,
    investments,
    wallets,
    debts,
    reconciliation,
    tasks,
    dashboardReports,
    async getShellSnapshot() {
      const [settingsState, categories, walletOverview, featurePrefs, entitlements] =
        await Promise.all([
          settings.getSettings(),
          getLocalCategoryOptions(options.driver, userId),
          wallets.getOverview(),
          settings.getFeaturePreferences(),
          getEntitlements(),
        ]);
      const notifications = await getLocalNotifications(options.driver, {
        userId,
        now: now(),
        settings: settingsState,
      });
      const activeWallets = walletOverview.wallets.filter((w) => !w.archivedAt);
      const primary =
        activeWallets.find((w) => w.isPrimary) ?? activeWallets[0] ?? null;
      const walletOptions = activeWallets.map((w) => ({
        id: w.id,
        name: w.name,
        balance: w.balance,
        isPrimary: w.isPrimary,
      }));
      return {
        settings: settingsState,
        categories,
        walletOptions,
        primaryWallet: primary
          ? {
              id: primary.id,
              name: primary.name,
              balance: primary.balance,
              currency: primary.currency,
            }
          : null,
        cashBalance: activeWallets.length === 0 ? walletOverview.unassignedCash : null,
        features: featurePrefs.enabled as Record<string, boolean>,
        entitlements,
        notifications: notifications as LocalNotification[],
      };
    },
    async exportJsonBackup() {
      return createLocalBackup(options.driver, now());
    },
    async importJsonBackup(backup: unknown) {
      const normalized = isWebBackupFormat(backup)
        ? normalizeWebBackupToLocal(backup, await options.driver.getSchemaVersion())
        : backup;
      const res = await restoreLocalBackup(options.driver, normalized);
      onChange("restore");
      return res;
    },
  };
}

export type LocalStore = ReturnType<typeof createLocalStore>;
