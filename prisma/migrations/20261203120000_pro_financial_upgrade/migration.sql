-- MyFin Pro financial upgrade.
-- Additive migration only: existing transactions, balances and users are kept.
-- Existing rows are backfilled to the legacy meaning (INCOME/EXPENSE, cash and
-- reporting effects enabled), so the Free experience and historical numbers do
-- not change.

-- CreateEnum
CREATE TYPE "TransactionKind" AS ENUM (
  'INCOME',
  'EXPENSE',
  'TRANSFER',
  'DEBT_GIVEN',
  'DEBT_RECEIVED',
  'DEBT_REPAYMENT',
  'RECEIVABLE_COLLECTION',
  'THIRD_PARTY_PURCHASE',
  'REFUND',
  'ADJUSTMENT'
);

-- CreateEnum
CREATE TYPE "PaymentSource" AS ENUM ('OWN_WALLET', 'THIRD_PARTY', 'BORROWED', 'OTHER');

-- CreateEnum
CREATE TYPE "WalletType" AS ENUM ('BANK', 'CASH', 'SAVINGS', 'EMERGENCY', 'OTHER');

-- CreateEnum
CREATE TYPE "DebtType" AS ENUM ('PAYABLE', 'RECEIVABLE');

-- CreateEnum
CREATE TYPE "DebtStatus" AS ENUM ('UNPAID', 'PARTIALLY_PAID', 'PAID', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DebtPersonType" AS ENUM ('PERSON', 'ORGANIZATION');

-- CreateEnum
CREATE TYPE "ReconciliationStatus" AS ENUM ('PENDING', 'VERIFIED', 'ADJUSTED', 'DISMISSED');

-- AlterTable: transaction ledger classification
ALTER TABLE "transaction"
  ADD COLUMN "kind" "TransactionKind" NOT NULL DEFAULT 'EXPENSE',
  ADD COLUMN "paymentSource" "PaymentSource" NOT NULL DEFAULT 'OWN_WALLET',
  ADD COLUMN "walletId" TEXT,
  ADD COLUMN "linkedDebtId" TEXT,
  ADD COLUMN "affectsCash" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "affectsReports" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "verifiedAt" TIMESTAMP(3),
  ADD COLUMN "deletedAt" TIMESTAMP(3);

-- Backfill: historical income rows keep their exact previous meaning.
UPDATE "transaction" SET "kind" = 'INCOME' WHERE "type" = 'INCOME';

-- AlterTable: user-facing financial activity history
ALTER TABLE "audit_log" ADD COLUMN "userId" TEXT;

-- CreateTable
CREATE TABLE "wallet" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "type" "WalletType" NOT NULL DEFAULT 'BANK',
  "currency" "Currency" NOT NULL DEFAULT 'TOMAN',
  "initialBalance" BIGINT NOT NULL DEFAULT 0,
  "description" TEXT,
  "archivedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "wallet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_transfer" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "fromWalletId" TEXT NOT NULL,
  "toWalletId" TEXT NOT NULL,
  "amount" BIGINT NOT NULL,
  "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "wallet_transfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "debt" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "type" "DebtType" NOT NULL,
  "title" TEXT NOT NULL,
  "amount" BIGINT NOT NULL,
  "paidAmount" BIGINT NOT NULL DEFAULT 0,
  "personName" TEXT NOT NULL,
  "personType" "DebtPersonType" NOT NULL DEFAULT 'PERSON',
  "description" TEXT,
  "status" "DebtStatus" NOT NULL DEFAULT 'UNPAID',
  "createdDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "dueDate" TIMESTAMP(3),
  "walletId" TEXT,
  "attachmentName" TEXT,
  "attachmentUrl" TEXT,
  "cancelledAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "debt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "debt_payment" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "debtId" TEXT NOT NULL,
  "amount" BIGINT NOT NULL,
  "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "walletId" TEXT,
  "transactionId" TEXT,
  "note" TEXT,
  "reversedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "debt_payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_reconciliation" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "walletId" TEXT NOT NULL,
  "calculatedBalance" BIGINT NOT NULL,
  "actualBalance" BIGINT NOT NULL,
  "difference" BIGINT NOT NULL,
  "status" "ReconciliationStatus" NOT NULL DEFAULT 'PENDING',
  "note" TEXT,
  "adjustmentTransactionId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "wallet_reconciliation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "transaction_userId_deletedAt_idx" ON "transaction"("userId", "deletedAt");
CREATE INDEX "transaction_userId_walletId_idx" ON "transaction"("userId", "walletId");
CREATE INDEX "transaction_userId_kind_idx" ON "transaction"("userId", "kind");
CREATE INDEX "audit_log_userId_createdAt_idx" ON "audit_log"("userId", "createdAt");
CREATE UNIQUE INDEX "wallet_userId_name_key" ON "wallet"("userId", "name");
CREATE INDEX "wallet_userId_archivedAt_idx" ON "wallet"("userId", "archivedAt");
CREATE INDEX "wallet_transfer_userId_date_idx" ON "wallet_transfer"("userId", "date");
CREATE INDEX "wallet_transfer_fromWalletId_date_idx" ON "wallet_transfer"("fromWalletId", "date");
CREATE INDEX "wallet_transfer_toWalletId_date_idx" ON "wallet_transfer"("toWalletId", "date");
CREATE INDEX "debt_userId_type_status_idx" ON "debt"("userId", "type", "status");
CREATE INDEX "debt_userId_dueDate_idx" ON "debt"("userId", "dueDate");
CREATE INDEX "debt_userId_createdDate_idx" ON "debt"("userId", "createdDate");
CREATE INDEX "debt_payment_debtId_date_idx" ON "debt_payment"("debtId", "date");
CREATE INDEX "debt_payment_userId_date_idx" ON "debt_payment"("userId", "date");
CREATE UNIQUE INDEX "debt_payment_transactionId_key" ON "debt_payment"("transactionId");
CREATE INDEX "wallet_reconciliation_userId_createdAt_idx" ON "wallet_reconciliation"("userId", "createdAt");
CREATE INDEX "wallet_reconciliation_walletId_createdAt_idx" ON "wallet_reconciliation"("walletId", "createdAt");

-- AddForeignKey
ALTER TABLE "transaction" ADD CONSTRAINT "transaction_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "wallet"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "transaction" ADD CONSTRAINT "transaction_linkedDebtId_fkey" FOREIGN KEY ("linkedDebtId") REFERENCES "debt"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "wallet" ADD CONSTRAINT "wallet_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "wallet_transfer" ADD CONSTRAINT "wallet_transfer_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "wallet_transfer" ADD CONSTRAINT "wallet_transfer_fromWalletId_fkey" FOREIGN KEY ("fromWalletId") REFERENCES "wallet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "wallet_transfer" ADD CONSTRAINT "wallet_transfer_toWalletId_fkey" FOREIGN KEY ("toWalletId") REFERENCES "wallet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "debt" ADD CONSTRAINT "debt_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "debt" ADD CONSTRAINT "debt_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "wallet"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "debt_payment" ADD CONSTRAINT "debt_payment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "debt_payment" ADD CONSTRAINT "debt_payment_debtId_fkey" FOREIGN KEY ("debtId") REFERENCES "debt"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "debt_payment" ADD CONSTRAINT "debt_payment_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "wallet"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "debt_payment" ADD CONSTRAINT "debt_payment_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "transaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "wallet_reconciliation" ADD CONSTRAINT "wallet_reconciliation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "wallet_reconciliation" ADD CONSTRAINT "wallet_reconciliation_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "wallet"("id") ON DELETE CASCADE ON UPDATE CASCADE;
