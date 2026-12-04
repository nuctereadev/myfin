import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Client } from "pg";

const client = new Client({
  connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL,
});

await client.connect();
const user = await client.query('select id from "user" where email = $1', [
  "test.miad@example.com",
]);
if (user.rowCount === 0) {
  console.error("test user not found");
  process.exit(1);
}
const userId = user.rows[0].id;
const existing = await client.query(
  'select id from subscription where "userId" = $1 and status = \'ACTIVE\'',
  [userId],
);
if (existing.rowCount === 0) {
  await client.query(
    `insert into subscription (id, "userId", plan, status, "startsAt", "endsAt", source, note, "createdAt", "updatedAt")
     values ($1, $2, 'PRO', 'ACTIVE', now(), now() + interval '90 days', 'MANUAL', 'MiAD theme test', now(), now())`,
    [randomUUID(), userId],
  );
  console.log("created PRO test subscription for", userId);
} else {
  console.log("active subscription already exists for", userId);
}
await client.end();
