import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { Ed25519Signer, generateEd25519KeyPair } from "./crypto.ts";
import { hashPassword } from "./auth-crypto.ts";
import { PostgresControlPlaneRepo } from "./repo.ts";
import type { SignedLicensePayload } from "./types.ts";

function argValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

const [, , command, ...rest] = process.argv;

if (command === "generate-keys") {
  const keys = generateEd25519KeyPair();
  console.log("ED25519_PUBLIC_KEY_HEX=" + keys.publicKeyHex);
  console.log(
    'ED25519_PRIVATE_KEY_PEM="' + keys.privateKeyPem.replace(/\r?\n/g, "\\n") + '"',
  );
  process.exit(0);
}

if (command === "issue-license") {
  const rawCliPem = process.env.ED25519_PRIVATE_KEY_PEM;
  let privatePem: string | undefined;
  if (rawCliPem) {
    let acc = "";
    for (let i = 0; i < rawCliPem.length; i++) {
      if (rawCliPem.charCodeAt(i) === 92 && rawCliPem.charCodeAt(i + 1) === 110) {
        acc += "\n";
        i++;
      } else {
        acc += rawCliPem[i];
      }
    }
    privatePem = acc;
  }
  if (!privatePem) {
    console.error("Set ED25519_PRIVATE_KEY_PEM to sign a license token.");
    process.exit(1);
  }
  const deviceId = argValue(rest, "--device-id");
  if (!deviceId) {
    console.error(
      "Usage: node src/cli.ts issue-license --device-id <ID> [--account-id <UID>] [--permanent] [--days 365]",
    );
    process.exit(1);
  }
  const accountId = argValue(rest, "--account-id") ?? "local";
  const permanent = rest.includes("--permanent");
  const days = Number(argValue(rest, "--days") ?? "365");
  const now = new Date();
  const payload: SignedLicensePayload = {
    v: 2,
    kind: "myfin.license",
    licenseId: randomUUID(),
    accountId,
    jti: randomUUID(),
    deviceId,
    plan: "PRO",
    permanent,
    suspended: false,
    issuedAt: now.toISOString(),
    expiresAt: permanent
      ? null
      : new Date(now.getTime() + days * 86_400_000).toISOString(),
    maxOfflineDays: permanent ? 3650 : 30,
    features: {
      tasks: true,
      walletGroups: true,
      advancedReports: true,
      reconciliation: true,
      exports: true,
    },
    limits: {
      freeMaxBudgets: 5,
      freeMaxGoals: 3,
      freeHistoryMonths: 3,
    },
    note: argValue(rest, "--note"),
  };
  const signer = new Ed25519Signer(privatePem);
  const env = signer.signPayload(payload);
  console.log(JSON.stringify(env, null, 2));
  process.exit(0);
}

if (command === "create-admin") {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  const email = argValue(rest, "--email");
  const password = argValue(rest, "--password");
  const name = argValue(rest, "--name") ?? "Platform Owner";
  if (!databaseUrl || !email || !password || password.length < 8) {
    console.error(
      "Usage: DATABASE_URL=... node src/cli.ts create-admin --email owner@example.com --password <min8chars> [--name \"Owner\"]",
    );
    process.exit(1);
  }
  const pool = new Pool({ connectionString: databaseUrl });
  const repo = new PostgresControlPlaneRepo(pool);
  await repo.applySchema();
  const existing = await repo.findUserByEmail(email);
  if (existing) {
    await repo.setUserRole(existing.id, "SUPER_ADMIN");
    await repo.setUserStatus(existing.id, "ACTIVE");
    await repo.setUserPassword(existing.id, await hashPassword(password));
    console.log(`Updated existing user ${existing.email} (${existing.id}) to SUPER_ADMIN.`);
  } else {
    const created = await repo.createUserWithCredential({
      name,
      email,
      passwordHash: await hashPassword(password),
      role: "SUPER_ADMIN",
      emailVerified: true,
    });
    console.log(`Created SUPER_ADMIN ${created.email} (${created.id}).`);
  }
  await pool.end();
  process.exit(0);
}

console.log("Commands: generate-keys | issue-license | create-admin");
