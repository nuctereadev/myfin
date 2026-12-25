import { emitLocalChange } from "@/lib/local/client-store";
import { getLocalDriver } from "@/lib/local/database-client";
import type { SqlDriver } from "@/lib/local/types";
import type {
  SignedConfigPayload,
  SignedEnvelope,
  SignedLicensePayload,
  VerifiedLicenseResult,
} from "@/lib/licensing/types";
import {
  clearLocalLicense,
  evaluateLocalLicense,
  getConfiguredPublicKeyHex,
  getLocalDeviceId,
  initLocalLicenseProvider,
  loadConfiguredControlPlaneUrl,
  setConfiguredControlPlaneUrl,
  storeSignedConfigEnvelope,
  storeSignedLicenseEnvelope,
  updateAndReadMonotonicClock,
} from "@/lib/licensing/client-store";
import { secureStorage } from "@/lib/licensing/secure-storage";
import { verifyConfigEnvelope, verifyLicenseEnvelope } from "@/lib/licensing/verifier";

const KEY_AUTH_SESSION = "myfin:auth:session:v1";
const KEY_LAST_ACCOUNT = "myfin:auth:last-account:v1";
const KEY_GUEST_MODE = "myfin:auth:guest-mode:v1";
const KEY_BOUND_ACCOUNT_ID = "myfin:auth:account-id:v1";

export type AuthRole = "USER" | "ADMIN" | "SUPER_ADMIN";

export interface LocalAuthSession {
  accountId: string;
  email: string;
  name: string;
  role: AuthRole;
  emailVerified: boolean;
  status: "ACTIVE" | "SUSPENDED";
  accessToken: string;
  accessTokenExpiresAtMs: number;
  refreshToken: string;
  authenticatedAt: string;
}

export interface LocalFinancialSummary {
  transactions: number;
  wallets: number;
  budgets: number;
  goals: number;
  debts: number;
  payments: number;
  investments: number;
  tasks: number;
  totalRecords: number;
}

export interface LastAuthenticatedAccount {
  accountId: string;
  email: string;
}

export interface PendingAccountSwitch {
  previousAccount: LastAuthenticatedAccount | null;
  nextSession: LocalAuthSession;
  licenseEnvelope?: SignedEnvelope<SignedLicensePayload> | null;
  baseUrl: string;
  financialSummary: LocalFinancialSummary;
}

export interface RemoteDeviceSummary {
  deviceId: string;
  label: string | null;
  platform: string;
  lastSeenAt: string;
  revokedAt: string | null;
  deactivatedAt?: string | null;
}

export interface RemoteLicenseSummary {
  licenseId: string;
  plan: string;
  permanent: boolean;
  suspended: boolean;
  revokedAt: string | null;
  issuedAt: string;
  expiresAt: string | null;
}

export interface AccountProfileOverview {
  account: {
    id: string;
    name: string;
    email: string;
    emailVerified: boolean;
    role: AuthRole;
    status: "ACTIVE" | "SUSPENDED";
    createdAt: string;
  };
  subscription: {
    plan: string;
    status: string;
    endsAt: string | null;
    permanent?: boolean;
  } | null;
  devices: RemoteDeviceSummary[];
  licenses: RemoteLicenseSummary[];
}

export type AuthActionResult<T = Record<string, unknown>> =
  | ({ ok: true } & T)
  | {
      ok: false;
      error: string;
      statusCode?: number;
      accountSwitchConflict?: PendingAccountSwitch;
    };

const listeners = new Set<() => void>();
let refreshInFlight: Promise<LocalAuthSession | null> | null = null;

