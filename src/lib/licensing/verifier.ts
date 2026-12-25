import {
  bytesToUtf8,
  canonicalStringify,
  decodeBase64Url,
  hexToBytes,
  utf8ToBytes,
} from "./canonical";
import { verifyEd25519 } from "./ed25519";
import type {
  SignedConfigPayload,
  SignedEnvelope,
  SignedLicensePayload,
  VerifiedConfigResult,
  VerifiedLicenseResult,
} from "./types";

/** Tolerate minor device clock adjustments up to 5 minutes before flagging rollback. */
export const CLOCK_ROLLBACK_TOLERANCE_MS = 5 * 60 * 1000;

export function parseLicenseTokenInput(
  rawInput: string,
): SignedEnvelope<SignedLicensePayload> | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith("MYFIN1.") || trimmed.startsWith("MYFIN2.")) {
    const parts = trimmed.split(".");
    if (parts.length !== 3 || !parts[1] || !parts[2]) return null;
    try {
      const payloadJson = bytesToUtf8(decodeBase64Url(parts[1]));
      const payload = JSON.parse(payloadJson) as SignedLicensePayload;
      return { payload, sig: parts[2] };
    } catch {
      return null;
    }
  }

  try {
    const parsed = JSON.parse(trimmed) as Partial<SignedEnvelope<SignedLicensePayload>>;
    if (parsed && parsed.payload && typeof parsed.sig === "string") {
      return { payload: parsed.payload, sig: parsed.sig };
    }
    return null;
  } catch {
    return null;
  }
}

function verifyEnvelopeSignature(
  payload: unknown,
  sigBase64Url: string,
  publicKeyHex: string,
): boolean {
  if (!publicKeyHex || !sigBase64Url || !payload || typeof payload !== "object") {
    return false;
  }
  try {
    const pub = hexToBytes(publicKeyHex);
    const sig = decodeBase64Url(sigBase64Url);
    const msg = utf8ToBytes(canonicalStringify(payload));
    return verifyEd25519(pub, msg, sig);
  } catch {
    return false;
  }
}

export interface VerifyLicenseOptions {
  envelope: SignedEnvelope<SignedLicensePayload> | null;
  publicKeyHex: string;
  deviceId: string;
  expectedAccountId?: string | null;
  now?: Date;
  lastSeenMonotonicMs?: number | null;
  lastVerifiedAtMs?: number | null;
}

