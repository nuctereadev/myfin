-- MyFin Pro — advanced multi-wallet ecosystem.
-- Additive migration only. Existing wallets, balances and transactions are kept.
-- The opening-balance backfill is informational: the ledger continues to count
-- Wallet.initialBalance exactly once, so no historical balance changes.

-- Extend wallet templates. New values cannot be used in this transaction, which
-- is fine because the statements below only add columns/tables.
ALTER TYPE "WalletType" ADD VALUE IF NOT EXISTS 'BUSINESS';
ALTER TYPE "WalletType" ADD VALUE IF NOT EXISTS 'INVESTMENT';
ALTER TYPE "WalletType" ADD VALUE IF NOT EXISTS 'CREDIT_CARD';
ALTER TYPE "WalletType" ADD VALUE IF NOT EXISTS 'DIGITAL';
ALTER TYPE "WalletType" ADD VALUE IF NOT EXISTS 'CUSTOM';

-- Wallet configuration and organization.
ALTER TABLE "wallet"
  ADD COLUMN "customType" TEXT,
  ADD COLUMN "icon" TEXT,
  ADD COLUMN "color" TEXT,
  ADD COLUMN "accountNumber" TEXT,
  ADD COLUMN "groupId" TEXT,
  ADD COLUMN "isPrimary" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "isHidden" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "allowNegative" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "creditLimit" BIGINT,
  ADD COLUMN "sortOrder" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "deletedAt" TIMESTAMP(3);

-- Transfer metadata and soft reversal.
ALTER TABLE "wallet_transfer"
  ADD COLUMN "reference" TEXT,
  ADD COLUMN "cancelledAt" TIMESTAMP(3);

-- Reconciliation date for the actual statement snapshot.
ALTER TABLE "wallet_reconciliation"
  ADD COLUMN "reconciliationDate" TIMESTAMP(3);

-- Organizational groups (never own a balance).
CREATE TABLE "wallet_group" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "icon" TEXT,
  "color" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "wallet_group_pkey" PRIMARY KEY ("id")
);

-- Explicit opening-balance initialization entry per wallet.
CREATE TABLE "wallet_opening_balance" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "walletId" TEXT NOT NULL,
  "amount" BIGINT NOT NULL DEFAULT 0,
  "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "wallet_opening_balance_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "wallet_userId_deletedAt_idx" ON "wallet"("userId", "deletedAt");
CREATE INDEX "wallet_userId_groupId_idx" ON "wallet"("userId", "groupId");
CREATE INDEX "wallet_group_userId_idx" ON "wallet_group"("userId");
CREATE UNIQUE INDEX "wallet_group_userId_name_key" ON "wallet_group"("userId", "name");
CREATE UNIQUE INDEX "wallet_opening_balance_walletId_key" ON "wallet_opening_balance"("walletId");
CREATE INDEX "wallet_opening_balance_userId_date_idx" ON "wallet_opening_balance"("userId", "date");
CREATE INDEX "wallet_transfer_userId_cancelledAt_idx" ON "wallet_transfer"("userId", "cancelledAt");

ALTER TABLE "wallet" ADD CONSTRAINT "wallet_groupId_fkey"
  FOREIGN KEY ("groupId") REFERENCES "wallet_group"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "wallet_group" ADD CONSTRAINT "wallet_group_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "wallet_opening_balance" ADD CONSTRAINT "wallet_opening_balance_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "wallet_opening_balance" ADD CONSTRAINT "wallet_opening_balance_walletId_fkey"
  FOREIGN KEY ("walletId") REFERENCES "wallet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill initialization entries for wallets that already exist.
INSERT INTO "wallet_opening_balance"
  ("id", "userId", "walletId", "amount", "date", "note", "createdAt")
SELECT
  'wob_' || md5("id" || clock_timestamp()::text),
  "userId",
  "id",
  "initialBalance",
  "createdAt",
  'موجودی افتتاحیه — ثبت‌شده در مهاجرت اکوسیستم کیف پول',
  "createdAt"
FROM "wallet"
ON CONFLICT ("walletId") DO NOTHING;

-- Give every user a primary wallet (their oldest active non-deleted wallet).
UPDATE "wallet" AS w
SET "isPrimary" = true
WHERE w."id" IN (
  SELECT DISTINCT ON ("userId") "id"
  FROM "wallet"
  WHERE "archivedAt" IS NULL AND "deletedAt" IS NULL
  ORDER BY "userId", "createdAt" ASC
);
