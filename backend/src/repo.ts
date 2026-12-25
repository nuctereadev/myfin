import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Pool } from "pg";
import { sanitizeAuditDetails } from "./auth-crypto.ts";
import type {
  AdPlacementsConfig,
  AppConfigRecord,
  ControlAuditRecord,
  DeviceRecord,
  LicensePlan,
  LicenseRecord,
  LicenseStatus,
  RefreshTokenRecord,
  SubscriptionRecord,
  UserRecord,
  UserRole,
  UserStatus,
  VerificationTokenRecord,
} from "./types.ts";

export const DEFAULT_APP_CONFIG: AppConfigRecord = {
  version: 1,
  minSupportedVersion: "1.0.0",
  latestVersion: "1.0.0",
  maintenanceMode: false,
  adsEnabled: false,
  adsPlacements: {
    dashboardBanner: false,
    reportsInterstitial: false,
    settingsBanner: false,
  },
  featureFlags: {
    tasks: true,
    walletGroups: true,
    advancedReports: true,
    reconciliation: true,
    exports: true,
  },
  limits: {
    freeMaxBudgets: 5,
    freeMaxGoals: 3,
    freeHistoryMonths: 3,
  },
  updatedAt: new Date(0).toISOString(),
};

export interface UpsertDeviceInput {
  deviceId: string;
  userId?: string | null;
  label?: string;
  platform?: string;
  appVersion?: string;
  notes?: string;
  isOwnerPermanent?: boolean;
}

export interface IssueLicenseInput {
  userId?: string | null;
  deviceId: string;
  plan: LicensePlan;
  isPermanent: boolean;
  expiresAt: string | null;
  maxOfflineDays?: number;
  features?: Record<string, boolean>;
  limits?: Record<string, number>;
  note?: string;
}

export interface UpdateConfigInput {
  minSupportedVersion: string;
  latestVersion: string;
  maintenanceMode: boolean;
  adsEnabled: boolean;
  adsPlacements: AdPlacementsConfig;
  featureFlags: Record<string, boolean>;
  limits: Record<string, number>;
}

export interface ControlPlaneRepo {
  createUserWithCredential(input: {
    name: string;
    email: string;
    passwordHash: string;
    role?: UserRole;
    emailVerified?: boolean;
  }): Promise<UserRecord>;
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserById(id: string): Promise<UserRecord | null>;
  listUsers(search?: string): Promise<UserRecord[]>;
  getCredentialPasswordHash(userId: string): Promise<string | null>;
  setUserPassword(userId: string, passwordHash: string): Promise<void>;
  setEmailVerified(userId: string, verified: boolean): Promise<void>;
  setUserStatus(userId: string, status: UserStatus): Promise<UserRecord | null>;
  setUserRole(userId: string, role: UserRole): Promise<UserRecord | null>;

  createVerification(input: {
    identifier: string;
    valueHash: string;
    expiresAt: string;
  }): Promise<void>;
  consumeVerification(
    identifier: string,
    valueHash: string,
    nowIso: string,
  ): Promise<boolean>;

  createRefreshToken(input: {
    userId: string;
    deviceId: string;
    familyId: string;
    tokenHash: string;
    expiresAt: string;
  }): Promise<RefreshTokenRecord>;
  findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRecord | null>;
  rotateRefreshToken(input: {
    currentId: string;
    userId: string;
    deviceId: string;
    familyId: string;
    nextTokenHash: string;
    expiresAt: string;
    nowIso: string;
  }): Promise<RefreshTokenRecord>;
  revokeRefreshFamily(familyId: string, nowIso: string): Promise<void>;
  revokeAllUserRefreshTokens(userId: string, nowIso: string): Promise<void>;

  getActiveSubscriptionForUser(
    userId: string,
    nowIso?: string,
  ): Promise<SubscriptionRecord | null>;
  grantSubscription(input: {
    userId: string;
    plan: LicensePlan;
    endsAt: string | null;
    actorId: string | null;
    note?: string;
  }): Promise<SubscriptionRecord>;

  upsertDeviceSeen(input: UpsertDeviceInput): Promise<DeviceRecord>;
  getDevice(deviceId: string): Promise<DeviceRecord | null>;
  listDevices(search?: string): Promise<DeviceRecord[]>;
  listDevicesForUser(userId: string): Promise<DeviceRecord[]>;
  setDeviceSuspension(
    deviceId: string,
    suspended: boolean,
    reason?: string | null,
  ): Promise<DeviceRecord | null>;
  setOwnerPermanentFlag(
    deviceId: string,
    isOwnerPermanent: boolean,
  ): Promise<DeviceRecord | null>;
  deactivateDevice(deviceId: string, userId?: string | null): Promise<DeviceRecord | null>;

  getActiveLicenseForDevice(deviceId: string): Promise<LicenseRecord | null>;
  listLicenses(filter?: { deviceId?: string; userId?: string }): Promise<LicenseRecord[]>;
  issueLicense(input: IssueLicenseInput): Promise<LicenseRecord>;
  revokeDeviceLicenses(deviceId: string): Promise<number>;
  revokeUserLicenses(userId: string): Promise<number>;

  getConfig(): Promise<AppConfigRecord>;
  updateConfig(input: UpdateConfigInput): Promise<AppConfigRecord>;

  appendAudit(entry: Omit<ControlAuditRecord, "id" | "createdAt">): Promise<void>;
  listAudit(limit?: number, accountId?: string): Promise<ControlAuditRecord[]>;
}