export function subscribeAuthChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyAuthChange(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function validateControlPlaneUrl(raw: string): { ok: true; baseUrl: string } | { ok: false; error: string } {
  const baseUrl = raw.trim().replace(/\/+$/, "");
  if (!baseUrl) {
    return { ok: false, error: "آدرس سرور حساب و لایسنس تنظیم نشده است." };
  }
  const lower = baseUrl.toLowerCase();
  if (
    !lower.startsWith("https://") &&
    !lower.startsWith("http://127.0.0.1") &&
    !lower.startsWith("http://localhost") &&
    !lower.startsWith("http://10.0.2.2")
  ) {
    return {
      ok: false,
      error: "ارتباط حساب کاربری و لایسنس فقط از طریق HTTPS مجاز است.",
    };
  }
  return { ok: true, baseUrl };
}

async function resolveBaseUrl(override?: string): Promise<{ ok: true; baseUrl: string } | { ok: false; error: string }> {
  const candidate = override !== undefined ? override : await loadConfiguredControlPlaneUrl();
  return validateControlPlaneUrl(candidate);
}

export async function readAuthSession(): Promise<LocalAuthSession | null> {
  const raw = await secureStorage.getItem(KEY_AUTH_SESSION);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<LocalAuthSession>;
    if (!parsed?.accountId || !parsed?.email || !parsed?.refreshToken || !parsed?.accessToken) {
      return null;
    }
    return parsed as LocalAuthSession;
  } catch {
    return null;
  }
}

async function writeAuthSession(session: LocalAuthSession | null): Promise<void> {
  if (!session) {
    await Promise.all([
      secureStorage.removeItem(KEY_AUTH_SESSION),
      secureStorage.removeItem(KEY_BOUND_ACCOUNT_ID),
    ]);
    notifyAuthChange();
    return;
  }
  await Promise.all([
    secureStorage.setItem(KEY_AUTH_SESSION, JSON.stringify(session)),
    secureStorage.setItem(KEY_BOUND_ACCOUNT_ID, session.accountId),
    secureStorage.setItem(KEY_GUEST_MODE, "0"),
  ]);
  notifyAuthChange();
}

export async function readLastAuthenticatedAccount(): Promise<LastAuthenticatedAccount | null> {
  const raw = await secureStorage.getItem(KEY_LAST_ACCOUNT);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<LastAuthenticatedAccount>;
    if (parsed?.accountId && parsed?.email) {
      return { accountId: parsed.accountId, email: parsed.email };
    }
    return null;
  } catch {
    return null;
  }
}

async function writeLastAuthenticatedAccount(account: LastAuthenticatedAccount): Promise<void> {
  await secureStorage.setItem(KEY_LAST_ACCOUNT, JSON.stringify(account));
}

export async function isGuestModeDismissed(): Promise<boolean> {
  return (await secureStorage.getItem(KEY_GUEST_MODE)) === "1";
}

export async function setGuestModeDismissed(enabled: boolean): Promise<void> {
  if (enabled) {
    await secureStorage.setItem(KEY_GUEST_MODE, "1");
  } else {
    await secureStorage.removeItem(KEY_GUEST_MODE);
  }
  notifyAuthChange();
}

export async function inspectLocalFinancialSummary(
  driverOverride?: SqlDriver,
): Promise<LocalFinancialSummary> {
  const driver = driverOverride ?? (await getLocalDriver());
  const rows = await driver.query<{
    transactions: number;
    wallets: number;
    budgets: number;
    goals: number;
    debts: number;
    payments: number;
    investments: number;
    tasks: number;
  }>(
    `SELECT
      (SELECT COUNT(*) FROM "transaction" WHERE "deletedAt" IS NULL) AS transactions,
      (SELECT COUNT(*) FROM "wallet" WHERE "deletedAt" IS NULL) AS wallets,
      (SELECT COUNT(*) FROM "budget") AS budgets,
      (SELECT COUNT(*) FROM "goal") AS goals,
      (SELECT COUNT(*) FROM "debt") AS debts,
      (SELECT COUNT(*) FROM "payment") AS payments,
      (SELECT COUNT(*) FROM "investment") AS investments,
      (SELECT COUNT(*) FROM "task") AS tasks`,
  );
  const row = rows[0] ?? {
    transactions: 0,
    wallets: 0,
    budgets: 0,
    goals: 0,
    debts: 0,
    payments: 0,
    investments: 0,
    tasks: 0,
  };
  const summary: LocalFinancialSummary = {
    transactions: Number(row.transactions) || 0,
    wallets: Number(row.wallets) || 0,
    budgets: Number(row.budgets) || 0,
    goals: Number(row.goals) || 0,
    debts: Number(row.debts) || 0,
    payments: Number(row.payments) || 0,
    investments: Number(row.investments) || 0,
    tasks: Number(row.tasks) || 0,
    totalRecords: 0,
  };
  summary.totalRecords =
    summary.transactions +
    summary.wallets +
    summary.budgets +
    summary.goals +
    summary.debts +
    summary.payments +
    summary.investments +
    summary.tasks;
  return summary;
}

