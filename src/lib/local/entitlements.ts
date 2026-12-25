import {
  PLAN_ENTITLEMENTS,
  entitlementsFor,
  hasProAccess,
  type Entitlements,
  type PlanName,
} from "@/lib/plan-defs";

export type { Entitlements, PlanName };
export { PLAN_ENTITLEMENTS, entitlementsFor, hasProAccess };

export interface LocalLicenseSnapshot {
  plan: PlanName;
  valid: boolean;
  reason?:
    | "none"
    | "valid"
    | "permanent_owner"
    | "expired"
    | "offline_grace_expired"
    | "clock_rollback"
    | "device_mismatch"
    | "account_mismatch"
    | "invalid_signature"
    | "revoked";
  expiresAt?: string | null;
  deviceId?: string | null;
  licenseId?: string | null;
  accountId?: string | null;
  lastVerifiedAt?: string | null;
}

/**
 * Resolves effective local entitlements from a verified license snapshot.
 * Fails closed to FREE unless a valid PRO license is active.
 */
export function resolveLocalEntitlements(
  license?: LocalLicenseSnapshot | null,
): Entitlements {
  if (license && license.valid && license.plan === "PRO") {
    return PLAN_ENTITLEMENTS.PRO;
  }
  return PLAN_ENTITLEMENTS.FREE;
}