export class MemoryControlPlaneRepo implements ControlPlaneRepo {
  private users = new Map<string, UserRecord>();
  private passwords = new Map<string, string>();
  private verifications: VerificationTokenRecord[] = [];
  private refreshTokens = new Map<string, RefreshTokenRecord>();
  private subscriptions: SubscriptionRecord[] = [];
  private devices = new Map<string, DeviceRecord>();
  private licenses: LicenseRecord[] = [];
  private config: AppConfigRecord = {
    ...DEFAULT_APP_CONFIG,
    updatedAt: new Date().toISOString(),
  };
  private audits: ControlAuditRecord[] = [];

  async createUserWithCredential(input: {
    name: string;
    email: string;
    passwordHash: string;
    role?: UserRole;
    emailVerified?: boolean;
  }): Promise<UserRecord> {
    const normalizedEmail = input.email.trim().toLowerCase();
    for (const u of this.users.values()) {
      if (u.email.toLowerCase() === normalizedEmail) {
        throw new Error("DUPLICATE_EMAIL");
      }
    }
    const now = new Date().toISOString();
    const user: UserRecord = {
      id: randomUUID(),
      name: input.name.trim(),
      email: normalizedEmail,
      emailVerified: input.emailVerified ?? false,
      role: input.role ?? "USER",
      status: "ACTIVE",
      createdAt: now,
      updatedAt: now,
    };
    this.users.set(user.id, user);
    this.passwords.set(user.id, input.passwordHash);
    return { ...user };
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const needle = email.trim().toLowerCase();
    for (const u of this.users.values()) {
      if (u.email.toLowerCase() === needle) return { ...u };
    }
    return null;
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    const u = this.users.get(id);
    return u ? { ...u } : null;
  }

  async listUsers(search?: string): Promise<UserRecord[]> {
    const q = search?.trim().toLowerCase() ?? "";
    return [...this.users.values()]
      .filter((u) =>
        q
          ? u.email.toLowerCase().includes(q) ||
            u.name.toLowerCase().includes(q) ||
            u.id.toLowerCase().includes(q)
          : true,
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((u) => ({ ...u }));
  }

  async getCredentialPasswordHash(userId: string): Promise<string | null> {
    return this.passwords.get(userId) ?? null;
  }

  async setUserPassword(userId: string, passwordHash: string): Promise<void> {
    this.passwords.set(userId, passwordHash);
    const now = new Date().toISOString();
    const u = this.users.get(userId);
    if (u) this.users.set(userId, { ...u, updatedAt: now });
    await this.revokeAllUserRefreshTokens(userId, now);
  }

  async setEmailVerified(userId: string, verified: boolean): Promise<void> {
    const u = this.users.get(userId);
    if (!u) return;
    this.users.set(userId, {
      ...u,
      emailVerified: verified,
      updatedAt: new Date().toISOString(),
    });
  }

  async setUserStatus(userId: string, status: UserStatus): Promise<UserRecord | null> {
    const u = this.users.get(userId);
    if (!u) return null;
    const now = new Date().toISOString();
    const updated: UserRecord = { ...u, status, updatedAt: now };
    this.users.set(userId, updated);
    if (status === "SUSPENDED") {
      await this.revokeAllUserRefreshTokens(userId, now);
    }
    return { ...updated };
  }

  async setUserRole(userId: string, role: UserRole): Promise<UserRecord | null> {
    const u = this.users.get(userId);
    if (!u) return null;
    const updated: UserRecord = {
      ...u,
      role,
      updatedAt: new Date().toISOString(),
    };
    this.users.set(userId, updated);
    return { ...updated };
  }

  async createVerification(input: {
    identifier: string;
    valueHash: string;
    expiresAt: string;
  }): Promise<void> {
    this.verifications = this.verifications.filter(
      (v) => v.identifier !== input.identifier,
    );
    this.verifications.push({
      id: randomUUID(),
      identifier: input.identifier,
      value: input.valueHash,
      expiresAt: input.expiresAt,
      createdAt: new Date().toISOString(),
    });
  }

  async consumeVerification(
    identifier: string,
    valueHash: string,
    nowIso: string,
  ): Promise<boolean> {
    const nowMs = Date.parse(nowIso);
    const idx = this.verifications.findIndex(
      (v) =>
        v.identifier === identifier &&
        v.value === valueHash &&
        Date.parse(v.expiresAt) > nowMs,
    );
    if (idx === -1) return false;
    this.verifications.splice(idx, 1);
    return true;
  }

  async createRefreshToken(input: {
    userId: string;
    deviceId: string;
    familyId: string;
    tokenHash: string;
    expiresAt: string;
  }): Promise<RefreshTokenRecord> {
    const rec: RefreshTokenRecord = {
      id: randomUUID(),
      userId: input.userId,
      deviceId: input.deviceId,
      familyId: input.familyId,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
      revokedAt: null,
      replacedBy: null,
      createdAt: new Date().toISOString(),
      lastUsedAt: null,
    };
    this.refreshTokens.set(rec.tokenHash, rec);
    return { ...rec };
  }

  async findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    const rec = this.refreshTokens.get(tokenHash);
    return rec ? { ...rec } : null;
  }

