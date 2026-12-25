import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Pool } from "pg";
import type {
  AdPlacementsConfig,
  AppConfigRecord,
  ControlAuditRecord,
  DeviceRecord,
  LicensePlan,
  LicenseRecord,
  LicenseStatus,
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
  label?: string;
  platform?: string;
  appVersion?: string;
  notes?: string;
  isOwnerPermanent?: boolean;
}

export interface IssueLicenseInput {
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
  upsertDeviceSeen(input: UpsertDeviceInput): Promise<DeviceRecord>;
  getDevice(deviceId: string): Promise<DeviceRecord | null>;
  listDevices(search?: string): Promise<DeviceRecord[]>;
  setDeviceSuspension(
    deviceId: string,
    suspended: boolean,
    reason?: string | null,
  ): Promise<DeviceRecord | null>;
  setOwnerPermanentFlag(
    deviceId: string,
    isOwnerPermanent: boolean,
  ): Promise<DeviceRecord | null>;

  getActiveLicenseForDevice(deviceId: string): Promise<LicenseRecord | null>;
  listLicenses(deviceId?: string): Promise<LicenseRecord[]>;
  issueLicense(input: IssueLicenseInput): Promise<LicenseRecord>;
  revokeDeviceLicenses(deviceId: string): Promise<number>;

  getConfig(): Promise<AppConfigRecord>;
  updateConfig(input: UpdateConfigInput): Promise<AppConfigRecord>;

  appendAudit(entry: Omit<ControlAuditRecord, "id" | "createdAt">): Promise<void>;
  listAudit(limit?: number): Promise<ControlAuditRecord[]>;
}

export class MemoryControlPlaneRepo implements ControlPlaneRepo {
  private devices = new Map<string, DeviceRecord>();
  private licenses: LicenseRecord[] = [];
  private config: AppConfigRecord = {
    ...DEFAULT_APP_CONFIG,
    updatedAt: new Date().toISOString(),
  };
  private audits: ControlAuditRecord[] = [];

  async upsertDeviceSeen(input: UpsertDeviceInput): Promise<DeviceRecord> {
    const now = new Date().toISOString();
    const existing = this.devices.get(input.deviceId);
    if (existing) {
      const updated: DeviceRecord = {
        ...existing,
        label: input.label ?? existing.label,
        platform: input.platform ?? existing.platform,
        appVersion: input.appVersion ?? existing.appVersion,
        notes: input.notes ?? existing.notes,
        isOwnerPermanent:
          input.isOwnerPermanent ?? existing.isOwnerPermanent,
        lastSeenAt: now,
      };
      this.devices.set(input.deviceId, updated);
      return updated;
    }
    const created: DeviceRecord = {
      deviceId: input.deviceId,
      label: input.label ?? "",
      platform: input.platform ?? "android",
      appVersion: input.appVersion ?? "1.0.0",
      suspended: false,
      suspendedReason: null,
      isOwnerPermanent: input.isOwnerPermanent ?? false,
      notes: input.notes ?? "",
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
            d.notes.toLowerCase().includes(q)
          : true,
      )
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

  async getActiveLicenseForDevice(deviceId: string): Promise<LicenseRecord | null> {
    const matches = this.licenses
      .filter((l) => l.deviceId === deviceId && l.status === "ACTIVE")
      .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
    return matches[0] ?? null;
  }

  async listLicenses(deviceId?: string): Promise<LicenseRecord[]> {
    return this.licenses
      .filter((l) => (deviceId ? l.deviceId === deviceId : true))
      .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
  }

  async issueLicense(input: IssueLicenseInput): Promise<LicenseRecord> {
    const now = new Date().toISOString();
    await this.revokeDeviceLicenses(input.deviceId);
    const created: LicenseRecord = {
      id: randomUUID(),
      deviceId: input.deviceId,
      plan: input.plan,
      status: "ACTIVE",
      isPermanent: input.isPermanent,
      expiresAt: input.isPermanent ? null : input.expiresAt,
      maxOfflineDays: input.maxOfflineDays ?? 365,
      features: input.features ?? {},
      limits: input.limits ?? {},
      note: input.note ?? "",
      issuedAt: now,
      revokedAt: null,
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
      id: randomUUID(),
      createdAt: new Date().toISOString(),
    });
    if (this.audits.length > 500) this.audits.length = 500;
  }

  async listAudit(limit = 100): Promise<ControlAuditRecord[]> {
    return this.audits.slice(0, limit);
  }
}

export class PostgresControlPlaneRepo implements ControlPlaneRepo {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  async applySchema(): Promise<void> {
    const sqlPath = path.resolve(
      import.meta.dirname ?? process.cwd(),
      "../sql/schema.sql",
    );
    const sql = readFileSync(sqlPath, "utf8");
    await this.pool.query(sql);
  }