function buildSessionFromResponse(data: {
  user: {
    id: string;
    name: string;
    email: string;
    role: AuthRole;
    emailVerified: boolean;
    status: "ACTIVE" | "SUSPENDED";
  };
  accessToken: string;
  refreshToken: string;
  expiresInSeconds?: number;
}): LocalAuthSession {
  const ttlSec = Math.max(60, Number(data.expiresInSeconds ?? 900));
  return {
    accountId: data.user.id,
    email: data.user.email,
    name: data.user.name,
    role: data.user.role,
    emailVerified: Boolean(data.user.emailVerified),
    status: data.user.status ?? "ACTIVE",
    accessToken: data.accessToken,
    accessTokenExpiresAtMs: Date.now() + ttlSec * 1000,
    refreshToken: data.refreshToken,
    authenticatedAt: new Date().toISOString(),
  };
}

async function applyVerifiedLicenseFromResponse(options: {
  licenseEnvelope?: SignedEnvelope<SignedLicensePayload> | null;
  accountId: string;
  publicKeyOverride?: string;
}): Promise<VerifiedLicenseResult | null> {
  if (!options.licenseEnvelope) return null;
  const pub = options.publicKeyOverride?.trim() || getConfiguredPublicKeyHex();
  const deviceId = await getLocalDeviceId();
  const nowMs = Date.now();
  const hwm = await updateAndReadMonotonicClock(nowMs);
  if (!pub) {
    // Store signed envelope securely; verifier will still require public key to grant PRO.
    await storeSignedLicenseEnvelope(options.licenseEnvelope, {
      verifiedAtMs: nowMs,
      accountId: options.accountId,
    });
    return null;
  }
  const verified = verifyLicenseEnvelope({
    envelope: options.licenseEnvelope,
    publicKeyHex: pub,
    deviceId,
    expectedAccountId: options.accountId,
    now: new Date(nowMs),
    lastSeenMonotonicMs: hwm,
    lastVerifiedAtMs: nowMs,
  });
  if (verified.snapshot.reason !== "invalid_signature") {
    await storeSignedLicenseEnvelope(options.licenseEnvelope, {
      verifiedAtMs: nowMs,
      accountId: options.accountId,
    });
  }
  return verified;
}

