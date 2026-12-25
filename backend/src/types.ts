export type LicensePlan = "FREE" | "PRO";
export type LicenseStatus = "ACTIVE" | "REVOKED" | "EXPIRED" | "SUSPENDED";
export type UserRole = "USER" | "ADMIN" | "SUPER_ADMIN";
export type UserStatus = "ACTIVE" | "SUSPENDED";

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  role: UserRole;
  status: UserStatus;
  createdAt: string;
  updatedAt: string;
}

export interface SubscriptionRecord {
  id: string;
  userId: string;
  plan: LicensePlan;
  status: "ACTIVE" | "GRACE" | "EXPIRED" | "CANCELED";
  startsAt: string;
  endsAt: string | null;
  source: string;
  note: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface RefreshTokenRecord {
  id: string;
  userId: string;
  deviceId: string;
  familyId: string;
  tokenHash: string;
  expiresAt: string;
  revokedAt: string | null;
  replacedBy: string | null;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface VerificationTokenRecord {
  id: string;
  identifier: string;
  value: string;
  expiresAt: string;
  createdAt: string;
}

export interface DeviceRecord {
  deviceId: string;
  userId: string | null;
  label: string;
  platform: string;
  appVersion: string;
  suspended: boolean;
  suspendedReason: string | null;
  isOwnerPermanent: boolean;
  notes: string;
  deactivatedAt: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface LicenseRecord {
  id: string;
  userId: string | null;
  deviceId: string;
  version: number;
  tokenJti: string;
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
  deactivatedAt: string | null;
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
  actorId: string | null;
  accountId: string | null;
  action: string;
  targetType: string;
  targetId: string;
  resultingStatus: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface SignedLicensePayload {
  v: 2;
  kind: "myfin.license";
  licenseId: string;
  accountId: string;
  jti: string;
  deviceId: string;
  plan: LicensePlan;
  permanent: boolean;
  suspended: boolean;
  revoked?: boolean;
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
