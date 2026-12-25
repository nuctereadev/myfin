// src/index.ts
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { Pool } from "pg";

// src/crypto.ts
import {
  createHash,
  createHmac,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  timingSafeEqual,
  verify
} from "node:crypto";
function canonicalStringify(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalStringify(item)).join(",")}]`;
  }
  const obj = value;
  const keys = Object.keys(obj).filter((key) => obj[key] !== void 0).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalStringify(obj[key])}`).join(",")}}`;
}
var ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
var Ed25519Signer = class {
  privateKey;
  publicKey;
  publicKeyHex;
  constructor(privateKeyPem, expectedPublicKeyHex) {
    this.privateKey = createPrivateKey(privateKeyPem);
    const derivedPub = createPublicKey(this.privateKey);
    const spki = derivedPub.export({ format: "der", type: "spki" });
    const rawHex = spki.subarray(spki.length - 32).toString("hex");
    if (expectedPublicKeyHex && expectedPublicKeyHex.toLowerCase() !== rawHex.toLowerCase()) {
      throw new Error("ED25519_PUBLIC_KEY_HEX does not match private key");
    }
    this.publicKey = derivedPub;
    this.publicKeyHex = rawHex;
  }
  signPayload(payload) {
    const canonical = canonicalStringify(payload);
    const bytes = Buffer.from(canonical, "utf8");
    const sigBytes = sign(null, bytes, this.privateKey);
    const sig = sigBytes.toString("base64url");
    const encodedPayload = bytes.toString("base64url");
    return {
      payload,
      sig,
      publicKeyHex: this.publicKeyHex,
      token: `MYFIN1.${encodedPayload}.${sig}`
    };
  }
  verifyEnvelope(envelope) {
    const bytes = Buffer.from(canonicalStringify(envelope.payload), "utf8");
    const sigBytes = Buffer.from(envelope.sig, "base64url");
    if (sigBytes.length !== 64) return false;
    return verify(null, bytes, this.publicKey, sigBytes);
  }
};
function createAdminSessionCookie(secret, options = 43200) {
  const opts = typeof options === "number" ? { actorId: "admin", role: "SUPER_ADMIN", ttlSeconds: options } : {
    actorId: options.actorId ?? "admin",
    role: options.role ?? "SUPER_ADMIN",
    ttlSeconds: options.ttlSeconds ?? 43200
  };
  const exp = Math.floor(Date.now() / 1e3) + opts.ttlSeconds;
  const payload = Buffer.from(
    JSON.stringify({ role: opts.role, actorId: opts.actorId, exp })
  ).toString("base64url");
  const mac = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${mac}`;
}
function verifyAdminSessionCookie(cookieValue, secret) {
  if (!cookieValue) return null;
  const parts = cookieValue.split(".");
  if (parts.length !== 2) return null;
  const [payload, mac] = parts;
  if (!payload || !mac) return null;
  const expected = createHmac("sha256", secret).update(payload).digest("base64url");
  const a = Buffer.from(mac, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    const validRole = decoded.role === "admin" || decoded.role === "ADMIN" || decoded.role === "SUPER_ADMIN";
    if (validRole && typeof decoded.exp === "number" && decoded.exp > Math.floor(Date.now() / 1e3)) {
      return {
        role: decoded.role ?? "ADMIN",
        actorId: decoded.actorId ?? "admin"
      };
    }
    return null;
  } catch {
    return null;
  }
}
function safeTokenCompare(provided, expected) {
  if (!expected) return false;
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

// src/repo.ts
import { randomUUID as randomUUID2 } from "node:crypto";

// src/sql-embedded.ts
var SCHEMA_SQL = `-- Unified MyFin Identity, Subscription & Control-Plane Schema (Zero Financial Data)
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
`;
var MIGRATION_SQL = `-- Incremental migration 002: link devices, licenses, refresh tokens, and audit logs to User accounts.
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
`;

// src/auth-crypto.ts
import {
  createHash as createHash2,
  createHmac as createHmac2,
  randomBytes,
  randomInt,
  randomUUID,
  scrypt,
  timingSafeEqual as timingSafeEqual2
} from "node:crypto";
var SCRYPT_N = 16384;
var SCRYPT_R = 16;
var SCRYPT_P = 1;
var SCRYPT_DKLEN = 64;
var SCRYPT_MAXMEM = 128 * SCRYPT_N * SCRYPT_R * 2;
function deriveScryptKey(password, saltHex) {
  return new Promise((resolve, reject) => {
    scrypt(
      password.normalize("NFKC"),
      saltHex,
      SCRYPT_DKLEN,
      { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: SCRYPT_MAXMEM },
      (err, key) => {
        if (err) reject(err);
        else resolve(key);
      }
    );
  });
}
async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const derived = await deriveScryptKey(password, salt);
  return `${salt}:${derived.toString("hex")}`;
}
async function verifyPassword(storedHash, password) {
  const parts = storedHash.split(":");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  const [salt, keyHex] = parts;
  let expected;
  try {
    expected = Buffer.from(keyHex, "hex");
  } catch {
    return false;
  }
  if (expected.length === 0) return false;
  const derived = await deriveScryptKey(password, salt);
  return derived.length === expected.length && timingSafeEqual2(derived, expected);
}
function issueAccessToken(input, secret, nowMs = Date.now()) {
  const ttl = input.ttlSeconds ?? 900;
  const iat = Math.floor(nowMs / 1e3);
  const exp = iat + ttl;
  const claims = {
    v: 1,
    sub: input.userId,
    email: input.email,
    role: input.role,
    deviceId: input.deviceId,
    jti: randomUUID(),
    iat,
    exp
  };
  const payload = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
  const sig = createHmac2("sha256", secret).update(payload).digest("base64url");
  return {
    token: `mfa1.${payload}.${sig}`,
    expiresAt: new Date(exp * 1e3).toISOString()
  };
}
function verifyAccessToken(token, secret, nowMs = Date.now()) {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "mfa1" || !parts[1] || !parts[2]) {
    return null;
  }
  const expectedSig = createHmac2("sha256", secret).update(parts[1]).digest("base64url");
  const a = Buffer.from(parts[2], "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !timingSafeEqual2(a, b)) return null;
  try {
    const claims = JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8")
    );
    if (claims.v !== 1 || typeof claims.sub !== "string" || typeof claims.email !== "string" || typeof claims.exp !== "number") {
      return null;
    }
    if (claims.exp <= Math.floor(nowMs / 1e3)) return null;
    return claims;
  } catch {
    return null;
  }
}
function generateRefreshToken() {
  const raw = `mfr1.${randomBytes(32).toString("base64url")}`;
  return { raw, hash: hashOpaqueSecret(raw) };
}
function hashOpaqueSecret(secret) {
  return createHash2("sha256").update(secret, "utf8").digest("hex");
}
function generateOtpCode() {
  const code = String(randomInt(1e5, 1e6));
  return { code, hash: hashOpaqueSecret(code) };
}
var SlidingRateLimiter = class {
  buckets = /* @__PURE__ */ new Map();
  check(key, maxRequests, windowMs, nowMs = Date.now()) {
    const cutoff = nowMs - windowMs;
    const list = (this.buckets.get(key) ?? []).filter((t) => t > cutoff);
    if (list.length >= maxRequests) {
      this.buckets.set(key, list);
      return false;
    }
    list.push(nowMs);
    this.buckets.set(key, list);
    if (this.buckets.size > 1e4) {
      for (const [k, v] of this.buckets.entries()) {
        if (v.length === 0 || v[v.length - 1] <= cutoff) {
          this.buckets.delete(k);
        }
      }
    }
    return true;
  }
};
var defaultEmailDispatcher = {
  async sendVerificationCode({ to, name, code }) {
    const apiKey = process.env.RESEND_API_KEY?.trim();
    const from = process.env.EMAIL_FROM?.trim() || "MyFin <no-reply@myfin.dequa.ir>";
    if (!apiKey) {
      if (process.env.NODE_ENV === "production") {
        console.warn("[control-plane] RESEND_API_KEY missing; verification email skipped");
      }
      return;
    }
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject: "\u06A9\u062F \u062A\u0623\u06CC\u06CC\u062F \u0627\u06CC\u0645\u06CC\u0644 MyFin",
        html: `<div dir="rtl" lang="fa"><p>\u0633\u0644\u0627\u0645 ${name}\u060C</p><p>\u06A9\u062F \u062A\u0623\u06CC\u06CC\u062F \u0627\u06CC\u0645\u06CC\u0644 \u0634\u0645\u0627 \u062F\u0631 MyFin:</p><h2 style="letter-spacing:4px">${code}</h2><p>\u0627\u06CC\u0646 \u06A9\u062F \u062A\u0627 \u06F3\u06F0 \u062F\u0642\u06CC\u0642\u0647 \u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.</p></div>`,
        text: `\u06A9\u062F \u062A\u0623\u06CC\u06CC\u062F \u0627\u06CC\u0645\u06CC\u0644 \u0634\u0645\u0627 \u062F\u0631 MyFin: ${code}`
      })
    }).catch(() => void 0);
  },
  async sendPasswordResetCode({ to, name, code }) {
    const apiKey = process.env.RESEND_API_KEY?.trim();
    const from = process.env.EMAIL_FROM?.trim() || "MyFin <no-reply@myfin.dequa.ir>";
    if (!apiKey) {
      if (process.env.NODE_ENV === "production") {
        console.warn("[control-plane] RESEND_API_KEY missing; reset email skipped");
      }
      return;
    }
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject: "\u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 MyFin",
        html: `<div dir="rtl" lang="fa"><p>\u0633\u0644\u0627\u0645 ${name}\u060C</p><p>\u06A9\u062F \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0634\u0645\u0627 \u062F\u0631 MyFin:</p><h2 style="letter-spacing:4px">${code}</h2><p>\u0627\u06CC\u0646 \u06A9\u062F \u062A\u0627 \u06F6\u06F0 \u062F\u0642\u06CC\u0642\u0647 \u0645\u0639\u062A\u0628\u0631 \u0648 \u06CC\u06A9\u200C\u0628\u0627\u0631\u0645\u0635\u0631\u0641 \u0627\u0633\u062A.</p></div>`,
        text: `\u06A9\u062F \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 MyFin: ${code}`
      })
    }).catch(() => void 0);
  }
};
function sanitizeAuditDetails(value) {
  const blocked = /* @__PURE__ */ new Set([
    "password",
    "token",
    "accesstoken",
    "refreshtoken",
    "secret",
    "privatekey",
    "sig",
    "code"
  ]);
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (blocked.has(k.toLowerCase())) continue;
    out[k] = v;
  }
  return out;
}

