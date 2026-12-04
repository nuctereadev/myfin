import "dotenv/config";
import { Client } from "pg";

const client = new Client({
  connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL,
});

await client.connect();
const users = await client.query(
  'select id, email, role, status, "createdAt" from "user" order by "createdAt"',
);
const subs = await client.query(
  'select "userId", plan, status, "startsAt", "endsAt" from subscription order by "createdAt" desc',
);
console.log(JSON.stringify({ users: users.rows, subscriptions: subs.rows }, null, 2));
await client.end();
