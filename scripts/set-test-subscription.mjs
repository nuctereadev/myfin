import "dotenv/config";
import { Client } from "pg";
const mode = process.argv[2] || "expire";
const c = new Client({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL });
await c.connect();
const u = await c.query('select id from "user" where email=$1', ["test.miad@example.com"]);
const userId = u.rows[0].id;
if (mode === "expire") {
  await c.query('update subscription set "endsAt" = now() - interval \'1 day\', "updatedAt" = now() where "userId"=$1', [userId]);
} else {
  await c.query('update subscription set "endsAt" = now() + interval \'90 days\', "updatedAt" = now() where "userId"=$1', [userId]);
}
const s = await c.query('select plan,status,"startsAt","endsAt" from subscription where "userId"=$1', [userId]);
console.log(mode, JSON.stringify(s.rows));
await c.end();