  async rotateRefreshToken(input: {
    currentId: string;
    userId: string;
    deviceId: string;
    familyId: string;
    nextTokenHash: string;
    expiresAt: string;
    nowIso: string;
  }): Promise<RefreshTokenRecord> {
    const nextId = randomUUID();
    for (const [hash, row] of this.refreshTokens.entries()) {
      if (row.id === input.currentId) {
        this.refreshTokens.set(hash, {
          ...row,
          revokedAt: input.nowIso,
          replacedBy: nextId,
          lastUsedAt: input.nowIso,
        });
      }
    }
    const created: RefreshTokenRecord = {
      id: nextId,
      userId: input.userId,
      deviceId: input.deviceId,
      familyId: input.familyId,
      tokenHash: input.nextTokenHash,
      expiresAt: input.expiresAt,
      revokedAt: null,
      replacedBy: null,
      createdAt: input.nowIso,
      lastUsedAt: null,
    };
    this.refreshTokens.set(created.tokenHash, created);
    return { ...created };
  }

  async revokeRefreshFamily(familyId: string, nowIso: string): Promise<void> {
    for (const [hash, row] of this.refreshTokens.entries()) {
      if (row.familyId === familyId && !row.revokedAt) {
        this.refreshTokens.set(hash, { ...row, revokedAt: nowIso });
      }
    }
  }

  async revokeAllUserRefreshTokens(userId: string, nowIso: string): Promise<void> {
    for (const [hash, row] of this.refreshTokens.entries()) {
      if (row.userId === userId && !row.revokedAt) {
        this.refreshTokens.set(hash, { ...row, revokedAt: nowIso });
      }
    }
  }

  async getActiveSubscriptionForUser(
    userId: string,
    nowIso = new Date().toISOString(),
  ): Promise<SubscriptionRecord | null> {
    const nowMs = Date.parse(nowIso);
    const active = this.subscriptions
      .filter(
        (s) =>
          s.userId === userId &&
          (s.status === "ACTIVE" || s.status === "GRACE") &&
          (!s.endsAt || Date.parse(s.endsAt) > nowMs),
      )
      .sort((a, b) => b.startsAt.localeCompare(a.startsAt));
    return active[0] ? { ...active[0] } : null;
  }

  async grantSubscription(input: {
    userId: string;
    plan: LicensePlan;
    endsAt: string | null;
    actorId: string | null;
    note?: string;
  }): Promise<SubscriptionRecord> {
    const now = new Date().toISOString();
    this.subscriptions = this.subscriptions.map((s) =>
      s.userId === input.userId && (s.status === "ACTIVE" || s.status === "GRACE")
        ? { ...s, status: "CANCELED" as const }
        : s,
    );
    const created: SubscriptionRecord = {
      id: randomUUID(),
      userId: input.userId,
      plan: input.plan,
      status: input.plan === "PRO" ? "ACTIVE" : "CANCELED",
      startsAt: now,
      endsAt: input.endsAt,
      source: "MANUAL",
      note: input.note ?? null,
      createdBy: input.actorId,
      createdAt: now,
    };
    this.subscriptions.push(created);
    return { ...created };
  }

  async upsertDeviceSeen(input: UpsertDeviceInput): Promise<DeviceRecord> {
    const now = new Date().toISOString();
    const existing = this.devices.get(input.deviceId);
    if (existing) {
      const updated: DeviceRecord = {
        ...existing,
        userId: input.userId !== undefined ? input.userId : existing.userId,
        label: input.label ?? existing.label,
        platform: input.platform ?? existing.platform,
        appVersion: input.appVersion ?? existing.appVersion,
        notes: input.notes ?? existing.notes,
        isOwnerPermanent:
          input.isOwnerPermanent ?? existing.isOwnerPermanent,
        deactivatedAt: null,
        lastSeenAt: now,
      };
      this.devices.set(input.deviceId, updated);
      return updated;
    }
    const created: DeviceRecord = {
      deviceId: input.deviceId,
      userId: input.userId ?? null,
      label: input.label ?? "",
      platform: input.platform ?? "android",
      appVersion: input.appVersion ?? "1.0.0",
      suspended: false,
      suspendedReason: null,
      isOwnerPermanent: input.isOwnerPermanent ?? false,
      notes: input.notes ?? "",
      deactivatedAt: null,
      firstSeenAt: now,
      lastSeenAt: now,
    };
    this.devices.set(input.deviceId, created);
    return created;
  }

  async getDevice(deviceId: string): Promise<DeviceRecord | null> {
    return this.devices.get(deviceId) ?? null;
  }

  async listDevices(search?: string): Promise<DeviceRecord[]> {
    const q = search?.trim().toLowerCase() ?? "";
    return [...this.devices.values()]
      .filter((d) =>
        q
          ? d.deviceId.toLowerCase().includes(q) ||
            d.label.toLowerCase().includes(q) ||
            d.notes.toLowerCase().includes(q) ||
            (d.userId ?? "").toLowerCase().includes(q)
          : true,
      )
      .sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
  }

  async listDevicesForUser(userId: string): Promise<DeviceRecord[]> {
    return [...this.devices.values()]
      .filter((d) => d.userId === userId)
      .sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
  }

  async setDeviceSuspension(
    deviceId: string,
    suspended: boolean,
    reason?: string | null,
  ): Promise<DeviceRecord | null> {
    const existing = this.devices.get(deviceId);
    if (!existing) return null;
    const updated: DeviceRecord = {
      ...existing,
      suspended,
      suspendedReason: suspended ? (reason ?? "تعلیق شده توسط مدیر") : null,
    };
    this.devices.set(deviceId, updated);
    return updated;
  }

  async setOwnerPermanentFlag(
    deviceId: string,
    isOwnerPermanent: boolean,
  ): Promise<DeviceRecord | null> {
    const existing = this.devices.get(deviceId);
    if (!existing) return null;
    const updated: DeviceRecord = { ...existing, isOwnerPermanent };
    this.devices.set(deviceId, updated);
    return updated;
  }

