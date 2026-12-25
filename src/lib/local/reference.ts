import { FEATURES } from "@/lib/feature-defs";
import { currentMonthSlot, monthSlotOf, percentChange } from "@/lib/finance";
import { daysUntil, fa, formatJalali, relativeDueLabel, tehranCalendarDate } from "@/lib/format";
import {
  cashDelta,
  toSafeNumber,
  walletBalance,
  walletRole,
  walletTotals,
  type WalletRole,
} from "@/lib/ledger";
import {
  isTaskDone,
  type TaskKind,
  type TaskRecurrence,
  type TaskStatus,
} from "@/lib/task-defs";
import type { Currency } from "@/lib/currency";
import { getLocalCategoryOptions, type CategoryOption } from "./categories";
import { boolFromDb, moneyFromDb } from "./codec";
import { LOCAL_USER_ID } from "./tables";
import type { SqlDriver, SqlRow } from "./types";
import {
  DEFAULT_TRANSACTION_ENTITLEMENTS,
  type TransactionEntitlements,
} from "./transactions";

const DAY = 86_400_000;

/* -------------------------------------------------------------------------- */
/* DTOs (identical shapes to the server reference readers)                    */
/* -------------------------------------------------------------------------- */

export interface LocalSettings {
  currency: Currency;
  hideBalance: boolean;
  dashboardBalanceMode: string;
  reduceMotion: boolean;
  notifyPayments: boolean;
  notifyWeekly: boolean;
  notifyGoals: boolean;
}

export const DEFAULT_LOCAL_SETTINGS: LocalSettings = {
  currency: "TOMAN",
  hideBalance: false,
  dashboardBalanceMode: "PRIMARY",
  reduceMotion: false,
  notifyPayments: true,
  notifyWeekly: false,
  notifyGoals: true,
};

export interface LocalWalletOption {
  id: string;
  name: string;
  type: string;
  currency: string;
  balance: number;
  isPrimary: boolean;
}

export interface LocalWalletSummary {
  id: string;
  name: string;
  type: string;
  currency: string;
  balance: number;
  isPrimary: boolean;
  archivedAt: number | null;
  role: WalletRole;
}

export interface LocalPrimaryWallet {
  id: string;
  name: string;
  balance: number;
  currency: string;
}

export interface LocalEntitlements extends TransactionEntitlements {
  plan: "FREE" | "PRO";
}

/** Fail-closed default until the signed Pro licence is wired in Phase 6. */
export const DEFAULT_LOCAL_ENTITLEMENTS: LocalEntitlements = {
  plan: "FREE",
  ...DEFAULT_TRANSACTION_ENTITLEMENTS,
};

export interface LocalNotification {
  id: string;
  icon: string;
  text: string;
  time: string;
  tone: "info" | "warn" | "ok";
}

export interface LocalWalletOverview {
  wallets: LocalWalletSummary[];
  walletOptions: LocalWalletOption[];
  unassignedCash: number;
  totalCash: number;
  primaryWallet: LocalPrimaryWallet | null;
  cashBalance: number | null;
}

export interface LocalReferenceSnapshot {
  settings: LocalSettings;
  categories: CategoryOption[];
  wallets: LocalWalletSummary[];
  walletOptions: LocalWalletOption[];
  unassignedCash: number;
  totalCash: number;
  primaryWallet: LocalPrimaryWallet | null;
  cashBalance: number | null;
  features: Record<string, boolean>;
  entitlements: LocalEntitlements;
  notifications: LocalNotification[];
}

export interface LocalReferenceOptions {
  userId?: string;
  now?: Date;
  entitlements?: Partial<LocalEntitlements>;
}

/* -------------------------------------------------------------------------- */
/* Settings                                                                    */
/* -------------------------------------------------------------------------- */

interface SettingsRow extends SqlRow {
  currency: string;
  hideBalance: number;
  dashboardBalanceMode: string;
  reduceMotion: number;
  notifyPayments: number;
  notifyWeekly: number;
  notifyGoals: number;
}

