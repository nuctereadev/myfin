import { setLocalLicenseProvider } from "@/lib/local/client-store";
import type { LocalLicenseSnapshot } from "@/lib/local/entitlements";
import { secureStorage } from "./secure-storage";
import type {
  SignedConfigPayload,
  SignedEnvelope,
  SignedLicensePayload,
  VerifiedConfigResult,
  VerifiedLicenseResult,
} from "./types";
import {
  parseLicenseTokenInput,
  verifyConfigEnvelope,
  verifyLicenseEnvelope,
} from "./verifier";

const KEY_DEVICE_ID = "myfin:device-id:v1";
const KEY_LICENSE_TOKEN = "myfin:license:envelope:v1";
const KEY_CONFIG_ENVELOPE = "myfin:config:envelope:v1";
const KEY_MONOTONIC_HWM = "myfin:clock:hwm:v1";
const KEY_LAST_VERIFIED_AT = "myfin:license:last_verified_at:v1";
const KEY_CONTROL_URL = "myfin:control-plane:url:v1";
const KEY_BOUND_ACCOUNT_ID = "myfin:auth:account-id:v1";

let cachedDeviceId: string | null = null;
let cachedControlUrl: string | null = null;

export function getConfiguredPublicKeyHex(): string {
  return (process.env.NEXT_PUBLIC_MYFIN_LICENSE_PUBLIC_KEY ?? "").trim();
}

export function getConfiguredControlPlaneUrl(): string {
  if (cachedControlUrl) return cachedControlUrl;
  return (process.env.NEXT_PUBLIC_MYFIN_CONTROL_URL ?? "").trim().replace(/\/+$/, "");
}

export async function loadConfiguredControlPlaneUrl(): Promise<string> {
  const fromVault = (await secureStorage.getItem(KEY_CONTROL_URL))?.trim() ?? "";
  if (fromVault) {
    cachedControlUrl = fromVault.replace(/\/+$/, "");
    return cachedControlUrl;
  }
  return getConfiguredControlPlaneUrl();
}

export async function setConfiguredControlPlaneUrl(url: string): Promise<void> {
  const trimmed = url.trim().replace(/\/+$/, "");
  if (!trimmed) {
    cachedControlUrl = null;
    await secureStorage.removeItem(KEY_CONTROL_URL);
    return;
  }
  cachedControlUrl = trimmed;
  await secureStorage.setItem(KEY_CONTROL_URL, trimmed);
}

export async function updateAndReadMonotonicClock(nowMs = Date.now()): Promise<number> {
  const prevRaw = await secureStorage.getItem(KEY_MONOTONIC_HWM);
  const prev = prevRaw ? Number(prevRaw) : 0;
  const hwm = Number.isFinite(prev) && prev > 0 ? prev : nowMs;
  if (nowMs > hwm || !prevRaw) {
    await secureStorage.setItem(KEY_MONOTONIC_HWM, String(Math.max(nowMs, hwm)));
  }
  return hwm;
}

export async function getLocalDeviceId(): Promise<string> {
  if (typeof window !== "undefined") {
    const cap = (window as unknown as {
      Capacitor?: {
        Plugins?: {
          MyFinDb?: {
            getDeviceId?: () => Promise<{ deviceId: string }>;
          };
        };
      };
    }).Capacitor;
    if (cap?.Plugins?.MyFinDb?.getDeviceId) {
      try {
        const res = await cap.Plugins.MyFinDb.getDeviceId();
        if (res?.deviceId) {
          cachedDeviceId = res.deviceId;
          await secureStorage.setItem(KEY_DEVICE_ID, res.deviceId);
          return res.deviceId;
        }
      } catch {
        // Fall through to secure vault / fallback ID.
      }
    }
  }

  const stored = await secureStorage.getItem(KEY_DEVICE_ID);
  if (stored) {
    cachedDeviceId = stored;
    return stored;
  }
  if (cachedDeviceId) {
    await secureStorage.setItem(KEY_DEVICE_ID, cachedDeviceId);
    return cachedDeviceId;
  }
  const generated =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? `MYFIN-DEV-${crypto.randomUUID().toUpperCase()}`
      : `MYFIN-DEV-${Math.random().toString(36).slice(2, 12).toUpperCase()}`;
  cachedDeviceId = generated;
  await secureStorage.setItem(KEY_DEVICE_ID, generated);
  return generated;
}