  async deactivateDevice(
    deviceId: string,
    userId?: string | null,
  ): Promise<DeviceRecord | null> {
    const existing = this.devices.get(deviceId);
    if (!existing) return null;
    if (userId && existing.userId && existing.userId !== userId) return null;
    const now = new Date().toISOString();
    const updated: DeviceRecord = { ...existing, deactivatedAt: now };
    this.devices.set(deviceId, updated);
    this.licenses = this.licenses.map((l) =>
      l.deviceId === deviceId && l.status === "ACTIVE"
        ? { ...l, status: "REVOKED" as LicenseStatus, revokedAt: now, deactivatedAt: now }
        : l,
    );
    return updated;
  }

  async getActiveLicenseForDevice(deviceId: string): Promise<LicenseRecord | null> {
    const matches = this.licenses
      .filter((l) => l.deviceId === deviceId && l.status === "ACTIVE" && !l.deactivatedAt)
      .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
    return matches[0] ?? null;
  }

  async listLicenses(filter?: { deviceId?: string; userId?: string }): Promise<LicenseRecord[]> {
    return this.licenses
      .filter((l) => {
        if (filter?.deviceId && l.deviceId !== filter.deviceId) return false;
        if (filter?.userId && l.userId !== filter.userId) return false;
        return true;
      })
      .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
  }

  async issueLicense(input: IssueLicenseInput): Promise<LicenseRecord> {
    const now = new Date().toISOString();
    await this.revokeDeviceLicenses(input.deviceId);
    const created: LicenseRecord = {
      id: randomUUID(),
      userId: input.userId ?? null,
      deviceId: input.deviceId,
      version: 2,
      tokenJti: randomUUID(),
      plan: input.plan,
      status: "ACTIVE",
      isPermanent: input.isPermanent,
      expiresAt: input.isPermanent ? null : input.expiresAt,
      maxOfflineDays: input.maxOfflineDays ?? 30,
      features: input.features ?? {},
      limits: input.limits ?? {},
      note: input.note ?? "",
      issuedAt: now,
      revokedAt: null,
      deactivatedAt: null,
    };
    this.licenses.push(created);
    return created;
  }

  async revokeDeviceLicenses(deviceId: string): Promise<number> {
    const now = new Date().toISOString();
    let count = 0;
    this.licenses = this.licenses.map((l) => {
      if (l.deviceId === deviceId && l.status === "ACTIVE") {
        count++;
        return { ...l, status: "REVOKED" as LicenseStatus, revokedAt: now };
      }
      return l;
    });
    return count;
  }

  async revokeUserLicenses(userId: string): Promise<number> {
    const now = new Date().toISOString();
    let count = 0;
    this.licenses = this.licenses.map((l) => {
      if (l.userId === userId && l.status === "ACTIVE") {
        count++;
        return { ...l, status: "REVOKED" as LicenseStatus, revokedAt: now };
      }
      return l;
    });
    return count;
  }

  async getConfig(): Promise<AppConfigRecord> {
    return { ...this.config };
  }

  async updateConfig(input: UpdateConfigInput): Promise<AppConfigRecord> {
    this.config = {
      ...this.config,
      version: this.config.version + 1,
      minSupportedVersion: input.minSupportedVersion,
      latestVersion: input.latestVersion,
      maintenanceMode: input.maintenanceMode,
      adsEnabled: input.adsEnabled,
      adsPlacements: { ...input.adsPlacements },
      featureFlags: { ...input.featureFlags },
      limits: { ...input.limits },
      updatedAt: new Date().toISOString(),
    };
    return { ...this.config };
  }

  async appendAudit(
    entry: Omit<ControlAuditRecord, "id" | "createdAt">,
  ): Promise<void> {
    this.audits.unshift({
      ...entry,
      details: sanitizeAuditDetails(entry.details),
      id: randomUUID(),
      createdAt: new Date().toISOString(),
    });
    if (this.audits.length > 500) this.audits.length = 500;
  }

  async listAudit(limit = 100, accountId?: string): Promise<ControlAuditRecord[]> {
    const rows = accountId
      ? this.audits.filter((a) => a.accountId === accountId || a.targetId === accountId)
      : this.audits;
    return rows.slice(0, limit);
  }
}

export class PostgresControlPlaneRepo implements ControlPlaneRepo {
  private readonly pool: Pool;
  private enumTypes = new Map<string, string>();

  constructor(pool: Pool) {
    this.pool = pool;
  }

  async applySchema(): Promise<void> {
    const sqlDir = path.resolve(import.meta.dirname ?? process.cwd(), "../sql");
    const baseSql = readFileSync(path.join(sqlDir, "schema.sql"), "utf8");
    const migSql = readFileSync(path.join(sqlDir, "002_accounts_and_licenses.sql"), "utf8");
    await this.pool.query(baseSql);
    await this.pool.query(migSql);
    await this.detectEnumColumns();
  }

  async detectEnumColumns(): Promise<void> {
    const res = await this.pool.query(
      `SELECT table_name, column_name, data_type, udt_name
       FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name IN ('user', 'subscription', 'subscription_event')`,
    );
    this.enumTypes.clear();
    for (const row of res.rows) {
      if (row.data_type === "USER-DEFINED") {
        this.enumTypes.set(`${row.table_name}.${row.column_name}`, `"${row.udt_name}"`);
      }
    }
  }

  private cast(table: string, col: string, param: string): string {
    const t = this.enumTypes.get(`${table}.${col}`);
    return t ? `${param}::${t}` : param;
  }

