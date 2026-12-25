import type { IncomingMessage, ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { renderAdminHtml } from "./admin-html.ts";
import {
  createAdminSessionCookie,
  Ed25519Signer,
  safeTokenCompare,
  verifyAdminSessionCookie,
} from "./crypto.ts";
import type { ControlPlaneRepo } from "./repo.ts";
import type { SignedConfigPayload, SignedLicensePayload } from "./types.ts";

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

const configRequestSchema = z.object({
  deviceId: z.string().min(4).max(128).optional(),
  appVersion: z.string().min(1).max(32).optional(),
  platform: z.string().min(1).max(32).optional(),
});

const activateSchema = z.object({
  deviceId: z.string().trim().min(4).max(128),
  appVersion: z.string().trim().min(1).max(32).optional(),
  platform: z.string().trim().min(1).max(32).optional(),
});

const issueLicenseSchema = z.object({
  deviceId: z.string().trim().min(4).max(128),
  label: z.string().trim().max(80).optional(),
  plan: z.enum(["FREE", "PRO"]),
  isPermanent: z.boolean().default(false),
  days: z.number().int().min(1).max(3650).default(365),
  note: z.string().trim().max(240).optional(),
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

export interface ControlPlaneServerOptions {
  repo: ControlPlaneRepo;
  signer: Ed25519Signer;
  adminSecret: string;
  adminAccessToken: string;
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

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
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

export function createControlPlaneHandler(options: ControlPlaneServerOptions) {
  const { repo, signer, adminSecret, adminAccessToken } = options;
  const now = options.now ?? (() => new Date());

  function isAdminAuthorized(req: IncomingMessage): boolean {
    const auth = req.headers.authorization;
    if (auth && auth.startsWith("Bearer ")) {
      const token = auth.slice(7).trim();
      if (safeTokenCompare(token, adminAccessToken)) return true;
    }
    const cookies = parseCookies(req);
    return verifyAdminSessionCookie(cookies[ADMIN_COOKIE], adminSecret);
  }

  async function buildLicenseEnvelope(deviceId: string) {
    const current = now();
    const [device, license, config] = await Promise.all([
      repo.getDevice(deviceId),
      repo.getActiveLicenseForDevice(deviceId),
      repo.getConfig(),
    ]);
    const expired =
      license &&
      !license.isPermanent &&
      license.expiresAt !== null &&
      new Date(license.expiresAt).getTime() <= current.getTime();
    const effectivePro =
      Boolean(device && !device.suspended) &&
      ((Boolean(device?.isOwnerPermanent)) ||
        Boolean(license && license.status === "ACTIVE" && license.plan === "PRO" && !expired));

    const payload: SignedLicensePayload = {
      v: 1,
      kind: "myfin.license",
      jti: license?.id ?? randomUUID(),
      deviceId,
      plan: effectivePro ? "PRO" : "FREE",
      permanent: Boolean(device?.isOwnerPermanent || (effectivePro && license?.isPermanent)),
      suspended: Boolean(device?.suspended),
      issuedAt: current.toISOString(),
      expiresAt:
        device?.isOwnerPermanent || license?.isPermanent
          ? null
          : license?.expiresAt ?? null,
      maxOfflineDays: license?.maxOfflineDays ?? 365,
      features: config.featureFlags,
      limits: config.limits,
      ...(license?.note ? { note: license.note } : {}),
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

  return async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://localhost");
    const pathname = url.pathname;
    const method = (req.method ?? "GET").toUpperCase();

    if (method === "GET" && pathname === "/health") {
      return sendJson(res, 200, {
        ok: true,
        service: "myfin-control-plane",
        publicKeyHex: signer.publicKeyHex,
      });
    }

    if (method === "GET" && pathname === "/admin") {
      return sendHtml(
        res,
        200,
        renderAdminHtml(isAdminAuthorized(req), signer.publicKeyHex),
      );
    }

    if (method === "POST" && pathname === "/api/admin/login") {
      try {
        const raw = (await readJsonBody(req)) as { token?: unknown };
        const candidate = typeof raw?.token === "string" ? raw.token : "";
        if (!safeTokenCompare(candidate, adminAccessToken)) {
          return sendJson(res, 401, { error: "توکن نامعتبر است" });
        }
        const cookie = createAdminSessionCookie(adminSecret);
        res.setHeader(
          "Set-Cookie",
          `${ADMIN_COOKIE}=${cookie}; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200`,
        );
        return sendJson(res, 200, { ok: true });
      } catch {
        return sendJson(res, 400, { error: "درخواست نامعتبر" });
      }
    }

    if (method === "POST" && pathname === "/api/admin/logout") {
      res.setHeader(
        "Set-Cookie",
        `${ADMIN_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
      );
      return sendJson(res, 200, { ok: true });
    }

    if (pathname.startsWith("/v1/")) {
      if (method !== "POST") {
        return sendJson(res, 405, { error: "Method Not Allowed" });
      }
      let raw: unknown;
      try {
        raw = await readJsonBody(req);
      } catch {
        return sendJson(res, 400, { error: "JSON نامعتبر است" });
      }

      const forbiddenField = containsForbiddenFinancialField(raw);
      if (forbiddenField) {
        return sendJson(res, 400, {
          error: `سرویس کنترل مجاز به دریافت اطلاعات مالی نیست (${forbiddenField})`,
        });
      }

      if (pathname === "/v1/config") {
        const parsed = configRequestSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(res, 400, { error: "پارامترهای درخواست معتبر نیست" });
        }
        if (parsed.data.deviceId) {
          await repo.upsertDeviceSeen({
            deviceId: parsed.data.deviceId,
            appVersion: parsed.data.appVersion,
            platform: parsed.data.platform,
          });
        }
        const envelope = await buildConfigEnvelope();
        return sendJson(res, 200, envelope);
      }

      if (pathname === "/v1/license/activate" || pathname === "/v1/license/refresh") {
        const parsed = activateSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(res, 400, { error: "شناسه دستگاه معتبر نیست" });
        }
        await repo.upsertDeviceSeen(parsed.data);
        const envelope = await buildLicenseEnvelope(parsed.data.deviceId);
        return sendJson(res, 200, envelope);
      }

      return sendJson(res, 404, { error: "Not Found" });
    }

    if (pathname.startsWith("/api/admin/")) {
      if (!isAdminAuthorized(req)) {
        return sendJson(res, 401, { error: "عدم احراز هویت مدیر" });
      }

      if (method === "GET" && pathname === "/api/admin/overview") {
        const q = url.searchParams.get("q") ?? undefined;
        const [devices, licenses, config, audits] = await Promise.all([
          repo.listDevices(q),
          repo.listLicenses(),
          repo.getConfig(),
          repo.listAudit(50),
        ]);
        const latestByDevice = new Map<string, (typeof licenses)[number]>();
        for (const lic of licenses) {
          if (!latestByDevice.has(lic.deviceId)) {
            latestByDevice.set(lic.deviceId, lic);
          }
        }
        const enriched = devices.map((d) => ({
          ...d,
          license: latestByDevice.get(d.deviceId) ?? null,
        }));
        const activePro = enriched.filter(
          (d) =>
            !d.suspended &&
            (d.isOwnerPermanent ||
              (d.license?.status === "ACTIVE" && d.license.plan === "PRO")),
        ).length;
        return sendJson(res, 200, {
          stats: {
            devices: devices.length,
            suspended: devices.filter((d) => d.suspended).length,
            activePro,
          },
          devices: enriched,
          config,
          audits,
        });
      }

      if (method === "POST" && pathname === "/api/admin/devices/license") {
        let raw: unknown;
        try {
          raw = await readJsonBody(req);
        } catch {
          return sendJson(res, 400, { error: "JSON نامعتبر" });
        }
        const parsed = issueLicenseSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(res, 400, { error: "مشخصات لایسنس معتبر نیست" });
        }
        const current = now();
        await repo.upsertDeviceSeen({
          deviceId: parsed.data.deviceId,
          label: parsed.data.label,
          isOwnerPermanent: parsed.data.isPermanent && parsed.data.plan === "PRO",
        });
        const expiresAt = parsed.data.isPermanent
          ? null
          : new Date(current.getTime() + parsed.data.days * 86_400_000).toISOString();
        const cfg = await repo.getConfig();
        await repo.issueLicense({
          deviceId: parsed.data.deviceId,
          plan: parsed.data.plan,
          isPermanent: parsed.data.isPermanent,
          expiresAt,
          features: cfg.featureFlags,
          limits: cfg.limits,
          note: parsed.data.note,
        });
        await repo.appendAudit({
          actor: "admin",
          action: "license.issued",
          targetType: "device",
          targetId: parsed.data.deviceId,
          details: {
            plan: parsed.data.plan,
            permanent: parsed.data.isPermanent,
            expiresAt,
          },
        });
        const envelope = await buildLicenseEnvelope(parsed.data.deviceId);
        return sendJson(res, 200, { ok: true, envelope });
      }

      if (method === "POST" && pathname === "/api/admin/devices/suspend") {
        const raw = await readJsonBody(req).catch(() => null);
        const parsed = suspendSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(res, 400, { error: "درخواست تعلیق معتبر نیست" });
        }
        const updated = await repo.setDeviceSuspension(
          parsed.data.deviceId,
          parsed.data.suspended,
          parsed.data.reason,
        );
        if (!updated) {
          return sendJson(res, 404, { error: "دستگاه پیدا نشد" });
        }
        await repo.appendAudit({
          actor: "admin",
          action: parsed.data.suspended ? "device.suspended" : "device.unsuspended",
          targetType: "device",
          targetId: parsed.data.deviceId,
          details: { reason: parsed.data.reason ?? null },
        });
        return sendJson(res, 200, { ok: true, device: updated });
      }

      if (method === "POST" && pathname === "/api/admin/devices/revoke") {
        const raw = (await readJsonBody(req).catch(() => ({}))) as {
          deviceId?: string;
        };
        if (!raw.deviceId) {
          return sendJson(res, 400, { error: "شناسه دستگاه لازم است" });
        }
        await repo.setOwnerPermanentFlag(raw.deviceId, false);
        const count = await repo.revokeDeviceLicenses(raw.deviceId);
        await repo.appendAudit({
          actor: "admin",
          action: "license.revoked",
          targetType: "device",
          targetId: raw.deviceId,
          details: { count },
        });
        return sendJson(res, 200, { ok: true, revoked: count });
      }

      if (method === "POST" && pathname === "/api/admin/config") {
        const raw = await readJsonBody(req).catch(() => null);
        const parsed = updateConfigSchema.safeParse(raw);
        if (!parsed.success) {
          return sendJson(res, 400, { error: "تنظیمات پیکربندی معتبر نیست" });
        }
        const updated = await repo.updateConfig(parsed.data);
        await repo.appendAudit({
          actor: "admin",
          action: "config.updated",
          targetType: "config",
          targetId: `v${updated.version}`,
          details: {
            adsEnabled: updated.adsEnabled,
            maintenanceMode: updated.maintenanceMode,
            minSupportedVersion: updated.minSupportedVersion,
          },
        });
        const envelope = await buildConfigEnvelope();
        return sendJson(res, 200, { ok: true, config: updated, envelope });
      }

      return sendJson(res, 404, { error: "Not Found" });
    }

    return sendJson(res, 404, { error: "Not Found" });
  };
}
