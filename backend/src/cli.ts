import { randomUUID } from "node:crypto";
import { Ed25519Signer, generateEd25519KeyPair } from "./crypto.ts";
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
  const privatePem = process.env.ED25519_PRIVATE_KEY_PEM?.replace(/\\n/g, "\n");
  if (!privatePem) {
    console.error("Set ED25519_PRIVATE_KEY_PEM to sign a license token.");
    process.exit(1);
  }
  const deviceId = argValue(rest, "--device-id");
  if (!deviceId) {
    console.error("Usage: node src/cli.ts issue-license --device-id <ID> [--permanent] [--days 365]");
    process.exit(1);
  }
  const permanent = rest.includes("--permanent");
  const days = Number(argValue(rest, "--days") ?? "365");
  const now = new Date();
  const payload: SignedLicensePayload = {
    v: 1,
    kind: "myfin.license",
    jti: randomUUID(),
    deviceId,
    plan: "PRO",
    permanent,
    suspended: false,
    issuedAt: now.toISOString(),
    expiresAt: permanent
      ? null
      : new Date(now.getTime() + days * 86_400_000).toISOString(),
    maxOfflineDays: 365,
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

console.log("Commands: generate-keys | issue-license");
