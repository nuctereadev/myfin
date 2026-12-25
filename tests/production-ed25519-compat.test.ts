import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { Ed25519Signer } from "../backend/src/crypto.ts";
import { parseLicenseTokenInput, verifyLicenseEnvelope } from "@/lib/licensing/verifier";

function loadBackendEnv(): { privatePem: string; publicHex: string } {
  if (process.env.ED25519_PRIVATE_KEY_PEM && process.env.ED25519_PUBLIC_KEY_HEX) {
    return {
      privatePem: (function(){const v=process.env.ED25519_PRIVATE_KEY_PEM!;let pem="";for(let i=0;i<v.length;i++){if(v.charCodeAt(i)===92 && v.charCodeAt(i+1)===110){pem+="\n";i++;}else{pem+=v[i];}}return pem;})(),
      publicHex: process.env.ED25519_PUBLIC_KEY_HEX.trim(),
    };
  }
  const raw = readFileSync("backend/.env", "utf8");
  const privMatch = raw.match(/ED25519_PRIVATE_KEY_PEM="([^"]+)"/);
  const pubMatch = raw.match(/^ED25519_PUBLIC_KEY_HEX=(.+)$/m);
  if (!privMatch || !pubMatch) throw new Error("backend/.env missing Ed25519 keys");
  return {
    privatePem: (function(){let pem="";const esc=privMatch[1]!;for(let i=0;i<esc.length;i++){if(esc.charCodeAt(i)===92 && esc.charCodeAt(i+1)===110){pem+="\n";i++;}else{pem+=esc[i];}}return pem;})(),
    publicHex: pubMatch[1]!.trim(),
  };
}

