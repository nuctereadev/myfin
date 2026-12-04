-- AlterEnum
ALTER TYPE "ReconciliationStatus" ADD VALUE IF NOT EXISTS 'PARTIALLY_ADJUSTED';

-- CreateEnum
CREATE TYPE "AdjustmentReason" AS ENUM ('UNRECORDED_EXPENSE', 'UNRECORDED_INCOME', 'OPENING_BALANCE_CORRECTION', 'OTHER');

-- AlterTable: MiAD accounting-document fields on the reconciliation document
ALTER TABLE "wallet_reconciliation" ADD COLUMN     "reason" "AdjustmentReason",
ADD COLUMN     "adjustedAmount" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "documentNumber" TEXT,
ADD COLUMN     "reversalTransactionId" TEXT,
ADD COLUMN     "reversedAt" TIMESTAMP(3),
ADD COLUMN     "confirmedAt" TIMESTAMP(3),
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateIndex
CREATE UNIQUE INDEX "wallet_reconciliation_userId_documentNumber_key" ON "wallet_reconciliation"("userId", "documentNumber");

-- CreateIndex
CREATE INDEX "wallet_reconciliation_userId_documentNumber_idx" ON "wallet_reconciliation"("userId", "documentNumber");

-- CreateTable
CREATE TABLE "wallet_document_sequence" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "lastNumber" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wallet_document_sequence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "wallet_document_sequence_userId_year_key" ON "wallet_document_sequence"("userId", "year");

-- AddForeignKey
ALTER TABLE "wallet_document_sequence" ADD CONSTRAINT "wallet_document_sequence_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