async function finalizeSignIn(options: {
  nextSession: LocalAuthSession;
  licenseEnvelope?: SignedEnvelope<SignedLicensePayload> | null;
  baseUrl: string;
  driver?: SqlDriver;
  publicKeyOverride?: string;
  allowAccountSwitch?: boolean;
}): Promise<AuthActionResult<{ session: LocalAuthSession; verifiedLicense: VerifiedLicenseResult | null }>> {
  const prev = await readLastAuthenticatedAccount();
  if (!options.allowAccountSwitch && prev && prev.accountId !== options.nextSession.accountId) {
    let summary: LocalFinancialSummary;
    try {
      summary = await inspectLocalFinancialSummary(options.driver);
    } catch {
      summary = {
        transactions: 0,
        wallets: 0,
        budgets: 0,
        goals: 0,
        debts: 0,
        payments: 0,
        investments: 0,
        tasks: 0,
        totalRecords: 0,
      };
    }
    if (summary.totalRecords > 0) {
      return {
        ok: false,
        error:
          "روی این دستگاه داده‌های مالی متعلق به یک نشست قبلی وجود دارد. برای جلوگیری از ادغام ناخواسته، روش ادامه را انتخاب کنید.",
        accountSwitchConflict: {
          previousAccount: prev,
          nextSession: options.nextSession,
          licenseEnvelope: options.licenseEnvelope ?? null,
          baseUrl: options.baseUrl,
          financialSummary: summary,
        },
      };
    }
  }

  await setConfiguredControlPlaneUrl(options.baseUrl);
  await writeAuthSession(options.nextSession);
  await writeLastAuthenticatedAccount({
    accountId: options.nextSession.accountId,
    email: options.nextSession.email,
  });
  const verifiedLicense = await applyVerifiedLicenseFromResponse({
    licenseEnvelope: options.licenseEnvelope,
    accountId: options.nextSession.accountId,
    publicKeyOverride: options.publicKeyOverride,
  });
  emitLocalChange("license");
  return { ok: true, session: options.nextSession, verifiedLicense };
}

export async function confirmPendingAccountSwitch(
  pending: PendingAccountSwitch,
  options?: { publicKeyOverride?: string; driver?: SqlDriver },
): Promise<AuthActionResult<{ session: LocalAuthSession; verifiedLicense: VerifiedLicenseResult | null }>> {
  return finalizeSignIn({
    nextSession: pending.nextSession,
    licenseEnvelope: pending.licenseEnvelope,
    baseUrl: pending.baseUrl,
    driver: options?.driver,
    publicKeyOverride: options?.publicKeyOverride,
    allowAccountSwitch: true,
  });
}

export async function cancelPendingAccountSwitch(pending: PendingAccountSwitch): Promise<void> {
  try {
    await fetch(`${pending.baseUrl}/v1/auth/logout`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${pending.nextSession.accessToken}`,
      },
      body: JSON.stringify({ refreshToken: pending.nextSession.refreshToken }),
    });
  } catch {
    // Ignore network failures during best-effort revocation.
  }
}

export async function registerWithEmail(input: {
  name: string;
  email: string;
  password: string;
  deviceLabel?: string;
  baseUrl?: string;
  publicKeyOverride?: string;
  driver?: SqlDriver;
  allowAccountSwitch?: boolean;
}): Promise<AuthActionResult<{ session: LocalAuthSession; verifiedLicense: VerifiedLicenseResult | null }>> {
  const urlRes = await resolveBaseUrl(input.baseUrl);
  if (!urlRes.ok) return urlRes;

  const deviceId = await getLocalDeviceId();
  try {
    const res = await fetch(`${urlRes.baseUrl}/v1/auth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: input.name.trim(),
        email: input.email.trim(),
        password: input.password,
        deviceId,
        deviceLabel: input.deviceLabel?.trim() || undefined,
        platform: "android",
      }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      error?: string;
      user?: Parameters<typeof buildSessionFromResponse>[0]["user"];
      accessToken?: string;
      refreshToken?: string;
      expiresInSeconds?: number;
      license?: SignedEnvelope<SignedLicensePayload>;
    };
    if (!res.ok || !json.user || !json.accessToken || !json.refreshToken) {
      return {
        ok: false,
        error: json.error || "ثبت‌نام انجام نشد. اطلاعات را بررسی کنید.",
        statusCode: res.status,
      };
    }

    const nextSession = buildSessionFromResponse({
      user: json.user,
      accessToken: json.accessToken,
      refreshToken: json.refreshToken,
      expiresInSeconds: json.expiresInSeconds,
    });
    return finalizeSignIn({
      nextSession,
      licenseEnvelope: json.license ?? null,
      baseUrl: urlRes.baseUrl,
      driver: input.driver,
      publicKeyOverride: input.publicKeyOverride,
      allowAccountSwitch: input.allowAccountSwitch,
    });
  } catch {
    return {
      ok: false,
      error: "ارتباط با سرور حساب کاربری برقرار نشد. داده‌های محلی شما همچنان آفلاین در دسترس‌اند.",
    };
  }
}

