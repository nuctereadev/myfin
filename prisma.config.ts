import "dotenv/config";
import { defineConfig } from "prisma/config";

/**
 * Neon exposes two hosts for the same database: a pooled host (used by the app)
 * and a direct host (required by Prisma Migrate). When DIRECT_URL is not set we
 * derive the direct host from the pooled connection string by removing the
 * "-pooler" suffix, which is Neon's documented naming scheme.
 */
function deriveDirectUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    if (!parsed.hostname.includes("-pooler.")) return undefined;
    parsed.hostname = parsed.hostname.replace("-pooler.", ".");
    parsed.searchParams.delete("pgbouncer");
    return parsed.toString();
  } catch {
    return undefined;
  }
}

const databaseUrl = process.env.DATABASE_URL;
const cliUrl =
  process.env.DIRECT_URL ?? deriveDirectUrl(databaseUrl) ?? databaseUrl;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: cliUrl,
  },
});
