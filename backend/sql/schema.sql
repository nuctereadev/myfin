-- Unified MyFin Identity, Subscription & Control-Plane Schema (Zero Financial Data)
-- Compatible with Web Better Auth / Prisma tables ("user", "session", "account",
-- "verification", "subscription", "subscription_event", "user_settings") when sharing
-- PostgreSQL, or runs standalone on a dedicated control-plane PostgreSQL database.

CREATE TABLE IF NOT EXISTS "user" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "name" TEXT NOT NULL,
  "email" TEXT NOT NULL UNIQUE,
  "emailVerified" BOOLEAN NOT NULL DEFAULT FALSE,
  "image" TEXT,
  "role" TEXT NOT NULL DEFAULT 'USER',
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "session" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "expiresAt" TIMESTAMPTZ NOT NULL,
  "token" TEXT NOT NULL UNIQUE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "userId" TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "session_userId_idx" ON "session"("userId");

CREATE TABLE IF NOT EXISTS "account" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "accountId" TEXT NOT NULL,
  "providerId" TEXT NOT NULL,
  "userId" TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "accessToken" TEXT,
  "refreshToken" TEXT,
  "idToken" TEXT,
  "accessTokenExpiresAt" TIMESTAMPTZ,
  "refreshTokenExpiresAt" TIMESTAMPTZ,
  "scope" TEXT,
  "password" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "account_userId_idx" ON "account"("userId");

CREATE TABLE IF NOT EXISTS "verification" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "identifier" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "verification_identifier_idx" ON "verification"("identifier");

CREATE TABLE IF NOT EXISTS "user_settings" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL UNIQUE REFERENCES "user"("id") ON DELETE CASCADE,
  "currency" TEXT NOT NULL DEFAULT 'TOMAN',
  "hideBalance" BOOLEAN NOT NULL DEFAULT FALSE,
  "dashboardBalanceMode" TEXT NOT NULL DEFAULT 'PRIMARY',
  "reduceMotion" BOOLEAN NOT NULL DEFAULT FALSE,
  "notifyPayments" BOOLEAN NOT NULL DEFAULT TRUE,
  "notifyWeekly" BOOLEAN NOT NULL DEFAULT FALSE,
  "notifyGoals" BOOLEAN NOT NULL DEFAULT TRUE,
  "themeName" TEXT NOT NULL DEFAULT 'ocean',
  "themeMode" TEXT NOT NULL DEFAULT 'light',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "subscription" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "plan" TEXT NOT NULL DEFAULT 'PRO',
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "startsAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "endsAt" TIMESTAMPTZ,
  "source" TEXT NOT NULL DEFAULT 'MANUAL',
  "note" TEXT,
  "createdBy" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "subscription_userId_status_idx" ON "subscription"("userId", "status");

CREATE TABLE IF NOT EXISTS "subscription_event" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "subscriptionId" TEXT,
  "actorId" TEXT,
  "action" TEXT NOT NULL,
  "plan" TEXT NOT NULL,
  "startsAt" TIMESTAMPTZ,
  "endsAt" TIMESTAMPTZ,
  "note" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "subscription_event_userId_createdAt_idx" ON "subscription_event"("userId", "createdAt");

CREATE TABLE IF NOT EXISTS control_devices (
  device_id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES "user"("id") ON DELETE SET NULL,
  label TEXT NOT NULL DEFAULT '',
  platform TEXT NOT NULL DEFAULT 'android',
  app_version TEXT NOT NULL DEFAULT '1.0.0',
  suspended BOOLEAN NOT NULL DEFAULT FALSE,
  suspended_reason TEXT,
  is_owner_permanent BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT NOT NULL DEFAULT '',
  deactivated_at TIMESTAMPTZ,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_control_devices_user ON control_devices(user_id);

CREATE TABLE IF NOT EXISTS control_licenses (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES "user"("id") ON DELETE CASCADE,
  device_id TEXT NOT NULL REFERENCES control_devices(device_id) ON DELETE CASCADE,
  version INTEGER NOT NULL DEFAULT 2,
  token_jti TEXT NOT NULL DEFAULT '',
  plan TEXT NOT NULL CHECK (plan IN ('FREE', 'PRO')),
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'REVOKED', 'EXPIRED', 'SUSPENDED')),
  is_permanent BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ,
  max_offline_days INTEGER NOT NULL DEFAULT 30,
  features_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  limits_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  note TEXT NOT NULL DEFAULT '',
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  deactivated_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_control_licenses_device ON control_licenses(device_id, issued_at DESC);
CREATE INDEX IF NOT EXISTS idx_control_licenses_user ON control_licenses(user_id, issued_at DESC);

CREATE TABLE IF NOT EXISTS control_refresh_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  device_id TEXT NOT NULL DEFAULT '',
  family_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  replaced_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_control_refresh_user ON control_refresh_tokens(user_id, expires_at DESC);
CREATE INDEX IF NOT EXISTS idx_control_refresh_family ON control_refresh_tokens(family_id);

CREATE TABLE IF NOT EXISTS control_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version INTEGER NOT NULL DEFAULT 1,
  min_supported_version TEXT NOT NULL DEFAULT '1.0.0',
  latest_version TEXT NOT NULL DEFAULT '1.0.0',
  maintenance_mode BOOLEAN NOT NULL DEFAULT FALSE,
  ads_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ads_placements_json JSONB NOT NULL DEFAULT '{"dashboardBanner":false,"reportsInterstitial":false,"settingsBanner":false}'::jsonb,
  feature_flags_json JSONB NOT NULL DEFAULT '{"tasks":true,"walletGroups":true,"advancedReports":true,"reconciliation":true,"exports":true}'::jsonb,
  limits_json JSONB NOT NULL DEFAULT '{"freeMaxBudgets":5,"freeMaxGoals":3,"freeHistoryMonths":3}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO control_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS control_audit_logs (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  actor_id TEXT,
  account_id TEXT,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  resulting_status TEXT NOT NULL DEFAULT '',
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_control_audit_created ON control_audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_control_audit_account ON control_audit_logs(account_id, created_at DESC);