async function readStoredLicenseEnvelope(): Promise<SignedEnvelope<SignedLicensePayload> | null> {
  const raw = await secureStorage.getItem(KEY_LICENSE_TOKEN);
  if (!raw) return null;
  return parseLicenseTokenInput(raw);
}

async function readStoredConfigEnvelope(): Promise<SignedEnvelope<SignedConfigPayload> | null> {
  const raw = await secureStorage.getItem(KEY_CONFIG_ENVELOPE);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as SignedEnvelope<SignedConfigPayload>;
    return parsed?.payload && typeof parsed.sig === "string" ? parsed : null;
  } catch {
    return null;
  }
}

export async function readLastVerifiedAtMs(): Promise<number | null> {
  const raw = await secureStorage.getItem(KEY_LAST_VERIFIED_AT);
  if (!raw) return null;
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? num : null;
}

export async function storeSignedLicenseEnvelope(
  envelope: SignedEnvelope<SignedLicensePayload>,
  options?: { verifiedAtMs?: number; accountId?: string | null },
): Promise<void> {
  await secureStorage.setItem(KEY_LICENSE_TOKEN, JSON.stringify(envelope));
  if (options?.verifiedAtMs != null && Number.isFinite(options.verifiedAtMs)) {
    await secureStorage.setItem(KEY_LAST_VERIFIED_AT, String(options.verifiedAtMs));
  }
  if (options?.accountId !== undefined) {
    if (options.accountId) {
      await secureStorage.setItem(KEY_BOUND_ACCOUNT_ID, options.accountId);
    } else {
      await secureStorage.removeItem(KEY_BOUND_ACCOUNT_ID);
    }
  }
  initLocalLicenseProvider();
}

export async function storeSignedConfigEnvelope(
  envelope: SignedEnvelope<SignedConfigPayload>,
): Promise<void> {
  await secureStorage.setItem(KEY_CONFIG_ENVELOPE, JSON.stringify(envelope));
}

export async function evaluateLocalLicense(
  publicKeyOverride?: string,
  expectedAccountIdOverride?: string | null,
): Promise<VerifiedLicenseResult> {
  const deviceId = await getLocalDeviceId();
  const pub = publicKeyOverride?.trim() || getConfiguredPublicKeyHex();
  const [hwm, envelope, lastVerifiedAtMs, storedAccountId] = await Promise.all([
    updateAndReadMonotonicClock(),
    readStoredLicenseEnvelope(),
    readLastVerifiedAtMs(),
    expectedAccountIdOverride !== undefined
      ? Promise.resolve(expectedAccountIdOverride)
      : secureStorage.getItem(KEY_BOUND_ACCOUNT_ID),
  ]);
  return verifyLicenseEnvelope({
    envelope,
    publicKeyHex: pub,
    deviceId,
    expectedAccountId: storedAccountId ?? undefined,
    now: new Date(),
    lastSeenMonotonicMs: hwm,
    lastVerifiedAtMs,
  });
}

export async function evaluateLocalCachedConfig(
  publicKeyOverride?: string,
): Promise<VerifiedConfigResult> {
  const pub = publicKeyOverride?.trim() || getConfiguredPublicKeyHex();
  const [hwm, envelope] = await Promise.all([
    updateAndReadMonotonicClock(),
    readStoredConfigEnvelope(),
  ]);
  return verifyConfigEnvelope({
    envelope,
    publicKeyHex: pub,
    now: new Date(),
    lastSeenMonotonicMs: hwm,
  });
}

export async function activateOfflineLicenseToken(
  tokenOrJson: string,
  publicKeyOverride?: string,
  expectedAccountId?: string | null,
): Promise<{ ok: true; result: VerifiedLicenseResult } | { ok: false; error: string }> {
  const envelope = parseLicenseTokenInput(tokenOrJson);
  if (!envelope) {
    return { ok: false, error: "قالب کد یا فایل لایسنس معتبر نیست" };
  }
  const deviceId = await getLocalDeviceId();
  const pub = publicKeyOverride?.trim() || getConfiguredPublicKeyHex();
  if (!pub) {
    return {
      ok: false,
      error: "کلید عمومی تأیید لایسنس در این بیلد پیکربندی نشده است",
    };
  }
  const nowMs = Date.now();
  const hwm = await updateAndReadMonotonicClock(nowMs);
  const resolvedAccountId =
    expectedAccountId !== undefined
      ? expectedAccountId
      : await secureStorage.getItem(KEY_BOUND_ACCOUNT_ID);
  const verified = verifyLicenseEnvelope({
    envelope,
    publicKeyHex: pub,
    deviceId,
    expectedAccountId: resolvedAccountId ?? undefined,
    now: new Date(nowMs),
    lastSeenMonotonicMs: hwm,
    lastVerifiedAtMs: nowMs,
  });
  if (!verified.snapshot.valid) {
    return {
      ok: false,
      error: verified.warningMessage || "لایسنس برای این دستگاه معتبر نیست",
    };
  }
  await storeSignedLicenseEnvelope(envelope, { verifiedAtMs: nowMs });
  return { ok: true, result: verified };
}