describe("Production Ed25519 key compatibility (backend signer vs mobile verifier)", () => {
  const { privatePem, publicHex } = loadBackendEnv();
  const signer = new Ed25519Signer(privatePem, publicHex);

  it("backend loads the production private key and derives the matching public key", () => {
    expect(publicHex).toMatch(/^[0-9a-f]{64}$/);
    expect(signer.publicKeyHex).toBe(publicHex);
  });

  it("signs a v2 license that the mobile verifier accepts", () => {
    const now = new Date("2026-12-25T10:00:00Z");
    const env = signer.signPayload({
      v: 2 as const,
      kind: "myfin.license" as const,
      licenseId: "prod-license-1",
      accountId: "user-123",
      jti: "jti-prod-1",
      deviceId: "DEVICE-PROD-A",
      plan: "PRO" as const,
      permanent: false,
      suspended: false,
      revoked: false,
      issuedAt: "2026-12-20T00:00:00.000Z",
      expiresAt: "2027-01-20T00:00:00.000Z",
      maxOfflineDays: 30,
    });
    const parsed = parseLicenseTokenInput(env.token);
    expect(parsed).not.toBeNull();
    const res = verifyLicenseEnvelope({
      envelope: parsed,
      publicKeyHex: publicHex,
      deviceId: "DEVICE-PROD-A",
      expectedAccountId: "user-123",
      now,
    });
    expect(res.snapshot.valid).toBe(true);
    expect(res.snapshot.plan).toBe("PRO");
  });

  it("rejects an invalid signature", () => {
    const env = signer.signPayload({
      v: 2 as const,
      kind: "myfin.license" as const,
      licenseId: "prod-license-2",
      accountId: "user-123",
      jti: "jti-prod-2",
      deviceId: "DEVICE-PROD-A",
      plan: "PRO" as const,
      permanent: false,
      suspended: false,
      issuedAt: "2026-12-20T00:00:00.000Z",
      expiresAt: "2027-01-20T00:00:00.000Z",
      maxOfflineDays: 30,
    });
    const parsed = parseLicenseTokenInput(env.token)!;
    const bad = { ...parsed, sig: parsed.sig.slice(0, -4) + "AAAA" };
    const res = verifyLicenseEnvelope({
      envelope: bad,
      publicKeyHex: publicHex,
      deviceId: "DEVICE-PROD-A",
      now: new Date("2026-12-25T10:00:00Z"),
    });
    expect(res.snapshot.valid).toBe(false);
    expect(res.snapshot.reason).toBe("invalid_signature");
  });

  it("rejects a modified payload (signature mismatch)", () => {
    const env = signer.signPayload({
      v: 2 as const,
      kind: "myfin.license" as const,
      licenseId: "prod-license-3",
      accountId: "user-123",
      jti: "jti-prod-3",
      deviceId: "DEVICE-PROD-A",
      plan: "PRO" as const,
      permanent: false,
      suspended: false,
      issuedAt: "2026-12-20T00:00:00.000Z",
      expiresAt: "2027-01-20T00:00:00.000Z",
      maxOfflineDays: 30,
    });
    const parsed = parseLicenseTokenInput(env.token)!;
    const tampered = { ...parsed, payload: { ...parsed.payload, expiresAt: "2099-01-01T00:00:00.000Z" } };
    const res = verifyLicenseEnvelope({
      envelope: tampered,
      publicKeyHex: publicHex,
      deviceId: "DEVICE-PROD-A",
      now: new Date("2026-12-25T10:00:00Z"),
    });
    expect(res.snapshot.valid).toBe(false);
    expect(res.snapshot.reason).toBe("invalid_signature");
  });

  it("rejects wrong device id", () => {
    const env = signer.signPayload({
      v: 2 as const,
      kind: "myfin.license" as const,
      licenseId: "prod-license-4",
      accountId: "user-123",
      jti: "jti-prod-4",
      deviceId: "DEVICE-PROD-A",
      plan: "PRO" as const,
      permanent: false,
      suspended: false,
      issuedAt: "2026-12-20T00:00:00.000Z",
      expiresAt: "2027-01-20T00:00:00.000Z",
      maxOfflineDays: 30,
    });
    const parsed = parseLicenseTokenInput(env.token)!;
    const res = verifyLicenseEnvelope({
      envelope: parsed,
      publicKeyHex: publicHex,
      deviceId: "DEVICE-OTHER",
      now: new Date("2026-12-25T10:00:00Z"),
    });
    expect(res.snapshot.valid).toBe(false);
    expect(res.snapshot.reason).toBe("device_mismatch");
  });

  it("rejects wrong account id", () => {
    const env = signer.signPayload({
      v: 2 as const,
      kind: "myfin.license" as const,
      licenseId: "prod-license-5",
      accountId: "user-123",
      jti: "jti-prod-5",
      deviceId: "DEVICE-PROD-A",
      plan: "PRO" as const,
      permanent: false,
      suspended: false,
      issuedAt: "2026-12-20T00:00:00.000Z",
      expiresAt: "2027-01-20T00:00:00.000Z",
      maxOfflineDays: 30,
    });
    const parsed = parseLicenseTokenInput(env.token)!;
    const res = verifyLicenseEnvelope({
      envelope: parsed,
      publicKeyHex: publicHex,
      deviceId: "DEVICE-PROD-A",
      expectedAccountId: "user-999",
      now: new Date("2026-12-25T10:00:00Z"),
    });
    expect(res.snapshot.valid).toBe(false);
    expect(res.snapshot.reason).toBe("account_mismatch");
  });

  it("rejects expired license", () => {
    const env = signer.signPayload({
      v: 2 as const,
      kind: "myfin.license" as const,
      licenseId: "prod-license-6",
      accountId: "user-123",
      jti: "jti-prod-6",
      deviceId: "DEVICE-PROD-A",
      plan: "PRO" as const,
      permanent: false,
      suspended: false,
      issuedAt: "2026-12-20T00:00:00.000Z",
      expiresAt: "2026-12-24T00:00:00.000Z",
      maxOfflineDays: 30,
    });
    const parsed = parseLicenseTokenInput(env.token)!;
    const res = verifyLicenseEnvelope({
      envelope: parsed,
      publicKeyHex: publicHex,
      deviceId: "DEVICE-PROD-A",
      now: new Date("2026-12-25T10:00:00Z"),
    });
    expect(res.snapshot.valid).toBe(false);
    expect(res.snapshot.reason).toBe("expired");
  });

  it("recognizes permanent Pro license", () => {
    const env = signer.signPayload({
      v: 2 as const,
      kind: "myfin.license" as const,
      licenseId: "prod-license-7",
      accountId: "user-123",
      jti: "jti-prod-7",
      deviceId: "DEVICE-PROD-A",
      plan: "PRO" as const,
      permanent: true,
      suspended: false,
      issuedAt: "2026-12-20T00:00:00.000Z",
      expiresAt: null,
      maxOfflineDays: 3650,
    });
    const parsed = parseLicenseTokenInput(env.token)!;
    const res = verifyLicenseEnvelope({
      envelope: parsed,
      publicKeyHex: publicHex,
      deviceId: "DEVICE-PROD-A",
      now: new Date("2026-12-25T10:00:00Z"),
    });
    expect(res.snapshot.valid).toBe(true);
    expect(res.snapshot.plan).toBe("PRO");
    expect(res.permanent).toBe(true);
  });
});
