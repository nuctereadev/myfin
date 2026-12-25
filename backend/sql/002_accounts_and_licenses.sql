-- Incremental migration 002: link devices, licenses, refresh tokens, and audit logs to User accounts.
ALTER TABLE control_devices ADD COLUMN IF NOT EXISTS user_id TEXT REFERENCES "user"("id") ON DELETE SET NULL;
ALTER TABLE control_devices ADD COLUMN IF NOT EXISTS deactivated_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_control_devices_user ON control_devices(user_id);

ALTER TABLE control_licenses ADD COLUMN IF NOT EXISTS user_id TEXT REFERENCES "user"("id") ON DELETE CASCADE;
ALTER TABLE control_licenses ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 2;
ALTER TABLE control_licenses ADD COLUMN IF NOT EXISTS token_jti TEXT NOT NULL DEFAULT '';
ALTER TABLE control_licenses ADD COLUMN IF NOT EXISTS deactivated_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_control_licenses_user ON control_licenses(user_id, issued_at DESC);

ALTER TABLE control_audit_logs ADD COLUMN IF NOT EXISTS actor_id TEXT;
ALTER TABLE control_audit_logs ADD COLUMN IF NOT EXISTS account_id TEXT;
ALTER TABLE control_audit_logs ADD COLUMN IF NOT EXISTS resulting_status TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_control_audit_account ON control_audit_logs(account_id, created_at DESC);
