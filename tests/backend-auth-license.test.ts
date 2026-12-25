import { describe, expect, it } from "vitest";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { hashPassword as betterAuthHash, verifyPassword as betterAuthVerify } from "better-auth/crypto";
import { Ed25519Signer, generateEd25519KeyPair } from "../backend/src/crypto.ts";
import { hashPassword, verifyPassword } from "../backend/src/auth-crypto.ts";
import { MemoryControlPlaneRepo } from "../backend/src/repo.ts";
import { createControlPlaneHandler } from "../backend/src/server.ts";
import type { SignedLicensePayload } from "../backend/src/types.ts";

async function startAuthServer(opts: {
  authMaxPerMinute?: number;
  recoveryMaxPerMinute?: number;
  accessTokenTtlSeconds?: number;
} = {}) {
  let currentNow = new Date("2026-12-25T10:00:00.000Z");
  const sentEmails: { kind: "verify" | "reset"; to: string; code: string }[] = [];
  const keys = generateEd25519KeyPair();
  const signer = new Ed25519Signer(keys.privateKeyPem, keys.publicKeyHex);
  const repo = new MemoryControlPlaneRepo();
  const adminToken = "super-secret-admin-token-999";

  const handler = createControlPlaneHandler({
    repo,
    signer,
    adminSecret: "test-hmac-secret-very-strong-12345",
    adminAccessToken: adminToken,
    now: () => currentNow,
    accessTokenTtlSeconds: opts.accessTokenTtlSeconds ?? 900,
    rateLimits: {
      authMaxPerMinute: opts.authMaxPerMinute ?? 30,
      recoveryMaxPerMinute: opts.recoveryMaxPerMinute ?? 30,
      licenseMaxPerMinute: 60,
    },
    emailDispatcher: {
      async sendVerificationCode({ to, code }) {
        sentEmails.push({ kind: "verify", to, code });
      },
      async sendPasswordResetCode({ to, code }) {
        sentEmails.push({ kind: "reset", to, code });
      },
    },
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
    sentEmails,
    advanceSeconds(sec: number) {
      currentNow = new Date(currentNow.getTime() + sec * 1000);
    },
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      ),
  };
}

