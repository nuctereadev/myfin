import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl && process.env.VERCEL) {
  throw new Error(
    "DATABASE_URL is not configured. Add the pooled Neon connection string to the deployment environment variables.",
  );
}

const connectionString =
  databaseUrl ?? "postgresql://postgres:postgres@localhost:5432/myfin";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function createClient() {
  const adapter = new PrismaPg({ connectionString });
  return new PrismaClient({ adapter });
}

export const prisma = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