export function verifyLicenseEnvelope(
  options: VerifyLicenseOptions,
): VerifiedLicenseResult {
  const now = options.now ?? new Date();
  const nowMs = now.getTime();
  const {
    envelope,
    publicKeyHex,
    deviceId,
    expectedAccountId,
    lastSeenMonotonicMs,
    lastVerifiedAtMs,
  } = options;
  const lastVerifiedIso =
    lastVerifiedAtMs != null && Number.isFinite(lastVerifiedAtMs)
      ? new Date(lastVerifiedAtMs).toISOString()
      : null;

  if (!envelope) {
    return {
      snapshot: {
        plan: "FREE",
        valid: false,
        reason: "none",
        deviceId,
        lastVerifiedAt: lastVerifiedIso,
      },
      payload: null,
      permanent: false,
      warningMessage: null,
    };
  }

  const { payload, sig } = envelope;
  const supportedVersion = payload?.v === 1 || payload?.v === 2;
  const hasV2Ids =
    payload?.v !== 2 ||
    (typeof payload.licenseId === "string" &&
      payload.licenseId.trim().length > 0 &&
      typeof payload.accountId === "string" &&
      payload.accountId.trim().length > 0);
  if (
    !payload ||
    payload.kind !== "myfin.license" ||
    !supportedVersion ||
    !hasV2Ids ||
    !verifyEnvelopeSignature(payload, sig, publicKeyHex)
  ) {
    return {
      snapshot: {
        plan: "FREE",
        valid: false,
        reason: "invalid_signature",
        deviceId,
        lastVerifiedAt: lastVerifiedIso,
      },
      payload: null,
      permanent: false,
      warningMessage: "امضای دیجیتال لایسنس معتبر نیست یا دستکاری شده است.",
    };
  }

  const licenseId = payload.licenseId ?? payload.jti ?? null;
  const accountId = payload.accountId ?? null;

  if (payload.deviceId !== deviceId) {
    return {
      snapshot: {
        plan: "FREE",
        valid: false,
        reason: "device_mismatch",
        deviceId: payload.deviceId,
        licenseId,
        accountId,
        lastVerifiedAt: lastVerifiedIso,
      },
      payload,
      permanent: false,
      warningMessage: "این لایسنس متعلق به شناسه دستگاه دیگری است.",
    };
  }

  if (
    expectedAccountId &&
    accountId &&
    accountId !== "local" &&
    accountId !== expectedAccountId
  ) {
    return {
      snapshot: {
        plan: "FREE",
        valid: false,
        reason: "account_mismatch",
        deviceId,
        licenseId,
        accountId,
        lastVerifiedAt: lastVerifiedIso,
      },
      payload,
      permanent: false,
      warningMessage: "این لایسنس متعلق به حساب کاربری فعلی نیست.",
    };
  }

  if (payload.suspended || payload.revoked) {
    return {
      snapshot: {
        plan: "FREE",
        valid: false,
        reason: "revoked",
        deviceId,
        licenseId,
        accountId,
        lastVerifiedAt: lastVerifiedIso,
      },
      payload,
      permanent: false,
      warningMessage:
        "لایسنس این دستگاه موقتاً تعلیق یا لغو شده است. داده‌های مالی شما دست‌نخورده باقی مانده‌اند.",
    };
  }

  const issuedAtMs = Date.parse(payload.issuedAt);
  if (!Number.isFinite(issuedAtMs)) {
    return {
      snapshot: {
        plan: "FREE",
        valid: false,
        reason: "invalid_signature",
        deviceId,
        licenseId,
        accountId,
        lastVerifiedAt: lastVerifiedIso,
      },
      payload: null,
      permanent: false,
      warningMessage: "تاریخ صدور لایسنس معتبر نیست.",
    };
  }

  if (
    (lastSeenMonotonicMs != null &&
      nowMs + CLOCK_ROLLBACK_TOLERANCE_MS < lastSeenMonotonicMs) ||
    nowMs + CLOCK_ROLLBACK_TOLERANCE_MS < issuedAtMs
  ) {
    return {
      snapshot: {
        plan: "FREE",
        valid: false,
        reason: "clock_rollback",
        expiresAt: payload.expiresAt,
        deviceId,
        licenseId,
        accountId,
        lastVerifiedAt: lastVerifiedIso,
      },
      payload,
      permanent: false,
      warningMessage:
        "تاریخ و ساعت دستگاه به عقب برگردانده شده است. ساعت دستگاه را تنظیم کنید تا دسترسی حرفه‌ای فعال شود.",
    };
  }

  if (payload.plan !== "PRO") {
    return {
      snapshot: {
        plan: "FREE",
        valid: true,
        reason: "valid",
        expiresAt: payload.expiresAt,
        deviceId,
        licenseId,
        accountId,
        lastVerifiedAt: lastVerifiedIso,
      },
      payload,
      permanent: false,
      warningMessage: null,
    };
  }

  const maxOfflineDays = Number(payload.maxOfflineDays);
  const offlineAnchorMs =
    lastVerifiedAtMs != null && Number.isFinite(lastVerifiedAtMs)
      ? Math.max(issuedAtMs, lastVerifiedAtMs)
      : issuedAtMs;
  if (
    Number.isFinite(maxOfflineDays) &&
    maxOfflineDays > 0 &&
    nowMs - offlineAnchorMs > maxOfflineDays * 86_400_000
  ) {
    return {
      snapshot: {
        plan: "FREE",
        valid: false,
        reason: "offline_grace_expired",
        expiresAt: payload.expiresAt,
        deviceId,
        licenseId,
        accountId,
        lastVerifiedAt: lastVerifiedIso,
      },
      payload,
      permanent: Boolean(payload.permanent),
      warningMessage:
        "مهلت استفاده آفلاین بدون اتصال به سرور به پایان رسیده است. برای تمدید اعتبار آنلاین همگام‌سازی کنید؛ داده‌های مالی شما حفظ شده‌اند.",
    };
  }

  if (payload.permanent) {
    return {
      snapshot: {
        plan: "PRO",
        valid: true,
        reason: "permanent_owner",
        expiresAt: null,
        deviceId,
        licenseId,
        accountId,
        lastVerifiedAt: lastVerifiedIso,
      },
      payload,
      permanent: true,
      warningMessage: null,
    };
  }

  if (payload.expiresAt) {
    const expMs = Date.parse(payload.expiresAt);
    if (!Number.isFinite(expMs) || nowMs >= expMs) {
      return {
        snapshot: {
          plan: "FREE",
          valid: false,
          reason: "expired",
          expiresAt: payload.expiresAt,
          deviceId,
          licenseId,
          accountId,
          lastVerifiedAt: lastVerifiedIso,
        },
        payload,
        permanent: false,
        warningMessage:
          "اعتبار اشتراک حرفه‌ای شما به پایان رسیده است؛ تمامی تراکنش‌ها، بودجه‌ها و داده‌های قبلی شما بدون حذف حفظ شده‌اند.",
      };
    }
  }

  return {
    snapshot: {
      plan: "PRO",
      valid: true,
      reason: "valid",
      expiresAt: payload.expiresAt,
      deviceId,
      licenseId,
      accountId,
      lastVerifiedAt: lastVerifiedIso,
    },
    payload,
    permanent: false,
    warningMessage: null,
  };
}

export function verifyConfigEnvelope(options: {
  envelope: SignedEnvelope<SignedConfigPayload> | null;
  publicKeyHex: string;
  now?: Date;
  lastSeenMonotonicMs?: number | null;
}): VerifiedConfigResult {
  const { envelope, publicKeyHex, lastSeenMonotonicMs } = options;
  const now = options.now ?? new Date();
  const nowMs = now.getTime();

  if (!envelope) {
    return { valid: false, stale: false, payload: null, reason: "none" };
  }

  const { payload, sig } = envelope;
  if (
    !payload ||
    payload.kind !== "myfin.config" ||
    payload.v !== 1 ||
    !verifyEnvelopeSignature(payload, sig, publicKeyHex)
  ) {
    return {
      valid: false,
      stale: false,
      payload: null,
      reason: "invalid_signature",
    };
  }

  const issuedMs = Date.parse(payload.issuedAt);
  if (
    (lastSeenMonotonicMs != null &&
      nowMs + CLOCK_ROLLBACK_TOLERANCE_MS < lastSeenMonotonicMs) ||
    (Number.isFinite(issuedMs) && nowMs + CLOCK_ROLLBACK_TOLERANCE_MS < issuedMs)
  ) {
    return {
      valid: false,
      stale: true,
      payload: null,
      reason: "clock_rollback",
    };
  }

  const expiresMs = Date.parse(payload.expiresAt);
  const stale = Number.isFinite(expiresMs) && nowMs >= expiresMs;
  // Last valid signed config remains usable offline even when past soft refresh TTL.
  return {
    valid: true,
    stale,
    payload,
    reason: stale ? "stale_offline" : "valid",
  };
}