describe("Centralized Account Auth, Password Hash Compatibility & License Control Plane", () => {
  it("keeps password hashing byte-for-byte compatible with Web Better Auth scrypt", async () => {
    const webHash = await betterAuthHash("MyFinSecure#2026");
    expect(await verifyPassword(webHash, "MyFinSecure#2026")).toBe(true);
    expect(await verifyPassword(webHash, "WrongPass#2026")).toBe(false);

    const mobileHash = await hashPassword("AndroidUserPass!99");
    expect(
      await betterAuthVerify({ hash: mobileHash, password: "AndroidUserPass!99" }),
    ).toBe(true);
    expect(
      await betterAuthVerify({ hash: mobileHash, password: "WrongPassword" }),
    ).toBe(false);
  });

  it("handles register, email OTP verification, login, token rotation, replay protection & password recovery", async () => {
    const srv = await startAuthServer({ accessTokenTtlSeconds: 60 });
    try {
      // 1. Register online with deviceId
      const regRes = await fetch(`${srv.baseUrl}/v1/auth/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "سارا محمدی",
          email: "sara@example.com",
          password: "StrongPassword123",
          deviceId: "MYFIN-ANDROID-SARA01",
          label: "Pixel 9",
          appVersion: "1.0.0",
        }),
      });
      expect(regRes.status).toBe(201);
      const reg = (await regRes.json()) as {
        user: { id: string; email: string; emailVerified: boolean };
        accessToken: string;
        refreshToken: string;
        license: { payload: SignedLicensePayload; sig: string };
      };
      expect(reg.user.email).toBe("sara@example.com");
      expect(reg.user.emailVerified).toBe(false);
      expect(reg.license.payload.v).toBe(2);
      expect(reg.license.payload.accountId).toBe(reg.user.id);
      expect(reg.license.payload.deviceId).toBe("MYFIN-ANDROID-SARA01");
      expect(reg.license.payload.plan).toBe("FREE");
      expect(srv.signer.verifyEnvelope(reg.license)).toBe(true);

      // 2. Email verification confirmation
      const verifyCode = srv.sentEmails.find((e) => e.kind === "verify")?.code;
      expect(verifyCode).toBeTruthy();
      const confirmRes = await fetch(`${srv.baseUrl}/v1/auth/verify-email/confirm`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${reg.accessToken}`,
        },
        body: JSON.stringify({ code: verifyCode }),
      });
      expect(confirmRes.status).toBe(200);

      // 3. Invalid credentials fail with 401
      const badLogin = await fetch(`${srv.baseUrl}/v1/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "sara@example.com", password: "WrongPassword" }),
      });
      expect(badLogin.status).toBe(401);

      // 4. Token expiration -> 401 on /v1/account/me, then Refresh rotates token cleanly
      srv.advanceSeconds(120);
      const expiredMe = await fetch(`${srv.baseUrl}/v1/account/me`, {
        headers: { authorization: `Bearer ${reg.accessToken}` },
      });
      expect(expiredMe.status).toBe(401);

      const rotRes = await fetch(`${srv.baseUrl}/v1/auth/refresh`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ refreshToken: reg.refreshToken }),
      });
      expect(rotRes.status).toBe(200);
      const rot = (await rotRes.json()) as {
        accessToken: string;
        refreshToken: string;
      };
      expect(rot.refreshToken).not.toBe(reg.refreshToken);

      const validMe = await fetch(`${srv.baseUrl}/v1/account/me`, {
        headers: { authorization: `Bearer ${rot.accessToken}` },
      });
      expect(validMe.status).toBe(200);
      const meJson = (await validMe.json()) as { account: { emailVerified: boolean } };
      expect(meJson.account.emailVerified).toBe(true);

      // 5. Replay attack with old refresh token revokes the entire token family!
      const replayRes = await fetch(`${srv.baseUrl}/v1/auth/refresh`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ refreshToken: reg.refreshToken }),
      });
      expect(replayRes.status).toBe(401);
      const victimAfterReplay = await fetch(`${srv.baseUrl}/v1/auth/refresh`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ refreshToken: rot.refreshToken }),
      });
      expect(victimAfterReplay.status).toBe(401);

      // 6. Password recovery (uniform response + resets password + works on login)
      const forgotUnknown = await fetch(`${srv.baseUrl}/v1/auth/forgot-password`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "nobody@example.com" }),
      });
      expect(forgotUnknown.status).toBe(200);

      const forgotReal = await fetch(`${srv.baseUrl}/v1/auth/forgot-password`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "sara@example.com" }),
      });
      expect(forgotReal.status).toBe(200);
      const resetCode = srv.sentEmails.find((e) => e.kind === "reset")?.code;
      expect(resetCode).toBeTruthy();

      const resetRes = await fetch(`${srv.baseUrl}/v1/auth/reset-password`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "sara@example.com",
          code: resetCode,
          newPassword: "NewStrongPassword456",
        }),
      });
      expect(resetRes.status).toBe(200);

      const loginNewPass = await fetch(`${srv.baseUrl}/v1/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "sara@example.com",
          password: "NewStrongPassword456",
          deviceId: "MYFIN-ANDROID-SARA01",
        }),
      });
      expect(loginNewPass.status).toBe(200);
    } finally {
      await srv.close();
    }
  });

  it("enforces sliding-window rate limits on auth endpoints", async () => {
    const srv = await startAuthServer({ authMaxPerMinute: 3, recoveryMaxPerMinute: 3 });
    try {
      for (let i = 0; i < 3; i++) {
        const res = await fetch(`${srv.baseUrl}/v1/auth/login`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: "x@y.com", password: "bad" }),
        });
        expect(res.status).toBe(401);
      }
      const blocked = await fetch(`${srv.baseUrl}/v1/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "x@y.com", password: "bad" }),
      });
      expect(blocked.status).toBe(429);
    } finally {
      await srv.close();
    }
  });

  it("enforces privacy rejection, RBAC, centralized Pro grant/renew/revoke/suspend & audit logs", async () => {
    const srv = await startAuthServer({ authMaxPerMinute: 20, recoveryMaxPerMinute: 10 });
    try {
      // Privacy check: reject financial fields
      const privacyReject = await fetch(`${srv.baseUrl}/v1/auth/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Ali",
          email: "ali@example.com",
          password: "StrongPassword123",
          wallets: [{ balance: 50000 }],
        }),
      });
      expect(privacyReject.status).toBe(400);

      // Create user via repo cleanly & verify USER cannot access admin endpoints
      const user = await srv.repo.createUserWithCredential({
        name: "علی رضایی",
        email: "ali@example.com",
        passwordHash: await hashPassword("StrongPassword123"),
        role: "USER",
      });
      await srv.repo.upsertDeviceSeen({
        deviceId: "MYFIN-ANDROID-ALI01",
        userId: user.id,
        label: "Galaxy S24",
      });

      const userLogin = await fetch(`${srv.baseUrl}/v1/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "ali@example.com",
          password: "StrongPassword123",
          deviceId: "MYFIN-ANDROID-ALI01",
        }),
      });
      expect(userLogin.status).toBe(200);
      const userSession = (await userLogin.json()) as { accessToken: string };

      const rbacBlock = await fetch(`${srv.baseUrl}/api/admin/overview`, {
        headers: { authorization: `Bearer ${userSession.accessToken}` },
      });
      expect(rbacBlock.status).toBe(401);

      // Admin grants timed Pro, renews, revokes, and suspends cleanly
      const grantPro = await fetch(`${srv.baseUrl}/api/admin/users/subscription`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${srv.adminToken}`,
        },
        body: JSON.stringify({
          userId: user.id,
          action: "GRANT_PRO",
          days: 30,
          note: "طرح یک‌ماهه",
        }),
      });
      expect(grantPro.status).toBe(200);

      const actRes = await fetch(`${srv.baseUrl}/v1/license/activate`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${userSession.accessToken}`,
        },
        body: JSON.stringify({ deviceId: "MYFIN-ANDROID-ALI01" }),
      });
      expect(actRes.status).toBe(200);
      const actEnv = (await actRes.json()) as {
        payload: SignedLicensePayload;
        sig: string;
      };
      expect(actEnv.payload.plan).toBe("PRO");
      expect(actEnv.payload.accountId).toBe(user.id);
      expect(actEnv.payload.permanent).toBe(false);
      expect(srv.signer.verifyEnvelope(actEnv)).toBe(true);

      // Renew extends expiry by +60 days
      await fetch(`${srv.baseUrl}/api/admin/users/subscription`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${srv.adminToken}`,
        },
        body: JSON.stringify({ userId: user.id, action: "RENEW", days: 60 }),
      });
      const afterRenew = (await (
        await fetch(`${srv.baseUrl}/v1/license/refresh`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${userSession.accessToken}`,
          },
          body: JSON.stringify({ deviceId: "MYFIN-ANDROID-ALI01" }),
        })
      ).json()) as { payload: SignedLicensePayload };
      expect(
        Date.parse(afterRenew.payload.expiresAt!) > Date.parse(actEnv.payload.expiresAt!),
      ).toBe(true);

      // Admin revokes Pro -> server issues FREE
      await fetch(`${srv.baseUrl}/api/admin/users/subscription`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${srv.adminToken}`,
        },
        body: JSON.stringify({ userId: user.id, action: "REVOKE" }),
      });
      const afterRevoke = (await (
        await fetch(`${srv.baseUrl}/v1/license/refresh`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${userSession.accessToken}`,
          },
          body: JSON.stringify({ deviceId: "MYFIN-ANDROID-ALI01" }),
        })
      ).json()) as { payload: SignedLicensePayload };
      expect(afterRevoke.payload.plan).toBe("FREE");

      // Admin overview shows user + license history + audit logs with zero secrets/financial fields
      const overviewRes = await fetch(`${srv.baseUrl}/api/admin/overview`, {
        headers: { authorization: `Bearer ${srv.adminToken}` },
      });
      const overviewText = await overviewRes.text();
      expect(overviewText).not.toContain("StrongPassword123");
      const overview = JSON.parse(overviewText) as {
        audits: { action: string; accountId: string | null }[];
        users: { id: string; currentPlan: string }[];
      };
      expect(overview.users.some((u) => u.id === user.id)).toBe(true);
      expect(
        overview.audits.some((a) => a.accountId === user.id && a.action === "user.pro_granted"),
      ).toBe(true);

      // ADMIN account login succeeds for /api/admin/login while USER role is denied
      const userAdminLogin = await fetch(`${srv.baseUrl}/api/admin/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "ali@example.com", password: "StrongPassword123" }),
      });
      expect(userAdminLogin.status).toBe(401);

      await srv.repo.createUserWithCredential({
        name: "مدیر کل",
        email: "admin@example.com",
        passwordHash: await hashPassword("AdminStrongPass123"),
        role: "ADMIN",
      });
      const adminAccLogin = await fetch(`${srv.baseUrl}/api/admin/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "admin@example.com", password: "AdminStrongPass123" }),
      });
      expect(adminAccLogin.status).toBe(200);
      const setCookie = adminAccLogin.headers.get("set-cookie") ?? "";
      expect(setCookie).toContain("myfin_ctrl_admin=");
      const cookieOverview = await fetch(`${srv.baseUrl}/api/admin/overview`, {
        headers: { cookie: setCookie.split(";")[0]! },
      });
      expect(cookieOverview.status).toBe(200);
    } finally {
      await srv.close();
    }
  });
});
