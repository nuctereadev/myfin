import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import type { UserRole } from "./types.ts";

/** Exact Better Auth scrypt configuration so Web & Android credentials stay interchangeable. */
const SCRYPT_N = 16384;
const SCRYPT_R = 16;
const SCRYPT_P = 1;
const SCRYPT_DKLEN = 64;
const SCRYPT_MAXMEM = 128 * SCRYPT_N * SCRYPT_R * 2;

function deriveScryptKey(password: string, saltHex: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password.normalize("NFKC"),
      saltHex,
      SCRYPT_DKLEN,
      { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: SCRYPT_MAXMEM },
      (err, key) => {
        if (err) reject(err);
        else resolve(key);
      },
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = await deriveScryptKey(password, salt);
  return `${salt}:${derived.toString("hex")}`;
}

export async function verifyPassword(
  storedHash: string,
  password: string,
): Promise<boolean> {
  const parts = storedHash.split(":");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  const [salt, keyHex] = parts;
  let expected: Buffer;
  try {
    expected = Buffer.from(keyHex, "hex");
  } catch {
    return false;
  }
  if (expected.length === 0) return false;
  const derived = await deriveScryptKey(password, salt);
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

export interface AccessTokenClaims {
  v: 1;
  sub: string;
  email: string;
  role: UserRole;
  deviceId: string | null;
  jti: string;
  iat: number;
  exp: number;
}

export function issueAccessToken(
  input: {
    userId: string;
    email: string;
    role: UserRole;
    deviceId: string | null;
    ttlSeconds?: number;
  },
  secret: string,
  nowMs = Date.now(),
): { token: string; expiresAt: string } {
  const ttl = input.ttlSeconds ?? 900; // 15 minutes
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + ttl;
  const claims: AccessTokenClaims = {
    v: 1,
    sub: input.userId,
    email: input.email,
    role: input.role,
    deviceId: input.deviceId,
    jti: randomUUID(),
    iat,
    exp,
  };
  const payload = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
  const sig = createHmac("sha256", secret).update(payload).digest("base64url");
  return {
    token: `mfa1.${payload}.${sig}`,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

export function verifyAccessToken(
  token: string | undefined,
  secret: string,
  nowMs = Date.now(),
): AccessTokenClaims | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "mfa1" || !parts[1] || !parts[2]) {
    return null;
  }
  const expectedSig = createHmac("sha256", secret).update(parts[1]).digest("base64url");
  const a = Buffer.from(parts[2], "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const claims = JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8"),
    ) as Partial<AccessTokenClaims>;
    if (
      claims.v !== 1 ||
      typeof claims.sub !== "string" ||
      typeof claims.email !== "string" ||
      typeof claims.exp !== "number"
    ) {
      return null;
    }
    if (claims.exp <= Math.floor(nowMs / 1000)) return null;
    return claims as AccessTokenClaims;
  } catch {
    return null;
  }
}

export function generateRefreshToken(): { raw: string; hash: string } {
  const raw = `mfr1.${randomBytes(32).toString("base64url")}`;
  return { raw, hash: hashOpaqueSecret(raw) };
}

export function hashOpaqueSecret(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

export function generateOtpCode(): { code: string; hash: string } {
  const code = String(randomInt(100_000, 1_000_000));
  return { code, hash: hashOpaqueSecret(code) };
}

export class SlidingRateLimiter {
  private buckets = new Map<string, number[]>();

  check(key: string, maxRequests: number, windowMs: number, nowMs = Date.now()): boolean {
    const cutoff = nowMs - windowMs;
    const list = (this.buckets.get(key) ?? []).filter((t) => t > cutoff);
    if (list.length >= maxRequests) {
      this.buckets.set(key, list);
      return false;
    }
    list.push(nowMs);
    this.buckets.set(key, list);
    if (this.buckets.size > 10_000) {
      for (const [k, v] of this.buckets.entries()) {
        if (v.length === 0 || v[v.length - 1]! <= cutoff) {
          this.buckets.delete(k);
        }
      }
    }
    return true;
  }
}

export interface EmailDispatcher {
  sendVerificationCode(input: { to: string; name: string; code: string }): Promise<void>;
  sendPasswordResetCode(input: { to: string; name: string; code: string }): Promise<void>;
}

export const defaultEmailDispatcher: EmailDispatcher = {
  async sendVerificationCode({ to, name, code }) {
    const apiKey = process.env.RESEND_API_KEY?.trim();
    const from = process.env.EMAIL_FROM?.trim() || "MyFin <no-reply@myfin.dequa.ir>";
    if (!apiKey) {
      if (process.env.NODE_ENV === "production") {
        console.warn("[control-plane] RESEND_API_KEY missing; verification email skipped");
      }
      return;
    }
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject: "کد تأیید ایمیل MyFin",
        html: `<div dir="rtl" lang="fa"><p>سلام ${name}،</p><p>کد تأیید ایمیل شما در MyFin:</p><h2 style="letter-spacing:4px">${code}</h2><p>این کد تا ۳۰ دقیقه معتبر است.</p></div>`,
        text: `کد تأیید ایمیل شما در MyFin: ${code}`,
      }),
    }).catch(() => undefined);
  },

  async sendPasswordResetCode({ to, name, code }) {
    const apiKey = process.env.RESEND_API_KEY?.trim();
    const from = process.env.EMAIL_FROM?.trim() || "MyFin <no-reply@myfin.dequa.ir>";
    if (!apiKey) {
      if (process.env.NODE_ENV === "production") {
        console.warn("[control-plane] RESEND_API_KEY missing; reset email skipped");
      }
      return;
    }
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject: "بازیابی رمز عبور MyFin",
        html: `<div dir="rtl" lang="fa"><p>سلام ${name}،</p><p>کد بازیابی رمز عبور شما در MyFin:</p><h2 style="letter-spacing:4px">${code}</h2><p>این کد تا ۶۰ دقیقه معتبر و یک‌بارمصرف است.</p></div>`,
        text: `کد بازیابی رمز عبور MyFin: ${code}`,
      }),
    }).catch(() => undefined);
  },
};

export function sanitizeAuditDetails(value: Record<string, unknown>): Record<string, unknown> {
  const blocked = new Set([
    "password",
    "token",
    "accesstoken",
    "refreshtoken",
    "secret",
    "privatekey",
    "sig",
    "code",
  ]);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (blocked.has(k.toLowerCase())) continue;
    out[k] = v;
  }
  return out;
}