  private mapUser(row: Record<string, unknown>): UserRecord {
    return {
      id: String(row.id),
      name: String(row.name),
      email: String(row.email),
      emailVerified: Boolean(row.emailVerified),
      role: String(row.role) as UserRole,
      status: String(row.status) as UserStatus,
      createdAt: new Date(String(row.createdAt)).toISOString(),
      updatedAt: new Date(String(row.updatedAt)).toISOString(),
    };
  }

  private mapDevice(row: Record<string, unknown>): DeviceRecord {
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
      deactivatedAt: row.deactivated_at
        ? new Date(String(row.deactivated_at)).toISOString()
        : null,
      firstSeenAt: new Date(String(row.first_seen_at)).toISOString(),
      lastSeenAt: new Date(String(row.last_seen_at)).toISOString(),
    };
  }

  private mapLicense(row: Record<string, unknown>): LicenseRecord {
    return {
      id: String(row.id),
      userId: row.user_id ? String(row.user_id) : null,
      deviceId: String(row.device_id),
      version: Number(row.version ?? 2),
      tokenJti: String(row.token_jti ?? ""),
      plan: String(row.plan) === "PRO" ? "PRO" : "FREE",
      status: String(row.status) as LicenseStatus,
      isPermanent: Boolean(row.is_permanent),
      expiresAt: row.expires_at ? new Date(String(row.expires_at)).toISOString() : null,
      maxOfflineDays: Number(row.max_offline_days ?? 30),
      features: (row.features_json as Record<string, boolean>) ?? {},
      limits: (row.limits_json as Record<string, number>) ?? {},
      note: String(row.note ?? ""),
      issuedAt: new Date(String(row.issued_at)).toISOString(),
      revokedAt: row.revoked_at ? new Date(String(row.revoked_at)).toISOString() : null,
      deactivatedAt: row.deactivated_at
        ? new Date(String(row.deactivated_at)).toISOString()
        : null,
    };
  }

  async createUserWithCredential(input: {
    name: string;
    email: string;
    passwordHash: string;
    role?: UserRole;
    emailVerified?: boolean;
  }): Promise<UserRecord> {
    const email = input.email.trim().toLowerCase();
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const dup = await client.query(
        `SELECT id FROM "user" WHERE lower(email) = lower($1) LIMIT 1`,
        [email],
      );
      if (dup.rows[0]) {
        throw new Error("DUPLICATE_EMAIL");
      }
      const userId = randomUUID();
      const res = await client.query(
        `INSERT INTO "user" ("id", "name", "email", "emailVerified", "role", "status", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, ${this.cast("user", "role", "$5")}, ${this.cast("user", "status", "$6")}, NOW(), NOW())
         RETURNING id, name, email, "emailVerified", role::text, status::text, "createdAt", "updatedAt"`,
        [userId, input.name.trim(), email, input.emailVerified ?? false, input.role ?? "USER", "ACTIVE"],
      );
      await client.query(
        `INSERT INTO "account" ("id", "accountId", "providerId", "userId", "password", "createdAt", "updatedAt")
         VALUES ($1, $2, 'credential', $2, $3, NOW(), NOW())`,
        [randomUUID(), userId, input.passwordHash],
      );
      await client.query(
        `INSERT INTO "user_settings" ("id", "userId", "createdAt", "updatedAt")
         VALUES ($1, $2, NOW(), NOW()) ON CONFLICT ("userId") DO NOTHING`,
        [randomUUID(), userId],
      );
      await client.query("COMMIT");
      return this.mapUser(res.rows[0]);
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const res = await this.pool.query(
      `SELECT id, name, email, "emailVerified", role::text, status::text, "createdAt", "updatedAt"
       FROM "user" WHERE lower(email) = lower($1) LIMIT 1`,
      [email.trim()],
    );
    return res.rows[0] ? this.mapUser(res.rows[0]) : null;
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    const res = await this.pool.query(
      `SELECT id, name, email, "emailVerified", role::text, status::text, "createdAt", "updatedAt"
       FROM "user" WHERE id = $1 LIMIT 1`,
      [id],
    );
    return res.rows[0] ? this.mapUser(res.rows[0]) : null;
  }

  async listUsers(search?: string): Promise<UserRecord[]> {
    const q = search?.trim() ? `%${search.trim()}%` : null;
    const res = q
      ? await this.pool.query(
          `SELECT id, name, email, "emailVerified", role::text, status::text, "createdAt", "updatedAt"
           FROM "user"
           WHERE email ILIKE $1 OR name ILIKE $1 OR id ILIKE $1
           ORDER BY "createdAt" DESC LIMIT 200`,
          [q],
        )
      : await this.pool.query(
          `SELECT id, name, email, "emailVerified", role::text, status::text, "createdAt", "updatedAt"
           FROM "user" ORDER BY "createdAt" DESC LIMIT 200`,
        );
    return res.rows.map((r) => this.mapUser(r));
  }

  async getCredentialPasswordHash(userId: string): Promise<string | null> {
    const res = await this.pool.query(
      `SELECT password FROM "account"
       WHERE "userId" = $1 AND "providerId" = 'credential' LIMIT 1`,
      [userId],
    );
    const val = res.rows[0]?.password;
    return typeof val === "string" ? val : null;
  }

  async setUserPassword(userId: string, passwordHash: string): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const upd = await client.query(
        `UPDATE "account" SET password = $2, "updatedAt" = NOW()
         WHERE "userId" = $1 AND "providerId" = 'credential'`,
        [userId, passwordHash],
      );
      if ((upd.rowCount ?? 0) === 0) {
        await client.query(
          `INSERT INTO "account" ("id", "accountId", "providerId", "userId", "password", "createdAt", "updatedAt")
           VALUES ($1, $2, 'credential', $2, $3, NOW(), NOW())`,
          [randomUUID(), userId, passwordHash],
        );
      }
      await client.query(`DELETE FROM "session" WHERE "userId" = $1`, [userId]);
      await client.query(
        `UPDATE control_refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
        [userId],
      );
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async setEmailVerified(userId: string, verified: boolean): Promise<void> {
    await this.pool.query(
      `UPDATE "user" SET "emailVerified" = $2, "updatedAt" = NOW() WHERE id = $1`,
      [userId, verified],
    );
  }

  async setUserStatus(userId: string, status: UserStatus): Promise<UserRecord | null> {
    const res = await this.pool.query(
      `UPDATE "user" SET status = ${this.cast("user", "status", "$2")}, "updatedAt" = NOW()
       WHERE id = $1
       RETURNING id, name, email, "emailVerified", role::text, status::text, "createdAt", "updatedAt"`,
      [userId, status],
    );
    if (!res.rows[0]) return null;
    if (status === "SUSPENDED") {
      await this.pool.query(`DELETE FROM "session" WHERE "userId" = $1`, [userId]);
      await this.revokeAllUserRefreshTokens(userId, new Date().toISOString());
    }
    return this.mapUser(res.rows[0]);
  }

  async setUserRole(userId: string, role: UserRole): Promise<UserRecord | null> {
    const res = await this.pool.query(
      `UPDATE "user" SET role = ${this.cast("user", "role", "$2")}, "updatedAt" = NOW()
       WHERE id = $1
       RETURNING id, name, email, "emailVerified", role::text, status::text, "createdAt", "updatedAt"`,
      [userId, role],
    );
    return res.rows[0] ? this.mapUser(res.rows[0]) : null;
  }

  async createVerification(input: {
    identifier: string;
    valueHash: string;
    expiresAt: string;
  }): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`DELETE FROM "verification" WHERE identifier = $1`, [
        input.identifier,
      ]);
      await client.query(
        `INSERT INTO "verification" ("id", "identifier", "value", "expiresAt", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, NOW(), NOW())`,
        [randomUUID(), input.identifier, input.valueHash, input.expiresAt],
      );
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async consumeVerification(
    identifier: string,
    valueHash: string,
    nowIso: string,
  ): Promise<boolean> {
    const res = await this.pool.query(
      `DELETE FROM "verification"
       WHERE identifier = $1 AND value = $2 AND "expiresAt" > $3
       RETURNING id`,
      [identifier, valueHash, nowIso],
    );
    return (res.rowCount ?? 0) > 0;
  }

  async createRefreshToken(input: {
    userId: string;
    deviceId: string;
    familyId: string;
    tokenHash: string;
    expiresAt: string;
  }): Promise<RefreshTokenRecord> {
    const id = randomUUID();
    const res = await this.pool.query(
      `INSERT INTO control_refresh_tokens
        (id, user_id, device_id, family_id, token_hash, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [id, input.userId, input.deviceId, input.familyId, input.tokenHash, input.expiresAt],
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
      lastUsedAt: null,
    };
  }

  async findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    const res = await this.pool.query(
      `SELECT * FROM control_refresh_tokens WHERE token_hash = $1 LIMIT 1`,
      [tokenHash],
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
      lastUsedAt: r.last_used_at ? new Date(String(r.last_used_at)).toISOString() : null,
    };
  }

  async rotateRefreshToken(input: {
    currentId: string;
    userId: string;
    deviceId: string;
    familyId: string;
    nextTokenHash: string;
    expiresAt: string;
    nowIso: string;
  }): Promise<RefreshTokenRecord> {
    const nextId = randomUUID();
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `UPDATE control_refresh_tokens
         SET revoked_at = $2, replaced_by = $3, last_used_at = $2
         WHERE id = $1`,
        [input.currentId, input.nowIso, nextId],
      );
      const res = await client.query(
        `INSERT INTO control_refresh_tokens
          (id, user_id, device_id, family_id, token_hash, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [nextId, input.userId, input.deviceId, input.familyId, input.nextTokenHash, input.expiresAt],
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
        lastUsedAt: null,
      };
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async revokeRefreshFamily(familyId: string, nowIso: string): Promise<void> {
    await this.pool.query(
      `UPDATE control_refresh_tokens SET revoked_at = $2 WHERE family_id = $1 AND revoked_at IS NULL`,
      [familyId, nowIso],
    );
  }

  async revokeAllUserRefreshTokens(userId: string, nowIso: string): Promise<void> {
    await this.pool.query(
      `UPDATE control_refresh_tokens SET revoked_at = $2 WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId, nowIso],
    );
  }

  async getActiveSubscriptionForUser(
    userId: string,
    nowIso = new Date().toISOString(),
  ): Promise<SubscriptionRecord | null> {
    const res = await this.pool.query(
      `SELECT id, "userId", plan::text, status::text, "startsAt", "endsAt", source::text, note, "createdBy", "createdAt"
       FROM "subscription"
       WHERE "userId" = $1
         AND status::text IN ('ACTIVE', 'GRACE')
         AND ("endsAt" IS NULL OR "endsAt" > $2)
       ORDER BY "startsAt" DESC
       LIMIT 1`,
      [userId, nowIso],
    );
    const r = res.rows[0];
    if (!r) return null;
    return {
      id: String(r.id),
      userId: String(r.userId),
      plan: String(r.plan) === "PRO" ? "PRO" : "FREE",
      status: String(r.status) as SubscriptionRecord["status"],
      startsAt: new Date(String(r.startsAt)).toISOString(),
      endsAt: r.endsAt ? new Date(String(r.endsAt)).toISOString() : null,
      source: String(r.source),
      note: r.note ? String(r.note) : null,
      createdBy: r.createdBy ? String(r.createdBy) : null,
      createdAt: new Date(String(r.createdAt)).toISOString(),
    };
  }

  async grantSubscription(input: {
    userId: string;
    plan: LicensePlan;
    endsAt: string | null;
    actorId: string | null;
    note?: string;
  }): Promise<SubscriptionRecord> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `UPDATE "subscription"
         SET status = ${this.cast("subscription", "status", "'CANCELED'")}, "updatedAt" = NOW()
         WHERE "userId" = $1 AND status::text IN ('ACTIVE', 'GRACE')`,
        [input.userId],
      );
      const id = randomUUID();
      const status = input.plan === "PRO" ? "ACTIVE" : "CANCELED";
      const res = await client.query(
        `INSERT INTO "subscription"
          ("id", "userId", "plan", "status", "startsAt", "endsAt", "source", "note", "createdBy", "createdAt", "updatedAt")
         VALUES ($1, $2, ${this.cast("subscription", "plan", "$3")}, ${this.cast("subscription", "status", "$4")}, NOW(), $5, ${this.cast("subscription", "source", "'MANUAL'")}, $6, $7, NOW(), NOW())
         RETURNING id, "userId", plan::text, status::text, "startsAt", "endsAt", source::text, note, "createdBy", "createdAt"`,
        [id, input.userId, input.plan, status, input.endsAt, input.note ?? null, input.actorId],
      );
      await client.query(
        `INSERT INTO "subscription_event"
          ("id", "userId", "subscriptionId", "actorId", "action", "plan", "startsAt", "endsAt", "note", "createdAt")
         VALUES ($1, $2, $3, $4, $5, ${this.cast("subscription_event", "plan", "$6")}, NOW(), $7, $8, NOW())`,
        [
          randomUUID(),
          input.userId,
          id,
          input.actorId,
          input.plan === "PRO" ? "CONTROL_GRANT_PRO" : "CONTROL_REVOKE_PRO",
          input.plan,
          input.endsAt,
          input.note ?? null,
        ],
      );
      await client.query("COMMIT");
      const r = res.rows[0];
      return {
        id: String(r.id),
        userId: String(r.userId),
        plan: String(r.plan) === "PRO" ? "PRO" : "FREE",
        status: String(r.status) as SubscriptionRecord["status"],
        startsAt: new Date(String(r.startsAt)).toISOString(),
        endsAt: r.endsAt ? new Date(String(r.endsAt)).toISOString() : null,
        source: String(r.source),
        note: r.note ? String(r.note) : null,
        createdBy: r.createdBy ? String(r.createdBy) : null,
        createdAt: new Date(String(r.createdAt)).toISOString(),
      };
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async upsertDeviceSeen(input: UpsertDeviceInput): Promise<DeviceRecord> {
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
        input.isOwnerPermanent ?? null,
      ],
    );
    return this.mapDevice(res.rows[0]);
  }

  async getDevice(deviceId: string): Promise<DeviceRecord | null> {
    const res = await this.pool.query(
      `SELECT * FROM control_devices WHERE device_id = $1 LIMIT 1`,
      [deviceId],
    );
    return res.rows[0] ? this.mapDevice(res.rows[0]) : null;
  }

  async listDevices(search?: string): Promise<DeviceRecord[]> {
    const q = search?.trim() ? `%${search.trim()}%` : null;
    const res = q
      ? await this.pool.query(
          `SELECT * FROM control_devices
           WHERE device_id ILIKE $1 OR label ILIKE $1 OR notes ILIKE $1 OR COALESCE(user_id, '') ILIKE $1
           ORDER BY last_seen_at DESC LIMIT 200`,
          [q],
        )
      : await this.pool.query(
          `SELECT * FROM control_devices ORDER BY last_seen_at DESC LIMIT 200`,
        );
    return res.rows.map((r) => this.mapDevice(r));
  }

  async listDevicesForUser(userId: string): Promise<DeviceRecord[]> {
    const res = await this.pool.query(
      `SELECT * FROM control_devices WHERE user_id = $1 ORDER BY last_seen_at DESC LIMIT 50`,
      [userId],
    );
    return res.rows.map((r) => this.mapDevice(r));
  }

  async setDeviceSuspension(
    deviceId: string,
    suspended: boolean,
    reason?: string | null,
  ): Promise<DeviceRecord | null> {
    const res = await this.pool.query(
      `UPDATE control_devices
       SET suspended = $2, suspended_reason = $3
       WHERE device_id = $1
       RETURNING *`,
      [deviceId, suspended, suspended ? (reason ?? "تعلیق شده توسط مدیر") : null],
    );
    return res.rows[0] ? this.mapDevice(res.rows[0]) : null;
  }

  async setOwnerPermanentFlag(
    deviceId: string,
    isOwnerPermanent: boolean,
  ): Promise<DeviceRecord | null> {
    const res = await this.pool.query(
      `UPDATE control_devices SET is_owner_permanent = $2 WHERE device_id = $1 RETURNING *`,
      [deviceId, isOwnerPermanent],
    );
    return res.rows[0] ? this.mapDevice(res.rows[0]) : null;
  }

  async deactivateDevice(
    deviceId: string,
    userId?: string | null,
  ): Promise<DeviceRecord | null> {
    const res = userId
      ? await this.pool.query(
          `UPDATE control_devices SET deactivated_at = NOW()
           WHERE device_id = $1 AND (user_id IS NULL OR user_id = $2)
           RETURNING *`,
          [deviceId, userId],
        )
      : await this.pool.query(
          `UPDATE control_devices SET deactivated_at = NOW()
           WHERE device_id = $1
           RETURNING *`,
          [deviceId],
        );
    if (!res.rows[0]) return null;
    await this.pool.query(
      `UPDATE control_licenses SET status = 'REVOKED', revoked_at = NOW(), deactivated_at = NOW()
       WHERE device_id = $1 AND status = 'ACTIVE'`,
      [deviceId],
    );
    return this.mapDevice(res.rows[0]);
  }

  async getActiveLicenseForDevice(deviceId: string): Promise<LicenseRecord | null> {
    const res = await this.pool.query(
      `SELECT * FROM control_licenses
       WHERE device_id = $1 AND status = 'ACTIVE' AND deactivated_at IS NULL
       ORDER BY issued_at DESC LIMIT 1`,
      [deviceId],
    );
    return res.rows[0] ? this.mapLicense(res.rows[0]) : null;
  }

  async listLicenses(filter?: {
    deviceId?: string;
    userId?: string;
  }): Promise<LicenseRecord[]> {
    const clauses: string[] = [];
    const params: unknown[] = [];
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
      params,
    );
    return res.rows.map((r) => this.mapLicense(r));
  }

  async issueLicense(input: IssueLicenseInput): Promise<LicenseRecord> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `UPDATE control_licenses SET status = 'REVOKED', revoked_at = NOW()
         WHERE device_id = $1 AND status = 'ACTIVE'`,
        [input.deviceId],
      );
      const id = randomUUID();
      const tokenJti = randomUUID();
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
          input.note ?? "",
        ],
      );
      await client.query("COMMIT");
      return this.mapLicense(res.rows[0]);
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async revokeDeviceLicenses(deviceId: string): Promise<number> {
    const res = await this.pool.query(
      `UPDATE control_licenses SET status = 'REVOKED', revoked_at = NOW()
       WHERE device_id = $1 AND status = 'ACTIVE'`,
      [deviceId],
    );
    return res.rowCount ?? 0;
  }

  async revokeUserLicenses(userId: string): Promise<number> {
    const res = await this.pool.query(
      `UPDATE control_licenses SET status = 'REVOKED', revoked_at = NOW()
       WHERE user_id = $1 AND status = 'ACTIVE'`,
      [userId],
    );
    return res.rowCount ?? 0;
  }

  async getConfig(): Promise<AppConfigRecord> {
    const res = await this.pool.query(`SELECT * FROM control_config WHERE id = 1`);
    const row = res.rows[0];
    if (!row) return { ...DEFAULT_APP_CONFIG };
    return {
      version: Number(row.version),
      minSupportedVersion: String(row.min_supported_version),
      latestVersion: String(row.latest_version),
      maintenanceMode: Boolean(row.maintenance_mode),
      adsEnabled: Boolean(row.ads_enabled),
      adsPlacements:
        (row.ads_placements_json as AdPlacementsConfig) ??
        DEFAULT_APP_CONFIG.adsPlacements,
      featureFlags:
        (row.feature_flags_json as Record<string, boolean>) ??
        DEFAULT_APP_CONFIG.featureFlags,
      limits: (row.limits_json as Record<string, number>) ?? DEFAULT_APP_CONFIG.limits,
      updatedAt: new Date(String(row.updated_at)).toISOString(),
    };
  }

  async updateConfig(input: UpdateConfigInput): Promise<AppConfigRecord> {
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
        JSON.stringify(input.limits),
      ],
    );
    const row = res.rows[0];
    return {
      version: Number(row.version),
      minSupportedVersion: String(row.min_supported_version),
      latestVersion: String(row.latest_version),
      maintenanceMode: Boolean(row.maintenance_mode),
      adsEnabled: Boolean(row.ads_enabled),
      adsPlacements: row.ads_placements_json as AdPlacementsConfig,
      featureFlags: row.feature_flags_json as Record<string, boolean>,
      limits: row.limits_json as Record<string, number>,
      updatedAt: new Date(String(row.updated_at)).toISOString(),
    };
  }

  async appendAudit(
    entry: Omit<ControlAuditRecord, "id" | "createdAt">,
  ): Promise<void> {
    await this.pool.query(
      `INSERT INTO control_audit_logs
        (id, actor, actor_id, account_id, action, target_type, target_id, resulting_status, details_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
      [
        randomUUID(),
        entry.actor,
        entry.actorId ?? null,
        entry.accountId ?? null,
        entry.action,
        entry.targetType,
        entry.targetId,
        entry.resultingStatus ?? "",
        JSON.stringify(sanitizeAuditDetails(entry.details ?? {})),
      ],
    );
  }

  async listAudit(limit = 100, accountId?: string): Promise<ControlAuditRecord[]> {
    const res = accountId
      ? await this.pool.query(
          `SELECT * FROM control_audit_logs
           WHERE account_id = $1 OR target_id = $1
           ORDER BY created_at DESC LIMIT $2`,
          [accountId, limit],
        )
      : await this.pool.query(
          `SELECT * FROM control_audit_logs ORDER BY created_at DESC LIMIT $1`,
          [limit],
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
      details: (row.details_json as Record<string, unknown>) ?? {},
      createdAt: new Date(String(row.created_at)).toISOString(),
    }));
  }
}
