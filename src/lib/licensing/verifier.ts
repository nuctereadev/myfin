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

  if (trimmed.startsWith("MYFIN1.")) {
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
  now?: Date;
  lastSeenMonotonicMs?: number | null;
}

export function verifyLicenseEnvelope(
  options: VerifyLicenseOptions,
): VerifiedLicenseResult {
  const now = options.now ?? new Date();
  const nowMs = now.getTime();
  const { envelope, publicKeyHex, deviceId, lastSeenMonotonicMs } = options;

  if (!envelope) {
    return {
      snapshot: { plan: "FREE", valid: false, reason: "none", deviceId },
      payload: null,
      permanent: false,
      warningMessage: null,
    };
  }

  const { payload, sig } = envelope;
  if (
    !payload ||
    payload.kind !== "myfin.license" ||
    payload.v !== 1 ||
    !verifyEnvelopeSignature(payload, sig, publicKeyHex)
  ) {
    return {
      snapshot: {
        plan: "FREE",
        valid: false,
        reason: "invalid_signature",
        deviceId,
      },
      payload: null,
      permanent: false,
      warningMessage: "امضای دیجیتال لایسنس معتبر نیست یا دستکاری شده است.",
    };
  }

  if (payload.deviceId !== deviceId) {
    return {
      snapshot: {
        plan: "FREE",
        valid: false,
        reason: "device_mismatch",
        deviceId: payload.deviceId,
      },
      payload,
      permanent: false,
      warningMessage: "این لایسنس متعلق به شناسه دستگاه دیگری است.",
    };
  }

  if (payload.suspended) {
    return {
      snapshot: {
        plan: "FREE",
        valid: false,
        reason: "revoked",
        deviceId,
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
      },
      payload,
      permanent: false,
      warningMessage: null,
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