export async function clearLocalLicense(): Promise<void> {
  await Promise.all([
    secureStorage.removeItem(KEY_LICENSE_TOKEN),
    secureStorage.removeItem(KEY_LAST_VERIFIED_AT),
  ]);
  initLocalLicenseProvider();
}

export async function syncWithControlPlane(
  controlPlaneUrl: string,
  publicKeyOverride?: string,
  options?: { accessToken?: string | null; expectedAccountId?: string | null },
): Promise<{ ok: true; result: VerifiedLicenseResult } | { ok: false; error: string }> {
  const baseUrl = controlPlaneUrl.trim().replace(/\/+$/, "");
  if (
    !baseUrl.startsWith("https://") &&
    !baseUrl.startsWith("http://127.0.0.1") &&
    !baseUrl.startsWith("http://localhost")
  ) {
    return {
      ok: false,
      error: "آدرس سرور کنترل باید از HTTPS استفاده کند",
    };
  }
  const deviceId = await getLocalDeviceId();
  const pub = publicKeyOverride?.trim() || getConfiguredPublicKeyHex();
  if (!pub) {
    return {
      ok: false,
      error: "کلید عمومی تأیید لایسنس در این بیلد پیکربندی نشده است",
    };
  }

  try {
    const authHeaders: Record<string, string> = { "content-type": "application/json" };
    if (options?.accessToken) {
      authHeaders.authorization = `Bearer ${options.accessToken}`;
    }

    const [licRes, cfgRes] = await Promise.all([
      fetch(`${baseUrl}/v1/license/activate`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ deviceId, platform: "android" }),
      }),
      fetch(`${baseUrl}/v1/config`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ deviceId, platform: "android" }),
      }),
    ]);

    if (!licRes.ok || !cfgRes.ok) {
      return { ok: false, error: "پاسخ معتبری از سرور کنترل دریافت نشد" };
    }

    const licJson = (await licRes.json()) as SignedEnvelope<SignedLicensePayload>;
    const cfgJson = (await cfgRes.json()) as SignedEnvelope<SignedConfigPayload>;
    const nowMs = Date.now();
    const hwm = await updateAndReadMonotonicClock(nowMs);

    const verifiedCfg = verifyConfigEnvelope({
      envelope: cfgJson,
      publicKeyHex: pub,
      now: new Date(nowMs),
      lastSeenMonotonicMs: hwm,
    });
    if (verifiedCfg.valid) {
      await storeSignedConfigEnvelope(cfgJson);
    }

    const verifiedLic = verifyLicenseEnvelope({
      envelope: licJson,
      publicKeyHex: pub,
      deviceId,
      expectedAccountId: options?.expectedAccountId ?? undefined,
      now: new Date(nowMs),
      lastSeenMonotonicMs: hwm,
      lastVerifiedAtMs: nowMs,
    });
    if (!verifiedLic.snapshot.valid && verifiedLic.snapshot.reason === "invalid_signature") {
      return { ok: false, error: "امضای لایسنس سرور معتبر نیست" };
    }
    await storeSignedLicenseEnvelope(licJson, {
      verifiedAtMs: nowMs,
      accountId: options?.expectedAccountId ?? undefined,
    });
    await setConfiguredControlPlaneUrl(baseUrl);
    return { ok: true, result: verifiedLic };
  } catch {
    return {
      ok: false,
      error: "اتصال به سرور کنترل برقرار نشد؛ آخرین وضعیت آفلاین معتبر حفظ شد",
    };
  }
}

export function initLocalLicenseProvider(): void {
  setLocalLicenseProvider(async (): Promise<LocalLicenseSnapshot | null> => {
    const res = await evaluateLocalLicense();
    return res.snapshot;
  });
}
