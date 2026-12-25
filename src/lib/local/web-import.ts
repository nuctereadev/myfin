import type { LocalBackup } from "./backup";
import { LOCAL_BACKUP_FORMAT, LOCAL_BACKUP_FORMAT_VERSION } from "./backup";
import { LOCAL_TABLES, LOCAL_USER_ID } from "./tables";
import type { SqlRow } from "./types";

type JsonRecord = Record<string, unknown>;

function str(value: unknown, fallback = ""): string {
  if (value === null || value === undefined) return fallback;
  return String(value);
}

function optStr(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  return String(value);
}

function moneyStr(value: unknown, fallback = "0"): string {
  if (value === null || value === undefined) return fallback;
  return String(value);
}

function boolInt(value: unknown, defaultTrue = false): number {
  if (value === null || value === undefined) return defaultTrue ? 1 : 0;
  if (typeof value === "number") return value ? 1 : 0;
  return value === true ? 1 : 0;
}

function tsMs(value: unknown, fallbackMs: number): number {
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallbackMs;
}

function optTsMs(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function arr(input: JsonRecord, key: string): JsonRecord[] {
  const value = input[key];
  return Array.isArray(value) ? (value as JsonRecord[]) : [];
}

/**
 * Checks if JSON matches the Web `/api/backup` export format and normalizes
 * all tables into a schema-v1 `LocalBackup` ready for `restoreLocalBackup()`.
 */
export function isWebBackupFormat(input: unknown): input is JsonRecord {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const obj = input as JsonRecord;
  const meta = obj.meta as JsonRecord | undefined;
  return Boolean(meta && meta.app === "myfin" && typeof meta.version === "number");
}

export function normalizeWebBackupToLocal(
  input: unknown,
  schemaVersion = 1,
): LocalBackup {
  if (!isWebBackupFormat(input)) {
    throw new Error("قالب فایل پشتیبان وب معتبر نیست");
  }
  const meta = input.meta as JsonRecord;
  const nowMs = tsMs(meta.exportedAt, Date.now());
  const tables: Record<string, SqlRow[]> = {};
  for (const table of LOCAL_TABLES) {
    tables[table] = [];
  }

  tables.category = arr(input, "categories").map((r) => ({
    id: str(r.id),
    userId: LOCAL_USER_ID,
    name: str(r.name),
    icon: str(r.icon, "MoreHorizontal"),
    color: str(r.color, "#78839B"),
    type: str(r.type, "EXPENSE"),
    createdAt: tsMs(r.createdAt, nowMs),
  }));

  tables.wallet_group = arr(input, "walletGroups").map((r) => ({
    id: str(r.id),
    userId: LOCAL_USER_ID,
    name: str(r.name),
    icon: optStr(r.icon),
    color: optStr(r.color),
    sortOrder: Number(r.sortOrder ?? 0),
    createdAt: tsMs(r.createdAt, nowMs),
    updatedAt: tsMs(r.updatedAt, nowMs),
  }));

  tables.wallet = arr(input, "wallets").map((r) => ({
    id: str(r.id),
    userId: LOCAL_USER_ID,
    name: str(r.name),
    type: str(r.type, "BANK"),
    customType: optStr(r.customType),
    icon: optStr(r.icon),
    color: optStr(r.color),
    currency: str(r.currency, "TOMAN"),
    initialBalance: moneyStr(r.initialBalance),
    description: optStr(r.description),
    accountNumber: optStr(r.accountNumber),
    groupId: optStr(r.groupId),
    isPrimary: boolInt(r.isPrimary),
    isHidden: boolInt(r.isHidden),
    allowNegative: boolInt(r.allowNegative),
    creditLimit: r.creditLimit != null ? moneyStr(r.creditLimit) : null,
    sortOrder: Number(r.sortOrder ?? 0),
    archivedAt: optTsMs(r.archivedAt),
    deletedAt: optTsMs(r.deletedAt),
    createdAt: tsMs(r.createdAt, nowMs),
    updatedAt: tsMs(r.updatedAt, nowMs),
  }));

  tables.wallet_opening_balance = arr(input, "walletOpeningBalances").map((r) => ({
    id: str(r.id),
    userId: LOCAL_USER_ID,
    walletId: str(r.walletId),
    amount: moneyStr(r.amount),
    date: tsMs(r.date, nowMs),
    note: optStr(r.note),
    createdAt: tsMs(r.createdAt, nowMs),
  }));

  tables.bank_account_profile = arr(input, "bankAccountProfiles").map((r) => ({
    id: str(r.id),
    userId: LOCAL_USER_ID,
    walletId: str(r.walletId),
    bankName: str(r.bankName),
    accountHolderName: optStr(r.accountHolderName),
    accountNumber: optStr(r.accountNumber),
    iban: optStr(r.iban),
    branchName: optStr(r.branchName),
    accountType: optStr(r.accountType),
    description: optStr(r.description),
    createdAt: tsMs(r.createdAt, nowMs),
    updatedAt: tsMs(r.updatedAt, nowMs),
  }));

  tables.bank_card = arr(input, "bankCards").map((r) => ({
    id: str(r.id),
    userId: LOCAL_USER_ID,
    walletId: str(r.walletId),
    title: str(r.title),
    last4: str(r.last4),
    cardHolderName: optStr(r.cardHolderName),
    expiryMonth: r.expiryMonth != null ? Number(r.expiryMonth) : null,
    expiryYear: r.expiryYear != null ? Number(r.expiryYear) : null,
    cardType: str(r.cardType, "DEBIT"),
    cardNetwork: optStr(r.cardNetwork),
    color: optStr(r.color),
    isDefault: boolInt(r.isDefault),
    isArchived: boolInt(r.isArchived),
    archivedAt: optTsMs(r.archivedAt),
    createdAt: tsMs(r.createdAt, nowMs),
    updatedAt: tsMs(r.updatedAt, nowMs),
  }));

  tables.budget = arr(input, "budgets").map((r) => ({
    id: str(r.id),
    userId: LOCAL_USER_ID,
    category: str(r.category),
    limitAmount: moneyStr(r.limitAmount),
    allocatedAmount: moneyStr(r.allocatedAmount),
    month: str(r.month),
    periodType: str(r.periodType, "MONTHLY"),
    periodStart: optTsMs(r.periodStart),
    periodEnd: optTsMs(r.periodEnd),
    rollover: boolInt(r.rollover),
    isRecurring: boolInt(r.isRecurring),
    note: optStr(r.note),
    archivedAt: optTsMs(r.archivedAt),
    createdAt: tsMs(r.createdAt, nowMs),
    updatedAt: tsMs(r.updatedAt, nowMs),
  }));

  tables.budget_transfer = arr(input, "budgetTransfers").map((r) => ({
    id: str(r.id),
    userId: LOCAL_USER_ID,
    fromBudgetId: optStr(r.fromBudgetId),
    toBudgetId: optStr(r.toBudgetId),
    amount: moneyStr(r.amount),
    note: optStr(r.note),
    createdAt: tsMs(r.createdAt, nowMs),
  }));

  tables.goal = arr(input, "goals").map((r) => ({
    id: str(r.id),
    userId: LOCAL_USER_ID,
    title: str(r.title),
    targetAmount: moneyStr(r.targetAmount),
    savedAmount: moneyStr(r.savedAmount),
    targetDate: optTsMs(r.targetDate),
    color: str(r.color, "#6D5EF0"),
    status: str(r.status, "ACTIVE"),
    priority: Number(r.priority ?? 2),
    monthlyTarget: r.monthlyTarget != null ? moneyStr(r.monthlyTarget) : null,
    description: optStr(r.description),
    archivedAt: optTsMs(r.archivedAt),
    createdAt: tsMs(r.createdAt, nowMs),
    updatedAt: tsMs(r.updatedAt, nowMs),
  }));

  tables.goal_contribution = arr(input, "goalContributions").map((r) => ({
    id: str(r.id),
    goalId: str(r.goalId),
    userId: LOCAL_USER_ID,
    amount: moneyStr(r.amount),
    direction: str(r.direction, "DEPOSIT"),
    note: optStr(r.note),
    date: tsMs(r.date, nowMs),
    createdAt: tsMs(r.createdAt, nowMs),
  }));

  tables.investment = arr(input, "investments").map((r) => ({
    id: str(r.id),
    userId: LOCAL_USER_ID,
    name: str(r.name),
    kind: str(r.kind, "OTHER"),
    amountInvested: moneyStr(r.amountInvested),
    currentValue: moneyStr(r.currentValue),
    purchasedAt: tsMs(r.purchasedAt, nowMs),
    note: optStr(r.note),
    createdAt: tsMs(r.createdAt, nowMs),
    updatedAt: tsMs(r.updatedAt, nowMs),
  }));

  tables.payment = arr(input, "payments").map((r) => ({
    id: str(r.id),
    userId: LOCAL_USER_ID,
    title: str(r.title),
    amount: moneyStr(r.amount),
    dueDate: tsMs(r.dueDate, nowMs),
    kind: str(r.kind, "BILL"),
    paidAt: optTsMs(r.paidAt),
    paidAmount: moneyStr(r.paidAmount),
    cancelledAt: optTsMs(r.cancelledAt),
    recurring: boolInt(r.recurring),
    note: optStr(r.note),
    createdAt: tsMs(r.createdAt, nowMs),
    updatedAt: tsMs(r.updatedAt, nowMs),
  }));

  tables.debt = arr(input, "debts").map((r) => ({
    id: str(r.id),
    userId: LOCAL_USER_ID,
    type: str(r.type, "PAYABLE"),
    title: str(r.title),
    amount: moneyStr(r.amount),
    paidAmount: moneyStr(r.paidAmount),
    personName: str(r.personName),
    personType: str(r.personType, "PERSON"),
    description: optStr(r.description),
    status: str(r.status, "UNPAID"),
    createdDate: tsMs(r.createdDate, nowMs),
    dueDate: optTsMs(r.dueDate),
    walletId: optStr(r.walletId),
    attachmentName: optStr(r.attachmentName),
    attachmentUrl: optStr(r.attachmentUrl),
    cancelledAt: optTsMs(r.cancelledAt),
    createdAt: tsMs(r.createdAt, nowMs),
    updatedAt: tsMs(r.updatedAt, nowMs),
  }));

  tables.wallet_reconciliation = arr(input, "reconciliations").map((r) => ({
    id: str(r.id),
    userId: LOCAL_USER_ID,
    walletId: str(r.walletId),
    calculatedBalance: moneyStr(r.calculatedBalance),
    actualBalance: moneyStr(r.actualBalance),
    difference: moneyStr(r.difference),
    status: str(r.status, "PENDING"),
    reason: optStr(r.reason),
    adjustedAmount: moneyStr(r.adjustedAmount),
    documentNumber: optStr(r.documentNumber),
    adjustmentTransactionId: optStr(r.adjustmentTransactionId),
    reversalTransactionId: optStr(r.reversalTransactionId),
    reversedAt: optTsMs(r.reversedAt),
    confirmedAt: optTsMs(r.confirmedAt),
    note: optStr(r.note),
    reconciliationDate: optTsMs(r.reconciliationDate),
    createdAt: tsMs(r.createdAt, nowMs),
    updatedAt: tsMs(r.updatedAt, nowMs),
  }));

  tables.transaction = arr(input, "transactions").map((r) => ({
    id: str(r.id),
    userId: LOCAL_USER_ID,
    title: str(r.title),
    amount: moneyStr(r.amount),
    type: str(r.type, "EXPENSE"),
    kind: str(r.kind, str(r.type, "EXPENSE")),
    category: str(r.category, "other"),
    date: tsMs(r.date, nowMs),
    note: optStr(r.note),
    paymentId: optStr(r.paymentId),
    budgetId: optStr(r.budgetId),
    paymentSource: str(r.paymentSource, "OWN_WALLET"),
    walletId: optStr(r.walletId),
    bankCardId: optStr(r.bankCardId),
    linkedDebtId: optStr(r.linkedDebtId),
    affectsCash: boolInt(r.affectsCash, true),
    affectsReports: boolInt(r.affectsReports, true),
    verifiedAt: optTsMs(r.verifiedAt),
    deletedAt: optTsMs(r.deletedAt),
    createdAt: tsMs(r.createdAt, nowMs),
    updatedAt: tsMs(r.updatedAt, nowMs),
  }));

  tables.wallet_transfer = arr(input, "walletTransfers").map((r) => ({
    id: str(r.id),
    userId: LOCAL_USER_ID,
    fromWalletId: str(r.fromWalletId),
    toWalletId: str(r.toWalletId),
    amount: moneyStr(r.amount),
    date: tsMs(r.date, nowMs),
    note: optStr(r.note),
    reference: optStr(r.reference),
    cancelledAt: optTsMs(r.cancelledAt),
    createdAt: tsMs(r.createdAt, nowMs),
  }));

  tables.debt_payment = arr(input, "debtPayments").map((r) => ({
    id: str(r.id),
    userId: LOCAL_USER_ID,
    debtId: str(r.debtId),
    amount: moneyStr(r.amount),
    date: tsMs(r.date, nowMs),
    walletId: optStr(r.walletId),
    transactionId: optStr(r.transactionId),
    note: optStr(r.note),
    reversedAt: optTsMs(r.reversedAt),
    createdAt: tsMs(r.createdAt, nowMs),
  }));

  return {
    format: LOCAL_BACKUP_FORMAT,
    formatVersion: LOCAL_BACKUP_FORMAT_VERSION,
    schemaVersion,
    createdAt: new Date(nowMs).toISOString(),
    tables,
  };
}