export function mapSettingsRow(row: SettingsRow | undefined): LocalSettings {
  if (!row) return { ...DEFAULT_LOCAL_SETTINGS };
  return {
    currency: row.currency === "RIAL" ? "RIAL" : "TOMAN",
    hideBalance: boolFromDb(row.hideBalance, "hideBalance"),
    dashboardBalanceMode: row.dashboardBalanceMode || "PRIMARY",
    reduceMotion: boolFromDb(row.reduceMotion, "reduceMotion"),
    notifyPayments: boolFromDb(row.notifyPayments, "notifyPayments"),
    notifyWeekly: boolFromDb(row.notifyWeekly, "notifyWeekly"),
    notifyGoals: boolFromDb(row.notifyGoals, "notifyGoals"),
  };
}

export async function getLocalSettings(
  driver: SqlDriver,
  userId = LOCAL_USER_ID,
): Promise<LocalSettings> {
  const rows = await driver.query<SettingsRow>(
    `SELECT "currency", "hideBalance", "dashboardBalanceMode", "reduceMotion",
            "notifyPayments", "notifyWeekly", "notifyGoals"
       FROM "user_settings" WHERE "userId" = ? LIMIT 1`,
    [userId],
  );
  return mapSettingsRow(rows[0]);
}

/** Persists the shell balance-privacy toggle locally (no server action). */
export async function setLocalHideBalance(
  driver: SqlDriver,
  hidden: boolean,
  options: { userId?: string; now?: Date } = {},
): Promise<void> {
  const userId = options.userId ?? LOCAL_USER_ID;
  const now = (options.now ?? new Date()).getTime();
  await driver.execute(
    `INSERT INTO "user_settings" ("id", "userId", "hideBalance", "updatedAt")
     VALUES (?, ?, ?, ?)
     ON CONFLICT("userId") DO UPDATE SET
       "hideBalance" = excluded."hideBalance",
       "updatedAt" = excluded."updatedAt"`,
    [`settings_${userId}`, userId, hidden ? 1 : 0, now],
  );
}

/* -------------------------------------------------------------------------- */
/* Wallets                                                                     */
/* -------------------------------------------------------------------------- */

interface WalletRow extends SqlRow {
  id: string;
  name: string;
  type: string;
  currency: string;
  initialBalance: string;
  isPrimary: number;
  sortOrder: number;
  archivedAt: number | null;
}

interface WalletTxRow extends SqlRow {
  walletId: string | null;
  type: string;
  amount: string;
  affectsCash: number;
}

interface TransferRow extends SqlRow {
  fromWalletId: string;
  toWalletId: string;
  amount: string;
}

/**
 * Local replacement for getWalletOptions / the wallet part of
 * getWalletOverview. Balances use the same BigInt ledger helpers.
 */
