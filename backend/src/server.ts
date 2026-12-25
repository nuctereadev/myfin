import type { IncomingMessage, ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { renderAdminHtml } from "./admin-html.ts";
import {
  defaultEmailDispatcher,
  generateOtpCode,
  generateRefreshToken,
  hashOpaqueSecret,
  hashPassword,
  issueAccessToken,
  SlidingRateLimiter,
  verifyAccessToken,
  verifyPassword,
  type EmailDispatcher,
} from "./auth-crypto.ts";
import {
  createAdminSessionCookie,
  Ed25519Signer,
  safeTokenCompare,
  verifyAdminSessionCookie,
} from "./crypto.ts";
import type { ControlPlaneRepo } from "./repo.ts";
import type {
  LicenseRecord,
  SignedConfigPayload,
  SignedLicensePayload,
  UserRecord,
} from "./types.ts";

const FINANCIAL_FORBIDDEN_KEYS = new Set([
  "transactions",
  "transaction",
  "wallets",
  "wallet",
  "balance",
  "balances",
  "amount",
  "amounts",
  "budgets",
  "budget",
  "goals",
  "goal",
  "debts",
  "debt",
  "investments",
  "investment",
  "payments",
  "payment",
  "income",
  "expense",
]);

const ADMIN_COOKIE = "myfin_ctrl_admin";
const MAX_ACTIVE_DEVICES_PER_USER = 5;

const registerSchema = z.object({
  name: z.string().trim().min(2).max(60),
  email: z.string().trim().email().max(160),
  password: z.string().min(8).max(128),
  deviceId: z.string().trim().min(4).max(128).optional(),
  label: z.string().trim().max(80).optional(),
  appVersion: z.string().trim().max(32).optional(),
  platform: z.string().trim().max(32).optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(1).max(128),
  deviceId: z.string().trim().min(4).max(128).optional(),
  label: z.string().trim().max(80).optional(),
  appVersion: z.string().trim().max(32).optional(),
  platform: z.string().trim().max(32).optional(),
});

const refreshSchema = z.object({
  refreshToken: z.string().trim().min(10).max(512),
  deviceId: z.string().trim().min(4).max(128).optional(),
});

const forgotSchema = z.object({
  email: z.string().trim().email().max(160),
});

const resetPasswordSchema = z.object({
  email: z.string().trim().email().max(160),
  code: z.string().trim().min(4).max(64),
  newPassword: z.string().min(8).max(128),
});

const confirmVerifySchema = z.object({
  code: z.string().trim().min(4).max(64),
});

const configRequestSchema = z.object({
  deviceId: z.string().min(4).max(128).optional(),
  appVersion: z.string().min(1).max(32).optional(),
  platform: z.string().min(1).max(32).optional(),
});

const deviceRegisterSchema = z.object({
  deviceId: z.string().trim().min(4).max(128),
  label: z.string().trim().max(80).optional(),
  appVersion: z.string().trim().min(1).max(32).optional(),
  platform: z.string().trim().min(1).max(32).optional(),
});

const activateSchema = z.object({
  deviceId: z.string().trim().min(4).max(128),
  appVersion: z.string().trim().min(1).max(32).optional(),
  platform: z.string().trim().min(1).max(32).optional(),
});

const issueLicenseSchema = z.object({
  deviceId: z.string().trim().min(4).max(128),
  userId: z.string().trim().min(1).max(128).optional(),
  label: z.string().trim().max(80).optional(),
  plan: z.enum(["FREE", "PRO"]),
  isPermanent: z.boolean().default(false),
  days: z.number().int().min(1).max(3650).default(365),
  maxOfflineDays: z.number().int().min(1).max(3650).default(30),
  note: z.string().trim().max(240).optional(),
});

const userSubscriptionSchema = z.object({
  userId: z.string().trim().min(1).max(128),
  action: z.enum(["GRANT_PRO", "PERMANENT_PRO", "RENEW", "REVOKE"]),
  days: z.number().int().min(1).max(3650).default(365),
  note: z.string().trim().max(240).optional(),
});

const userStatusSchema = z.object({
  userId: z.string().trim().min(1).max(128),
  status: z.enum(["ACTIVE", "SUSPENDED"]),
  reason: z.string().trim().max(240).optional(),
});

const suspendSchema = z.object({
  deviceId: z.string().trim().min(4).max(128),
  suspended: z.boolean(),
  reason: z.string().trim().max(240).optional(),
});

const updateConfigSchema = z.object({
  minSupportedVersion: z.string().trim().min(1).max(32),
  latestVersion: z.string().trim().min(1).max(32),
  maintenanceMode: z.boolean(),
  adsEnabled: z.boolean(),
  adsPlacements: z.object({
    dashboardBanner: z.boolean(),
    reportsInterstitial: z.boolean(),
    settingsBanner: z.boolean(),
  }),
  featureFlags: z.record(z.string(), z.boolean()),
  limits: z.record(z.string(), z.number().int().min(1).max(10_000)),
});

export interface ControlPlaneRateLimitConfig {
  authMaxPerMinute?: number;
  recoveryMaxPerMinute?: number;
  licenseMaxPerMinute?: number;
}

export interface ControlPlaneServerOptions {
  repo: ControlPlaneRepo;
  signer: Ed25519Signer;
  adminSecret: string;
  adminAccessToken: string;
  emailDispatcher?: EmailDispatcher;
  rateLimits?: ControlPlaneRateLimitConfig;
  accessTokenTtlSeconds?: number;
  now?: () => Date;
}

function containsForbiddenFinancialField(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = containsForbiddenFinancialField(item);
      if (hit) return hit;
    }
    return null;
  }
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (FINANCIAL_FORBIDDEN_KEYS.has(key.toLowerCase())) {
      return key;
    }
    const hit = containsForbiddenFinancialField(nested);
    if (hit) return hit;
  }
  return null;
}

function parseCookies(req: IncomingMessage): Record<string, string> {
  const header = req.headers.cookie ?? "";
  const out: Record<string, string> = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = val;
  }
  return out;
}

function clientIp(req: IncomingMessage): string {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.trim()) {
    return fwd.split(",")[0]!.trim();
  }
  return req.socket?.remoteAddress ?? "unknown";
}

