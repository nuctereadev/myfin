-- Recurring budgets must be opt-in: existing budgets keep their current
-- allocation and never auto-renew unless the user asks for it.
ALTER TABLE "budget" ALTER COLUMN "isRecurring" SET DEFAULT false;

UPDATE "budget" SET "isRecurring" = false WHERE "periodStart" IS NULL;

-- Legacy budgets used limitAmount as their spending cap and never reserved
-- cash. Reserve that cap once so old data keeps the same visible behavior
-- without creating any income/expense entry.
UPDATE "budget"
SET "allocatedAmount" = "limitAmount"
WHERE "allocatedAmount" = 0 AND "periodStart" IS NULL;
