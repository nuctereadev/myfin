-- Additive: lets each user choose whether the dashboard balance card shows
-- the primary wallet or the total of all cash wallets. Existing rows default
-- to the primary wallet.
ALTER TABLE "user_settings"
  ADD COLUMN IF NOT EXISTS "dashboardBalanceMode" TEXT NOT NULL DEFAULT 'PRIMARY';