  private mapDevice(row: Record<string, unknown>): DeviceRecord {
    return {
      deviceId: String(row.device_id),
      label: String(row.label ?? ""),
      platform: String(row.platform ?? "android"),
      appVersion: String(row.app_version ?? "1.0.0"),
      suspended: Boolean(row.suspended),
      suspendedReason: row.suspended_reason ? String(row.suspended_reason) : null,
      isOwnerPermanent: Boolean(row.is_owner_permanent),
      notes: String(row.notes ?? ""),
      firstSeenAt: new Date(String(row.first_seen_at)).toISOString(),
      lastSeenAt: new Date(String(row.last_seen_at)).toISOString(),
    };
  }

  private mapLicense(row: Record<string, unknown>): LicenseRecord {
    return {
      id: String(row.id),
      deviceId: String(row.device_id),
      plan: String(row.plan) === "PRO" ? "PRO" : "FREE",
      status: String(row.status) as LicenseStatus,
      isPermanent: Boolean(row.is_permanent),
      expiresAt: row.expires_at ? new Date(String(row.expires_at)).toISOString() : null,
      maxOfflineDays: Number(row.max_offline_days ?? 365),
      features: (row.features_json as Record<string, boolean>) ?? {},
      limits: (row.limits_json as Record<string, number>) ?? {},
      note: String(row.note ?? ""),
      issuedAt: new Date(String(row.issued_at)).toISOString(),
      revokedAt: row.revoked_at ? new Date(String(row.revoked_at)).toISOString() : null,
    };
  }

  async upsertDeviceSeen(input: UpsertDeviceInput): Promise<DeviceRecord> {
    const res = await this.pool.query(
      `INSERT INTO control_devices (device_id, label, platform, app_version, notes, is_owner_permanent)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (device_id) DO UPDATE SET
         label = COALESCE(NULLIF($2, ''), control_devices.label),
         platform = COALESCE(NULLIF($3, ''), control_devices.platform),
         app_version = COALESCE(NULLIF($4, ''), control_devices.app_version),
         notes = COALESCE(NULLIF($5, ''), control_devices.notes),
         is_owner_permanent = COALESCE($7, control_devices.is_owner_permanent),
         last_seen_at = NOW()
       RETURNING *`,
      [
        input.deviceId,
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
           WHERE device_id ILIKE $1 OR label ILIKE $1 OR notes ILIKE $1
           ORDER BY last_seen_at DESC LIMIT 200`,
          [q],
        )
      : await this.pool.query(
          `SELECT * FROM control_devices ORDER BY last_seen_at DESC LIMIT 200`,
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

  async getActiveLicenseForDevice(deviceId: string): Promise<LicenseRecord | null> {
    const res = await this.pool.query(
      `SELECT * FROM control_licenses
       WHERE device_id = $1 AND status = 'ACTIVE'
       ORDER BY issued_at DESC LIMIT 1`,
      [deviceId],
    );
    return res.rows[0] ? this.mapLicense(res.rows[0]) : null;
  }

  async listLicenses(deviceId?: string): Promise<LicenseRecord[]> {
    const res = deviceId
      ? await this.pool.query(
          `SELECT * FROM control_licenses WHERE device_id = $1 ORDER BY issued_at DESC LIMIT 200`,
          [deviceId],
        )
      : await this.pool.query(
          `SELECT * FROM control_licenses ORDER BY issued_at DESC LIMIT 200`,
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
      const res = await client.query(
        `INSERT INTO control_licenses
          (id, device_id, plan, status, is_permanent, expires_at, max_offline_days, features_json, limits_json, note)
         VALUES ($1, $2, $3, 'ACTIVE', $4, $5, $6, $7::jsonb, $8::jsonb, $9)
         RETURNING *`,
        [
          id,
          input.deviceId,
          input.plan,
          input.isPermanent,
          input.isPermanent ? null : input.expiresAt,
          input.maxOfflineDays ?? 365,
          JSON.stringify(input.features ?? {}),
          JSON.stringify(input.limits ?? {}),
          input.note ?? "",
        ],
      );
      await client.query("COMMIT");
      return this.mapLicense(res.rows[0]);
    } catch (err) {
      await client.query("ROLLBACK");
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
      adsPlacements: (row.ads_placements_json as AdPlacementsConfig) ??
        DEFAULT_APP_CONFIG.adsPlacements,
      featureFlags: (row.feature_flags_json as Record<string, boolean>) ??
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
      `INSERT INTO control_audit_logs (id, actor, action, target_type, target_id, details_json)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [
        randomUUID(),
        entry.actor,
        entry.action,
        entry.targetType,
        entry.targetId,
        JSON.stringify(entry.details ?? {}),
      ],
    );
  }

  async listAudit(limit = 100): Promise<ControlAuditRecord[]> {
    const res = await this.pool.query(
      `SELECT * FROM control_audit_logs ORDER BY created_at DESC LIMIT $1`,
      [limit],
    );
    return res.rows.map((row) => ({
      id: String(row.id),
      actor: String(row.actor),
      action: String(row.action),
      targetType: String(row.target_type),
      targetId: String(row.target_id),
      details: (row.details_json as Record<string, unknown>) ?? {},
      createdAt: new Date(String(row.created_at)).toISOString(),
    }));
  }
}
