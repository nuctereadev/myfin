import { describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Ed25519Signer, generateEd25519KeyPair } from "../backend/src/crypto.ts";
import { parseLicenseTokenInput, verifyConfigEnvelope, verifyLicenseEnvelope } from "@/lib/licensing/verifier";
import { openLocalDatabase } from "@/lib/local/database";
import { createLocalStore } from "@/lib/local/store";
import { resolveLocalEntitlements } from "@/lib/local/entitlements";
import { NodeSqlDriver } from "./helpers/node-sql-driver";

async function openTempDriver() {
  const dir = mkdtempSync(path.join(tmpdir(), "myfin-license-"));
  const driver = new NodeSqlDriver(path.join(dir, "myfin.db"));
  await openLocalDatabase({ driver });
  return {
    driver,
    cleanup: async () => {
      await driver.close().catch(() => undefined);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

describe("Phase 6 offline Ed25519 licensing", () => {
  it("verifies real Node-signed Ed25519 license tokens offline, rejects tampering, device mismatch, expiry, and clock rollback", () => {
    const keys = generateEd25519KeyPair();
    const signer = new Ed25519Signer(keys.privateKeyPem, keys.publicKeyHex);
    const baseNow = new Date("2026-12-25T10:00:00Z");

    const signedPro = signer.signPayload({
      v: 1 as const,
      kind: "myfin.license" as const,
      jti: "lic-1",
      deviceId: "MYFIN-ANDROID-DEVICE-A",
      plan: "PRO" as const,
      permanent: false,
      suspended: false,
      issuedAt: "2026-12-20T00:00:00.000Z",
      expiresAt: "2027-01-20T00:00:00.000Z",
      maxOfflineDays: 365,
    });

    const parsed = parseLicenseTokenInput(signedPro.token);
    expect(parsed).not.toBeNull();

    // 1. Valid active Pro
    const validRes = verifyLicenseEnvelope({
      envelope: parsed,
      publicKeyHex: keys.publicKeyHex,
      deviceId: "MYFIN-ANDROID-DEVICE-A",
      now: baseNow,
      lastSeenMonotonicMs: baseNow.getTime() - 1000,
    });
    expect(validRes.snapshot.valid).toBe(true);
    expect(validRes.snapshot.plan).toBe("PRO");
    expect(resolveLocalEntitlements(validRes.snapshot).plan).toBe("PRO");

    // 2. Tampered payload rejected
    const tampered = {
      ...parsed!,
      payload: { ...parsed!.payload, expiresAt: "2099-01-01T00:00:00.000Z" },
    };
    const tamperedRes = verifyLicenseEnvelope({
      envelope: tampered,
      publicKeyHex: keys.publicKeyHex,
      deviceId: "MYFIN-ANDROID-DEVICE-A",
      now: baseNow,
    });
    expect(tamperedRes.snapshot.valid).toBe(false);
    expect(tamperedRes.snapshot.reason).toBe("invalid_signature");
    expect(resolveLocalEntitlements(tamperedRes.snapshot).plan).toBe("FREE");

    // 3. Wrong device rejected
    const mismatchRes = verifyLicenseEnvelope({
      envelope: parsed,
      publicKeyHex: keys.publicKeyHex,
      deviceId: "OTHER-DEVICE-B",
      now: baseNow,
    });
    expect(mismatchRes.snapshot.valid).toBe(false);
    expect(mismatchRes.snapshot.reason).toBe("device_mismatch");

    // 4. Expired rejected
    const expiredRes = verifyLicenseEnvelope({
      envelope: parsed,
      publicKeyHex: keys.publicKeyHex,
      deviceId: "MYFIN-ANDROID-DEVICE-A",
      now: new Date("2027-02-01T00:00:00Z"),
    });
    expect(expiredRes.snapshot.valid).toBe(false);
    expect(expiredRes.snapshot.reason).toBe("expired");
    expect(expiredRes.snapshot.plan).toBe("FREE");

    // 5. Clock rollback (moving phone clock backwards 1 hour) rejected
    const rollbackRes = verifyLicenseEnvelope({
      envelope: parsed,
      publicKeyHex: keys.publicKeyHex,
      deviceId: "MYFIN-ANDROID-DEVICE-A",
      now: new Date(baseNow.getTime() - 3600_000),
      lastSeenMonotonicMs: baseNow.getTime(),
    });
    expect(rollbackRes.snapshot.valid).toBe(false);
    expect(rollbackRes.snapshot.reason).toBe("clock_rollback");
  });

  it("supports permanent owner Pro license and caches last valid signed config offline", () => {
    const keys = generateEd25519KeyPair();
    const signer = new Ed25519Signer(keys.privateKeyPem, keys.publicKeyHex);

    const permanentOwner = signer.signPayload({
      v: 1 as const,
      kind: "myfin.license" as const,
      jti: "owner-1",
      deviceId: "OWNER-PHONE-001",
      plan: "PRO" as const,
      permanent: true,
      suspended: false,
      issuedAt: "2026-12-25T00:00:00.000Z",
      expiresAt: null,
      maxOfflineDays: 36500,
    });

    const farFuture = new Date("2040-01-01T00:00:00Z");
    const res = verifyLicenseEnvelope({
      envelope: parseLicenseTokenInput(permanentOwner.token),
      publicKeyHex: keys.publicKeyHex,
      deviceId: "OWNER-PHONE-001",
      now: farFuture,
      lastSeenMonotonicMs: new Date("2039-12-31T00:00:00Z").getTime(),
    });
    expect(res.snapshot.valid).toBe(true);
    expect(res.snapshot.plan).toBe("PRO");
    expect(res.snapshot.reason).toBe("permanent_owner");
    expect(res.permanent).toBe(true);

    // Offline cached config remains usable cleanly when past soft expiry
    const cfg = signer.signPayload({
      v: 1 as const,
      kind: "myfin.config" as const,
      version: 3,
      issuedAt: "2026-12-01T00:00:00.000Z",
      expiresAt: "2026-12-08T00:00:00.000Z",
      minSupportedVersion: "1.0.0",
      latestVersion: "1.0.0",
      maintenanceMode: false,
      ads: {
        enabled: false,
        placements: { dashboardBanner: false, reportsInterstitial: false, settingsBanner: false },
      },
      featureFlags: { tasks: true },
      limits: { freeMaxBudgets: 5, freeMaxGoals: 3, freeHistoryMonths: 3 },
    });
    const offlineCfg = verifyConfigEnvelope({
      envelope: { payload: cfg.payload, sig: cfg.sig },
      publicKeyHex: keys.publicKeyHex,
      now: new Date("2026-12-25T00:00:00Z"),
    });
    expect(offlineCfg.valid).toBe(true);
    expect(offlineCfg.stale).toBe(true);
    expect(offlineCfg.payload?.ads.enabled).toBe(false);
  });

  it("preserves all previously created Pro data cleanly after Pro expires to Free", async () => {
    const keys = generateEd25519KeyPair();
    const signer = new Ed25519Signer(keys.privateKeyPem, keys.publicKeyHex);
    const { driver, cleanup } = await openTempDriver();
    try {
      const signed = signer.signPayload({
        v: 1 as const,
        kind: "myfin.license" as const,
        jti: "lic-exp",
        deviceId: "DEV-LAPSE",
        plan: "PRO" as const,
        permanent: false,
        suspended: false,
        issuedAt: "2026-12-01T00:00:00.000Z",
        expiresAt: "2026-12-20T00:00:00.000Z",
        maxOfflineDays: 30,
      });

      let currentNow = new Date("2026-12-10T10:00:00Z");
      const store = createLocalStore({
        driver,
        now: () => currentNow,
        getLicense: () =>
          verifyLicenseEnvelope({
            envelope: parseLicenseTokenInput(signed.token),
            publicKeyHex: keys.publicKeyHex,
            deviceId: "DEV-LAPSE",
            now: currentNow,
          }).snapshot,
      });

      // Create Pro wallets while active
      expect((await store.getEntitlements()).plan).toBe("PRO");
      await store.wallets.createWallet({ name: "حساب پس‌انداز Pro", type: "SAVINGS" });
      await store.wallets.createWallet({ name: "حساب دوم Pro", type: "BANK" });
      const beforeWallets = (await store.wallets.getOverview()).wallets;
      expect(beforeWallets.length).toBe(2);

      // Advance clock past expiry -> plan lapses to FREE, but existing data remains intact & readable
      currentNow = new Date("2026-12-25T10:00:00Z");
      expect((await store.getEntitlements()).plan).toBe("FREE");
      const afterWallets = (await store.wallets.getOverview()).wallets;
      expect(afterWallets.length).toBe(2);
      // Creating a new extra wallet is blocked under Free, without wiping existing ones
      const blocked = await store.wallets.createWallet({ name: "جدید در رایگان", type: "CASH" });
      expect(blocked.ok).toBe(false);
    } finally {
      await cleanup();
    }
  });

  it("supports v2 licenses (licenseId, accountId, revoked, maxOfflineDays grace) and keeps tokens out of localStorage", async () => {
    const {
      activateOfflineLicenseToken,
      clearLocalLicense,
      evaluateLocalLicense,
      getLocalDeviceId,
    } = await import("@/lib/licensing/client-store");
    const {
      createInMemorySecureVault,
      resetSecureVaultForTests,
      setSecureVaultBackendForTests,
    } = await import("@/lib/licensing/secure-storage");

    const keys = generateEd25519KeyPair();
    const signer = new Ed25519Signer(keys.privateKeyPem, keys.publicKeyHex);
    const baseNow = new Date("2026-12-25T10:00:00Z");

    // v2 license payload with licenseId & accountId
    const v2Active = signer.signPayload({
      v: 2 as const,
      kind: "myfin.license" as const,
      licenseId: "lic-v2-100",
      accountId: "user-acc-1",
      jti: "jti-v2-100",
      deviceId: "MYFIN-ANDROID-V2",
      plan: "PRO" as const,
      permanent: false,
      suspended: false,
      revoked: false,
      issuedAt: "2026-12-20T00:00:00.000Z",
      expiresAt: "2027-06-01T00:00:00.000Z",
      maxOfflineDays: 14,
    });

    // Valid within maxOfflineDays & matching accountId
    const okV2 = verifyLicenseEnvelope({
      envelope: parseLicenseTokenInput(v2Active.token),
      publicKeyHex: keys.publicKeyHex,
      deviceId: "MYFIN-ANDROID-V2",
      expectedAccountId: "user-acc-1",
      now: baseNow,
      lastVerifiedAtMs: new Date("2026-12-21T00:00:00Z").getTime(),
    });
    expect(okV2.snapshot.valid).toBe(true);
    expect(okV2.snapshot.plan).toBe("PRO");
    expect(okV2.snapshot.licenseId).toBe("lic-v2-100");
    expect(okV2.snapshot.accountId).toBe("user-acc-1");

    // Offline grace interval expired (> 14 days without server verification)
    const graceExpired = verifyLicenseEnvelope({
      envelope: parseLicenseTokenInput(v2Active.token),
      publicKeyHex: keys.publicKeyHex,
      deviceId: "MYFIN-ANDROID-V2",
      expectedAccountId: "user-acc-1",
      now: new Date("2027-01-10T00:00:00Z"),
      lastVerifiedAtMs: new Date("2026-12-21T00:00:00Z").getTime(),
    });
    expect(graceExpired.snapshot.valid).toBe(false);
    expect(graceExpired.snapshot.reason).toBe("offline_grace_expired");
    expect(graceExpired.snapshot.plan).toBe("FREE");

    // Account mismatch rejected
    const wrongAccount = verifyLicenseEnvelope({
      envelope: parseLicenseTokenInput(v2Active.token),
      publicKeyHex: keys.publicKeyHex,
      deviceId: "MYFIN-ANDROID-V2",
      expectedAccountId: "user-acc-2",
      now: baseNow,
    });
    expect(wrongAccount.snapshot.valid).toBe(false);
    expect(wrongAccount.snapshot.reason).toBe("account_mismatch");

    // Revoked v2 payload rejected
    const revokedEnv = signer.signPayload({
      ...v2Active.payload,
      revoked: true,
    });
    const revokedRes = verifyLicenseEnvelope({
      envelope: parseLicenseTokenInput(revokedEnv.token),
      publicKeyHex: keys.publicKeyHex,
      deviceId: "MYFIN-ANDROID-V2",
      now: baseNow,
    });
    expect(revokedRes.snapshot.valid).toBe(false);
    expect(revokedRes.snapshot.reason).toBe("revoked");

    // Ensure secure vault stores license without ever touching localStorage
    const lsSets: string[] = [];
    (globalThis as unknown as { window?: unknown }).window = {
      localStorage: {
        getItem: () => null,
        setItem: (k: string) => lsSets.push(k),
        removeItem: () => undefined,
      },
    };
    const vault = createInMemorySecureVault();
    setSecureVaultBackendForTests(vault);
    try {
      const freshV2 = signer.signPayload({
        ...v2Active.payload,
        deviceId: await getLocalDeviceId(),
        issuedAt: new Date(Date.now() - 60_000).toISOString(),
        expiresAt: new Date(Date.now() + 86_400_000 * 30).toISOString(),
      });
      const act = await activateOfflineLicenseToken(
        freshV2.token,
        keys.publicKeyHex,
        "user-acc-1",
      );
      expect(act.ok).toBe(true);
      expect(lsSets).toHaveLength(0);
      expect(await vault.getItem("myfin:license:envelope:v1")).not.toBeNull();

      const evalAfter = await evaluateLocalLicense(keys.publicKeyHex, "user-acc-1");
      expect(evalAfter.snapshot.valid).toBe(true);
      expect(evalAfter.snapshot.plan).toBe("PRO");

      await clearLocalLicense();
      const evalCleared = await evaluateLocalLicense(keys.publicKeyHex, "user-acc-1");
      expect(evalCleared.snapshot.valid).toBe(false);
    } finally {
      resetSecureVaultForTests();
      delete (globalThis as unknown as { window?: unknown }).window;
    }
  });
});