export async function loginWithEmail(input: {
  email: string;
  password: string;
  deviceLabel?: string;
  baseUrl?: string;
  publicKeyOverride?: string;
  driver?: SqlDriver;
  allowAccountSwitch?: boolean;
}): Promise<AuthActionResult<{ session: LocalAuthSession; verifiedLicense: VerifiedLicenseResult | null }>> {
  const urlRes = await resolveBaseUrl(input.baseUrl);
  if (!urlRes.ok) return urlRes;

  const deviceId = await getLocalDeviceId();
  try {
    const res = await fetch(`${urlRes.baseUrl}/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: input.email.trim(),
        password: input.password,
        deviceId,
        deviceLabel: input.deviceLabel?.trim() || undefined,
        platform: "android",
      }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      error?: string;
      user?: Parameters<typeof buildSessionFromResponse>[0]["user"];
      accessToken?: string;
      refreshToken?: string;
      expiresInSeconds?: number;
      license?: SignedEnvelope<SignedLicensePayload>;
    };
    if (!res.ok || !json.user || !json.accessToken || !json.refreshToken) {
      return {
        ok: false,
        error: json.error || "ورود ناموفق بود. ایمیل یا رمز عبور را بررسی کنید.",
        statusCode: res.status,
      };
    }

    const nextSession = buildSessionFromResponse({
      user: json.user,
      accessToken: json.accessToken,
      refreshToken: json.refreshToken,
      expiresInSeconds: json.expiresInSeconds,
    });
    return finalizeSignIn({
      nextSession,
      licenseEnvelope: json.license ?? null,
      baseUrl: urlRes.baseUrl,
      driver: input.driver,
      publicKeyOverride: input.publicKeyOverride,
      allowAccountSwitch: input.allowAccountSwitch,
    });
  } catch {
    return {
      ok: false,
      error: "ارتباط با سرور حساب کاربری برقرار نشد. داده‌های محلی شما آفلاین قابل استفاده هستند.",
    };
  }
}

export async function refreshAuthSession(baseUrlOverride?: string): Promise<LocalAuthSession | null> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    const current = await readAuthSession();
    if (!current?.refreshToken) return null;

    const urlRes = await resolveBaseUrl(baseUrlOverride);
    if (!urlRes.ok) return null;

    const deviceId = await getLocalDeviceId();
    try {
      const res = await fetch(`${urlRes.baseUrl}/v1/auth/refresh`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          refreshToken: current.refreshToken,
          deviceId,
        }),
      });
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          // Revoke compromised/expired tokens while keeping all local financial data untouched.
          await writeAuthSession(null);
        }
        return null;
      }
      const json = (await res.json()) as {
        user?: Parameters<typeof buildSessionFromResponse>[0]["user"];
        accessToken: string;
        refreshToken: string;
        expiresInSeconds?: number;
      };
      const updated: LocalAuthSession = json.user
        ? buildSessionFromResponse({
            user: json.user,
            accessToken: json.accessToken,
            refreshToken: json.refreshToken,
            expiresInSeconds: json.expiresInSeconds,
          })
        : {
            ...current,
            accessToken: json.accessToken,
            accessTokenExpiresAtMs:
              Date.now() + Math.max(60, Number(json.expiresInSeconds ?? 900)) * 1000,
            refreshToken: json.refreshToken,
          };
      await writeAuthSession(updated);
      return updated;
    } catch {
      return null;
    }
  })().finally(() => {
    refreshInFlight = null;
  });

  return refreshInFlight;
}

async function authorizedJsonFetch<T>(
  path: string,
  options: { method?: "GET" | "POST"; body?: Record<string, unknown>; baseUrl?: string },
): Promise<{ ok: true; status: number; data: T } | { ok: false; status: number; error: string }> {
  const urlRes = await resolveBaseUrl(options.baseUrl);
  if (!urlRes.ok) {
    return { ok: false, status: 0, error: urlRes.error };
  }
  let session = await readAuthSession();
  if (!session) {
    return { ok: false, status: 401, error: "ابتدا وارد حساب کاربری شوید." };
  }

  if (Date.now() + 30_000 >= session.accessTokenExpiresAtMs) {
    const refreshed = await refreshAuthSession(urlRes.baseUrl);
    if (refreshed) session = refreshed;
  }

  const doRequest = (accessToken: string) =>
    fetch(`${urlRes.baseUrl}${path}`, {
      method: options.method ?? "GET",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${accessToken}`,
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });

  try {
    let res = await doRequest(session.accessToken);
    if (res.status === 401) {
      const refreshed = await refreshAuthSession(urlRes.baseUrl);
      if (refreshed) {
        res = await doRequest(refreshed.accessToken);
      }
    }
    const json = (await res.json().catch(() => ({}))) as { error?: string } & T;
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: json.error || "خطا در ارتباط با سرور حساب کاربری.",
      };
    }
    return { ok: true, status: res.status, data: json };
  } catch {
    return {
      ok: false,
      status: 0,
      error: "سرور در دسترس نیست. حالت آفلاین فعال باقی می‌ماند.",
    };
  }
}

