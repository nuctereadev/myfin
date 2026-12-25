import { setLocalLicenseProvider } from "@/lib/local/client-store";
import type { LocalLicenseSnapshot } from "@/lib/local/entitlements";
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
const KEY_CONTROL_URL = "myfin:control-plane:url:v1";

function safeGet(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore private mode / storage quota errors.
  }
}

function safeRemove(key: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore.
  }
}

export function getConfiguredPublicKeyHex(): string {
  return (process.env.NEXT_PUBLIC_MYFIN_LICENSE_PUBLIC_KEY ?? "").trim();
}

export function getConfiguredControlPlaneUrl(): string {
  const fromStorage = safeGet(KEY_CONTROL_URL)?.trim();
  if (fromStorage) return fromStorage;
  return (process.env.NEXT_PUBLIC_MYFIN_CONTROL_URL ?? "").trim();
}

export function setConfiguredControlPlaneUrl(url: string): void {
  const trimmed = url.trim().replace(/\/+$/, "");
  if (!trimmed) {
    safeRemove(KEY_CONTROL_URL);
    return;
  }
  safeSet(KEY_CONTROL_URL, trimmed);
}

export function updateAndReadMonotonicClock(nowMs = Date.now()): number {
  const prevRaw = safeGet(KEY_MONOTONIC_HWM);
  const prev = prevRaw ? Number(prevRaw) : 0;
  const hwm = Number.isFinite(prev) && prev > 0 ? prev : nowMs;
  if (nowMs > hwm) {
    safeSet(KEY_MONOTONIC_HWM, String(nowMs));
  } else if (!prevRaw) {
    safeSet(KEY_MONOTONIC_HWM, String(nowMs));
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
          safeSet(KEY_DEVICE_ID, res.deviceId);
          return res.deviceId;
        }
      } catch {
        // Fall through to cached/fallback ID.
      }
    }
  }

  const cached = safeGet(KEY_DEVICE_ID);
  if (cached) return cached;
  const generated =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? `MYFIN-DEV-${crypto.randomUUID().toUpperCase()}`
      : `MYFIN-DEV-${Math.random().toString(36).slice(2, 12).toUpperCase()}`;
  safeSet(KEY_DEVICE_ID, generated);
  return generated;
}

function readStoredLicenseEnvelope(): SignedEnvelope<SignedLicensePayload> | null {
  const raw = safeGet(KEY_LICENSE_TOKEN);
  if (!raw) return null;
  return parseLicenseTokenInput(raw);
}

function readStoredConfigEnvelope(): SignedEnvelope<SignedConfigPayload> | null {
  const raw = safeGet(KEY_CONFIG_ENVELOPE);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as SignedEnvelope<SignedConfigPayload>;
    return parsed?.payload && typeof parsed.sig === "string" ? parsed : null;
  } catch {
    return null;
  }
}

export async function evaluateLocalLicense(
  publicKeyOverride?: string,
): Promise<VerifiedLicenseResult> {
  const deviceId = await getLocalDeviceId();
  const pub = publicKeyOverride?.trim() || getConfiguredPublicKeyHex();
  const hwm = updateAndReadMonotonicClock();
  const envelope = readStoredLicenseEnvelope();
  return verifyLicenseEnvelope({
    envelope,
    publicKeyHex: pub,
    deviceId,
    now: new Date(),
    lastSeenMonotonicMs: hwm,
  });
}

export function evaluateLocalCachedConfig(
  publicKeyOverride?: string,
): VerifiedConfigResult {
  const pub = publicKeyOverride?.trim() || getConfiguredPublicKeyHex();
  const hwm = updateAndReadMonotonicClock();
  const envelope = readStoredConfigEnvelope();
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
  const hwm = updateAndReadMonotonicClock();
  const verified = verifyLicenseEnvelope({
    envelope,
    publicKeyHex: pub,
    deviceId,
    now: new Date(),
    lastSeenMonotonicMs: hwm,
  });
  if (!verified.snapshot.valid) {
    return {
      ok: false,
      error: verified.warningMessage || "لایسنس برای این دستگاه معتبر نیست",
    };
  }
  safeSet(KEY_LICENSE_TOKEN, JSON.stringify(envelope));
  initLocalLicenseProvider();
  return { ok: true, result: verified };
}

export function clearLocalLicense(): void {
  safeRemove(KEY_LICENSE_TOKEN);
  initLocalLicenseProvider();
}

export async function syncWithControlPlane(
  controlPlaneUrl: string,
  publicKeyOverride?: string,
): Promise<{ ok: true; result: VerifiedLicenseResult } | { ok: false; error: string }> {
  const baseUrl = controlPlaneUrl.trim().replace(/\/+$/, "");
  if (!baseUrl.startsWith("https://") && !baseUrl.startsWith("http://127.0.0.1") && !baseUrl.startsWith("http://localhost")) {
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
    const [licRes, cfgRes] = await Promise.all([
      fetch(`${baseUrl}/v1/license/activate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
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
    const hwm = updateAndReadMonotonicClock();

    const verifiedCfg = verifyConfigEnvelope({
      envelope: cfgJson,
      publicKeyHex: pub,
      now: new Date(),
      lastSeenMonotonicMs: hwm,
    });
    if (verifiedCfg.valid) {
      safeSet(KEY_CONFIG_ENVELOPE, JSON.stringify(cfgJson));
    }

    const verifiedLic = verifyLicenseEnvelope({
      envelope: licJson,
      publicKeyHex: pub,
      deviceId,
      now: new Date(),
      lastSeenMonotonicMs: hwm,
    });
    if (!verifiedLic.snapshot.valid && verifiedLic.snapshot.reason === "invalid_signature") {
      return { ok: false, error: "امضای لایسنس سرور معتبر نیست" };
    }
    safeSet(KEY_LICENSE_TOKEN, JSON.stringify(licJson));
    setConfiguredControlPlaneUrl(baseUrl);
    initLocalLicenseProvider();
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
