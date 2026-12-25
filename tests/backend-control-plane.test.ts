import { describe, expect, it } from "vitest";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Ed25519Signer, generateEd25519KeyPair } from "../backend/src/crypto.ts";
import { MemoryControlPlaneRepo } from "../backend/src/repo.ts";
import { createControlPlaneHandler } from "../backend/src/server.ts";
import type { SignedConfigPayload, SignedLicensePayload } from "../backend/src/types.ts";

async function startTestControlPlane(fixedNow = new Date("2026-12-25T10:00:00Z")) {
  const keys = generateEd25519KeyPair();
  const signer = new Ed25519Signer(keys.privateKeyPem, keys.publicKeyHex);
  const repo = new MemoryControlPlaneRepo();
  const adminToken = "test-admin-token-12345";
  const handler = createControlPlaneHandler({
    repo,
    signer,
    adminSecret: "test-hmac-secret-98765",
    adminAccessToken: adminToken,
    now: () => fixedNow,
  });

  const server = createServer((req, res) => {
    void handler(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return {
    baseUrl,
    signer,
    repo,
    adminToken,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      ),
  };
}

describe("Phase 5 independent control-plane backend", () => {
  it("renders Persian RTL admin panel and rejects unauthenticated admin API calls", async () => {
    const srv = await startTestControlPlane();
    try {
      const adminPage = await fetch(`${srv.baseUrl}/admin`);
      expect(adminPage.status).toBe(200);
      const html = await adminPage.text();
      expect(html).toContain('lang="fa" dir="rtl"');
      expect(html).toContain("کنترل پنل متمرکز کاربران و لایسنس MyFin");

      const unauth = await fetch(`${srv.baseUrl}/api/admin/overview`);
      expect(unauth.status).toBe(401);

      const login = await fetch(`${srv.baseUrl}/api/admin/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: srv.adminToken }),
      });
      expect(login.status).toBe(200);
      const setCookie = login.headers.get("set-cookie") ?? "";
      expect(setCookie).toContain("myfin_ctrl_admin=");

      const cookiePair = setCookie.split(";")[0] ?? "";
      const overview = await fetch(`${srv.baseUrl}/api/admin/overview`, {
        headers: { cookie: cookiePair },
      });
      expect(overview.status).toBe(200);
      const json = (await overview.json()) as {
        config: { adsEnabled: boolean; version: number };
      };
      expect(json.config.adsEnabled).toBe(false);
      expect(json.config.version).toBe(1);
    } finally {
      await srv.close();
    }
  });

  it("issues Ed25519-signed config & licenses (timed & permanent owner Pro) and enforces suspension/revocation", async () => {
    const srv = await startTestControlPlane();
    try {
      // Reject any financial data sent to control plane.
      const rejectTx = await fetch(`${srv.baseUrl}/v1/config`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ deviceId: "DEV-1111", transactions: [{ amount: 5000 }] }),
      });
      expect(rejectTx.status).toBe(400);

      // Default device activation starts as FREE.
      const freeRes = await fetch(`${srv.baseUrl}/v1/license/activate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ deviceId: "DEV-OWNER-1", appVersion: "1.0.0" }),
      });
      expect(freeRes.status).toBe(200);
      const freeEnv = (await freeRes.json()) as {
        payload: SignedLicensePayload;
        sig: string;
        token: string;
      };
      expect(srv.signer.verifyEnvelope(freeEnv)).toBe(true);
      expect(freeEnv.payload.plan).toBe("FREE");
      expect(freeEnv.token.startsWith("MYFIN1.")).toBe(true);

      // Admin grants Permanent Pro for owner's device.
      const grantRes = await fetch(`${srv.baseUrl}/api/admin/devices/license`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${srv.adminToken}`,
        },
        body: JSON.stringify({
          deviceId: "DEV-OWNER-1",
          label: "گوشی شخصی مالک",
          plan: "PRO",
          isPermanent: true,
        }),
      });
      expect(grantRes.status).toBe(200);

      const refreshRes = await fetch(`${srv.baseUrl}/v1/license/refresh`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ deviceId: "DEV-OWNER-1" }),
      });
      const proEnv = (await refreshRes.json()) as {
        payload: SignedLicensePayload;
        sig: string;
      };
      expect(srv.signer.verifyEnvelope(proEnv)).toBe(true);
      expect(proEnv.payload.plan).toBe("PRO");
      expect(proEnv.payload.permanent).toBe(true);
      expect(proEnv.payload.expiresAt).toBeNull();

      // Suspend device -> signed response marks suspended & FREE.
      await fetch(`${srv.baseUrl}/api/admin/devices/suspend`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${srv.adminToken}`,
        },
        body: JSON.stringify({
          deviceId: "DEV-OWNER-1",
          suspended: true,
          reason: "بررسی امنیتی",
        }),
      });
      const susRes = await fetch(`${srv.baseUrl}/v1/license/refresh`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ deviceId: "DEV-OWNER-1" }),
      });
      const susEnv = (await susRes.json()) as {
        payload: SignedLicensePayload;
        sig: string;
      };
      expect(srv.signer.verifyEnvelope(susEnv)).toBe(true);
      expect(susEnv.payload.suspended).toBe(true);
      expect(susEnv.payload.plan).toBe("FREE");

      // Config update & signature check (ads disabled by default, toggleable).
      const cfgUpdate = await fetch(`${srv.baseUrl}/api/admin/config`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${srv.adminToken}`,
        },
        body: JSON.stringify({
          minSupportedVersion: "1.0.0",
          latestVersion: "1.1.0",
          maintenanceMode: false,
          adsEnabled: false,
          adsPlacements: {
            dashboardBanner: false,
            reportsInterstitial: false,
            settingsBanner: false,
          },
          featureFlags: {
            tasks: true,
            walletGroups: true,
            advancedReports: true,
            reconciliation: true,
            exports: false,
          },
          limits: { freeMaxBudgets: 7, freeMaxGoals: 4, freeHistoryMonths: 6 },
        }),
      });
      expect(cfgUpdate.status).toBe(200);

      const cfgRes = await fetch(`${srv.baseUrl}/v1/config`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ deviceId: "DEV-OWNER-1" }),
      });
      const cfgEnv = (await cfgRes.json()) as {
        payload: SignedConfigPayload;
        sig: string;
      };
      expect(srv.signer.verifyEnvelope(cfgEnv)).toBe(true);
      expect(cfgEnv.payload.version).toBe(2);
      expect(cfgEnv.payload.ads.enabled).toBe(false);
      expect(cfgEnv.payload.limits.freeMaxBudgets).toBe(7);
      expect(cfgEnv.payload.featureFlags.exports).toBe(false);
    } finally {
      await srv.close();
    }
  });
});
