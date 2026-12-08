-- Additive: bank account profiles + bank cards + optional transaction bankCardId.
-- Wallet remains canonical balance container. No data rewrite.
-- Made idempotent so a previously failed deploy can be safely recovered.

DO $$ BEGIN
  CREATE TYPE "BankCardType" AS ENUM ('DEBIT', 'CREDIT', 'PREPAID', 'OTHER');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "bank_account_profile" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "walletId" TEXT NOT NULL,
  "bankName" TEXT NOT NULL,
  "accountHolderName" TEXT,
  "accountNumber" TEXT,
  "iban" TEXT,
  "branchName" TEXT,
  "accountType" TEXT,
  "description" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "bank_account_profile_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "bank_card" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "walletId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "last4" TEXT NOT NULL,
  "cardHolderName" TEXT,
  "expiryMonth" INTEGER,
  "expiryYear" INTEGER,
  "cardType" "BankCardType" NOT NULL DEFAULT 'DEBIT',
  "cardNetwork" TEXT,
  "color" TEXT,
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "isArchived" BOOLEAN NOT NULL DEFAULT false,
  "archivedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "bank_card_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "transaction" ADD COLUMN IF NOT EXISTS "bankCardId" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "bank_account_profile_walletId_key" ON "bank_account_profile"("walletId");
CREATE INDEX IF NOT EXISTS "bank_account_profile_userId_idx" ON "bank_account_profile"("userId");
CREATE INDEX IF NOT EXISTS "bank_card_userId_idx" ON "bank_card"("userId");
CREATE INDEX IF NOT EXISTS "bank_card_walletId_isArchived_idx" ON "bank_card"("walletId", "isArchived");
CREATE INDEX IF NOT EXISTS "bank_card_walletId_isDefault_idx" ON "bank_card"("walletId", "isDefault");
CREATE INDEX IF NOT EXISTS "transaction_userId_bankCardId_idx" ON "transaction"("userId", "bankCardId");

DO $$ BEGIN
  ALTER TABLE "bank_account_profile" ADD CONSTRAINT "bank_account_profile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
  ALTER TABLE "bank_account_profile" ADD CONSTRAINT "bank_account_profile_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "wallet"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
  ALTER TABLE "bank_card" ADD CONSTRAINT "bank_card_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
  ALTER TABLE "bank_card" ADD CONSTRAINT "bank_card_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "wallet"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
  ALTER TABLE "transaction" ADD CONSTRAINT "transaction_bankCardId_fkey" FOREIGN KEY ("bankCardId") REFERENCES "bank_card"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- At most one active default card per wallet (server also enforces transactionally).
CREATE UNIQUE INDEX IF NOT EXISTS "bank_card_one_active_default_per_wallet" ON "bank_card"("walletId") WHERE "isDefault" = true AND "isArchived" = false;
