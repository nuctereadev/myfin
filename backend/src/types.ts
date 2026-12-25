export type LicensePlan = "FREE" | "PRO";
export type LicenseStatus = "ACTIVE" | "REVOKED" | "EXPIRED" | "SUSPENDED";

export interface DeviceRecord {
  deviceId: string;
  label: string;
  platform: string;
  appVersion: string;
  suspended: boolean;
  suspendedReason: string | null;
  isOwnerPermanent: boolean;
  notes: string;
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface LicenseRecord {
  id: string;
  deviceId: string;
  plan: LicensePlan;
  status: LicenseStatus;
  isPermanent: boolean;
  expiresAt: string | null;
  maxOfflineDays: number;
  features: Record<string, boolean>;
  limits: Record<string, number>;
  note: string;
  issuedAt: string;
  revokedAt: string | null;
}

export interface AdPlacementsConfig {
  dashboardBanner: boolean;
  reportsInterstitial: boolean;
  settingsBanner: boolean;
}

export interface AppConfigRecord {
  version: number;
  minSupportedVersion: string;
  latestVersion: string;
  maintenanceMode: boolean;
  adsEnabled: boolean;
  adsPlacements: AdPlacementsConfig;
  featureFlags: Record<string, boolean>;
  limits: Record<string, number>;
  updatedAt: string;
}

export interface ControlAuditRecord {
  id: string;
  actor: string;
  action: string;
  targetType: string;
  targetId: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface SignedLicensePayload {
  v: 1;
  kind: "myfin.license";
  jti: string;
  deviceId: string;
  plan: LicensePlan;
  permanent: boolean;
  suspended: boolean;
  issuedAt: string;
  expiresAt: string | null;
  maxOfflineDays: number;
  features: Record<string, boolean>;
  limits: Record<string, number>;
  note?: string;
}

export interface SignedConfigPayload {
  v: 1;
  kind: "myfin.config";
  version: number;
  issuedAt: string;
  expiresAt: string;
  minSupportedVersion: string;
  latestVersion: string;
  maintenanceMode: boolean;
  ads: {
    enabled: boolean;
    placements: AdPlacementsConfig;
  };
  featureFlags: Record<string, boolean>;
  limits: Record<string, number>;
}

export interface SignedEnvelope<T> {
  payload: T;
  sig: string;
  publicKeyHex: string;
  token: string;
}
