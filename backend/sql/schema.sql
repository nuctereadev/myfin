-- Independent MyFin Control-Plane Schema (Zero Financial Data)
-- Stores ONLY devices, licenses, feature flags, remote config, and admin audit events.

CREATE TABLE IF NOT EXISTS control_devices (
  device_id TEXT PRIMARY KEY,
  label TEXT NOT NULL DEFAULT '',
  platform TEXT NOT NULL DEFAULT 'android',
  app_version TEXT NOT NULL DEFAULT '1.0.0',
  suspended BOOLEAN NOT NULL DEFAULT FALSE,
  suspended_reason TEXT,
  is_owner_permanent BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT NOT NULL DEFAULT '',
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS control_licenses (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL REFERENCES control_devices(device_id) ON DELETE CASCADE,
  plan TEXT NOT NULL CHECK (plan IN ('FREE', 'PRO')),
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'REVOKED', 'EXPIRED', 'SUSPENDED')),
  is_permanent BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ,
  max_offline_days INTEGER NOT NULL DEFAULT 365,
  features_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  limits_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  note TEXT NOT NULL DEFAULT '',
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_control_licenses_device ON control_licenses(device_id, issued_at DESC);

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
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_control_audit_created ON control_audit_logs(created_at DESC);
