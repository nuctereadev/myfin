import { describe, expect, it } from "vitest";
import http from "node:http";
import { Readable } from "node:stream";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { generateEd25519KeyPair, Ed25519Signer } from "../backend/src/crypto.ts";
import { MemoryControlPlaneRepo } from "../backend/src/repo.ts";
import { createControlPlaneHandler } from "../backend/src/server.ts";
import { openLocalDatabase } from "@/lib/local/database";
import { createLocalStore } from "@/lib/local/store";
import { NodeSqlDriver } from "./helpers/node-sql-driver";
import {
  createInMemorySecureVault,
  resetSecureVaultForTests,
  setSecureVaultBackendForTests,
} from "@/lib/licensing/secure-storage";
import { evaluateLocalLicense } from "@/lib/licensing/client-store";
import {
  cancelPendingAccountSwitch,
  confirmPasswordReset,
  confirmPendingAccountSwitch,
  deactivateCurrentDeviceLicense,
  fetchRemoteAccountProfile,
  inspectLocalFinancialSummary,
  isGuestModeDismissed,
  loginWithEmail,
  logoutAccount,
  readAuthSession,
  refreshAuthSession,
  refreshLicenseAndConfig,
  registerWithEmail,
  requestEmailVerificationCode,
  confirmEmailVerificationCode,
  requestPasswordRecovery,
  setGuestModeDismissed,
} from "@/lib/licensing/account-client";

async function startSpyControlServer() {
  const keys = generateEd25519KeyPair();
  const signer = new Ed25519Signer(keys.privateKeyPem, keys.publicKeyHex);
  const repo = new MemoryControlPlaneRepo();
  const capturedBodies: string[] = [];
  const sentEmails: { kind: "verify" | "reset"; to: string; code: string }[] = [];
  const adminToken = "admin-secret-token";

  const handler = createControlPlaneHandler({
    repo,
    signer,
    adminSecret: "auth-secret-material-very-strong-123",
    adminAccessToken: adminToken,
    rateLimits: {
      authMaxPerMinute: 60,
      recoveryMaxPerMinute: 30,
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

  const proxy = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const bodyBuf = Buffer.concat(chunks);
      capturedBodies.push(bodyBuf.toString("utf8"));
      const fakeReq = Object.assign(
        new Readable({
          read() {
            this.push(bodyBuf);
            this.push(null);
          },
        }),
        {
          method: req.method,
          url: req.url,
          headers: req.headers,
          socket: req.socket,
        },
      ) as unknown as http.IncomingMessage;
      void handler(fakeReq, res);
    });
  });

  await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", () => resolve()));
  const addr = proxy.address();
  if (!addr || typeof addr === "string") throw new Error("Failed to bind proxy server");
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    publicKeyHex: keys.publicKeyHex,
    adminToken,
    repo,
    capturedBodies,
    sentEmails,
    close: () =>
      new Promise<void>((resolve) => {
        proxy.close(() => resolve());
      }),
  };
}

