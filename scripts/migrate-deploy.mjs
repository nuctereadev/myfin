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

function describeHost(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "unknown-host";
  }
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

const result = spawnSync("pnpm", ["exec", "prisma", "migrate", "deploy"], {
  stdio: "inherit",
  shell: true,
  env: process.env,
});

if (result.error) {
  console.error("[db] Failed to start `prisma migrate deploy`:", result.error.message);
  process.exit(1);
}

if (result.status !== 0) {
  console.error("[db] `prisma migrate deploy` failed. The deployment is aborted.");
  process.exit(result.status ?? 1);
}

console.log("[db] Migrations are up to date.");
