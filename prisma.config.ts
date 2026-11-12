import "dotenv/config";
import { defineConfig } from "prisma/config";

// Migrations and other CLI commands run against the direct (non-pooled)
// connection when one is provided. The application itself uses DATABASE_URL.
const cliUrl = process.env.DIRECT_URL ?? process.env.DATABASE_URL;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: cliUrl,
  },
});
