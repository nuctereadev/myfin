import type { PlanName } from "@/lib/plan-defs";
import type { LocalLicenseSnapshot } from "@/lib/local/entitlements";

export interface SignedLicensePayload {
  v: 1 | 2;
  kind: "myfin.license";
  jti: string;
  licenseId?: string;
  accountId?: string;
  deviceId: string;
  plan: PlanName;
  permanent: boolean;
  suspended: boolean;
  revoked?: boolean;
  issuedAt: string;
  expiresAt: string | null;
  maxOfflineDays: number;
  features?: Record<string, boolean>;
  limits?: Record<string, number>;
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
    placements: {
      dashboardBanner: boolean;
      reportsInterstitial: boolean;
      settingsBanner: boolean;
    };
  };
  featureFlags: Record<string, boolean>;
  limits: Record<string, number>;
}

export interface SignedEnvelope<T> {
  payload: T;
  sig: string;
}

export interface VerifiedLicenseResult {
  snapshot: LocalLicenseSnapshot;
  payload: SignedLicensePayload | null;
  permanent: boolean;
  warningMessage: string | null;
}

export interface VerifiedConfigResult {
  valid: boolean;
  stale: boolean;
  payload: SignedConfigPayload | null;
  reason: "valid" | "stale_offline" | "invalid_signature" | "clock_rollback" | "none";
}
