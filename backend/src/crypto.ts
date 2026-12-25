import {
  createHash,
  createHmac,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  timingSafeEqual,
  verify,
  type KeyObject,
} from "node:crypto";
import type { SignedEnvelope } from "./types.ts";

export function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalStringify(item)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((key) => obj[key] !== undefined)
    .sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${canonicalStringify(obj[key])}`)
    .join(",")}}`;
}

export interface Ed25519KeyPair {
  privateKeyPem: string;
  publicKeyHex: string;
}

const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

export function publicKeyHexToKeyObject(hex: string): KeyObject {
  const raw = Buffer.from(hex, "hex");
  if (raw.length !== 32) {
    throw new Error("Ed25519 public key must be 32 bytes (64 hex chars)");
  }
  return createPublicKey({
    key: Buffer.concat([ED25519_SPKI_PREFIX, raw]),
    format: "der",
    type: "spki",
  });
}

export function generateEd25519KeyPair(): Ed25519KeyPair {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const privateKeyPem = privateKey
    .export({ format: "pem", type: "pkcs8" })
    .toString();
  const spki = publicKey.export({ format: "der", type: "spki" });
  const rawPub = spki.subarray(spki.length - 32);
  return {
    privateKeyPem,
    publicKeyHex: rawPub.toString("hex"),
  };
}

export class Ed25519Signer {
  readonly privateKey: KeyObject;
  readonly publicKey: KeyObject;
  readonly publicKeyHex: string;

  constructor(privateKeyPem: string, expectedPublicKeyHex?: string) {
    this.privateKey = createPrivateKey(privateKeyPem);
    const derivedPub = createPublicKey(this.privateKey);
    const spki = derivedPub.export({ format: "der", type: "spki" });
    const rawHex = spki.subarray(spki.length - 32).toString("hex");
    if (
      expectedPublicKeyHex &&
      expectedPublicKeyHex.toLowerCase() !== rawHex.toLowerCase()
    ) {
      throw new Error("ED25519_PUBLIC_KEY_HEX does not match private key");
    }
    this.publicKey = derivedPub;
    this.publicKeyHex = rawHex;
  }

  signPayload<T extends object>(payload: T): SignedEnvelope<T> {
    const canonical = canonicalStringify(payload);
    const bytes = Buffer.from(canonical, "utf8");
    const sigBytes = sign(null, bytes, this.privateKey);
    const sig = sigBytes.toString("base64url");
    const encodedPayload = bytes.toString("base64url");
    return {
      payload,
      sig,
      publicKeyHex: this.publicKeyHex,
      token: `MYFIN1.${encodedPayload}.${sig}`,
    };
  }

  verifyEnvelope<T extends object>(envelope: { payload: T; sig: string }): boolean {
    const bytes = Buffer.from(canonicalStringify(envelope.payload), "utf8");
    const sigBytes = Buffer.from(envelope.sig, "base64url");
    if (sigBytes.length !== 64) return false;
    return verify(null, bytes, this.publicKey, sigBytes);
  }
}

export function createAdminSessionCookie(secret: string, ttlSeconds = 43_200): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = Buffer.from(JSON.stringify({ role: "admin", exp })).toString(
    "base64url",
  );
  const mac = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${mac}`;
}

export function verifyAdminSessionCookie(
  cookieValue: string | undefined,
  secret: string,
): boolean {
  if (!cookieValue) return false;
  const parts = cookieValue.split(".");
  if (parts.length !== 2) return false;
  const [payload, mac] = parts;
  if (!payload || !mac) return false;
  const expected = createHmac("sha256", secret).update(payload).digest("base64url");
  const a = Buffer.from(mac, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      exp?: number;
      role?: string;
    };
    return (
      decoded.role === "admin" &&
      typeof decoded.exp === "number" &&
      decoded.exp > Math.floor(Date.now() / 1000)
    );
  } catch {
    return false;
  }
}

export function safeTokenCompare(provided: string, expected: string): boolean {
  if (!expected) return false;
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}