export async function getLocalWalletOverview(
  driver: SqlDriver,
  userId = LOCAL_USER_ID,
): Promise<LocalWalletOverview> {
  const [wallets, transactions, transfers] = await Promise.all([
    driver.query<WalletRow>(
      `SELECT "id", "name", "type", "currency", "initialBalance", "isPrimary",
              "sortOrder", "archivedAt"
         FROM "wallet"
        WHERE "userId" = ? AND "deletedAt" IS NULL
        ORDER BY "sortOrder" ASC, "createdAt" ASC`,
      [userId],
    ),
    driver.query<WalletTxRow>(
      `SELECT "walletId", "type", "amount", "affectsCash"
         FROM "transaction"
        WHERE "userId" = ? AND "deletedAt" IS NULL AND "affectsCash" = 1`,
      [userId],
    ),
    driver.query<TransferRow>(
      `SELECT "fromWalletId", "toWalletId", "amount"
         FROM "wallet_transfer"
        WHERE "userId" = ? AND "cancelledAt" IS NULL`,
      [userId],
    ),
  ]);

  const byWallet = new Map<string, WalletTxRow[]>();
  let unassigned = 0n;
  for (const transaction of transactions) {
    const parsed = {
      type: transaction.type,
      amount: moneyFromDb(transaction.amount, "amount"),
      affectsCash: true,
    };
    if (!transaction.walletId) {
      unassigned += cashDelta(parsed);
      continue;
    }
    const list = byWallet.get(transaction.walletId) ?? [];
    list.push({ ...transaction, amount: transaction.amount });
    byWallet.set(transaction.walletId, list);
  }

  const transfersIn = new Map<string, bigint>();
  const transfersOut = new Map<string, bigint>();
  for (const transfer of transfers) {
    const amount = moneyFromDb(transfer.amount, "amount");
    transfersIn.set(transfer.toWalletId, (transfersIn.get(transfer.toWalletId) ?? 0n) + amount);
    transfersOut.set(
      transfer.fromWalletId,
      (transfersOut.get(transfer.fromWalletId) ?? 0n) + amount,
    );
  }

  const mapped = wallets.map((wallet) => {
    const list = (byWallet.get(wallet.id) ?? []).map((row) => ({
      type: row.type,
      amount: moneyFromDb(row.amount, "amount"),
      affectsCash: true,
    }));
    const balance = walletBalance({
      initialBalance: moneyFromDb(wallet.initialBalance, "initialBalance"),
      transactions: list,
      transfersIn: transfersIn.get(wallet.id) ?? 0n,
      transfersOut: transfersOut.get(wallet.id) ?? 0n,
    });
    return {
      summary: {
        id: wallet.id,
        name: wallet.name,
        type: wallet.type,
        currency: wallet.currency,
        balance: toSafeNumber(balance),
        isPrimary: boolFromDb(wallet.isPrimary, "isPrimary"),
        archivedAt: wallet.archivedAt,
        role: walletRole(wallet.type),
      } satisfies LocalWalletSummary,
    };
  });

  const totals = walletTotals(
    mapped.map(({ summary }) => ({
      type: summary.type,
      balance: summary.balance,
      archived: summary.archivedAt !== null,
    })),
    unassigned,
  );

  const summaries = mapped.map((item) => item.summary);
  const active = summaries.filter((wallet) => wallet.archivedAt === null);
  const primary =
    summaries.find((wallet) => wallet.isPrimary && wallet.archivedAt === null) ??
    (unassigned === 0n ? active[0] ?? null : null);
  const primaryWallet: LocalPrimaryWallet | null = primary
    ? {
        id: primary.id,
        name: primary.name,
        balance: primary.balance,
        currency: primary.currency,
      }
    : null;
  const cashBalance = primaryWallet
    ? null
    : unassigned !== 0n
      ? toSafeNumber(unassigned)
      : toSafeNumber(totals.totalCash);

  return {
    wallets: summaries,
    walletOptions: active.map((wallet) => ({
      id: wallet.id,
      name: wallet.name,
      type: wallet.type,
      currency: wallet.currency,
      balance: wallet.balance,
      isPrimary: wallet.isPrimary,
    })),
    unassignedCash: toSafeNumber(unassigned),
    totalCash: toSafeNumber(totals.totalCash),
    primaryWallet,
    cashBalance,
  };
}

export async function getLocalWalletOptions(
  driver: SqlDriver,
  userId = LOCAL_USER_ID,
): Promise<LocalWalletOption[]> {
  return (await getLocalWalletOverview(driver, userId)).walletOptions;
}

/* -------------------------------------------------------------------------- */
/* Feature flags                                                               */
/* -------------------------------------------------------------------------- */

interface FeatureRow extends SqlRow {
  key: string;
  enabled: number;
}

export async function getLocalFeatureKeys(
  driver: SqlDriver,
  userId = LOCAL_USER_ID,
): Promise<Record<string, boolean>> {
  const rows = await driver.query<FeatureRow>(
    `SELECT "key", "enabled" FROM "user_feature" WHERE "userId" = ?`,
    [userId],
  );
  const map: Record<string, boolean> = {};
  for (const feature of FEATURES) map[feature.key] = feature.defaultEnabled;
  for (const row of rows) map[row.key] = boolFromDb(row.enabled, "enabled");
  return map;
}

/* -------------------------------------------------------------------------- */
/* Notifications (local replacement for getNotifications)                      */
/* -------------------------------------------------------------------------- */

const NOTIFICATION_MODULE: Record<string, string> = {
  "pay-late": "reminders",
  "pay-soon": "reminders",
  "goal-": "goals",
  "task-": "tasks",
};

export function notificationEnabled(
  features: Record<string, boolean>,
  id: string,
): boolean {
  for (const [prefix, key] of Object.entries(NOTIFICATION_MODULE)) {
    if (id.startsWith(prefix)) return features[key] !== false;
  }
  return true;
}

interface PaymentReminderRow extends SqlRow {
  id: string;
  title: string;
  dueDate: number;
}

interface GoalReminderRow extends SqlRow {
  id: string;
  title: string;
  targetAmount: string;
  savedAmount: string;
}

interface IncomeRow extends SqlRow {
  amount: string;
}