function corsHeaders(req: IncomingMessage): Record<string, string> {
  const origin = req.headers.origin;
  if (!origin) return {};
  if (
    origin === "https://localhost" ||
    origin === "http://localhost" ||
    origin === "capacitor://localhost" ||
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)
  ) {
    return {
      "access-control-allow-origin": origin,
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": "content-type, authorization",
      "access-control-allow-methods": "GET, POST, OPTIONS",
      vary: "Origin",
    };
  }
  return {};
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 65_536) {
      throw new Error("PAYLOAD_TOO_LARGE");
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {};
  return JSON.parse(text);
}

function sendJson(
  req: IncomingMessage,
  res: ServerResponse,
  status: number,
  body: unknown,
): void {
  res.writeHead(status, {
    ...corsHeaders(req),
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(JSON.stringify(body));
}

function sendHtml(res: ServerResponse, status: number, html: string): void {
  res.writeHead(status, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
  });
  res.end(html);
}

function publicUserDto(user: UserRecord) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    emailVerified: user.emailVerified,
    role: user.role,
    status: user.status,
    createdAt: user.createdAt,
  };
}

export function createControlPlaneHandler(options: ControlPlaneServerOptions) {
  const { repo, signer, adminSecret, adminAccessToken } = options;
  const emailDispatcher = options.emailDispatcher ?? defaultEmailDispatcher;
  const now = options.now ?? (() => new Date());
  const rateLimiter = new SlidingRateLimiter();
  const authLimit = options.rateLimits?.authMaxPerMinute ?? 15;
  const recoveryLimit = options.rateLimits?.recoveryMaxPerMinute ?? 10;
  const licenseLimit = options.rateLimits?.licenseMaxPerMinute ?? 30;
  const accessTokenTtl = options.accessTokenTtlSeconds ?? 900;

  async function resolveAdminActor(
    req: IncomingMessage,
  ): Promise<{ actor: string; actorId: string | null } | null> {
    const auth = req.headers.authorization;
    if (auth && auth.startsWith("Bearer ")) {
      const token = auth.slice(7).trim();
      if (safeTokenCompare(token, adminAccessToken)) {
        return { actor: "admin-token", actorId: null };
      }
      const claims = verifyAccessToken(token, adminSecret, now().getTime());
      if (claims && (claims.role === "ADMIN" || claims.role === "SUPER_ADMIN")) {
        const user = await repo.findUserById(claims.sub);
        if (
          user &&
          user.status === "ACTIVE" &&
          (user.role === "ADMIN" || user.role === "SUPER_ADMIN")
        ) {
          return { actor: user.email, actorId: user.id };
        }
      }
      return null;
    }
    const cookies = parseCookies(req);
    const session = verifyAdminSessionCookie(cookies[ADMIN_COOKIE], adminSecret);
    if (!session) return null;
    return {
      actor: session.actorId === "admin" ? "admin-panel" : session.actorId,
      actorId: session.actorId === "admin" ? null : session.actorId,
    };
  }

  async function resolveAuthenticatedUser(
    req: IncomingMessage,
  ): Promise<{ user: UserRecord; deviceId: string | null } | null> {
    const auth = req.headers.authorization;
    if (!auth || !auth.startsWith("Bearer ")) return null;
    const token = auth.slice(7).trim();
    const claims = verifyAccessToken(token, adminSecret, now().getTime());
    if (!claims) return null;
    const user = await repo.findUserById(claims.sub);
    if (!user || user.status !== "ACTIVE") return null;
    return { user, deviceId: claims.deviceId };
  }

  async function buildLicenseEnvelope(deviceId: string, accountUserId?: string | null) {
    const current = now();
    const currentIso = current.toISOString();
    const [device, activeLicense, config] = await Promise.all([
      repo.getDevice(deviceId),
      repo.getActiveLicenseForDevice(deviceId),
      repo.getConfig(),
    ]);
    const effectiveUserId = accountUserId ?? device?.userId ?? activeLicense?.userId ?? null;
    const [user, subscription] = effectiveUserId
      ? await Promise.all([
          repo.findUserById(effectiveUserId),
          repo.getActiveSubscriptionForUser(effectiveUserId, currentIso),
        ])
      : [null, null];

    const accountSuspended = Boolean(user && user.status === "SUSPENDED");
    const deviceSuspended = Boolean(device?.suspended);
    const deviceDeactivated = Boolean(device?.deactivatedAt);

    const licenseExpired =
      activeLicense &&
      !activeLicense.isPermanent &&
      activeLicense.expiresAt !== null &&
      Date.parse(activeLicense.expiresAt) <= current.getTime();
    const licenseRevoked = Boolean(
      activeLicense && (activeLicense.status === "REVOKED" || activeLicense.revokedAt),
    );

    const subIsPro = Boolean(subscription && subscription.plan === "PRO");
    const licIsPro = Boolean(
      activeLicense &&
        activeLicense.status === "ACTIVE" &&
        activeLicense.plan === "PRO" &&
        !licenseExpired &&
        !licenseRevoked,
    );
    const ownerPermanent = Boolean(device?.isOwnerPermanent);

    const effectivePro =
      !accountSuspended &&
      !deviceSuspended &&
      !deviceDeactivated &&
      (ownerPermanent || subIsPro || licIsPro);

    const permanent =
      effectivePro &&
      (ownerPermanent ||
        Boolean(subIsPro && subscription?.endsAt === null) ||
        Boolean(licIsPro && activeLicense?.isPermanent));

    let expiresAt: string | null = null;
    if (effectivePro && !permanent) {
      const candidates = [
        subIsPro ? subscription?.endsAt ?? null : null,
        licIsPro ? activeLicense?.expiresAt ?? null : null,
      ].filter((v): v is string => Boolean(v));
      candidates.sort((a, b) => Date.parse(b) - Date.parse(a));
      expiresAt = candidates[0] ?? null;
    }

    const licenseRecord: LicenseRecord | null =
      activeLicense ??
      (effectiveUserId && device
        ? await repo.issueLicense({
            userId: effectiveUserId,
            deviceId,
            plan: effectivePro ? "PRO" : "FREE",
            isPermanent: permanent,
            expiresAt,
            maxOfflineDays: permanent ? 3650 : 30,
            features: config.featureFlags,
            limits: config.limits,
          })
        : null);

    const payload: SignedLicensePayload = {
      v: 2,
      kind: "myfin.license",
      licenseId: licenseRecord?.id ?? randomUUID(),
      accountId: effectiveUserId ?? "local",
      jti: licenseRecord?.tokenJti || randomUUID(),
      deviceId,
      plan: effectivePro ? "PRO" : "FREE",
      permanent,
      suspended: accountSuspended || deviceSuspended,
      ...(licenseRevoked || deviceDeactivated ? { revoked: true } : {}),
      issuedAt: currentIso,
      expiresAt,
      maxOfflineDays: permanent
        ? 3650
        : licenseRecord?.maxOfflineDays ?? 30,
      features: config.featureFlags,
      limits: config.limits,
      ...(licenseRecord?.note ? { note: licenseRecord.note } : {}),
    };
    return signer.signPayload(payload);
  }

  async function buildConfigEnvelope() {
    const current = now();
    const cfg = await repo.getConfig();
    const payload: SignedConfigPayload = {
      v: 1,
      kind: "myfin.config",
      version: cfg.version,
      issuedAt: current.toISOString(),
      expiresAt: new Date(current.getTime() + 7 * 86_400_000).toISOString(),
      minSupportedVersion: cfg.minSupportedVersion,
      latestVersion: cfg.latestVersion,
      maintenanceMode: cfg.maintenanceMode,
      ads: {
        enabled: cfg.adsEnabled,
        placements: cfg.adsPlacements,
      },
      featureFlags: cfg.featureFlags,
      limits: cfg.limits,
    };
    return signer.signPayload(payload);
  }

  async function issueSessionTokens(user: UserRecord, deviceId: string | null) {
    const current = now();
    const access = issueAccessToken(
      {
        userId: user.id,
        email: user.email,
        role: user.role,
        deviceId,
        ttlSeconds: accessTokenTtl,
      },
      adminSecret,
      current.getTime(),
    );
    const refresh = generateRefreshToken();
    const familyId = randomUUID();
    const refreshExpiresAt = new Date(
      current.getTime() + 30 * 86_400_000,
    ).toISOString();
    await repo.createRefreshToken({
      userId: user.id,
      deviceId: deviceId ?? "",
      familyId,
      tokenHash: refresh.hash,
      expiresAt: refreshExpiresAt,
    });
    return {
      accessToken: access.token,
      accessTokenExpiresAt: access.expiresAt,
      refreshToken: refresh.raw,
      refreshTokenExpiresAt: refreshExpiresAt,
    };
  }

  return async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://localhost");
    const pathname = url.pathname;
    const method = (req.method ?? "GET").toUpperCase();
    const ip = clientIp(req);

    if (method === "OPTIONS") {
      res.writeHead(204, { ...corsHeaders(req), "cache-control": "no-store" });
      res.end();
      return;
    }

    if (method === "GET" && pathname === "/health") {
      return sendJson(req, res, 200, {
        ok: true,
        service: "myfin-control-plane",
        publicKeyHex: signer.publicKeyHex,
      });
    }

    if (method === "GET" && pathname === "/admin") {
      const adminActor = await resolveAdminActor(req);
      return sendHtml(
        res,
        200,
        renderAdminHtml(Boolean(adminActor), signer.publicKeyHex),
      );
    }

    if (method === "POST" && pathname === "/api/admin/login") {
      if (!rateLimiter.check(`admin-login:${ip}`, authLimit, 60_000, now().getTime())) {
        return sendJson(req, res, 429, { error: "تعداد تلاش‌های ورود بیش از حد مجاز است" });
      }
      try {
        const raw = (await readJsonBody(req)) as {
          token?: unknown;
          email?: unknown;
          password?: unknown;
        };
        let cookieValue: string | null = null;
        if (typeof raw?.token === "string" && raw.token.trim()) {
          if (safeTokenCompare(raw.token.trim(), adminAccessToken)) {
            cookieValue = createAdminSessionCookie(adminSecret, {
              actorId: "admin",
              role: "SUPER_ADMIN",
            });
          }
        } else if (typeof raw?.email === "string" && typeof raw?.password === "string") {
          const user = await repo.findUserByEmail(raw.email);
          const hash = user ? await repo.getCredentialPasswordHash(user.id) : null;
          if (
            user &&
            user.status === "ACTIVE" &&
            (user.role === "ADMIN" || user.role === "SUPER_ADMIN") &&
            hash &&
            (await verifyPassword(hash, raw.password))
          ) {
            cookieValue = createAdminSessionCookie(adminSecret, {
              actorId: user.id,
              role: user.role,
            });
          }
        }
        if (!cookieValue) {
          return sendJson(req, res, 401, { error: "اطلاعات ورود مدیریتی معتبر نیست" });
        }
        res.setHeader(
          "Set-Cookie",
          `${ADMIN_COOKIE}=${cookieValue}; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200`,
        );
        return sendJson(req, res, 200, { ok: true });
      } catch {
        return sendJson(req, res, 400, { error: "درخواست نامعتبر" });
      }
    }

    if (method === "POST" && pathname === "/api/admin/logout") {
      res.setHeader(
        "Set-Cookie",
        `${ADMIN_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
      );
      return sendJson(req, res, 200, { ok: true });
    }

    /* ---------------------------------------------------------------------- */
    /* Public / Device / Account APIs (/v1/*)                                  */
    /* ---------------------------------------------------------------------- */
    if (pathname.startsWith("/v1/")) {
      let raw: unknown = {};
      if (method === "POST") {
        try {
          raw = await readJsonBody(req);
        } catch {
          return sendJson(req, res, 400, { error: "JSON نامعتبر است" });
        }
        const forbiddenField = containsForbiddenFinancialField(raw);
        if (forbiddenField) {
          return sendJson(req, res, 400, {
            error: `سرویس کنترل مجاز به دریافت اطلاعات مالی نیست (${forbiddenField})`,
          });
        }
      } else if (method !== "GET") {
        return sendJson(req, res, 405, { error: "Method Not Allowed" });
      }

      /* ---- Auth: Register ---- */
      if (method === "POST" && pathname === "/v1/auth/register") {
        if (!rateLimiter.check(`register:${ip}`, authLimit, 60_000, now().getTime())) {
          return sendJson(req, res, 429, { error: "تعداد درخواست‌ها زیاد است؛ کمی صبر کنید" });
        }
        const parsed = registerSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, {
            error: "اطلاعات ثبت‌نام معتبر نیست؛ رمز عبور باید حداقل ۸ کاراکتر باشد",
          });
        }
        const passwordHash = await hashPassword(parsed.data.password);
        let user: UserRecord;
        try {
          user = await repo.createUserWithCredential({
            name: parsed.data.name,
            email: parsed.data.email,
            passwordHash,
          });
        } catch (err) {
          if (err instanceof Error && err.message === "DUPLICATE_EMAIL") {
            return sendJson(req, res, 409, {
              error: "حسابی با این ایمیل از قبل ثبت شده است",
            });
          }
          throw err;
        }

        const otp = generateOtpCode();
        await repo.createVerification({
          identifier: `mobile-verify:${user.id}`,
          valueHash: otp.hash,
          expiresAt: new Date(now().getTime() + 30 * 60_000).toISOString(),
        });
        await emailDispatcher.sendVerificationCode({
          to: user.email,
          name: user.name,
          code: otp.code,
        });

        let license = null;
        if (parsed.data.deviceId) {
          await repo.upsertDeviceSeen({
            deviceId: parsed.data.deviceId,
            userId: user.id,
            label: parsed.data.label,
            appVersion: parsed.data.appVersion,
            platform: parsed.data.platform,
          });
          license = await buildLicenseEnvelope(parsed.data.deviceId, user.id);
        }

        const tokens = await issueSessionTokens(user, parsed.data.deviceId ?? null);
        await repo.appendAudit({
          actor: user.email,
          actorId: user.id,
          accountId: user.id,
          action: "account.registered",
          targetType: "user",
          targetId: user.id,
          resultingStatus: "ACTIVE",
          details: { deviceBound: Boolean(parsed.data.deviceId) },
        });
        return sendJson(req, res, 201, {
          user: publicUserDto(user),
          ...tokens,
          license,
        });
      }

      /* ---- Auth: Login ---- */
      if (method === "POST" && pathname === "/v1/auth/login") {
        if (!rateLimiter.check(`login:${ip}`, authLimit, 60_000, now().getTime())) {
          return sendJson(req, res, 429, { error: "تعداد تلاش‌های ورود بیش از حد مجاز است" });
        }
        const parsed = loginSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "ایمیل و رمز عبور را صحیح وارد کنید" });
        }
        const user = await repo.findUserByEmail(parsed.data.email);
        const hash = user ? await repo.getCredentialPasswordHash(user.id) : null;
        if (!user || !hash || !(await verifyPassword(hash, parsed.data.password))) {
          return sendJson(req, res, 401, { error: "ایمیل یا رمز عبور اشتباه است" });
        }
        if (user.status !== "ACTIVE") {
          return sendJson(req, res, 403, { error: "این حساب کاربری موقتاً تعلیق شده است" });
        }

        let license = null;
        if (parsed.data.deviceId) {
          const activeDevices = (await repo.listDevicesForUser(user.id)).filter(
            (d) => !d.deactivatedAt && d.deviceId !== parsed.data.deviceId,
          );
          if (activeDevices.length >= MAX_ACTIVE_DEVICES_PER_USER) {
            return sendJson(req, res, 403, {
              error:
                "سقف تعداد دستگاه‌های متصل به این حساب پر شده است؛ ابتدا یکی از دستگاه‌های قبلی را غیرفعال کنید",
            });
          }
          await repo.upsertDeviceSeen({
            deviceId: parsed.data.deviceId,
            userId: user.id,
            label: parsed.data.label,
            appVersion: parsed.data.appVersion,
            platform: parsed.data.platform,
          });
          license = await buildLicenseEnvelope(parsed.data.deviceId, user.id);
        }

        const tokens = await issueSessionTokens(user, parsed.data.deviceId ?? null);
        return sendJson(req, res, 200, {
          user: publicUserDto(user),
          ...tokens,
          license,
        });
      }

      /* ---- Auth: Refresh (with Rotation & Replay Protection) ---- */
      if (method === "POST" && pathname === "/v1/auth/refresh") {
        if (!rateLimiter.check(`refresh:${ip}`, licenseLimit, 60_000, now().getTime())) {
          return sendJson(req, res, 429, { error: "تعداد درخواست‌ها زیاد است" });
        }
        const parsed = refreshSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "توکن نامعتبر است" });
        }
        const currentIso = now().toISOString();
        const existing = await repo.findRefreshTokenByHash(
          hashOpaqueSecret(parsed.data.refreshToken),
        );
        if (!existing) {
          return sendJson(req, res, 401, { error: "نشست کاربری معتبر نیست" });
        }
        if (existing.revokedAt) {
          // Replay of rotated/revoked refresh token -> revoke whole family immediately!
          await repo.revokeRefreshFamily(existing.familyId, currentIso);
          await repo.appendAudit({
            actor: "system",
            actorId: null,
            accountId: existing.userId,
            action: "auth.refresh_replay_detected",
            targetType: "user",
            targetId: existing.userId,
            resultingStatus: "FAMILY_REVOKED",
            details: { familyId: existing.familyId },
          });
          return sendJson(req, res, 401, { error: "نشست کاربری لغو شده است" });
        }
        if (Date.parse(existing.expiresAt) <= now().getTime()) {
          return sendJson(req, res, 401, { error: "اعتبار نشست به پایان رسیده است" });
        }
        const user = await repo.findUserById(existing.userId);
        if (!user || user.status !== "ACTIVE") {
          await repo.revokeRefreshFamily(existing.familyId, currentIso);
          return sendJson(req, res, 403, { error: "حساب کاربری غیرفعال است" });
        }

        const nextRefresh = generateRefreshToken();
        const nextExpiresAt = new Date(now().getTime() + 30 * 86_400_000).toISOString();
        await repo.rotateRefreshToken({
          currentId: existing.id,
          userId: user.id,
          deviceId: parsed.data.deviceId ?? existing.deviceId,
          familyId: existing.familyId,
          nextTokenHash: nextRefresh.hash,
          expiresAt: nextExpiresAt,
          nowIso: currentIso,
        });
        const access = issueAccessToken(
          {
            userId: user.id,
            email: user.email,
            role: user.role,
            deviceId: parsed.data.deviceId ?? (existing.deviceId || null),
            ttlSeconds: accessTokenTtl,
          },
          adminSecret,
          now().getTime(),
        );
        return sendJson(req, res, 200, {
          user: publicUserDto(user),
          accessToken: access.token,
          accessTokenExpiresAt: access.expiresAt,
          refreshToken: nextRefresh.raw,
          refreshTokenExpiresAt: nextExpiresAt,
        });
      }

      /* ---- Auth: Logout ---- */
      if (method === "POST" && pathname === "/v1/auth/logout") {
        const body = raw as { refreshToken?: unknown };
        if (typeof body?.refreshToken === "string" && body.refreshToken.trim()) {
          const rec = await repo.findRefreshTokenByHash(
            hashOpaqueSecret(body.refreshToken.trim()),
          );
          if (rec) {
            await repo.revokeRefreshFamily(rec.familyId, now().toISOString());
          }
        }
        return sendJson(req, res, 200, { ok: true });
      }

      /* ---- Auth: Forgot & Reset Password ---- */
      if (method === "POST" && pathname === "/v1/auth/forgot-password") {
        const parsed = forgotSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "ایمیل معتبر نیست" });
        }
        const emailKey = parsed.data.email.toLowerCase();
        if (
          !rateLimiter.check(`forgot:${ip}:${emailKey}`, recoveryLimit, 60_000, now().getTime())
        ) {
          return sendJson(req, res, 429, { error: "تعداد درخواست‌ها زیاد است" });
        }
        const user = await repo.findUserByEmail(emailKey);
        if (user && user.status === "ACTIVE") {
          const otp = generateOtpCode();
          await repo.createVerification({
            identifier: `mobile-reset:${user.email}`,
            valueHash: otp.hash,
            expiresAt: new Date(now().getTime() + 60 * 60_000).toISOString(),
          });
          await emailDispatcher.sendPasswordResetCode({
            to: user.email,
            name: user.name,
            code: otp.code,
          });
        }
        return sendJson(req, res, 200, {
          ok: true,
          message: "در صورت وجود حساب، کد بازیابی به ایمیل ارسال شد.",
        });
      }

      if (method === "POST" && pathname === "/v1/auth/reset-password") {
        if (!rateLimiter.check(`reset:${ip}`, recoveryLimit, 60_000, now().getTime())) {
          return sendJson(req, res, 429, { error: "تعداد تلاش‌ها زیاد است" });
        }
        const parsed = resetPasswordSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "اطلاعات بازیابی معتبر نیست" });
        }
        const user = await repo.findUserByEmail(parsed.data.email);
        if (!user) {
          return sendJson(req, res, 400, { error: "کد بازیابی نامعتبر یا منقضی است" });
        }
        const consumed = await repo.consumeVerification(
          `mobile-reset:${user.email}`,
          hashOpaqueSecret(parsed.data.code),
          now().toISOString(),
        );
        if (!consumed) {
          return sendJson(req, res, 400, { error: "کد بازیابی نامعتبر یا منقضی است" });
        }
        const newHash = await hashPassword(parsed.data.newPassword);
        await repo.setUserPassword(user.id, newHash);
        await repo.appendAudit({
          actor: user.email,
          actorId: user.id,
          accountId: user.id,
          action: "account.password_reset",
          targetType: "user",
          targetId: user.id,
          resultingStatus: "SESSIONS_REVOKED",
          details: {},
        });
        return sendJson(req, res, 200, { ok: true });
      }

      /* ---- Auth: Email Verification (Authenticated) ---- */
      if (method === "POST" && pathname === "/v1/auth/verify-email/request") {
        const session = await resolveAuthenticatedUser(req);
        if (!session) {
          return sendJson(req, res, 401, { error: "احراز هویت لازم است" });
        }
        if (
          !rateLimiter.check(
            `verify-req:${session.user.id}`,
            recoveryLimit,
            60_000,
            now().getTime(),
          )
        ) {
          return sendJson(req, res, 429, { error: "تعداد درخواست‌ها زیاد است" });
        }
        const otp = generateOtpCode();
        await repo.createVerification({
          identifier: `mobile-verify:${session.user.id}`,
          valueHash: otp.hash,
          expiresAt: new Date(now().getTime() + 30 * 60_000).toISOString(),
        });
        await emailDispatcher.sendVerificationCode({
          to: session.user.email,
          name: session.user.name,
          code: otp.code,
        });
        return sendJson(req, res, 200, { ok: true });
      }

      if (method === "POST" && pathname === "/v1/auth/verify-email/confirm") {
        const session = await resolveAuthenticatedUser(req);
        if (!session) {
          return sendJson(req, res, 401, { error: "احراز هویت لازم است" });
        }
        const parsed = confirmVerifySchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "کد تأیید نامعتبر است" });
        }
        const consumed = await repo.consumeVerification(
          `mobile-verify:${session.user.id}`,
          hashOpaqueSecret(parsed.data.code),
          now().toISOString(),
        );
        if (!consumed) {
          return sendJson(req, res, 400, { error: "کد تأیید نادرست یا منقضی است" });
        }
        await repo.setEmailVerified(session.user.id, true);
        return sendJson(req, res, 200, { ok: true, emailVerified: true });
      }

      /* ---- Account Profile & Subscription Status ---- */
      if (method === "GET" && pathname === "/v1/account/me") {
        const session = await resolveAuthenticatedUser(req);
        if (!session) {
          return sendJson(req, res, 401, { error: "احراز هویت لازم است" });
        }
        const currentIso = now().toISOString();
        const [devices, subscription, licenses] = await Promise.all([
          repo.listDevicesForUser(session.user.id),
          repo.getActiveSubscriptionForUser(session.user.id, currentIso),
          repo.listLicenses({ userId: session.user.id }),
        ]);
        return sendJson(req, res, 200, {
          account: publicUserDto(session.user),
          subscription,
          devices,
          licenses: licenses.slice(0, 10),
        });
      }

      /* ---- Config ---- */
      if (method === "POST" && pathname === "/v1/config") {
        const parsed = configRequestSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "پارامترهای درخواست معتبر نیست" });
        }
        if (parsed.data.deviceId) {
          await repo.upsertDeviceSeen({
            deviceId: parsed.data.deviceId,
            appVersion: parsed.data.appVersion,
            platform: parsed.data.platform,
          });
        }
        const envelope = await buildConfigEnvelope();
        return sendJson(req, res, 200, envelope);
      }

      /* ---- Device Registration ---- */
      if (method === "POST" && pathname === "/v1/devices/register") {
        const session = await resolveAuthenticatedUser(req);
        if (!session) {
          return sendJson(req, res, 401, { error: "احراز هویت لازم است" });
        }
        if (!rateLimiter.check(`devreg:${session.user.id}`, licenseLimit, 60_000, now().getTime())) {
          return sendJson(req, res, 429, { error: "تعداد درخواست‌ها زیاد است" });
        }
        const parsed = deviceRegisterSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "مشخصات دستگاه معتبر نیست" });
        }
        const activeDevices = (await repo.listDevicesForUser(session.user.id)).filter(
          (d) => !d.deactivatedAt && d.deviceId !== parsed.data.deviceId,
        );
        if (activeDevices.length >= MAX_ACTIVE_DEVICES_PER_USER) {
          return sendJson(req, res, 403, {
            error: "سقف دستگاه‌های فعال تکمیل است؛ ابتدا یکی از دستگاه‌های قبلی را غیرفعال کنید",
          });
        }
        const device = await repo.upsertDeviceSeen({
          deviceId: parsed.data.deviceId,
          userId: session.user.id,
          label: parsed.data.label,
          appVersion: parsed.data.appVersion,
          platform: parsed.data.platform,
        });
        return sendJson(req, res, 200, { ok: true, device });
      }

      /* ---- License Issuance / Refresh / Status / Deactivate / Revoke ---- */
      if (
        method === "POST" &&
        (pathname === "/v1/license/activate" || pathname === "/v1/license/refresh")
      ) {
        if (!rateLimiter.check(`lic:${ip}`, licenseLimit, 60_000, now().getTime())) {
          return sendJson(req, res, 429, { error: "تعداد درخواست‌ها زیاد است" });
        }
        const parsed = activateSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "شناسه دستگاه معتبر نیست" });
        }
        const session = await resolveAuthenticatedUser(req);
        if (session) {
          await repo.upsertDeviceSeen({
            deviceId: parsed.data.deviceId,
            userId: session.user.id,
            appVersion: parsed.data.appVersion,
            platform: parsed.data.platform,
          });
          const envelope = await buildLicenseEnvelope(
            parsed.data.deviceId,
            session.user.id,
          );
          return sendJson(req, res, 200, envelope);
        }

        // Anonymous pre-account fallback only issues FREE unless device was explicitly
        // pre-authorized as owner-permanent/device-bound without account lock.
        await repo.upsertDeviceSeen({
          deviceId: parsed.data.deviceId,
          appVersion: parsed.data.appVersion,
          platform: parsed.data.platform,
        });
        const envelope = await buildLicenseEnvelope(parsed.data.deviceId, null);
        return sendJson(req, res, 200, envelope);
      }

      if (method === "GET" && pathname === "/v1/license/status") {
        const session = await resolveAuthenticatedUser(req);
        if (!session) {
          return sendJson(req, res, 401, { error: "احراز هویت لازم است" });
        }
        const deviceId = url.searchParams.get("deviceId") ?? session.deviceId;
        if (!deviceId) {
          return sendJson(req, res, 400, { error: "deviceId الزامی است" });
        }
        const [device, license, subscription] = await Promise.all([
          repo.getDevice(deviceId),
          repo.getActiveLicenseForDevice(deviceId),
          repo.getActiveSubscriptionForUser(session.user.id, now().toISOString()),
        ]);
        return sendJson(req, res, 200, {
          accountId: session.user.id,
          deviceId,
          device,
          license,
          subscription,
        });
      }

      if (method === "POST" && pathname === "/v1/license/deactivate") {
        const session = await resolveAuthenticatedUser(req);
        if (!session) {
          return sendJson(req, res, 401, { error: "احراز هویت لازم است" });
        }
        const parsed = activateSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "شناسه دستگاه معتبر نیست" });
        }
        const updated = await repo.deactivateDevice(
          parsed.data.deviceId,
          session.user.id,
        );
        if (!updated) {
          return sendJson(req, res, 404, { error: "دستگاه یافت نشد یا متعلق به این حساب نیست" });
        }
        await repo.appendAudit({
          actor: session.user.email,
          actorId: session.user.id,
          accountId: session.user.id,
          action: "device.deactivated",
          targetType: "device",
          targetId: parsed.data.deviceId,
          resultingStatus: "DEACTIVATED",
          details: {},
        });
        return sendJson(req, res, 200, { ok: true, device: updated });
      }

      if (method === "POST" && pathname === "/v1/license/revoke") {
        const session = await resolveAuthenticatedUser(req);
        if (!session) {
          return sendJson(req, res, 401, { error: "احراز هویت لازم است" });
        }
        const parsed = activateSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "شناسه دستگاه معتبر نیست" });
        }
        const dev = await repo.getDevice(parsed.data.deviceId);
        if (!dev || dev.userId !== session.user.id) {
          return sendJson(req, res, 404, { error: "دستگاه یافت نشد" });
        }
        const revoked = await repo.revokeDeviceLicenses(parsed.data.deviceId);
        await repo.appendAudit({
          actor: session.user.email,
          actorId: session.user.id,
          accountId: session.user.id,
          action: "license.self_revoked",
          targetType: "device",
          targetId: parsed.data.deviceId,
          resultingStatus: "REVOKED",
          details: { count: revoked },
        });
        return sendJson(req, res, 200, { ok: true, revoked });
      }

      return sendJson(req, res, 404, { error: "Not Found" });
    }

    /* ---------------------------------------------------------------------- */
    /* Protected Admin Panel APIs (/api/admin/*)                               */
    /* ---------------------------------------------------------------------- */
    if (pathname.startsWith("/api/admin/")) {
      const adminActor = await resolveAdminActor(req);
      if (!adminActor) {
        return sendJson(req, res, 401, { error: "عدم احراز هویت مدیر" });
      }

      if (method === "GET" && pathname === "/api/admin/overview") {
        const q = url.searchParams.get("q") ?? undefined;
        const currentIso = now().toISOString();
        const [users, devices, licenses, config, audits] = await Promise.all([
          repo.listUsers(q),
          repo.listDevices(q),
          repo.listLicenses(),
          repo.getConfig(),
          repo.listAudit(100),
        ]);
        const latestByDevice = new Map<string, LicenseRecord>();
        for (const lic of licenses) {
          if (!latestByDevice.has(lic.deviceId)) {
            latestByDevice.set(lic.deviceId, lic);
          }
        }
        const enrichedDevices = devices.map((d) => ({
          ...d,
          license: latestByDevice.get(d.deviceId) ?? null,
        }));
        const enrichedUsers = await Promise.all(
          users.map(async (u) => {
            const [sub, userDevices] = await Promise.all([
              repo.getActiveSubscriptionForUser(u.id, currentIso),
              repo.listDevicesForUser(u.id),
            ]);
            const userLicenses = licenses.filter((l) => l.userId === u.id);
            const activeLic = userLicenses.find(
              (l) => l.status === "ACTIVE" && !l.deactivatedAt,
            );
            const currentPlan =
              u.status === "ACTIVE" &&
              (sub?.plan === "PRO" || activeLic?.plan === "PRO")
                ? "PRO"
                : "FREE";
            return {
              ...u,
              currentPlan,
              subscription: sub,
              deviceCount: userDevices.length,
              devices: userDevices,
              licenseHistory: userLicenses.slice(0, 10),
            };
          }),
        );

        const activeProDevices = enrichedDevices.filter(
          (d) =>
            !d.suspended &&
            !d.deactivatedAt &&
            (d.isOwnerPermanent ||
              (d.license?.status === "ACTIVE" && d.license.plan === "PRO")),
        ).length;
        return sendJson(req, res, 200, {
          stats: {
            users: users.length,
            proUsers: enrichedUsers.filter((u) => u.currentPlan === "PRO").length,
            devices: devices.length,
            suspended: devices.filter((d) => d.suspended).length,
            activePro: activeProDevices,
          },
          users: enrichedUsers,
          devices: enrichedDevices,
          config,
          audits,
        });
      }

      if (method === "POST" && pathname === "/api/admin/users/subscription") {
        const raw = await readJsonBody(req).catch(() => null);
        const parsed = userSubscriptionSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "پارامترهای اشتراک معتبر نیست" });
        }
        const target = await repo.findUserById(parsed.data.userId);
        if (!target) {
          return sendJson(req, res, 404, { error: "کاربر پیدا نشد" });
        }

        const current = now();
        if (parsed.data.action === "REVOKE") {
          await repo.grantSubscription({
            userId: target.id,
            plan: "FREE",
            endsAt: current.toISOString(),
            actorId: adminActor.actorId,
            note: parsed.data.note ?? "لغو توسط مدیر",
          });
          await repo.revokeUserLicenses(target.id);
          await repo.appendAudit({
            actor: adminActor.actor,
            actorId: adminActor.actorId,
            accountId: target.id,
            action: "user.license_revoked",
            targetType: "user",
            targetId: target.id,
            resultingStatus: "FREE",
            details: { note: parsed.data.note ?? "" },
          });
          return sendJson(req, res, 200, { ok: true, plan: "FREE" });
        }

        const isPermanent = parsed.data.action === "PERMANENT_PRO";
        let endsAt: string | null = null;
        if (!isPermanent) {
          let baseMs = current.getTime();
          if (parsed.data.action === "RENEW") {
            const existingSub = await repo.getActiveSubscriptionForUser(
              target.id,
              current.toISOString(),
            );
            if (existingSub?.endsAt) {
              baseMs = Math.max(baseMs, Date.parse(existingSub.endsAt));
            }
          }
          endsAt = new Date(baseMs + parsed.data.days * 86_400_000).toISOString();
        }

        const sub = await repo.grantSubscription({
          userId: target.id,
          plan: "PRO",
          endsAt,
          actorId: adminActor.actorId,
          note: parsed.data.note,
        });

        // Re-issue signed licenses for user's non-deactivated devices.
        const cfg = await repo.getConfig();
        const userDevices = await repo.listDevicesForUser(target.id);
        const issuedEnvelopes = [];
        for (const dev of userDevices) {
          if (dev.deactivatedAt || dev.suspended) continue;
          await repo.issueLicense({
            userId: target.id,
            deviceId: dev.deviceId,
            plan: "PRO",
            isPermanent,
            expiresAt: endsAt,
            maxOfflineDays: isPermanent ? 3650 : 30,
            features: cfg.featureFlags,
            limits: cfg.limits,
            note: parsed.data.note,
          });
          issuedEnvelopes.push(await buildLicenseEnvelope(dev.deviceId, target.id));
        }

        await repo.appendAudit({
          actor: adminActor.actor,
          actorId: adminActor.actorId,
          accountId: target.id,
          action:
            parsed.data.action === "PERMANENT_PRO"
              ? "user.pro_permanent_granted"
              : parsed.data.action === "RENEW"
                ? "user.pro_renewed"
                : "user.pro_granted",
          targetType: "user",
          targetId: target.id,
          resultingStatus: isPermanent ? "PRO_PERMANENT" : "PRO",
          details: { endsAt, devicesUpdated: issuedEnvelopes.length },
        });
        return sendJson(req, res, 200, {
          ok: true,
          subscription: sub,
          envelopes: issuedEnvelopes,
        });
      }

      if (method === "POST" && pathname === "/api/admin/users/status") {
        const raw = await readJsonBody(req).catch(() => null);
        const parsed = userStatusSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "درخواست وضعیت حساب معتبر نیست" });
        }
        const updated = await repo.setUserStatus(
          parsed.data.userId,
          parsed.data.status,
        );
        if (!updated) {
          return sendJson(req, res, 404, { error: "کاربر پیدا نشد" });
        }
        if (parsed.data.status === "SUSPENDED") {
          await repo.revokeUserLicenses(updated.id);
        }
        await repo.appendAudit({
          actor: adminActor.actor,
          actorId: adminActor.actorId,
          accountId: updated.id,
          action:
            parsed.data.status === "SUSPENDED"
              ? "user.suspended"
              : "user.activated",
          targetType: "user",
          targetId: updated.id,
          resultingStatus: updated.status,
          details: { reason: parsed.data.reason ?? null },
        });
        return sendJson(req, res, 200, { ok: true, user: publicUserDto(updated) });
      }

      if (method === "POST" && pathname === "/api/admin/devices/license") {
        let raw: unknown;
        try {
          raw = await readJsonBody(req);
        } catch {
          return sendJson(req, res, 400, { error: "JSON نامعتبر" });
        }
        const parsed = issueLicenseSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "مشخصات لایسنس معتبر نیست" });
        }
        const current = now();
        await repo.upsertDeviceSeen({
          deviceId: parsed.data.deviceId,
          userId: parsed.data.userId,
          label: parsed.data.label,
          isOwnerPermanent: parsed.data.isPermanent && parsed.data.plan === "PRO",
        });
        const expiresAt = parsed.data.isPermanent
          ? null
          : new Date(current.getTime() + parsed.data.days * 86_400_000).toISOString();
        const cfg = await repo.getConfig();
        await repo.issueLicense({
          userId: parsed.data.userId,
          deviceId: parsed.data.deviceId,
          plan: parsed.data.plan,
          isPermanent: parsed.data.isPermanent,
          expiresAt,
          maxOfflineDays: parsed.data.maxOfflineDays,
          features: cfg.featureFlags,
          limits: cfg.limits,
          note: parsed.data.note,
        });
        await repo.appendAudit({
          actor: adminActor.actor,
          actorId: adminActor.actorId,
          accountId: parsed.data.userId ?? null,
          action: "license.issued",
          targetType: "device",
          targetId: parsed.data.deviceId,
          resultingStatus: parsed.data.isPermanent ? "PRO_PERMANENT" : parsed.data.plan,
          details: {
            plan: parsed.data.plan,
            permanent: parsed.data.isPermanent,
            expiresAt,
          },
        });
        const envelope = await buildLicenseEnvelope(
          parsed.data.deviceId,
          parsed.data.userId ?? null,
        );
        return sendJson(req, res, 200, { ok: true, envelope });
      }

      if (method === "POST" && pathname === "/api/admin/devices/suspend") {
        const raw = await readJsonBody(req).catch(() => null);
        const parsed = suspendSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "درخواست تعلیق معتبر نیست" });
        }
        const updated = await repo.setDeviceSuspension(
          parsed.data.deviceId,
          parsed.data.suspended,
          parsed.data.reason,
        );
        if (!updated) {
          return sendJson(req, res, 404, { error: "دستگاه پیدا نشد" });
        }
        await repo.appendAudit({
          actor: adminActor.actor,
          actorId: adminActor.actorId,
          accountId: updated.userId,
          action: parsed.data.suspended ? "device.suspended" : "device.unsuspended",
          targetType: "device",
          targetId: parsed.data.deviceId,
          resultingStatus: parsed.data.suspended ? "SUSPENDED" : "ACTIVE",
          details: { reason: parsed.data.reason ?? null },
        });
        return sendJson(req, res, 200, { ok: true, device: updated });
      }

      if (method === "POST" && pathname === "/api/admin/devices/revoke") {
        const raw = (await readJsonBody(req).catch(() => ({}))) as {
          deviceId?: string;
        };
        if (!raw.deviceId) {
          return sendJson(req, res, 400, { error: "شناسه دستگاه لازم است" });
        }
        const dev = await repo.getDevice(raw.deviceId);
        await repo.setOwnerPermanentFlag(raw.deviceId, false);
        const count = await repo.revokeDeviceLicenses(raw.deviceId);
        await repo.appendAudit({
          actor: adminActor.actor,
          actorId: adminActor.actorId,
          accountId: dev?.userId ?? null,
          action: "license.revoked",
          targetType: "device",
          targetId: raw.deviceId,
          resultingStatus: "REVOKED",
          details: { count },
        });
        return sendJson(req, res, 200, { ok: true, revoked: count });
      }

      if (method === "POST" && pathname === "/api/admin/devices/deactivate") {
        const raw = (await readJsonBody(req).catch(() => ({}))) as {
          deviceId?: string;
        };
        if (!raw.deviceId) {
          return sendJson(req, res, 400, { error: "شناسه دستگاه لازم است" });
        }
        const updated = await repo.deactivateDevice(raw.deviceId, null);
        if (!updated) {
          return sendJson(req, res, 404, { error: "دستگاه پیدا نشد" });
        }
        await repo.appendAudit({
          actor: adminActor.actor,
          actorId: adminActor.actorId,
          accountId: updated.userId,
          action: "device.admin_deactivated",
          targetType: "device",
          targetId: raw.deviceId,
          resultingStatus: "DEACTIVATED",
          details: {},
        });
        return sendJson(req, res, 200, { ok: true, device: updated });
      }

      if (method === "POST" && pathname === "/api/admin/config") {
        const raw = await readJsonBody(req).catch(() => null);
        const parsed = updateConfigSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(req, res, 400, { error: "تنظیمات پیکربندی معتبر نیست" });
        }
        const updated = await repo.updateConfig(parsed.data);
        await repo.appendAudit({
          actor: adminActor.actor,
          actorId: adminActor.actorId,
          accountId: null,
          action: "config.updated",
          targetType: "config",
          targetId: `v${updated.version}`,
          resultingStatus: `v${updated.version}`,
          details: {
            adsEnabled: updated.adsEnabled,
            maintenanceMode: updated.maintenanceMode,
            minSupportedVersion: updated.minSupportedVersion,
          },
        });
        const envelope = await buildConfigEnvelope();
        return sendJson(req, res, 200, { ok: true, config: updated, envelope });
      }

      return sendJson(req, res, 404, { error: "Not Found" });
    }

    return sendJson(req, res, 404, { error: "Not Found" });
  };
}
