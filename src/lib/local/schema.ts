import type { LocalMigration } from "./types";

const TS = "DEFAULT (CAST(strftime('%s','now') AS INTEGER) * 1000)";

/**
 * Version 1 of the offline database. It mirrors the financial and user tables
 * of prisma/schema.prisma:
 *  - BigInt money  -> TEXT (decimal digits, no precision loss)
 *  - DateTime      -> INTEGER (epoch milliseconds)
 *  - Boolean       -> INTEGER (0/1)
 *  - Json / arrays -> TEXT
 *  - enums         -> TEXT
 * Every row belongs to LOCAL_USER_ID ("local").
 */
export const SCHEMA_VERSION = 1;

export const MIGRATIONS: LocalMigration[] = [
  {
    version: 1,
    name: "initial_local_schema",
    statements: [
      `CREATE TABLE "user_settings" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "userId" TEXT NOT NULL DEFAULT 'local' UNIQUE,
        "currency" TEXT NOT NULL DEFAULT 'TOMAN',
        "hideBalance" INTEGER NOT NULL DEFAULT 0,
        "dashboardBalanceMode" TEXT NOT NULL DEFAULT 'PRIMARY',
        "reduceMotion" INTEGER NOT NULL DEFAULT 0,
        "notifyPayments" INTEGER NOT NULL DEFAULT 1,
        "notifyWeekly" INTEGER NOT NULL DEFAULT 0,
        "notifyGoals" INTEGER NOT NULL DEFAULT 1,
        "themeName" TEXT NOT NULL DEFAULT 'ocean',
        "themeMode" TEXT NOT NULL DEFAULT 'light',
        "createdAt" INTEGER NOT NULL ${TS},
        "updatedAt" INTEGER NOT NULL ${TS}
      )`,

      `CREATE TABLE "user_feature" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "userId" TEXT NOT NULL DEFAULT 'local',
        "key" TEXT NOT NULL,
        "enabled" INTEGER NOT NULL DEFAULT 0,
        "createdAt" INTEGER NOT NULL ${TS},
        "updatedAt" INTEGER NOT NULL ${TS},
        UNIQUE ("userId", "key")
      )`,

      `CREATE TABLE "category" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "userId" TEXT NOT NULL DEFAULT 'local',
        "name" TEXT NOT NULL,
        "icon" TEXT NOT NULL DEFAULT 'MoreHorizontal',
        "color" TEXT NOT NULL DEFAULT '#78839B',
        "type" TEXT NOT NULL DEFAULT 'EXPENSE',
        "createdAt" INTEGER NOT NULL ${TS},
        UNIQUE ("userId", "name")
      )`,

      `CREATE TABLE "wallet_group" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "userId" TEXT NOT NULL DEFAULT 'local',
        "name" TEXT NOT NULL,
        "icon" TEXT,
        "color" TEXT,
        "sortOrder" INTEGER NOT NULL DEFAULT 0,
        "createdAt" INTEGER NOT NULL ${TS},
        "updatedAt" INTEGER NOT NULL ${TS},
        UNIQUE ("userId", "name")
      )`,

      `CREATE TABLE "wallet" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "userId" TEXT NOT NULL DEFAULT 'local',
        "name" TEXT NOT NULL,
        "type" TEXT NOT NULL DEFAULT 'BANK',
        "customType" TEXT,
        "icon" TEXT,
        "color" TEXT,
        "currency" TEXT NOT NULL DEFAULT 'TOMAN',
        "initialBalance" TEXT NOT NULL DEFAULT '0',
        "description" TEXT,
        "accountNumber" TEXT,
        "groupId" TEXT REFERENCES "wallet_group"("id") ON DELETE SET NULL,
        "isPrimary" INTEGER NOT NULL DEFAULT 0,
        "isHidden" INTEGER NOT NULL DEFAULT 0,
        "allowNegative" INTEGER NOT NULL DEFAULT 0,
        "creditLimit" TEXT,
        "sortOrder" INTEGER NOT NULL DEFAULT 0,
        "archivedAt" INTEGER,
        "deletedAt" INTEGER,
        "createdAt" INTEGER NOT NULL ${TS},
        "updatedAt" INTEGER NOT NULL ${TS},
        UNIQUE ("userId", "name")
      )`,

      `CREATE TABLE "wallet_opening_balance" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "userId" TEXT NOT NULL DEFAULT 'local',
        "walletId" TEXT NOT NULL UNIQUE REFERENCES "wallet"("id") ON DELETE CASCADE,
        "amount" TEXT NOT NULL DEFAULT '0',
        "date" INTEGER NOT NULL ${TS},
        "note" TEXT,
        "createdAt" INTEGER NOT NULL ${TS}
      )`,

      `CREATE TABLE "bank_account_profile" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "userId" TEXT NOT NULL DEFAULT 'local',
        "walletId" TEXT NOT NULL UNIQUE REFERENCES "wallet"("id") ON DELETE CASCADE,
        "bankName" TEXT NOT NULL,
        "accountHolderName" TEXT,
        "accountNumber" TEXT,
        "iban" TEXT,
        "branchName" TEXT,
        "accountType" TEXT,
        "description" TEXT,
        "createdAt" INTEGER NOT NULL ${TS},
        "updatedAt" INTEGER NOT NULL ${TS}
      )`,

      `CREATE TABLE "bank_card" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "userId" TEXT NOT NULL DEFAULT 'local',
        "walletId" TEXT NOT NULL REFERENCES "wallet"("id") ON DELETE CASCADE,
        "title" TEXT NOT NULL,
        "last4" TEXT NOT NULL,
        "cardHolderName" TEXT,
        "expiryMonth" INTEGER,
        "expiryYear" INTEGER,
        "cardType" TEXT NOT NULL DEFAULT 'DEBIT',
        "cardNetwork" TEXT,
        "color" TEXT,
        "isDefault" INTEGER NOT NULL DEFAULT 0,
        "isArchived" INTEGER NOT NULL DEFAULT 0,
        "archivedAt" INTEGER,
        "createdAt" INTEGER NOT NULL ${TS},
        "updatedAt" INTEGER NOT NULL ${TS}
      )`,

      `CREATE TABLE "budget" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "userId" TEXT NOT NULL DEFAULT 'local',
        "category" TEXT NOT NULL,
        "limitAmount" TEXT NOT NULL,
        "allocatedAmount" TEXT NOT NULL DEFAULT '0',
        "month" TEXT NOT NULL,
        "periodType" TEXT NOT NULL DEFAULT 'MONTHLY',
        "periodStart" INTEGER,
        "periodEnd" INTEGER,
        "rollover" INTEGER NOT NULL DEFAULT 0,
        "isRecurring" INTEGER NOT NULL DEFAULT 0,
        "note" TEXT,
        "archivedAt" INTEGER,
        "createdAt" INTEGER NOT NULL ${TS},
        "updatedAt" INTEGER NOT NULL ${TS},
        UNIQUE ("userId", "category", "month")
      )`,

      `CREATE TABLE "goal" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "userId" TEXT NOT NULL DEFAULT 'local',
        "title" TEXT NOT NULL,
        "targetAmount" TEXT NOT NULL,
        "savedAmount" TEXT NOT NULL DEFAULT '0',
        "targetDate" INTEGER,
        "color" TEXT NOT NULL DEFAULT '#6D5EF0',
        "status" TEXT NOT NULL DEFAULT 'ACTIVE',
        "priority" INTEGER NOT NULL DEFAULT 2,
        "monthlyTarget" TEXT,
        "description" TEXT,
        "archivedAt" INTEGER,
        "createdAt" INTEGER NOT NULL ${TS},
        "updatedAt" INTEGER NOT NULL ${TS}
      )`,

      `CREATE TABLE "investment" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "userId" TEXT NOT NULL DEFAULT 'local',
        "name" TEXT NOT NULL,
        "kind" TEXT NOT NULL DEFAULT 'OTHER',
        "amountInvested" TEXT NOT NULL,
        "currentValue" TEXT NOT NULL,
        "purchasedAt" INTEGER NOT NULL,
        "note" TEXT,
        "createdAt" INTEGER NOT NULL ${TS},
        "updatedAt" INTEGER NOT NULL ${TS}
      )`,

      `CREATE TABLE "task" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "userId" TEXT NOT NULL DEFAULT 'local',
        "title" TEXT NOT NULL,
        "description" TEXT,
        "kind" TEXT NOT NULL DEFAULT 'TASK',
        "status" TEXT NOT NULL DEFAULT 'OPEN',
        "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
        "recurrence" TEXT NOT NULL DEFAULT 'NONE',
        "dueDate" INTEGER,
        "dueTime" TEXT,
        "reminderDays" INTEGER NOT NULL DEFAULT 0,
        "targetCount" INTEGER,
        "color" TEXT,
        "tags" TEXT NOT NULL DEFAULT '[]',
        "completedAt" INTEGER,
        "lastCompletedAt" INTEGER,
        "archivedAt" INTEGER,
        "createdAt" INTEGER NOT NULL ${TS},
        "updatedAt" INTEGER NOT NULL ${TS}
      )`,

      `CREATE TABLE "payment" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "userId" TEXT NOT NULL DEFAULT 'local',
        "title" TEXT NOT NULL,
        "amount" TEXT NOT NULL,
        "dueDate" INTEGER NOT NULL,
        "kind" TEXT NOT NULL DEFAULT 'BILL',
        "paidAt" INTEGER,
        "paidAmount" TEXT NOT NULL DEFAULT '0',
        "cancelledAt" INTEGER,
        "recurring" INTEGER NOT NULL DEFAULT 0,
        "note" TEXT,
        "createdAt" INTEGER NOT NULL ${TS},
        "updatedAt" INTEGER NOT NULL ${TS}
      )`,

      `CREATE TABLE "debt" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "userId" TEXT NOT NULL DEFAULT 'local',
        "type" TEXT NOT NULL,
        "title" TEXT NOT NULL,
        "amount" TEXT NOT NULL,
        "paidAmount" TEXT NOT NULL DEFAULT '0',
        "personName" TEXT NOT NULL,
        "personType" TEXT NOT NULL DEFAULT 'PERSON',
        "description" TEXT,
        "status" TEXT NOT NULL DEFAULT 'UNPAID',
        "createdDate" INTEGER NOT NULL ${TS},
        "dueDate" INTEGER,
        "walletId" TEXT REFERENCES "wallet"("id") ON DELETE SET NULL,
        "attachmentName" TEXT,
        "attachmentUrl" TEXT,
        "cancelledAt" INTEGER,
        "createdAt" INTEGER NOT NULL ${TS},
        "updatedAt" INTEGER NOT NULL ${TS}
      )`,

      `CREATE TABLE "wallet_reconciliation" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "userId" TEXT NOT NULL DEFAULT 'local',
        "walletId" TEXT NOT NULL REFERENCES "wallet"("id") ON DELETE CASCADE,
        "calculatedBalance" TEXT NOT NULL,
        "actualBalance" TEXT NOT NULL,
        "difference" TEXT NOT NULL,
        "status" TEXT NOT NULL DEFAULT 'PENDING',
        "reason" TEXT,
        "adjustedAmount" TEXT NOT NULL DEFAULT '0',
        "documentNumber" TEXT,
        "adjustmentTransactionId" TEXT,
        "reversalTransactionId" TEXT,
        "reversedAt" INTEGER,
        "confirmedAt" INTEGER,
        "note" TEXT,
        "reconciliationDate" INTEGER,
        "createdAt" INTEGER NOT NULL ${TS},
        "updatedAt" INTEGER NOT NULL ${TS},
        UNIQUE ("userId", "documentNumber")
      )`,

      `CREATE TABLE "wallet_document_sequence" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "userId" TEXT NOT NULL DEFAULT 'local',
        "year" INTEGER NOT NULL,
        "lastNumber" INTEGER NOT NULL DEFAULT 0,
        "updatedAt" INTEGER NOT NULL ${TS},
        UNIQUE ("userId", "year")
      )`,

      `CREATE TABLE "transaction" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "userId" TEXT NOT NULL DEFAULT 'local',
        "title" TEXT NOT NULL,
        "amount" TEXT NOT NULL,
        "type" TEXT NOT NULL,
        "kind" TEXT NOT NULL DEFAULT 'EXPENSE',
        "category" TEXT NOT NULL,
        "date" INTEGER NOT NULL,
        "note" TEXT,
        "paymentId" TEXT REFERENCES "payment"("id") ON DELETE SET NULL,
        "budgetId" TEXT REFERENCES "budget"("id") ON DELETE SET NULL,
        "paymentSource" TEXT NOT NULL DEFAULT 'OWN_WALLET',
        "walletId" TEXT REFERENCES "wallet"("id") ON DELETE SET NULL,
        "bankCardId" TEXT REFERENCES "bank_card"("id") ON DELETE SET NULL,
        "linkedDebtId" TEXT REFERENCES "debt"("id") ON DELETE SET NULL,
        "affectsCash" INTEGER NOT NULL DEFAULT 1,
        "affectsReports" INTEGER NOT NULL DEFAULT 1,
        "verifiedAt" INTEGER,
        "deletedAt" INTEGER,
        "createdAt" INTEGER NOT NULL ${TS},
        "updatedAt" INTEGER NOT NULL ${TS}
      )`,

      `CREATE TABLE "wallet_transfer" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "userId" TEXT NOT NULL DEFAULT 'local',
        "fromWalletId" TEXT NOT NULL REFERENCES "wallet"("id") ON DELETE RESTRICT,
        "toWalletId" TEXT NOT NULL REFERENCES "wallet"("id") ON DELETE RESTRICT,
        "amount" TEXT NOT NULL,
        "date" INTEGER NOT NULL ${TS},
        "note" TEXT,
        "reference" TEXT,
        "cancelledAt" INTEGER,
        "createdAt" INTEGER NOT NULL ${TS}
      )`,

      `CREATE TABLE "budget_transfer" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "userId" TEXT NOT NULL DEFAULT 'local',
        "fromBudgetId" TEXT REFERENCES "budget"("id") ON DELETE SET NULL,
        "toBudgetId" TEXT REFERENCES "budget"("id") ON DELETE SET NULL,
        "amount" TEXT NOT NULL,
        "note" TEXT,
        "createdAt" INTEGER NOT NULL ${TS}
      )`,

      `CREATE TABLE "goal_contribution" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "goalId" TEXT NOT NULL REFERENCES "goal"("id") ON DELETE CASCADE,
        "userId" TEXT NOT NULL DEFAULT 'local',
        "amount" TEXT NOT NULL,
        "direction" TEXT NOT NULL DEFAULT 'DEPOSIT',
        "note" TEXT,
        "date" INTEGER NOT NULL ${TS},
        "createdAt" INTEGER NOT NULL ${TS}
      )`,

      `CREATE TABLE "debt_payment" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "userId" TEXT NOT NULL DEFAULT 'local',
        "debtId" TEXT NOT NULL REFERENCES "debt"("id") ON DELETE CASCADE,
        "amount" TEXT NOT NULL,
        "date" INTEGER NOT NULL ${TS},
        "walletId" TEXT REFERENCES "wallet"("id") ON DELETE SET NULL,
        "transactionId" TEXT UNIQUE REFERENCES "transaction"("id") ON DELETE SET NULL,
        "note" TEXT,
        "reversedAt" INTEGER,
        "createdAt" INTEGER NOT NULL ${TS}
      )`,

      `CREATE TABLE "task_completion" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "taskId" TEXT NOT NULL REFERENCES "task"("id") ON DELETE CASCADE,
        "userId" TEXT NOT NULL DEFAULT 'local',
        "dateKey" TEXT NOT NULL,
        "completedAt" INTEGER NOT NULL ${TS},
        UNIQUE ("taskId", "dateKey")
      )`,

      // Indexes (same access paths as the Prisma schema).
      `CREATE INDEX "idx_user_feature_userId" ON "user_feature" ("userId")`,
      `CREATE INDEX "idx_category_userId" ON "category" ("userId")`,
      `CREATE INDEX "idx_wallet_group_userId" ON "wallet_group" ("userId")`,
      `CREATE INDEX "idx_wallet_userId_archivedAt" ON "wallet" ("userId", "archivedAt")`,
      `CREATE INDEX "idx_wallet_userId_deletedAt" ON "wallet" ("userId", "deletedAt")`,
      `CREATE INDEX "idx_wallet_userId_groupId" ON "wallet" ("userId", "groupId")`,
      `CREATE INDEX "idx_wallet_opening_balance_userId_date" ON "wallet_opening_balance" ("userId", "date")`,
      `CREATE INDEX "idx_bank_account_profile_userId" ON "bank_account_profile" ("userId")`,
      `CREATE INDEX "idx_bank_card_userId" ON "bank_card" ("userId")`,
      `CREATE INDEX "idx_bank_card_walletId_isArchived" ON "bank_card" ("walletId", "isArchived")`,
      `CREATE INDEX "idx_bank_card_walletId_isDefault" ON "bank_card" ("walletId", "isDefault")`,
      `CREATE INDEX "idx_budget_userId_month" ON "budget" ("userId", "month")`,
      `CREATE INDEX "idx_goal_userId" ON "goal" ("userId")`,
      `CREATE INDEX "idx_investment_userId_purchasedAt" ON "investment" ("userId", "purchasedAt")`,
      `CREATE INDEX "idx_task_userId_status_dueDate" ON "task" ("userId", "status", "dueDate")`,
      `CREATE INDEX "idx_task_userId_kind" ON "task" ("userId", "kind")`,
      `CREATE INDEX "idx_task_userId_archivedAt" ON "task" ("userId", "archivedAt")`,
      `CREATE INDEX "idx_payment_userId_dueDate" ON "payment" ("userId", "dueDate")`,
      `CREATE INDEX "idx_debt_userId_type_status" ON "debt" ("userId", "type", "status")`,
      `CREATE INDEX "idx_debt_userId_dueDate" ON "debt" ("userId", "dueDate")`,
      `CREATE INDEX "idx_debt_userId_createdDate" ON "debt" ("userId", "createdDate")`,
      `CREATE INDEX "idx_wallet_reconciliation_userId_createdAt" ON "wallet_reconciliation" ("userId", "createdAt")`,
      `CREATE INDEX "idx_wallet_reconciliation_walletId_createdAt" ON "wallet_reconciliation" ("walletId", "createdAt")`,
      `CREATE INDEX "idx_wallet_reconciliation_userId_documentNumber" ON "wallet_reconciliation" ("userId", "documentNumber")`,
      `CREATE INDEX "idx_transaction_userId_date" ON "transaction" ("userId", "date")`,
      `CREATE INDEX "idx_transaction_userId_category" ON "transaction" ("userId", "category")`,
      `CREATE INDEX "idx_transaction_userId_budgetId" ON "transaction" ("userId", "budgetId")`,
      `CREATE INDEX "idx_transaction_userId_deletedAt" ON "transaction" ("userId", "deletedAt")`,
      `CREATE INDEX "idx_transaction_userId_walletId" ON "transaction" ("userId", "walletId")`,
      `CREATE INDEX "idx_transaction_userId_kind" ON "transaction" ("userId", "kind")`,
      `CREATE INDEX "idx_transaction_userId_bankCardId" ON "transaction" ("userId", "bankCardId")`,
      `CREATE INDEX "idx_wallet_transfer_userId_date" ON "wallet_transfer" ("userId", "date")`,
      `CREATE INDEX "idx_wallet_transfer_userId_cancelledAt" ON "wallet_transfer" ("userId", "cancelledAt")`,
      `CREATE INDEX "idx_wallet_transfer_fromWalletId_date" ON "wallet_transfer" ("fromWalletId", "date")`,
      `CREATE INDEX "idx_wallet_transfer_toWalletId_date" ON "wallet_transfer" ("toWalletId", "date")`,
      `CREATE INDEX "idx_budget_transfer_userId_createdAt" ON "budget_transfer" ("userId", "createdAt")`,
      `CREATE INDEX "idx_goal_contribution_goalId_date" ON "goal_contribution" ("goalId", "date")`,
      `CREATE INDEX "idx_goal_contribution_userId_date" ON "goal_contribution" ("userId", "date")`,
      `CREATE INDEX "idx_debt_payment_debtId_date" ON "debt_payment" ("debtId", "date")`,
      `CREATE INDEX "idx_debt_payment_userId_date" ON "debt_payment" ("userId", "date")`,
      `CREATE INDEX "idx_task_completion_userId_dateKey" ON "task_completion" ("userId", "dateKey")`,
    ],
  },
];