// src/repo.ts
var DEFAULT_APP_CONFIG = {
  version: 1,
  minSupportedVersion: "1.0.0",
  latestVersion: "1.0.0",
  maintenanceMode: false,
  adsEnabled: false,
  adsPlacements: {
    dashboardBanner: false,
    reportsInterstitial: false,
    settingsBanner: false
  },
  featureFlags: {
    tasks: true,
    walletGroups: true,
    advancedReports: true,
    reconciliation: true,
    exports: true
  },
  limits: {
    freeMaxBudgets: 5,
    freeMaxGoals: 3,
    freeHistoryMonths: 3
  },
  updatedAt: (/* @__PURE__ */ new Date(0)).toISOString()
};
var PostgresControlPlaneRepo = class {
  pool;
  enumTypes = /* @__PURE__ */ new Map();
  constructor(pool) {
    this.pool = pool;
  }
  async applySchema() {
    await this.pool.query(SCHEMA_SQL);
    await this.pool.query(MIGRATION_SQL);
    await this.detectEnumColumns();
  }
  async detectEnumColumns() {
    const res = await this.pool.query(
      `SELECT table_name, column_name, data_type, udt_name
       FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name IN ('user', 'subscription', 'subscription_event')`
    );
    this.enumTypes.clear();
    for (const row of res.rows) {
      if (row.data_type === "USER-DEFINED") {
        this.enumTypes.set(`${row.table_name}.${row.column_name}`, `"${row.udt_name}"`);
      }
    }
  }
  cast(table, col, param) {
    const t = this.enumTypes.get(`${table}.${col}`);
    return t ? `${param}::${t}` : param;
  }
  mapUser(row) {
    return {
      id: String(row.id),
      name: String(row.name),
      email: String(row.email),
      emailVerified: Boolean(row.emailVerified),
      role: String(row.role),
      status: String(row.status),
      createdAt: new Date(String(row.createdAt)).toISOString(),
      updatedAt: new Date(String(row.updatedAt)).toISOString()
    };
  }
  mapDevice(row) {
    return {
      deviceId: String(row.device_id),
      userId: row.user_id ? String(row.user_id) : null,
      label: String(row.label ?? ""),
      platform: String(row.platform ?? "android"),
      appVersion: String(row.app_version ?? "1.0.0"),
      suspended: Boolean(row.suspended),
      suspendedReason: row.suspended_reason ? String(row.suspended_reason) : null,
      isOwnerPermanent: Boolean(row.is_owner_permanent),
      notes: String(row.notes ?? ""),
      deactivatedAt: row.deactivated_at ? new Date(String(row.deactivated_at)).toISOString() : null,
      firstSeenAt: new Date(String(row.first_seen_at)).toISOString(),
      lastSeenAt: new Date(String(row.last_seen_at)).toISOString()
    };
  }
  mapLicense(row) {
    return {
      id: String(row.id),
      userId: row.user_id ? String(row.user_id) : null,
      deviceId: String(row.device_id),
      version: Number(row.version ?? 2),
      tokenJti: String(row.token_jti ?? ""),
      plan: String(row.plan) === "PRO" ? "PRO" : "FREE",
      status: String(row.status),
      isPermanent: Boolean(row.is_permanent),
      expiresAt: row.expires_at ? new Date(String(row.expires_at)).toISOString() : null,
      maxOfflineDays: Number(row.max_offline_days ?? 30),
      features: row.features_json ?? {},
      limits: row.limits_json ?? {},
      note: String(row.note ?? ""),
      issuedAt: new Date(String(row.issued_at)).toISOString(),
      revokedAt: row.revoked_at ? new Date(String(row.revoked_at)).toISOString() : null,
      deactivatedAt: row.deactivated_at ? new Date(String(row.deactivated_at)).toISOString() : null
    };
  }
  async createUserWithCredential(input) {
    const email = input.email.trim().toLowerCase();
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const dup = await client.query(
        `SELECT id FROM "user" WHERE lower(email) = lower($1) LIMIT 1`,
        [email]
      );
      if (dup.rows[0]) {
        throw new Error("DUPLICATE_EMAIL");
      }
      const userId = randomUUID2();
      const res = await client.query(
        `INSERT INTO "user" ("id", "name", "email", "emailVerified", "role", "status", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, ${this.cast("user", "role", "$5")}, ${this.cast("user", "status", "$6")}, NOW(), NOW())
         RETURNING id, name, email, "emailVerified", role::text, status::text, "createdAt", "updatedAt"`,
        [userId, input.name.trim(), email, input.emailVerified ?? false, input.role ?? "USER", "ACTIVE"]
      );
      await client.query(
        `INSERT INTO "account" ("id", "accountId", "providerId", "userId", "password", "createdAt", "updatedAt")
         VALUES ($1, $2, 'credential', $2, $3, NOW(), NOW())`,
        [randomUUID2(), userId, input.passwordHash]
      );
      await client.query(
        `INSERT INTO "user_settings" ("id", "userId", "createdAt", "updatedAt")
         VALUES ($1, $2, NOW(), NOW()) ON CONFLICT ("userId") DO NOTHING`,
        [randomUUID2(), userId]
      );
      await client.query("COMMIT");
      return this.mapUser(res.rows[0]);
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {
      });
      throw err;
    } finally {
      client.release();
    }
  }
  async findUserByEmail(email) {
    const res = await this.pool.query(
      `SELECT id, name, email, "emailVerified", role::text, status::text, "createdAt", "updatedAt"
       FROM "user" WHERE lower(email) = lower($1) LIMIT 1`,
      [email.trim()]
    );
    return res.rows[0] ? this.mapUser(res.rows[0]) : null;
  }
  async findUserById(id) {
    const res = await this.pool.query(
      `SELECT id, name, email, "emailVerified", role::text, status::text, "createdAt", "updatedAt"
       FROM "user" WHERE id = $1 LIMIT 1`,
      [id]
    );
    return res.rows[0] ? this.mapUser(res.rows[0]) : null;
  }
  async listUsers(search) {
    const q = search?.trim() ? `%${search.trim()}%` : null;
    const res = q ? await this.pool.query(
      `SELECT id, name, email, "emailVerified", role::text, status::text, "createdAt", "updatedAt"
           FROM "user"
           WHERE email ILIKE $1 OR name ILIKE $1 OR id ILIKE $1
           ORDER BY "createdAt" DESC LIMIT 200`,
      [q]
    ) : await this.pool.query(
      `SELECT id, name, email, "emailVerified", role::text, status::text, "createdAt", "updatedAt"
           FROM "user" ORDER BY "createdAt" DESC LIMIT 200`
    );
    return res.rows.map((r) => this.mapUser(r));
  }
  async getCredentialPasswordHash(userId) {
    const res = await this.pool.query(
      `SELECT password FROM "account"
       WHERE "userId" = $1 AND "providerId" = 'credential' LIMIT 1`,
      [userId]
    );
    const val = res.rows[0]?.password;
    return typeof val === "string" ? val : null;
  }
  async setUserPassword(userId, passwordHash) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const upd = await client.query(
        `UPDATE "account" SET password = $2, "updatedAt" = NOW()
         WHERE "userId" = $1 AND "providerId" = 'credential'`,
        [userId, passwordHash]
      );
      if ((upd.rowCount ?? 0) === 0) {
        await client.query(
          `INSERT INTO "account" ("id", "accountId", "providerId", "userId", "password", "createdAt", "updatedAt")
           VALUES ($1, $2, 'credential', $2, $3, NOW(), NOW())`,
          [randomUUID2(), userId, passwordHash]
        );
      }
      await client.query(`DELETE FROM "session" WHERE "userId" = $1`, [userId]);
      await client.query(
        `UPDATE control_refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
        [userId]
      );
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {
      });
      throw err;
    } finally {
      client.release();
    }
  }
  async setEmailVerified(userId, verified) {
    await this.pool.query(
      `UPDATE "user" SET "emailVerified" = $2, "updatedAt" = NOW() WHERE id = $1`,
      [userId, verified]
    );
  }
  async setUserStatus(userId, status) {
    const res = await this.pool.query(
      `UPDATE "user" SET status = ${this.cast("user", "status", "$2")}, "updatedAt" = NOW()
       WHERE id = $1
       RETURNING id, name, email, "emailVerified", role::text, status::text, "createdAt", "updatedAt"`,
      [userId, status]
    );
    if (!res.rows[0]) return null;
    if (status === "SUSPENDED") {
      await this.pool.query(`DELETE FROM "session" WHERE "userId" = $1`, [userId]);
      await this.revokeAllUserRefreshTokens(userId, (/* @__PURE__ */ new Date()).toISOString());
    }
    return this.mapUser(res.rows[0]);
  }
  async setUserRole(userId, role) {
    const res = await this.pool.query(
      `UPDATE "user" SET role = ${this.cast("user", "role", "$2")}, "updatedAt" = NOW()
       WHERE id = $1
       RETURNING id, name, email, "emailVerified", role::text, status::text, "createdAt", "updatedAt"`,
      [userId, role]
    );
    return res.rows[0] ? this.mapUser(res.rows[0]) : null;
  }
  async createVerification(input) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`DELETE FROM "verification" WHERE identifier = $1`, [
        input.identifier
      ]);
      await client.query(
        `INSERT INTO "verification" ("id", "identifier", "value", "expiresAt", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, NOW(), NOW())`,
        [randomUUID2(), input.identifier, input.valueHash, input.expiresAt]
      );
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {
      });
      throw err;
    } finally {
      client.release();
    }
  }
  async consumeVerification(identifier, valueHash, nowIso) {
    const res = await this.pool.query(
      `DELETE FROM "verification"
       WHERE identifier = $1 AND value = $2 AND "expiresAt" > $3
       RETURNING id`,
      [identifier, valueHash, nowIso]
    );
    return (res.rowCount ?? 0) > 0;
  }
  async createRefreshToken(input) {
    const id = randomUUID2();
    const res = await this.pool.query(
      `INSERT INTO control_refresh_tokens
        (id, user_id, device_id, family_id, token_hash, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [id, input.userId, input.deviceId, input.familyId, input.tokenHash, input.expiresAt]
    );
    const r = res.rows[0];
    return {
      id: String(r.id),
      userId: String(r.user_id),
      deviceId: String(r.device_id),
      familyId: String(r.family_id),
      tokenHash: String(r.token_hash),
      expiresAt: new Date(String(r.expires_at)).toISOString(),
      revokedAt: null,
      replacedBy: null,
      createdAt: new Date(String(r.created_at)).toISOString(),
      lastUsedAt: null
    };
  }
  async findRefreshTokenByHash(tokenHash) {
    const res = await this.pool.query(
      `SELECT * FROM control_refresh_tokens WHERE token_hash = $1 LIMIT 1`,
      [tokenHash]
    );
    const r = res.rows[0];
    if (!r) return null;
    return {
      id: String(r.id),
      userId: String(r.user_id),
      deviceId: String(r.device_id),
      familyId: String(r.family_id),
      tokenHash: String(r.token_hash),
      expiresAt: new Date(String(r.expires_at)).toISOString(),
      revokedAt: r.revoked_at ? new Date(String(r.revoked_at)).toISOString() : null,
      replacedBy: r.replaced_by ? String(r.replaced_by) : null,
      createdAt: new Date(String(r.created_at)).toISOString(),
      lastUsedAt: r.last_used_at ? new Date(String(r.last_used_at)).toISOString() : null
    };
  }
  async rotateRefreshToken(input) {
    const nextId = randomUUID2();
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `UPDATE control_refresh_tokens
         SET revoked_at = $2, replaced_by = $3, last_used_at = $2
         WHERE id = $1`,
        [input.currentId, input.nowIso, nextId]
      );
      const res = await client.query(
        `INSERT INTO control_refresh_tokens
          (id, user_id, device_id, family_id, token_hash, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [nextId, input.userId, input.deviceId, input.familyId, input.nextTokenHash, input.expiresAt]
      );
      await client.query("COMMIT");
      const r = res.rows[0];
      return {
        id: String(r.id),
        userId: String(r.user_id),
        deviceId: String(r.device_id),
        familyId: String(r.family_id),
        tokenHash: String(r.token_hash),
        expiresAt: new Date(String(r.expires_at)).toISOString(),
        revokedAt: null,
        replacedBy: null,
        createdAt: new Date(String(r.created_at)).toISOString(),
        lastUsedAt: null
      };
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {
      });
      throw err;
    } finally {
      client.release();
    }
  }
  async revokeRefreshFamily(familyId, nowIso) {
    await this.pool.query(
      `UPDATE control_refresh_tokens SET revoked_at = $2 WHERE family_id = $1 AND revoked_at IS NULL`,
      [familyId, nowIso]
    );
  }
  async revokeAllUserRefreshTokens(userId, nowIso) {
    await this.pool.query(
      `UPDATE control_refresh_tokens SET revoked_at = $2 WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId, nowIso]
    );
  }
  async getActiveSubscriptionForUser(userId, nowIso = (/* @__PURE__ */ new Date()).toISOString()) {
    const res = await this.pool.query(
      `SELECT id, "userId", plan::text, status::text, "startsAt", "endsAt", source::text, note, "createdBy", "createdAt"
       FROM "subscription"
       WHERE "userId" = $1
         AND status::text IN ('ACTIVE', 'GRACE')
         AND ("endsAt" IS NULL OR "endsAt" > $2)
       ORDER BY "startsAt" DESC
       LIMIT 1`,
      [userId, nowIso]
    );
    const r = res.rows[0];
    if (!r) return null;
    return {
      id: String(r.id),
      userId: String(r.userId),
      plan: String(r.plan) === "PRO" ? "PRO" : "FREE",
      status: String(r.status),
      startsAt: new Date(String(r.startsAt)).toISOString(),
      endsAt: r.endsAt ? new Date(String(r.endsAt)).toISOString() : null,
      source: String(r.source),
      note: r.note ? String(r.note) : null,
      createdBy: r.createdBy ? String(r.createdBy) : null,
      createdAt: new Date(String(r.createdAt)).toISOString()
    };
  }
  async grantSubscription(input) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `UPDATE "subscription"
         SET status = ${this.cast("subscription", "status", "'CANCELED'")}, "updatedAt" = NOW()
         WHERE "userId" = $1 AND status::text IN ('ACTIVE', 'GRACE')`,
        [input.userId]
      );
      const id = randomUUID2();
      const status = input.plan === "PRO" ? "ACTIVE" : "CANCELED";
      const res = await client.query(
        `INSERT INTO "subscription"
          ("id", "userId", "plan", "status", "startsAt", "endsAt", "source", "note", "createdBy", "createdAt", "updatedAt")
         VALUES ($1, $2, ${this.cast("subscription", "plan", "$3")}, ${this.cast("subscription", "status", "$4")}, NOW(), $5, ${this.cast("subscription", "source", "'MANUAL'")}, $6, $7, NOW(), NOW())
         RETURNING id, "userId", plan::text, status::text, "startsAt", "endsAt", source::text, note, "createdBy", "createdAt"`,
        [id, input.userId, input.plan, status, input.endsAt, input.note ?? null, input.actorId]
      );
      await client.query(
        `INSERT INTO "subscription_event"
          ("id", "userId", "subscriptionId", "actorId", "action", "plan", "startsAt", "endsAt", "note", "createdAt")
         VALUES ($1, $2, $3, $4, $5, ${this.cast("subscription_event", "plan", "$6")}, NOW(), $7, $8, NOW())`,
        [
          randomUUID2(),
          input.userId,
          id,
          input.actorId,
          input.plan === "PRO" ? "CONTROL_GRANT_PRO" : "CONTROL_REVOKE_PRO",
          input.plan,
          input.endsAt,
          input.note ?? null
        ]
      );
      await client.query("COMMIT");
      const r = res.rows[0];
      return {
        id: String(r.id),
        userId: String(r.userId),
        plan: String(r.plan) === "PRO" ? "PRO" : "FREE",
        status: String(r.status),
        startsAt: new Date(String(r.startsAt)).toISOString(),
        endsAt: r.endsAt ? new Date(String(r.endsAt)).toISOString() : null,
        source: String(r.source),
        note: r.note ? String(r.note) : null,
        createdBy: r.createdBy ? String(r.createdBy) : null,
        createdAt: new Date(String(r.createdAt)).toISOString()
      };
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {
      });
      throw err;
    } finally {
      client.release();
    }
  }
  async upsertDeviceSeen(input) {
    const res = await this.pool.query(
      `INSERT INTO control_devices (device_id, user_id, label, platform, app_version, notes, is_owner_permanent, deactivated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NULL)
       ON CONFLICT (device_id) DO UPDATE SET
         user_id = COALESCE($2, control_devices.user_id),
         label = COALESCE(NULLIF($3, ''), control_devices.label),
         platform = COALESCE(NULLIF($4, ''), control_devices.platform),
         app_version = COALESCE(NULLIF($5, ''), control_devices.app_version),
         notes = COALESCE(NULLIF($6, ''), control_devices.notes),
         is_owner_permanent = COALESCE($8, control_devices.is_owner_permanent),
         deactivated_at = NULL,
         last_seen_at = NOW()
       RETURNING *`,
      [
        input.deviceId,
        input.userId ?? null,
        input.label ?? "",
        input.platform ?? "android",
        input.appVersion ?? "1.0.0",
        input.notes ?? "",
        input.isOwnerPermanent ?? false,
        input.isOwnerPermanent ?? null
      ]
    );
    return this.mapDevice(res.rows[0]);
  }
  async getDevice(deviceId) {
    const res = await this.pool.query(
      `SELECT * FROM control_devices WHERE device_id = $1 LIMIT 1`,
      [deviceId]
    );
    return res.rows[0] ? this.mapDevice(res.rows[0]) : null;
  }
  async listDevices(search) {
    const q = search?.trim() ? `%${search.trim()}%` : null;
    const res = q ? await this.pool.query(
      `SELECT * FROM control_devices
           WHERE device_id ILIKE $1 OR label ILIKE $1 OR notes ILIKE $1 OR COALESCE(user_id, '') ILIKE $1
           ORDER BY last_seen_at DESC LIMIT 200`,
      [q]
    ) : await this.pool.query(
      `SELECT * FROM control_devices ORDER BY last_seen_at DESC LIMIT 200`
    );
    return res.rows.map((r) => this.mapDevice(r));
  }
  async listDevicesForUser(userId) {
    const res = await this.pool.query(
      `SELECT * FROM control_devices WHERE user_id = $1 ORDER BY last_seen_at DESC LIMIT 50`,
      [userId]
    );
    return res.rows.map((r) => this.mapDevice(r));
  }
  async setDeviceSuspension(deviceId, suspended, reason) {
    const res = await this.pool.query(
      `UPDATE control_devices
       SET suspended = $2, suspended_reason = $3
       WHERE device_id = $1
       RETURNING *`,
      [deviceId, suspended, suspended ? reason ?? "\u062A\u0639\u0644\u06CC\u0642 \u0634\u062F\u0647 \u062A\u0648\u0633\u0637 \u0645\u062F\u06CC\u0631" : null]
    );
    return res.rows[0] ? this.mapDevice(res.rows[0]) : null;
  }
  async setOwnerPermanentFlag(deviceId, isOwnerPermanent) {
    const res = await this.pool.query(
      `UPDATE control_devices SET is_owner_permanent = $2 WHERE device_id = $1 RETURNING *`,
      [deviceId, isOwnerPermanent]
    );
    return res.rows[0] ? this.mapDevice(res.rows[0]) : null;
  }
  async deactivateDevice(deviceId, userId) {
    const res = userId ? await this.pool.query(
      `UPDATE control_devices SET deactivated_at = NOW()
           WHERE device_id = $1 AND (user_id IS NULL OR user_id = $2)
           RETURNING *`,
      [deviceId, userId]
    ) : await this.pool.query(
      `UPDATE control_devices SET deactivated_at = NOW()
           WHERE device_id = $1
           RETURNING *`,
      [deviceId]
    );
    if (!res.rows[0]) return null;
    await this.pool.query(
      `UPDATE control_licenses SET status = 'REVOKED', revoked_at = NOW(), deactivated_at = NOW()
       WHERE device_id = $1 AND status = 'ACTIVE'`,
      [deviceId]
    );
    return this.mapDevice(res.rows[0]);
  }
  async getActiveLicenseForDevice(deviceId) {
    const res = await this.pool.query(
      `SELECT * FROM control_licenses
       WHERE device_id = $1 AND status = 'ACTIVE' AND deactivated_at IS NULL
       ORDER BY issued_at DESC LIMIT 1`,
      [deviceId]
    );
    return res.rows[0] ? this.mapLicense(res.rows[0]) : null;
  }
  async listLicenses(filter) {
    const clauses = [];
    const params = [];
    if (filter?.deviceId) {
      params.push(filter.deviceId);
      clauses.push(`device_id = $${params.length}`);
    }
    if (filter?.userId) {
      params.push(filter.userId);
      clauses.push(`user_id = $${params.length}`);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const res = await this.pool.query(
      `SELECT * FROM control_licenses ${where} ORDER BY issued_at DESC LIMIT 200`,
      params
    );
    return res.rows.map((r) => this.mapLicense(r));
  }
  async issueLicense(input) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `UPDATE control_licenses SET status = 'REVOKED', revoked_at = NOW()
         WHERE device_id = $1 AND status = 'ACTIVE'`,
        [input.deviceId]
      );
      const id = randomUUID2();
      const tokenJti = randomUUID2();
      const res = await client.query(
        `INSERT INTO control_licenses
          (id, user_id, device_id, version, token_jti, plan, status, is_permanent, expires_at, max_offline_days, features_json, limits_json, note)
         VALUES ($1, $2, $3, 2, $4, $5, 'ACTIVE', $6, $7, $8, $9::jsonb, $10::jsonb, $11)
         RETURNING *`,
        [
          id,
          input.userId ?? null,
          input.deviceId,
          tokenJti,
          input.plan,
          input.isPermanent,
          input.isPermanent ? null : input.expiresAt,
          input.maxOfflineDays ?? 30,
          JSON.stringify(input.features ?? {}),
          JSON.stringify(input.limits ?? {}),
          input.note ?? ""
        ]
      );
      await client.query("COMMIT");
      return this.mapLicense(res.rows[0]);
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {
      });
      throw err;
    } finally {
      client.release();
    }
  }
  async revokeDeviceLicenses(deviceId) {
    const res = await this.pool.query(
      `UPDATE control_licenses SET status = 'REVOKED', revoked_at = NOW()
       WHERE device_id = $1 AND status = 'ACTIVE'`,
      [deviceId]
    );
    return res.rowCount ?? 0;
  }
  async revokeUserLicenses(userId) {
    const res = await this.pool.query(
      `UPDATE control_licenses SET status = 'REVOKED', revoked_at = NOW()
       WHERE user_id = $1 AND status = 'ACTIVE'`,
      [userId]
    );
    return res.rowCount ?? 0;
  }
  async getConfig() {
    const res = await this.pool.query(`SELECT * FROM control_config WHERE id = 1`);
    const row = res.rows[0];
    if (!row) return { ...DEFAULT_APP_CONFIG };
    return {
      version: Number(row.version),
      minSupportedVersion: String(row.min_supported_version),
      latestVersion: String(row.latest_version),
      maintenanceMode: Boolean(row.maintenance_mode),
      adsEnabled: Boolean(row.ads_enabled),
      adsPlacements: row.ads_placements_json ?? DEFAULT_APP_CONFIG.adsPlacements,
      featureFlags: row.feature_flags_json ?? DEFAULT_APP_CONFIG.featureFlags,
      limits: row.limits_json ?? DEFAULT_APP_CONFIG.limits,
      updatedAt: new Date(String(row.updated_at)).toISOString()
    };
  }
  async updateConfig(input) {
    const res = await this.pool.query(
      `UPDATE control_config SET
         version = version + 1,
         min_supported_version = $1,
         latest_version = $2,
         maintenance_mode = $3,
         ads_enabled = $4,
         ads_placements_json = $5::jsonb,
         feature_flags_json = $6::jsonb,
         limits_json = $7::jsonb,
         updated_at = NOW()
       WHERE id = 1
       RETURNING *`,
      [
        input.minSupportedVersion,
        input.latestVersion,
        input.maintenanceMode,
        input.adsEnabled,
        JSON.stringify(input.adsPlacements),
        JSON.stringify(input.featureFlags),
        JSON.stringify(input.limits)
      ]
    );
    const row = res.rows[0];
    return {
      version: Number(row.version),
      minSupportedVersion: String(row.min_supported_version),
      latestVersion: String(row.latest_version),
      maintenanceMode: Boolean(row.maintenance_mode),
      adsEnabled: Boolean(row.ads_enabled),
      adsPlacements: row.ads_placements_json,
      featureFlags: row.feature_flags_json,
      limits: row.limits_json,
      updatedAt: new Date(String(row.updated_at)).toISOString()
    };
  }
  async appendAudit(entry) {
    await this.pool.query(
      `INSERT INTO control_audit_logs
        (id, actor, actor_id, account_id, action, target_type, target_id, resulting_status, details_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
      [
        randomUUID2(),
        entry.actor,
        entry.actorId ?? null,
        entry.accountId ?? null,
        entry.action,
        entry.targetType,
        entry.targetId,
        entry.resultingStatus ?? "",
        JSON.stringify(sanitizeAuditDetails(entry.details ?? {}))
      ]
    );
  }
  async listAudit(limit = 100, accountId) {
    const res = accountId ? await this.pool.query(
      `SELECT * FROM control_audit_logs
           WHERE account_id = $1 OR target_id = $1
           ORDER BY created_at DESC LIMIT $2`,
      [accountId, limit]
    ) : await this.pool.query(
      `SELECT * FROM control_audit_logs ORDER BY created_at DESC LIMIT $1`,
      [limit]
    );
    return res.rows.map((row) => ({
      id: String(row.id),
      actor: String(row.actor),
      actorId: row.actor_id ? String(row.actor_id) : null,
      accountId: row.account_id ? String(row.account_id) : null,
      action: String(row.action),
      targetType: String(row.target_type),
      targetId: String(row.target_id),
      resultingStatus: String(row.resulting_status ?? ""),
      details: row.details_json ?? {},
      createdAt: new Date(String(row.created_at)).toISOString()
    }));
  }
};

// src/server.ts
import { randomUUID as randomUUID3 } from "node:crypto";
import { z } from "zod";

// src/admin-html.ts
function renderAdminHtml(authenticated, publicKeyHex) {
  const escapedPub = publicKeyHex.replace(/[^a-fA-F0-9]/g, "");
  return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>\u067E\u0646\u0644 \u0645\u062F\u06CC\u0631\u06CC\u062A \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u0648 \u0644\u0627\u06CC\u0633\u0646\u0633 | MyFin</title>
  <style>
    :root {
      --bg: #f4f6fb;
      --card: #ffffff;
      --ink: #101a36;
      --muted: #64748b;
      --primary: #2563eb;
      --primary-ink: #ffffff;
      --ok: #10b981;
      --warn: #f59e0b;
      --danger: #e11d48;
      --border: #e2e8f0;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: Tahoma, Vazirmatn, system-ui, -apple-system, sans-serif;
      background: var(--bg);
      color: var(--ink);
      line-height: 1.7;
    }
    header {
      background: linear-gradient(135deg, #101a36, #172554);
      color: #fff;
      padding: 18px 24px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    header h1 { margin: 0; font-size: 19px; }
    header small { color: #b9c6f0; display: block; font-size: 12px; }
    main { max-width: 1240px; margin: 22px auto; padding: 0 16px 40px; }
    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 18px;
      margin-bottom: 16px;
      box-shadow: 0 4px 16px rgba(16, 26, 54, 0.04);
    }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 12px; margin-bottom: 16px; }
    .stat b { display: block; font-size: 24px; margin-top: 4px; }
    .stat small { color: var(--muted); }
    .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .fld { display: flex; flex-direction: column; gap: 4px; min-width: 160px; flex: 1; }
    .fld label { font-size: 12px; color: var(--muted); font-weight: 600; }
    input, select, textarea {
      font: inherit;
      padding: 9px 12px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: #fff;
      color: var(--ink);
    }
    button, .btn {
      font: inherit;
      font-weight: 600;
      border: 0;
      border-radius: 10px;
      padding: 9px 14px;
      cursor: pointer;
      background: var(--primary);
      color: var(--primary-ink);
    }
    .btn.ghost { background: #eef2ff; color: var(--ink); }
    .btn.danger { background: #ffe4e6; color: var(--danger); }
    .btn.ok { background: #d1fae5; color: #065f46; }
    .btn.sm { padding: 6px 10px; font-size: 12px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { padding: 10px 8px; border-bottom: 1px solid var(--border); text-align: right; vertical-align: top; }
    th { color: var(--muted); font-size: 12px; }
    .pill { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; }
    .pill.pro { background: #d1fae5; color: #065f46; }
    .pill.free { background: #e2e8f0; color: #334155; }
    .pill.sus { background: #ffe4e6; color: #9f1239; }
    .mono { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 11.5px; direction: ltr; unicode-bidi: embed; }
    .msg { padding: 10px 14px; border-radius: 10px; background: #eff6ff; color: #1e3a8a; margin-bottom: 12px; display: none; }
    .msg.err { background: #ffe4e6; color: #9f1239; }
    .switch { display: flex; align-items: center; gap: 8px; font-size: 13px; padding: 6px 0; }
    @media (max-width: 720px) { .tw { overflow-x: auto; } }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>\u06A9\u0646\u062A\u0631\u0644 \u067E\u0646\u0644 \u0645\u062A\u0645\u0631\u06A9\u0632 \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u0648 \u0644\u0627\u06CC\u0633\u0646\u0633 MyFin</h1>
      <small>\u0645\u062F\u06CC\u0631\u06CC\u062A \u062D\u0633\u0627\u0628\u200C\u0647\u0627\u060C \u0627\u0634\u062A\u0631\u0627\u06A9 Pro\u060C \u062F\u0633\u062A\u06AF\u0627\u0647\u200C\u0647\u0627\u060C \u0644\u0627\u06CC\u0633\u0646\u0633\u200C\u0647\u0627\u06CC \u0627\u0645\u0636\u0627\u0634\u062F\u0647 Ed25519 \u0648 \u067E\u0631\u0686\u0645 \u0627\u0645\u06A9\u0627\u0646\u0627\u062A \u2014 \u0628\u062F\u0648\u0646 \u0647\u06CC\u0686 \u062F\u0627\u062F\u0647 \u0645\u0627\u0644\u06CC</small>
    </div>
    ${authenticated ? '<button class="btn ghost sm" onclick="logout()">\u062E\u0631\u0648\u062C \u0627\u0632 \u067E\u0646\u0644</button>' : ""}
  </header>
  <main>
    <div id="banner" class="msg"></div>
    ${!authenticated ? `<section class="card" style="max-width:460px;margin:40px auto">
            <h2 style="margin-top:0">\u0648\u0631\u0648\u062F \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645</h2>
            <p style="color:var(--muted);font-size:13px">\u0628\u0627 \u062A\u0648\u06A9\u0646 \u0645\u062F\u06CC\u0631\u06CC\u062A \u06CC\u0627 \u062D\u0633\u0627\u0628 \u062F\u0627\u0631\u0627\u06CC \u0646\u0642\u0634 ADMIN / SUPER_ADMIN \u0648\u0627\u0631\u062F \u0634\u0648\u06CC\u062F.</p>
            <form onsubmit="return doTokenLogin(event)" style="margin-bottom:16px">
              <div class="fld" style="margin-bottom:10px">
                <label for="token">\u0648\u0631\u0648\u062F \u0628\u0627 \u062A\u0648\u06A9\u0646 \u0645\u062F\u06CC\u0631\u06CC\u062A (ADMIN_ACCESS_TOKEN)</label>
                <input id="token" type="password" autocomplete="current-password" required />
              </div>
              <button type="submit" style="width:100%">\u0648\u0631\u0648\u062F \u0628\u0627 \u062A\u0648\u06A9\u0646</button>
            </form>
            <hr style="border:0;border-top:1px solid var(--border);margin:16px 0" />
            <form onsubmit="return doAccountLogin(event)">
              <div class="fld" style="margin-bottom:10px">
                <label for="adm-email">\u0627\u06CC\u0645\u06CC\u0644 \u062D\u0633\u0627\u0628 \u0645\u062F\u06CC\u0631</label>
                <input id="adm-email" type="email" dir="ltr" required />
              </div>
              <div class="fld" style="margin-bottom:10px">
                <label for="adm-pass">\u0631\u0645\u0632 \u0639\u0628\u0648\u0631</label>
                <input id="adm-pass" type="password" required />
              </div>
              <button type="submit" class="btn ghost" style="width:100%">\u0648\u0631\u0648\u062F \u0628\u0627 \u062D\u0633\u0627\u0628 \u0645\u062F\u06CC\u0631</button>
            </form>
          </section>` : `<section class="card">
            <div class="row" style="justify-content:space-between">
              <div>
                <b>\u06A9\u0644\u06CC\u062F \u0639\u0645\u0648\u0645\u06CC Ed25519 \u0633\u0631\u0648\u0631</b>
                <div class="mono" style="color:var(--muted);word-break:break-all">${escapedPub}</div>
              </div>
              <button class="btn ghost sm" onclick="loadOverview()">\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u062F\u0627\u062F\u0647\u200C\u0647\u0627</button>
            </div>
          </section>

          <div class="grid">
            <article class="card stat"><small>\u06A9\u0644 \u06A9\u0627\u0631\u0628\u0631\u0627\u0646</small><b id="st-users">\u2014</b></article>
            <article class="card stat"><small>\u06A9\u0627\u0631\u0628\u0631\u0627\u0646 Pro \u0641\u0639\u0627\u0644</small><b id="st-pro-users">\u2014</b></article>
            <article class="card stat"><small>\u06A9\u0644 \u062F\u0633\u062A\u06AF\u0627\u0647\u200C\u0647\u0627</small><b id="st-devices">\u2014</b></article>
            <article class="card stat"><small>\u062F\u0633\u062A\u06AF\u0627\u0647\u200C\u0647\u0627\u06CC \u0645\u0639\u0644\u0642</small><b id="st-suspended">\u2014</b></article>
            <article class="card stat"><small>\u0646\u0633\u062E\u0647 \u067E\u06CC\u06A9\u0631\u0628\u0646\u062F\u06CC</small><b id="st-cfg">\u2014</b></article>
          </div>

          <section class="card">
            <div class="row" style="justify-content:space-between;margin-bottom:10px">
              <h2 style="margin:0">\u0645\u062F\u06CC\u0631\u06CC\u062A \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u0648 \u0627\u0634\u062A\u0631\u0627\u06A9\u200C\u0647\u0627</h2>
              <input id="search-all" placeholder="\u062C\u0633\u062A\u200C\u0648\u062C\u0648\u06CC \u0627\u06CC\u0645\u06CC\u0644\u060C \u0646\u0627\u0645\u060C \u0634\u0646\u0627\u0633\u0647 \u06A9\u0627\u0631\u0628\u0631 \u06CC\u0627 \u062F\u0633\u062A\u06AF\u0627\u0647..." oninput="loadOverview()" style="max-width:320px" />
            </div>
            <div class="tw">
              <table>
                <thead><tr><th>\u06A9\u0627\u0631\u0628\u0631 / \u0634\u0646\u0627\u0633\u0647</th><th>\u062A\u0627\u0631\u06CC\u062E \u062B\u0628\u062A\u200C\u0646\u0627\u0645</th><th>\u0646\u0642\u0634 / \u0648\u0636\u0639\u06CC\u062A</th><th>\u067E\u0644\u0646 \u0641\u0639\u0644\u06CC</th><th>\u062F\u0633\u062A\u06AF\u0627\u0647\u200C\u0647\u0627</th><th>\u0639\u0645\u0644\u06CC\u0627\u062A \u0627\u0634\u062A\u0631\u0627\u06A9 \u0648 \u062D\u0633\u0627\u0628</th></tr></thead>
                <tbody id="user-body"></tbody>
              </table>
            </div>
          </section>

          <section class="card">
            <h2 style="margin-top:0">\u0635\u062F\u0648\u0631 \u0645\u0633\u062A\u0642\u06CC\u0645 \u0644\u0627\u06CC\u0633\u0646\u0633 \u062F\u0633\u062A\u06AF\u0627\u0647</h2>
            <form onsubmit="return issueLicense(event)">
              <div class="row">
                <div class="fld"><label>\u0634\u0646\u0627\u0633\u0647 \u062F\u0633\u062A\u06AF\u0627\u0647 (Device ID)</label><input id="lic-dev" placeholder="MYFIN-ANDROID-..." required /></div>
                <div class="fld"><label>\u0634\u0646\u0627\u0633\u0647 \u062D\u0633\u0627\u0628 (\u0627\u062E\u062A\u06CC\u0627\u0631\u06CC)</label><input id="lic-uid" placeholder="User ID" /></div>
                <div class="fld"><label>\u0628\u0631\u0686\u0633\u0628</label><input id="lic-label" placeholder="\u0645\u062B\u0644\u0627\u064B \u06AF\u0648\u0634\u06CC \u0634\u062E\u0635\u06CC" /></div>
                <div class="fld"><label>\u067E\u0644\u0646</label><select id="lic-plan"><option value="PRO">\u062D\u0631\u0641\u0647\u200C\u0627\u06CC (PRO)</option><option value="FREE">\u0631\u0627\u06CC\u06AF\u0627\u0646 (FREE)</option></select></div>
                <div class="fld"><label>\u0646\u0648\u0639 \u0627\u0639\u062A\u0628\u0627\u0631</label><select id="lic-perm"><option value="0">\u0645\u062F\u062A\u200C\u062F\u0627\u0631</option><option value="1">Pro \u062F\u0627\u0626\u0645\u06CC</option></select></div>
                <div class="fld"><label>\u0645\u062F\u062A (\u0631\u0648\u0632)</label><input id="lic-days" type="number" min="1" max="3650" value="365" /></div>
              </div>
              <div class="row" style="margin-top:10px">
                <div class="fld"><label>\u06CC\u0627\u062F\u062F\u0627\u0634\u062A</label><input id="lic-note" placeholder="\u062A\u0648\u0636\u06CC\u062D \u0627\u062E\u062A\u06CC\u0627\u0631\u06CC" /></div>
                <button type="submit" style="margin-top:20px">\u0635\u062F\u0648\u0631 \u0648 \u0627\u0645\u0636\u0627\u06CC \u0644\u0627\u06CC\u0633\u0646\u0633</button>
              </div>
            </form>
            <div id="token-box" style="display:none;margin-top:12px">
              <label style="font-size:12px;color:var(--muted)">\u062A\u0648\u06A9\u0646 \u0622\u0641\u0644\u0627\u06CC\u0646 \u0627\u0645\u0636\u0627\u0634\u062F\u0647 (MYFIN1...):</label>
              <textarea id="issued-token" rows="3" class="mono" style="width:100%" readonly></textarea>
            </div>
          </section>

          <section class="card">
            <h2 style="margin-top:0">\u062F\u0633\u062A\u06AF\u0627\u0647\u200C\u0647\u0627\u06CC \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u0648 \u062A\u0627\u0631\u06CC\u062E\u0686\u0647 \u0644\u0627\u06CC\u0633\u0646\u0633</h2>
            <div class="tw">
              <table>
                <thead><tr><th>\u062F\u0633\u062A\u06AF\u0627\u0647 / \u062D\u0633\u0627\u0628</th><th>\u0646\u0633\u062E\u0647</th><th>\u067E\u0644\u0646</th><th>\u0627\u0639\u062A\u0628\u0627\u0631</th><th>\u0648\u0636\u0639\u06CC\u062A</th><th>\u0639\u0645\u0644\u06CC\u0627\u062A</th></tr></thead>
                <tbody id="dev-body"></tbody>
              </table>
            </div>
          </section>

          <section class="card">
            <h2 style="margin-top:0">\u067E\u06CC\u06A9\u0631\u0628\u0646\u062F\u06CC\u060C Feature Flags \u0648 \u062A\u0628\u0644\u06CC\u063A\u0627\u062A (Config \u0627\u0645\u0636\u0627\u0634\u062F\u0647)</h2>
            <form onsubmit="return saveConfig(event)">
              <div class="row">
                <div class="fld"><label>\u062D\u062F\u0627\u0642\u0644 \u0646\u0633\u062E\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646\u06CC\u200C\u0634\u062F\u0647</label><input id="cfg-min" /></div>
                <div class="fld"><label>\u0622\u062E\u0631\u06CC\u0646 \u0646\u0633\u062E\u0647 \u0645\u0646\u062A\u0634\u0631\u0634\u062F\u0647</label><input id="cfg-latest" /></div>
                <div class="fld"><label>\u0633\u0642\u0641 \u0628\u0648\u062F\u062C\u0647 \u0631\u0627\u06CC\u06AF\u0627\u0646</label><input id="cfg-budgets" type="number" min="1" max="100" /></div>
                <div class="fld"><label>\u0633\u0642\u0641 \u0647\u062F\u0641 \u0631\u0627\u06CC\u06AF\u0627\u0646</label><input id="cfg-goals" type="number" min="1" max="100" /></div>
                <div class="fld"><label>\u0645\u0627\u0647 \u062A\u0627\u0631\u06CC\u062E\u0686\u0647 \u0631\u0627\u06CC\u06AF\u0627\u0646</label><input id="cfg-months" type="number" min="1" max="60" /></div>
              </div>
              <div class="row" style="margin-top:10px;gap:20px">
                <label class="switch"><input type="checkbox" id="cfg-maint" /> \u062D\u0627\u0644\u062A \u0646\u06AF\u0647\u062F\u0627\u0631\u06CC</label>
                <label class="switch"><input type="checkbox" id="cfg-ads" /> \u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC \u062A\u0628\u0644\u06CC\u063A\u0627\u062A (\u067E\u06CC\u0634\u200C\u0641\u0631\u0636 \u062E\u0627\u0645\u0648\u0634)</label>
                <label class="switch"><input type="checkbox" id="cfg-ad-dash" /> \u0628\u0646\u0631 \u062F\u0627\u0634\u0628\u0648\u0631\u062F</label>
                <label class="switch"><input type="checkbox" id="cfg-ad-rep" /> \u0628\u06CC\u0646\u0627\u0628\u06CC\u0646\u06CC \u06AF\u0632\u0627\u0631\u0634</label>
                <label class="switch"><input type="checkbox" id="cfg-ad-set" /> \u0628\u0646\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A</label>
              </div>
              <div class="row" style="gap:20px">
                <label class="switch"><input type="checkbox" id="ff-tasks" /> \u062A\u0633\u06A9\u200C\u0647\u0627</label>
                <label class="switch"><input type="checkbox" id="ff-wg" /> \u06AF\u0631\u0648\u0647\u200C\u0628\u0646\u062F\u06CC \u06A9\u06CC\u0641\u200C\u067E\u0648\u0644</label>
                <label class="switch"><input type="checkbox" id="ff-adv" /> \u06AF\u0632\u0627\u0631\u0634 \u067E\u06CC\u0634\u0631\u0641\u062A\u0647</label>
                <label class="switch"><input type="checkbox" id="ff-rec" /> \u062A\u0637\u0628\u06CC\u0642 \u0645\u0648\u062C\u0648\u062F\u06CC</label>
                <label class="switch"><input type="checkbox" id="ff-exp" /> \u062E\u0631\u0648\u062C\u06CC \u0648 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646</label>
              </div>
              <button type="submit" style="margin-top:12px">\u0630\u062E\u06CC\u0631\u0647 \u0648 \u0627\u0646\u062A\u0634\u0627\u0631 Config \u0627\u0645\u0636\u0627\u0634\u062F\u0647</button>
            </form>
          </section>

          <section class="card">
            <h2 style="margin-top:0">\u06AF\u0632\u0627\u0631\u0634 \u0631\u0648\u06CC\u062F\u0627\u062F\u0647\u0627\u06CC \u0645\u062F\u06CC\u0631\u06CC\u062A\u06CC (Audit Log \u2014 \u0628\u062F\u0648\u0646 \u062F\u0627\u062F\u0647 \u0645\u0627\u0644\u06CC)</h2>
            <div class="tw">
              <table>
                <thead><tr><th>\u0632\u0645\u0627\u0646</th><th>\u0639\u0627\u0645\u0644</th><th>\u062D\u0633\u0627\u0628 \u0645\u0631\u062A\u0628\u0637</th><th>\u0639\u0645\u0644\u06CC\u0627\u062A</th><th>\u0646\u062A\u06CC\u062C\u0647</th><th>\u062C\u0632\u0626\u06CC\u0627\u062A</th></tr></thead>
                <tbody id="audit-body"></tbody>
              </table>
            </div>
          </section>`}
  </main>
  <script>
    function showMsg(text, err) {
      const el = document.getElementById("banner");
      el.textContent = text;
      el.className = err ? "msg err" : "msg";
      el.style.display = "block";
    }
    async function doTokenLogin(e) {
      e.preventDefault();
      const token = document.getElementById("token").value;
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
      });
      if (!res.ok) return showMsg("\u062A\u0648\u06A9\u0646 \u0646\u0627\u062F\u0631\u0633\u062A \u0627\u0633\u062A", true);
      location.reload();
    }
    async function doAccountLogin(e) {
      e.preventDefault();
      const email = document.getElementById("adm-email").value.trim();
      const password = document.getElementById("adm-pass").value;
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) return showMsg("\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0648\u0631\u0648\u062F \u0645\u062F\u06CC\u0631\u06CC\u062A\u06CC \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A \u06CC\u0627 \u0646\u0642\u0634 ADMIN \u0646\u062F\u0627\u0631\u06CC\u062F", true);
      location.reload();
    }
    async function logout() {
      await fetch("/api/admin/logout", { method: "POST" });
      location.reload();
    }
    function esc(s) {
      return String(s ?? "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
    }
    async function loadOverview() {
      const q = encodeURIComponent((document.getElementById("search-all")?.value || "").trim());
      const res = await fetch("/api/admin/overview?q=" + q);
      if (res.status === 401) return location.reload();
      const data = await res.json();
      document.getElementById("st-users").textContent = data.stats.users;
      document.getElementById("st-pro-users").textContent = data.stats.proUsers;
      document.getElementById("st-devices").textContent = data.stats.devices;
      document.getElementById("st-suspended").textContent = data.stats.suspended;
      document.getElementById("st-cfg").textContent = "v" + data.config.version;

      document.getElementById("cfg-min").value = data.config.minSupportedVersion;
      document.getElementById("cfg-latest").value = data.config.latestVersion;
      document.getElementById("cfg-maint").checked = !!data.config.maintenanceMode;
      document.getElementById("cfg-ads").checked = !!data.config.adsEnabled;
      document.getElementById("cfg-ad-dash").checked = !!data.config.adsPlacements?.dashboardBanner;
      document.getElementById("cfg-ad-rep").checked = !!data.config.adsPlacements?.reportsInterstitial;
      document.getElementById("cfg-ad-set").checked = !!data.config.adsPlacements?.settingsBanner;
      document.getElementById("cfg-budgets").value = data.config.limits?.freeMaxBudgets ?? 5;
      document.getElementById("cfg-goals").value = data.config.limits?.freeMaxGoals ?? 3;
      document.getElementById("cfg-months").value = data.config.limits?.freeHistoryMonths ?? 3;
      document.getElementById("ff-tasks").checked = data.config.featureFlags?.tasks !== false;
      document.getElementById("ff-wg").checked = data.config.featureFlags?.walletGroups !== false;
      document.getElementById("ff-adv").checked = data.config.featureFlags?.advancedReports !== false;
      document.getElementById("ff-rec").checked = data.config.featureFlags?.reconciliation !== false;
      document.getElementById("ff-exp").checked = data.config.featureFlags?.exports !== false;

      const ubody = document.getElementById("user-body");
      ubody.innerHTML = data.users.map(u => \`<tr>
        <td><b>\${esc(u.name)}</b><div class="mono">\${esc(u.email)}</div><div class="mono" style="color:var(--muted)">\${esc(u.id)}</div></td>
        <td class="mono">\${esc(u.createdAt.slice(0, 10))}</td>
        <td><span class="pill free">\${esc(u.role)}</span> <span class="pill \${u.status === "ACTIVE" ? "pro" : "sus"}">\${esc(u.status)}</span>\${u.emailVerified ? ' <span class="pill pro">\u0627\u06CC\u0645\u06CC\u0644 \u062A\u0623\u06CC\u06CC\u062F</span>' : ""}</td>
        <td><span class="pill \${u.currentPlan === "PRO" ? "pro" : "free"}">\${esc(u.currentPlan)}</span>\${u.subscription?.endsAt ? '<div class="mono">' + esc(u.subscription.endsAt.slice(0, 10)) + '</div>' : ""}</td>
        <td>\${u.deviceCount} \u062F\u0633\u062A\u06AF\u0627\u0647</td>
        <td class="row">
          <button class="btn ok sm" onclick="userSub('\${esc(u.id)}', 'PERMANENT_PRO', 365)">Pro \u062F\u0627\u0626\u0645\u06CC</button>
          <button class="btn ghost sm" onclick="userSub('\${esc(u.id)}', 'GRANT_PRO', 365)">Pro \u06F1\u0633\u0627\u0644\u0647</button>
          <button class="btn ghost sm" onclick="userSub('\${esc(u.id)}', 'RENEW', 30)">\u062A\u0645\u062F\u06CC\u062F \u06F3\u06F0\u0631\u0648\u0632</button>
          <button class="btn danger sm" onclick="userSub('\${esc(u.id)}', 'REVOKE', 1)">\u0644\u063A\u0648 Pro</button>
          <button class="btn danger sm" onclick="userStatus('\${esc(u.id)}', '\${u.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE"}')">\${u.status === "ACTIVE" ? "\u062A\u0639\u0644\u06CC\u0642 \u062D\u0633\u0627\u0628" : "\u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC"}</button>
        </td>
      </tr>\`).join("");

      const tbody = document.getElementById("dev-body");
      tbody.innerHTML = data.devices.map(d => {
        const lic = d.license;
        const plan = lic && lic.status === "ACTIVE" ? lic.plan : "FREE";
        const exp = !lic ? "\u2014" : lic.isPermanent ? "\u062F\u0627\u0626\u0645\u06CC" : (lic.expiresAt ? lic.expiresAt.slice(0, 10) : "\u2014");
        return \`<tr>
          <td><b>\${esc(d.label || "\u0628\u062F\u0648\u0646 \u0646\u0627\u0645")}</b><div class="mono">\${esc(d.deviceId)}</div>\${d.userId ? '<div class="mono" style="color:var(--muted)">\u062D\u0633\u0627\u0628: ' + esc(d.userId) + '</div>' : ""}</td>
          <td>\${esc(d.appVersion)}</td>
          <td><span class="pill \${plan === "PRO" ? "pro" : "free"}">\${esc(plan)}</span></td>
          <td>\${esc(exp)}</td>
          <td>\${d.suspended ? '<span class="pill sus">\u0645\u0639\u0644\u0642</span>' : d.deactivatedAt ? '<span class="pill free">\u063A\u06CC\u0631\u0641\u0639\u0627\u0644</span>' : '<span class="pill pro">\u0641\u0639\u0627\u0644</span>'}</td>
          <td class="row">
            <button class="btn ok sm" onclick="grant('\${esc(d.deviceId)}', true)">Pro \u062F\u0627\u0626\u0645\u06CC</button>
            <button class="btn ghost sm" onclick="grant('\${esc(d.deviceId)}', false)">Pro \u06F1\u0633\u0627\u0644\u0647</button>
            <button class="btn danger sm" onclick="toggleSuspend('\${esc(d.deviceId)}', \${!d.suspended})">\${d.suspended ? "\u0631\u0641\u0639 \u062A\u0639\u0644\u06CC\u0642" : "\u062A\u0639\u0644\u06CC\u0642"}</button>
            <button class="btn danger sm" onclick="revokeLic('\${esc(d.deviceId)}')">\u0644\u063A\u0648</button>
            <button class="btn ghost sm" onclick="deactDev('\${esc(d.deviceId)}')">\u063A\u06CC\u0631\u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC</button>
          </td>
        </tr>\`;
      }).join("");

      const abody = document.getElementById("audit-body");
      abody.innerHTML = data.audits.map(a => \`<tr>
        <td class="mono">\${esc(a.createdAt.slice(0, 19).replace("T", " "))}</td>
        <td>\${esc(a.actor)}</td>
        <td class="mono">\${esc(a.accountId || "\u2014")}</td>
        <td><b>\${esc(a.action)}</b></td>
        <td><span class="pill free">\${esc(a.resultingStatus || "\u2014")}</span></td>
        <td class="mono">\${esc(JSON.stringify(a.details))}</td>
      </tr>\`).join("");
    }
    async function userSub(userId, action, days) {
      const res = await fetch("/api/admin/users/subscription", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userId, action, days }),
      });
      const data = await res.json();
      if (!res.ok) return showMsg(data.error || "\u062E\u0637\u0627 \u062F\u0631 \u062A\u063A\u06CC\u06CC\u0631 \u0627\u0634\u062A\u0631\u0627\u06A9", true);
      if (data.envelopes?.[0]?.token) {
        document.getElementById("issued-token").value = data.envelopes[0].token;
        document.getElementById("token-box").style.display = "block";
      }
      showMsg("\u0648\u0636\u0639\u06CC\u062A \u0627\u0634\u062A\u0631\u0627\u06A9 \u06A9\u0627\u0631\u0628\u0631 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0634\u062F.");
      loadOverview();
    }
    async function userStatus(userId, status) {
      const res = await fetch("/api/admin/users/status", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userId, status }),
      });
      if (!res.ok) return showMsg("\u062E\u0637\u0627 \u062F\u0631 \u062A\u063A\u06CC\u06CC\u0631 \u0648\u0636\u0639\u06CC\u062A \u062D\u0633\u0627\u0628", true);
      showMsg(status === "SUSPENDED" ? "\u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631 \u062A\u0639\u0644\u06CC\u0642 \u0634\u062F." : "\u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631 \u0641\u0639\u0627\u0644 \u0634\u062F.");
      loadOverview();
    }
    async function issueLicense(e) {
      e.preventDefault();
      const body = {
        deviceId: document.getElementById("lic-dev").value.trim(),
        userId: document.getElementById("lic-uid").value.trim() || undefined,
        label: document.getElementById("lic-label").value.trim(),
        plan: document.getElementById("lic-plan").value,
        isPermanent: document.getElementById("lic-perm").value === "1",
        days: Number(document.getElementById("lic-days").value || 365),
        note: document.getElementById("lic-note").value.trim(),
      };
      const res = await fetch("/api/admin/devices/license", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) return showMsg(data.error || "\u062E\u0637\u0627 \u062F\u0631 \u0635\u062F\u0648\u0631", true);
      document.getElementById("issued-token").value = data.envelope.token;
      document.getElementById("token-box").style.display = "block";
      showMsg("\u0644\u0627\u06CC\u0633\u0646\u0633 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0635\u0627\u062F\u0631 \u0648 \u0627\u0645\u0636\u0627 \u0634\u062F.");
      loadOverview();
    }
    async function grant(deviceId, permanent) {
      const res = await fetch("/api/admin/devices/license", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ deviceId, plan: "PRO", isPermanent: permanent, days: 365 }),
      });
      const data = await res.json();
      if (!res.ok) return showMsg(data.error || "\u062E\u0637\u0627", true);
      document.getElementById("issued-token").value = data.envelope.token;
      document.getElementById("token-box").style.display = "block";
      showMsg("\u0644\u0627\u06CC\u0633\u0646\u0633 \u062F\u0633\u062A\u06AF\u0627\u0647 \u0635\u0627\u062F\u0631 \u0634\u062F.");
      loadOverview();
    }
    async function toggleSuspend(deviceId, suspended) {
      const res = await fetch("/api/admin/devices/suspend", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ deviceId, suspended }),
      });
      if (!res.ok) return showMsg("\u062E\u0637\u0627 \u062F\u0631 \u062A\u063A\u06CC\u06CC\u0631 \u0648\u0636\u0639\u06CC\u062A \u062A\u0639\u0644\u06CC\u0642", true);
      showMsg(suspended ? "\u062F\u0633\u062A\u06AF\u0627\u0647 \u0645\u0639\u0644\u0642 \u0634\u062F." : "\u062A\u0639\u0644\u06CC\u0642 \u062F\u0633\u062A\u06AF\u0627\u0647 \u0628\u0631\u062F\u0627\u0634\u062A\u0647 \u0634\u062F.");
      loadOverview();
    }
    async function revokeLic(deviceId) {
      const res = await fetch("/api/admin/devices/revoke", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ deviceId }),
      });
      if (!res.ok) return showMsg("\u062E\u0637\u0627 \u062F\u0631 \u0644\u063A\u0648 \u0644\u0627\u06CC\u0633\u0646\u0633", true);
      showMsg("\u0644\u0627\u06CC\u0633\u0646\u0633 \u062F\u0633\u062A\u06AF\u0627\u0647 \u0644\u063A\u0648 \u0634\u062F.");
      loadOverview();
    }
    async function deactDev(deviceId) {
      const res = await fetch("/api/admin/devices/deactivate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ deviceId }),
      });
      if (!res.ok) return showMsg("\u062E\u0637\u0627 \u062F\u0631 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC \u062F\u0633\u062A\u06AF\u0627\u0647", true);
      showMsg("\u062F\u0633\u062A\u06AF\u0627\u0647 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0634\u062F.");
      loadOverview();
    }
    async function saveConfig(e) {
      e.preventDefault();
      const body = {
        minSupportedVersion: document.getElementById("cfg-min").value.trim() || "1.0.0",
        latestVersion: document.getElementById("cfg-latest").value.trim() || "1.0.0",
        maintenanceMode: document.getElementById("cfg-maint").checked,
        adsEnabled: document.getElementById("cfg-ads").checked,
        adsPlacements: {
          dashboardBanner: document.getElementById("cfg-ad-dash").checked,
          reportsInterstitial: document.getElementById("cfg-ad-rep").checked,
          settingsBanner: document.getElementById("cfg-ad-set").checked,
        },
        featureFlags: {
          tasks: document.getElementById("ff-tasks").checked,
          walletGroups: document.getElementById("ff-wg").checked,
          advancedReports: document.getElementById("ff-adv").checked,
          reconciliation: document.getElementById("ff-rec").checked,
          exports: document.getElementById("ff-exp").checked,
        },
        limits: {
          freeMaxBudgets: Number(document.getElementById("cfg-budgets").value || 5),
          freeMaxGoals: Number(document.getElementById("cfg-goals").value || 3),
          freeHistoryMonths: Number(document.getElementById("cfg-months").value || 3),
        },
      };
      const res = await fetch("/api/admin/config", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) return showMsg("\u062E\u0637\u0627 \u062F\u0631 \u0630\u062E\u06CC\u0631\u0647 \u067E\u06CC\u06A9\u0631\u0628\u0646\u062F\u06CC", true);
      showMsg("\u067E\u06CC\u06A9\u0631\u0628\u0646\u062F\u06CC \u062C\u062F\u06CC\u062F \u0630\u062E\u06CC\u0631\u0647 \u0648 \u0628\u0627 \u06A9\u0644\u06CC\u062F Ed25519 \u0627\u0645\u0636\u0627 \u0634\u062F.");
      loadOverview();
    }
    ${authenticated ? "loadOverview();" : ""}
  </script>
</body>
</html>`;
}

// src/server.ts
var FINANCIAL_FORBIDDEN_KEYS = /* @__PURE__ */ new Set([
  "transactions",
  "transaction",
  "wallets",
  "wallet",
  "balance",
  "balances",
  "amount",
  "amounts",
  "budgets",
  "budget",
  "goals",
  "goal",
  "debts",
  "debt",
  "investments",
  "investment",
  "payments",
  "payment",
  "income",
  "expense"
]);
var ADMIN_COOKIE = "myfin_ctrl_admin";
var MAX_ACTIVE_DEVICES_PER_USER = 5;
var registerSchema = z.object({
  name: z.string().trim().min(2).max(60),
  email: z.string().trim().email().max(160),
  password: z.string().min(8).max(128),
  deviceId: z.string().trim().min(4).max(128).optional(),
  label: z.string().trim().max(80).optional(),
  appVersion: z.string().trim().max(32).optional(),
  platform: z.string().trim().max(32).optional()
});
var loginSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(1).max(128),
  deviceId: z.string().trim().min(4).max(128).optional(),
  label: z.string().trim().max(80).optional(),
  appVersion: z.string().trim().max(32).optional(),
  platform: z.string().trim().max(32).optional()
});
var refreshSchema = z.object({
  refreshToken: z.string().trim().min(10).max(512),
  deviceId: z.string().trim().min(4).max(128).optional()
});
var forgotSchema = z.object({
  email: z.string().trim().email().max(160)
});
var resetPasswordSchema = z.object({
  email: z.string().trim().email().max(160),
  code: z.string().trim().min(4).max(64),
  newPassword: z.string().min(8).max(128)
});
var confirmVerifySchema = z.object({
  code: z.string().trim().min(4).max(64)
});
var configRequestSchema = z.object({
  deviceId: z.string().min(4).max(128).optional(),
  appVersion: z.string().min(1).max(32).optional(),
  platform: z.string().min(1).max(32).optional()
});
var deviceRegisterSchema = z.object({
  deviceId: z.string().trim().min(4).max(128),
  label: z.string().trim().max(80).optional(),
  appVersion: z.string().trim().min(1).max(32).optional(),
  platform: z.string().trim().min(1).max(32).optional()
});
var activateSchema = z.object({
  deviceId: z.string().trim().min(4).max(128),
  appVersion: z.string().trim().min(1).max(32).optional(),
  platform: z.string().trim().min(1).max(32).optional()
});
var issueLicenseSchema = z.object({
  deviceId: z.string().trim().min(4).max(128),
  userId: z.string().trim().min(1).max(128).optional(),
  label: z.string().trim().max(80).optional(),
  plan: z.enum(["FREE", "PRO"]),
  isPermanent: z.boolean().default(false),
  days: z.number().int().min(1).max(3650).default(365),
  maxOfflineDays: z.number().int().min(1).max(3650).default(30),
  note: z.string().trim().max(240).optional()
});
var userSubscriptionSchema = z.object({
  userId: z.string().trim().min(1).max(128),
  action: z.enum(["GRANT_PRO", "PERMANENT_PRO", "RENEW", "REVOKE"]),
  days: z.number().int().min(1).max(3650).default(365),
  note: z.string().trim().max(240).optional()
});
var userStatusSchema = z.object({
  userId: z.string().trim().min(1).max(128),
  status: z.enum(["ACTIVE", "SUSPENDED"]),
  reason: z.string().trim().max(240).optional()
});
var suspendSchema = z.object({
  deviceId: z.string().trim().min(4).max(128),
  suspended: z.boolean(),
  reason: z.string().trim().max(240).optional()
});
var updateConfigSchema = z.object({
  minSupportedVersion: z.string().trim().min(1).max(32),
  latestVersion: z.string().trim().min(1).max(32),
  maintenanceMode: z.boolean(),
  adsEnabled: z.boolean(),
  adsPlacements: z.object({
    dashboardBanner: z.boolean(),
    reportsInterstitial: z.boolean(),
    settingsBanner: z.boolean()
  }),
  featureFlags: z.record(z.string(), z.boolean()),
  limits: z.record(z.string(), z.number().int().min(1).max(1e4))
});
function containsForbiddenFinancialField(value) {
  if (!value || typeof value !== "object") return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = containsForbiddenFinancialField(item);
      if (hit) return hit;
    }
    return null;
  }
  for (const [key, nested] of Object.entries(value)) {
    if (FINANCIAL_FORBIDDEN_KEYS.has(key.toLowerCase())) {
      return key;
    }
    const hit = containsForbiddenFinancialField(nested);
    if (hit) return hit;
  }
  return null;
}
function parseCookies(req) {
  const header = req.headers.cookie ?? "";
  const out = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = val;
  }
  return out;
}
function clientIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.trim()) {
    return fwd.split(",")[0].trim();
  }
  return req.socket?.remoteAddress ?? "unknown";
}
function corsHeaders(req) {
  const origin = req.headers.origin;
  if (!origin) return {};
  if (origin === "https://localhost" || origin === "http://localhost" || origin === "capacitor://localhost" || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
    return {
      "access-control-allow-origin": origin,
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": "content-type, authorization",
      "access-control-allow-methods": "GET, POST, OPTIONS",
      vary: "Origin"
    };
  }
  return {};
}
async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 65536) {
      throw new Error("PAYLOAD_TOO_LARGE");
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {};
  return JSON.parse(text);
}
function sendJson(req, res, status, body) {
  res.writeHead(status, {
    ...corsHeaders(req),
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff"
  });
  res.end(JSON.stringify(body));
}
function sendHtml(res, status, html) {
  res.writeHead(status, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY"
  });
  res.end(html);
}
function publicUserDto(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    emailVerified: user.emailVerified,
    role: user.role,
    status: user.status,
    createdAt: user.createdAt
  };
}
function createControlPlaneHandler(options) {
  const { repo, signer, adminSecret, adminAccessToken } = options;
  const emailDispatcher = options.emailDispatcher ?? defaultEmailDispatcher;
  const now = options.now ?? (() => /* @__PURE__ */ new Date());
  const rateLimiter = new SlidingRateLimiter();
  const authLimit = options.rateLimits?.authMaxPerMinute ?? 15;
  const recoveryLimit = options.rateLimits?.recoveryMaxPerMinute ?? 10;
  const licenseLimit = options.rateLimits?.licenseMaxPerMinute ?? 30;
  const accessTokenTtl = options.accessTokenTtlSeconds ?? 900;
  async function resolveAdminActor(req) {
    const auth = req.headers.authorization;
    if (auth && auth.startsWith("Bearer ")) {
      const token = auth.slice(7).trim();
      if (safeTokenCompare(token, adminAccessToken)) {
        return { actor: "admin-token", actorId: null };
      }
      const claims = verifyAccessToken(token, adminSecret, now().getTime());
      if (claims && (claims.role === "ADMIN" || claims.role === "SUPER_ADMIN")) {
        const user = await repo.findUserById(claims.sub);
        if (user && user.status === "ACTIVE" && (user.role === "ADMIN" || user.role === "SUPER_ADMIN")) {
          return { actor: user.email, actorId: user.id };
        }
      }
      return null;
    }
    const cookies = parseCookies(req);
    const session = verifyAdminSessionCookie(cookies[ADMIN_COOKIE], adminSecret);
    if (!session) return null;
    return {
      actor: session.actorId === "admin" ? "admin-panel" : session.actorId,
      actorId: session.actorId === "admin" ? null : session.actorId
    };
  }
  async function resolveAuthenticatedUser(req) {
    const auth = req.headers.authorization;
    if (!auth || !auth.startsWith("Bearer ")) return null;
    const token = auth.slice(7).trim();
    const claims = verifyAccessToken(token, adminSecret, now().getTime());
    if (!claims) return null;
    const user = await repo.findUserById(claims.sub);
    if (!user || user.status !== "ACTIVE") return null;
    return { user, deviceId: claims.deviceId };
  }
  async function buildLicenseEnvelope(deviceId, accountUserId) {
    const current = now();
    const currentIso = current.toISOString();
    const [device, activeLicense, config] = await Promise.all([
      repo.getDevice(deviceId),
      repo.getActiveLicenseForDevice(deviceId),
      repo.getConfig()
    ]);
    const effectiveUserId = accountUserId ?? device?.userId ?? activeLicense?.userId ?? null;
    const [user, subscription] = effectiveUserId ? await Promise.all([
      repo.findUserById(effectiveUserId),
      repo.getActiveSubscriptionForUser(effectiveUserId, currentIso)
    ]) : [null, null];
    const accountSuspended = Boolean(user && user.status === "SUSPENDED");
    const deviceSuspended = Boolean(device?.suspended);
    const deviceDeactivated = Boolean(device?.deactivatedAt);
    const licenseExpired = activeLicense && !activeLicense.isPermanent && activeLicense.expiresAt !== null && Date.parse(activeLicense.expiresAt) <= current.getTime();
    const licenseRevoked = Boolean(
      activeLicense && (activeLicense.status === "REVOKED" || activeLicense.revokedAt)
    );
    const subIsPro = Boolean(subscription && subscription.plan === "PRO");
    const licIsPro = Boolean(
      activeLicense && activeLicense.status === "ACTIVE" && activeLicense.plan === "PRO" && !licenseExpired && !licenseRevoked
    );
    const ownerPermanent = Boolean(device?.isOwnerPermanent);
    const effectivePro = !accountSuspended && !deviceSuspended && !deviceDeactivated && (ownerPermanent || subIsPro || licIsPro);
    const permanent = effectivePro && (ownerPermanent || Boolean(subIsPro && subscription?.endsAt === null) || Boolean(licIsPro && activeLicense?.isPermanent));
    let expiresAt = null;
    if (effectivePro && !permanent) {
      const candidates = [
        subIsPro ? subscription?.endsAt ?? null : null,
        licIsPro ? activeLicense?.expiresAt ?? null : null
      ].filter((v) => Boolean(v));
      candidates.sort((a, b) => Date.parse(b) - Date.parse(a));
      expiresAt = candidates[0] ?? null;
    }
    const licenseRecord = activeLicense ?? (effectiveUserId && device ? await repo.issueLicense({
      userId: effectiveUserId,
      deviceId,
      plan: effectivePro ? "PRO" : "FREE",
      isPermanent: permanent,
      expiresAt,
      maxOfflineDays: permanent ? 3650 : 30,
      features: config.featureFlags,
      limits: config.limits
    }) : null);
    const payload = {
      v: 2,
      kind: "myfin.license",
      licenseId: licenseRecord?.id ?? randomUUID3(),
      accountId: effectiveUserId ?? "local",
      jti: licenseRecord?.tokenJti || randomUUID3(),
      deviceId,
      plan: effectivePro ? "PRO" : "FREE",
      permanent,
      suspended: accountSuspended || deviceSuspended,
      ...licenseRevoked || deviceDeactivated ? { revoked: true } : {},
      issuedAt: currentIso,
      expiresAt,
      maxOfflineDays: permanent ? 3650 : licenseRecord?.maxOfflineDays ?? 30,
      features: config.featureFlags,
      limits: config.limits,
      ...licenseRecord?.note ? { note: licenseRecord.note } : {}
    };
    return signer.signPayload(payload);
  }
  async function buildConfigEnvelope() {
    const current = now();
    const cfg = await repo.getConfig();
    const payload = {
      v: 1,
      kind: "myfin.config",
      version: cfg.version,
      issuedAt: current.toISOString(),
      expiresAt: new Date(current.getTime() + 7 * 864e5).toISOString(),
      minSupportedVersion: cfg.minSupportedVersion,
      latestVersion: cfg.latestVersion,
      maintenanceMode: cfg.maintenanceMode,
      ads: {
        enabled: cfg.adsEnabled,
        placements: cfg.adsPlacements
      },
      featureFlags: cfg.featureFlags,
      limits: cfg.limits
    };
    return signer.signPayload(payload);
  }
  async function issueSessionTokens(user, deviceId) {
    const current = now();
    const access = issueAccessToken(
      {
        userId: user.id,
        email: user.email,
        role: user.role,
        deviceId,
        ttlSeconds: accessTokenTtl
      },
      adminSecret,
      current.getTime()
    );
    const refresh = generateRefreshToken();
    const familyId = randomUUID3();
    const refreshExpiresAt = new Date(
      current.getTime() + 30 * 864e5
    ).toISOString();
    await repo.createRefreshToken({
      userId: user.id,
      deviceId: deviceId ?? "",
      familyId,
      tokenHash: refresh.hash,
      expiresAt: refreshExpiresAt
    });
    return {
      accessToken: access.token,
      accessTokenExpiresAt: access.expiresAt,
      refreshToken: refresh.raw,
      refreshTokenExpiresAt: refreshExpiresAt
    };
  }
  return async function handler2(req, res) {
    const url = new URL(req.url ?? "/", "http://localhost");
    const pathname = url.pathname;
    const method = (req.method ?? "GET").toUpperCase();
    const ip = clientIp(req);
    if (method === "OPTIONS") {
      res.writeHead(204, { ...corsHeaders(req), "cache-control": "no-store" });
      res.end();
      return;
    }
    if (method === "GET" && pathname === "/health") {
      return sendJson(req, res, 200, {
        ok: true,
        service: "myfin-control-plane",
        publicKeyHex: signer.publicKeyHex
      });
    }
    if (method === "GET" && pathname === "/admin") {
      const adminActor = await resolveAdminActor(req);
      return sendHtml(
        res,
        200,
        renderAdminHtml(Boolean(adminActor), signer.publicKeyHex)
      );
    }
    if (method === "POST" && pathname === "/api/admin/login") {
      if (!rateLimiter.check(`admin-login:${ip}`, authLimit, 6e4, now().getTime())) {
        return sendJson(req, res, 429, { error: "\u062A\u0639\u062F\u0627\u062F \u062A\u0644\u0627\u0634\u200C\u0647\u0627\u06CC \u0648\u0631\u0648\u062F \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 \u0627\u0633\u062A" });
      }
      try {
        const raw = await readJsonBody(req);
        let cookieValue = null;
        if (typeof raw?.token === "string" && raw.token.trim()) {
          if (safeTokenCompare(raw.token.trim(), adminAccessToken)) {
            cookieValue = createAdminSessionCookie(adminSecret, {
              actorId: "admin",
              role: "SUPER_ADMIN"
            });
          }
        } else if (typeof raw?.email === "string" && typeof raw?.password === "string") {
          const user = await repo.findUserByEmail(raw.email);
          const hash = user ? await repo.getCredentialPasswordHash(user.id) : null;
          if (user && user.status === "ACTIVE" && (user.role === "ADMIN" || user.role === "SUPER_ADMIN") && hash && await verifyPassword(hash, raw.password)) {
            cookieValue = createAdminSessionCookie(adminSecret, {
              actorId: user.id,
              role: user.role
            });
          }
        }
        if (!cookieValue) {
          return sendJson(req, res, 401, { error: "\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0648\u0631\u0648\u062F \u0645\u062F\u06CC\u0631\u06CC\u062A\u06CC \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A" });
        }
        res.setHeader(
          "Set-Cookie",
          `${ADMIN_COOKIE}=${cookieValue}; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200`
        );
        return sendJson(req, res, 200, { ok: true });
      } catch {
        return sendJson(req, res, 400, { error: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0646\u0627\u0645\u0639\u062A\u0628\u0631" });
      }
    }
    if (method === "POST" && pathname === "/api/admin/logout") {
      res.setHeader(
        "Set-Cookie",
        `${ADMIN_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
      );
      return sendJson(req, res, 200, { ok: true });
    }
    if (pathname.startsWith("/v1/")) {
      let raw = {};
      if (method === "POST") {
        try {
          raw = await readJsonBody(req);
        } catch {
          return sendJson(req, res, 400, { error: "JSON \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A" });
        }
        const forbiddenField = containsForbiddenFinancialField(raw);
        if (forbiddenField) {
          return sendJson(req, res, 400, {
            error: `\u0633\u0631\u0648\u06CC\u0633 \u06A9\u0646\u062A\u0631\u0644 \u0645\u062C\u0627\u0632 \u0628\u0647 \u062F\u0631\u06CC\u0627\u0641\u062A \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0645\u0627\u0644\u06CC \u0646\u06CC\u0633\u062A (${forbiddenField})`
          });
        }
      } else if (method !== "GET") {
        return sendJson(req, res, 405, { error: "Method Not Allowed" });
      }
      if (method === "POST" && pathname === "/v1/auth/register") {
        if (!rateLimiter.check(`register:${ip}`, authLimit, 6e4, now().getTime())) {
          return sendJson(req, res, 429, { error: "\u062A\u0639\u062F\u0627\u062F \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627 \u0632\u06CC\u0627\u062F \u0627\u0633\u062A\u061B \u06A9\u0645\u06CC \u0635\u0628\u0631 \u06A9\u0646\u06CC\u062F" });
        }
        const parsed = registerSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, {
            error: "\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u062B\u0628\u062A\u200C\u0646\u0627\u0645 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A\u061B \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0628\u0627\u06CC\u062F \u062D\u062F\u0627\u0642\u0644 \u06F8 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631 \u0628\u0627\u0634\u062F"
          });
        }
        const passwordHash = await hashPassword(parsed.data.password);
        let user;
        try {
          user = await repo.createUserWithCredential({
            name: parsed.data.name,
            email: parsed.data.email,
            passwordHash
          });
        } catch (err) {
          if (err instanceof Error && err.message === "DUPLICATE_EMAIL") {
            return sendJson(req, res, 409, {
              error: "\u062D\u0633\u0627\u0628\u06CC \u0628\u0627 \u0627\u06CC\u0646 \u0627\u06CC\u0645\u06CC\u0644 \u0627\u0632 \u0642\u0628\u0644 \u062B\u0628\u062A \u0634\u062F\u0647 \u0627\u0633\u062A"
            });
          }
          throw err;
        }
        const otp = generateOtpCode();
        await repo.createVerification({
          identifier: `mobile-verify:${user.id}`,
          valueHash: otp.hash,
          expiresAt: new Date(now().getTime() + 30 * 6e4).toISOString()
        });
        await emailDispatcher.sendVerificationCode({
          to: user.email,
          name: user.name,
          code: otp.code
        });
        let license = null;
        if (parsed.data.deviceId) {
          await repo.upsertDeviceSeen({
            deviceId: parsed.data.deviceId,
            userId: user.id,
            label: parsed.data.label,
            appVersion: parsed.data.appVersion,
            platform: parsed.data.platform
          });
          license = await buildLicenseEnvelope(parsed.data.deviceId, user.id);
        }
        const tokens = await issueSessionTokens(user, parsed.data.deviceId ?? null);
        await repo.appendAudit({
          actor: user.email,
          actorId: user.id,
          accountId: user.id,
          action: "account.registered",
          targetType: "user",
          targetId: user.id,
          resultingStatus: "ACTIVE",
          details: { deviceBound: Boolean(parsed.data.deviceId) }
        });
        return sendJson(req, res, 201, {
          user: publicUserDto(user),
          ...tokens,
          license
        });
      }
      if (method === "POST" && pathname === "/v1/auth/login") {
        if (!rateLimiter.check(`login:${ip}`, authLimit, 6e4, now().getTime())) {
          return sendJson(req, res, 429, { error: "\u062A\u0639\u062F\u0627\u062F \u062A\u0644\u0627\u0634\u200C\u0647\u0627\u06CC \u0648\u0631\u0648\u062F \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 \u0627\u0633\u062A" });
        }
        const parsed = loginSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "\u0627\u06CC\u0645\u06CC\u0644 \u0648 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0631\u0627 \u0635\u062D\u06CC\u062D \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F" });
        }
        const user = await repo.findUserByEmail(parsed.data.email);
        const hash = user ? await repo.getCredentialPasswordHash(user.id) : null;
        if (!user || !hash || !await verifyPassword(hash, parsed.data.password)) {
          return sendJson(req, res, 401, { error: "\u0627\u06CC\u0645\u06CC\u0644 \u06CC\u0627 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0627\u0634\u062A\u0628\u0627\u0647 \u0627\u0633\u062A" });
        }
        if (user.status !== "ACTIVE") {
          return sendJson(req, res, 403, { error: "\u0627\u06CC\u0646 \u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0645\u0648\u0642\u062A\u0627\u064B \u062A\u0639\u0644\u06CC\u0642 \u0634\u062F\u0647 \u0627\u0633\u062A" });
        }
        let license = null;
        if (parsed.data.deviceId) {
          const activeDevices = (await repo.listDevicesForUser(user.id)).filter(
            (d) => !d.deactivatedAt && d.deviceId !== parsed.data.deviceId
          );
          if (activeDevices.length >= MAX_ACTIVE_DEVICES_PER_USER) {
            return sendJson(req, res, 403, {
              error: "\u0633\u0642\u0641 \u062A\u0639\u062F\u0627\u062F \u062F\u0633\u062A\u06AF\u0627\u0647\u200C\u0647\u0627\u06CC \u0645\u062A\u0635\u0644 \u0628\u0647 \u0627\u06CC\u0646 \u062D\u0633\u0627\u0628 \u067E\u0631 \u0634\u062F\u0647 \u0627\u0633\u062A\u061B \u0627\u0628\u062A\u062F\u0627 \u06CC\u06A9\u06CC \u0627\u0632 \u062F\u0633\u062A\u06AF\u0627\u0647\u200C\u0647\u0627\u06CC \u0642\u0628\u0644\u06CC \u0631\u0627 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u06A9\u0646\u06CC\u062F"
            });
          }
          await repo.upsertDeviceSeen({
            deviceId: parsed.data.deviceId,
            userId: user.id,
            label: parsed.data.label,
            appVersion: parsed.data.appVersion,
            platform: parsed.data.platform
          });
          license = await buildLicenseEnvelope(parsed.data.deviceId, user.id);
        }
        const tokens = await issueSessionTokens(user, parsed.data.deviceId ?? null);
        return sendJson(req, res, 200, {
          user: publicUserDto(user),
          ...tokens,
          license
        });
      }
      if (method === "POST" && pathname === "/v1/auth/refresh") {
        if (!rateLimiter.check(`refresh:${ip}`, licenseLimit, 6e4, now().getTime())) {
          return sendJson(req, res, 429, { error: "\u062A\u0639\u062F\u0627\u062F \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627 \u0632\u06CC\u0627\u062F \u0627\u0633\u062A" });
        }
        const parsed = refreshSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "\u062A\u0648\u06A9\u0646 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A" });
        }
        const currentIso = now().toISOString();
        const existing = await repo.findRefreshTokenByHash(
          hashOpaqueSecret(parsed.data.refreshToken)
        );
        if (!existing) {
          return sendJson(req, res, 401, { error: "\u0646\u0634\u0633\u062A \u06A9\u0627\u0631\u0628\u0631\u06CC \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A" });
        }
        if (existing.revokedAt) {
          await repo.revokeRefreshFamily(existing.familyId, currentIso);
          await repo.appendAudit({
            actor: "system",
            actorId: null,
            accountId: existing.userId,
            action: "auth.refresh_replay_detected",
            targetType: "user",
            targetId: existing.userId,
            resultingStatus: "FAMILY_REVOKED",
            details: { familyId: existing.familyId }
          });
          return sendJson(req, res, 401, { error: "\u0646\u0634\u0633\u062A \u06A9\u0627\u0631\u0628\u0631\u06CC \u0644\u063A\u0648 \u0634\u062F\u0647 \u0627\u0633\u062A" });
        }
        if (Date.parse(existing.expiresAt) <= now().getTime()) {
          return sendJson(req, res, 401, { error: "\u0627\u0639\u062A\u0628\u0627\u0631 \u0646\u0634\u0633\u062A \u0628\u0647 \u067E\u0627\u06CC\u0627\u0646 \u0631\u0633\u06CC\u062F\u0647 \u0627\u0633\u062A" });
        }
        const user = await repo.findUserById(existing.userId);
        if (!user || user.status !== "ACTIVE") {
          await repo.revokeRefreshFamily(existing.familyId, currentIso);
          return sendJson(req, res, 403, { error: "\u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0627\u0633\u062A" });
        }
        const nextRefresh = generateRefreshToken();
        const nextExpiresAt = new Date(now().getTime() + 30 * 864e5).toISOString();
        await repo.rotateRefreshToken({
          currentId: existing.id,
          userId: user.id,
          deviceId: parsed.data.deviceId ?? existing.deviceId,
          familyId: existing.familyId,
          nextTokenHash: nextRefresh.hash,
          expiresAt: nextExpiresAt,
          nowIso: currentIso
        });
        const access = issueAccessToken(
          {
            userId: user.id,
            email: user.email,
            role: user.role,
            deviceId: parsed.data.deviceId ?? (existing.deviceId || null),
            ttlSeconds: accessTokenTtl
          },
          adminSecret,
          now().getTime()
        );
        return sendJson(req, res, 200, {
          user: publicUserDto(user),
          accessToken: access.token,
          accessTokenExpiresAt: access.expiresAt,
          refreshToken: nextRefresh.raw,
          refreshTokenExpiresAt: nextExpiresAt
        });
      }
      if (method === "POST" && pathname === "/v1/auth/logout") {
        const body = raw;
        if (typeof body?.refreshToken === "string" && body.refreshToken.trim()) {
          const rec = await repo.findRefreshTokenByHash(
            hashOpaqueSecret(body.refreshToken.trim())
          );
          if (rec) {
            await repo.revokeRefreshFamily(rec.familyId, now().toISOString());
          }
        }
        return sendJson(req, res, 200, { ok: true });
      }
      if (method === "POST" && pathname === "/v1/auth/forgot-password") {
        const parsed = forgotSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "\u0627\u06CC\u0645\u06CC\u0644 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A" });
        }
        const emailKey = parsed.data.email.toLowerCase();
        if (!rateLimiter.check(`forgot:${ip}:${emailKey}`, recoveryLimit, 6e4, now().getTime())) {
          return sendJson(req, res, 429, { error: "\u062A\u0639\u062F\u0627\u062F \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627 \u0632\u06CC\u0627\u062F \u0627\u0633\u062A" });
        }
        const user = await repo.findUserByEmail(emailKey);
        if (user && user.status === "ACTIVE") {
          const otp = generateOtpCode();
          await repo.createVerification({
            identifier: `mobile-reset:${user.email}`,
            valueHash: otp.hash,
            expiresAt: new Date(now().getTime() + 60 * 6e4).toISOString()
          });
          await emailDispatcher.sendPasswordResetCode({
            to: user.email,
            name: user.name,
            code: otp.code
          });
        }
        return sendJson(req, res, 200, {
          ok: true,
          message: "\u062F\u0631 \u0635\u0648\u0631\u062A \u0648\u062C\u0648\u062F \u062D\u0633\u0627\u0628\u060C \u06A9\u062F \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0628\u0647 \u0627\u06CC\u0645\u06CC\u0644 \u0627\u0631\u0633\u0627\u0644 \u0634\u062F."
        });
      }
      if (method === "POST" && pathname === "/v1/auth/reset-password") {
        if (!rateLimiter.check(`reset:${ip}`, recoveryLimit, 6e4, now().getTime())) {
          return sendJson(req, res, 429, { error: "\u062A\u0639\u062F\u0627\u062F \u062A\u0644\u0627\u0634\u200C\u0647\u0627 \u0632\u06CC\u0627\u062F \u0627\u0633\u062A" });
        }
        const parsed = resetPasswordSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A" });
        }
        const user = await repo.findUserByEmail(parsed.data.email);
        if (!user) {
          return sendJson(req, res, 400, { error: "\u06A9\u062F \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u06CC\u0627 \u0645\u0646\u0642\u0636\u06CC \u0627\u0633\u062A" });
        }
        const consumed = await repo.consumeVerification(
          `mobile-reset:${user.email}`,
          hashOpaqueSecret(parsed.data.code),
          now().toISOString()
        );
        if (!consumed) {
          return sendJson(req, res, 400, { error: "\u06A9\u062F \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u06CC\u0627 \u0645\u0646\u0642\u0636\u06CC \u0627\u0633\u062A" });
        }
        const newHash = await hashPassword(parsed.data.newPassword);
        await repo.setUserPassword(user.id, newHash);
        await repo.appendAudit({
          actor: user.email,
          actorId: user.id,
          accountId: user.id,
          action: "account.password_reset",
          targetType: "user",
          targetId: user.id,
          resultingStatus: "SESSIONS_REVOKED",
          details: {}
        });
        return sendJson(req, res, 200, { ok: true });
      }
      if (method === "POST" && pathname === "/v1/auth/verify-email/request") {
        const session = await resolveAuthenticatedUser(req);
        if (!session) {
          return sendJson(req, res, 401, { error: "\u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A \u0644\u0627\u0632\u0645 \u0627\u0633\u062A" });
        }
        if (!rateLimiter.check(
          `verify-req:${session.user.id}`,
          recoveryLimit,
          6e4,
          now().getTime()
        )) {
          return sendJson(req, res, 429, { error: "\u062A\u0639\u062F\u0627\u062F \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627 \u0632\u06CC\u0627\u062F \u0627\u0633\u062A" });
        }
        const otp = generateOtpCode();
        await repo.createVerification({
          identifier: `mobile-verify:${session.user.id}`,
          valueHash: otp.hash,
          expiresAt: new Date(now().getTime() + 30 * 6e4).toISOString()
        });
        await emailDispatcher.sendVerificationCode({
          to: session.user.email,
          name: session.user.name,
          code: otp.code
        });
        return sendJson(req, res, 200, { ok: true });
      }
      if (method === "POST" && pathname === "/v1/auth/verify-email/confirm") {
        const session = await resolveAuthenticatedUser(req);
        if (!session) {
          return sendJson(req, res, 401, { error: "\u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A \u0644\u0627\u0632\u0645 \u0627\u0633\u062A" });
        }
        const parsed = confirmVerifySchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "\u06A9\u062F \u062A\u0623\u06CC\u06CC\u062F \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A" });
        }
        const consumed = await repo.consumeVerification(
          `mobile-verify:${session.user.id}`,
          hashOpaqueSecret(parsed.data.code),
          now().toISOString()
        );
        if (!consumed) {
          return sendJson(req, res, 400, { error: "\u06A9\u062F \u062A\u0623\u06CC\u06CC\u062F \u0646\u0627\u062F\u0631\u0633\u062A \u06CC\u0627 \u0645\u0646\u0642\u0636\u06CC \u0627\u0633\u062A" });
        }
        await repo.setEmailVerified(session.user.id, true);
        return sendJson(req, res, 200, { ok: true, emailVerified: true });
      }
      if (method === "GET" && pathname === "/v1/account/me") {
        const session = await resolveAuthenticatedUser(req);
        if (!session) {
          return sendJson(req, res, 401, { error: "\u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A \u0644\u0627\u0632\u0645 \u0627\u0633\u062A" });
        }
        const currentIso = now().toISOString();
        const [devices, subscription, licenses] = await Promise.all([
          repo.listDevicesForUser(session.user.id),
          repo.getActiveSubscriptionForUser(session.user.id, currentIso),
          repo.listLicenses({ userId: session.user.id })
        ]);
        return sendJson(req, res, 200, {
          account: publicUserDto(session.user),
          subscription,
          devices,
          licenses: licenses.slice(0, 10)
        });
      }
      if (method === "POST" && pathname === "/v1/config") {
        const parsed = configRequestSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "\u067E\u0627\u0631\u0627\u0645\u062A\u0631\u0647\u0627\u06CC \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A" });
        }
        if (parsed.data.deviceId) {
          await repo.upsertDeviceSeen({
            deviceId: parsed.data.deviceId,
            appVersion: parsed.data.appVersion,
            platform: parsed.data.platform
          });
        }
        const envelope = await buildConfigEnvelope();
        return sendJson(req, res, 200, envelope);
      }
      if (method === "POST" && pathname === "/v1/devices/register") {
        const session = await resolveAuthenticatedUser(req);
        if (!session) {
          return sendJson(req, res, 401, { error: "\u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A \u0644\u0627\u0632\u0645 \u0627\u0633\u062A" });
        }
        if (!rateLimiter.check(`devreg:${session.user.id}`, licenseLimit, 6e4, now().getTime())) {
          return sendJson(req, res, 429, { error: "\u062A\u0639\u062F\u0627\u062F \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627 \u0632\u06CC\u0627\u062F \u0627\u0633\u062A" });
        }
        const parsed = deviceRegisterSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "\u0645\u0634\u062E\u0635\u0627\u062A \u062F\u0633\u062A\u06AF\u0627\u0647 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A" });
        }
        const activeDevices = (await repo.listDevicesForUser(session.user.id)).filter(
          (d) => !d.deactivatedAt && d.deviceId !== parsed.data.deviceId
        );
        if (activeDevices.length >= MAX_ACTIVE_DEVICES_PER_USER) {
          return sendJson(req, res, 403, {
            error: "\u0633\u0642\u0641 \u062F\u0633\u062A\u06AF\u0627\u0647\u200C\u0647\u0627\u06CC \u0641\u0639\u0627\u0644 \u062A\u06A9\u0645\u06CC\u0644 \u0627\u0633\u062A\u061B \u0627\u0628\u062A\u062F\u0627 \u06CC\u06A9\u06CC \u0627\u0632 \u062F\u0633\u062A\u06AF\u0627\u0647\u200C\u0647\u0627\u06CC \u0642\u0628\u0644\u06CC \u0631\u0627 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u06A9\u0646\u06CC\u062F"
          });
        }
        const device = await repo.upsertDeviceSeen({
          deviceId: parsed.data.deviceId,
          userId: session.user.id,
          label: parsed.data.label,
          appVersion: parsed.data.appVersion,
          platform: parsed.data.platform
        });
        return sendJson(req, res, 200, { ok: true, device });
      }
      if (method === "POST" && (pathname === "/v1/license/activate" || pathname === "/v1/license/refresh")) {
        if (!rateLimiter.check(`lic:${ip}`, licenseLimit, 6e4, now().getTime())) {
          return sendJson(req, res, 429, { error: "\u062A\u0639\u062F\u0627\u062F \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627 \u0632\u06CC\u0627\u062F \u0627\u0633\u062A" });
        }
        const parsed = activateSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "\u0634\u0646\u0627\u0633\u0647 \u062F\u0633\u062A\u06AF\u0627\u0647 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A" });
        }
        const session = await resolveAuthenticatedUser(req);
        if (session) {
          await repo.upsertDeviceSeen({
            deviceId: parsed.data.deviceId,
            userId: session.user.id,
            appVersion: parsed.data.appVersion,
            platform: parsed.data.platform
          });
          const envelope2 = await buildLicenseEnvelope(
            parsed.data.deviceId,
            session.user.id
          );
          return sendJson(req, res, 200, envelope2);
        }
        await repo.upsertDeviceSeen({
          deviceId: parsed.data.deviceId,
          appVersion: parsed.data.appVersion,
          platform: parsed.data.platform
        });
        const envelope = await buildLicenseEnvelope(parsed.data.deviceId, null);
        return sendJson(req, res, 200, envelope);
      }
      if (method === "GET" && pathname === "/v1/license/status") {
        const session = await resolveAuthenticatedUser(req);
        if (!session) {
          return sendJson(req, res, 401, { error: "\u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A \u0644\u0627\u0632\u0645 \u0627\u0633\u062A" });
        }
        const deviceId = url.searchParams.get("deviceId") ?? session.deviceId;
        if (!deviceId) {
          return sendJson(req, res, 400, { error: "deviceId \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A" });
        }
        const [device, license, subscription] = await Promise.all([
          repo.getDevice(deviceId),
          repo.getActiveLicenseForDevice(deviceId),
          repo.getActiveSubscriptionForUser(session.user.id, now().toISOString())
        ]);
        return sendJson(req, res, 200, {
          accountId: session.user.id,
          deviceId,
          device,
          license,
          subscription
        });
      }
      if (method === "POST" && pathname === "/v1/license/deactivate") {
        const session = await resolveAuthenticatedUser(req);
        if (!session) {
          return sendJson(req, res, 401, { error: "\u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A \u0644\u0627\u0632\u0645 \u0627\u0633\u062A" });
        }
        const parsed = activateSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "\u0634\u0646\u0627\u0633\u0647 \u062F\u0633\u062A\u06AF\u0627\u0647 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A" });
        }
        const updated = await repo.deactivateDevice(
          parsed.data.deviceId,
          session.user.id
        );
        if (!updated) {
          return sendJson(req, res, 404, { error: "\u062F\u0633\u062A\u06AF\u0627\u0647 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F \u06CC\u0627 \u0645\u062A\u0639\u0644\u0642 \u0628\u0647 \u0627\u06CC\u0646 \u062D\u0633\u0627\u0628 \u0646\u06CC\u0633\u062A" });
        }
        await repo.appendAudit({
          actor: session.user.email,
          actorId: session.user.id,
          accountId: session.user.id,
          action: "device.deactivated",
          targetType: "device",
          targetId: parsed.data.deviceId,
          resultingStatus: "DEACTIVATED",
          details: {}
        });
        return sendJson(req, res, 200, { ok: true, device: updated });
      }
      if (method === "POST" && pathname === "/v1/license/revoke") {
        const session = await resolveAuthenticatedUser(req);
        if (!session) {
          return sendJson(req, res, 401, { error: "\u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A \u0644\u0627\u0632\u0645 \u0627\u0633\u062A" });
        }
        const parsed = activateSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "\u0634\u0646\u0627\u0633\u0647 \u062F\u0633\u062A\u06AF\u0627\u0647 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A" });
        }
        const dev = await repo.getDevice(parsed.data.deviceId);
        if (!dev || dev.userId !== session.user.id) {
          return sendJson(req, res, 404, { error: "\u062F\u0633\u062A\u06AF\u0627\u0647 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F" });
        }
        const revoked = await repo.revokeDeviceLicenses(parsed.data.deviceId);
        await repo.appendAudit({
          actor: session.user.email,
          actorId: session.user.id,
          accountId: session.user.id,
          action: "license.self_revoked",
          targetType: "device",
          targetId: parsed.data.deviceId,
          resultingStatus: "REVOKED",
          details: { count: revoked }
        });
        return sendJson(req, res, 200, { ok: true, revoked });
      }
      return sendJson(req, res, 404, { error: "Not Found" });
    }
    if (pathname.startsWith("/api/admin/")) {
      const adminActor = await resolveAdminActor(req);
      if (!adminActor) {
        return sendJson(req, res, 401, { error: "\u0639\u062F\u0645 \u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A \u0645\u062F\u06CC\u0631" });
      }
      if (method === "GET" && pathname === "/api/admin/overview") {
        const q = url.searchParams.get("q") ?? void 0;
        const currentIso = now().toISOString();
        const [users, devices, licenses, config, audits] = await Promise.all([
          repo.listUsers(q),
          repo.listDevices(q),
          repo.listLicenses(),
          repo.getConfig(),
          repo.listAudit(100)
        ]);
        const latestByDevice = /* @__PURE__ */ new Map();
        for (const lic of licenses) {
          if (!latestByDevice.has(lic.deviceId)) {
            latestByDevice.set(lic.deviceId, lic);
          }
        }
        const enrichedDevices = devices.map((d) => ({
          ...d,
          license: latestByDevice.get(d.deviceId) ?? null
        }));
        const enrichedUsers = await Promise.all(
          users.map(async (u) => {
            const [sub, userDevices] = await Promise.all([
              repo.getActiveSubscriptionForUser(u.id, currentIso),
              repo.listDevicesForUser(u.id)
            ]);
            const userLicenses = licenses.filter((l) => l.userId === u.id);
            const activeLic = userLicenses.find(
              (l) => l.status === "ACTIVE" && !l.deactivatedAt
            );
            const currentPlan = u.status === "ACTIVE" && (sub?.plan === "PRO" || activeLic?.plan === "PRO") ? "PRO" : "FREE";
            return {
              ...u,
              currentPlan,
              subscription: sub,
              deviceCount: userDevices.length,
              devices: userDevices,
              licenseHistory: userLicenses.slice(0, 10)
            };
          })
        );
        const activeProDevices = enrichedDevices.filter(
          (d) => !d.suspended && !d.deactivatedAt && (d.isOwnerPermanent || d.license?.status === "ACTIVE" && d.license.plan === "PRO")
        ).length;
        return sendJson(req, res, 200, {
          stats: {
            users: users.length,
            proUsers: enrichedUsers.filter((u) => u.currentPlan === "PRO").length,
            devices: devices.length,
            suspended: devices.filter((d) => d.suspended).length,
            activePro: activeProDevices
          },
          users: enrichedUsers,
          devices: enrichedDevices,
          config,
          audits
        });
      }
      if (method === "POST" && pathname === "/api/admin/users/subscription") {
        const raw = await readJsonBody(req).catch(() => null);
        const parsed = userSubscriptionSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "\u067E\u0627\u0631\u0627\u0645\u062A\u0631\u0647\u0627\u06CC \u0627\u0634\u062A\u0631\u0627\u06A9 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A" });
        }
        const target = await repo.findUserById(parsed.data.userId);
        if (!target) {
          return sendJson(req, res, 404, { error: "\u06A9\u0627\u0631\u0628\u0631 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F" });
        }
        const current = now();
        if (parsed.data.action === "REVOKE") {
          await repo.grantSubscription({
            userId: target.id,
            plan: "FREE",
            endsAt: current.toISOString(),
            actorId: adminActor.actorId,
            note: parsed.data.note ?? "\u0644\u063A\u0648 \u062A\u0648\u0633\u0637 \u0645\u062F\u06CC\u0631"
          });
          await repo.revokeUserLicenses(target.id);
          await repo.appendAudit({
            actor: adminActor.actor,
            actorId: adminActor.actorId,
            accountId: target.id,
            action: "user.license_revoked",
            targetType: "user",
            targetId: target.id,
            resultingStatus: "FREE",
            details: { note: parsed.data.note ?? "" }
          });
          return sendJson(req, res, 200, { ok: true, plan: "FREE" });
        }
        const isPermanent = parsed.data.action === "PERMANENT_PRO";
        let endsAt = null;
        if (!isPermanent) {
          let baseMs = current.getTime();
          if (parsed.data.action === "RENEW") {
            const existingSub = await repo.getActiveSubscriptionForUser(
              target.id,
              current.toISOString()
            );
            if (existingSub?.endsAt) {
              baseMs = Math.max(baseMs, Date.parse(existingSub.endsAt));
            }
          }
          endsAt = new Date(baseMs + parsed.data.days * 864e5).toISOString();
        }
        const sub = await repo.grantSubscription({
          userId: target.id,
          plan: "PRO",
          endsAt,
          actorId: adminActor.actorId,
          note: parsed.data.note
        });
        const cfg = await repo.getConfig();
        const userDevices = await repo.listDevicesForUser(target.id);
        const issuedEnvelopes = [];
        for (const dev of userDevices) {
          if (dev.deactivatedAt || dev.suspended) continue;
          await repo.issueLicense({
            userId: target.id,
            deviceId: dev.deviceId,
            plan: "PRO",
            isPermanent,
            expiresAt: endsAt,
            maxOfflineDays: isPermanent ? 3650 : 30,
            features: cfg.featureFlags,
            limits: cfg.limits,
            note: parsed.data.note
          });
          issuedEnvelopes.push(await buildLicenseEnvelope(dev.deviceId, target.id));
        }
        await repo.appendAudit({
          actor: adminActor.actor,
          actorId: adminActor.actorId,
          accountId: target.id,
          action: parsed.data.action === "PERMANENT_PRO" ? "user.pro_permanent_granted" : parsed.data.action === "RENEW" ? "user.pro_renewed" : "user.pro_granted",
          targetType: "user",
          targetId: target.id,
          resultingStatus: isPermanent ? "PRO_PERMANENT" : "PRO",
          details: { endsAt, devicesUpdated: issuedEnvelopes.length }
        });
        return sendJson(req, res, 200, {
          ok: true,
          subscription: sub,
          envelopes: issuedEnvelopes
        });
      }
      if (method === "POST" && pathname === "/api/admin/users/status") {
        const raw = await readJsonBody(req).catch(() => null);
        const parsed = userStatusSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0648\u0636\u0639\u06CC\u062A \u062D\u0633\u0627\u0628 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A" });
        }
        const updated = await repo.setUserStatus(
          parsed.data.userId,
          parsed.data.status
        );
        if (!updated) {
          return sendJson(req, res, 404, { error: "\u06A9\u0627\u0631\u0628\u0631 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F" });
        }
        if (parsed.data.status === "SUSPENDED") {
          await repo.revokeUserLicenses(updated.id);
        }
        await repo.appendAudit({
          actor: adminActor.actor,
          actorId: adminActor.actorId,
          accountId: updated.id,
          action: parsed.data.status === "SUSPENDED" ? "user.suspended" : "user.activated",
          targetType: "user",
          targetId: updated.id,
          resultingStatus: updated.status,
          details: { reason: parsed.data.reason ?? null }
        });
        return sendJson(req, res, 200, { ok: true, user: publicUserDto(updated) });
      }
      if (method === "POST" && pathname === "/api/admin/devices/license") {
        let raw;
        try {
          raw = await readJsonBody(req);
        } catch {
          return sendJson(req, res, 400, { error: "JSON \u0646\u0627\u0645\u0639\u062A\u0628\u0631" });
        }
        const parsed = issueLicenseSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "\u0645\u0634\u062E\u0635\u0627\u062A \u0644\u0627\u06CC\u0633\u0646\u0633 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A" });
        }
        const current = now();
        await repo.upsertDeviceSeen({
          deviceId: parsed.data.deviceId,
          userId: parsed.data.userId,
          label: parsed.data.label,
          isOwnerPermanent: parsed.data.isPermanent && parsed.data.plan === "PRO"
        });
        const expiresAt = parsed.data.isPermanent ? null : new Date(current.getTime() + parsed.data.days * 864e5).toISOString();
        const cfg = await repo.getConfig();
        await repo.issueLicense({
          userId: parsed.data.userId,
          deviceId: parsed.data.deviceId,
          plan: parsed.data.plan,
          isPermanent: parsed.data.isPermanent,
          expiresAt,
          maxOfflineDays: parsed.data.maxOfflineDays,
          features: cfg.featureFlags,
          limits: cfg.limits,
          note: parsed.data.note
        });
        await repo.appendAudit({
          actor: adminActor.actor,
          actorId: adminActor.actorId,
          accountId: parsed.data.userId ?? null,
          action: "license.issued",
          targetType: "device",
          targetId: parsed.data.deviceId,
          resultingStatus: parsed.data.isPermanent ? "PRO_PERMANENT" : parsed.data.plan,
          details: {
            plan: parsed.data.plan,
            permanent: parsed.data.isPermanent,
            expiresAt
          }
        });
        const envelope = await buildLicenseEnvelope(
          parsed.data.deviceId,
          parsed.data.userId ?? null
        );
        return sendJson(req, res, 200, { ok: true, envelope });
      }
      if (method === "POST" && pathname === "/api/admin/devices/suspend") {
        const raw = await readJsonBody(req).catch(() => null);
        const parsed = suspendSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062A\u0639\u0644\u06CC\u0642 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A" });
        }
        const updated = await repo.setDeviceSuspension(
          parsed.data.deviceId,
          parsed.data.suspended,
          parsed.data.reason
        );
        if (!updated) {
          return sendJson(req, res, 404, { error: "\u062F\u0633\u062A\u06AF\u0627\u0647 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F" });
        }
        await repo.appendAudit({
          actor: adminActor.actor,
          actorId: adminActor.actorId,
          accountId: updated.userId,
          action: parsed.data.suspended ? "device.suspended" : "device.unsuspended",
          targetType: "device",
          targetId: parsed.data.deviceId,
          resultingStatus: parsed.data.suspended ? "SUSPENDED" : "ACTIVE",
          details: { reason: parsed.data.reason ?? null }
        });
        return sendJson(req, res, 200, { ok: true, device: updated });
      }
      if (method === "POST" && pathname === "/api/admin/devices/revoke") {
        const raw = await readJsonBody(req).catch(() => ({}));
        if (!raw.deviceId) {
          return sendJson(req, res, 400, { error: "\u0634\u0646\u0627\u0633\u0647 \u062F\u0633\u062A\u06AF\u0627\u0647 \u0644\u0627\u0632\u0645 \u0627\u0633\u062A" });
        }
        const dev = await repo.getDevice(raw.deviceId);
        await repo.setOwnerPermanentFlag(raw.deviceId, false);
        const count = await repo.revokeDeviceLicenses(raw.deviceId);
        await repo.appendAudit({
          actor: adminActor.actor,
          actorId: adminActor.actorId,
          accountId: dev?.userId ?? null,
          action: "license.revoked",
          targetType: "device",
          targetId: raw.deviceId,
          resultingStatus: "REVOKED",
          details: { count }
        });
        return sendJson(req, res, 200, { ok: true, revoked: count });
      }
      if (method === "POST" && pathname === "/api/admin/devices/deactivate") {
        const raw = await readJsonBody(req).catch(() => ({}));
        if (!raw.deviceId) {
          return sendJson(req, res, 400, { error: "\u0634\u0646\u0627\u0633\u0647 \u062F\u0633\u062A\u06AF\u0627\u0647 \u0644\u0627\u0632\u0645 \u0627\u0633\u062A" });
        }
        const updated = await repo.deactivateDevice(raw.deviceId, null);
        if (!updated) {
          return sendJson(req, res, 404, { error: "\u062F\u0633\u062A\u06AF\u0627\u0647 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F" });
        }
        await repo.appendAudit({
          actor: adminActor.actor,
          actorId: adminActor.actorId,
          accountId: updated.userId,
          action: "device.admin_deactivated",
          targetType: "device",
          targetId: raw.deviceId,
          resultingStatus: "DEACTIVATED",
          details: {}
        });
        return sendJson(req, res, 200, { ok: true, device: updated });
      }
      if (method === "POST" && pathname === "/api/admin/config") {
        const raw = await readJsonBody(req).catch(() => null);
        const parsed = updateConfigSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u067E\u06CC\u06A9\u0631\u0628\u0646\u062F\u06CC \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A" });
        }
        const updated = await repo.updateConfig(parsed.data);
        await repo.appendAudit({
          actor: adminActor.actor,
          actorId: adminActor.actorId,
          accountId: null,
          action: "config.updated",
          targetType: "config",
          targetId: `v${updated.version}`,
          resultingStatus: `v${updated.version}`,
          details: {
            adsEnabled: updated.adsEnabled,
            maintenanceMode: updated.maintenanceMode,
            minSupportedVersion: updated.minSupportedVersion
          }
        });
        const envelope = await buildConfigEnvelope();
        return sendJson(req, res, 200, { ok: true, config: updated, envelope });
      }
      return sendJson(req, res, 404, { error: "Not Found" });
    }
    return sendJson(req, res, 404, { error: "Not Found" });
  };
}

// src/index.ts
function requireEnv(name) {
  const val = process.env[name]?.trim();
  if (!val) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return val;
}
var cached = null;
async function buildControlPlaneRuntime() {
  if (cached) return cached;
  const databaseUrl = requireEnv("DATABASE_URL");
  const adminSecret = requireEnv("ADMIN_SECRET");
  const adminAccessToken = requireEnv("ADMIN_ACCESS_TOKEN");
  const rawPem = requireEnv("ED25519_PRIVATE_KEY_PEM");
  let privateKeyPem = "";
  for (let i = 0; i < rawPem.length; i++) {
    if (rawPem.charCodeAt(i) === 92 && rawPem.charCodeAt(i + 1) === 110) {
      privateKeyPem += "\n";
      i++;
    } else {
      privateKeyPem += rawPem[i];
    }
  }
  const publicKeyHex = process.env.ED25519_PUBLIC_KEY_HEX?.trim() || void 0;
  const signer = new Ed25519Signer(privateKeyPem, publicKeyHex);
  const pool = new Pool({ connectionString: databaseUrl });
  const repo = new PostgresControlPlaneRepo(pool);
  await repo.applySchema();
  const handler2 = createControlPlaneHandler({
    repo,
    signer,
    adminSecret,
    adminAccessToken
  });
  const wrapped = (req, res) => {
    return handler2(req, res).catch((err) => {
      console.error("[myfin-control-plane] unhandled error:", err);
      if (!res.headersSent) {
        res.writeHead(500, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "Internal Server Error" }));
      }
    });
  };
  cached = { handler: wrapped, publicKeyHex: signer.publicKeyHex };
  return cached;
}
async function main() {
  const port = Number(process.env.PORT ?? "4100");
  const runtime = await buildControlPlaneRuntime();
  const server = createServer((req, res) => {
    void runtime.handler(req, res);
  });
  server.listen(port, () => {
    console.log(
      `[myfin-control-plane] listening on :${port} (Ed25519 pubkey ${runtime.publicKeyHex})`
    );
  });
}
var isMainModule = !!process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMainModule) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

// src/vercel-entry.ts
var runtimePromise = null;
async function handler(req, res) {
  try {
    if (!runtimePromise) runtimePromise = buildControlPlaneRuntime();
    const runtime = await runtimePromise;
    await runtime.handler(req, res);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[myfin-control-plane] handler error:", err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ error: "Internal Server Error", detail: message }));
    }
  }
}
export {
  handler as default
};
