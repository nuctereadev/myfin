import { spawnSync } from "node:child_process";

/**
 * Applies pending Prisma migrations during a deployment build.
 *
 * - In CI/Vercel a database URL is required; if it is missing the build fails
 *   with a clear message instead of deploying an app against an empty database
 *   (which caused Prisma error P2021: table "public.user" does not exist).
 * - Local builds without a database simply skip the migration step.
 */

const databaseUrl = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
const isDeployment = Boolean(process.env.VERCEL || process.env.CI);

// Additive migrations that are safe to mark rolled-back and re-apply because
// their SQL is written to be idempotent. This recovers from a previously failed
// deploy (Prisma P3009) without manual DB intervention.
const RECOVERABLE_FAILED_MIGRATIONS = new Set([
  "20261208170000_bank_accounts_cards",
]);

function describeHost(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "unknown-host";
  }
}

function run(args) {
  return spawnSync("pnpm", ["exec", "prisma", ...args], {
    stdio: "inherit",
    shell: true,
    env: process.env,
  });
}

function runCapture(args) {
  return spawnSync("pnpm", ["exec", "prisma", ...args], {
    encoding: "utf8",
    shell: true,
    env: process.env,
  });
}

if (!databaseUrl) {
  if (isDeployment) {
    console.error(
      "[db] DATABASE_URL (or DIRECT_URL) is not set. Refusing to build without applying migrations.",
    );
    process.exit(1);
  }
  console.warn(
    "[db] No DATABASE_URL/DIRECT_URL found — skipping `prisma migrate deploy` for this local build.",
  );
  process.exit(0);
}

console.log(`[db] Applying migrations against ${describeHost(databaseUrl)}`);

let result = run(["migrate", "deploy"]);

if (result.status !== 0) {
  // Attempt safe recovery for a known failed additive migration (P3009).
  const status = runCapture(["migrate", "status"]);
  const output = `${status.stdout ?? ""}\n${status.stderr ?? ""}`;
  const failed = [...RECOVERABLE_FAILED_MIGRATIONS].filter((name) =>
    output.includes(name) && /failed/i.test(output),
  );

  if (failed.length > 0) {
    console.warn(
      `[db] Detected failed recoverable migration(s): ${failed.join(", ")}. Marking rolled back and retrying deploy (idempotent)...`,
    );
    for (const name of failed) {
      const resolved = run(["migrate", "resolve", "--rolled-back", name]);
      if (resolved.status !== 0) {
        console.error(`[db] Failed to resolve migration ${name}.`);
        process.exit(resolved.status ?? 1);
      }
    }
    result = run(["migrate", "deploy"]);
  }
}

if (result.error) {
  console.error("[db] Failed to start `prisma migrate deploy`:", result.error.message);
  process.exit(1);
}

if (result.status !== 0) {
  console.error("[db] `prisma migrate deploy` failed. The deployment is aborted.");
  process.exit(result.status ?? 1);
}

console.log("[db] Migrations are up to date.");
