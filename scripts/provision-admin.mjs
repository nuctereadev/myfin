#!/usr/bin/env node
/**
 * One-time, server-side provisioning of the first SUPER_ADMIN.
 *
 * Usage:
 *   node scripts/provision-admin.mjs --email owner@example.com --confirm
 *
 * Requirements:
 *   - The user must already have registered through the normal sign-up flow.
 *   - Run this only from a trusted machine/terminal with the production
 *     DATABASE_URL (or DIRECT_URL) in the environment.
 *   - No password or role is ever accepted from the public app; this script is
 *     the only supported path to create the platform owner.
 */
import "dotenv/config";
import { Client } from "pg";

const args = process.argv.slice(2);
const emailIndex = args.indexOf("--email");
const email = emailIndex >= 0 ? args[emailIndex + 1] : undefined;
const confirmed = args.includes("--confirm");

if (!email || !email.includes("@")) {
  console.error("Usage: node scripts/provision-admin.mjs --email owner@example.com --confirm");
  process.exit(1);
}

if (!confirmed) {
  console.error(
    "Refusing to change roles without --confirm. This promotes the account to SUPER_ADMIN.",
  );
  process.exit(1);
}

const connectionString = process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DATABASE_URL (or DIRECT_URL) is not set.");
  process.exit(1);
}

const client = new Client({ connectionString });

try {
  await client.connect();
  await client.query("BEGIN");

  const found = await client.query(
    'SELECT id, email, role FROM "user" WHERE lower(email) = lower($1)',
    [email],
  );

  if (found.rowCount === 0) {
    await client.query("ROLLBACK");
    console.error(
      `No user with email ${email}. Register normally first, then run this script.`,
    );
    process.exit(1);
  }

  const target = found.rows[0];
  await client.query(
    `UPDATE "user" SET role = 'SUPER_ADMIN', status = 'ACTIVE', "updatedAt" = now() WHERE id = $1`,
    [target.id],
  );

  await client.query(
    `INSERT INTO "audit_log" ("id", "actorId", "actorEmail", "action", "targetType", "targetId", "metadata", "createdAt")
     VALUES (gen_random_uuid()::text, $1, $2, 'user.provision_super_admin', 'user', $1, $3::jsonb, now())`,
    [target.id, target.email, JSON.stringify({ previousRole: target.role })],
  ).catch((error) => {
    // Older databases may not have the audit table yet; the role change still
    // succeeds and is visible in the admin panel.
    console.warn("Audit log insert skipped:", error.message);
  });

  await client.query("COMMIT");
  console.log(`SUPER_ADMIN provisioned for ${target.email} (${target.id}).`);
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  console.error("Provisioning failed:", error.message);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