interface TaskReminderRow extends SqlRow {
  id: string;
  title: string;
  kind: string;
  status: string;
  recurrence: string;
  dueDate: number;
  reminderDays: number;
  targetCount: number | null;
  completedAt: number | null;
}

interface CompletionRow extends SqlRow {
  taskId: string;
  dateKey: string;
}

export async function getLocalNotifications(
  driver: SqlDriver,
  options: LocalReferenceOptions & { settings?: LocalSettings } = {},
): Promise<LocalNotification[]> {
  const userId = options.userId ?? LOCAL_USER_ID;
  const nowDate = options.now ?? new Date();
  const now = tehranCalendarDate(nowDate);
  const current = currentMonthSlot(now);
  const previous = monthSlotOf(new Date(current.startsAt.getTime() - DAY * 2));
  const settings = options.settings ?? (await getLocalSettings(driver, userId));

  const [payments, goals, currentIncome, previousIncome, coveredRows, tasks, completionRows] =
    await Promise.all([
      driver.query<PaymentReminderRow>(
        `SELECT "id", "title", "dueDate" FROM "payment"
          WHERE "userId" = ? AND "paidAt" IS NULL AND "cancelledAt" IS NULL
          ORDER BY "dueDate" ASC LIMIT 8`,
        [userId],
      ),
      driver.query<GoalReminderRow>(
        `SELECT "id", "title", "targetAmount", "savedAmount" FROM "goal"
          WHERE "userId" = ? ORDER BY "updatedAt" DESC LIMIT 5`,
        [userId],
      ),
      driver.query<IncomeRow>(
        `SELECT "amount" FROM "transaction"
          WHERE "userId" = ? AND "deletedAt" IS NULL AND "affectsReports" = 1
            AND "type" = 'INCOME' AND "date" >= ? AND "date" < ?`,
        [userId, current.startsAt.getTime(), current.endsAt.getTime()],
      ),
      driver.query<IncomeRow>(
        `SELECT "amount" FROM "transaction"
          WHERE "userId" = ? AND "deletedAt" IS NULL AND "affectsReports" = 1
            AND "type" = 'INCOME' AND "date" >= ? AND "date" < ?`,
        [userId, previous.startsAt.getTime(), previous.endsAt.getTime()],
      ),
      driver.query<{ count: number }>(
        `SELECT COUNT(*) AS "count" FROM "payment"
          WHERE "userId" = ? AND "paidAt" IS NOT NULL`,
        [userId],
      ),
      driver.query<TaskReminderRow>(
        `SELECT "id", "title", "kind", "status", "recurrence", "dueDate",
                "reminderDays", "targetCount", "completedAt"
           FROM "task"
          WHERE "userId" = ? AND "archivedAt" IS NULL AND "status" = 'OPEN'
            AND "dueDate" IS NOT NULL
          ORDER BY "dueDate" ASC LIMIT 12`,
        [userId],
      ),
      driver.query<CompletionRow>(
        `SELECT "taskId", "dateKey" FROM "task_completion" WHERE "userId" = ?`,
        [userId],
      ),
    ]);

  const completionsByTask = new Map<string, { dateKey: string }[]>();
  for (const row of completionRows) {
    const list = completionsByTask.get(row.taskId) ?? [];
    list.push({ dateKey: row.dateKey });
    completionsByTask.set(row.taskId, list);
  }

  const sumIncome = (rows: IncomeRow[]): bigint => {
    let total = 0n;
    for (const row of rows) total += moneyFromDb(row.amount, "amount");
    return total;
  };

  const items: LocalNotification[] = [];
  if (settings.notifyWeekly) {
    items.push({
      id: "weekly-review",
      icon: "CalendarClock",
      text: "یادآوری هفتگی: درآمد و هزینه‌های این هفته را مرور کن",
      time: "این هفته",
      tone: "info",
    });
  }

  if (settings.notifyPayments) {
    for (const payment of payments) {
      const due = new Date(payment.dueDate);
      const days = daysUntil(due, now);
      if (days < 0) {
        items.push({
          id: `pay-late-${payment.id}`,
          icon: "CalendarClock",
          text: `${payment.title} سررسید گذشته — ${formatJalali(due)}`,
          time: relativeDueLabel(due, now),
          tone: "warn",
        });
      } else if (days <= 7) {
        items.push({
          id: `pay-soon-${payment.id}`,
          icon: "CalendarClock",
          text: `${payment.title} ${relativeDueLabel(due, now)} سررسید می‌شود`,
          time: formatJalali(due),
          tone: "info",
        });
      }
    }
  }

  for (const task of tasks) {
    const due = new Date(task.dueDate);
    const completions = completionsByTask.get(task.id) ?? [];
    const schedule = {
      kind: task.kind as TaskKind,
      recurrence: task.recurrence as TaskRecurrence,
      dueDate: due,
      status: task.status as TaskStatus,
      targetCount: task.targetCount,
      completedAt: task.completedAt === null ? null : new Date(task.completedAt),
    };
    if (isTaskDone(schedule, completions, now)) continue;

    const days = daysUntil(due, now);
    const lead = Math.max(1, task.reminderDays);
    if (days < 0) {
      if (task.recurrence !== "NONE") continue;
      items.push({
        id: `task-late-${task.id}`,
        icon: "ListChecks",
        text: `«${task.title}» ${fa(Math.abs(days))} روز از موعد گذشته است`,
        time: formatJalali(due),
        tone: "warn",
      });
    } else if (days === 0) {
      items.push({
        id: `task-today-${task.id}`,
        icon: "ListChecks",
        text: `«${task.title}» برای امروز است`,
        time: "امروز",
        tone: "info",
      });
    } else if (task.recurrence === "NONE" && days <= lead) {
      items.push({
        id: `task-soon-${task.id}`,
        icon: "ListChecks",
        text: `«${task.title}» ${relativeDueLabel(due, now)} سررسید می‌شود`,
        time: formatJalali(due),
        tone: "info",
      });
    }
  }

  if (settings.notifyGoals) {
    for (const goal of goals) {
      const target = moneyFromDb(goal.targetAmount, "targetAmount");
      const saved = moneyFromDb(goal.savedAmount, "savedAmount");
      if (target > 0n && saved >= target) {
        items.push({
          id: `goal-${goal.id}`,
          icon: "Target",
          text: `هدف «${goal.title}» تکمیل شد`,
          time: "تکمیل شده",
          tone: "ok",
        });
      }
    }
  }

  const incomeNow = Number(sumIncome(currentIncome));
  const incomeBefore = Number(sumIncome(previousIncome));
  if (incomeBefore > 0 && incomeNow > 0) {
    const change = percentChange(incomeNow, incomeBefore);
    if (change !== null && change >= 1) {
      items.push({
        id: "income-growth",
        icon: "TrendingUp",
        text: `درآمد ${current.label} نسبت به ماه قبل ${Math.round(change)}٪ رشد کرده است`,
        time: "این ماه",
        tone: "ok",
      });
    }
  }

  const covered = Number(coveredRows[0]?.count ?? 0);
  if (settings.notifyPayments && items.length === 0 && covered > 0) {
    items.push({
      id: "all-clear",
      icon: "CheckCircle2",
      text: "همه پرداخت‌های ثبت‌شده تسویه شده‌اند",
      time: "امروز",
      tone: "ok",
    });
  }

  return items.slice(0, 6);
}

/* -------------------------------------------------------------------------- */
/* Snapshot                                                                    */
/* -------------------------------------------------------------------------- */

export async function getLocalReferenceSnapshot(
  driver: SqlDriver,
  options: LocalReferenceOptions = {},
): Promise<LocalReferenceSnapshot> {
  const userId = options.userId ?? LOCAL_USER_ID;
  const [settings, categories, walletOverview, features] = await Promise.all([
    getLocalSettings(driver, userId),
    getLocalCategoryOptions(driver, userId),
    getLocalWalletOverview(driver, userId),
    getLocalFeatureKeys(driver, userId),
  ]);
  const notifications = await getLocalNotifications(driver, {
    ...options,
    userId,
    settings,
  });
  return {
    settings,
    categories,
    wallets: walletOverview.wallets,
    walletOptions: walletOverview.walletOptions,
    unassignedCash: walletOverview.unassignedCash,
    totalCash: walletOverview.totalCash,
    primaryWallet: walletOverview.primaryWallet,
    cashBalance: walletOverview.cashBalance,
    features,
    entitlements: { ...DEFAULT_LOCAL_ENTITLEMENTS, ...options.entitlements },
    notifications,
  };
}