export async function logoutAccount(options?: { baseUrl?: string }): Promise<{
  ok: true;
  serverNotified: boolean;
}> {
  const session = await readAuthSession();
  let serverNotified = false;
  if (session) {
    const urlRes = await resolveBaseUrl(options?.baseUrl);
    if (urlRes.ok) {
      try {
        const res = await fetch(`${urlRes.baseUrl}/v1/auth/logout`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${session.accessToken}`,
          },
          body: JSON.stringify({ refreshToken: session.refreshToken }),
        });
        serverNotified = res.ok;
      } catch {
        // Offline logout must ALWAYS succeed without erroring or blocking.
      }
    }
  }

  // Clear account-bound license when bound to a signed-in cloud account (preserve standalone "local" override).
  const boundAccountId = await secureStorage.getItem(KEY_BOUND_ACCOUNT_ID);
  const rawLic = await secureStorage.getItem("myfin:license:envelope:v1");
  let licAccountId = boundAccountId ?? session?.accountId ?? null;
  if (!licAccountId && rawLic) {
    try {
      const parsed = JSON.parse(rawLic) as { payload?: { accountId?: string } };
      licAccountId = parsed?.payload?.accountId ?? null;
    } catch {
      licAccountId = null;
    }
  }
  if (licAccountId && licAccountId !== "local") {
    await clearLocalLicense();
  }

  await writeAuthSession(null);
  await setGuestModeDismissed(true);
  initLocalLicenseProvider();
  emitLocalChange("license");
  return { ok: true, serverNotified };
}

export async function requestPasswordRecovery(input: {
  email: string;
  baseUrl?: string;
}): Promise<AuthActionResult<{ message: string; debugToken?: string }>> {
  const urlRes = await resolveBaseUrl(input.baseUrl);
  if (!urlRes.ok) return urlRes;
  try {
    const res = await fetch(`${urlRes.baseUrl}/v1/auth/forgot-password`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: input.email.trim() }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      error?: string;
      message?: string;
      debugToken?: string;
    };
    if (!res.ok) {
      return {
        ok: false,
        error: json.error || "ارسال درخواست بازیابی رمز عبور انجام نشد.",
        statusCode: res.status,
      };
    }
    return {
      ok: true,
      message:
        json.message ||
        "در صورت وجود حساب با این ایمیل، دستورالعمل بازیابی رمز ارسال می‌شود.",
      debugToken: json.debugToken,
    };
  } catch {
    return { ok: false, error: "خطا در اتصال به سرور بازیابی رمز." };
  }
}

export async function confirmPasswordReset(input: {
  email: string;
  token: string;
  newPassword: string;
  baseUrl?: string;
}): Promise<AuthActionResult<{ message: string }>> {
  const urlRes = await resolveBaseUrl(input.baseUrl);
  if (!urlRes.ok) return urlRes;
  try {
    const res = await fetch(`${urlRes.baseUrl}/v1/auth/reset-password`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: input.email.trim(),
        code: input.token.trim(),
        newPassword: input.newPassword,
      }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      error?: string;
      message?: string;
    };
    if (!res.ok) {
      return {
        ok: false,
        error: json.error || "بازنشانی رمز عبور ناموفق بود.",
        statusCode: res.status,
      };
    }
    return {
      ok: true,
      message: json.message || "رمز عبور با موفقیت تغییر یافت. اکنون می‌توانید وارد شوید.",
    };
  } catch {
    return { ok: false, error: "خطا در اتصال به سرور." };
  }
}

export async function requestEmailVerificationCode(
  baseUrl?: string,
): Promise<AuthActionResult<{ message: string; debugCode?: string }>> {
  const res = await authorizedJsonFetch<{ message?: string; debugCode?: string }>(
    "/v1/auth/verify-email/request",
    { method: "POST", body: {}, baseUrl },
  );
  if (!res.ok) return { ok: false, error: res.error, statusCode: res.status };
  return {
    ok: true,
    message: res.data.message || "کد تأیید ایمیل ارسال شد.",
    debugCode: res.data.debugCode,
  };
}

export async function confirmEmailVerificationCode(input: {
  code: string;
  baseUrl?: string;
}): Promise<AuthActionResult<{ emailVerified: boolean }>> {
  const session = await readAuthSession();
  if (!session) {
    return { ok: false, error: "ابتدا وارد حساب کاربری شوید." };
  }
  const res = await authorizedJsonFetch<{ ok?: boolean; emailVerified?: boolean }>(
    "/v1/auth/verify-email/confirm",
    {
      method: "POST",
      body: { code: input.code.trim() },
      baseUrl: input.baseUrl,
    },
  );
  if (!res.ok || !res.data.emailVerified) {
    return {
      ok: false,
      error: res.ok ? "کد تأیید نامعتبر یا منقضی شده است." : res.error,
      statusCode: res.status,
    };
  }
  const latest = (await readAuthSession()) ?? session;
  await writeAuthSession({ ...latest, emailVerified: true });
  return { ok: true, emailVerified: true };
}

export async function fetchRemoteAccountProfile(
  baseUrl?: string,
): Promise<AuthActionResult<{ profile: AccountProfileOverview }>> {
  const res = await authorizedJsonFetch<AccountProfileOverview>("/v1/account/me", {
    method: "GET",
    baseUrl,
  });
  if (!res.ok) {
    return { ok: false, error: res.error, statusCode: res.status };
  }
  const current = await readAuthSession();
  if (current && res.data.account) {
    await writeAuthSession({
      ...current,
      name: res.data.account.name,
      email: res.data.account.email,
      emailVerified: res.data.account.emailVerified,
      role: res.data.account.role,
      status: res.data.account.status,
    });
  }
  return { ok: true, profile: res.data };
}

export async function refreshLicenseAndConfig(options?: {
  baseUrl?: string;
  publicKeyOverride?: string;
  deviceLabel?: string;
}): Promise<AuthActionResult<{ verifiedLicense: VerifiedLicenseResult }>> {
  const urlRes = await resolveBaseUrl(options?.baseUrl);
  if (!urlRes.ok) return urlRes;

  const session = await readAuthSession();
  const deviceId = await getLocalDeviceId();
  const pub = options?.publicKeyOverride?.trim() || getConfiguredPublicKeyHex();
  if (!pub) {
    return {
      ok: false,
      error: "کلید عمومی Ed25519 در این نسخه تنظیم نشده است.",
    };
  }

  let licenseEnvelope: SignedEnvelope<SignedLicensePayload>;
  if (session) {
    const licRes = await authorizedJsonFetch<SignedEnvelope<SignedLicensePayload>>(
      "/v1/license/refresh",
      {
        method: "POST",
        baseUrl: urlRes.baseUrl,
        body: {
          deviceId,
          label: options?.deviceLabel,
          platform: "android",
        },
      },
    );
    if (!licRes.ok) {
      return { ok: false, error: licRes.error, statusCode: licRes.status };
    }
    licenseEnvelope = licRes.data;
  } else {
    try {
      const res = await fetch(`${urlRes.baseUrl}/v1/license/activate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ deviceId, platform: "android" }),
      });
      if (!res.ok) {
        return {
          ok: false,
          error: "پاسخ معتبری از سرور لایسنس دریافت نشد.",
          statusCode: res.status,
        };
      }
      licenseEnvelope = (await res.json()) as SignedEnvelope<SignedLicensePayload>;
    } catch {
      return {
        ok: false,
        error: "اتصال به سرور برقرار نشد؛ آخرین لایسنس معتبر آفلاین حفظ شده است.",
      };
    }
  }

  try {
    const cfgRes = await fetch(`${urlRes.baseUrl}/v1/config`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceId, platform: "android" }),
    });
    if (cfgRes.ok) {
      const cfgEnvelope = (await cfgRes.json()) as SignedEnvelope<SignedConfigPayload>;
      const hwm = await updateAndReadMonotonicClock();
      const verifiedCfg = verifyConfigEnvelope({
        envelope: cfgEnvelope,
        publicKeyHex: pub,
        now: new Date(),
        lastSeenMonotonicMs: hwm,
      });
      if (verifiedCfg.valid) {
        await storeSignedConfigEnvelope(cfgEnvelope);
      }
    }
  } catch {
    // Cached config remains usable offline cleanly.
  }

  const nowMs = Date.now();
  const hwm = await updateAndReadMonotonicClock(nowMs);
  const verified = verifyLicenseEnvelope({
    envelope: licenseEnvelope,
    publicKeyHex: pub,
    deviceId,
    expectedAccountId: session?.accountId ?? undefined,
    now: new Date(nowMs),
    lastSeenMonotonicMs: hwm,
    lastVerifiedAtMs: nowMs,
  });

  if (verified.snapshot.reason === "invalid_signature") {
    return { ok: false, error: "امضای لایسنس دریافتی از سرور معتبر نیست." };
  }

  await storeSignedLicenseEnvelope(licenseEnvelope, {
    verifiedAtMs: nowMs,
    accountId: session?.accountId,
  });
  await setConfiguredControlPlaneUrl(urlRes.baseUrl);
  emitLocalChange("license");
  return { ok: true, verifiedLicense: verified };
}

export async function deactivateCurrentDeviceLicense(
  baseUrl?: string,
): Promise<AuthActionResult<{ message: string }>> {
  const deviceId = await getLocalDeviceId();
  const res = await authorizedJsonFetch<{ deactivated?: boolean }>("/v1/license/deactivate", {
    method: "POST",
    baseUrl,
    body: { deviceId },
  });
  if (!res.ok) {
    return { ok: false, error: res.error, statusCode: res.status };
  }
  await clearLocalLicense();
  emitLocalChange("license");
  return {
    ok: true,
    message: "لایسنس این دستگاه غیرفعال شد. داده‌های مالی محلی دست‌نخورده باقی مانده‌اند.",
  };
}