async function openTempLocalDb() {
  const dir = mkdtempSync(path.join(tmpdir(), "myfin-account-safety-"));
  const driver = new NodeSqlDriver(dir);
  await openLocalDatabase({ driver });
  return {
    driver,
    cleanup: async () => {
      await driver.close().catch(() => undefined);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

describe("Stage D Android account lifecycle, Keystore isolation & financial preservation", () => {
  it("keeps auth tokens out of localStorage, rotates tokens, verifies Pro, preserves financial DB on logout & protects account switching", async () => {
    const srv = await startSpyControlServer();
    const { driver, cleanup } = await openTempLocalDb();
    const vault = createInMemorySecureVault();
    const localStorageWrites: string[] = [];

    (globalThis as unknown as { window?: unknown }).window = {
      localStorage: {
        getItem: () => null,
        setItem: (k: string) => localStorageWrites.push(k),
        removeItem: () => undefined,
      },
    };
    setSecureVaultBackendForTests(vault);

    try {
      // 1. Offline mode without an account works immediately & stores guest dismissal in SecureVault
      expect(await isGuestModeDismissed()).toBe(false);
      await setGuestModeDismissed(true);
      expect(await isGuestModeDismissed()).toBe(true);

      const store = createLocalStore({
        driver,
        getLicense: async () => (await evaluateLocalLicense(srv.publicKeyHex)).snapshot,
      });

      const initialTx = await store.transactions.create({
        title: "حقوق ماهانه",
        type: "INCOME",
        amount: "1500000",
        category: "salary",
        date: "2026-12-25",
        note: "درآمد شخصی آفلاین",
      });
      expect(initialTx.ok).toBe(true);

      // HTTPS-only rule enforced
      const insecureLogin = await loginWithEmail({
        email: "user@example.com",
        password: "StrongPassword123",
        baseUrl: "http://insecure.example.com",
        publicKeyOverride: srv.publicKeyHex,
        driver,
      });
      expect(insecureLogin.ok).toBe(false);

      // 2. Register User A online -> tokens stored ONLY in SecureVault (zero localStorage writes)
      const regA = await registerWithEmail({
        name: "سارا محمدی",
        email: "sara@example.com",
        password: "SaraPassword123",
        deviceLabel: "Pixel 8",
        baseUrl: srv.baseUrl,
        publicKeyOverride: srv.publicKeyHex,
        driver,
      });
      expect(regA.ok).toBe(true);
      if (!regA.ok) throw new Error(regA.error);
      expect(regA.session.email).toBe("sara@example.com");
      expect(localStorageWrites).toHaveLength(0);

      // Financial data remains strictly absent from every HTTP request body
      for (const body of srv.capturedBodies) {
        expect(body).not.toContain("درآمد شخصی آفلاین");
        expect(body).not.toContain("1500000");
        expect(body).not.toContain("transactions");
        expect(body).not.toContain("wallets");
      }

      // Verify email OTP flow
      const reqOtp = await requestEmailVerificationCode(srv.baseUrl);
      expect(reqOtp.ok).toBe(true);
      if (!reqOtp.ok) throw new Error(reqOtp.error);
      const otpCode = srv.sentEmails
        .filter((e) => e.kind === "verify" && e.to === "sara@example.com")
        .at(-1)?.code;
      expect(otpCode).toBeTruthy();

      const confirmOtp = await confirmEmailVerificationCode({
        code: otpCode!,
        baseUrl: srv.baseUrl,
      });
      expect(confirmOtp.ok).toBe(true);
      expect((await readAuthSession())?.emailVerified).toBe(true);

      // Admin grants Permanent Pro to User A -> refresh brings signed Pro license onto device
      const grantRes = await fetch(`${srv.baseUrl}/api/admin/users/subscription`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${srv.adminToken}`,
        },
        body: JSON.stringify({
          userId: regA.session.accountId,
          action: "PERMANENT_PRO",
          note: "لایسنس دائمی",
        }),
      });
      expect(grantRes.status).toBe(200);
      const licRefresh = await refreshLicenseAndConfig({
        baseUrl: srv.baseUrl,
        publicKeyOverride: srv.publicKeyHex,
      });
      expect(licRefresh.ok).toBe(true);
      if (!licRefresh.ok) throw new Error(licRefresh.error);
      expect(licRefresh.verifiedLicense.snapshot.plan).toBe("PRO");
      expect(licRefresh.verifiedLicense.permanent).toBe(true);
      expect((await store.getEntitlements()).plan).toBe("PRO");

      // Simulate accessToken expiration -> refreshAuthSession + fetchRemoteAccountProfile rotates refresh token seamlessly
      const beforeSession = (await readAuthSession())!;
      await vault.setItem(
        "myfin:auth:session:v1",
        JSON.stringify({ ...beforeSession, accessTokenExpiresAtMs: Date.now() - 5000 }),
      );
      const profileRes = await fetchRemoteAccountProfile(srv.baseUrl);
      expect(profileRes.ok).toBe(true);
      const afterRotate = (await readAuthSession())!;
      expect(afterRotate.refreshToken).not.toBe(beforeSession.refreshToken);

      // Add Pro wallets while authenticated
      const firstWallet = await store.wallets.createWallet({
        name: "کیف پول بانکی Pro",
        type: "BANK",
        initialBalance: "1500000",
      });
      expect(firstWallet.ok).toBe(true);
      const secondWallet = await store.wallets.createWallet({
        name: "پس‌انداز Pro",
        type: "SAVINGS",
        initialBalance: "2000000",
      });
      expect(secondWallet.ok).toBe(true);

      // 3. Logout even while offline preserves 100% of local financial data & removes tokens
      const logoutRes = await logoutAccount({ baseUrl: "http://127.0.0.1:1" });
      expect(logoutRes.ok).toBe(true);
      expect(logoutRes.serverNotified).toBe(false);
      expect(await readAuthSession()).toBeNull();
      expect((await store.getEntitlements()).plan).toBe("FREE");
      expect((await store.wallets.getOverview()).wallets.length).toBe(2);

      // User can continue using financial app offline after logging out
      const offlineTx = await store.transactions.create({
        title: "نانوایی محلی",
        type: "EXPENSE",
        amount: "25000",
        category: "food",
        date: "2026-12-25",
        note: "خرید نان آفلاین پس از خروج",
      });
      expect(offlineTx.ok).toBe(true);

      // 4. Another account (User B) registers & attempts to sign in on same device with existing financial data -> conflict prompt triggered!
      const regB = await registerWithEmail({
        name: "مهدی کریمی",
        email: "mahdi@example.com",
        password: "MahdiPassword123",
        baseUrl: srv.baseUrl,
        publicKeyOverride: srv.publicKeyHex,
        driver,
      });
      expect(regB.ok).toBe(false);
      if (regB.ok) throw new Error("Expected accountSwitchConflict");
      expect(regB.accountSwitchConflict).toBeDefined();
      expect(regB.accountSwitchConflict!.financialSummary.wallets).toBe(2);
      expect(regB.accountSwitchConflict!.financialSummary.transactions).toBe(2);

      // Cancel preserves signed-out state & all financial records
      await cancelPendingAccountSwitch(regB.accountSwitchConflict!);
      expect(await readAuthSession()).toBeNull();
      expect((await inspectLocalFinancialSummary(driver)).totalRecords).toBe(4);

      // Login as User B -> confirm account switch keeping local financial data intact
      const loginB = await loginWithEmail({
        email: "mahdi@example.com",
        password: "MahdiPassword123",
        baseUrl: srv.baseUrl,
        publicKeyOverride: srv.publicKeyHex,
        driver,
      });
      expect(loginB.ok).toBe(false);
      if (loginB.ok || !loginB.accountSwitchConflict) throw new Error("Expected conflict");

      const confirmedB = await confirmPendingAccountSwitch(loginB.accountSwitchConflict, {
        publicKeyOverride: srv.publicKeyHex,
        driver,
      });
      expect(confirmedB.ok).toBe(true);
      expect((await readAuthSession())?.email).toBe("mahdi@example.com");
      expect((await inspectLocalFinancialSummary(driver)).wallets).toBe(2);

      // Device deactivation clears active license without touching local data
      const deact = await deactivateCurrentDeviceLicense(srv.baseUrl);
      expect(deact.ok).toBe(true);
      expect((await inspectLocalFinancialSummary(driver)).transactions).toBe(2);

      // Password recovery + reset works cleanly
      const rec = await requestPasswordRecovery({ email: "mahdi@example.com", baseUrl: srv.baseUrl });
      expect(rec.ok).toBe(true);
      if (!rec.ok) throw new Error(rec.error);
      const resetCode = srv.sentEmails.find((e) => e.kind === "reset" && e.to === "mahdi@example.com")?.code;
      expect(resetCode).toBeTruthy();
      const resetRes = await confirmPasswordReset({
        email: "mahdi@example.com",
        token: resetCode!,
        newPassword: "MahdiNewPassword456",
        baseUrl: srv.baseUrl,
      });
      expect(resetRes.ok).toBe(true);
      const relogin = await loginWithEmail({
        email: "mahdi@example.com",
        password: "MahdiNewPassword456",
        baseUrl: srv.baseUrl,
        publicKeyOverride: srv.publicKeyHex,
        driver,
      });
      expect(relogin.ok).toBe(true);
      expect(localStorageWrites).toHaveLength(0);
    } finally {
      resetSecureVaultForTests();
      delete (globalThis as unknown as { window?: unknown }).window;
      await cleanup();
      await srv.close();
    }
  });
});
